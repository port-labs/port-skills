---
name: port-factory
description: "Configure and troubleshoot Port factory lines: stages, executors (Claude, Devin, Factory.ai, Grok Build cloud, Foundry, GitHub CI managed agent, custom workflow, human, or none), checkpoints, work items, stage runs, instructions with {{ }} templates, spend limits, and Port MCP `report_work_item` / `upsert_factory_stage`. Use when asked to 'set up a factory line', 'add a stage to a factory line', 'make a stage run a GitHub CI agent', 'configure github_ci_managed_agent', 'why did my factory stage fail without reporting', 'fix factory executor_settings', or 'have an agent file work on a line'. Workflows used as stage executors belong to port-workflows; github-ocean installation belongs to port-integrations; blueprint JSON mechanics belong to port-blueprints."
license: MIT
compatibility: "Claude Code, Cursor, Codex CLI, GitHub Copilot"
metadata:
  version: "1.0.0"
  author: port-labs
  repository: https://github.com/port-labs/port-skills
  tags: port,factory,factory-lines,stages,executors,reference
  summary: Configure factory lines, stages, and executors including GitHub CI agents
---

# Port factory lines

A factory line is Port's governed, end-to-end path for one kind of engineering
work. Work enters as a **work item**, moves through ordered **stages**, and
each stage's **executor** (managed agent, workflow, person, or none) runs one
**try** at a time until checkpoints pass or the stage runs out of tries.

## Prerequisites

- Go over the `port-getting-started` skill first if this is your first time
  working with Port.
- Factory lines are in closed beta; your organization needs access from Port.
- When Port's MCP server is connected, read and change lines with
  `get_factory_line` and `upsert_factory_stage`, and drive work with
  `report_work_item`, `get_work_item`, `retry_work_item`, and related
  factory tools. Search `search_port_knowledge_sources` for anything this
  skill doesn't cover.
- Custom workflow stages need a published workflow (`port-workflows`). GitHub
  CI managed agent stages need the GitHub Ocean integration installed
  (`port-integrations`, integration id `github-ocean`).

## Configure a line

1. **Learn the moving parts** — work items, stage runs, artifacts, and line
   workflows vs stage executors. Read
   [references/overview.md](references/overview.md).
2. **Add or edit stages** — identifiers, instructions, tries, timeouts, spend
   limits, and takeover. Read
   [references/stages.md](references/stages.md).
3. **Set the executor** — pick `executor` and `executor_settings`, including
   `github_ci_managed_agent` for agents that run in GitHub Actions via Ocean.
   Read [references/executors.md](references/executors.md).
4. **Wire reporting and sessions** — managed agents must call
   `report_work_item` before they finish; GitHub CI stages link
   `github_ci_session` on the report. Read
   [references/reporting-and-sessions.md](references/reporting-and-sessions.md).

## Gotchas

- A try that ends without `report_work_item` fails and consumes a try, including
  GitHub CI runs that exit when the workflow finishes but never report.
- `github_ci_managed_agent` is only available when Port enables the GitHub CI
  managed agent executor for your organization.
- GitHub CI stages require `agent_id` (an `_agent` from your registry) and
  `repository` (the GitHub repo URL the CI agent uses). With multiple GitHub
  Ocean installations, set `installation_id` or validation fails at save time.
- Session continuation on retry reuses the same GitHub CI session only when
  `installation_id`, `agent_id`, and `execution_identity` are unchanged.
- Editing a stage applies from its next try; reordering stages does not move
  work items backward.
- Custom workflow executor stages cannot use a workflow that is already the
  line's own line workflow.

## References

- [references/overview.md](references/overview.md): factory concepts, work item
  states, and what belongs on a line vs in the context lake.
- [references/stages.md](references/stages.md): stage JSON fields, instructions,
  tries, timeouts, spend limits, and MCP creation.
- [references/executors.md](references/executors.md): every `executor` value and
  `executor_settings`, including `github_ci_managed_agent`.
- [references/reporting-and-sessions.md](references/reporting-and-sessions.md):
  `report_work_item` outcomes, executor session fields, and GitHub CI session
  links on stage runs.