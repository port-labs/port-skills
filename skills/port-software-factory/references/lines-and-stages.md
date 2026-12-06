# Lines and stages

A **factory line** is one end-to-end production path in Port's AI software
factory. It accepts a kind of engineering work (ticket, incident, security
finding, and so on), moves **work items** through ordered **stages**, and
finishes with an outcome such as a merged pull request or resolved incident.

Product overview: [Factory lines](https://docs.port.io/factory-lines/overview/).

## Core objects

| Object | Role |
|---|---|
| **Line** | Defines stages, permissions, and how work is filed on the line |
| **Stage** | One step in the line: reads context, runs an executor, produces artifacts, applies checkpoints |
| **Work item** | A single unit of work moving on the line; enriched from the context lake |
| **Stage run** | One attempt of a stage for a work item; queues, runs, waits for input, fails, completes, or is cancelled |
| **Artifact** | Output of a stage (plan, pull request link, notes) passed to later stages or reviewers |

## Stage lifecycle (conceptual)

1. The line selects the next stage for the work item.
2. The stage's executor starts (agent session, human task, or workflow run).
3. The executor produces artifacts and an outcome (success, needs input, failure, and so on).
4. Checkpoints and optional human approval decide whether the work item advances.

## Line JSON (high level)

Line configuration is validated server-side. Stages are an ordered list; each
stage includes at least:

- A stable stage identifier and title
- An `executor` (for example `custom_workflow`, managed agent executors, or human gates)
- `executor_settings` specific to that executor
- Checkpoint and approval configuration for the stage

Exact fields and enums live in Port's factory line schema. When the schema is not
in this repo, use `search_port_knowledge_sources` or the factory API docs your
organization shares during the factory lines beta.

## Out of scope here

- Designing the **workflow graph** inside a `custom_workflow` stage → `port-workflows`
- Blueprints and relations for work items → `port-context-lake`, `port-blueprints`
- RBAC on catalog entities → `port-permissions`