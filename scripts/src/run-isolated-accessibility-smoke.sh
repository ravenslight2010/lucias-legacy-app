#!/usr/bin/env bash
set -euo pipefail

playwright_args=()
if [[ -n "${A11Y_SMOKE_GREP:-}" ]]; then
  playwright_args+=(--grep "$A11Y_SMOKE_GREP")
fi
if [[ -n "${A11Y_SMOKE_PROJECT:-}" ]]; then
  playwright_args+=(--project "$A11Y_SMOKE_PROJECT")
fi

runner_args=(--playwright-config=playwright.a11y.config.ts)
if ((${#playwright_args[@]})); then
  runner_args+=(-- "${playwright_args[@]}")
fi
exec bash "$(dirname "${BASH_SOURCE[0]}")/run-isolated-browser-suite.sh" \
  "${runner_args[@]}"
