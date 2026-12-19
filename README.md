# Agent Passport for OpenClaw

Find the team responsible for each agent, see which agents handle sensitive data, and prepare an ownership review. Agent Passport adds a searchable **Pages → Agent Passport** dashboard to the OpenClaw Control UI. It can read a standard Gateway roster or one [OpenClaw Enterprise](https://openclaw.ai/enterprise) namespace.

![Agent register with ownership, risk and review filters, shown with fictional agents](docs/images/register.png)

This community plugin was tested on a local Gateway and with a simulated Enterprise namespace. [Verify your own pilot](docs/enterprise.md#3-verify-with-one-pilot) before rolling it out.

The dashboard runs on an administrator-operated OpenClaw Gateway. It reads Enterprise inventory through the OpenClaw Control Plane (OCC) API. Administrators record ownership and review details on the Gateway. There are no model calls, background scans or writes to OCC.

[Enterprise setup](docs/enterprise.md) · [Backup and recovery](docs/operations.md) · [Example passport](docs/images/passport.png) · [Mobile layout](docs/images/mobile.png)

## Who benefits

| Use case | What to do | Expected outcome |
| --- | --- | --- |
| A team reorganizes | Choose **Missing owner**, then **Production**. Verify responsibility with the incoming team and update the affected passports. | A shorter list of unowned production agents and a named contact for each reassigned agent. |
| Security reviews elevated risk | Choose **High or critical** and **Overdue**. Inspect data classification, systems and approval notes. | A focused list for follow-up, including each agent’s ID and review date. |
| IT plans a system change | Search for a system such as SAP. Open each match and confirm the dependency with the technical owner. | A starting list of affected teams. The list depends on what reviewers recorded. |
| A pilot moves to production | Verify live access and approvals separately. Record the outcome, owner, stage and next review in the passport. | The production register reflects the handoff, with a date for the next review. |
| The governance team prepares its monthly meeting | Choose **Due soon**, then **Export CSV**. | A spreadsheet of matching agents across all pages, ready for the authorized reviewers. |

## Choose your source

| Mode | Where inventory comes from | Setup |
| --- | --- | --- |
| Gateway | Non-system agents visible to the current administrator through `agents.list`. | Default. No external credential. |
| Enterprise | Agents visible to a dedicated service identity in one OCC namespace. | Follow the [Enterprise connection guide](docs/enterprise.md) before entering records. |

**Access matters.** Both reading and saving require `operator.admin`. In Enterprise mode every administrator of this Gateway shares the scope of the configured OCC identity. Choose a dedicated, narrowly scoped identity and restrict access to the administrative Gateway. Keep separate Gateways for independent audiences. The dashboard is a Gateway plugin, separate from the OCC console and managed-agent plugin catalogs.

## Install

Use OpenClaw **2026.12.15 or later** on the Gateway host with Node.js **24.16+ on the 24.x line or 26.1+**. The tested host version is 2026.12.15. Review plugin code and capabilities before installation. Native plugin UI runs in the same origin as the signed-in Control UI.

### Install from ClawHub

Run on the Gateway host. Review the [Agent Passport listing](https://clawhub.ai/brianmcguire/plugins/openclaw-agent-passport) before accepting capabilities.

```sh
openclaw plugins install clawhub:@brianmcguire/openclaw-agent-passport@0.1.0 --accept-capabilities
openclaw plugins inspect agent-passport --json
```

### Install the packaged release

Alternatively, download the archive from [GitHub Releases](https://github.com/brianmcguire/openclaw-agent-passport/releases/tag/v0.1.0). From the directory containing that file, run the following commands on the Gateway host.

```sh
openclaw plugins install ./brianmcguire-openclaw-agent-passport-0.1.0.tgz --accept-capabilities
openclaw plugins inspect agent-passport --json
```

### Open and verify the page

1. Confirm the plugin ID is `agent-passport` and the plugin is enabled. If you maintain a plugin allowlist, include this ID and preserve existing entries. If installation reports that activation is pending, restart the Gateway through its normal service controls.
2. For Enterprise, configure the read-only [OCC connection](docs/enterprise.md). For Gateway mode, leave the plugin configuration empty.
3. Open the **Control UI served by that Gateway** over HTTPS or trusted localhost. In the OpenClaw desktop app, open the connected Gateway's dashboard. Choose **Pages → Agent Passport**. The page route is `/plugin?plugin=agent-passport&id=register`.
4. Confirm the source label, check time and visible agent IDs. New agents start with no owner, an unassigned stage, unrated risk and an unscheduled review. The plugin never seeds your register with sample data.
5. Select an agent, verify its full ID, then choose **Edit passport**. Enter the business owner and next review date, then **Save passport**. Select **Refresh** and reopen the agent. The values should persist and the missing-owner count should decrease if the agent was unassigned.

If the page is missing, verify the host version, plugin activation, same-origin connection and administrator account. Check whether `gateway.controlUi.experimental.customPlugins` was explicitly disabled. See [OpenClaw native UI requirements](https://docs.openclaw.ai/plugins/feature-plugins#enable-custom-plugin-ui).

## Worked example for Finance

A procurement team wants to identify who can explain an invoice discrepancy before a payment run. Open the existing invoice agent and record these fictional values after confirming them with its owners.

| Field | Example |
| --- | --- |
| Business owner | Finance Operations |
| Technical owner | AI Platform Engineering |
| Business purpose | Reconcile supplier invoices against purchase orders and flag discrepancies for the payments team. |
| Lifecycle | Production |
| Risk | High |
| Data classification | Confidential |
| Connected systems | SAP, SharePoint, Outlook |
| Human approval | Finance must approve every payment release. |
| Last review | September 18, 2026 |
| Next review | December 11, 2026 |

With the inventory checked on December 19, 2026, the agent appears under both **High or critical** and **Overdue reviews**. Search for **SAP** to find the recorded dependency. After the team actually completes the review, enter the review date and the next agreed date. Saving the record alone never advances a review or changes the agent’s payment permissions.

## Use the register

- **Summary cards** always count the full visible inventory. Choose one to start a new filter, then narrow it with search, lifecycle, risk or review status. Choose **All agents** or **Clear filters** to reset. The same agent can count toward multiple cards.
- **Search** covers agent names and IDs, both owners, purpose, systems, classification, configured model and visible plugin IDs. Sort a desktop list by choosing a column heading. Select the heading again to reverse direction.
- **Review dates** use the UTC day at the last inventory check. Earlier dates are overdue. Today through 30 days ahead is due soon. Later dates are scheduled. Blank dates are unscheduled. Last review cannot be in the future. If both dates are entered, next review must be later.
- **Refresh** fetches the current inventory. A save checks that the agent is still visible and that another editor has not changed the passport. If a conflict appears, refresh and compare the latest values before saving again.
- **Export CSV** downloads all matching rows in the current sort order to the browser, including full IDs, governance fields and source metadata. The export includes sensitive organizational information. Store and distribute it under your access policy. Spreadsheet formula prefixes are escaped.
- **Partial records** are supported. Owner fields accept up to 120 characters each. Purpose, systems and approval notes accept up to 500 characters each. Whitespace is normalized. Use team names and short descriptions. Keep secrets, customer records and personal case details out of these fields.

## Scope and trade-offs

Ownership, lifecycle, risk, classification, connected systems, approval instructions and dates are administrator declarations. Verify actual permissions, deployed tools and approval controls independently. An active revision ID indicates a selection in OCC. It does not prove runtime health. The dashboard does not certify compliance, revoke access, send reminders or keep an edit history.

The inventory is checked on page load, reconnect, refresh and save. The register supports up to 2,000 visible agents. Passport records are stored as private, unencrypted JSON on the Gateway. Losing visibility hides a record and preserves it on disk. See [operations and retention](docs/operations.md) for file limits, collision handling, stale locks and recovery.

## Build and test from source

```sh
npm ci --ignore-scripts
npm run check
npm pack
```

The build compiles the Gateway module and bundles the page and CSS. The tests exercise the OCC HTTP contract, inventory projection, source isolation, permissions, record validation, concurrent edits, UTC review boundaries, search and CSV handling. Tests use fictional data and temporary files. No Enterprise key is needed. Install the resulting archive on an isolated Gateway and follow the verification steps above before rollout.

## Disable or remove

Run `openclaw plugins disable agent-passport` and apply any requested Gateway restart. To remove the plugin, run `openclaw plugins uninstall agent-passport` and review the listed changes. Remove the dedicated OCC secret from the service environment and revoke its key when unused. Review retained passport files, exports and backups under your retention policy.

## License

MIT. See [LICENSE](LICENSE).
