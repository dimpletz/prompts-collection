## Purpose

This repo is a curated collection of specialized AI prompts for VS Code,
organized as a plugin marketplace. It provides agents (.agent.md), skills
(SKILL.md), and custom instructions (.instructions.md / copilot-instructions.md)
across domains: code quality, unit testing, technical writing, requirements
analysis, git management, software evaluation, and more. Content is pure
Markdown — no build step. Install plugins via VS Code's Chat Plugin Marketplace
using the `dimpletz/prompts-collection` marketplace source.

## Tree

- plugins/ — all plugins, grouped by domain
- plugins/*/README.md — per-plugin documentation
- plugins/*/com.github.copilot/agents/ — agent definition files (.agent.md)
- plugins/*/skills/ — skill definition files (SKILL.md)
- plugins/*/plugin.json — plugin manifest, always at the plugin root
- plugins/*/com.github.copilot/hooks/ — hook configuration files (hooks.json)
- plugins/*/scripts/ — hook scripts referenced by hooks.json
- plugins/developer/scripts/inject-specify-cli.ps1 — Windows SessionStart hook script; installs/upgrades specify-cli (Python 3.11+ required) and injects its install status
- plugins/developer/scripts/inject-specify-cli.sh — Linux/macOS SessionStart hook script; same specify-cli install/upgrade check
- plugins/developer/com.github.copilot/extensions/sdd-workflow/ — Spec-Driven Development Workflow canvas (extension.mjs + extension.json, logic in lib/, page in ui/, node:test tests in tests/)
- plugins/developer/com.github.copilot/extensions/bug-workflow/ — Spec-Driven Bug Fix Workflow canvas; same layout, reuses sdd-workflow's lib/, ui/common.js and ui/styles.css
- plugins/technical-writer/ — agents for creating how-to guides, quick reference guides, user guides, and document reviews
- plugins/technical-writer/plugin.json — hook-based plugin manifest
- plugins/technical-writer/com.github.copilot/agents/DocumentReviewer.agent.md — reviews documents from URLs or attachments and produces a multi-section structured Markdown report
- plugins/technical-writer/com.github.copilot/hooks/hooks.json — SessionStart hook that injects DOC_REVIEWER_DIR into agent context
- plugins/technical-writer/scripts/inject-env-variables.ps1 — Windows hook script; reads DOC_REVIEWER_DIR and DOC_PROPOSAL_DIR env vars
- plugins/technical-writer/scripts/inject-env-variables.sh — Linux/macOS hook script; reads DOC_REVIEWER_DIR and DOC_PROPOSAL_DIR env vars
- plugins/instructor/ — agent for creating complete learning modules covering theory, practical applications, and a single end-to-end project
- plugins/instructor/plugin.json — hook-based plugin manifest for instructor
- plugins/instructor/com.github.copilot/agents/ModuleMaker.agent.md — creates a complete teaching module from theory through examples to a finish-to-finish project; hands off automatically to Narration Script Writer
- plugins/instructor/com.github.copilot/agents/NarrationScriptWriter.agent.md — generates a speaker-ready video narration script from a completed module file; invoked by Module Maker or independently
- plugins/instructor/com.github.copilot/hooks/hooks.json — SessionStart hook that injects MODULE_DIR into agent context as INSTRUCTOR_MODULE_DIR
- plugins/instructor/scripts/inject-module-dir.ps1 — Windows hook script; reads MODULE_DIR env var
- plugins/instructor/scripts/inject-module-dir.sh — Linux/macOS hook script; reads MODULE_DIR env var
- plugins/poetry-user/ — detects poetry.lock and injects Poetry usage context; auto-installs Poetry via pip
- plugins/python-developer/ — PostToolUse hook that runs black/pylint on modified Python files, plus dependency-updater and runtime-updater agents
- plugins/python-developer/plugin.json — hook-based plugin manifest for python-developer
- plugins/python-developer/com.github.copilot/agents/PythonDependenciesUpdater.agent.md — updates a Python project's dependencies to the latest versions, verified by unit tests; lowers versions on failures and asks before changing code
- plugins/python-developer/com.github.copilot/agents/PythonRuntimeUpdater.agent.md — upgrades a Python project's runtime via its dependency manager (or a system-installed interpreter), verified by unit tests; fixes breaking dependencies, then invokes Python Dependencies Updater and reports
- plugins/python-developer/com.github.copilot/hooks/hooks.json — PostToolUse hook that runs scripts/python-quality.py
- plugins/python-developer/scripts/python-quality.py — formats with black and lints with pylint after Python file changes
- plugins/evaluator/ — agents for evaluating cloud-native apps, software procurement fit, and vendor responses to RFPs (renamed from software-evaluator)
- plugins/evaluator/plugin.json — hook-based plugin manifest for evaluator
- plugins/evaluator/com.github.copilot/agents/RFPEvaluator.agent.md — buyer-side agent that scores vendor responses against an RFP and saves a ranked evaluation report
- plugins/evaluator/com.github.copilot/hooks/hooks.json — SessionStart hook that injects EVALUATOR_DIR into agent context
- plugins/evaluator/scripts/inject-evaluator-dir.ps1 — Windows hook script; reads EVALUATOR_DIR env var
- plugins/evaluator/scripts/inject-evaluator-dir.sh — Linux/macOS hook script; reads EVALUATOR_DIR env var
- plugins/ai-engineer/plugin.json — hook-based plugin manifest for ai-engineer
- plugins/ai-engineer/com.github.copilot/hooks/hooks.json — SessionStart/SubagentStart hooks that inject temporary-script guidance for large-file handling
- plugins/ai-engineer/scripts/inject-temporary-script-guidance.sh — Linux/macOS hook script for temporary-script guidance
- plugins/ai-engineer/scripts/inject-temporary-script-guidance.ps1 — Windows hook script for temporary-script guidance
- plugins/ai-engineer/skills/instruction-auditor/ — report-only skill that audits any model-instruction Markdown file for contradictions, redundancy, ambiguity, safety issues, stale references, and missing coverage
- plugins/ai-engineer/skills/intent-maker/ — skill that turns a raw request into a clear, non-conflicting intent.md (freeCodeCamp Plan-stage template); asks for the target folder if not given
- plugins/ai-engineer/com.github.copilot/agents/ModelUpdater.agent.md — agent that replaces one model with another in the `model` front-matter attribute of Markdown files under a user-specified location
- plugins/code-reviewer/com.github.copilot/agents/LanguageRulesAuditor.agent.md — sub-agent that applies review rules to diff chunks; dispatched by Code Reviewer orchestrator
- plugins/code-reviewer/skills/review-rules-provider/ — skill that loads and concatenates cross-cutting + language-specific review rules
- plugins/code-reviewer/skills/code-review-report-appender/ — skill that appends findings markdown to the shared report file
- plugins/okf-manager/ — skills for managing OKF v0.2 bundle concept documents (create, update, search, delete)
- plugins/okf-manager/plugin.json — hook-based plugin manifest for okf-manager
- plugins/okf-manager/com.github.copilot/hooks/hooks.json — SessionStart/SubagentStart hook that injects OKF_DEFAULT_BUNDLE_DIR into agent context
- plugins/okf-manager/scripts/inject-okf-bundle-dir.ps1 — Windows hook script; reads OKF_DEFAULT_BUNDLE_DIR env var
- plugins/okf-manager/scripts/inject-okf-bundle-dir.sh — Linux/macOS hook script; reads OKF_DEFAULT_BUNDLE_DIR env var
- plugins/okf-manager/skills/create-okf/ — creates a new OKF v0.2 concept document in a bundle directory
- plugins/okf-manager/references/ — shared decomposition, linking-rules, and completion-verification files; single source of truth loaded by create-okf and update-okf (and any other skill)
- plugins/okf-manager/skills/update-okf/ — updates frontmatter and/or body of an existing OKF concept document
- plugins/okf-manager/skills/search-okf/ — searches an OKF bundle for concept documents matching filters or a free-text query
- plugins/okf-manager/skills/delete-okf/ — deprecates or removes an OKF concept document from a bundle
- plugins/okf-manager/skills/attach-okf/ — hooks an OKF bundle into a project directory by injecting a bundle-use rule into the project's instruction file
- plugins/project-scaffolder/ — skill-only plugin that scaffolds new projects; requires the ai-engineer plugin
- plugins/project-scaffolder/plugin.json — plugin manifest for project-scaffolder
- plugins/project-scaffolder/skills/scaffold-python-project/ — confirms PROJECT_NAME/PROJECT_DESCRIPTION/PROJECT_VERSION/MAIN_PACKAGE, scaffolds a Python project from a gist, adds test.yml and publish.yml workflows, then generates AGENTS.md via custom-instruction-maker
- plugins/github-user/ — skill-only plugin for maintaining a project's GitHub setup
- plugins/github-user/plugin.json — plugin manifest for github-user
- plugins/github-user/skills/workflow-actions-updater/ — updates the actions in a project's .github/workflows without breaking them; asks before edits beyond a version change, else uses the newest compatible version
- custom-instructions/ — global custom instruction files
- docs/canvases.md — conventions learned for plugin canvases; read before creating or changing a canvas
- CHANGELOG.md — marketplace changelog
- README.md — repo overview, plugin table, agent/skill catalog, usage guide

## Rules

- Before creating a new agent, read an existing agent in the same plugin for structure and conventions
- Before creating a new skill, read plugins/ai-engineer/skills/skill-maker/SKILL.md for the canonical format
- Before modifying README.md, read plugins/developer/skills/readme-maintainer/SKILL.md
- Before modifying CHANGELOG.md, read plugins/developer/skills/changelog-maintainer/SKILL.md
- Every plugin must have a plugin.json manifest — it lives at the plugin root (`plugins/<name>/plugin.json`), never in `.claude-plugin/` or `plugin/`; never create a plugin without one
- Hook configuration lives in `plugins/<name>/com.github.copilot/hooks/hooks.json` (`version: 1`, `bash`/`powershell` keys) and references scripts via `${PLUGIN_ROOT}`, never `${CLAUDE_PLUGIN_ROOT}`; hook scripts inject context as flat `{"additionalContext": "..."}` JSON without `hookSpecificOutput`
- `plugin.json` must validate against the Agent Plugins 1.0.0 schema (https://agent-plugins.org/schemas/1.0.0/plugin.schema.json): start with that `$schema`, and use only `$schema`, `name`, `version`, `description`, `author` (`name`/`email`/`url` only), `homepage`, `repository`, `license`, `keywords`, `extensions`; never add `skills`, `agents`, `hooks`, or `mcpServers` — skills live in `skills/`, MCP in `mcp.json`, agents in `com.github.copilot/agents/`, hooks in `com.github.copilot/hooks/`
- Every agent file uses the .agent.md extension; every skill entry point is SKILL.md
- Keep plugin folders named in kebab-case matching the domain (e.g. git-manager, technical-writer)
- When adding a new plugin, agent, or skill, update the tables in README.md to reflect the addition
- When adding a new agent or skill to a plugin, update the `keywords` array in that plugin's plugin.json to include relevant terms for the new agent or skill
- When adding a new agent, update both the Plugins table (Agents column) AND the dedicated Agents catalog section in README.md
- When adding a new skill, update both the Plugins table (Skills column) AND the dedicated Skills catalog section in README.md
- Never update CHANGELOG.md unless the marketplace version in .github/plugin/marketplace.json was explicitly changed by the user
- Always ensure the version in a plugin's plugin.json matches its entry in .github/plugin/marketplace.json
- When a plugin's version in plugin.json is updated, update the matching plugin entry in .github/plugin/marketplace.json to the same version
- When a plugin's version in plugin.json is updated, update the corresponding plugin version in README.md to the same version
- When a plugin's version in plugin.json is updated, update the version in the plugin's own README.md title (e.g. `# Plugin Name \`vX.Y.Z\``) to the same version
- The marketplace version (from .github/plugin/marketplace.json metadata.version) belongs on the ## Marketplace heading in README.md, not on the # title; the version must not be enclosed in backticks or quotes (e.g. `## Marketplace v1.23.0`, not `## Marketplace \`v1.23.0\``)
- When the marketplace version in .github/plugin/marketplace.json is updated, update the version on the ## Marketplace heading in README.md to match
- Never update the marketplace version in .github/plugin/marketplace.json unless the user explicitly instructs you to do so
- When a new plugin is created, add a corresponding entry in .github/plugin/marketplace.json
- When adding a hook-based plugin, also add a row to the Hooks section table in README.md — not just the Plugins table
- The Plugins table must include a Requires column (after Description) listing other plugins whose agents or skills are used; use — if there are no cross-plugin dependencies
- When you create or discover new files, update the Tree above
- Every plugin must have a README.md — never create a plugin without one
- All Markdown content must be clean — no unnecessary code fences wrapping entire documents
- When plugins/okf-manager/skills/create-okf/SKILL.md or update-okf/SKILL.md is modified, check whether the change (new rule, new step, or structural pattern) should also apply to the other skill and update it accordingly; the two skills share Linking Rules, Decomposition, bundle scan, and output patterns

## Note-taking

- After each task, log any correction, preference, or pattern learned.
- Write to the matching docs file's "Session learnings" section;
  if none fits, add to Rules above. One dated line, plain language.
  e.g. "Plugin manifests require 'version' field in plugin.json (learned 3/29)"
- 3+ related notes → create a new docs/ file. Move notes there.
  Update the Tree. Keep this file under 100 lines.

## Session learnings

- Hook-based plugins require a row in both the Plugins table AND the Hooks section table in README.md; omitting the Hooks row was caught on review (learned 2026-04-19)
- Agents and Skills sections in README.md are standalone catalogs that must be kept in sync with the Plugins table; sub-agents and new skills were missing from their catalog sections (learned 2026-04-19)
- Skill companion scripts must live under each skill directory (`skills/<skill-name>/scripts/`) rather than plugin-level `scripts/` (learned 2026-05-14)
- README.md has no dedicated Hooks section table; the `Hooks` column in the Plugins table is the hooks catalog — skip the "Hooks section table" rule until that section is added (learned 2026-08-16)
- Shared OKF rules (Decomposition, Linking Rules, Step 8) live once in `plugins/okf-manager/references/`, outside any skill; skills link to them as `../../references/<file>.md`, never copy them inline (learned 2026-10-18)
- Renaming a plugin means updating its folder, plugin.json name/keywords, marketplace.json name/source, root README row and links, and the plugin README; bump the plugin major version since the plugin id changes (learned 2026-11-10)
- Create new skills by invoking the `skill-maker` skill, not by writing SKILL.md ad hoc (learned 2026-12-25)
- Skills that depend on external CLI tools check they are installed before anything else; if one is missing, report it and do nothing (learned 2026-12-25)
- Don't bump a plugin's version when adding a feature unless the user asks for it (learned 2027-01-01)
