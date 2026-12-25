# project-scaffolder `v1.0.0`

> A plugin that scaffolds new projects from reusable instructions, including GitHub workflows and an `AGENTS.md` file.

## Installation

Install via the VS Code Chat Plugin Marketplace using the `dimpletz/prompts-collection` marketplace source and enable the **project-scaffolder** plugin.

The skill only runs when **Poetry** is installed. If `poetry --version` fails, it reports that Poetry is required and does nothing else; it never installs Poetry.

This plugin requires the **ai-engineer** plugin, whose `custom-instruction-maker` skill generates the final `AGENTS.md`. If it is not installed, the skill asks you to install it before continuing.

## Skills

| Skill | Description |
|-------|-------------|
| [Scaffold Python Project](skills/scaffold-python-project/SKILL.md) | Scaffolds a new Python project, adds the `test.yml` and `publish.yml` GitHub workflows, and then generates `AGENTS.md`. |

## How It Works

The `scaffold-python-project` skill works with four variables:

| Variable | Description | Default |
|----------|-------------|---------|
| `PROJECT_NAME` | The project name. | None; asked if it cannot be inferred |
| `PROJECT_DESCRIPTION` | The description of the project. | None; asked if it cannot be inferred |
| `PROJECT_VERSION` | The version of the project. | `1.0.0` |
| `MAIN_PACKAGE` | The main package of the project. | Lower-case `PROJECT_NAME` in snake-case |

```mermaid
graph TD
    A[Start] --> P{Poetry installed?}
    P -- No --> Q[Report Poetry is required and stop]
    P -- Yes --> B{ai-engineer installed?}
    B -- No --> C[Ask user to install it]
    B -- Yes --> D[Identify variables]
    C --> D
    D --> E[Ask user to confirm variables]
    E -- Not confirmed --> D
    E -- Confirmed --> F[Scaffold from instructions gist]
    F --> G[Add test.yml and publish.yml]
    G --> H[Generate AGENTS.md]
```

Scaffolding instructions and workflow bases are fetched at runtime from these gists:

- [Scaffolding instructions](https://gist.github.com/rcw3bb/1501549edbcf34716be6f76cb8636ea1)
- [`test.yml` basis](https://gist.github.com/rcw3bb/30f3175e508924d67374242c05585a5e)
- [`publish.yml` basis](https://gist.github.com/rcw3bb/82d643844cb8ffd7ac8531fbb45b0063)
