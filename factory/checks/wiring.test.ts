// What no test can try out, because the test kit cannot raise it, is read in the code itself.
// Most checks look at the code without its spaces and line breaks, so a new layout does not break them.
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { withTimeLimit } from '../hooks/port-call';

const HOOKS = new URL('../hooks/', import.meta.url);
const files = readdirSync(HOOKS)
	.filter((name) => /\.tsx?$/.test(name))
	.map((name) => ({ name, code: readFileSync(new URL(name, HOOKS), 'utf8') }));

const withoutSpaces = (code: string) => code.replace(/\s+/g, '');
const timesIn = (code: string, text: string) => code.split(text).length - 1;

// The code of a function at the top level of a file: up to the first line that is only its closing brace.
function functionCode(name: string) {
	const start = new RegExp(`^(export )?(async )?function ${name}\\b`, 'm');
	const file = files.find(({ code }) => start.test(code));
	if (!file) throw new Error(`no function ${name} in factory/hooks`);
	const code = file.code.slice(file.code.search(start));
	return code.slice(0, code.indexOf('\n}'));
}

test('signing out and closing are heard from Claude Code itself', () => {
	const register = withoutSpaces(files.find(({ name }) => name === 'register.tsx')!.code);
	// First the change itself, with next(event). Then serversChanged() looks at the new servers.
	expect(register).toMatch(
		/on\('state\.set',\{plugin:'engine',key:'servers'\}[^{}]*=>\{const(\w+)=awaitnext\(event\);awaitserversChanged\(\$,event\.value\b/,
	);
	// Only for this pane: other plugins have panes too.
	expect(register).toMatch(/on\('ui\.close',[^{}]*=>\{if\(event\.id===PANE\)\{?awaitpaneClosed\(\$\)/);
	// The id in the matchers is the one that the panel opens.
	const pane = withoutSpaces(files.find(({ name }) => name === 'pane.ts')!.code);
	const matchedId = /constPANE(?::typeofPANE_ID)?='([^']+)'/.exec(register)?.[1];
	const openedId = /constPANE_ID='([^']+)'/.exec(pane)?.[1];
	expect(matchedId).toBeDefined();
	expect(openedId).toBe(matchedId);
});

test('a timer that can not be cancelled does not turn an answer into an error', async () => {
	// any: only the clock, with a timer that its type does not allow.
	const engine: any = { clock: { after: () => ({}) } };
	expect(await withTimeLimit(engine, 1000, Promise.resolve('an answer'))).toBe('an answer');
	for (const { name, code } of files) expect(withoutSpaces(code), name).not.toMatch(/\.cancel\(/);
});

test('Port is called in one place, behind the check that it is a read', () => {
	const callers = files.filter(({ code }) => withoutSpaces(code).includes('mcp.call('));
	expect(callers.length).toBe(1);
	const [caller] = callers;
	expect(timesIn(withoutSpaces(caller!.code), 'mcp.call(')).toBe(1);

	// The function that makes the call is the last one that starts at the top level before it.
	const before = caller!.code.slice(0, caller!.code.search(/mcp\s*\.\s*call\s*\(/));
	const callPort = [...before.matchAll(/^(?:export )?(?:async )?(?:function|const) (\w+)/gm)].at(-1)![1]!;

	// Under a second name a use would not be counted below. So other files import it by its own name, and nothing hands it on.
	const module = `['"]\\./${caller!.name.replace(/\.tsx?$/, '')}(\\.tsx?)?['"]`;
	const wholeModule = new RegExp(`(import\\s*\\*[^;]*from|import\\s*\\(|export\\s*[*{][^;]*from)\\s*${module}`);
	const plainImport = new RegExp(`import\\s*\\{(?![^}]*\\b${callPort}\\s+as\\b)[^}]*\\}`, 'g');
	const otherThanCall = new RegExp(`\\b${callPort}\\b(?!\\s*\\()`);
	for (const { name, code } of files) {
		expect(code, name).not.toMatch(wholeModule);
		expect(code.replace(plainImport, ''), name).not.toMatch(otherThanCall);
	}

	// Another file can have a function with the same name, so only files that import this one count.
	const imports = new RegExp(`import\\s*\\{[^}]*\\b${callPort}\\b[^}]*\\}`);
	const uses = files
		.filter(({ name, code }) => name === caller!.name || imports.test(code))
		.map(({ code }) => code.match(new RegExp(`(?<!function )\\b${callPort}\\s*\\(`, 'g'))?.length ?? 0);
	expect(uses.reduce((sum, count) => sum + count, 0)).toBe(2);

	// One use can only read.
	const allCode = files.map(({ code }) => withoutSpaces(code)).join('\n');
	expect(allCode).toContain(`onlyReads(${callPort}($,server))`);

	// The other one is in dispatch(), which splits it in a part that only reads and a part that only writes, each with a time limit.
	const dispatch = withoutSpaces(functionCode('dispatch'));
	expect(dispatch).toContain(`call=${callPort}($,server)`);
	expect(dispatch).toContain('read:timeLimited(onlyReads(call))');
	expect(dispatch).toContain('write:timeLimited(onlyWrites(call))');
	expect(dispatch).toMatch(/timeLimited=[^;]*=>withTimeLimit\(\$,30000,/);
});
