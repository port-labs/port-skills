---
name: port-factory-lines
description: "Set and operate spend limits on Port software factory lines: `line_monthly_spend_limit_usd`, `work_item_spend_limit_usd`, stage `spend_limit_usd`, limit mode `hold_new`, and work items that wait because a limit was reached. Use when asked to 'set a factory line spend limit', 'cap agent spend on a factory line', 'why is my work item waiting on a spend limit', 'raise the monthly budget on a factory line', 'spend_limits_do_not_nest', or 'spend_limit_reached on retry'. Building Port node workflows belongs to port-workflows; general blueprint modeling belongs to port-blueprints."
license: MIT
compatibility: "Claude Code, Cursor, Codex CLI, GitHub Copilot"
allowed-tools:
  - get_factory_line
  - upsert_factory_line
  - upsert_factory_stage
  - get_work_item
  - retry_work_item
metadata:
  version: "1.0.0"
  author: port-labs
  repository: https://github.com/port-labs/port-skills
  tags: port,factory-lines,spend-limits,software-factory,mcp-powered
  summary: Set factory line spend limits and unstick work held by hold_new
---

# Factory line spend limits

A factory line can cap paid work per UTC month, per work item and per stage.
When a limit is reached, running tries finish and the work item waits, queued,
on its owners until the limit is raised or the month renews.

## Prerequisites

- Port's MCP server is connected (see `port-getting-started`) and the org has
  the software factory enabled.
- When Port's MCP server is connected, set limits directly with
  `upsert_factory_line` and `upsert_factory_stage`. Use
  `search_port_knowledge_sources` for anything this skill doesn't cover.

## How to work with spend limits

1. **Plan limits that nest.** See
   [references/spend-limits.md](references/spend-limits.md#nesting-rules).
2. **Set them.** See
   [references/spend-limits.md](references/spend-limits.md#set-limits).
3. **Read the spend.** See
   [references/spend-limits.md](references/spend-limits.md#read-spend).
4. **Start held work again.** See
   [references/spend-limits.md](references/spend-limits.md#when-a-limit-is-reached).

## Common pitfalls

| Symptom | Cause | Fix |
|---|---|---|
| `spend_limits_do_not_nest` (422) | A narrower limit is above a wider one | Lower the narrower limit or raise the wider one |
| `spend_limit_reached` (409) on retry | A limit is reached | Raise or remove the limit |
| Item `queued` and waiting on its owners | A limit is reached | Raise or remove the limit |
