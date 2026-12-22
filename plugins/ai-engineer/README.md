# AI Engineer `v1.7.0`

> A collection of skills and an agent for creating, optimizing, and auditing VS Code agents, skills, hooks, plugins, and custom AI instruction files, capturing request intents, and updating models in bulk.

## Prerequisites

- [VS Code](https://code.visualstudio.com/) with the [GitHub Copilot Chat](https://marketplace.visualstudio.com/items?itemName=GitHub.copilot-chat) extension installed and active.

## Installation

Install via the VS Code Chat Plugin Marketplace using the `dimpletz/prompts-collection` marketplace source and enable the **ai-engineer** plugin.

## Usage

Most capabilities are provided as **skills** — invoke them by describing your intent in Copilot Chat. Copilot will automatically select the appropriate skill when the request matches. This plugin also includes the **Model Updater** agent and lifecycle hooks that inject context guidance at session and subagent start.

| Skill | Invoke when… |
|-------|--------------|
| **Agent Maker** | You want to create a new `.agent.md` file for a custom VS Code agent, either at workspace level (`.github/agents/`) or inside a specific plugin directory. |
| **Agent Optimizer** | You want to improve, refactor, or decompose an existing `.agent.md` into an orchestrator + subagent architecture. |
| **Skill Maker** | You want to design a new `SKILL.md` file for an AI skill, either at workspace level (`.agents/skills/`) or inside a specific plugin directory. |
| **Custom Instruction Maker** | You want to create an `AGENTS.md`, `copilot-instructions.md`, or `CLAUDE.md` instruction file that follows the Purpose → Tree → Rules structure. |
| **Hook Maker** | You want to create a lifecycle hook (`hooks.json` + scripts) that runs automatically at session start, subagent start, or after tool use. |
| **Plugin Maker** | You want to scaffold a new plugin with a `plugin.json` manifest, README, and the correct directory structure. Always places `plugin.json` at the plugin root. |
| **Marketplace Maker** | You want to register or synchronize the project's plugins in the VS Code Chat Plugin Marketplace (`marketplace.json` + `README.md`). |
| **Instruction Auditor** | You want a report-only review of any Markdown file that instructs a model (`AGENTS.md`, `copilot-instructions.md`, `.agent.md`, `SKILL.md`, etc.) for contradictions, repetition, ambiguity, safety issues, stale references, and missing coverage. |
| **Intent Maker** | You want to turn a raw request, ticket, thread, or incident into a clear, non-conflicting `intent.md` before design or coding starts. |

| Agent | Invoke when… |
|-------|--------------|
| **Model Updater** | You want to replace one AI model with another in the `model` attribute of front-matter across agents, skills, or prompts. |

## Components

```mermaid
graph TD
    A[ai-engineer plugin]
    A --> B[Agent Maker\nskills/agent-maker/SKILL.md]
    A --> C[Agent Optimizer\nskills/agent-optimizer/SKILL.md]
    A --> D[Skill Maker\nskills/skill-maker/SKILL.md]
    A --> E[Custom Instruction Maker\nskills/custom-instruction-maker/SKILL.md]
    A --> F[Hook Maker\nskills/hook-maker/SKILL.md]
    A --> G[Plugin Maker\nskills/plugin-maker/SKILL.md]
    A --> H[Marketplace Maker\nskills/marketplace-maker/SKILL.md]
    A --> J[Instruction Auditor\nskills/instruction-auditor/SKILL.md]
    A --> K[Intent Maker\nskills/intent-maker/SKILL.md]
    A --> L[Model Updater\ncom.github.copilot/agents/ModelUpdater.agent.md]
    A --> I[Temporary Script Guidance Hook\ncom.github.copilot/hooks/hooks.json]
```

### Agent Maker

Creates well-structured, production-ready VS Code agent files (`.agent.md`) with required frontmatter fields and mandatory body sections. Saves to `plugins/<plugin-name>/com.github.copilot/agents/` when a plugin name is provided, or to `.github/agents/` at workspace level. Enforces consistent structure while allowing domain-specific flexibility.

### Agent Optimizer

Analyzes and improves existing VS Code agent files. Covers quality analysis, guardrail strengthening, workflow optimization, and decomposing monolithic agents into orchestrator + subagent architectures. Preserves the original file's scope — saves optimized files in the same directory as the source (plugin or workspace).

### Skill Maker

A meta-skill for designing new `SKILL.md` files. Clarifies purpose, inputs, priorities, and workflow so that downstream assistants behave predictably and are easy to maintain. Saves to `plugins/<plugin-name>/skills/<skill-name>/SKILL.md` when a plugin name is provided, or to `.agents/skills/<skill-name>/SKILL.md` at workspace level.

### Custom Instruction Maker

Creates structured AI instruction files (`AGENTS.md`, `copilot-instructions.md`, `CLAUDE.md`) following the Purpose → Tree → Rules structure with a built-in self-improving note-taking engine.

### Hook Maker

Creates VS Code Copilot agent hook configurations (`hooks.json` and companion shell/PowerShell scripts). Covers all lifecycle events (`SessionStart`, `SubagentStart`, `PostToolUse`), both context-injection and exit-code-enforcement patterns, and cross-platform script generation.

### Plugin Maker

Scaffolds a complete VS Code Copilot agent plugin: the `plugin.json` manifest (always at the plugin root), directory structure, and `README.md`. Also registers the plugin in `marketplace.json`.

### Marketplace Maker

Registers, synchronizes, and updates the project's plugins in the VS Code Chat Plugin Marketplace. Keeps `.github/plugin/marketplace.json` and the global `README.md` (Plugins table, Agents catalog, Skills catalog, Hooks table) in sync with the actual plugin contents.

### Instruction Auditor

Audits any Markdown file that instructs an AI model and produces an evidence-backed report: contradictions (including cross-file and frontmatter-versus-body), redundancy, ambiguity, safety and prompt-injection risks, stale paths and commands, length and structure, file-type fitness, and missing coverage. Every finding cites a quote and line number and carries a severity. Report-only — it never edits the audited file. The full report is always written to a Markdown file (default `reports/<file-name>-audit-<timestamp>.md` at the workspace root) and only the file path is returned in chat.

### Intent Maker

Turns a raw request (ticket, Slack thread, email, incident) into an `intent.md` using the Plan-stage template: Requested by, What they said (verbatim), What problem this solves, Why now, Constraints already known, and Explicitly out of scope. Asks about unclear sections, offers selectable options (with a custom option last) for "Why now", "Constraints already known", and "Explicitly out of scope" instead of recommending answers, checks that the sections do not conflict, and saves the file as `intent.md` — asking for the target folder when it is not given.

### Model Updater

An agent that replaces one model with another in the `model` attribute of Markdown front-matter (`.agent.md`, `SKILL.md`, `.prompt.md`, etc.) under a location you specify. Asks which model to replace, which model replaces it, and where to look when any of these is unclear. Matches values exactly, edits front-matter only, and reports updated files and any skipped or unusual formats.

### Hooks

Runs on `SessionStart` and `SubagentStart` to inject guidance to use direct shell/PowerShell commands for large, simple file handling (for example, searching text), and use temporary shell/PowerShell scripts for large, complex file handling, then remove temporary scripts after use.

## Author

[Dimpletz](https://github.com/dimpletz)
