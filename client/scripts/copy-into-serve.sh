#!/usr/bin/env bash
#
# Put a finished build into the directory the running app serves.
#
#   copy-into-serve.sh <dist> <serve>
#
# Browsers keep the hashed files for a year (`serve_client_files` in
# src/aivinnet/app_builder.py), so a file must be whole the first time it is
# seen under its name. A plain `cp` onto an existing file empties it and fills
# it again; whoever asked in between would have kept the half. So everything is
# copied next to its target first and then renamed into place, one file at a
# time: a rename on one filesystem is all or nothing.
#
# Files of earlier builds stay. Removing them is prune-serve-assets.sh's job,
# which reads a file's age as "missed the last N minutes of deploys" — the copy
# gives every current file a new date, changed or not.
#
# Tests: tests/test_copy_into_serve.py

set -euo pipefail

DIST="${1:?usage: copy-into-serve.sh <dist> <serve>}"
SERVE="${2:?usage: copy-into-serve.sh <dist> <serve>}"

if [[ ! -f "$DIST/index.html" || -z "$(ls -A "$DIST/assets" 2>/dev/null)" ]]; then
	echo "Not a finished build: $DIST" >&2
	exit 1
fi

# Inside the target, so that both ends of the rename are on one filesystem.
# What an interrupted run left there goes first.
INCOMING="$SERVE/.incoming"
rm -rf "$INCOMING"
cp -R "$DIST" "$INCOMING"

# Rename one entry of the build (a file, or everything below a directory).
place() {
	local file
	find "$INCOMING/$1" -type f -print0 | while IFS= read -r -d '' file; do
		file="${file#"$INCOMING/"}"
		mkdir -p "$SERVE/$(dirname "$file")"
		mv -f "$INCOMING/$file" "$SERVE/$file"
	done
}

# The page last: it names the new files, and a browser asks for them at once.
place assets
for entry in "$INCOMING"/*; do
	entry="${entry##*/}"
	if [[ "$entry" != assets && "$entry" != index.html ]]; then
		place "$entry"
	fi
done
place index.html

rm -rf "$INCOMING"
