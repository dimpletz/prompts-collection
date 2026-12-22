# python-developer `v1.4.0`

> A Claude plugin that enforces Python code quality by running `black` and `pylint` automatically after every Python file modification, and provides agents that safely update project dependencies and upgrade the Python runtime.

## Prerequisites

- **Python** — must be installed and available on the system `PATH`.  
  Verify with:
  ```bash
  python --version
  # or on some systems
  python3 --version
  ```
> `black` and `pylint` do **not** need to be installed manually — the hook installs them automatically when needed.

## Installation

Install via the VS Code Chat Plugin Marketplace using the `dimpletz/prompts-collection` marketplace source and enable the **python-developer** plugin.

## How It Works

### PostToolUse hook

The plugin registers a `PostToolUse` hook (`com.github.copilot/hooks/hooks.json`) that runs `scripts/python-quality.py` after every agent tool call.

When a Python file is created or modified the script:

1. Installs `black` and `pylint` automatically if they are not already present.
2. Runs `black` to auto-format the modified file(s).
3. Runs `pylint` on non-test Python file(s) and surfaces findings as additional context so the agent can iterate and fix issues.

### Python Dependencies Updater agent

`com.github.copilot/agents/PythonDependenciesUpdater.agent.md` updates the dependencies configured in a Python project to their latest versions, using unit tests as the safety net. Invoke it and provide the project directory when asked.

1. Verifies the project has unit tests. If none exist, it warns that updating dependencies is risky and asks whether to proceed.
2. Runs the tests before changing anything; a failing baseline stops the process for your decision.
3. Updates the configured dependencies to the latest versions and runs the tests again.
4. If tests fail, lowers the relevant dependency version step by step (never below the originally configured version) and re-runs the tests until all pass.
5. If code changes are needed because of a dependency update, it asks for your permission before editing any code.
6. Reports each dependency's original, latest, and final version.

### Python Runtime Updater agent

`com.github.copilot/agents/PythonRuntimeUpdater.agent.md` upgrades the Python runtime used by a Python project, using unit tests as the safety net. Invoke it and provide the project directory and target Python version when asked.

1. Verifies the project has unit tests. If none exist, it warns that the upgrade might be risky and asks for confirmation.
2. Runs the tests on the current Python version before changing anything; a failing baseline stops the process for your decision.
3. Upgrades the runtime through the dependency manager when it supports runtime configuration (Poetry, uv, Pipenv). Otherwise it checks that the target Python is installed on the system and asks you to install it first if it is not.
4. Runs the tests again. If they fail, it updates only the relevant dependencies and iterates until all tests pass.
5. If code changes are needed for the new Python version, it asks for your permission before editing any code.
6. Invokes the **Python Dependencies Updater** sub-agent to update all dependencies to the latest versions.
7. Presents a Python upgrade report in the chat.

## Components

```mermaid
graph TD
    A[Agent tool call] --> B{PostToolUse hook}
    B --> C[python-quality.py]
    C --> D{Python file modified?}
    D -- No --> E[Exit silently]
    D -- Yes --> F[Ensure black and pylint are available]
    F --> G[Run black]
    G --> H[Run pylint]
    H --> I[Return findings to agent]
```

## Author

[Dimpletz](https://github.com/dimpletz)
