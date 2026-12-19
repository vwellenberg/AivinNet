#!/usr/bin/env bash
#
# One call after `gh pr merge --auto`: waits for the merge, waits until the
# server has deployed the merge commit (scripts/auto-deploy.sh), checks the
# live app and reports in at most ten lines. Meant to run in the background on
# the workstation (Git Bash), instead of hand-written wait loops.
#
#   bash scripts/after-merge.sh <PR> [--probe <file>]...
#
#   --probe <file>  also run this local script on the server (.js .cjs .mjs
#                   .sh .py, repeatable). It gets TOKEN, BASE and the node
#                   modules of ~/uitest, and runs in a folder under /tmp.
#
# AIVINNET_TEST_HOST (user@host) and, if needed, AIVINNET_TEST_KEY (ssh key
# path) name the server, as for release.sh.
#
# Exit: 0 all good
#       1 not merged, or not deployed (or that could not be seen)
#       2 deployed, but the live app is broken or could not be checked
#
# The server is only read. Exceptions: the --probe copies under /tmp, and the
# Home probe (~/uitest/homeprobe.js) saves its own screenshot next to itself.
#
# Timing, in seconds: AFTER_MERGE_INTERVAL (25), AFTER_MERGE_MERGE_TIMEOUT
# (3600), AFTER_MERGE_DEPLOY_TIMEOUT (1500). AFTER_MERGE_LOG names the log.

# No `-e`: every step says for itself what its failure means.
set -uo pipefail

die() {
	echo "❌ $*" >&2
	exit 1
}

usage="usage: bash scripts/after-merge.sh <PR> [--probe <file>]..."
PR=""
probes=()
while [ $# -gt 0 ]; do
	case "$1" in
	--probe)
		[ $# -ge 2 ] || die "$usage"
		[ -f "$2" ] || die "no such probe: $2"
		case "$(basename "$2")" in
		*[!A-Za-z0-9._-]*) die "a probe's name may only hold letters, digits, . _ -: $2" ;;
		*.js | *.cjs | *.mjs | *.sh | *.py) ;;
		*) die "a probe is a .js, .cjs, .mjs, .sh or .py file: $2" ;;
		esac
		probes+=("$2")
		shift 2
		;;
	-*) die "unknown option: $1" ;;
	*)
		[ -z "$PR" ] || die "$usage"
		PR=$1
		shift
		;;
	esac
done
[[ "$PR" =~ ^[0-9]+$ ]] || die "$usage"
HOST=${AIVINNET_TEST_HOST:-}
[ -n "$HOST" ] || die "set AIVINNET_TEST_HOST=user@host"

# `gh` without --repo would ask the upstream this repo is a fork of.
REPO=$(git -C "$(dirname "${BASH_SOURCE[0]}")" remote get-url origin | sed -E 's#\.git$##; s#^.*[/:]([^/:]+/[^/]+)$#\1#')
INTERVAL=${AFTER_MERGE_INTERVAL:-25}
MERGE_TIMEOUT=${AFTER_MERGE_MERGE_TIMEOUT:-3600}
DEPLOY_TIMEOUT=${AFTER_MERGE_DEPLOY_TIMEOUT:-1500}
LOG=${AFTER_MERGE_LOG:-${TMPDIR:-/tmp}/after-merge-$PR-$(date +%Y%m%d-%H%M%S).log}
: >"$LOG" || die "cannot write $LOG"

report=()
SHA=""
log() { printf '%s %s\n' "$(date +%H:%M:%S)" "$*" >>"$LOG"; }
duration() { printf '%dm%02ds' $(($1 / 60)) $(($1 % 60)); }

finish() { # exit code
	local shown=$LOG merged="nicht gemergt"
	# A path the Windows side can open: Git Bash's /tmp means nothing there.
	if command -v cygpath >/dev/null 2>&1; then shown=$(cygpath -m "$LOG"); fi
	[ -z "$SHA" ] || merged=${SHA:0:7}
	{
		printf 'PR #%s · %s · %s\n' "$PR" "$merged" "$(duration "$SECONDS")"
		printf '%s\n' "${report[@]}"
	} | tee -a "$LOG"
	echo "Log: $shown"
	exit "$1"
}

# ---------------------------------------------------------------- the merge

merge_failed() {
	report+=("❌ Merge: $*")
	finish 1
}

checks_in() { # bucket -> the names of the required checks in it
	awk -F'\t' -v want="$1" '$1 == want { printf "%s%s", sep, $2; sep = ", " }' <<<"$checks"
}

errors=0
cancelled=0
manual=0
for ((i = 0; i <= MERGE_TIMEOUT / INTERVAL; i++)); do
	if ! view=$(gh pr view "$PR" --repo "$REPO" --json state,mergeCommit,mergeable,autoMergeRequest \
		--jq '[.state, (.mergeCommit.oid // "-"), .mergeable, (if .autoMergeRequest then "on" else "off" end)] | @tsv' \
		2>>"$LOG"); then
		errors=$((errors + 1))
		[ "$errors" -lt 5 ] || merge_failed "gh antwortet nicht (Details im Log)"
		sleep "$INTERVAL"
		continue
	fi
	errors=0
	IFS=$'\t' read -r state oid mergeable auto <<<"${view//$'\r'/}"
	log "PR: $state mergeable=$mergeable auto-merge=$auto"
	case "$state" in
	MERGED)
		if [[ "$oid" =~ ^[0-9a-f]{40}$ ]]; then
			SHA=$oid
			break
		fi
		;;
	CLOSED) merge_failed "PR wurde ohne Merge geschlossen" ;;
	OPEN)
		[ "$mergeable" != CONFLICTING ] || merge_failed "Konflikt mit dem Ziel-Branch"
		# Exits non-zero while checks are pending or red; the list is what counts.
		checks=$(gh pr checks "$PR" --repo "$REPO" --required --json name,bucket \
			--jq '.[] | [.bucket, .name] | @tsv' 2>>"$LOG" | tr -d '\r')
		red=$(checks_in fail)
		[ -z "$red" ] || merge_failed "roter Pflicht-Check: $red"
		# A run a newer one replaced shows as cancelled for a moment: look twice.
		gone=$(checks_in cancel)
		if [ -n "$gone" ]; then cancelled=$((cancelled + 1)); else cancelled=0; fi
		[ "$cancelled" -lt 2 ] || merge_failed "abgebrochener Pflicht-Check: $gone"
		if [ "$auto" = off ]; then manual=$((manual + 1)); else manual=0; fi
		[ "$manual" -lt 2 ] || merge_failed "Auto-Merge ist aus (gh pr merge --squash --auto)"
		;;
	esac
	sleep "$INTERVAL"
done
[ -n "$SHA" ] || merge_failed "nach $(duration "$SECONDS") nicht gemergt"
report+=("✅ Merge: nach $(duration "$SECONDS")")
log "merged as $SHA"

# ------------------------------------------------------- deploy and live app

# Runs on the server, sent there as text: it can use nothing from above. Lines
# starting with `@@ ` go into the report, `@@end <code>` says it got to the end,
# everything else only into the log.
remote() {
	local sha=$1 interval=$2 timeout=$3
	local unit=aivinnet-deploy.service url=http://localhost:1970
	local state=${XDG_STATE_HOME:-$HOME/.local/state}/aivinnet-deploy
	local repo signal active deployed result i name runner token code out rc dir
	local tries=$((timeout / interval)) idle=0 bad=0 failures=0 passed=() start=$SECONDS

	say() { printf '@@ %s\n' "$*"; }
	end() {
		printf '@@end %s\n' "$1"
		exit "$1"
	}
	prop() { systemctl --user show "$unit" -p "$1" --value 2>/dev/null; }
	took() { printf '%dm%02ds' $(((SECONDS - start) / 60)) $(((SECONDS - start) % 60)); }
	covers() { [ -n "$1" ] && git -C "$repo" merge-base --is-ancestor "$sha" "$1" 2>/dev/null; }
	# Once, at the end: polling the journal is very slow on a small box.
	deploy_failed() {
		local journal line
		say "❌ Deploy: $1"
		journal=$(journalctl --user -u "$unit" -n 30 --no-pager -o cat 2>&1)
		printf '%s\n' "$journal"
		while IFS= read -r line; do say "   ${line:0:160}"; done < <(tail -n 4 <<<"$journal")
		end 1
	}

	repo=$(prop WorkingDirectory)
	repo=${repo:-$HOME/AivinNet}
	if [ -z "$(prop ActiveState)" ]; then
		say "❌ Deploy: systemctl --user antwortet auf dem Server nicht"
		end 1
	fi

	# `deployed` is not compared for equality: merges land in parallel and the
	# timer skips commits, so any later one that contains ours is as good.
	for ((i = 0; ; i++)); do
		signal=$(cat "$state/signal" 2>/dev/null)
		active=$(prop ActiveState)
		deployed=$(cat "$state/deployed" 2>/dev/null)
		covers "$deployed" && break
		# The signal holds this commit, the run that took it is over, and it is
		# not deployed: that run failed. `Result` says so only until the next
		# timer run a minute later, so two such looks count as well. A failed
		# `Result` alone proves nothing: a fetch that failed sets it too.
		if covers "$signal" && [ "$active" != activating ]; then
			idle=$((idle + 1))
			result=$(prop Result)
			if [ "$result" != success ]; then
				deploy_failed "gescheitert (Result=$result)"
			elif [ "$idle" -ge 2 ]; then
				deploy_failed "gescheitert"
			fi
		else
			idle=0
		fi
		if [ "$i" -ge "$tries" ]; then
			if covers "$signal"; then deploy_failed "nach $(took) nicht fertig"; fi
			deploy_failed "nach $(took) kein Deploy-Signal für diesen Commit (Workflow „Deploy“ prüfen)"
		fi
		echo "waiting for the deploy: deployed=${deployed:0:7} signal=${signal:0:7} service=$active"
		sleep "$interval"
	done
	if [ "${deployed:0:7}" = "${sha:0:7}" ]; then
		say "✅ Deploy: ausgerollt nach $(took)"
	else
		say "✅ Deploy: ausgerollt nach $(took) (Stand ${deployed:0:7})"
	fi

	# The next merge may be deploying already, and that restarts the app: wait
	# until the deploy unit is idle and the app answers.
	settle() {
		local i
		for ((i = 0; i < tries; i++)); do
			case "$(prop ActiveState)" in
			activating | deactivating) sleep "$interval" ;;
			*) break ;;
			esac
		done
		for ((i = 0; i < 30; i++)); do
			code=$(curl -s --noproxy '*' --max-time 5 -o /dev/null -w '%{http_code}' "$url/")
			[ "$code" = 200 ] && return 0
			sleep 5
		done
		return 1
	}
	local waited="" asked=$SECONDS
	if ! settle; then
		say "❌ App: HTTP $code"
		end 2
	fi
	if ((SECONDS - asked >= 60)); then waited=" (nach weiteren $(((SECONDS - asked) / 60)) min für den nächsten Deploy)"; fi
	say "✅ App: HTTP 200$waited"

	# Signed by hand with the server's own secret, as client/docs/verification.md
	# describes: no app import, so nothing on the server is touched.
	token=$(python3 -c '
import base64, hashlib, hmac, json, os, sys, time, uuid
cfg = json.load(open(os.environ["HOME"] + "/.config/aivinnet/settings.json"))
def enc(raw): return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()
now = int(time.time())
body = {"sub": {"id": 1}, "iat": now, "nbf": now, "exp": now + 900, "type": "access", "fresh": False, "jti": str(uuid.uuid4())}
signed = enc(json.dumps({"alg": "HS256", "typ": "JWT"}).encode()) + "." + enc(json.dumps(body).encode())
sys.stdout.write(signed + "." + enc(hmac.new(cfg["serverId"].encode(), signed.encode(), hashlib.sha256).digest()))
')
	# The header on stdin: an argument would show the token in the process list.
	code=$(curl -s --noproxy '*' --max-time 10 -o /dev/null -w '%{http_code}' -H @- "$url/auth/user" <<<"Cookie: access_token_cookie=$token")
	if [ "$code" != 200 ]; then
		say "❌ Home-Prüfung: nicht gelaufen (Token abgelehnt, HTTP $code)"
		end 2
	fi
	if [ ! -f "$HOME/uitest/homeprobe.js" ]; then
		say "❌ Home-Prüfung: nicht gelaufen (~/uitest/homeprobe.js fehlt)"
		end 2
	fi

	# The line of a probe's output that says most about its failure.
	why() {
		local line
		line=$(grep -E '=NO|5xx responses: |console errors: |Error' <<<"$1" | grep -v ': none$' | head -n 1)
		[ -n "$line" ] || line=$(tail -n 1 <<<"$1")
		line=${line//"$token"/<token>}
		printf '%s' "${line:0:160}"
	}

	# Runs a probe in a folder, leaving `out` and `rc`.
	probe() {
		local folder=$1 before attempt
		shift
		for attempt in 1 2; do
			before=$(cat "$state/signal" "$state/deployed" 2>/dev/null)
			out=$(cd "$folder" && TOKEN=$token BASE=$url NODE_PATH=$HOME/uitest/node_modules timeout 300 "$@" 2>&1)
			rc=$?
			printf '%s\n' "${out//"$token"/<token>}"
			[ "$rc" != 0 ] && [ "$attempt" = 1 ] || return 0
			# Red while a deploy ran under it says nothing: once more, after it.
			[ "$(cat "$state/signal" "$state/deployed" 2>/dev/null)" != "$before" ] ||
				[ "$(prop ActiveState)" = activating ] || return 0
			echo "a deploy ran during the probe, trying once more"
			settle
		done
	}

	probe "$HOME/uitest" node homeprobe.js
	if [ "$rc" = 0 ]; then
		say "✅ Home-Prüfung: OK"
	else
		bad=1
		say "❌ Home-Prüfung: $(why "$out") (Exit $rc)"
	fi

	if [ "${#probe_names[@]}" -gt 0 ]; then
		dir=$(mktemp -d /tmp/aivinnet-after-merge.XXXXXX) || end 2
		for i in "${!probe_names[@]}"; do
			name=${probe_names[$i]}
			base64 -d <<<"${probe_data[$i]}" >"$dir/$name"
			case "$name" in
			*.sh) runner=bash ;;
			*.py) runner=python3 ;;
			*) runner=node ;;
			esac
			echo "--- $name"
			probe "$dir" "$runner" "./$name"
			echo "--- $name ended with $rc"
			rm -f "$dir/$name"
			if [ "$rc" = 0 ]; then
				passed+=("$name")
				continue
			fi
			bad=1
			failures=$((failures + 1))
			# Two in full, then a count: the report stays within ten lines.
			if [ "$failures" -le 2 ]; then say "❌ Probe $name: $(why "$out") (Exit $rc)"; fi
		done
		if [ "$failures" -gt 2 ]; then say "❌ $((failures - 2)) weitere Probes rot (Log)"; fi
		if [ "${#passed[@]}" -gt 0 ]; then say "✅ Probes: ${passed[*]}"; fi
		# Whatever a probe wrote there (screenshots) stays.
		rmdir "$dir" 2>/dev/null || echo "probe output left in $dir"
	fi
	end $((bad * 2))
}

payload() {
	local probe
	declare -f remote
	echo 'probe_names=(); probe_data=()'
	# `+`: an empty array is "unbound" to bash 3.2 (macOS) under `set -u`.
	for probe in ${probes[@]+"${probes[@]}"}; do
		printf 'probe_names+=(%q); probe_data+=(%q)\n' "$(basename "$probe")" "$(base64 <"$probe" | tr -d '\r\n')"
	done
	printf 'remote %q %q %q\n' "$SHA" "$INTERVAL" "$DEPLOY_TIMEOUT"
}

ssh_cmd=(ssh -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=20 -o ServerAliveCountMax=3)
[ -z "${AIVINNET_TEST_KEY:-}" ] || ssh_cmd+=(-i "$AIVINNET_TEST_KEY")
ssh_cmd+=("$HOST" bash -s)

# The server half only looks, so a dropped connection just runs it again.
part="$LOG.part"
code=""
deploy_seen=""
for attempt in 1 2; do
	payload | "${ssh_cmd[@]}" 2>&1 | tee -a "$LOG" >"$part"
	ssh_status=${PIPESTATUS[1]}
	code=$(sed -n 's/^@@end //p' "$part" | tail -n 1)
	[ -z "$code" ] || break
	deploy_seen=${deploy_seen:-$(sed -n 's/^@@ \(✅ Deploy.*\)/\1/p' "$part")}
	[ "$ssh_status" = 255 ] || break
	log "connection to the server dropped (attempt $attempt)"
	[ "$attempt" = 2 ] || sleep "$INTERVAL"
done

if [ -z "$code" ]; then
	rm -f "$part"
	[ -z "$deploy_seen" ] || report+=("$deploy_seen")
	if [ "$ssh_status" = 255 ]; then
		report+=("❌ Verbindung zum Server zweimal abgebrochen: Stand nicht geprüft")
	else
		report+=("❌ Prüfung auf dem Server endete vorzeitig (ssh $ssh_status): Stand nicht geprüft")
	fi
	if [ -n "$deploy_seen" ]; then finish 2; fi
	finish 1
fi

while IFS= read -r line; do
	case "$line" in
	'@@ '*) report+=("${line#@@ }") ;;
	esac
done <"$part"
rm -f "$part"
finish "$code"
