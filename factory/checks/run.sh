#!/bin/sh
# Every check of the panel. Needs bun and Claude Code.
#
#   factory/checks/run.sh          all of them, at the same time
#   factory/checks/run.sh PART     only one: logic, draw, engine, decides or valid

# Stops a part at its first command that fails. The shell switches this off in a part called from `if`, `&&` or `||`: there
# the commands after the failed one still run, and only the last one counts. So a part is always called on a line of its own.
set -e
cd "$(dirname "$0")/../.." || exit 1
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT

# ---- the parts

# What the panel reads from Port, what a key does, and what is sent.
logic() {
	bun --jsx-runtime=classic --jsx-factory=h test \
		./factory/checks/load.test.ts \
		./factory/checks/step.test.ts \
		./factory/checks/send.test.ts \
		./factory/checks/wiring.test.ts
}

# What is on screen.
draw() {
	bun --jsx-runtime=classic --jsx-factory=h test \
		./factory/checks/draw.test.ts \
		./factory/checks/act.test.ts
}

# The whole panel inside Claude Code, as released.
engine() {
	copy_plugin "$temp/engine"
	claude plugin test "$temp/engine"
}

# The same action tests with approve, reject and answer switched on, in the copy only.
decides() {
	copy_plugin "$temp/decides"
	decides_hooks=$temp/decides/factory/hooks
	find "$decides_hooks" -name '*.test.tsx' ! -name act.test.tsx -delete
	sed 's/DECIDES: boolean = false/DECIDES: boolean = true/' factory/hooks/actions.ts >"$decides_hooks/actions.ts"
	grep -q 'DECIDES: boolean = true' "$decides_hooks/actions.ts"
	claude plugin test "$temp/decides"
}

valid() {
	claude plugin validate . --strict
}

# Copies the plugin to the folder $1, with the tests and what they share beside the code, where Claude Code looks for them.
# The copy starts from with-test-commands.tsx, which adds commands for what the tests cannot raise by themselves.
copy_plugin() {
	hooks=$1/factory/hooks
	mkdir "$1"
	cp -R .claude-plugin .mcp.json skills factory "$1/"
	rm -r "$1/factory/checks"
	cp factory/checks/port.ts "$hooks/"
	cp factory/checks/engine/*.tsx "$hooks/"
	sed 's/register\.tsx/with-test-commands.tsx/' factory/hooks/hooks.json >"$hooks/hooks.json"
	grep -q 'with-test-commands\.tsx' "$hooks/hooks.json"
}

# ---- run one part, or all of them

if [ -n "$1" ]; then
	"$1"
	exit
fi

started=
for part in logic draw engine decides valid; do
	("$part") >"$temp/$part.txt" 2>&1 &
	started="$started $part:$!"
done

failed=0
for entry in $started; do
	part=${entry%%:*}
	process=${entry##*:}
	if wait "$process"; then
		echo "ok    $part"
	else
		echo "FAIL  $part"
		tail -40 "$temp/$part.txt"
		failed=1
	fi
done
exit $failed
