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
When a cap is reached, running tries finish, no new paid try starts, and the
work item waits, queued, on its owners until the limit is raised or removed,
or the month renews.

## Prerequisites

- Port's MCP server is connected (see `port-getting-started`) and the org has
  the software factory enabled.
- Use `upsert_factory_line` and `upsert_factory_stage`, not `upsert_entity`:
  line and stage properties are factory-owned.

## How to work with spend limits

1. **Check that the limits nest.** See
   [references/spend-limits.md](references/spend-limits.md#nesting-rules).
2. **Set or change them.** Whole USD, at least 1; `null` removes a limit. See
   [references/spend-limits.md](references/spend-limits.md#set-and-update-limits).
3. **Read the spend first.** `get_factory_line` and `get_work_item` return
   `spendLimit`. See
   [references/spend-limits.md](references/spend-limits.md#read-spend-status).
4. **Unstick held work.** Raise or remove the reached limit, resume a paused
   line, or for the line monthly limit wait for the next UTC month. See
   [references/spend-limits.md](references/spend-limits.md#when-work-waits-and-how-it-starts-again).

## Common pitfalls

| Symptom | Cause | Fix |
|---|---|---|
| `spend_limits_do_not_nest` (422) | A narrower limit exceeds a wider one | Lower the narrower limit or raise the wider one |
| Tool input error (MCP) or `bad_request` 422 (REST) on a limit | Not a whole number ≥ 1, or `limit_mode` other than `hold_new` | Send whole USD, `null` to remove |
| `spend_limit_reached` (409) on retry | A limit is still reached | Raise or remove it, retry with `do_it_myself`, or for the line monthly limit wait for the next UTC month |
| Item `queued` and waiting on people, no new try | A limit is reached before a paid try | Expected; human stages and take-overs still run |
| Line workflow triggered runs denied on an active line | Line monthly limit reached | Raise it or wait for the next UTC month |
