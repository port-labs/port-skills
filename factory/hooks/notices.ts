// Short messages about the last press, and what ends in one: opening the browser and copying.
import type { EngineInterface, RenderSurface } from 'claude-code';
import { saveChoice } from './connection';
import { memory } from './memory';
import { readView, updateView } from './state';

// A message goes away by itself, unless it is to stay until the next press.
export async function showNotice(
	$: EngineInterface,
	text: string,
	{ stay = false, isProblem = false }: { stay?: boolean; isProblem?: boolean } = {},
) {
	const noticeNumber = ++memory.noticeNumber;
	memory.noticeStays = stay;
	await updateView($, (view) => ({ ...view, note: text, bad: isProblem }));
	if (stay) return;
	$.clock.after(6000, async () => {
		if (noticeNumber === memory.noticeNumber) await updateView($, (view) => ({ ...view, note: '' }));
	});
}

// What a press does to a message that stays.
export async function clearNotice($: EngineInterface) {
	if (!memory.noticeStays) return;
	memory.noticeStays = false;
	await updateView($, (view) => ({ ...view, note: '' }));
}

export async function closeTips($: EngineInterface) {
	if (!(await readView($)).tips) return;
	await updateView($, (view) => ({ ...view, tips: false }));
	await saveChoice($, 'tips', true);
}

// ---- links
// In the terminal the browser is opened by the system. In the app the links are the app's own.
const OPEN_COMMAND: Record<string, string[]> = {
	macos: ['open'],
	windows: ['rundll32', 'url.dll,FileProtocolHandler'],
	wsl: ['rundll32.exe', 'url.dll,FileProtocolHandler'],
	// xdg-open can stay for as long as the browser it started, and a command is stopped after 30 seconds: so it is let go.
	linux: [
		'sh',
		'-c',
		'command -v xdg-open >/dev/null && [ -n "$DISPLAY$WAYLAND_DISPLAY$BROWSER" ] || exit 1; nohup xdg-open "$1" >/dev/null 2>&1 </dev/null &',
		'sh',
	],
};

export async function openInBrowser($: EngineInterface, url: string) {
	if (!/^https?:\/\//.test(url)) return;
	try {
		const { platform } = await $.session.info();
		const command = OPEN_COMMAND[platform ?? 'unknown'];
		if (!command) throw new Error('unknown system');
		const result = await $.process.run([...command, url]);
		if (result?.exitCode) throw new Error('did not open');
		await showNotice($, 'Opened in your browser. On another computer? Press y to copy the link.');
	} catch {
		await copyText($, url, 'terminal', 'The browser did not open, so the link is copied. Paste it in your browser.');
	}
}

// surface: where the press came from, because the text goes to the clipboard of that screen.
export async function copyText($: EngineInterface, text: string, surface: RenderSurface | undefined, said = 'Link copied.') {
	if (await isCopied($, text, surface)) await showNotice($, said);
	else await showNotice($, `Copy this yourself: ${text}`, { stay: true });
}

async function isCopied($: EngineInterface, text: string, surface: RenderSurface | undefined): Promise<boolean> {
	try {
		const result = await $.ui.copy({ text, ...(surface ? { surface } : {}) });
		return result.isCopied;
	} catch {
		return false;
	}
}
