# Agent Passport operations

## Decide who may see the register

Both `agent-passport.list` and `agent-passport.save` require `operator.admin`. In [Enterprise mode](enterprise.md), the Gateway uses one OpenClaw Control Plane (OCC) service key. **Every Gateway administrator can see the inventory visible to that key and edit its local passport details.** The plugin does not check each viewer's individual OCC permissions. Use a narrowly scoped key and separate Gateways with independent state directories for groups with different visibility requirements.

Keep credentials, customer data and sensitive case details out of passport fields. Use team names and references to approved internal records. The Gateway stores these fields as plain text. Protect the state directory, backups and any exported reports accordingly.

## Interpret a passport

- **Inventory** comes from the selected source at refresh or save time. Gateway mode omits system agents. OCC reports the requested runtime state, active revision ID when available and selected enabled plugins when readable. Check deployment status and tool results separately before relying on an integration.
- **Governance details** are administrator declarations. Changing lifecycle, risk or approval requirements has no effect on runtime permissions, deployment or approval enforcement. Review dates use UTC calendar days. Saving updates the modification time and preserves the review dates you entered.
- **Coverage** depends on the source and its permissions. A missing agent may have become invisible. Verify the agent ID and permissions before treating an absence as deletion.

## Locate and back up records

Use the Gateway process's effective OpenClaw state directory, including any `OPENCLAW_STATE_DIR` override. A dashboard on another computer uses the Gateway's files.

| Source | File in the state directory |
| --- | --- |
| Gateway | `agent-passport-gateway.json` |
| Enterprise | `agent-passport-<sourceKey>.json` |

The Enterprise source key is the SHA-256 hex digest of the JSON array containing the normalized OCC origin and namespace ID. Rotating the service key leaves the filename unchanged. To identify the file, substitute your origin and namespace in this command. No credential is needed.

```sh
node --input-type=module - "https://occ.example.org" "ns_123e4567-e89b-42d3-a456-426614174000" <<'JS'
import { createHash } from "node:crypto"
const [, , origin, namespace] = process.argv
const key = createHash("sha256").update(JSON.stringify([new URL(origin).origin, namespace])).digest("hex")
console.log(`agent-passport-${key}.json`)
JS
```

Each UTF-8 JSON file has `schema` set to `1` and a `records` array. Each row holds one agent `id`, the current passport fields, a UUID `version` for detecting conflicting edits and a UTC `updatedAt` timestamp. The limit is 10,000 rows or 16 MiB per file. The plugin retains no edit history. A missing file starts an empty register of annotations.

Back up committed JSON files to private, encrypted storage on a schedule that matches your recovery needs. Preserve the source mapping, Gateway service account ownership and owner-only permissions (`0600` on POSIX). A sibling `.json.lock` file contains a pending write and may hold the entire register. Exclude it from routine backups.

## Troubleshoot

| Symptom | Operator action |
| --- | --- |
| OCC inventory unavailable | Check the Gateway service environment, key, read grants, origin, TLS and namespace. Failed lookups block saves. Enterprise mode never falls back to the local roster. |
| Passport or source changed | Refresh, reopen the exact agent and compare current fields before reapplying edits. After a disconnect or uncertain save, check the saved values first. |
| Storage busy | Retry after another save completes. If it persists after a crash, follow the offline procedure below. |
| Records unavailable | Check the state directory, ownership, file size, disk space and UTC clock. A symlink or invalid record blocks the entire file. Preserve the original before restoring a known good copy. |

## Restore, recover a lock or remove stale records

An agent leaving the visible inventory does not erase its passport. Reusing the same ID within a source can bring back the old details. There is no automatic purge or dashboard deletion.

1. Stop every Gateway process writing to this state directory. Confirm the source and create a protected backup of the committed file before maintenance.
2. For an interrupted write, move the orphaned `.json.lock` to private quarantine after confirming all writers have stopped. Leave the committed JSON in place. Never promote an unverified staging file.
3. For recovery, restore the last known good file for the exact source. For retention cleanup, verify each retired ID against the authoritative inventory and remove only its complete row from a private working copy of `records`. Preserve the schema and every remaining field. Apply your retention policy to older backups and quarantined files too.
4. If replacing the file, install the prepared regular file with the Gateway owner's permissions using an atomic rename in the same directory. Restart the Gateway, refresh Agent Passport and verify a known agent's owner and review dates. If validation fails, stop the Gateway and restore the last known good backup.
