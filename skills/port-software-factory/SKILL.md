---
name: port-software-factory
description: "Configure and troubleshoot Port's AI software factory and factory lines: line and stage JSON, stage executors (managed agents, human gates, custom Port workflows), how a stage workflow reports completion through POST /v1/factory/work-items/:id/report or through sub-workflow mode, work-item outcomes, artifacts, and stage runs. Use when asked to 'set up a factory line', 'configure a custom workflow stage on a factory line', 'subworkflow executor on a factory line', 'why does my factory stage workflow need to report', 'report_work_item on a factory line', or 'stop a factory stage run while a custom workflow is still running'. Workflow JSON authoring belongs to port-workflows; catalog modeling belongs to port-blueprints and port-context-lake."
license: MIT
compatibility: "Claude Code, Cursor, Codex CLI, GitHub Copilot"
metadata:
  version: "1.0.0"
  author: port-labs
  repository: https://github.com/port-labs/port-skills
  tags: port,software-factory,factory-lines,reference
  summary: Configure factory lines, stage executors, and custom workflow completion
---

# Software factory and factory lines

Factory lines are Port's governed end-to-end flows for engineering work. Each line
orders stages; each stage names an executor (agent, workflow, or person), records
artifacts and stage runs, and applies checkpoints before the work item advances.

This skill is reference guidance for line configuration and factory execution
behavior. For workflow graphs a stage calls, use `port-workflows`; for the context
lake a stage reads, use `port-context-lake` and `port-blueprints`.

## Prerequisites

- Go over the `port-getting-started` skill first if this is your first time working
  with Port.
- Factory lines are in closed beta; confirm your organization has access before
  you apply line configuration.
- If Port's MCP server is connected, search `search_port_knowledge_sources` for
  factory API shapes, MCP tools such as `report_work_item`, and anything this skill
  does not spell out.

## How to work with factory lines

1. **Scope the line and its stages.** Decide what work enters, the ordered stages,
   and the outcome. See [references/lines-and-stages.md](references/lines-and-stages.md).
2. **Pick and configure each stage executor.** Match managed agents, human gates, or
   `custom_workflow` to the job; set `executor_settings` (including workflow id and
   mode). See [references/stage-executors.md](references/stage-executors.md).
3. **Wire a custom workflow stage to completion.** Choose standalone reporting
   (`POST .../report`) or `subworkflow` mode where the factory system workflow runs
   the stage workflow and reads its answer. See
   [references/custom-workflow-completion.md](references/custom-workflow-completion.md).
4. **Report or recover a running stage.** Shape report bodies correctly (including
   nullable `questions`), and understand how child workflow runs link before a try
   records `executor_url`. See
   [references/reporting-and-recovery.md](references/reporting-and-recovery.md).

## Common pitfalls

| Symptom | Cause | Fix |
|---|---|---|
| Stage instructions tell the workflow to `POST .../report` but you chose `subworkflow` | Sub-workflow stages return their answer through workflow completion; Port does not add report instructions | Set `executor_settings.mode` to `subworkflow` only when the workflow is designed as a child run with a workflow trigger; see [references/custom-workflow-completion.md](references/custom-workflow-completion.md) |
| Report API rejects `questions` | The system workflow may send `null` when a sub-workflow returned no questions; your client must accept null | Omit `questions` or send an array; do not require a non-null array in your integration |
| Stopping a stage leaves a custom workflow running | Before the try records `executor_url`, Port tracks the child run on the system workflow step (`childRuns`) | Wait for linkage or cancel the child run from the linked workflow run; see [references/reporting-and-recovery.md](references/reporting-and-recovery.md) |
| Confused with Port workflow sub-workflows | Factory `subworkflow` mode is how a **factory line stage** runs **your** workflow inside the factory system workflow, not the generic Execute workflow node | Use `port-workflows` for parent/child workflow graphs; use this skill for line `executor_settings` |

## References

- [references/lines-and-stages.md](references/lines-and-stages.md): line shape, stages, work items, stage runs, artifacts.
- [references/stage-executors.md](references/stage-executors.md): executor types and `executor_settings`.
- [references/custom-workflow-completion.md](references/custom-workflow-completion.md): `custom_workflow` standalone vs `subworkflow` mode.
- [references/reporting-and-recovery.md](references/reporting-and-recovery.md): report API fields, outcomes, and stop/cancel behavior.