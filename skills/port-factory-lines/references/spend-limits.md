# Spend limits on factory lines

Factory lines govern how much paid executor work may run. Spend limits are
optional caps in whole US dollars. They apply before a **paid try** starts:
the factory checks whether a limit is already reached, not whether the
next try's cost would fit in what is left.

## Three scopes

Limits stack from widest to narrowest. At run time the **most restrictive
reached** limit wins; if none is reached, the status reflects the scope with
the least `remainingUsd`.

| Scope | Line / stage field (API write) | Response field (API read) | What counts toward spend |
| --- | --- | --- | --- |
| Line month | `line_monthly_spend_limit_usd` | `lineMonthlySpendLimitUsd` | Sum of `cost_usd` on `_factory_stage_run` entities for the line whose `started_at` falls in the current **calendar month (UTC)**, plus line workflow run cost for that month |
| Work item | `work_item_spend_limit_usd` | `workItemSpendLimitUsd` | Sum of `cost_usd` on all stage runs for that work item (lifetime) |
| Stage | `spend_limit_usd` on the stage | `spend_limit_usd` in stage objects | Sum of `cost_usd` on stage runs for that work item **in that stage only** (lifetime) |

Send `null` to remove a limit. Values must be integers ≥ 1. Fractions,
zero, and negative numbers are rejected.

Do not use a work item's catalog `costUsd` for enforcement: aggregation on
the entity can lag behind fresh tries. The factory always aggregates stage
runs directly.

### Nesting rules

Saving a line or stage validates that limits fit together (`422`,
`spend_limits_do_not_nest`):

1. When both are set, **work item limit ≤ line monthly limit**.
2. The **sum of stage `spend_limit_usd` values** must not exceed the work
   item limit when one is set; otherwise it must not exceed the line monthly
   limit.

Plan limits in order: line monthly → work item → per-stage splits.

## Limit mode

`limit_mode` (write) / `limitMode` (read) controls behavior when spend hits a
cap. Today only one mode exists:

- **`hold_new`** (default): Running paid tries keep going until they close.
  No new paid try starts while the cap is reached. The work item returns to
  **`queued`** in its current stage, and **`waitingOnUsers`** / waiting teams
  point at the line owners (same responders used for other “needs owner”
  waits), which drives Port inbox / “waiting on me”.

Human stages, person take-over (`do_it_myself`), and `none` executors do not
count as paid tries, so they can still start under `hold_new`.

Changing `limit_mode` without changing a limit does **not** re-run
`start-queued`.

## Paid executors

Spend checks run only when the **next try** would use a paid executor:

`claude_managed_agent`, `foundry_managed_agent`, `devin_managed_agent`,
`factory_ai_managed_agent`, `cursor_managed_agent`, `custom_workflow`,
`sandbox_agent`.

`human` and `none` skip spend checks.

## Set and update limits

### MCP (preferred)

- **Line:** `upsert_factory_line` with
  `line_monthly_spend_limit_usd`, `work_item_spend_limit_usd`, `limit_mode`.
  Send only fields that change on an existing line.
- **Stage:** `upsert_factory_stage` with `spend_limit_usd`.

Line owners (and admins where policy allows) can change limits; other users
may get `403`.

### Factory HTTP API (fallback)

- `POST /v1/factory/lines` or `PUT /v1/factory/lines/:line_identifier` with
  snake_case fields on the line body.
- Stage updates through the line `stages` array or the stage routes your
  deployment exposes.

Do **not** patch `_factory_line` or `_factory_stage` with `upsert_entity` for
these properties — they are factory-protected.

After you **raise or remove** a limit on an **active** line, the system
workflow calls the internal **`POST .../lines/:id/start-queued`** hook so
queued items that were blocked by spend can start, up to `max_running`. The
same hook runs when a line **resumes** from `paused`. Changing a stage's
`spend_limit_usd` triggers start-queued for that line only.

## Read spend status

### GET line

Customer route: get a factory line. Response includes:

- `line.lineMonthlySpendLimitUsd`, `line.workItemSpendLimitUsd`,
  `line.limitMode`
- `spendLimit`: object when the line sets **any** limit (line, work item, or
  stage), else `null`. Fields include `spentThisMonthUsd`,
  `remainingThisMonthUsd`, `monthStart`, `monthEnd`, and `status`
  (`ok` or `limit_reached`) for the **line monthly** scope.

### GET work item

Customer route: get a work item. Response includes `spendLimit`:

- `null` when the line sets no limits, the item is in a final state, the
  line is not `active`, or the next try is not paid.
- Otherwise `scope` (`line`, `work_item`, or `stage`), `spentUsd`, `limitUsd`,
  `remainingUsd`, `limitMode`, and `status`.

### MCP

- `get_factory_line` — same payload as GET line, including `spendLimit`.
- `get_factory_work_item` — includes `spendLimit` for the next paid try.

## When work waits, and how it starts again

Typical `hold_new` behavior:

1. A paid try would start (new item, retry, or approval to run the executor).
2. A scope is already at its cap → no try is created; the item is **`queued`**
   on the current stage with owners in `waitingOnUsers`.
3. Items waiting **only** on spend do not consume a `max_running` slot, so
   other items can still run when capacity allows.

**Clear the block:**

| Situation | What releases work |
| --- | --- |
| Line monthly cap | Raise/remove `line_monthly_spend_limit_usd`, or wait until the UTC calendar month changes (sweep picks up spend) |
| Work item or stage cap | Raise or remove that limit (lifetime totals do not reset with the month) |
| Line paused | Resume to `active`; if a spend cap still applies, items may then show owner waits |
| Failed retry while capped | `retry_factory_work_item` returns `spend_limit_reached` until the cap is raised |
| Approval while cap hit during wait | Pending input try closes as cancelled with reason “Held by a spend limit.”; after raise, approval is asked again on a new try |

**Line workflow gate:** The line workflow “may this run start?” endpoint treats
a reached **line monthly** limit like a paused line: triggered runs get
`allowed: false` even when the line status is `active`.

## Line workflow and measurement notes

- Monthly line spend includes **line workflow run** cost, not only stage runs.
- Spend limits are separate from `max_running` (concurrency) and from
  pausing a line (`status: paused`), though all three affect whether tries
  start.

For factory cost dashboards and signals on work items, see Port docs on
[Measure](https://docs.port.io/factory-lines/measurement-and-self-improvement/measure-a-factory-line/).