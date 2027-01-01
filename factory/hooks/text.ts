// Small helpers for text: cleaning, cutting to a width, and writing dates, money and counts.
// A width is a number of terminal cells. After cleanText(), the length of a string is its width on screen.

// ---- making text safe to show
const WIDE_CHARACTER =
	/[\u1100-\u115f\u231a\u231b\u23e9-\u23ec\u23f0\u23f3\u25fd\u25fe\u2614\u2615\u2648-\u2653\u267f\u2693\u26a1\u26aa\u26ab\u26bd\u26be\u26c4\u26c5\u26ce\u26d4\u26ea\u26f2\u26f3\u26f5\u26fa\u26fd\u2705\u270a\u270b\u2728\u274c\u274e\u2753-\u2755\u2757\u2795-\u2797\u27b0\u27bf\u2b1b\u2b1c\u2b50\u2b55\u2e80-\u303e\u3041-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/g;
// Text from Port is data: control characters, direction marks and what nobody can see are taken out, and the letters of a
// flag are written as letters. A double-width character is followed by a zero-width one, so .length still counts cells.
export const cleanText = (text: string) =>
	text
		.normalize('NFC')
		.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
		.replace(/\t/g, '  ')
		.replace(/[\u200b-\u200f\u2060\ufeff\ufe00-\ufe0f\u0300-\u036f]|\ud83c[\udffb-\udfff]/g, '')
		.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g, ' ')
		.replace(/[\ue000-\uf8ff]/g, '▯')
		.replace(/[\p{Cf}\u115f\u1160\u180b-\u180f\u2800\u3164\uffa0\u{e0100}-\u{e01ef}]/gu, '')
		.replace(/\ud83c([\udde6-\uddff])/g, (_flag, letter) => String.fromCharCode(letter.charCodeAt(0) - 0xdde6 + 65))
		.replace(WIDE_CHARACTER, '$&\u200b');

// What a person wrote, as it is sent: without the characters nobody can see. It takes out less than cleanText() does, so a
// few rare ones are sent and not drawn in the terminal, such as the skin tone of an emoji, or an accent that does not join
// its letter.
export const visibleText = (text: string) =>
	text
		.replace(/[\p{Cf}\u115f\u1160\u180b-\u180f\u2800\u3164\uffa0\ufe00-\ufe0f\u{e0100}-\u{e01ef}]/gu, '')
		.replace(/[^\P{C}\n\t]/gu, ' ')
		.trim();

// Markdown from Port, for the app. Only a target that starts with http(s):// stays a link. A picture becomes a link, so
// nothing is loaded from elsewhere, and HTML is shown as text. An invisible character breaks the rest, in code too: where
// code starts and ends can be faked.
export const safeMarkdown = (text: string) =>
	text
		.replace(/!(?=\[)/g, '!\u2060')
		.replace(/\](?=[(:])(?!.[ \t\n]{0,9}<?https?:\/\/)/gi, ']\u2060')
		.replace(/<(?=[a-z\/!?])(?!https?:\/\/)/gi, '<\u2060');

// ---- fitting text into a width
// The longest start of the text that fits, without splitting a wide character.
export function startThatFits(text: string, width: number): string {
	if (width <= 0) return '';
	const cutsCharacter = width < text.length && (text[width] === '\u200b' || /[\ud800-\udbff]/.test(text[width - 1]!));
	return text.slice(0, cutsCharacter ? width - 1 : width);
}

// Cut to the width when it is too long, with … at the end.
export function shorten(text: string, width: number): string {
	if (width <= 0) return '';
	if (text.length <= width) return text;
	return startThatFits(text, width - 1).trimEnd() + '…';
}

// Exactly as wide as asked: cut, or filled up with spaces.
export const padToWidth = (text: string, width: number) => shorten(text, width).padEnd(Math.max(0, width));

// The text as lines that fit the width, for what must be shown exactly as it is: no markdown, nothing left out.
export const wrapText = (text: string, width: number): string[] =>
	cleanText(text)
		.split('\n')
		.flatMap((line) => wrapLine(line, Math.max(4, width)));

function wrapLine(line: string, width: number): string[] {
	const lines: string[] = [];
	let rest = line;
	while (rest.length > width) {
		let start = startThatFits(rest, width) || rest.slice(0, 2);
		// Break after a word, unless that leaves the line almost empty.
		const lastSpace = start.lastIndexOf(' ');
		if (lastSpace > width / 3 && rest[start.length] !== ' ') start = start.slice(0, lastSpace + 1);
		lines.push(start.trimEnd());
		rest = rest.slice(start.length).replace(/^ /, '');
	}
	return [...lines, rest];
}

// ---- links
// Where a link really goes: the part after any "user@", so a look-alike address cannot hide.
export function hostOf(url: string): string {
	const address = /^https?:\/\/([^/?#\\]+)/i.exec(url)?.[1] ?? '';
	return address.split('@').pop()!.replace(/:\d+$/, '').toLowerCase();
}

// "PR #12, acme/shop" for a pull request on GitHub, and "link on example.com" for anything else.
export function linkName(url: string, name = 'link'): string {
	const host = hostOf(url);
	const pullRequest = /\/pull\/(\d+)/.exec(url)?.[1];
	const repository = /^https?:\/\/[^/]+\/([^/]+\/[^/]+)\/pull\//.exec(url)?.[1];
	if (host === 'github.com' && pullRequest && repository) return `PR #${pullRequest}, ${shorten(repository, 28)}`;
	// Of a long host the end is kept: that is the part that says whose it is.
	const shownHost = host.length > 34 ? '…' + host.slice(-33) : host;
	return `${name} on ${shownHost}`;
}

// ---- dates, money, names and counts
// How long ago: 5m, 3h or 2d. Empty when Port gave no date.
export function formatAge(date: string, now: number): string {
	if (!date) return '';
	const minutes = Math.max(0, Math.round((now - Date.parse(date)) / 60000));
	if (minutes < 60) return `${minutes}m`;
	if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
	return `${Math.floor(minutes / 1440)}d`;
}

export function formatDuration(seconds: number): string {
	if (seconds < 90) return `${Math.round(seconds)}s`;
	if (seconds < 5400) return `${Math.round(seconds / 60)}m`;
	return `${(seconds / 3600).toFixed(1)}h`;
}

export const formatDollars = (amount: number) => `$${amount >= 100 ? Math.round(amount) : amount.toFixed(2)}`;
export const nameFromEmail = (email: string) => email.split('@')[0] ?? email;
export const teamName = (team: string) => team.replace(/_+/g, ' ');
// "1 item", "3 items"
export const countLabel = (count: number, one: string, many = one + 's') => `${count} ${count === 1 ? one : many}`;

// A short mark of a text, to see whether it changed.
export function hashText(text: string): string {
	let hash = 5381;
	for (let index = 0; index < text.length; index++) hash = ((hash * 33) ^ text.charCodeAt(index)) >>> 0;
	return hash.toString(36);
}
