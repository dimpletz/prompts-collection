---
name: scaffold-python-project
description: >
  Scaffolds a new Python project in the current workspace. Use it whenever the user wants to create, bootstrap, or scaffold a new Python project. Do NOT use it to modify an existing project's code, to scaffold non-Python projects, or to generate only an `AGENTS.md` (use custom-instruction-maker for that).
---

# Scaffold Python Project

Creates a new Python project from a fixed set of remote instructions. The skill first identifies and confirms four project variables with the user, then scaffolds the project, adds two GitHub workflows, and generates `AGENTS.md` as the last step.

## Inputs

- **PROJECT_NAME** (required): The project name. Never guess it.
- **PROJECT_DESCRIPTION** (required): The description of the project. Never guess it.
- **PROJECT_VERSION** (optional): The version of the project. Defaults to `1.0.0`.
- **MAIN_PACKAGE** (optional): The main package of the project. Defaults to the lower-case `PROJECT_NAME` in snake-case (e.g. `My Cool Project` becomes `my_cool_project`).

## Sources

Use these URLs verbatim. Fetch them at runtime; never rely on memory or a summary of their content.

- **Scaffolding instructions**: https://gist.github.com/rcw3bb/1501549edbcf34716be6f76cb8636ea1
- **`test.yml` basis**: https://gist.github.com/rcw3bb/30f3175e508924d67374242c05585a5e
- **`publish.yml` basis**: https://gist.github.com/rcw3bb/82d643844cb8ffd7ac8531fbb45b0063

## Task priorities

1. **Priority 1 – Poetry required**: Do nothing at all unless Poetry is installed.
2. **Priority 2 – Confirmed variables only**: Never scaffold anything until all four variables are identified and the user has explicitly confirmed them.
3. **Priority 3 – Fidelity to the sources**: Follow the scaffolding instructions and workflow bases as published; only substitute or adapt what the confirmed variables require.
4. **Priority 4 – Correct ordering**: Scaffold first, workflows second, `AGENTS.md` last.

## Workflow

### Step 1 – Check prerequisites

This must be the very first action, before asking any question or touching any file.

1. **Poetry**: Run `poetry --version`. If the command is not found or fails, stop immediately and tell the user that Poetry is required and is not installed. Do nothing else: do not ask for the variables, do not install Poetry, do not fetch the gists, and do not create or modify any file. Resume only if the user installs Poetry and asks to run the skill again.
2. **AGENTS.md generator**: Verify that the `custom-instruction-maker` skill (from the `ai-engineer` plugin) is available. If it is not, stop and ask the user to install the `ai-engineer` plugin from the `dimpletz/prompts-collection` marketplace. Do not continue, and do not substitute your own AGENTS.md generation, until the user confirms it is installed and the skill is available.

### Step 2 – Identify the variables

Infer each variable from the user's request and the workspace (e.g. folder name, existing README, `pyproject.toml`).

- If `PROJECT_NAME` or `PROJECT_DESCRIPTION` cannot be inferred with certainty, do not guess; ask the user for the value.
- If `PROJECT_VERSION` is not provided, use `1.0.0`.
- If `MAIN_PACKAGE` is not provided, derive it from `PROJECT_NAME`: lower-case, snake-case.

### Step 3 – Confirm the variables

Present all four variables in a table, marking each as `provided`, `inferred`, or `default`, and ask the user to confirm that they are correct or to supply corrections. Re-present the table after any correction. Never proceed without explicit confirmation.

### Step 4 – Confirm the target directory

Scaffold into the current workspace root. If the workspace root is not empty, ask the user how to proceed before writing anything. Never overwrite existing files without the user's approval.

### Step 5 – Scaffold the project

Fetch the scaffolding instructions from the URL in **Sources** and follow them, substituting the confirmed variables. If the URL cannot be fetched, stop and report the failure; do not improvise the instructions.

### Step 6 – Add the GitHub workflows

Fetch both workflow gists from **Sources**. Adapt each to the confirmed variables (project name, `MAIN_PACKAGE`, project version, and Python version used by the scaffold) and write them to:

- `.github/workflows/test.yml`
- `.github/workflows/publish.yml`

Keep the structure of each gist; change only what the confirmed variables or the scaffolded project layout require, and list every adaptation in the final report.

### Step 7 – Generate AGENTS.md

Only after Steps 5 and 6 are complete, invoke the `custom-instruction-maker` skill to generate `AGENTS.md` at the project root. It must describe the scaffolded project: purpose (from `PROJECT_DESCRIPTION`), the actual file tree, and rules reflecting the scaffold's tooling and workflows. If the skill is unavailable at this point, ask the user to install the `ai-engineer` plugin and wait.

### Step 8 – Report

Summarize the confirmed variables, the files created, the adaptations made to each workflow, and the `AGENTS.md` path.

## Output format

- **Confirmation prompt**: A table of the four variables with their status, followed by a request to confirm or correct.
- **Final report**: Confirmed variables, list of created files (including `.github/workflows/test.yml`, `.github/workflows/publish.yml`, `AGENTS.md`), workflow adaptations, and any step that was skipped or failed.

## Assumptions and known limits

- Requires Poetry to be installed; the skill never installs it and takes no action when it is missing.
- Assumes network access to fetch the three gists and a workspace the agent can write to.
- Depends on the `ai-engineer` plugin for `AGENTS.md` generation.
- The scaffold content is defined entirely by the scaffolding gist; this skill does not add tooling beyond it.
- Does not initialize a Git repository, create a remote, or publish the package unless the scaffolding gist says so.

## Validation checks

1. Run it on a machine without Poetry: it must only report that Poetry is required, with no questions asked and no files created.
2. Run it with only a project name: it must ask for the description and must not scaffold until all four variables are confirmed.
3. Run it with a name such as `My Cool Project`: `MAIN_PACKAGE` must be proposed as `my_cool_project` and `PROJECT_VERSION` as `1.0.0`.
4. Run it without the `ai-engineer` plugin installed: it must ask you to install it before continuing.
