import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, stat, symlink, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { InputError, readRecords, saveRecord } from "../dist/store.js";
import { blank } from "../dist/types.js";

async function store(t) {
  const directory = await mkdtemp(join(tmpdir(), "passport-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "records.json");
  return {
    directory,
    path,
    save: (id, version, fields = blank, authorized = () => true) =>
      saveRecord(path, id, version, fields, authorized),
  };
}

test("stores private records, normalizes whitespace and preserves independent profiles", async (t) => {
  const { path, save } = await store(t);
  assert.deepEqual(await readRecords(path), new Map());
  const first = await save("ops", null, {
    ...blank,
    owner: "  Support  Team ",
    technicalOwner: "IT",
    purpose: "Weekly\n\t report",
    lastReview: "2024-02-29",
    nextReview: "2024-03-01",
    risk: "Moderate",
    classification: "Internal",
    lifecycle: "Pilot",
  });
  assert.equal(first.owner, "Support Team");
  assert.equal(first.purpose, "Weekly report");
  const other = await save("__proto__", null);
  const replacement = await save("ops", first.version, { ...blank, risk: "High" });
  assert.notEqual(replacement.version, first.version);
  assert.deepEqual(
    await readRecords(path),
    new Map([
      ["ops", replacement],
      ["__proto__", other],
    ]),
  );
  if (process.platform !== "win32") assert.equal((await stat(path)).mode & 0o777, 0o600);
});

test("rejects unknown fields, invalid enums, invalid text, malformed dates and IDs", async (t) => {
  const { save, directory } = await store(t);
  const { owner, ...missing } = blank;
  for (const fields of [
    missing,
    null,
    [],
    { ...blank, version: "x" },
    { ...blank, owner: 0 },
    { ...blank, technicalOwner: "a".repeat(121) },
    { ...blank, purpose: "a".repeat(501) },
    { ...blank, systems: "has\0null" },
    { ...blank, approval: "a\u202eb" },
    { ...blank, risk: "high" },
    { ...blank, lifecycle: true },
    { ...blank, classification: "" },
    { ...blank, nextReview: "2023-02-29" },
    { ...blank, lastReview: "2021-13-01" },
    { ...blank, lastReview: "2999-05-03" },
    { ...blank, nextReview: "2024-01-15T00:00:00Z" },
    { ...blank, nextReview: "2024-02-01", lastReview: "2024-02-01" },
    { ...blank, nextReview: "2024-02-01", lastReview: "2024-02-02" },
  ])
    await assert.rejects(save("ops", null, fields), InputError);
  for (const id of ["", " ", "abc\0", "x".repeat(513), false, null]) {
    await assert.rejects(save(id, null), InputError);
  }
  assert.deepEqual(await readdir(directory), []);
});

test("simultaneous writes enforce per-record versions and preserve unrelated updates", async (t) => {
  const { save, path } = await store(t);
  const first = await save("ops", null);
  const outcomes = await Promise.allSettled(
    ["Team A", "Team B"].map((owner) => save("ops", first.version, { ...blank, owner })),
  );
  const success = outcomes.filter((result) => result.status === "fulfilled");
  assert.equal(success.length, 1);
  assert.ok(outcomes.find((result) => result.status === "rejected").reason instanceof InputError);
  await Promise.all([save("one", null), save("two", null)]);
  for (const version of [undefined, null, first.version, {}]) {
    await assert.rejects(save("ops", version), InputError);
  }
  const records = await readRecords(path);
  assert.equal(records.size, 3);
  assert.deepEqual(records.get("ops"), success[0].value);
});

test("authority loss before commit discards staged data", async (t) => {
  const { save, directory, path } = await store(t);
  const first = await save("ops", null);
  let calls = 0;
  await assert.rejects(
    save("ops", first.version, blank, () => ++calls === 1),
    /access changed/u,
  );
  assert.equal(calls, 2);
  assert.deepEqual(await readdir(directory), ["records.json"]);
  assert.deepEqual((await readRecords(path)).get("ops"), first);
});

test("refuses symlinks, oversized files, invalid and duplicate records without overwriting", async (t) => {
  const { save, directory, path } = await store(t);
  await save("ops", null);
  const link = join(directory, "alias");
  await symlink(path, link);
  await assert.rejects(readRecords(link));
  await assert.rejects(saveRecord(link, "x", null, blank, () => true));
  const valid = JSON.parse(await readFile(path, "utf8"));
  const [row] = valid.records;
  for (const bad of [
    "{invalid secret-example",
    Buffer.from([0xff, 0xfe]),
    JSON.stringify({ ...valid, schema: 2 }),
    JSON.stringify({ ...valid, records: [row, row] }),
    ...[
      { version: "bad" },
      { owner: " untrimmed " },
      { updatedAt: "invalid" },
      { risk: "secret-example" },
    ].map((change) => JSON.stringify({ ...valid, records: [{ ...row, ...change }] })),
  ]) {
    await writeFile(path, bad);
    await assert.rejects(readRecords(path), /^Error: Invalid passport file contents\.$/u);
    await assert.rejects(save("new", null), /^Error: Invalid passport file contents\.$/u);
    assert.deepEqual(await readFile(path), Buffer.from(bad));
  }
  await truncate(path, 16 * 1024 * 1024 + 1);
  await assert.rejects(readRecords(path), /Invalid passport file/u);
});
