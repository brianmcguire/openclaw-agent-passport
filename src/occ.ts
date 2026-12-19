import type { InventoryAgent } from "./types.js";

/** Operator-supplied Gateway settings. The credential itself stays in the environment. */
export type OccConfig = { baseUrl: string; namespaceId: string; tokenEnv: string };

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_AGENTS = 2_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const TOKEN_VARIABLE = /^AGENT_PASSPORT_OCC_[A-Z0-9_]{1,64}$/;
const PLUGIN_ID = /^[A-Za-z0-9._~:@-]{1,253}$/;

// Only messages constructed here may cross the RPC boundary.
export class InventoryError extends Error {}

function validId(value: unknown, prefix: string): value is string {
  return typeof value === "string" && value.startsWith(prefix) && UUID.test(value.slice(prefix.length));
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function endpoint({ baseUrl, namespaceId }: OccConfig): URL {
  if (!validId(namespaceId, "ns_")) {
    throw new InventoryError("Check the OCC namespace ID. It should start with ns_ followed by a UUID.");
  }
  const url =
    typeof baseUrl === "string" && /^https?:\/\/[^/\\?#@\s]+\/?$/i.test(baseUrl) ? URL.parse(baseUrl) : null;
  if (!url || (url.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) {
    throw new InventoryError(
      "Use an HTTPS OCC origin without a path, credentials or query. HTTP is allowed on loopback only.",
    );
  }
  return new URL(`/namespaces/${namespaceId}/agents`, url);
}

function selectedPlugins(value: unknown): string[] {
  if (!record(value)) throw new InventoryError("OCC returned an invalid plugin list.");
  const ids: string[] = [];
  for (const [id, selection] of Object.entries(value)) {
    if (!PLUGIN_ID.test(id) || !record(selection) || typeof selection.enabled !== "boolean") {
      throw new InventoryError("OCC returned an invalid plugin selection.");
    }
    if (selection.enabled) ids.push(id);
  }
  return ids.sort();
}

/** listAgents exposes selected plugins and requested state, not proof of live tool access. */
function project(value: unknown, namespaceId: string): InventoryAgent[] {
  if (
    !record(value) ||
    !Array.isArray(value.data) ||
    !record(value.meta) ||
    !validId(value.meta.requestId, "req_")
  ) {
    throw new InventoryError("OCC returned an unexpected inventory response. Check the API version.");
  }
  // The current listAgents contract is unpaginated. Fail closed if it changes.
  if (
    Object.keys(value).some((k) => k !== "data" && k !== "meta") ||
    Object.keys(value.meta).some((k) => k !== "requestId")
  ) {
    throw new InventoryError("OCC returned unexpected list metadata. Check for pagination or an API change.");
  }
  if (value.data.length > MAX_AGENTS) {
    throw new InventoryError("OCC returned more than 2,000 agents. Reduce the scope of the inventory key.");
  }
  const ids = new Set<string>();
  return value.data.map((row) => {
    if (
      !record(row) ||
      row.namespaceId !== namespaceId ||
      !validId(row.id, "agt_") ||
      ids.has(row.id) ||
      typeof row.name !== "string" ||
      !row.name ||
      row.name.length > 200 ||
      row.name.trim() !== row.name ||
      /[\p{Cc}\p{Cs}\u2028-\u202e\u2066-\u2069]/u.test(row.name) ||
      (row.status !== "active" && row.status !== "deleting") ||
      (row.desiredRuntimeState !== "running" && row.desiredRuntimeState !== "stopped") ||
      (row.activeRevisionId != null && !validId(row.activeRevisionId, "rev_"))
    ) {
      throw new InventoryError(
        "OCC returned an invalid, duplicate or out-of-namespace agent. Check the inventory source.",
      );
    }
    ids.add(row.id);
    const agent: InventoryAgent = {
      id: row.id,
      name: row.name,
      runtime:
        row.status === "deleting"
          ? "Deleting"
          : row.desiredRuntimeState === "running"
            ? "Running requested"
            : "Stopped requested",
    };
    if (row.activeRevisionId) agent.revision = row.activeRevisionId;
    if (!row.configurationReadError && row.plugins !== undefined)
      agent.plugins = selectedPlugins(row.plugins);
    return agent;
  });
}

async function readBody(response: Response): Promise<unknown> {
  if (response.status !== 200) {
    await response.body?.cancel().catch(() => {});
    if (response.status === 401)
      throw new InventoryError("OCC rejected the service key. Check its value and expiration.");
    if (response.status === 403)
      throw new InventoryError("OCC denied inventory access. Check Namespace and Agent read grants.");
    if (response.status === 404)
      throw new InventoryError("OCC inventory was not found. Check the origin and namespace ID.");
    throw new InventoryError(`OCC inventory request failed (HTTP ${response.status}).`);
  }
  if (!response.body) throw new InventoryError("OCC returned an empty response.");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > MAX_BYTES) {
      await reader.cancel().catch(() => {});
      throw new InventoryError("OCC inventory exceeds 8 MiB. Reduce the scope of the inventory key.");
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, bytes)));
  } catch {
    throw new InventoryError("OCC returned invalid JSON. Check the control plane origin.");
  }
}

/** The sole external request, with no cookies, redirects, retries or per-agent lookups. */
export async function loadOcc(config: OccConfig): Promise<InventoryAgent[]> {
  const url = endpoint(config);
  if (typeof config.tokenEnv !== "string" || !TOKEN_VARIABLE.test(config.tokenEnv)) {
    throw new InventoryError("Choose a Gateway environment variable beginning with AGENT_PASSPORT_OCC_.");
  }
  const key = process.env[config.tokenEnv];
  if (!key || !/^[!-~]{1,4096}$/.test(key)) {
    throw new InventoryError("Set the raw OCC service key in the configured Gateway environment variable.");
  }

  const signal = AbortSignal.timeout(10_000);
  try {
    const response = await fetch(url, {
      method: "GET",
      credentials: "omit",
      redirect: "manual",
      signal,
      headers: { accept: "application/json", "x-api-key": key },
    });
    const agents = project(await readBody(response), config.namespaceId);
    if (
      agents.some(
        (agent) =>
          agent.name.includes(key) ||
          agent.id.includes(key) ||
          agent.revision?.includes(key) ||
          agent.plugins?.some((plugin) => plugin.includes(key)),
      )
    ) {
      throw new InventoryError("OCC returned unsafe inventory data.");
    }
    return agents;
  } catch (error) {
    if (error instanceof InventoryError) throw error;
    if (signal.aborted) throw new InventoryError("OCC inventory timed out after 10 seconds.");
    throw new InventoryError("Cannot read OCC inventory. Check the control plane origin, network and TLS.");
  }
}
