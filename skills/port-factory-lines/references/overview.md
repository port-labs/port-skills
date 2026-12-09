# Factory line concepts

Factory lines model one business process end to end (for example idea to
production or bug fix). Official overview:
[Factory lines](https://docs.port.io/factory-lines/overview/).

## Parts you configure

| Concept | What it is |
|---|---|
| Factory line | One process with its own stages, enabled/disabled as a unit (`_factory_line`). |
| Stage | A step with an executor, checkpoints, timeout, and retry policy (`_factory_stage` on the line spec). |
| Work item | A unit of work moving through the line (ticket, incident, idea). |
| Stage run (try) | One attempt at a stage; records outcome, tokens, cost, and executor session links (`_factory_stage_run`). |
| Checkpoint | Validates inputs/outputs or collects human input before the work item advances. |
| Artifact | Structured output attached to a try; checkpoints can require them. |
| Line workflow | Optional Port workflows triggered alongside the line (not the same as a stage's `custom_workflow` executor). |

## Executor kinds

Each stage sets `executor` to one of:

| `executor` value | Who runs the stage |
|---|---|
| `claude_managed_agent` | Claude Managed Agents integration |
| `foundry_managed_agent` | Azure AI Foundry agent |
| `devin_managed_agent` | Devin integration |
| `factory_ai_managed_agent` | Factory.ai Ocean integration |
| `cursor_managed_agent` | Cursor Cloud Agents integration |
| `custom_workflow` | A Port workflow you choose |
| `human` | People (assignees answer from factory home) |
| `none` | No automated runner (reporting-only / manual) |

Managed agents receive a rendered prompt for the try and are expected to call
Port MCP `report_work_item` while they work. See
[stage-executors.md](stage-executors.md).

## Permissions

Blueprint permissions on `_factory_line`, `_factory_stage`, and the work item
blueprint control who can edit lines and who can register, update, retry, or
cancel work. Human-input checkpoints restrict who can respond.