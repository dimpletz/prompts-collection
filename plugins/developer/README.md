# Developer `v1.3.0`

> A collection of agents and skills for release notes generation and project file maintenance.

## Prerequisites

- [VS Code](https://code.visualstudio.com/) with the [GitHub Copilot Chat](https://marketplace.visualstudio.com/items?itemName=GitHub.copilot-chat) extension installed and active.
- Python 3.11 or higher (optional) — required only for the automatic `specify-cli` install and upgrade.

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

## Author

[Dimpletz](https://github.com/dimpletz)
