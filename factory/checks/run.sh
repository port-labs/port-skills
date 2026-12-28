#!/bin/sh
# Every check of the panel, from a clean copy: needs bun and Claude Code. factory/checks/run.sh [logic|draw|engine|decides|valid]
cd "$(dirname "$0")/../.." || exit 1
T=$(mktemp -d) && trap 'rm -rf "$T"' EXIT
logic() { bun --jsx-runtime=classic --jsx-factory=h test ./factory/checks/load.test.ts ./factory/checks/step.test.ts ./factory/checks/send.test.ts; }
draw() { bun --jsx-runtime=classic --jsx-factory=h test ./factory/checks/draw.test.ts ./factory/checks/act.test.ts; }
# engine: as released. decides: the same checks with approve, reject and answer switched on, in the copy only.
# The kit cannot raise a sign-out or a /clear, so the copy gets commands that do.
copy() { mkdir "$1" && cp -R .claude-plugin .mcp.json skills factory "$1/" && node factory/checks/engine/raise.cjs "$1/factory/hooks/register.tsx" && cp factory/checks/port.ts factory/checks/engine/*.test.tsx "$1/factory/hooks/" && rm -r "$1/factory/checks"; }
engine() { copy "$T/p" && claude plugin test "$T/p"; }
decides() { copy "$T/q" && rm "$T/q/factory/hooks/panel.test.tsx" && sed 's/DECIDES: boolean = false/DECIDES: boolean = true/' factory/hooks/kit.ts >"$T/q/factory/hooks/kit.ts" && grep -q 'DECIDES: boolean = true' "$T/q/factory/hooks/kit.ts" && claude plugin test "$T/q"; }
valid() { claude plugin validate . --strict; }
[ -n "$1" ] && { "$1"; exit; }
bad=0
for c in logic draw engine decides valid; do ("$c") >"$T/$c.txt" 2>&1 & eval "p_$c=$!"; done
for c in logic draw engine decides valid; do eval "wait \$p_$c" && echo "ok    $c" || { echo "FAIL  $c"; tail -40 "$T/$c.txt"; bad=1; }; done
exit $bad
