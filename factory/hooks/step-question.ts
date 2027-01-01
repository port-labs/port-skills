// The keys while a question is open: write or choose, and then one last yes. An action opens it, and only that yes makes an
// order.
// While DECIDES is false, only retry, pause and resume open one. Answering, and fieldsOf(), then never run.
import type { Data, Detail, Hold, Nav, Order, Question, Verb } from '../types';
import { ACTION_NOTE, lineOffers, offers } from './actions';
import type { ActionSettings } from './actions';
import { CLOSED, goTo, place, stay, typedCharacter, withoutLastCharacter } from './step-base';
import type { Input, StepResult } from './step-base';
import { visibleText } from './text';

// ---- opening it, and seeing that nothing behind it changed
export function openQuestion({ nav, data, details }: Input, verb: Verb, id: string, changes: Partial<Nav>): StepResult {
	const hold = holdFor(verb, id, data, details);
	const noteFor = `${verb} ${id} ${hold.run}`;
	const takesNote = !!ACTION_NOTE[verb];
	return goTo(nav, {
		...CLOSED,
		...changes,
		scroll: 0,
		hold,
		mode: firstMode(verb),
		note: takesNote && nav.noteFor === noteFor ? nav.note : '',
		noteFor,
	});
}

function firstMode(verb: Verb): Nav['mode'] {
	if (verb === 'answer') return 'form';
	return ACTION_NOTE[verb] ? 'note' : 'sure';
}

const isLineAction = (verb: Verb) => verb === 'pause' || verb === 'resume';

// The action, tied to the item or line as it is now.
function holdFor(verb: Verb, id: string, data: Data, details: Record<string, Detail>): Hold {
	const detail = isLineAction(verb) ? undefined : details[id];
	const lineStatus = data.lines.find((line) => line.id === id)?.status ?? '';
	return {
		verb,
		id,
		key: data.key,
		ver: detail ? detail.ver : lineStatus,
		run: detail?.run ?? '',
		cp: detail?.ask?.cp ?? '',
		seen: detail?.ask?.seen ?? '',
	};
}

// An open question belongs to one item or line, as it was when it opened. Everything behind it has to hold still, at every key.
function isUnchanged(hold: Hold, nav: Nav, data: Data, details: Record<string, Detail>, settings: ActionSettings): boolean {
	if (!offeredNow(hold, nav, data, details, settings).includes(hold.verb)) return false;
	const now = holdFor(hold.verb, hold.id, data, details);
	return (Object.keys(hold) as (keyof Hold)[]).every((field) => hold[field] === now[field]);
}

function offeredNow(hold: Hold, nav: Nav, data: Data, details: Record<string, Detail>, settings: ActionSettings): Verb[] {
	if (isLineAction(hold.verb)) {
		const line = data.lines.find((candidate) => candidate.id === hold.id);
		return lineOffers(data, line, settings);
	}
	const selected = place(nav, data).it;
	if (selected?.id !== hold.id) return [];
	const item = data.items.find((candidate) => candidate.id === hold.id);
	return offers(data, item, details[hold.id], settings);
}

// ---- the keys while it is open. yes, no and next are the names of its buttons.
const isYes = (key: string) => key === 'y' || key === 'yes';
const isNext = (key: string) => key === 'return' || key === 'next';
const isPrevious = (key: string) => key === 'left' || key === 'no';

export function keyInQuestion({ nav, key, data, details, maxScroll, settings }: Input, hold: Hold): StepResult {
	// Port that does not answer for a while has changed nothing: the question stays, only yes has to wait.
	if (data.error && nav.mode === 'sure' && isYes(key)) return stay(nav);
	// Checked as if there were no error: offers() and lineOffers() return nothing while there is one, and that would close the
	// question.
	if (!isUnchanged(hold, nav, { ...data, error: '' }, details, settings))
		return goTo(nav, { ...CLOSED, mode: 'gone', read: false, scroll: 0 });

	const detail = details[hold.id];
	if (nav.mode === 'note') return keyInNote(nav, hold, key);
	if (nav.mode === 'form') return keyInForm(nav, hold, key, detail?.ask?.form ?? [], maxScroll);
	return keyOnLastScreen(nav, hold, key, detail, maxScroll);
}

// ---- writing a note
function keyInNote(nav: Nav, hold: Hold, key: string): StepResult {
	if (isPrevious(key)) return goTo(nav, CLOSED);
	if (!isNext(key)) return writeNote(nav, hold, key);
	const isMissing = ACTION_NOTE[hold.verb]?.isRequired && !nav.note.trim();
	return isMissing ? stay(nav) : goTo(nav, { mode: 'sure', scroll: 0 });
}

function writeNote(nav: Nav, hold: Hold, key: string): StepResult {
	if (key === 'backspace') return goTo(nav, { note: withoutLastCharacter(nav.note) });
	const text = key.startsWith('text:') ? pastedText(key) : typedCharacter(key);
	if (!text) return stay(nav);
	const maxLength = ACTION_NOTE[hold.verb]?.maxLength ?? 4000;
	// The cut can fall inside an emoji. Its first half goes too.
	const note = (nav.note + text).slice(0, maxLength).replace(/[\ud800-\udbff]$/, '');
	return goTo(nav, { note });
}

// Pasted text is only ever text: no key in it is pressed. Line breaks stay, other control characters become spaces.
const pastedText = (key: string) =>
	key
		.slice('text:'.length)
		.replace(/\r\n?/g, '\n')
		.replace(/[^\P{C}\n]/gu, ' ');

// ---- answering, one question at a time
function keyInForm(nav: Nav, hold: Hold, key: string, form: Question[], maxScroll: number): StepResult {
	const question = form[nav.picks.length];
	if (!question) return goTo(nav, CLOSED);
	const isWritten = nav.own || !question.options.length;
	return isWritten
		? keyInWrittenAnswer(nav, hold, key, form, question)
		: keyInOptions(nav, key, form, question.options, maxScroll);
}

function keyInWrittenAnswer(nav: Nav, hold: Hold, key: string, form: Question[], question: Question): StepResult {
	if (isPrevious(key)) return nav.own ? goTo(nav, { own: false, note: '' }) : previousQuestion(nav);
	if (!isNext(key)) return writeNote(nav, hold, key);
	const text = nav.note.trim();
	return text ? giveAnswer(nav, form, { text, own: question.options.length > 0 }) : stay(nav);
}

function keyInOptions(nav: Nav, key: string, form: Question[], options: string[], maxScroll: number): StepResult {
	// After the options comes one more: an answer in the person's own words.
	const ownAnswer = options.length;
	const choose = (index: number): StepResult => {
		if (index === ownAnswer) return goTo(nav, { own: true, note: '' });
		const text = options[index];
		return text === undefined ? stay(nav) : giveAnswer(nav, form, { text, own: false });
	};

	if (isPrevious(key) || key === 'backspace') return previousQuestion(nav);
	if (key === 'up' || key === 'down') {
		const cursor = nav.cur + (key === 'down' ? 1 : -1);
		return goTo(nav, { cur: Math.max(0, Math.min(ownAnswer, cursor)) });
	}
	if (isNext(key)) return choose(nav.cur);
	if (key.startsWith('pick:')) return choose(Number(key.slice('pick:'.length)));
	if (!/^[1-9]$/.test(key)) return stay(nav);
	const index = Number(key) - 1;
	// When not all options are on screen, a number only moves there.
	return maxScroll ? goTo(nav, { cur: Math.min(ownAnswer, index) }) : choose(index);
}

function giveAnswer(nav: Nav, form: Question[], pick: Nav['picks'][number]): StepResult {
	const picks = [...nav.picks, pick];
	const answered: Partial<Nav> = { picks, cur: 0, own: false, note: '' };
	const isLast = picks.length === form.length;
	return goTo(nav, isLast ? { ...answered, mode: 'sure', scroll: 0 } : answered);
}

function previousQuestion(nav: Nav): StepResult {
	return goTo(nav, nav.picks.length ? withoutLastAnswer(nav) : { ...CLOSED, note: '' });
}

const withoutLastAnswer = (nav: Nav): Partial<Nav> => ({ picks: nav.picks.slice(0, -1), cur: 0, own: false, note: '' });

// ---- the last screen: only y, or a click on yes, sends. Nothing else does.
function keyOnLastScreen(nav: Nav, hold: Hold, key: string, detail: Detail | undefined, maxScroll: number): StepResult {
	if (maxScroll && (key === 'down' || key === 'up' || key === 'space')) {
		// The text can have become shorter since the last key.
		const scroll = Math.min(nav.scroll, maxScroll) + (key === 'up' ? -1 : 1);
		return goTo(nav, { scroll: Math.max(0, Math.min(maxScroll, scroll)) });
	}
	if (isYes(key)) {
		// Yes waits until everything was on screen.
		if (nav.scroll < maxScroll) return stay(nav);
		// Not null: an action opens its question in note, form or sure, and the first two were handled before. If it ever were,
		// doAct() in presses.ts sends nothing for it.
		return goTo(nav, { ...CLOSED, read: false, scroll: 0 }, { send: orderOf(nav, detail)! });
	}
	if (key !== 'n' && key !== 'backspace' && !isPrevious(key)) return stay(nav);
	if (ACTION_NOTE[hold.verb]) return goTo(nav, { mode: 'note' });
	if (hold.verb === 'answer') return goTo(nav, { mode: 'form', ...withoutLastAnswer(nav) });
	return goTo(nav, CLOSED);
}

// What a yes would send now. noteConfirmation() in dispatch.ts works it out too, for the question that is on screen, and
// dispatch() there sends an order only when it is the same.
export function orderOf(nav: Nav, detail: Detail | undefined): Order | null {
	if (!nav.hold || nav.mode !== 'sure') return null;
	const { verb } = nav.hold;
	return {
		...nav.hold,
		words: ACTION_NOTE[verb] ? visibleText(nav.note) : '',
		fields: verb === 'answer' ? fieldsOf(detail?.ask?.form ?? [], nav.picks) : {},
	};
}

// The answers under the names of Port's own form. Every question gets one: Port fills in its recommendation for one that is
// left out.
export function fieldsOf(form: Question[], picks: Nav['picks']): Record<string, string> {
	const fields: Record<string, string> = {};
	for (const [index, { n: number, options }] of form.entries()) {
		const pick = picks[index];
		if (!pick) continue;
		if (!options.length) {
			fields[`Question ${number}`] = visibleText(pick.text);
		} else if (pick.own) {
			fields[`Choice ${number}`] = 'Other';
			fields[`Other ${number}`] = visibleText(pick.text);
		} else {
			fields[`Choice ${number}`] = pick.text;
		}
	}
	return fields;
}
