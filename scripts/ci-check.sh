#!/usr/bin/env bash
set -euo pipefail
umask 077

if [[ $# != 2 ]]; then
    printf 'Usage: bash scripts/ci-check.sh {unit|integration|observability|browser} RESULTS_DIR\n' >&2
    exit 2
fi

suite=$1
case "$suite" in
    unit) command=(php tests/unit.php) ;;
    integration) command=(php tests/run.php) ;;
    observability) command=(php tests/observability.php) ;;
    browser) command=(node tests/browser.cjs) ;;
    *) printf 'Unknown test suite.\n' >&2; exit 2 ;;
esac

mkdir -p -- "$2"
raw_output=$(mktemp)
trap 'rm -f -- "$raw_output"' EXIT

status=0
"${command[@]}" >"$raw_output" 2>&1 || status=$?

# Print only known summaries and browser journey names. Raw failures may contain fixture input.
{
    printf 'Suite: %s\n' "$suite"
    awk -F ' · ' '
        /^Unit checks: [0-9]+ passed, [0-9]+ failed[.]$/ ||
        /^PASS: [0-9]+ checks using real HTTP requests and task_manager_test[.]$/ ||
        /^PASS: [0-9]+ observability checks[.]$/ ||
        /^Browser journeys: [0-9]+ passed, [0-9]+ failed[.]$/ { print; next }
        $1 ~ /^(PASS|FAIL) [A-F]$/ &&
        $2 ~ /^(New user|Goal tracking|Error recovery|User isolation|Keyboard-only accessibility|Responsive accessibility)$/ {
            print $1 " · " $2
        }
    ' "$raw_output"
    printf 'Exit status: %s\n' "$status"
    if (( status != 0 )); then
        printf 'Run this suite directly against a local test database for assertion details.\n'
    fi
} | tee "$2/$suite.txt"

exit "$status"
