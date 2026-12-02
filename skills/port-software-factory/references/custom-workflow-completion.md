# Custom workflow completion

A factory line stage with `executor: "custom_workflow"` can finish in one of two
ways, controlled by `executor_settings.mode`.

## Standalone mode (default)

When `mode` is omitted or not `subworkflow`:

1. Port starts a run of the workflow in `executor_settings.workflow` for the
   stage try.
2. Port instructs operators and agents to report with:

   `POST /v1/factory/work-items/<work_item>/report`

   including `"stage_run": "<stage_run>"`, plus artifacts and an outcome.

3. The workflow has no factory MCP by itself; reporting is an API call (often
   from an HTTP request node, an agent with Port MCP, or automation outside Port).

Design the workflow so something authoritative calls the report endpoint once
the stage's work is done. Until that report arrives, the stage try stays active.

## Subworkflow mode (`executor_settings.mode: "subworkflow"`)

When `mode` is `subworkflow`:

1. The factory **system workflow** runs your stage workflow as a **sub-workflow**
   on the step that executes custom stage work (not as a separately started run
   that must report over HTTP).
2. Port treats the stage as a sub-workflow stage: it does **not** attach report
   instructions (`reportInstructions` is null for sub-workflow stages).
3. The child workflow's **completion output** becomes the stage answer—outcome,
   artifacts, and optional questions—rather than a separate report payload.

### Authoring the child workflow

- Add a **workflow trigger** (`WORKFLOW_TRIGGER`) so another workflow can start
  this workflow. See `port-workflows` and
  [Reusable workflows](https://docs.port.io/workflows/build-workflows/configure-and-test/reusable-workflows/).
- Accept factory-provided inputs on the trigger (the factory run passes work item
  and stage run context—the server wires `work_item` and `stage_run` inputs for
  custom workflow executors).
- End in nodes whose outputs encode the stage result the factory system workflow
  expects (success, failure, needs info, optional questions).

### When to prefer subworkflow

| Prefer `subworkflow` | Prefer standalone reporting |
|---|---|
| Stage logic is already a reusable workflow with a workflow trigger | An agent session or external system will call the report API |
| You want completion tied to workflow run status and outputs | The stage workflow only kicks off async work and exits before results exist |
| You want the factory system run to own the child run link from the first step | You need the try's `executor_url` set to the child run immediately for UI deep links |

## Mixed lines

Different stages on the same line may use different modes. Early stages might
use managed agents with MCP reporting; a later stage might use `subworkflow` for
a deterministic Port workflow approval chain. Configure `executor_settings.mode`
per stage, not per line.

## Pitfall: wrong completion channel

If a stage is `subworkflow` but the workflow still calls `POST .../report`, you
may double-report or race the system workflow's consumption of the child output.
If a stage is standalone but the workflow only returns JSON and never reports, the
try will hang until timeout or manual intervention.