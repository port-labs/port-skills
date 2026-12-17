# Spend limits on factory lines

Limits are optional, in whole USD. The factory checks them before a **paid
try** starts: whether a limit is already reached, not whether the next try
would fit in what is left.

## Three scopes

| Scope | Field | What counts |
| --- | --- | --- |
| Line monthly | `line_monthly_spend_limit_usd` (line) | Cost of the line's tries and line workflow runs that started this UTC month |
| Work item | `work_item_spend_limit_usd` (line) | Cost of all the work item's tries |
| Stage | `spend_limit_usd` (stage) | Cost of the work item's tries in that stage |

Paid executors: the managed agents (`claude_managed_agent`,
`foundry_managed_agent`, `devin_managed_agent`, `factory_ai_managed_agent`,
`cursor_managed_agent`), `custom_workflow` and `sandbox_agent`. `human` and
`none` are never held. Only Claude managed agents, sandbox agents and the
Claude agent nodes of a custom workflow report cost: tries by the other
executors add nothing yet, but a reached limit still holds them.

### Nesting rules

Saving a line or stage is refused with `422 spend_limits_do_not_nest` when:

1. The work item limit is above the line monthly limit.
2. The stage limits add up to more than the work item limit, or, without one,
   the line monthly limit.

## Set and update limits

- **Line:** `upsert_factory_line` with `line_monthly_spend_limit_usd`,
  `work_item_spend_limit_usd` and `limit_mode`.
- **Stage:** `spend_limit_usd` on the stage, in `upsert_factory_line` `stages`
  or in `upsert_factory_stage`. Both replace the whole stage: read it with
  `get_factory_line` and send it whole with the change, or the limit and the
  other settings are lost.

`limit_mode` has one value, `hold_new` (the default). Changing a limit needs
update permission on the line blueprint, and on the stage blueprint for a stage.

## Read spend status

- `get_factory_line` → `spendLimit`: `spentThisMonthUsd`,
  `remainingThisMonthUsd`, `monthStart`, `monthEnd`, `status` (`ok` or
  `limit_reached`) of the line monthly limit only. `null` when the line sets no
  limit. It can read `ok` while items wait on a work item or stage limit.
- `get_work_item` → `spendLimit`: the limit that decides the next paid try
  (`scope`, `spentUsd`, `limitUsd`, `remainingUsd`, `status`). `null` when the
  line sets no limit, is not active, the item is done or cancelled, or the next
  try is not paid.

## When work waits, and how it starts again

When a paid try would start and a limit is reached, no try starts. The work
item stays `queued` in its stage and waits on its assignee and teams (else the
stage owners, else the requester), and holds no `max_running` place. An approval
before the try starts that is answered after the limit was reached closes its
try as cancelled; the approval is asked again when the item starts.

| Reached limit | What starts the work again |
| --- | --- |
| Line monthly | Raising or removing it, or the next UTC month (on the 15-minute sweep) |
| Work item or stage | Raising or removing it; these never renew |
| Any, on a paused line | Resuming the line; the item then waits on its owners if a limit is still reached |

A line that reached its monthly limit also denies triggered runs of its line
workflows; runs started by a person, the API or MCP still start.
