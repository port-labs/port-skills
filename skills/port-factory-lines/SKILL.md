---
name: port-factory-lines
description: "Build and troubleshoot Port factory lines (the software factory): governed end-to-end flows with work items, stages, checkpoints, stage runs, and stage executors such as Claude, Devin, Factory.ai, Foundry or Cursor managed agents, custom Port workflows, people, or no executor. Use when asked to 'configure a factory line', 'add a Cursor stage to a factory line', 'set cursor_managed_agent executor settings', 'why did my factory stage fail validation', 'report_work_item on a factory line', 'continue a Cursor agent between stage tries', or 'install Cursor Cloud Agents for software factory'. Node-based Port workflows in the workflow editor belong to port-workflows; integration mapping YAML belongs to port-integrations."
license: MIT
compatibility: "Claude Code, Cursor, Codex CLI, GitHub Copilot"
metadata:
  version: "1.0.0"
  author: port-labs
  repository: https://github.com/port-labs/port-skills
  tags: port,factory-lines,software-factory,executors,reference
  summary: Configure factory line stages and managed-agent executors
---

# Factory lines

Factory lines are Port's governed flows for engineering work: a work item
enters a line, moves through ordered stages, and leaves when the line
finishes. Each stage names an **executor** (an external agent, a Port
workflow, people, or nothing) and checkpoints that gate progress.

Factory lines are in closed beta; see [factory lines overview](https://docs.port.io/factory-lines/overview/).

## Prerequisites

- Go over the `port-getting-started` skill if this is your first time
  working with Port.
- A factory-line-enabled organization. Contact Port support if factory
  home is not available.
- For agent executors, install the matching integration first (`port-integrations`
  nested `port-install-integration` when you need a full install walkthrough).
- With Port's MCP server connected, agents on a stage can call
  `report_work_item`; search `search_port_knowledge_sources` for API details
  this skill does not spell out.

## How to work with factory lines

1. **Learn the moving parts** — work items, stages, tries (stage runs),
   artifacts, and how executors differ from line workflows. See
   [references/overview.md](references/overview.md).
2. **Pick and configure a stage executor** — especially managed agents
   (`claude_managed_agent`, `devin_managed_agent`, `factory_ai_managed_agent`,
   `cursor_managed_agent`, `foundry_managed_agent`). See
   [references/stage-executors.md](references/stage-executors.md).
3. **Wire a Cursor cloud agent stage** — integration install, required
   `executor_settings`, session continuation, Port MCP, and validation errors.
   See [references/cursor-managed-agent.md](references/cursor-managed-agent.md).

## Out of scope

- Port workflow graphs (triggers, nodes, JQ between nodes): `port-workflows`.
- Cursor integration actions inside a workflow node (not a factory stage):
  `port-workflows` [integration-cursor.md](../port-workflows/references/integration-cursor.md).
- Blueprint design for non-factory catalog data: `port-blueprints` /
  `port-context-lake`.

## Gotchas

- A managed agent stage is not done until the agent calls `report_work_item`
  with a terminal outcome; ending the agent without that call fails the try.
- `execution_identity` on Cursor stages must be a **service account** so Port
  can inject Port MCP (`enablePortMcp`); a user email is rejected at save time.
- Factory lines and workflow integration actions share integrations (for example
  `cursor-cloud-agents`) but use different configuration surfaces: stage
  `executor_settings` on the line, not workflow node JSON.