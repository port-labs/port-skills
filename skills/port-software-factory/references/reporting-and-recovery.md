# Reporting and recovery

## Report API (standalone custom workflow stages)

Stages that are not in `subworkflow` mode expect completion through the factory
report endpoint:

`POST /v1/factory/work-items/<work_item_identifier>/report`

Typical JSON body fields include:

| Field | Notes |
|---|---|
| `stage_run` | Required. Identifies the stage try being completed |
| `outcome` | One of `success`, `needs_info`, `changes_requested`, `failed` |
| `questions` | Optional. Further questions for a human; may be **omitted**, or sent as **`null`** when the system workflow forwards an answer from a sub-workflow that returned no questions—treat `null` like omitted |
| `to`, `reason`, `retry` | Optional routing, explanation, and retry hints per your line's contract |
| Artifacts | Stage-specific artifact payloads your line schema defines |

Clients and tests should use schemas that accept `questions: null`, not only
absent `questions` or a non-empty array.

## How runs link during a subworkflow stage

While a sub-workflow stage is running:

1. The **child workflow run** is linked on the **system workflow** step as soon
   as the child starts (`childRuns` maps the step's node identifier to the child
   run id in workflow run state).
2. The **stage try** may not yet store `executor_url` on the try entity until the
   answer is reported or stop logic records it.

Operators tracing a stage should follow the child run from the system workflow
run when the try has no executor URL yet.

## Stopping or cancelling a stage try

When Port stops a stage executor, it attempts to stop:

1. The try's main **execution** run (the system workflow run for the try), and
2. The **custom workflow** run, when the stage uses `custom_workflow`

For sub-workflow stages, if `executor_url` is not on the try yet, stop logic
resolves the custom run id from the execution run's `childRuns` entry for the
system step that runs the custom sub-workflow, then:

- Records `executor_url` on the try when missing, and
- Stops the child run if it is still active

Implications:

- Cancelling from the factory UI should still tear down an in-flight child
  workflow when the link exists only on the system run.
- If stop cannot read a run (transient API error), a `mustStop` path may still
  proceed when policy requires hard cancellation—consult factory run logs for
  orphaned child runs.

## Recovery and sweep

Factory recovery jobs look for broken tries (missing linkage, stale runs). After
the subworkflow completion changes, recovery uses the same `childRuns` map to find
custom runs that never reported through `executor_url`. If a stage hangs:

1. Open the stage try and its system workflow run.
2. Inspect linked child runs on the custom sub-workflow step.
3. Cancel or complete the child run, or retry the stage from the factory home per
   your line's policy.

## MCP `report_work_item`

When Port's MCP server is connected, agents may report through the MCP tool
instead of raw HTTP. Semantics mirror the report API: include the stage run,
outcome, and artifacts. Sub-workflow stages still should not rely on MCP report
calls for completion—the system workflow consumes the child workflow output.