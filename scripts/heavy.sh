#!/usr/bin/env bash
# Runs a heavy job on the machine that serves the app: one at a time, behind
# everything else.
#
#   bash scripts/heavy.sh yarn test
#   bash scripts/heavy.sh node ~/uitest/depsmoke.js
#
# Several sessions used to run test suites, builds and headless browsers side by
# side on a 4-core box. The app hardly felt it, the jobs did: they starved each
# other until they timed out, and a measurement under load measures the load.
#
# A second job waits for the first (HEAVY_WAIT seconds, default 1800; then exit 75).
# The lock hangs on this shell alone, so it is gone when the shell is, crash
# included. Exit code: the job's own.
set -euo pipefail

if [[ $# -eq 0 ]]; then
	echo "usage: heavy.sh <command> [args…]" >&2
	exit 64
fi

# Inside another heavy.sh the lock is already ours; waiting for it would be for ever.
if [[ "${HEAVY_HELD:-}" == 1 ]]; then
	exec "$@"
fi

LOCK="${HEAVY_LOCK:-${XDG_CACHE_HOME:-$HOME/.cache}/aivinnet-heavy.lock}"
mkdir -p "$(dirname "$LOCK")"
# Append mode: opening it must not wipe the holder's line.
exec 9>>"$LOCK"
if ! flock -n 9; then
	echo "[heavy] waiting for: $(tail -n 1 "$LOCK")" >&2
	if ! flock -w "${HEAVY_WAIT:-1800}" 9; then
		echo "[heavy] still busy, giving up: $(tail -n 1 "$LOCK")" >&2
		exit 75
	fi
fi
# The program and the folder, never the arguments: a login token may be among them.
echo "$(date '+%F %T') pid $$: $1 in $PWD" >"$LOCK"

export HEAVY_HELD=1
# Not exec, and without the lock's descriptor: a helper the job leaves running
# (a preview proxy, say) would otherwise hold the lock long after the job.
nice -n 19 "$@" 9>&-
