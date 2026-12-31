// What a person can do from the panel, and the words for it. Nothing here changes Port: send.ts does that.
import type { Data, Detail, Hold, Item, Job, Line, Nav, Verb, View } from '../types';
import { countLabel } from './text';
import { isAgentRun } from './work';

// Approve, reject, answer and continue stay in Port until its tool can tie a decision to one stage run. This is the only switch.
export const DECIDES: boolean = false;

// acts: the person turned actions on. jobs: what this person sent, on this server and in this organization, the newest last.
// A drawing gets the last 30 of them. decides: only for tests, instead of DECIDES.
// The drawing passes its whole View for it, which has no decides.
export type ActionSettings = Pick<View, 'acts' | 'jobs'> & { decides?: boolean };
export const ACTIONS_OFF: ActionSettings = { acts: false, jobs: [] };

// ---- what is offered
// What this person can do here with an item. Port has the last word; what is known to be refused is not offered.
// ver: a version of the item. cp: the checkpoint that waits. spent: the spend limit is reached. whole: the text to decide on
// arrived complete and is not empty.
export function offers(data: Data, item: Item | undefined, detail: Detail | undefined, settings: ActionSettings): Verb[] {
	if (!settings.acts || data.error || !item) return [];
	// Only with details that are here, and as new as the list.
	if (!detail || detail.error || !detail.run || detail.ver !== item.ver) return [];
	// What was sent for this try is never offered a second time.
	const sent = sentActionFor(settings, item.id, detail);
	if (sent && sent.state !== 'refused') return [];

	if (item.state === 'failed') return detail.canUpdate === false || detail.spent ? [] : ['retry'];

	const canDecideHere = settings.decides ?? DECIDES;
	if (!canDecideHere || item.state !== 'ask' || !detail.ask?.cp || detail.canAnswer === false) return [];
	if (detail.ask.kind === 'question') return detail.ask.form ? ['answer', 'continue'] : ['continue'];
	if (detail.ask.kind !== 'approval') return [];
	// Approving needs the whole text on screen.
	return detail.ask.whole ? ['approve', 'reject'] : ['reject'];
}

export function lineOffers(data: Data, line: Line | undefined, settings: ActionSettings): Verb[] {
	if (!settings.acts || data.error || !line) return [];
	const isSending = (settings.jobs ?? []).some((job) => job.id === line.id && !job.run && job.state === 'sending');
	if (isSending) return [];
	if (line.status === 'paused') return ['resume'];
	return line.status === 'active' ? ['pause'] : [];
}

// The last action that was sent for exactly this. One try can ask more than once, so it belongs to one checkpoint of one try.
export function sentActionFor(settings: ActionSettings, itemId: string, detail: Detail | undefined): Job | undefined {
	const run = detail?.run ?? '';
	const checkpoint = detail?.ask?.cp ?? '';
	return [...(settings.jobs ?? [])].reverse().find((job) => job.id === itemId && job.run === run && job.cp === checkpoint);
}

// ---- the buttons
export const ACTION_LABEL: Record<Verb, string> = {
	approve: 'Approve',
	reject: 'Reject',
	answer: 'Answer',
	continue: 'Continue without',
	retry: 'Retry',
	pause: 'Pause line',
	resume: 'Resume line',
};
export const ACTION_KEY: Record<Verb, string> = {
	approve: 'a',
	reject: 'r',
	answer: 'a',
	continue: 'w',
	retry: 'r',
	pause: 'p',
	resume: 'p',
};

// The button that opens an item in Port. Port decides who may do what, so "we cannot tell" is never shown as "no".
export function portButtonLabel(item: Item, detail: Detail | undefined): string {
	if (item.state === 'failed' && detail?.canUpdate !== false) return 'Fix in Port';
	if (item.state !== 'ask') return 'Open in Port';
	const canAnswer = detail && !detail.error ? detail.canAnswer !== false : item.forMe || item.forTeam;
	if (!canAnswer) return 'Open in Port';
	return detail?.ask?.kind === 'question' ? 'Answer in Port' : 'Decide in Port';
}

// ---- the words
// What a person can write with an action, before they confirm it. maxLength: in characters.
export const ACTION_NOTE: Partial<Record<Verb, { question: string; isRequired: boolean; maxLength: number }>> = {
	reject: { question: 'What has to change? The next try works from this.', isRequired: true, maxLength: 4000 },
	retry: {
		question: 'What should the next try do differently? You can leave this empty.',
		isRequired: false,
		maxLength: 4000,
	},
	pause: {
		question: 'Why? People who see the line can read this. You can leave it empty.',
		isRequired: false,
		maxLength: 500,
	},
};

// The last screen before something is sent: what it is, on what, and what follows.
export function confirmationText(
	hold: Hold,
	nav: Nav,
	data: Data,
	detail: Detail | undefined,
): { title: string; name: string; paragraphs: string[]; yesLabel: string } {
	const item = data.items.find((candidate) => candidate.id === hold.id);
	const line = data.lines.find((candidate) => candidate.id === hold.id);
	const name = item?.title ?? line?.title ?? hold.id;
	const note = nav.note.trim();
	switch (hold.verb) {
		case 'approve':
			return { title: 'Approve this?', name, paragraphs: [detail?.ask?.yes ?? ''], yesLabel: 'Yes, approve' };
		case 'reject':
			return {
				title: 'Reject this?',
				name,
				paragraphs: [detail?.ask?.no ?? '', `Your reason: ${note}`],
				yesLabel: 'Yes, reject',
			};
		case 'answer': {
			const questions = detail?.ask?.form ?? [];
			return {
				title: 'Send these answers?',
				name,
				paragraphs: questions.map(({ n: number, ask }, index) => `${number}. ${ask}\n${nav.picks[index]?.text ?? ''}`),
				yesLabel: 'Yes, send',
			};
		}
		case 'continue':
			return {
				title: 'Continue without answering?',
				name,
				paragraphs: ['The work goes on with its own assumptions, and is told not to ask this again.'],
				yesLabel: 'Yes, continue',
			};
		case 'retry': {
			const stage = item?.stageTitle ? ` “${item.stageTitle}”` : '';
			const cost = isAgentRun({ who: detail?.exec ?? '' }) ? ' An agent does this stage, so it can cost money.' : '';
			return {
				title: `Retry${stage}?`,
				name,
				paragraphs: [`A new try starts now.${cost}`, ...(note ? [`Your note for it: ${note}`] : [])],
				yesLabel: 'Yes, retry',
			};
		}
		case 'pause':
			return {
				title: 'Pause this line?',
				name,
				paragraphs: [
					'Nothing new starts until someone resumes it. Work that is running goes on.',
					...(note ? [`Your reason: ${note}`] : []),
				],
				yesLabel: 'Yes, pause',
			};
		case 'resume': {
			const whatStarts = line?.queued ? `${countLabel(line.queued, 'queued item')} can start` : 'New work can start';
			return {
				title: 'Resume this line?',
				name,
				paragraphs: [`${whatStarts}, as far as there are free slots. Agents that start can cost money.`],
				yesLabel: 'Yes, resume',
			};
		}
	}
}

export const betaBadge = (actionsOn: boolean) => (actionsOn ? 'Beta, actions on' : 'Read-only beta');

export const firstTimeTips = (inApp: boolean, actionsOn = false): string[] => [
	'“For you” lists what waits on you. “Lines” shows where all work is.',
	`${inApp ? 'Click' : 'Press enter on'} an item to read what is being asked.`,
	'“Ask Claude” prepares a question in the chat. You send it, and you decide.',
	...(actionsOn ? ['Actions are on: you confirm each one before it goes to Port.'] : []),
];
