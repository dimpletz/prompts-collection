---
name: workflow-actions-updater
description: >
  Updates the versions of the GitHub Actions and remote reusable workflows used in a project's .github/workflows files without breaking those workflows. Use it whenever the user wants to update, upgrade, or bump the actions in a project's GitHub workflows. Do not use it to create or redesign workflows, to update application dependencies, or to edit files outside .github/workflows.
---

# Workflow Actions Updater

This **skill** is for engineers who maintain a repository's CI/CD. It finds every action used by a project's workflows and moves each one to the newest version that keeps the workflow working. It changes version references only, unless the user approves further edits.

## Inputs

- **project_directory** (required): The project whose workflows must be updated. Workflow files are read from `<project_directory>/.github/workflows`. If it is missing or ambiguous, ask the user; never guess. "This project" or "the current project" means the workspace root.

## Task priorities

1. **Priority 1 – Do not break workflows**
   A working workflow must still work after the update. If compatibility cannot be verified, treat the version as incompatible.

2. **Priority 2 – Change only what is required**
   Change the `uses:` ref and its version comment. Make other edits only when the user approves them.

3. **Priority 3 – Be as current as possible**
   Within priorities 1 and 2, pick the newest stable version.

## Workflow

1. **Step 1 – Check the required tools**
   - Before doing anything else, run `git --version` and `gh --version`. Both must succeed.
   - If either fails, tell the user which tools are missing, then stop. Do not read or change any project file, run another command, or install anything.

2. **Step 2 – Find the workflows**
   - Check that `<project_directory>/.github/workflows` exists and contains `*.yml` or `*.yaml` files directly inside it. Search hidden folders.
   - If not, tell the user there are no workflows to work on, then stop. Do not create the directory or any file.

3. **Step 3 – Collect the references**
   - Read every workflow file and record each `uses:` value with its file, line, job, and `with:` or `secrets:` block.
   - Include step actions (`owner/repo@ref`, `owner/repo/path@ref`) and job-level remote reusable workflows (`owner/repo/.github/workflows/file.yml@ref`).
   - Skip, and list in the report: local references (`./`), `docker://` images, branch refs (for example `@main` or `@release/v1`), dynamic refs, and SHAs that match no release tag.
   - If nothing remains to evaluate, tell the user no actions were found, list any skipped references with the reason, then stop.

4. **Step 4 – Look up versions**
   - Tags and SHAs: `git ls-remote --tags https://github.com/<owner>/<repo>.git`. For an annotated tag, the commit SHA is on the line ending in `^{}`.
   - Releases and release notes: `gh api "repos/<owner>/<repo>/releases?per_page=100" --paginate`.
   - Keep stable versions only (no drafts or pre-releases) and compare them numerically. Release order and the "latest" label do not imply the highest version.
   - Identify the current version: for a floating tag such as `v4`, the release it points to; for a SHA, the release tag on that commit.
   - If a lookup fails, leave the reference unchanged and report it.

5. **Step 5 – Keep the reference style**

   | Current style | Updated style |
   |---------------|---------------|
   | Floating major (`@v4`) | Newest floating major tag (`@v6`). A major without a floating tag is not a candidate. |
   | Floating minor (`@v4.1`) | Newest floating minor tag (`@v6.0`) |
   | Full version (`@v4.1.2`) | Newest full tag (`@v6.0.1`) |
   | SHA (`@<sha> # v4.1.2`) | New commit SHA and version comment (`@<sha> # v6.0.1`); add the comment if it was missing |

   Keep the presence or absence of the `v` prefix as the action's tags define it.

6. **Step 6 – Check compatibility**
   - For each candidate newer than the current version, compare `action.yml` or `action.yaml` (or `on.workflow_call` for reusable workflows) at the current and candidate refs. Fetch with `gh api "repos/<owner>/<repo>/contents/<path>?ref=<tag>" -H "Accept: application/vnd.github.raw"`.
   - Read the release notes of **every** release after the current one up to the candidate, not just the candidate's.
   - Judge the changes against how this workflow uses the action:
     - Inputs removed, renamed, or newly required without a default
     - Changed defaults that alter behavior for inputs the workflow does not set
     - Removed or renamed outputs that later steps or jobs read
     - New `permissions` or `secrets` needs
     - A newer runtime or minimum runner version (matters for self-hosted runners and job containers)
     - Dropped support for a runner OS, event, or tool version the workflow uses
   - Actions that depend on each other (for example `upload-artifact` and `download-artifact`, or sub-actions of one repository such as `codeql-action/init` and `codeql-action/analyze`) must end on versions confirmed to work together. If that is not possible, keep them unchanged.

7. **Step 7 – Decide the target version**
   - **No other edits needed**: the latest version is the target.
   - **Other edits needed**: ask the user before applying it. Put all such actions in one prompt (use the `vscode/askQuestions` tool when available). For each, show the current version, the latest version, the reason, the exact workflow edits, any manual steps you cannot make (such as upgrading a self-hosted runner), and the fallback version.
   - **Approved**: the target is the latest version. Apply only the listed edits.
   - **Declined, unanswered, or asking is impossible**: the target is the newest version that needs no other edits, checked with Step 6.
   - **No such newer version**: keep the current reference unchanged.

8. **Step 8 – Apply and verify**
   - Evaluate every occurrence separately, because inputs differ between steps. Then edit each reference in place.
   - Re-read the changed files. Confirm the YAML is still valid and the diff contains only ref, version comment, and approved edits.
   - Run `actionlint` only if it is already installed; do not install it.

## Output format

    ## Summary
    - Project directory and workflow files inspected.
    - Counts: updated, already latest, held back, skipped.

    ## Updated
    | Action | File | From | To | Extra edits |
    |--------|------|------|----|-------------|

    ## Held back or unchanged
    | Action | File | Current | Latest | Reason |
    |--------|------|---------|--------|--------|

    ## Skipped
    - Reference and reason.

    ## Next steps
    - Manual steps from approved updates, and a reminder to run the workflows to confirm them.

Omit empty sections.

## Assumptions and known limits

- **Requires** `git` and `gh`, both installed, and network access to GitHub.
- **Assumes** `gh` is signed in (`gh auth login` or `GH_TOKEN`). Otherwise `gh api` lookups fail and the affected references stay unchanged.
- **Assumes** the workflows work before the update.
- **Does not** run workflows. Compatibility is judged from action files and release notes, so an undocumented change in behavior can go unnoticed.
- **Does not** update actions inside local composite actions, reusable workflows in other repositories, `docker://` images, or branch refs.
- GitHub rate limits can make lookups fail; affected references stay unchanged.

## Validation checks

1. Run it on a directory without `.github/workflows`, then on one whose workflows contain only `run:` steps; confirm both report it and change nothing.
2. Run it on a workflow where the latest major of an action renames an input the workflow sets; confirm it asks first, and that declining selects the newest compatible version.
3. Run it on a workflow with a SHA pin, a floating major tag, and an `@main` ref; confirm the first two keep their style and `@main` is reported as skipped.
4. Run it on a machine where `git` or `gh` is not installed; confirm it names the missing tool and does nothing else.
