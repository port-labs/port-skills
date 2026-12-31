// One call to a Port tool, and what limits it: a version that can only read, and a time limit.
// The plain call can change Port. Only dispatch() gets it; everything else uses the version that reads.
import type { EngineInterface, Timer } from 'claude-code';
import { onlyReads } from './read-port';
import type { Call } from './read-port';

export function callPort($: EngineInterface, server: string): Call {
	return async (tool, args) => {
		const answer = await $.mcp.call(server, tool, args);
		let text = (answer.content ?? []).map((block) => block.text ?? '').join('');
		const path = answer.isError ? undefined : savedAnswerPath(text);
		if (path) text = await readTextFile($, path);
		if (answer.isError || !looksLikeJson(text)) throw new Error(text.slice(0, 600) || 'Port gave no answer');
		return JSON.parse(text);
	};
}

// Refuses a tool that is not a read before the call leaves.
export function readOnlyPort($: EngineInterface, server: string): Call {
	return onlyReads(callPort($, server));
}

// A call that never comes back must not hold a screen for ever.
export async function withTimeLimit<Answer>($: EngineInterface, ms: number, work: Promise<Answer>): Promise<Answer> {
	let timer: Timer | undefined;
	try {
		return await Promise.race([
			work,
			new Promise<never>((_, reject) => {
				timer = $.clock.after(ms, () => reject(new Error('Port did not answer in time.')));
			}),
		]);
	} finally {
		// Its type promises cancel. If a timer came without it, an error here would replace the answer of a call that went
		// through. So every cancel in the panel is written like this.
		timer?.cancel?.();
	}
}

// ---- large answers
// They come back as a preview and the path of a file that Claude Code saved, under one of two names by its size.
// Only such a file is read: Port's own words can name any path, also one on another computer.
const SAVED_ANSWER =
	/saved to:? ((?:\/|[A-Za-z]:[\\/])(?![\\/])[^\n]+?[\\/]projects[\\/][^\n]+?[\\/]tool-results[\\/](?:mcp-|toolu_plugin_)[^\\/\n]+?\.(?:txt|json))(?=[\s.]|$)/;
const PARENT_FOLDER = /(^|[\\/])\.\.([\\/]|$)/;

const looksLikeJson = (text: string) => /^\s*[\[{]/.test(text);

function savedAnswerPath(text: string): string | undefined {
	if (looksLikeJson(text)) return undefined;
	const path = SAVED_ANSWER.exec(text.slice(0, 2000))?.[1];
	// With ".." the path would lead out of the folder it names.
	return path && !PARENT_FOLDER.test(path) ? path : undefined;
}

async function readTextFile($: EngineInterface, path: string): Promise<string> {
	// any: the types say it is always text, but an object with the text in it is accepted too.
	const file: any = await $.fs.read(path);
	return typeof file === 'string' ? file : file.text;
}
