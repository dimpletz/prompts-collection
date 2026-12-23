#!/usr/bin/env bash
# inject-specify-cli.sh — SessionStart hook for the developer plugin.
# Runs on Linux/macOS. Ensures specify-cli is installed and up to date, then outputs
# the result as additionalContext JSON.

PY=""
for candidate in python python3; do
    if command -v "$candidate" >/dev/null 2>&1; then
        PY="$candidate"
        break
    fi
done

python_valid() {
    [ -n "$PY" ] && "$PY" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)' >/dev/null 2>&1
}

installed=false

if ! command -v specify >/dev/null 2>&1; then
    if python_valid; then
        if "$PY" -m pip install specify-cli >/dev/null 2>&1; then
            # pip may place the script in a directory that is not on PATH yet
            if command -v specify >/dev/null 2>&1 || "$PY" -m pip show specify-cli >/dev/null 2>&1; then
                installed=true
            fi
        fi
    fi
else
    installed=true
    check_output=$(specify self check 2>&1)
    check_status=$?
    # A non-zero exit or an "update available" message means a newer version exists
    if [ "$check_status" -ne 0 ] || printf '%s' "$check_output" | grep -qiE 'update available|newer version|new version|outdated|upgrade'; then
        if [ -n "$PY" ]; then
            "$PY" -m pip install --upgrade specify-cli >/dev/null 2>&1
        fi
    fi
fi

if [ "$installed" = true ]; then
    context="specify-cli is installed"
else
    context="specify-cli not installed"
fi
printf '{"additionalContext":"%s"}\n' "$context"
