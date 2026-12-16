---
name: port-factory-lines
description: "Configure and operate Port software factory lines: line and stage spend limits (`line_monthly_spend_limit_usd`, `work_item_spend_limit_usd`, `spend_limit_usd`), limit mode `hold_new`, how queued work waits on line owners when a limit is reached, and reading `spendLimit` from the factory API or MCP. Use when asked to 'set a factory line spend limit', 'cap agent spend on a factory line', 'why is my work item waiting on a spend limit', 'raise the monthly budget on a factory line', 'spend_limits_do_not_nest', or 'spend_limit_reached on retry'. Building Port node workflows belongs to port-workflows; general blueprint modeling belongs to port-blueprints."
license: MIT
compatibility: "Claude Code, Cursor, Codex CLI, GitHub Copilot"
allowed-tools:
  - get_factory_line
  - upsert_factory_line
  - upsert_factory_stage
  - get_factory_work_item
  - retry_factory_work_item
metadata:
  version: "1.0.0"
  author: port-labs
  repository: https://github.com/port-labs/port-skills
  tags: port,factory-lines,spend-limits,software-factory,mcp-powered
  summary: Set factory line spend limits and unstick work held by hold_new
---

# Factory line spend limits

Factory lines can cap agent spend at three levels (line month, work item
lifetime, and per stage). When a cap is reached in `hold_new` mode, running
tries finish but no new paid try starts; the work item queues in its stage and
waits on the line owners (their Port inbox and “waiting on me”) until you
raise or remove the limit, or until a line monthly cap renews with the UTC
month.

This skill is about those limits and how to change them safely. It does not
design full lines, stages, or checkpoints end to end.

## Prerequisites

- Go over the `port-getting-started` skill if Port's MCP server is not
  connected yet.
- The org must have the software factory enabled.
- If Port's MCP server is connected, prefer `upsert_factory_line`,
  `upsert_factory_stage`, `get_factory_line`, and `get_factory_work_item`
  over `upsert_entity` on `_factory_line` or `_factory_stage` (those
  properties are factory-owned). Search `search_port_knowledge_sources` for
  anything this skill does not cover.

## How to work with spend limits

1. **Choose limits and check they nest.** Pick line monthly, work item, and/or
   per-stage caps so tighter limits never exceed wider ones. See
   [references/spend-limits.md](references/spend-limits.md#nesting-rules).
2. **Set or change limits on the line and stages.** Send whole USD (at least
   1), use `null` to clear a limit, and keep the line `active` when you want
   queued work to restart after a raise. See
   [references/spend-limits.md](references/spend-limits.md#set-and-update-limits).
3. **Read spend status before you change a cap.** Use `get_factory_line`
   (`spendLimit` for the current UTC month) and `get_factory_work_item`
   (`spendLimit` for the next paid try). See
   [references/spend-limits.md](references/spend-limits.md#read-spend-status).
4. **Unstick work held by a limit.** Raise or remove the blocking limit, resume
   a paused line if needed, or wait for a new calendar month when only the
   line monthly cap is reached. See
   [references/spend-limits.md](references/spend-limits.md#when-work-waits-and-how-it-starts-again).

## Common pitfalls

| Symptom | Cause | Fix |
|---|---|---|
| `spend_limits_do_not_nest` (422) | Work item limit above line monthly, or stage limits sum above the parent cap | Lower the inner limit or raise the outer one so nesting rules pass |
| `bad_request` (422) on limit fields | Limit not a positive integer USD, unknown `limit_mode`, or wrong field name | Use `line_monthly_spend_limit_usd`, `work_item_spend_limit_usd`, `spend_limit_usd`, `limit_mode: "hold_new"`; send `null` to clear |
| `spend_limit_reached` on retry | A scope is still at its cap | Raise or remove that limit, or wait for the UTC month to roll over if it is the line monthly cap |
| Work item `queued` with owners in `waitingOnUsers` but no new try | `hold_new` at a paid executor | Expected until the limit is cleared; human take-over and human stages still run |
| `spendLimit` is null on GET | Line sets no limits, or no paid try is next (human/`none`, done item, paused line) | Set a limit first; check executor on the pending stage |
| Line workflow runs denied while line is active | Line monthly spend limit reached | Raise monthly cap or wait for month rollover; gate checks only the line monthly limit |
| `upsert_entity` on `_factory_line` fails | Spend settings are factory-owned | Use `upsert_factory_line` / factory API `PUT /v1/factory/lines/:id` |

## Quick reference

- Limits: line month (UTC, resets each month), work item lifetime, stage lifetime per item.
- Mode: `hold_new` only — finish running paid tries, queue new paid tries.
- Paid executors: managed agents, `custom_workflow`, `sandbox_agent`; not `human` or `none`.
- API write: snake_case; read: camelCase. Line GET adds `spendLimit`; work item GET adds `spendLimit`.
- Raise limits on an active line to trigger `start-queued` for waiting items.