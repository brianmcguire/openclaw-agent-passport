import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test, { afterEach, beforeEach } from "node:test";
import { InventoryError, loadOcc } from "../dist/occ.js";

const uuid = "123e4567-e89b-42d3-a456-426614174000";
const namespaceId = `ns_${uuid}`;
const tokenEnv = "AGENT_PASSPORT_OCC_TEST_ONLY";
const before = process.env[tokenEnv];
const key = "fictional-credential-for-loopback-tests";
const config = { baseUrl: "https://occ.example.invalid", namespaceId, tokenEnv };
const meta = { requestId: `req_${uuid}` };
const row = {
  id: `agt_${uuid}`,
  name: "Documentation assistant",
  namespaceId,
  backendId: null,
  configurationId: `cfg_${uuid}`,
  createdAt: "2026-10-01T12:00:00.000Z",
  desiredRuntimeState: "running",
  executionMode: "dedicated",
  gatewayManagedMode: true,
  servicePrincipalId: "principal-docs-agent",
  status: "active",
  activeRevisionId: `rev_${uuid}`,
  harnessAuth: { method: "credential_source", sourceId: `cs_${uuid}` },
  credentialSources: [{ sourceId: `cs_${uuid}` }],
  plugins: {
    "codex-plugin:linear": { enabled: true, driverPolicy: { key } },
    "codex-plugin:slack": { enabled: false },
  },
};

beforeEach(() => {
  process.env[tokenEnv] = key;
});
afterEach(() => {
  if (before === undefined) delete process.env[tokenEnv];
  else process.env[tokenEnv] = before;
});

test("OCC sends one authenticated GET and projects only the selected inventory fields", async (t) => {
  const requests = [];
  const server = createServer((request, response) => {
    requests.push({ url: request.url, method: request.method, headers: request.headers });
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ data: [row], meta }));
  });
  t.after(() => server.close());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}/`;
  const result = await loadOcc({ ...config, baseUrl });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, `/namespaces/${namespaceId}/agents`);
  assert.equal(requests[0].method, "GET");
  assert.equal(requests[0].headers["x-api-key"], key);
  assert.equal(requests[0].headers.authorization, undefined);
  assert.equal(requests[0].headers.cookie, undefined);
  assert.deepEqual(result, [
    {
      id: row.id,
      name: row.name,
      runtime: "Running requested",
      revision: row.activeRevisionId,
      plugins: ["codex-plugin:linear"],
    },
  ]);
});

test("OCC allows empty visibility and distinguishes stopped, deleting and unreadable settings", async (t) => {
  const stopped = { ...row, desiredRuntimeState: "stopped", activeRevisionId: null, plugins: {} };
  const deleting = {
    ...row,
    id: row.id.replace(/0$/, "1"),
    status: "deleting",
    configurationReadError: { code: "SAVED_CONFIGURATION_UNREADABLE", field: "plugins" },
  };
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ data: [], meta }));
  assert.deepEqual(await loadOcc(config), []);
  fetch.mock.mockImplementation(async () => Response.json({ data: [stopped, deleting], meta }));
  assert.deepEqual(await loadOcc(config), [
    { id: stopped.id, name: row.name, runtime: "Stopped requested", plugins: [] },
    { id: deleting.id, name: row.name, runtime: "Deleting", revision: row.activeRevisionId },
  ]);
});

test("OCC rejects unsafe credentials, URLs and namespace values before networking", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => assert.fail("unexpected request"));
  for (const baseUrl of [
    "http://occ.example.org",
    "https://host/a",
    "https://user:pass@host",
    "https://a\\b",
    "https://host?query",
    "https://host#frag",
    "file:///path",
    "http://localhost.example",
  ]) {
    await assert.rejects(loadOcc({ ...config, baseUrl }), InventoryError);
  }
  await assert.rejects(loadOcc({ ...config, namespaceId: "../another" }), InventoryError);
  await assert.rejects(loadOcc({ ...config, tokenEnv: "OPENCLAW_GATEWAY_TOKEN" }), InventoryError);
  process.env[tokenEnv] = "secret\nheader";
  await assert.rejects(loadOcc(config), InventoryError);
  delete process.env[tokenEnv];
  await assert.rejects(loadOcc(config), InventoryError);
  assert.equal(fetch.mock.callCount(), 0);
});

test("OCC rejects an ambiguous, paginated, inconsistent or oversized response as a whole", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch");
  const data = [row];
  for (const payload of [
    {},
    { data },
    { meta, data: [row, row] },
    { meta, data, nextCursor: "next" },
    { data, meta: { ...meta, cursor: "second" } },
    { meta, data: [{ ...row, namespaceId: "ns_other" }] },
    { meta, data: [{ ...row, name: " " }] },
    { meta, data: [{ ...row, name: key }] },
    { meta, data: [{ ...row, plugins: { a: { enabled: 1 } } }] },
    { meta, data: [{ ...row, status: "not-current" }] },
    { meta, data: Array(2001).fill(row) },
  ]) {
    fetch.mock.mockImplementation(async () => Response.json(payload));
    await assert.rejects(loadOcc(config), InventoryError);
  }
  fetch.mock.mockImplementation(async () => new Response("x".repeat(8 * 1024 * 1024 + 1)));
  await assert.rejects(loadOcc(config), /8 MiB/);
});

test("OCC refuses redirects and never forwards unsafe upstream error text", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch");
  const sanitized = (error) => error instanceof InventoryError && !error.message.includes(key);
  for (const status of [302, 401, 403, 404, 500]) {
    fetch.mock.mockImplementation(
      async () => new Response(key, { status, headers: { location: "https://other.invalid" } }),
    );
    await assert.rejects(loadOcc(config), sanitized);
    const options = fetch.mock.calls.at(-1).arguments[1];
    assert.equal(options.redirect, "manual");
    assert.equal(options.credentials, "omit");
    assert.ok(options.signal instanceof AbortSignal);
  }
  fetch.mock.mockImplementation(async () => new Response(key));
  await assert.rejects(loadOcc(config), sanitized);
  fetch.mock.mockImplementation(async () => {
    throw new Error(key);
  });
  await assert.rejects(loadOcc(config), sanitized);
  t.mock.method(AbortSignal, "timeout", () => AbortSignal.abort());
  await assert.rejects(loadOcc(config), /timed out/);
});
