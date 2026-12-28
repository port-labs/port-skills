# Factory line overview

Factory lines carry one business process from intake to outcome (for example
a bug fix line from Jira ticket to merged pull request). They sit on top of
the same Port capabilities as the rest of the software factory: context lake
data, workflows, agents, governance, and interfaces.

## Core objects

| Concept | What it is |
| --- | --- |
| Factory line | One process with its own stages, owners, and on/off switch. Stored on `_factory_line`. |
| Stage | One step on the line: executor, instructions, checkpoints, tries, and timeout. Stored on `_factory_stage`. |
| Work item | A single piece of work moving through the line; survives across tries and days. Stored on `_factory_work_item`. |
| Stage run | One attempt to complete a stage (a **try**). Records outcome, cost when reported, and links to executor sessions. |
| Artifact | Structured outputs a stage hands to later stages (often enforced by schema checkpoints). |
| Line workflow | Optional workflow on the line's own triggers (not the same as a stage's `custom_workflow` executor). |

Work items show states such as queued, running, awaiting input, failed, done,
and cancelled. Teams retry failed items, answer human-input checkpoints, and
take over stages from the factory home or through Port MCP.

## Intake and context

Work typically arrives from integrations (Jira, PagerDuty, security tools) or
through Port MCP. Port enriches work items from the context lake (service,
team, ownership). Designing that graph is `port-context-lake`; this skill
assumes the line reads entities that already exist.

## Permissions

Blueprint permissions on `_factory_line` and `_factory_stage` control who can
change lines and stages. `_factory_work_item` permissions control who can
file work (`register`) and act on it (`update`, including retry and cancel).
Human-input responders are separate: only they can answer an approval or
question checkpoint.

## Out of scope here

- **Workflow graphs** for custom stage executors or line automations:
  `port-workflows`.
- **Integration mapping** that creates `_agent` entities or syncs GitHub
  installations: `port-integrations`.
- **Dashboards** for factory home views: `port-dashboards`.

Official overview: [Factory lines](https://docs.port.io/factory-lines/overview/).