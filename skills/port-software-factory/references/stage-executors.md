# Stage executors

Each factory line **stage** names an **executor**: who or what performs the
stage's work. Executors read the work item and stage context, produce artifacts,
and yield an outcome so checkpoints can run.

## Common executor families

| Executor kind | Typical use |
|---|---|
| **Managed AI agents** | Claude, Cursor, Devin, Factory.ai, and other registry agents Port can instruct to call factory report tools when appropriate |
| **`custom_workflow`** | A Port workflow you author; the line starts or embeds that workflow as the stage implementation |
| **Human / approval gates** | Pauses until a person answers questions or approves |

Managed agents often need Port MCP (or equivalent) configured on the agent
runtime so they can call `report_work_item`. See Port's agent-management docs
for each provider.

## `custom_workflow` settings

When `executor` is `custom_workflow`, `executor_settings` must identify the
workflow and how the factory run uses it:

| Field | Purpose |
|---|---|
| `workflow` | Identifier of the Port workflow that implements the stage |
| `mode` | How the factory engine invokes that workflow (see below) |

### `mode` values

| `mode` | Behavior |
|---|---|
| **Omitted or not `subworkflow`** | Port starts the stage workflow for the try. The workflow (or an agent inside it) must **report** completion through the factory report API unless another documented channel applies. Port surfaces report instructions to operators and agents for this mode. |
| **`subworkflow`** | Port's **factory system workflow** runs your stage workflow as a **child workflow** on a dedicated step. The child returns a structured answer when the workflow run completes; Port does **not** add instructions to call `POST /v1/factory/work-items/.../report` for that stage. |

Choose `subworkflow` when the stage workflow is already built to be called through a
**workflow trigger** (the same pattern as reusable workflows in `port-workflows`),
and its final nodes express success, failure, and optional questions as workflow
output rather than an HTTP report.

Choose the default (non-`subworkflow`) mode when the workflow or an external agent
will call the factory report API explicitly—typical for long-running agent sessions
that outlive a single workflow run.

## Stage relations

For `custom_workflow`, the line records which workflow implements the stage
(for example an `executor_workflow` relation pointing at the workflow identifier).
Keep the workflow identifier in `executor_settings.workflow` aligned with the
workflow you maintain in the workflow editor.

## Validation tips

- A `subworkflow` stage workflow must be callable as a child (workflow trigger
  published, inputs documented for parent callers).
- Do not point a stage at the factory **system** workflow identifier; the system
  workflow orchestrates tries, while `executor_settings.workflow` is **your** stage
  implementation.