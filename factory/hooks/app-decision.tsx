// The question before something is sent, in the app. It stands in for the page, so nothing else can be pressed by mistake.
import type { Hold, Question, Verb } from '../types';
import { ACTION_LABEL, ACTION_NOTE, confirmationText } from './actions';
import type { AppContext, Drawing, Parts } from './app-parts';

type ActionNote = NonNullable<(typeof ACTION_NOTE)[Verb]>;

// One step at a time: a note or the agent's questions first, and then the confirmation.
export function decisionScreen(parts: Parts, context: AppContext, hold: Hold): Drawing {
	const { details, nav } = context;
	const questions = details[hold.id]?.ask?.form ?? [];
	const question = questions[nav.picks.length];
	const note = ACTION_NOTE[hold.verb];
	if (nav.mode === 'note' && note) return noteStep(parts, context, hold, note);
	if (nav.mode === 'form' && question) return questionStep(parts, context, hold, question, questions.length);
	return confirmStep(parts, context, hold);
}

const confirmationFor = ({ data, details, nav }: AppContext, hold: Hold) =>
	confirmationText(hold, nav, data, details[hold.id]);

// A reason or a note, before the last question.
function noteStep(parts: Parts, context: AppContext, hold: Hold, { question, isRequired }: ActionNote): Drawing {
	const { card, heading, mutedText } = parts;
	return card(
		[
			heading(`${ACTION_LABEL[hold.verb]}: ${confirmationFor(context, hold).name}`),
			mutedText(question),
			...writingBox(parts, context, isRequired ? 'Your reason' : 'Optional', isRequired),
		],
		'text',
	);
}

// One question of the agent, with its choices or a box to write in.
function questionStep(parts: Parts, context: AppContext, hold: Hold, question: Question, questionCount: number): Drawing {
	const { Box, buttonRow, card, heading, mutedText, secondaryButton } = parts;
	const { nav } = context;
	const isWriting = nav.own || !question.options.length;
	const choices = [...question.options, 'Something else'];
	return card(
		[
			heading(confirmationFor(context, hold).name),
			mutedText(`Question ${nav.picks.length + 1} of ${questionCount}`),
			...textLines(parts, question.ask),
			...(isWriting
				? writingBox(parts, context, 'Your answer', true)
				: [
						<Box flexDirection="column" gap="sm" alignItems="flex-start">
							{choices.map((choice, index) => secondaryButton(`pick:${index}`, choice, { id: `pick-${index}` }))}
						</Box>,
						buttonRow(backButton(parts)),
					]),
		],
		'text',
	);
}

// The last screen: what is sent, on what, and what follows.
function confirmStep(parts: Parts, context: AppContext, hold: Hold): Drawing {
	const { Box, buttonRow, card, heading, primaryButton, secondaryButton, styledText } = parts;
	const { data } = context;
	const { title, name, paragraphs, yesLabel } = confirmationFor(context, hold);
	return card(
		[
			heading(title),
			styledText(name, { weight: 'semibold', color: 'text' }),
			...paragraphs.map((paragraph) => <Box flexDirection="column">{textLines(parts, paragraph)}</Box>),
			data.error ? styledText('Port is not answering now. You can confirm when it does.', { color: 'warning' }) : null,
			buttonRow(
				data.error ? null : primaryButton('yes', yesLabel, { id: 'hold-yes' }),
				secondaryButton('no', 'No, go back', { id: 'hold-no' }),
			),
		],
		'text',
	);
}

const backButton = ({ quietButton }: Parts) => quietButton('left', 'Back', { id: 'hold-back' });

// An empty line keeps its height with a space.
const textLines = ({ plainText }: Parts, text: string): Drawing[] => text.split('\n').map((line) => plainText(line || ' '));

function writingBox(parts: Parts, { nav, tools }: AppContext, hint: string, isRequired: boolean): Drawing[] {
	const { Input, buttonRow, primaryButton, secondaryButton } = parts;
	const nextButton = nav.note.trim() || !isRequired ? primaryButton : secondaryButton;
	return [
		<Input
			key={`write-${nav.mode}-${nav.picks.length}`}
			placeholder={hint}
			value={nav.note}
			submitLabel="next"
			onInput={(text: string) => {
				void tools.type(text);
			}}
			onSubmit={(text: string) => {
				// The text has to be kept before "next" reads it.
				void tools.type(text).then(() => tools.go('next'));
			}}
		/>,
		buttonRow(nextButton('next', 'Next', { id: 'hold-next' }), backButton(parts)),
	];
}

// Instead of the question, when Port changed what it was about.
export function changedInPort({ buttonRow, card, heading, plainText, primaryButton }: Parts): Drawing {
	return card(
		[
			heading('This changed in Port'),
			plainText('It is not the same any more as what you read. Nothing was sent.'),
			buttonRow(primaryButton('return', 'Look again', { id: 'look-again' })),
		],
		'warning',
	);
}
