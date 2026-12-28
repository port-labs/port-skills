# Stages

Each stage is one step on a factory line. Besides the executor (see
[executors.md](executors.md)), you configure what the executor is asked to do,
what must be true before and after the try, and how many attempts the stage
gets.

## Stage fields

| Field | Type | Description |
| --- | --- | --- |
| `identifier` | `string` | Required. Letters, digits, `_` and `-`, up to 40 characters. |
| `title` | `string` | Up to 200 characters. |
| `description` | `string` | Up to 20,000 characters. |
| `instructions` | `string` | Markdown task for the executor, with `{{ }}` templates. Up to 20,000 characters. |
| `team` | `string[]` | Stage owners; without them, the line's owning team owns the stage. |
| `executor` | `string` | Required. See [executors.md](executors.md) for values. |
| `executor_settings` | `object` | Required. Shape depends on `executor`. |
| `checkpoints` | `object[]` | Up to 30 checkpoints (input, output, human input). Default `[]`. |
| `skills` | `string[]` | Up to 20 `_ai_skill` identifiers the executor may load with `load_skill`. Default `[]`. |
| `max_tries` | `number` | 1–10, default `3`. |
| `allow_take_over` | `boolean` | Whether a person can take over from the executor. Default `true`. |
| `spend_limit_usd` | `number` | Max USD one work item may spend in this stage; `null` removes the cap. |
| `timeout` | `string` | Try duration from `1m` to `7d` (for example `30m`, `2h`). Agent and custom workflow stages default to `2h`. |

Valid `executor` values today:

`claude_managed_agent`, `devin_managed_agent`, `factory_ai_managed_agent`,
`cursor_managed_agent`, `foundry_managed_agent`, **`github_ci_managed_agent`**,
`custom_workflow`, `human`, or `none`.

Public docs may lag newly shipped executors; when `validate` or the UI accepts
`github_ci_managed_agent`, use the settings in [executors.md](executors.md).

## Instructions

Instructions are the stage's user-facing task. Port renders them per try and
sends them as the try prompt (alongside work item context, prior artifacts,
required outputs, and retry reasons). They can reference the work item and
line, for example `{{ .workItem.properties.source_url }}`.

## Tries, timeouts, and failure

- Errors, timeouts, failed output checks, and **executors that end without
  reporting** each consume a try.
- `outcome: failed` from `report_work_item` fails the work item unless the
  report requests another try.
- Questions and human-input checkpoints do not consume tries.
- When tries are exhausted, assignment follows Port's priority: work item
  assignee/teams, then stage owners, then requester.

## Take over

When `allow_take_over` is true and you have `update` on work items, a person
(or an MCP-connected agent) can take over a running or failed stage. The
interrupted try ends as `taken_over` and does not count against `max_tries`.
Finishing still requires `report_work_item` through Port MCP.

## Changes and MCP

- New stages apply to work items that have not reached them yet.
- Reordering does not move work items to a different current stage.
- You cannot delete a stage that still has open work items.
- Stage edits apply from the **next try**.

Connected agents add or replace a stage with `upsert_factory_stage` after
reading the line via `get_factory_line` so unchanged fields are preserved.

Official reference: [Stages](https://docs.port.io/factory-lines/build-factory-lines/stages/overview/).