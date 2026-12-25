# github-user `v1.0.0`

> A plugin that helps you maintain a project's GitHub setup, starting with safe updates of the actions used in its workflows.

## Prerequisites

- Both `git` and the GitHub CLI (`gh`) must be installed. If either is missing, the skill reports it and does nothing else; it never installs them.
- `gh` must be signed in (`gh auth login` or `GH_TOKEN`) to look up releases.
- Network access to GitHub.

## Installation

Install via the VS Code Chat Plugin Marketplace using the `dimpletz/prompts-collection` marketplace source and enable the **github-user** plugin.

## Usage

Ask the agent to update the actions of a project, for example:

```text
Update the GitHub actions in C:\work\my-project
```

## Skills

| Skill | Description |
|-------|-------------|
| [Workflow Actions Updater](skills/workflow-actions-updater/SKILL.md) | Updates the actions and remote reusable workflows used in `.github/workflows` without breaking them. |

## How It Works

```mermaid
graph TD
    A[Project directory] --> P{git and gh installed?}
    P -- No --> Q[Report the missing tools and stop]
    P -- Yes --> B{.github/workflows has workflow files?}
    B -- No --> C[Report no workflows to work on and stop]
    B -- Yes --> D{Any actions found?}
    D -- No --> E[Report no actions found and stop]
    D -- Yes --> F[Look up newer versions and check compatibility]
    F --> G{Latest needs other edits?}
    G -- No --> H[Update to latest]
    G -- Yes --> I{You approve the edits?}
    I -- Yes --> J[Update to latest and apply the edits]
    I -- No --> K[Update to the newest compatible version, never below the current one]
    H --> L[Verify and report]
    J --> L
    K --> L
```

- Only version references change, unless you approve other edits.
- Each reference keeps its style: `@v4`, `@v4.1.2`, or a commit SHA with a version comment.
- Local references, `docker://` images, and branch refs such as `@main` are skipped and reported.
- Nothing is committed or pushed.

Compatibility is judged from each action's definition and release notes. The workflows are not run, so run them after updating to confirm.
