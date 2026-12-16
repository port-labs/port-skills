# Cursor managed agent stage (`cursor_managed_agent`)

Use this executor to run a [Cursor Cloud Agents](https://docs.port.io/agent-management/external-agents/cursor-cloud-agents/)
integration turn as a factory line stage. Install the
`cursor-cloud-agents` integration first.

## Line spec: `executor_settings`

Set `executor` to `cursor_managed_agent` on the stage. Settings:

| Property | Required | Meaning |
|---|---|---|
| `installation_id` | Resolved at save | Cursor Cloud Agents installation. Auto-filled when the org has one; pick explicitly when there are several. |
| `repository` | One of repo or PR | GitHub repository URL for a **new** agent when the try does not continue an existing agent. |
| `prUrl` | One of repo or PR | GitHub pull request URL; alternative to `repository` / `ref`. |
| `ref` | Optional | Branch, tag, or commit with `repository`. |
| `model` | Optional | Cursor model id string or object (for example `{"id": "composer-2.5"}`). |
| `autoCreatePr` | Optional | When true, Cursor may open a PR when the agent finishes. |
| `session` | Optional (default `{}`) | Extra fields merged into the Cursor `trigger_agent` request `config` (shallow merge at the integration). |
| `execution_identity` | **Required** | `{ "type": "service_account", "identifier": "<service-account-email>" }`. Must be an existing org service account. Port passes this to the integration as `executionIdentity` and sets `enablePortMcp` so the agent gets Port MCP for `report_work_item`. |

Validation failures you will see at line save time:

- Neither `repository` nor `prUrl` is set.
- `execution_identity` is missing.
- The identifier is not a service account or does not exist.
- `installation_id` is wrong, or Cursor is not installed, or multiple installations exist and none was chosen.

## How a try runs

Port's software-factory system workflow drives the integration:

1. **New agent** — when `continue_session` on the stage run is empty, Port
   calls `cursor-cloud-agents` `trigger_agent` with `reportCompletion: true`,
   `enablePortMcp: true`, the rendered stage prompt, and your
   `repository` / `ref` / `prUrl` / `model` / `autoCreatePr` / `session`
   fields.
2. **Follow-up** — when retrying after `failed` or `needs_info`, Port may set
   `continue_session` to the previous try's Cursor agent id and call
   `trigger_agent` with `agentId` plus a new prompt.
3. **Stop / cancel** — if a try is cancelled or errors after the agent id was
   recorded, Port may call `cancel_agent` on that id.

Continuation rules (all must hold):

- Same stage identifier as the previous try.
- Previous outcome is `failed` or `needs_info`.
- Same `executor` (`cursor_managed_agent`).
- Same `installation_id` and same `execution_identity` as the previous try's
  config.
- Previous try recorded a `cursorAgent` (or generic agent session mapped to
  Cursor).

Changing repository, PR, installation, or service account starts a **new**
agent instead of continuing.

## What the agent must do

Port injects instructions to call `report_work_item` on the open work item and
stage run. The agent must report a terminal `outcome` before it ends; otherwise
the try fails.

Port MCP is injected for the service account in `execution_identity`. Without
that service account, save-time validation fails — unlike Claude stages where
`execution_identity` is optional.

## Catalog links

The integration registers Cursor agents in the context lake (`cursor_agent`
blueprint). A stage run links via relation `cursor_agent` when the try
records an agent id. The stage run response field is `cursorAgent`; reports
may pass `cursor_agent` in the report body.

## Distinction from workflow integration actions

Factory stages configure `executor_settings` on the line. Port **workflows**
use integration action nodes with `integrationProvider: cursor-cloud-agents`;
field names overlap (`repository`, `prUrl`, `model`) but the hosting surface
and runtime (factory system workflow vs your workflow graph) differ. For
workflow nodes only, see `port-workflows`
[integration-cursor.md](../../port-workflows/references/integration-cursor.md).

## Pitfalls

| Symptom | Likely cause |
|---|---|
| Save error on `execution_identity` | Missing, not a service account, or typo in identifier. |
| Save error on `repository` / `prUrl` | Neither set for a stage that launches new agents. |
| Try fails: agent ended without reporting | Agent never called `report_work_item` with a terminal outcome. |
| New agent every retry | Outcome was `success`, stage changed, or installation / identity / repo changed so continuation was not allowed. |
| Port MCP tools unavailable in the agent | `execution_identity` not set to a service account, or integration could not enable MCP for that identity. |
| Multiple Cursor installations | Set `installation_id` explicitly on the stage. |