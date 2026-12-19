import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { InventoryError } from "../dist/occ.js";
import { localInventory, registryService } from "../dist/service.js";
import { blank } from "../dist/types.js";

const allowed = () => true;
const uuid = "123e4567-e89b-42d3-a456-426614174000";
const agent = { id: `agt_${uuid}`, name: "Invoice assistant", runtime: "Configured" };

async function state(t) {
  const directory = await mkdtemp(join(tmpdir(), "passport-service-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

function edit(registry, owner) {
  const row = registry.agents[0];
  return {
    sourceKey: registry.sourceKey,
    id: row.id,
    version: row.passport?.version ?? null,
    fields: { ...blank, owner },
  };
}

function enterpriseFixture(t) {
  const tokenEnv = "AGENT_PASSPORT_OCC_SERVICE_TEST";
  const previous = process.env[tokenEnv];
  process.env[tokenEnv] = "fictional-inventory-key";
  t.after(() => {
    if (previous === undefined) delete process.env[tokenEnv];
    else process.env[tokenEnv] = previous;
  });
  const fetch = t.mock.method(globalThis, "fetch", async (url) => {
    const namespaceId = new URL(url).pathname.split("/")[2];
    return Response.json({
      data: [
        { namespaceId, id: agent.id, name: agent.name, status: "active", desiredRuntimeState: "running" },
      ],
      meta: { requestId: `req_${uuid}` },
    });
  });
  const config = { baseUrl: "https://occ.example.invalid", namespaceId: `ns_${uuid}`, tokenEnv };
  return { config, fetch };
}

test("Gateway inventory omits system agents and projects only the intended roster fields", () => {
  const rows = localInventory({
    agents: [
      { id: "internal", kind: "system" },
      {
        id: "finance",
        name: " Finance ",
        workspace: "/private",
        identity: { avatar: "secret" },
        model: { primary: "example/model", fallback: "hidden" },
        admissionError: "hidden",
      },
      { id: "support", identity: { name: " Support " }, status: "degraded" },
      { id: "ops" },
    ],
  });
  assert.deepEqual(rows, [
    { id: "finance", name: "Finance", model: "example/model", runtime: "Configured" },
    { id: "support", name: "Support", runtime: "Degraded" },
    { id: "ops", name: "ops", runtime: "Configured" },
  ]);
  assert.deepEqual(localInventory({ agents: [] }), []);
  for (const data of [
    null,
    {},
    { agents: [agent, agent] },
    { agents: [{ id: " ops " }] },
    { agents: [{ id: 8 }] },
    { agents: [undefined] },
    { agents: Array(2001).fill(agent) },
  ]) {
    assert.throws(() => localInventory(data), InventoryError);
  }
});

test("registry rechecks visibility on save and preserves records when an agent disappears", async (t) => {
  const directory = await state(t);
  let roster = [agent];
  const registry = registryService({ directory, listLocal: async () => roster });
  const first = await registry(allowed);
  assert.equal(first.source, "Gateway");
  const saved = await registry(allowed, edit(first, "Finance"));
  assert.equal(saved.agents[0].passport.owner, "Finance");
  assert.match((await registry(allowed, edit(first, "Stale editor"))).error, /passport changed/i);

  roster = [{ ...agent, id: "replacement" }];
  const next = await registry(allowed);
  assert.deepEqual(
    next.agents.map((row) => row.id),
    ["replacement"],
  );
  assert.equal(next.agents[0].passport, undefined);
  assert.match((await registry(allowed, edit(saved, "Hidden edit"))).error, /no longer visible/i);

  roster = [{ ...agent, name: "Renamed" }];
  const restored = await registry(allowed);
  assert.equal(restored.agents[0].name, "Renamed");
  assert.deepEqual(restored.agents[0].passport, saved.agents[0].passport);
});

test("registry denies requests without authority and drops edits when authority changes mid-read", async (t) => {
  const directory = await state(t);
  let active = true;
  const listLocal = t.mock.fn(async () => {
    active = false;
    return [agent];
  });
  const registry = registryService({ directory, listLocal });
  const denied = () => false;
  assert.match((await registry(denied)).error, /session changed/i);
  assert.equal(listLocal.mock.callCount(), 0);
  const request = edit(await registry(allowed), "No access");
  assert.match((await registry(denied, request)).error, /session changed/i);
  assert.equal(listLocal.mock.callCount(), 1);
  active = true;
  assert.match((await registry(() => active, request)).error, /session changed/i);
  assert.equal(listLocal.mock.callCount(), 2);
  assert.deepEqual(await readdir(directory), []);
});

test("source changes reject stale edits and scope even identical agent IDs to origin and namespace", async (t) => {
  const directory = await state(t);
  const { config, fetch } = enterpriseFixture(t);
  const listLocal = t.mock.fn(async () => [agent]);
  const service = (enterprise) => registryService({ directory, listLocal, enterprise });
  const main = service(config);
  const initial = await main(allowed);
  assert.equal(initial.source, "Enterprise");
  assert.equal(initial.namespace, config.namespaceId);
  const saved = await main(allowed, edit(initial, "Main office"));
  assert.equal(saved.agents[0].passport.owner, "Main office");
  const stale = edit(saved, "Wrong source");

  for (const alternate of [
    { ...config, baseUrl: "https://other.example.invalid" },
    { ...config, namespaceId: config.namespaceId.replace(/0$/, "1") },
    undefined,
  ]) {
    const other = service(alternate);
    const callsBefore = fetch.mock.callCount() + listLocal.mock.callCount();
    assert.match((await other(allowed, stale)).error, /source changed/i);
    assert.equal(fetch.mock.callCount() + listLocal.mock.callCount(), callsBefore);
    const view = await other(allowed);
    assert.notEqual(view.sourceKey, saved.sourceKey);
    assert.equal(view.agents[0].passport, undefined);
    assert.equal((await other(allowed, edit(view, "Alternate"))).agents[0].passport.owner, "Alternate");
  }
  const sameOrigin = service({ ...config, baseUrl: config.baseUrl + "/" });
  assert.deepEqual((await sameOrigin(allowed)).agents[0].passport, saved.agents[0].passport);
});

test("OCC failures never fall back to local inventory or persist an unverified edit", async (t) => {
  const directory = await state(t);
  const { config, fetch } = enterpriseFixture(t);
  const listLocal = t.mock.fn(async () => [agent]);
  const registry = registryService({ directory, listLocal, enterprise: config });
  const request = edit(await registry(allowed), "Unverified");
  fetch.mock.mockImplementation(async () => new Response("private details", { status: 403 }));
  for (const save of [undefined, request]) {
    const result = await registry(allowed, save);
    assert.match(result.error, /OCC denied/i);
    assert.doesNotMatch(result.error, /private details/);
    assert.equal(result.agents, undefined);
  }
  assert.equal(listLocal.mock.callCount(), 0);
  assert.deepEqual(await readdir(directory), []);
});
