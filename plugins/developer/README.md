# Developer `v1.5.0`

> A collection of agents, skills and a canvas for release notes generation, project file maintenance and Spec-Driven Development.

## Prerequisites

- [VS Code](https://code.visualstudio.com/) with the [GitHub Copilot Chat](https://marketplace.visualstudio.com/items?itemName=GitHub.copilot-chat) extension installed and active.
- Python 3.11 or higher (optional) — required only for the automatic `specify-cli` install and upgrade.
- For the Spec-Driven Development Workflow canvas: a Copilot host that supports canvases and `specify-cli` on `PATH`. Loading the default constitution also needs access to `gist.githubusercontent.com`.

## Installation

Install via the VS Code Chat Plugin Marketplace using the `dimpletz/prompts-collection` marketplace source and enable the **developer** plugin.

## Components

```mermaid
graph TD
    A[developer plugin]
    A --> B[Release Notes Generator]
    A --> C[Changelog Maintainer<br/>skills/changelog-maintainer/SKILL.md]
    A --> D[README Maintainer<br/>skills/readme-maintainer/SKILL.md]
    A --> E[Developer Name Injector<br/>com.github.copilot/hooks/hooks.json]
    A --> F[specify-cli Checker<br/>com.github.copilot/hooks/hooks.json]
    A --> G[Spec-Driven Development Workflow<br/>com.github.copilot/extensions/sdd-workflow]
```

### Release Notes Generator

Creates comprehensive, standardized release notes from module specifications, Jira tickets, Confluence pages, or CSV/Excel lists. Targets both technical and non-technical stakeholders.

### Changelog Maintainer

Inserts new version entries at the top of `CHANGELOG.md` in a consistent format with **Added**, **Changed**, **Fixed**, and **Removed** buckets.

### README Maintainer

Creates or updates `README.md` files. Supports both greenfield creation and surgical incremental updates. Uses Mermaid diagrams for architecture overviews.

### specify-cli Checker

A `SessionStart` hook that keeps `specify-cli` available:

- Not installed and Python is 3.11 or higher: installs it with `python -m pip install specify-cli`.
- Installed: runs `specify self check` and upgrades with `python -m pip install --upgrade specify-cli` when it is not the latest.
- Injects `specify-cli is installed` or `specify-cli not installed` into the agent context.

### Spec-Driven Development Workflow

A canvas that drives [Spec Kit](https://github.com/github/spec-kit)'s Spec-Driven Development steps. Ask the agent to open the **Spec-Driven Development Workflow** canvas in your project.

If the folder is not a Spec Kit project yet, choose **Make this a Spec Kit project**. It adds `.specify/` and the `speckit-*` skills in `.github/skills/`, leaves your other files unchanged, and reloads the session's skills.

```mermaid
flowchart LR
    C[constitution] --> S[specify]
    S --> CL[clarify<br/>optional]
    CL --> P[plan]
    S --> P
    P --> CK[checklist<br/>optional]
    CK --> T[tasks]
    P --> T
    T --> AN[analyze<br/>optional]
    AN --> I[implement]
    T --> I
    I --> CV[converge]
    CV -->|tasks appended| I
```

- Each step has its own input. **Run** sends the matching `/speckit-*` skill to the agent.
- `constitution` is prefilled from [this gist](https://gist.github.com/rcw3bb/c24561ab63c300ae7b4b2153abe689a9), so the default principles change without a plugin release. Edit them before running if you want other principles.
- The gist is read again when the canvas opens, on **Re-check**, when you go to the Constitution step and when you run an unedited default. If it changed since it was shown, the canvas shows the new text and asks you to run again.
- If the gist cannot be read (for example, offline), the canvas says so and you can type your own principles. No copy is bundled with the plugin.
- `specify` requires a feature source: an `intent.md` (chosen or by path), or text written in the canvas.
- The step buttons at the top are clickable at any time, including while a step runs. The only exception is while the **Which step next?** popup is open.
- While a step is running, all other inputs and buttons are disabled except that step's **Mark done** (with its fields) and **Cancel run**.
- The file list for `specify` leaves out `intent.md` files under any `specs` folder.
- When `specify` completes, its `intent.md` is filed in the new spec folder. A file in your project is moved; a file from outside the project, or from another spec folder, is copied. An `intent.md` already in that folder is kept as `intent-1.md` (then `intent-2.md`, and so on).
- References to the old location in that spec folder's files (absolute paths, `file:` links, project-relative and `../` paths) are rewritten relative to the file that holds them. The intent files themselves are not edited.
- The canvas re-checks the chosen source file every few seconds, so its message follows changes on disk.
- `constitution` is required while `.specify/memory/constitution.md` is still the template, and optional afterwards. `clarify`, `checklist` and `analyze` are always optional. Optional steps have a dashed purple outline.
- A step cannot run until the files it needs exist (`spec.md`, `plan.md`, `tasks.md`).
- When a step finishes, the canvas asks which step to run next, including loops back to earlier steps.
- The step you pick there gets a highlighted background, on its card and its button at the top, until it completes or you run a different step.
- To pass a finished step's summary into another step, choose it under **Use output from a previous step** (**None** by default) and edit it if needed.
- The agent reports completion through the canvas. If it does not, use **Mark done**.
- All inputs are disabled while `specify-cli` is not installed. The plugin's session-start check installs it.

Workflow state is stored per project in `extension-data/developer-sdd-workflow/` under the Copilot home folder (`COPILOT_HOME`, or `~/.copilot`), not in your repository.

Run the canvas tests with `node --test plugins/developer/com.github.copilot/extensions/sdd-workflow/tests/workflow.test.mjs`.

## Author

[Dimpletz](https://github.com/dimpletz)
