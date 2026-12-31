// Port's raw answers are data that anyone may have written. This file turns their text, links and errors into what is safe
// to show and to open.
import type { Region } from '../types';
import { cleanText, shorten, startThatFits } from './text';

// ---- text
export const plainText = (value: unknown) => cleanText(String(value ?? '').replace(/\r/g, ''));

// One line of text, at most maxLength long: a cut always ends in …
export const tidy = (value: unknown, maxLength: number) =>
	shorten(
		plainText(value)
			.replace(/\s*\n\s*/g, ' ')
			.trim(),
		maxLength,
	);
export const titleOrId = (title: unknown, id: string, maxLength: number) => tidy(title, maxLength) || id;
// The name of a person, team or role.
export const shortName = (name: unknown) => tidy(name, 120);

// Long text says that it was cut, and by how much. Nothing is dropped in silence. leftOut: how many characters are not here.
export function longText(value: unknown, maxLength: number): { text: string; leftOut: number } {
	const text = plainText(value);
	const leftOut = Math.max(0, text.length - maxLength);
	if (!leftOut) return { text, leftOut };
	const notice = `The last ${leftOut.toLocaleString('en-US')} characters are not shown here. Open it in Port to read them.`;
	return { text: `${startThatFits(text, maxLength)}\n\n**${notice}**`, leftOut };
}

// Port writes the progress of a review and of checks in codes, with " | " between them.
export function readableProgress(progress: string): string {
	if (!progress) return '';
	return progress.split(' | ').map(readableStep).join('. ') + '.';
}

const readableStep = (step: string) =>
	step
		.replace(/^Review: /, '')
		.replace(/^REVIEW_REQUIRED/, 'Review still required')
		.replace(/^CHANGES_REQUESTED/, 'Changes requested')
		.replace(/^APPROVED/, 'Approved')
		.replace(/^UNKNOWN/, 'Review state unknown')
		.replace(/ \(has feedback\)/, ', with feedback to read')
		.replace(/^Required checks: no_required_checks/, 'No required checks')
		.replace(/^Required checks: failure/, 'Required checks failing')
		.replace(/^Required checks: success/, 'Required checks passing')
		.replace(/^Required checks: pending/, 'Required checks still running')
		.replace(/^in merge queue/, 'In the merge queue');

// The name of something that a stage hands over: "test_results" becomes "Test results".
export function readableLabel(key: string): string {
	const words = tidy(key, 40).replace(/[_-]+/g, ' ').trim();
	return words ? words[0]!.toUpperCase() + words.slice(1) : 'Result';
}

export const isSameText = (value: unknown, text: string) => String(value ?? '').toLowerCase() === text.toLowerCase();

// Port allows no spaces and no control characters in an identifier. One that has them could break the drawing, so it is left
// out, and so is a name that every object has, such as constructor.
export const isSafeId = (id: unknown) => typeof id === 'string' && !!id && !(id in {}) && !/[\s\p{C}]/u.test(id);

// ---- links
export const APP: Record<Region, string> = { eu: 'app.port.io', us: 'app.us.port.io' };

// The page of an item or a line in Port.
export function webLink(region: Region, orgId: string, kind: 'item' | 'line', id: string): string {
	const page = kind === 'item' ? '_factory_work_itemEntity' : '_factory_lineEntity';
	return `https://${APP[region]}/${encodeURIComponent(orgId)}/${page}?identifier=${encodeURIComponent(id)}`;
}

// A web address from Port, or '' when it is not one. It is encoded, never cleaned: a cleaned one could open another page.
export function url(value: unknown): string {
	if (typeof value !== 'string' || value.length > 1999 || !/^https?:\/\/[^\s/]\S*$/.test(value)) return '';
	try {
		return value.replace(/[^\x21-\x7e]+|["<>\\^`{|}]/g, encodeURIComponent);
	} catch {
		return '';
	}
}

// ---- errors
// Why Port did not give a list. off: it says "not found" when the org has no factory lines at all. denied: it says
// "forbidden" when this person may not read them. down: anything else.
export function readProblem(error: unknown): 'off' | 'denied' | 'down' {
	const text = String(error);
	if (/"error":\s*"not_found"|Blueprint with identifier .* was not found/i.test(text)) return 'off';
	if (/status code 403|"error":\s*"forbidden"/i.test(text)) return 'denied';
	return 'down';
}

// Port would not say who this is, or refused them: they are not signed in any more.
export const refused = (error: unknown) => /status code 40[13]|"error":\s*"(unauthorized|forbidden)"/i.test(String(error));
