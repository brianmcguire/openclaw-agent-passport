import { createHash } from "node:crypto";
import { join } from "node:path";
import { InventoryError, loadOcc, type OccConfig } from "./occ.js";
import { InputError, readRecords, saveRecord } from "./store.js";
import type { InventoryAgent, Registry } from "./types.js";

function object(input: unknown): Record<string, unknown> | undefined {
  if (input && typeof input === "object" && !Array.isArray(input)) return input as Record<string, unknown>;
}
function label(value: unknown) {
  return typeof value === "string" ? value.trim().slice(0, 200) : "";
}

// Deliberately project only public roster fields. Do not forward workspace paths,
// avatar URLs, admission errors, local file contents or full Gateway settings.
export function localInventory(payload: unknown): InventoryAgent[] {
  const agents = object(payload)?.agents;
  const invalid = new InventoryError("The Gateway returned an incomplete or invalid agent list.");
  if (!Array.isArray(agents) || agents.length > 2000) throw invalid;
  const seen = new Set<string>();
  const visible: InventoryAgent[] = [];
  for (const input of agents) {
    const row = object(input);
    if (!row || !label(row.id) || row.id !== label(row.id) || seen.has(row.id as string)) throw invalid;
    if (row.kind === "system") continue;
    const id = String(row.id);
    seen.add(id);
    const model = label(object(row.model)?.primary);
    visible.push({
      id,
      name: label(row.name) || label(object(row.identity)?.name) || id,
      runtime: row.status === "degraded" ? "Degraded" : "Configured",
      ...(model ? { model } : {}),
    });
  }
  return visible;
}

interface Dependencies {
  directory: string;
  enterprise?: OccConfig;
  listLocal: () => Promise<InventoryAgent[]>;
}

type SaveRequest = Record<string, unknown>;
type Result = Registry | { error: string };

export function registryService({ directory, enterprise, listLocal }: Dependencies) {
  const source = enterprise ? "Enterprise" : "Gateway";
  // Isolate records across control planes even if namespace and agent IDs collide.
  const sourceKey = enterprise
    ? createHash("sha256")
        .update(JSON.stringify([URL.parse(enterprise.baseUrl)?.origin, enterprise.namespaceId]))
        .digest("hex")
    : "gateway";
  const file = join(directory, `agent-passport-${sourceKey}.json`);
  return async (authorized: () => boolean, save?: SaveRequest): Promise<Result> => {
    const denied = { error: "Your Gateway session changed. Reconnect and refresh the register." };
    try {
      if (!authorized()) return denied;
      if (save && (save.sourceKey !== sourceKey || typeof save.id !== "string")) {
        return { error: "Inventory source changed. Refresh the register before editing." };
      }
      const inventory = enterprise ? await loadOcc(enterprise) : await listLocal();
      if (!authorized()) return denied;
      const checkedAt = new Date().toISOString();
      const records = await readRecords(file);
      if (save) {
        const agent = inventory.find((row) => row.id === save.id);
        if (!agent) return { error: "Agent is no longer visible. Refresh the register." };
        const saved = await saveRecord(file, agent.id, save.version, save.fields, authorized);
        records.set(agent.id, saved);
      }
      if (!authorized()) return denied;
      return {
        source,
        sourceKey,
        checkedAt,
        ...(enterprise ? { namespace: enterprise.namespaceId } : {}),
        agents: inventory.map((row) => ({ ...row, passport: records.get(row.id) })),
      };
    } catch (error) {
      if (error instanceof InputError || error instanceof InventoryError) return { error: error.message };
      return {
        error:
          "Could not access Agent Passport records. Check the Gateway state directory and file permissions.",
      };
    }
  };
}
