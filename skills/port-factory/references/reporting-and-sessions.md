# Reporting and executor sessions

Managed agent stages and human takeovers advance the line when an agent
calls **`report_work_item`** on Port MCP with the work item identifier,
artifacts, and an **outcome**. If the executor stops without reporting, the
try fails and uses one of the stage's tries (GitHub CI included: the workflow
may succeed in GitHub while the factory try still fails).

Official overview:
[Port MCP reporting](https://docs.port.io/factory-lines/build-factory-lines/stages/overview/#port-mcp-reporting).

## Outcomes

| Outcome | Effect |
| --- | --- |
| `success` | Output checkpoints run on artifacts; when they pass, the work item moves on. |
| `needs_info` | Opens questions; answering resumes the stage without consuming a try. |
| `changes_requested` | Sends work back per checkpoint configuration. |
| `failed` | Fails the work item unless the report sets `retry: true` for another try. |

Reports can include `reason`, `to`, `questions`, `retry`, and executor-specific
session identifiers (below).

## Session fields on `report_work_item`

When the agent knows the platform session id, pass it so Port links the stage
run to catalog entities and sets `executor_url` on the run.

| Field | Executor |
| --- | --- |
| `github_ci_session` | `github_ci_managed_agent` — GitHub CI agent session id from the workflow run. |
| `cursor_agent` | `cursor_managed_agent` |
| `devin_session` | `devin_managed_agent` |
| `factory_session` | `factory_ai_managed_agent` |
| `conversation_id` / platform-specific | Foundry and others per integration docs |
| `agent_session` | Generic agent session identifier when mirrored to `_agent_session` |

For GitHub CI, Port also relates `github_ci_session` on the stage run blueprint
when that relation exists, and may set `agent_session` to a normalized id derived
from the same session for cross-executor inventory.

Optional `executor_url` on the report overrides the default link Port builds
from the session entity.

## Instructions appended for GitHub CI

For `github_ci_managed_agent`, Port augments stage instructions with MCP
reporting guidance (same family as other managed agents) and notes that **Port
MCP is injected when the stage sets `execution_identity` to a service account**,
if the Ocean GitHub CI action supports `enablePortMcp`. Without MCP, the CI job
cannot call `report_work_item` and the try will fail when the job ends.

## Spend and metrics

Stages may set `spend_limit_usd` to cap cost per work item in that stage. Token
and cost metrics are recorded when the executor or integration reports them on
the try. GitHub CI spend rolls up with other factory executor spend when the
integration surfaces cost data.

## MCP factory tools (connected agents)

Typical flow for an agent working a line:

1. `get_work_item` — current stage, artifacts, and required outputs.
2. Do the work (local IDE, cloud agent, or CI).
3. `report_work_item` — artifacts, outcome, and session id fields such as
   `github_ci_session` when applicable.

To change line structure: `get_factory_line` then `upsert_factory_stage`.

Search `search_port_knowledge_sources` for the full MCP tool list and request
body schemas if your server version differs.