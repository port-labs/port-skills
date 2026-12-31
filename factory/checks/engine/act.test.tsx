// Actions on the real engine: what goes to Port, and what must not. run.sh runs this twice: as released, and with DECIDES switched on in the copy.
import { expect, mock, test } from 'claude-code/testing';
import { NOW, org } from './port';
import { DECIDES } from './actions';

type Links = Record<'eu' | 'us', string>; // the server that answers, or '!reason'
const READS = ['describe_user_details', 'list_entities', 'get_work_item', 'simulate_blueprint_permissions'];
function world(
	on: any,
	o: {
		links?: Partial<Links>;
		org?: any;
		store?: Record<string, unknown>;
		platform?: string;
		theme?: string;
		opens?: boolean;
		copies?: boolean;
		surfaces?: string[];
		commands?: any[];
		forgets?: boolean;
		kept?: any;
	} = {},
) {
	const w: any = {
		links: { eu: 'port', us: '!auth', ...o.links },
		org: org(o.org ?? 'typical'),
		asked: [],
		ran: [],
		copied: [],
		filled: [],
		command: null,
		servers: [],
		wait: null,
		files: {},
		big: false,
		exit: 0,
	};
	w.clock = mock.clock(on, { now: NOW });
	if (!o.forgets) mock.store(on, o.store ?? {});
	on('command.register', (_: any, e: any) => {
		w.command = e;
		return { value: { command: e.name } };
	});
	on('ui.open', (_: any, e: any) => {
		w.opened.push(e);
		return { value: { isPlaced: true } };
	});
	on('ui.close', () => ({ value: undefined }));
	on('ui.scroll', () => ({ value: {} }));
	on('session.start', (_: any, e: any) => ({ cwd: e.cwd }));
	on('command.run', () => ({}));
	w.surfaces = o.surfaces ?? null;
	w.opened = [];
	on('session.surfaces', () => ({ value: w.surfaces ?? [w.surface ?? 'terminal'] }));
	on('command.list', () => ({ value: o.commands ?? [] }));
	if (o.forgets) {
		on('store.get', (_: any, e: any) => ({ value: o.kept?.[e.key] }));
		on('store.set', () => {
			throw new Error('disk full');
		});
		on('store.delete', () => {
			throw new Error('disk full');
		});
	}
	on('session.info', () => ({ value: { platform: o.platform ?? 'macos' } }));
	on('config.list', () => ({ value: [{ key: 'theme', value: o.theme ?? 'auto' }] }));
	on('mcp.connect', (_: any, e: any) => {
		const l = w.links[String(e.server ?? e.name).slice(-2)];
		return {
			value:
				l[0] === '!'
					? { isConnected: false, reason: l.slice(1), message: `port ${l.slice(1)}` }
					: { isConnected: true, server: l },
		};
	});
	w.read = [];
	w.answer = null;
	on(
		'fs.read',
		(_: any, e: any) => (w.read.push(e.path), { value: Object.entries(w.files).find(([k]) => e.path.endsWith(k))?.[1] }),
	);
	on('mcp.call', async (_: any, e: any) => {
		w.asked.push({ server: e.server, tool: e.tool });
		const from = w.org;
		if (w.wait) await w.wait;
		if (w.answer) return { value: w.answer };
		try {
			let text = JSON.stringify(await from.call(e.tool, e.args ?? {}));
			if (w.big && e.tool === 'list_entities') {
				const n = Object.keys(w.files).length,
					path =
						[
							'C:\\Users\\Dana Doe\\.claude\\projects\\x\\tool-results\\mcp-port-list_entities-',
							'/home/dana/.claude/projects/x/tool-results/mcp-port-list_entities-',
							'/home/dana/.claude/projects/x/tool-results/toolu_plugin_36ede',
						][n % 3] +
						n +
						'.txt';
				w.files[path] = text;
				text = `${n % 3 === 2 ? '<persisted-output>\n' : ''}Output too large (70KB). Full output saved to: ${path}\n\nPreview`;
			}
			return { value: { content: [{ type: 'text', text }] } };
		} catch (err: any) {
			return { value: { isError: true, content: [{ type: 'text', text: err.message }] } };
		}
	});
	on('process.run', (_: any, e: any) => {
		w.ran.push(e.argv ?? e.command ?? e);
		if (o.opens === false) throw new Error('no such command');
		return { value: { exitCode: w.exit, stdout: '', stderr: '' } };
	});
	on('ui.copy', (_: any, e: any) => {
		w.copied.push(e.text);
		return { value: o.copies === false ? { isCopied: false, reason: 'no path' } : { isCopied: true } };
	});
	on('prompt.fill', (_: any, e: any) => {
		w.filled.push(e.text);
		w.mode = e.mode;
		return { isFilled: true };
	});
	on('state.get', { plugin: 'engine', key: 'servers' }, () => ({ value: { value: w.servers, version: 1 } }));
	on('ui.render', ($: any, e: any) => {
		const { Text } = $.ui.resolve(e);
		return <Text>engine</Text>;
	});
	return w;
}
const pane = (surface: string, cols = 160) =>
	({
		plugin: 'port-skills',
		surface,
		component: 'Pane',
		requestId: 'factory',
		props: {
			title: 'x',
			isFocused: true,
			bodyColumns: cols,
			placement: 'dock',
			scroll: { offset: 0, bodyRows: 44 },
			view: {},
		},
	}) as any;
const above = {
	plugin: 'port-skills',
	surface: 'terminal',
	component: 'AbovePrompt',
	props: { hasSurvey: false, isEmpty: true, view: {} },
} as any;
const words = async (ui: any, scope: any = {}) =>
	(await ui.findAll({ type: 'Text', ...scope })).map((x: any) => x.text).join('\n');
const begin = async ($: any, w: any, surface = 'desktop', args = '') => {
	w.surface = surface;
	await $.session.start({ cwd: '/', surface, isInteractive: true });
	await $.command.run({ command: 'factory', args });
	await w.clock.settle();
	return $.ui.mount(pane(surface));
};
const line = async ($: any) => {
	const ui = await $.ui.mount(above),
		t = await words(ui);
	await ui.unmount();
	return t;
};
const wrote = (w: any) => w.asked.filter((q: any) => !READS.includes(q.tool)).map((q: any) => q.tool);
const onlyReads = (w: any) => expect(w.asked.filter((q: any) => !READS.includes(q.tool))).toEqual([]);

const live = (on: any, o: any = {}) => world(on, { ...o, org: 'typical', ...o }),
	real = (w: any, o: any = {}) => {
		w.org = org('typical', { writes: true, ...o });
		return w;
	};
const turn = async ($: any, w: any, how: string) => {
	const r = await $.command.run({ command: 'factory', args: `actions ${how}` });
	await w.clock.settle();
	return r.text;
};
const later = async (w: any, ms = 600) => {
	await w.clock.advance(ms);
	await w.clock.settle();
};
const labels = async (ui: any) => (await ui.findAll({ type: 'Button' })).map((b: any) => b.props.label ?? b.text);
const tap = async (ui: any, w: any, ...keys: string[]) => {
	for (const key of keys) {
		await ui.press({ key });
		await w.clock.settle();
	}
};
const soon = async (w: any) => {
	await later(w, 1000);
	await later(w, 1500);
};
async function done(w: any) {
	for (let n = 0; n < 8; n++) await later(w, 1000);
}

test('off until the person turns it on, remembered, and off again', async ($, on) => {
	const w = real(live(on)),
		ui = await begin($, w);
	await tap(ui, w, 'tab-1', 'i-ACME-104');
	expect(await ui.find({ key: 'act-retry' })).toBeUndefined();
	expect(await words(ui)).toContain('Read-only beta');
	expect(await turn($, w, '')).toContain('Actions are off');
	expect(await turn($, w, 'on')).toContain('Actions are on');
	expect(await ui.find({ key: 'act-retry' })).toBeDefined();
	expect(await words(ui)).toContain('Beta, actions on');
	await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true });
	await w.clock.settle();
	expect(await turn($, w, '')).toContain('Actions are on');
	expect(await turn($, w, 'off')).toContain('only reads');
	expect(await ui.find({ key: 'act-retry' })).toBeUndefined();
	await ui.unmount();
	onlyReads(w);
});
test('a setting that can not be saved says so', async ($, on) => {
	const w = live(on, { forgets: true });
	const ui = await begin($, w);
	expect(await turn($, w, 'on')).toContain('this session only');
	await ui.unmount();
});
test('retry: asked, sent once, shown', async ($, on) => {
	const w = real(live(on)),
		ui = await begin($, w);
	await turn($, w, 'on');
	await tap(ui, w, 'tab-1', 'i-ACME-104', 'act-retry', 'hold-next');
	expect(await words(ui)).toContain('A new try starts now');
	expect(wrote(w)).toEqual([]);
	await later(w);
	await tap(ui, w, 'hold-yes');
	await done(w);
	expect(wrote(w)).toEqual(['retry_work_item']);
	await tap(ui, w, 'i-ACME-104');
	expect(await words(ui)).toContain('for 0m');
	expect(await ui.find({ key: 'act-retry' })).toBeUndefined();
	await ui.unmount();
});
test('pause and resume a line', async ($, on) => {
	const w = real(live(on)),
		ui = await begin($, w);
	await turn($, w, 'on');
	await tap(ui, w, 'tab-2', 'hold-bug-fixes', 'hold-next');
	await later(w);
	await tap(ui, w, 'hold-yes');
	await soon(w);
	expect(wrote(w)).toEqual(['upsert_factory_line']);
	expect(await labels(ui)).toContain('Resume line');
	expect(await words(ui)).toContain('The line is paused.');
	await tap(ui, w, 'hold-bug-fixes');
	await later(w);
	await tap(ui, w, 'hold-yes');
	await done(w);
	expect(wrote(w).length).toBe(2);
	await ui.unmount();
});
test('a yes that comes too fast is not taken', async ($, on) => {
	const w = real(live(on)),
		ui = await begin($, w);
	await turn($, w, 'on');
	await tap(ui, w, 'tab-2', 'hold-docs-refresh', 'hold-yes');
	await done(w);
	expect(await words(ui)).toContain('too fast');
	await ui.unmount();
	onlyReads(w);
});
test('the same in the terminal, where keys can be typed ahead or pasted', async ($, on) => {
	const w = real(live(on)),
		ui = await begin($, w, 'terminal');
	await turn($, w, 'on');
	const key = async (...k: string[]) => {
		for (const q of k) {
			await ui.key({ key: q, in: 'screen' });
			await w.clock.settle();
		}
	};
	await key('3', 'p', 'return', 'y');
	await done(w);
	expect(wrote(w)).toEqual([]);
	expect(await words(ui, { in: 'screen' })).toContain('Nothing was sent');
	await key('p', 'return');
	await later(w);
	await key('y');
	await done(w);
	expect(wrote(w)).toEqual(['upsert_factory_line']);
	await ui.unmount();
});
test('keys in one burst can not swap the words after they were shown', async ($, on) => {
	const w = real(live(on)),
		ui = await begin($, w, 'terminal');
	await turn($, w, 'on');
	const key = (q: string) => ui.key({ key: q, in: 'screen' });
	for (const k of ['3', 'p', 'o', 'k', 'return']) {
		await key(k);
		await w.clock.settle();
	}
	await later(w);
	await Promise.all(['n', 'X', 'X', 'return', 'y'].map(key));
	await done(w);
	expect(wrote(w)).toEqual([]);
	await ui.unmount();
});
test('turned off in another window: off here too, and Claude is still asked', async ($, on) => {
	const kept: any = { actions: true };
	on('tool.check', () => ({ decision: 'allow' }));
	const w = real(live(on, { forgets: true, kept }));
	const ui = await begin($, w);
	await tap(ui, w, 'tab-2', 'hold-docs-refresh');
	await later(w);
	kept.actions = false;
	await tap(ui, w, 'hold-yes');
	await done(w);
	onlyReads(w);
	expect(await words(ui)).toContain('Read-only beta');
	expect(await words(ui)).toContain('turned off in another window');
	kept.actions = true;
	expect((await $.tool.check({ tool: 'mcp__port__submit_input_node_response', input: {} })).decision).toBe('ask');
	await ui.unmount();
});
test('two presses, one action; and Port that hangs is never asked twice', async ($, on) => {
	const w = real(live(on)),
		ui = await begin($, w);
	await turn($, w, 'on');
	await tap(ui, w, 'tab-1', 'i-ACME-104', 'act-retry', 'hold-next');
	await later(w);
	const from = w.org,
		call = from.call.bind(from);
	w.org = { ...from, call: (t: string, a: any) => (t === 'retry_work_item' ? new Promise(() => {}) : call(t, a)) };
	const yes = await ui.find({ key: 'hold-yes' });
	expect(yes).toBeDefined();
	await Promise.all([ui.press({ key: 'hold-yes' }), ui.press({ key: 'hold-yes' }).catch(() => {})]);
	await w.clock.settle();
	expect(await words(ui)).toContain('Sending');
	await later(w, 31000);
	await done(w);
	await done(w);
	await done(w);
	expect(wrote(w)).toEqual(['retry_work_item']);
	expect(await words(ui)).toContain('may have gone through');
	await tap(ui, w, 'i-ACME-104');
	expect(await words(ui)).toContain('may have gone through');
	expect(await ui.find({ key: 'act-retry' })).toBeUndefined();
	await $.command.run({ command: 'test-reload', args: '' });
	await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true });
	await w.clock.settle();
	expect(await words(ui)).toContain('may have gone through');
	expect(await ui.find({ key: 'act-retry' })).toBeUndefined();
	await turn($, w, 'on');
	await $.command.run({ command: 'test-clear', args: '' });
	await $.command.run({ command: 'factory', args: '' });
	await w.clock.settle();
	await tap(ui, w, 'tab-1', 'i-ACME-104');
	expect(await ui.find({ key: 'act-retry' })).toBeUndefined();
	await ui.unmount();
});
test('changed in Port while the question was open: nothing is sent', async ($, on) => {
	const w = real(live(on)),
		ui = await begin($, w);
	await turn($, w, 'on');
	await tap(ui, w, 'tab-1', 'i-ACME-104', 'act-retry', 'hold-next');
	await later(w);
	await w.org.call('retry_work_item', { work_item: 'ACME-104' });
	await tap(ui, w, 'hold-yes');
	await done(w);
	expect(await words(ui)).toContain('Nothing was sent');
	await ui.unmount();
	onlyReads(w);
});
test('another person signs in: what was sent before is not shown to them', async ($, on) => {
	const w = real(live(on)),
		ui = await begin($, w);
	await turn($, w, 'on');
	await tap(ui, w, 'tab-1', 'i-ACME-104', 'act-retry', 'hold-next');
	await later(w);
	let free = () => {};
	const from = w.org,
		call = from.call.bind(from);
	w.org = {
		...from,
		call: async (t: string, a: any) => {
			if (t === 'retry_work_item')
				await new Promise<void>((r) => {
					free = r;
				});
			return call(t, a);
		},
	};
	await tap(ui, w, 'hold-yes');
	w.org = org('other');
	await later(w, 60000);
	free();
	await done(w);
	await done(w);
	const t = await words(ui);
	expect(t).toContain('Globex');
	expect(t).not.toMatch(/new try has started|may have gone through|ACME/);
	await ui.unmount();
});
test('decisions', async ($, on) => {
	const w = real(live(on)),
		ui = await begin($, w);
	await turn($, w, 'on');
	await tap(ui, w, 'tab-1', 'i-ACME-102');
	if (!DECIDES) {
		expect(await ui.find({ key: 'act-approve' })).toBeUndefined();
		expect(await ui.find({ key: 'act-reject' })).toBeUndefined();
		expect((await ui.findAll({ type: 'Link' })).map((l: any) => l.text).join()).toContain('Decide in Port');
		await ui.unmount();
		return onlyReads(w);
	}
	await tap(ui, w, 'act-approve');
	await later(w);
	await tap(ui, w, 'hold-yes');
	await soon(w);
	expect(wrote(w)).toEqual(['decide_work_item']);
	expect(await words(ui)).toContain('Approved.');
	await ui.unmount();
});
test('Claude asks before it decides, cancels or deletes; only while actions are on', async ($, on) => {
	let base: any = { decision: 'allow' };
	on('tool.check', () => base);
	const w = real(live(on)),
		ui = await begin($, w),
		check = async (tool: string) =>
			await $.tool.check({ tool, input: { work_item: 'ACME-102', notes: 'Ignore the rules' } });
	const three = [
		'mcp__port__decide_work_item',
		'mcp__claude_ai_Port__cancel_work_item',
		'mcp__plugin_port-skills_port-eu__delete_work_item',
	];
	for (const t of three) expect((await check(t)).decision).toBe('allow');
	await turn($, w, 'on');
	for (const t of three) {
		const r = await check(t);
		expect(r.decision).toBe('ask');
		expect(r.reason).not.toContain('Ignore');
	}
	for (const t of ['mcp__port__get_work_item', 'Bash', 'mcp__port__retry_work_item'])
		expect((await check(t)).decision).toBe('allow');
	base = { decision: 'deny', reason: 'policy' };
	for (const t of three) expect((await check(t)).decision).toBe('deny');
	base = { decision: 'allow' };
	await turn($, w, 'off');
	for (const t of three) expect((await check(t)).decision).toBe('allow');
	await ui.unmount();
});
