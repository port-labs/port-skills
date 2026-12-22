# Spend limits on factory lines

| Limit | Field | Caps |
| --- | --- | --- |
| Line monthly | `line_monthly_spend_limit_usd` (line) | What the line spends in a calendar month (UTC) |
| Work item | `work_item_spend_limit_usd` (line) | What one work item spends |
| Stage | `spend_limit_usd` (stage) | What one work item spends in that stage |

Limits are whole USD, at least 1. `null` removes a limit.

## Nesting rules

- The work item limit is at most the line monthly limit.
- The stage limits together are at most the work item limit, or the line
  monthly limit when there is no work item limit.

A line or stage that breaks these gets `422 spend_limits_do_not_nest`.

## Set limits

- **Line:** `upsert_factory_line` with `line_monthly_spend_limit_usd`,
  `work_item_spend_limit_usd` and `limit_mode: "hold_new"`.
- **Stage:** `spend_limit_usd` on the stage. Read the stage with
  `get_factory_line` and send it whole with the change.

Without MCP, use the factory API: `PUT /v1/factory/lines/{line_identifier}`
for the line and `PUT /v1/factory/lines/{line_identifier}/stages/{stage_identifier}`
for a stage.

## Read spend

- `get_factory_line` → `spendLimit`: `spentThisMonthUsd`,
  `remainingThisMonthUsd`, `monthStart`, `monthEnd` and `status` for the line
  monthly limit.
- `get_work_item` → `spendLimit`: the limit that decides the next paid try,
  with `scope`, `spentUsd`, `limitUsd`, `remainingUsd` and `status`.

Without MCP: `GET /v1/factory/lines/{line_identifier}` and
`GET /v1/factory/work-items/{work_item_identifier}`.

## When a limit is reached

With `hold_new`, running tries finish and the work item waits, queued in its
stage, on its assignee and teams (or the stage owners). A retry returns
`409 spend_limit_reached`.

Held work starts again when you raise or remove the limit, resume the line, or,
for the line monthly limit, a new UTC month starts. A line at its monthly limit
also denies triggered runs of its line workflows.
