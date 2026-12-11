#!/usr/bin/env bash
# Opens or updates the one GitHub issue that says the scheduled run on the
# latest ACF Pro failed (.github/workflows/acf-pro-latest.yml).
#
# Usage: scripts/report-acf-pro-latest.sh <acf-pro-version> <run-url>
#
# An empty version means the run failed before it found the latest release.
# Needs `gh` with GH_TOKEN (issues: write) and GH_REPO.
set -euo pipefail

version="${1:-}"
run_url="${2:?Usage: report-acf-pro-latest.sh <acf-pro-version> <run-url>}"
prefix='Scheduled CI fails on the latest ACF Pro'

if [ -n "$version" ]; then
	title="$prefix ($version)"
	what="ACF Pro $version"
else
	title="$prefix"
	what="the latest ACF Pro (its version could not be found)"
fi

body="The scheduled run of the suites on $what failed: $run_url

Pull requests and \`main\` still test the pinned ACF Pro (\`config.acfProVersion\` in package.json). Fix the plugin, or the tests, in a pull request that moves the pin to this version (see docs/development.md, ACF Pro versions)."

number="$(gh issue list --state open --search "\"$prefix\" in:title" --json number,title \
	--jq "map(select(.title | startswith(\"$prefix\"))) | .[0].number // empty")"

if [ -n "$number" ]; then
	gh issue edit "$number" --title "$title" > /dev/null
	gh issue comment "$number" --body "$body"
	echo "Updated issue #$number."
else
	gh issue create --title "$title" --body "$body"
fi
