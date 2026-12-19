# Connect an OpenClaw Enterprise namespace

Use this setup when a governance team needs to review agents from a single OpenClaw Enterprise (OCE) namespace. Install [Agent Passport](../README.md) on an administrator-operated OpenClaw Gateway with network access to the OpenClaw Control Plane (OCC). The dashboard lives in that Gateway's Control UI. No installation on individual managed agents is required.

**Choose the trust boundary first.** Everyone with `operator.admin` on this Gateway can see the same inventory and edit its passports. OCC checks one shared service identity. A viewer’s personal OCC permissions do not limit this view. Use separate administrative Gateways and state directories for audiences that must stay separate. Restrict who can edit Gateway configuration, install code, inspect the process environment or access the host.

## 1. Prepare read-only access

1. In OCC, identify the namespace by ID. Pick a known pilot agent in that namespace and a second agent that should stay outside the review.
2. Have an IAM administrator create a dedicated non-Agent ServicePrincipal in the namespace. Grant `read` on that namespace and separately grant `read` on each agent in the review. The connector requires no deploy, operate, revision, credential-source or installation administrator grant. See [OCC authorization](https://github.com/openclaw/openclaw-enterprise/blob/main/docs/reference/authorization.md#manage-namespace-policy).
3. In the OCC console open **Settings → Service API keys**, select the namespace and principal, and issue a short-lived key. Record its expiry for rotation. Download the file once to private storage. See [Service API keys](https://github.com/openclaw/openclaw-enterprise/blob/main/docs/reference/authentication/service-api-keys.md).
4. Through your service manager or secrets manager inject the raw `data.key` string from the issuance response into `AGENT_PASSPORT_OCC_KEY` in the **Gateway process** environment. Keep the downloaded JSON file, key and authorization headers out of the repository, plugin settings, logs and screenshots. An interactive shell export alone will not update an already running service.

## 2. Configure the Gateway

Merge this example into the existing Gateway configuration. Replace the example origin and namespace ID. Preserve other plugin entries and any required allowlist.

```json
{
  "plugins": {
    "entries": {
      "agent-passport": {
        "enabled": true,
        "config": {
          "enterprise": {
            "baseUrl": "https://occ.example.org",
            "namespaceId": "ns_123e4567-e89b-42d3-a456-426614174000",
            "tokenEnv": "AGENT_PASSPORT_OCC_KEY"
          }
        }
      }
    }
  }
}
```

- Use the direct HTTPS origin of the trusted OCC API, including its port if necessary. Paths, user credentials, query strings, fragments and redirects are rejected. Local development also accepts HTTP on `localhost`, `127.0.0.1` or `[::1]`.
- `namespaceId` takes the full `ns_` identifier with its lowercase version 4 UUID.
- `tokenEnv` names the variable. The prefix `AGENT_PASSPORT_OCC_` must be followed by 1–64 uppercase letters, digits or underscores. Restrict outbound access to the approved OCC origin and protect configuration changes as carefully as key access.

Validate your configuration with `openclaw config validate`. Restart the administrative Gateway through its normal service controls to load the new environment and settings.

## 3. Verify with one pilot

1. Open **Pages → Agent Passport** as a Gateway administrator. Confirm the Enterprise source and compare the visible agents with the expected list. The pilot should appear. The excluded agent should be absent. Investigate any mismatch before entering ownership records.
2. Open the pilot. Match its immutable agent ID against OCC. Two agents can have similar display names. If a revision appears, compare it with the agent’s active revision ID in OCC.
3. Enter a business owner and a next review date, save, then refresh. The same agent should retain both fields. The OCC configuration and revision should be unchanged.
4. Grant the inventory principal read access to additional approved agents through OCC IAM as the review scope grows. Refresh and reconcile the count with the intended scope each time.

**Example.** A finance team reviews a pilot invoice assistant. OCC shows a running request and a selected Google Workspace plugin. The reviewer names Finance Operations as owner, records that releasing payment requires human approval, and sets a quarterly review. The agent keeps its existing deployment and permissions. A separate operational check must confirm that payment approval is actually enforced.

## What comes from OCC

Each list or save requests `GET /namespaces/{namespaceId}/agents` with an `x-api-key` header. No browser cookies, agent prompts, passport fields or model calls are involved in the OCC request. Saving rechecks visibility and writes the passport only to the administrative Gateway. The connector neither updates OCC nor invokes any managed agent.

| Data | What the reviewer can conclude |
| --- | --- |
| Agent ID and name | The service principal could read this agent at the time of the request. |
| Requested state | OCC wants the workload running or stopped, or the resource is being deleted. Check deployment health separately. |
| Active revision ID | OCC selected this revision. A route can still be pending. |
| Selected plugins | These are enabled selections on the saved agent draft. Unreadable or omitted selections provide no evidence of tool access. Verify the deployed revision and actual tool behavior separately. |
| Model and systems | The agent list does not establish which model served a request or which systems the agent accessed. Record intended access in the passport and check runtime evidence separately. |

Only the projected inventory fields reach the dashboard. Raw OCC configuration, credential bindings and upstream error bodies are discarded. The Gateway keeps passport records separately per OCC origin and namespace, keyed by agent ID. Losing visibility or deleting an agent hides its row without erasing its local record. Apply your organization’s retention policy to state and backups.

## Limits and troubleshooting

The current [OCC OpenAPI contract](https://github.com/openclaw/openclaw-enterprise/blob/main/packages/contracts/openapi/occ-api.openapi.json) defines `listAgents` as one unpaginated response. The connector rejects unexpected pagination metadata, duplicate IDs, agents from another namespace, malformed records, responses above 8 MiB after decoding and inventories over 2,000 agents. Requests time out after 10 seconds. A failed check returns an error instead of silently switching to the local roster.

| Symptom | Action |
| --- | --- |
| Missing or empty list | OCC filters results by individual Agent read permissions. Check bindings and restrictions against your expected agents. An empty list alone cannot confirm an empty namespace. |
| Missing key or HTTP 401 | Check the actual Gateway service environment and key expiry. Supply the raw service key and restart the service after rotation. |
| HTTP 403 or 404 | Confirm the origin, namespace ID and exact read grants using the same service identity. |
| Redirect, TLS error or timeout | Use the direct OCC endpoint. Check DNS, approved egress and the Gateway host’s trust store. Keep certificate verification enabled. |
| Size or schema error | Narrow the review scope or compare the deployed API version with the contract. Never infer coverage from partial data. |

For rotation, issue a replacement key for the same principal, update the service environment, restart and verify the pilot before revoking the old key. To disconnect, remove the `enterprise` block, revoke the dedicated key and remove it from the service environment. Restart and verify that the source now shows Gateway. The previous Enterprise records remain separate.
