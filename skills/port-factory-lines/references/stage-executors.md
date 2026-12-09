# Stage executors

A stage's `executor` names who runs it. The line spec stores per-stage
`executor_settings` (shape depends on `executor`), plus `checkpoints`,
`max_tries`, and `timeout`.

## Shared managed-agent behaviour

Claude, Devin, Factory.ai, Foundry, and Cursor executors share most runtime
rules:

- Port appends **report instructions** to the stage prompt: call
  `report_work_item` with the work item and open stage run identifiers;
  send `progress` and draft `artifacts` while working; finish with
  `outcome` `success`, `needs_info`, `changes_requested`, or `failed`.
- The agent's chat answer is **not** the stage outcome (`answer: ignored`);
  only `report_work_item` moves the work item.
- If the agent stops without reporting, the try fails with a message that
  `report_work_item` was never called.
- **Session continuation**: when a try ends with `failed` or `needs_info`,
  the next try on the same stage may continue the same vendor session/agent
  if installation, identity, and executor-specific keys still match the
  previous try.

Install the vendor integration before saving a line that references it. When
the org has exactly one installation, save auto-fills `installation_id`; with
several, you must set `installation_id` explicitly; with none, validation
fails.

## Executor-specific settings (summary)

| Executor | Integration type | Notable `executor_settings` |
|---|---|---|
| `claude_managed_agent` | `claude-managed-agents` | `agent_id`, `environment_id`, optional `session`, optional `git_access_token`, optional `execution_identity` |
| `devin_managed_agent` | `devin` | `installation_id`, playbook/repos/session fields per line schema |
| `factory_ai_managed_agent` | `factory-ai` | `installation_id`, exactly one of `environment_id` or `computer_id`, optional `model` |
| `foundry_managed_agent` | Azure integration | Project/agent identifiers per line schema |
| `cursor_managed_agent` | `cursor-cloud-agents` | `repository` or `prUrl`, **required** `execution_identity` (service account), optional `ref`, `model`, `autoCreatePr`, `session` — see [cursor-managed-agent.md](cursor-managed-agent.md) |
| `custom_workflow` | (workflow id) | `workflow`, optional `mode`, assignees for human notify |
| `human` | — | Assignees / notify settings |
| `none` | — | Empty settings |

## Stage runs and vendor entities

Successful tries link the stage run to vendor catalog entities where the
integration creates them, for example:

- Claude → `claude_session` (+ generic `_agent_session` when present)
- Devin → `devin_session`
- Factory.ai → `factory_session`
- Cursor → `cursor_agent` (+ generic `_agent_session` when present)

Reports and the system workflow may also set `executor_url` on the stage run.

## `report_work_item` executor fields

When reporting on behalf of an executor (or when the system workflow reports
a final webhook), the body may include vendor session identifiers:

| Field | Used for |
|---|---|
| `claude_session` | Claude managed agent |
| `devin_session` | Devin |
| `factory_session` | Factory.ai |
| `cursor_agent` | Cursor cloud agent id |
| `executor_url` | Link to the agent run in the vendor UI |

Agents with Port MCP should use the tool instead of calling the REST route
directly unless you are mirroring the system workflow.