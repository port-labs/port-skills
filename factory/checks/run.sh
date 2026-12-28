#!/bin/sh
# Every check of the panel, from a clean copy: needs bun and Claude Code. factory/checks/run.sh [logic|draw|engine|valid]
cd "$(dirname "$0")/../.." || exit 1
T=$(mktemp -d) && trap 'rm -rf "$T"' EXIT
logic() { bun --jsx-runtime=classic --jsx-factory=h test ./factory/checks/load.test.ts ./factory/checks/step.test.ts; }
draw() { bun --jsx-runtime=classic --jsx-factory=h test ./factory/checks/draw.test.ts; }
# The kit cannot raise a sign-out or a /clear, so the copy gets commands that do.
engine() { mkdir "$T/p" && cp -R .claude-plugin .mcp.json skills factory "$T/p/" && node factory/checks/engine/raise.cjs "$T/p/factory/hooks/register.tsx" && cp factory/checks/port.ts factory/checks/engine/*.test.tsx "$T/p/factory/hooks/" && rm -r "$T/p/factory/checks" && claude plugin test "$T/p"; }
valid() { claude plugin validate . --strict; }
[ -n "$1" ] && { "$1"; exit; }
bad=0
for c in logic draw engine valid; do ("$c") >"$T/$c.txt" 2>&1 & eval "p_$c=$!"; done
for c in logic draw engine valid; do eval "wait \$p_$c" && echo "ok    $c" || { echo "FAIL  $c"; tail -40 "$T/$c.txt"; bad=1; }; done
exit $bad
