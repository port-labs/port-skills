# GitHub Copilot integration actions (`github-copilot`)

The node fields every integration action shares are in [integration-actions.md](integration-actions.md).

Needs the GitHub Copilot integration installed, with actions processing enabled.
The integration uses a fine-grained GitHub PAT (`githubToken`), not a GitHub App installation token.
Set `githubOrganization` on the integration unless every `repository` value includes the owner.

The Agent Tasks API is in public preview and may change.

| Invocation type | What it does |
|---|---|
| `trigger_agent` | Starts a Copilot cloud agent task in a repository from the prompt, and can wait for the result. |

`trigger_agent`:

| Property | Meaning |
|---|---|
| `repository` | Required. `repo` or `owner/repo`. Without an owner, `githubOrganization` on the integration is used. |
| `prompt` | Required. The task for Copilot; cannot be blank. |
| `customAgent` | Optional. A `.github/agents/<name>.agent.md` profile, without the extension. |
| `model` | Optional. Defaults to Copilot's automatic model selection; allowed values depend on plan and policy. |
| `baseRef` | Optional. Branch the agent branches from and opens a pull request against. Defaults to the repository default branch. |
| `createPullRequest` | Optional. `false` (default) pushes to a new branch only; `true` opens a pull request when Copilot finishes. |
| `reportCompletion` | Optional. `false` (default) completes the node once the task has started. `true` polls every 30 seconds for up to 10 minutes and sets outputs from the finished task. |

The token needs **Agent tasks: Read and write** and **Metadata: Read**.
**Pull requests: Read** is only needed for `pullRequestUrl` in the outputs.
Copilot Business or Enterprise is required.

Without `reportCompletion`, the node succeeds as soon as GitHub accepts the start.
With `reportCompletion`, a waiting run uses one of the integration's action workers (three by default), so three concurrent waits can block other actions on the integration.
If polling hits the 10-minute cap, the node fails as timed out while the task may still run on GitHub.

The start call is never retried, including on rate limits.
The Agent Tasks API allows 60 requests per minute; when fewer than five remain, new runs wait for the next minute.
After a timeout, 5xx, or an unreadable response, the task may still have started; the error links to GitHub so you can check before starting another run.

Output on workflow nodes (camelCase):

| When | Fields |
|---|---|
| Start | `taskId`, `workflowRunUrl` (task link on GitHub), `repository`, `state` |
| With `reportCompletion` | Also `sessionId`, final `state`, `model`, `headBranch`, `baseBranch`, `pullRequestUrl` when a pull request exists |

`completed` does not guarantee code changed; Copilot's written answer lives only in the session log on GitHub, not in the node output.
Every task runs as the PAT owner, not the Port user who triggered the workflow.

When the mapping defines `copilot-agent-task` and `copilot-agent-session` kinds, the integration upserts the task and, with `reportCompletion`, its sessions into the catalog.
There is no default mapping for those kinds.

Follow-up work on an open pull request is done by mentioning Copilot in a PR comment on GitHub; Port has no separate continue-session action.