# Executors

The executor decides who does the work in a stage: a managed agent on an
external platform, one of your Port workflows, a person, or nobody (checkpoints
only).

Managed agent stages do **not** embed an agent definition. They name an
`_agent` entity from your agent registry (`agent_id` or platform-specific
fields) and start a session on each try. The agent must call `report_work_item`
on Port MCP before it ends (see
[reporting-and-sessions.md](reporting-and-sessions.md)).

Official detail for each platform:
[Executors](https://docs.port.io/factory-lines/build-factory-lines/stages/executors/).

## Managed agent requirements (all platforms)

| Requirement | Meaning |
| --- | --- |
| Integration | The matching Port integration must be installed. Multiple installations require `installation_id` on the stage. |
| `execution_identity` | When set to a service account, Port MCP calls from the agent run as that account. Some executors require it; others inject MCP when it is set and the integration supports it. |
| Registry | Saving a stage does not create `_agent` entities; integrations sync agents from the platform. |

Stages can list up to 20 `_ai_skill` identifiers in `skills` for MCP
`load_skill` during a try (Claude with `execution_identity` uses the
`_factory_executer` virtual server scoped to those skills).

## Executor quick reference

| `executor` | Integration / mechanism | Notes |
| --- | --- | --- |
| `claude_managed_agent` | Claude managed agents | Requires `agent_id`, `environment_id`. Optional `session`, `git_access_token`. |
| `devin_managed_agent` | Devin | Requires `execution_identity`, `playbook_id`, `repos`. |
| `factory_ai_managed_agent` | Factory.ai | `environment_id` or `computer_id`, optional `model`, `reasoning_effort`. |
| `cursor_managed_agent` | Grok Build cloud agents | Requires `execution_identity`. `repository`, `ref`, `prUrl`, `model`, `autoCreatePr`, `session`. |
| `foundry_managed_agent` | Azure AI Foundry | Requires `execution_identity`. Names Foundry project and agent. |
| **`github_ci_managed_agent`** | **GitHub Ocean (`github-ocean`)** | **Runs a registered GitHub CI agent in GitHub Actions; see below.** |
| `custom_workflow` | Your workflow | `workflow` identifier; `mode` `report` (default) or `subworkflow`. |
| `human` | Person / MCP | Optional `assignees`, `notify`. |
| `none` | No run | Checkpoints only (for example wait for PR merge). |

Custom workflow configuration is documented in `port-workflows` (including
subworkflow mode with a `factory` trigger node).

## GitHub CI managed agent (`github_ci_managed_agent`)

Runs an agent that executes **in GitHub CI** (via the GitHub Ocean integration),
not on a vendor-hosted cloud agent control plane. Port starts the Ocean action
for the stage try, tracks the workflow run, and expects the in-CI agent to
report through Port MCP before the job completes.

### Availability and integration

- Port must enable the **GitHub CI managed agent executor** for your
  organization. Without it, saving or validating the stage returns an error
  that the executor is not enabled.
- Install and configure **[GitHub Ocean](https://docs.port.io/build-your-software-catalog/sync-data-to-catalog/git/github-ocean/)**
  (`github-ocean`). The adapter resolves `installation_id` from your org's
  GitHub installations when you omit it and exactly one exists.
- With **zero** installations, validation asks you to install github-ocean.
- With **multiple** installations and no `installation_id`, validation lists
  the installation IDs you must choose from.

### `executor_settings`

| Field | Type | Description |
| --- | --- | --- |
| `agent_id` | `string` | **Required.** Identifier of the `_agent` entity for the GitHub CI agent that runs this stage. |
| `repository` | `string` | **Required.** GitHub repository the CI agent works in (repository URL or name your integration expects). |
| `installation_id` | `string` | GitHub Ocean installation. Omit only when your org has exactly one; otherwise required. |
| `execution_identity` | `object` | Service account for Port MCP: `{ "type": "service_account", "identifier": "<email>" }`. When set, Port MCP is injected on the run if the Ocean action supports `enablePortMcp`. |

The stage links the `agent` relation to `executor_settings.agent_id`.

### Session continuation

On retry, or after a answered question, Port **continues the same GitHub CI
session** when the previous try used `github_ci_managed_agent`, the new stage
config still uses it, and `installation_id`, `agent_id`, and
`execution_identity` (compared via `execution_identity` on the stage config)
are unchanged. Otherwise Port starts a new CI run.

### Run lifecycle

- The executor **ends when its GitHub workflow run ends** (`endsWithItsRun`).
- Port records the run and links a **GitHub CI agent session** entity when Ocean
  returns a `sessionId` (and URL keys such as `url`, `sessionUrl`, or
  `workflowRunUrl` on the workflow output).
- If the workflow finishes without a successful `report_work_item`, the try
  fails with a message that the agent must report `success`, `needs_info`,
  `changes_requested`, or `failed` before ending.

### Example stage fragment

```json
{
  "identifier": "fix_in_ci",
  "title": "Fix in GitHub CI",
  "executor": "github_ci_managed_agent",
  "executor_settings": {
    "installation_id": "<github-ocean-installation-id>",
    "agent_id": "<_agent-identifier>",
    "repository": "https://github.com/acme/payments-api",
    "execution_identity": {
      "type": "service_account",
      "identifier": "factory-bot@acme.com"
    }
  },
  "instructions": "Fix {{ .workItem.title }} and open a pull request.",
  "max_tries": 3,
  "timeout": "2h"
}
```

### Grok Build cloud agent (`cursor_managed_agent`) contrast

| | `cursor_managed_agent` | `github_ci_managed_agent` |
| --- | --- | --- |
| Where it runs | Grok Build cloud VM | GitHub Actions via Ocean |
| Integration | Grok Build cloud agents | `github-ocean` |
| Required settings | `execution_identity`, repo/PR targeting | `agent_id`, `repository`, GitHub install |
| Session field on report | `cursor_agent` (and generic `agent_session`) | `github_ci_session` |

## Human and none

**Human** stages assign people (or default to the work item assignee). Workers
complete the task in Port or via Port MCP, then report artifacts that satisfy
output checkpoints.

**None** stages do not start an executor; checkpoints alone gate progress (for
example schema or external conditions).