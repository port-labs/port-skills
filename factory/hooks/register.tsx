// Connects the panel to Claude Code: which Port to read, when to read it, and what a press does.
// Nothing changes in Port unless the person turned actions on, and then only through dispatch().
import { atom, read, update } from 'claude-code';
import type { Register } from 'claude-code';
import type { Bell, Data, Detail, Gate, Item, Job, Look, Nav, Order, Press, Region, Scope, View } from '../types';
import { DARK, DECIDES, LIGHT, WORDS, count, cut, hiddenFrom, lineOffers, needsMe, offers } from './kit';
import { fillRoles, loadAll, onlyReads, peek, pick, readItem, refused, squeeze, tidy, unread, webLink } from './load';
import type { Call, RoleCache } from './load';
import { complete, onlyWrites, send } from './send';
import { START, click, orderOf, place, step } from './step';
import type { Act } from './step';
import { App } from './app';
import { Setup, forAdmin } from './setup';

const PANE = 'factory',
	OPENING: Gate = { kind: 'loading' };
const gate = atom({ plugin: 'port-skills', key: 'gate' } as const, OPENING);
const data = atom({ plugin: 'port-skills', key: 'data' } as const, null);
const details = atom({ plugin: 'port-skills', key: 'details' } as const, {});
const view = atom({ plugin: 'port-skills', key: 'view' } as const, {
	light: false,
	full: false,
	shown: false,
	tips: false,
	note: '',
	acts: false,
	jobs: [],
});
const nav = atom({ plugin: 'port-skills', key: 'nav' } as const, START);
const press = atom({ plugin: 'port-skills', key: 'press' } as const, { n: 0, keys: [] });
const bell = atom({ plugin: 'port-skills', key: 'bell' } as const, { ask: 0, fix: 0, top: '', key: '' });

// ---- Port
// Every call to Port goes through here. port() refuses a tool that is not a read before it leaves; only dispatch() uses the other one.
const port = ($: any, server: string): Call => onlyReads(raw($, server));
const raw =
	($: any, server: string): Call =>
	async (tool, args) => {
		const r = await $.mcp.call(server, tool, args);
		let text = (r.content ?? []).map((c: any) => c.text ?? '').join('');
		// A large answer comes back as a preview and the path of a file that Claude Code saved, under one of two names by its size. Only such a file is read: Port's own words can name any path, also one on another computer.
		const saved =
			!r.isError &&
			!/^\s*[\[{]/.test(text) &&
			/saved to:? ((?:\/|[A-Za-z]:[\\/])(?![\\/])[^\n]+?[\\/]projects[\\/][^\n]+?[\\/]tool-results[\\/](?:mcp-|toolu_plugin_)[^\\/\n]+?\.(?:txt|json))(?=[\s.]|$)/.exec(
				text.slice(0, 2000),
			);
		if (saved && !/(^|[\\/])\.\.([\\/]|$)/.test(saved[1]!)) {
			const f = await $.fs.read(saved[1]);
			text = typeof f === 'string' ? f : f.text;
		}
		if (r.isError || !/^\s*[\[{]/.test(text)) throw new Error(text.slice(0, 600) || 'Port gave no answer');
		return JSON.parse(text);
	};
const REGIONS = ['eu', 'us'] as const;
const keep = async ($: any, key: string, value: unknown) => {
	try {
		await $.store.set(key, value);
		return true;
	} catch {
		return false; /* a choice that is not remembered is asked again */
	}
};
const kept = async ($: any, key: string): Promise<any> => {
	try {
		return await $.store.get(key);
	} catch {
		return undefined;
	}
};
async function where($: any): Promise<Scope | Gate> {
	const [eu, us]: any[] = await Promise.all(
			REGIONS.map(async (r) => {
				try {
					return await $.mcp.connect(`port-${r}`);
				} catch (err) {
					return { isConnected: false, reason: 'failed', message: String(err) };
				}
			}),
		),
		saved = await kept($, 'region');
	const links = { eu, us } as Record<Region, any>,
		got = pick(
			links,
			REGIONS.find((r) => r === saved),
		);
	if ('server' in got && !('kind' in got)) return got;
	const g = got as Gate;
	// A connection that failed is not signed out. connect() never tries it again, but a call does, so go on and ask.
	if (g.kind === 'down') {
		const region = g.region ?? (eu.reason === 'failed' ? 'eu' : 'us'),
			d = await read($, data),
			server = d?.region === region ? d.key.split('|')[0] : await entry($, region, links[region].message);
		return server ? { server, region, ...(g.other ? { other: g.other } : {}) } : g;
	}
	return g.region ? { ...g, server: await entry($, g.region, links[g.region].message) } : g;
}
// The name to look for in /mcp, exactly as it is listed there. The person's own entry for Port can have any name.
async function entry($: any, region: Region, message = ''): Promise<string | undefined> {
	return (
		/MCP server "([^"]+)"/.exec(message)?.[1] ?? (await servers($)).find((s) => s.name.endsWith(`port-${region}`))?.name
	);
}
async function servers($: any): Promise<{ name: string; state: string }[]> {
	try {
		return (await $.state.get({ plugin: 'engine', key: 'servers' })).value ?? [];
	} catch {
		return [];
	}
}

// ---- loading
// One load at a time counts: an overtaken one never writes. turn also moves on when the person picks another Port.
// reminders: the person's own choice, with /factory quiet. quiet: nothing to look for in this Port, so checks pause.
// asking: the server a load or check is reading from. picking: the person is choosing another Port, so nothing loads by itself.
let turn = 0,
	began = 0,
	asking = '',
	picking = false,
	roles: RoleCache = new Map(),
	command = 'factory',
	reminders = true,
	quiet = false;
const reading = new Set<string>();
const hush = ($: any) => update($, bell, (b: Bell) => ({ ...b, ask: 0, fix: 0, top: '', key: '' }));
// Everything that belongs to a person. The data goes first: a detail that is still on its way checks it.
const forget = async ($: any, next: Gate = OPENING) => {
	who++;
	reading.clear();
	roles.clear();
	await update($, gate, () => next);
	await update($, data, () => null);
	await update($, details, () => ({}));
	await update($, nav, (n: Nav) => ({ ...START, seen: n.seen }));
	await update($, view, (v: View) => ({ ...v, jobs: [], note: '' }));
	await hush($);
};
// A call that never comes back must not hold a screen for ever.
async function within<T>($: any, ms: number, work: Promise<T>): Promise<T> {
	let t: any;
	try {
		return await Promise.race([
			work,
			new Promise<never>((_, no) => {
				t = $.clock.after(ms, () => no(new Error('Port did not answer in time.')));
			}),
		]);
	} finally {
		t?.cancel?.();
	}
}
async function load($: any, force = false) {
	const now = await $.clock.now();
	if (!force && (picking || (began && now - began < 45000))) return;
	const mine = ++turn,
		live = () => mine === turn;
	began = now;
	try {
		if (!(await read($, data)) && (force || (await read($, gate)).kind === 'loading')) await update($, gate, () => OPENING);
		$.clock.after(15000, async () => {
			if (live() && began) await update($, gate, (g: Gate) => (g.kind === 'loading' ? { ...g, slow: true } : g));
		});
		const on = await where($);
		if (!live()) return;
		const had: Data | null = await read($, data);
		if ('kind' in on) {
			// no Port to read: what was on screen may belong to a connection that is gone
			if (on.kind === 'down' && had)
				return void (await update($, data, (d: Data | null) => d && { ...d, error: on.message || 'No connection' }));
			await forget($);
			return void (await update($, gate, () => on));
		}
		const known = async (key: string) => {
			if (!live()) return;
			const old = (await read($, data))?.key,
				b = (await read($, bell)).key,
				g = await read($, gate);
			if ((old && old !== key) || (b && b !== key) || (g.me && !key.endsWith(`|${g.me}`))) await forget($);
		};
		if (had && !had.key.startsWith(`${on.server}|`)) await forget($);
		asking = on.server;
		try {
			const call = port($, on.server),
				got = await loadAll(call, on, now, roles, known);
			if (!live()) return;
			if ('gate' in got) {
				await forget($);
				return void (await update($, gate, () => got.gate));
			}
			await update($, data, () => got.data);
			await post($);
			await update($, gate, () => OPENING);
			quiet = false;
			if (!(await kept($, 'region'))) await keep($, 'region', on.region);
			await ring($, got.data);
			if (!(await kept($, 'tips'))) await update($, view, (v: View) => ({ ...v, tips: true }));
			const it = place(await read($, nav), got.data).it;
			if (it) void look($, it.id, true);
			const more = await fillRoles(call, got.data, roles);
			if (more && live()) {
				await update($, data, () => more);
				await ring($, more);
			}
		} catch (err) {
			if (!live()) return;
			if (refused(err)) {
				await forget($);
				return void (await update(
					$,
					gate,
					() => ({ kind: 'signin', region: on.region, server: on.server, ...(on.other ? { other: on.other } : {}) }) as Gate,
				));
			}
			// The last numbers stay, marked as old: they came through this same connection, for this same person.
			const old = await read($, data),
				message = tidy(err, 200);
			if (old) await update($, data, (d: Data | null) => d && { ...d, error: message });
			else
				await update(
					$,
					gate,
					() =>
						({
							kind: 'down',
							region: on.region,
							server: on.server,
							message,
							...(on.other ? { other: on.other } : {}),
						}) as Gate,
				);
		}
	} finally {
		if (live()) {
			began = 0;
			asking = '';
		}
	}
}
async function look($: any, id: string, again = false) {
	const d: Data | null = await read($, data),
		i = d?.items.find((q: Item) => q.id === id),
		had = (await read($, details))[id],
		key = `${d?.key} ${id} ${i?.updated}`;
	if (!d || !i || (had?.at === i.updated && had.ver === i.ver && !(had.error && again)) || reading.has(key)) return;
	reading.add(key);
	let x: Detail;
	try {
		x = await within($, 30000, readItem(port($, d.key.split('|')[0]!), d, i));
	} catch (err) {
		x = unread(i, String(err));
	}
	reading.delete(key);
	if ((await read($, data))?.key !== d.key) return;
	await update($, details, (m: Record<string, Detail>) => ({
		...Object.fromEntries(
			Object.entries(m)
				.filter(([k]) => k !== id)
				.slice(-20),
		),
		[id]: x,
	}));
	if ((await read($, data))?.key !== d.key)
		await update($, details, (m: Record<string, Detail>) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== id))); // someone signed out in between
}

// ---- changing something in Port
// acting: the person's own choice, with /factory actions on. who counts the changes of person or connection. ledger: everything sent since this code started,
// with whose it is, so /clear cannot lose it and another person never sees it. armed: the last question that asked for a yes, and when it was drawn.
let acting = false,
	who = 0,
	ledger: Job[] = [],
	armed = { mark: '', at: 0 },
	sending = false;
const ARM = 500;
const post = async ($: any) => {
	const key = (await read($, data))?.key;
	await update($, view, (v: View) => ({ ...v, acts: acting, jobs: ledger.filter((j) => j.key === key).slice(-30) }));
};
const markOf = (o: Order | null) =>
	o ? JSON.stringify([o.verb, o.id, o.key, o.ver, o.run, o.cp, o.seen, o.words, Object.entries(o.fields)]) : '';
// A yes counts only when its question has been on screen for a moment: pasted text and keys typed ahead can hold a y.
async function arm($: any, n: Nav) {
	const mark = markOf(orderOf(n, n.hold ? (await read($, details))[n.hold.id] : undefined));
	if (mark !== armed.mark) armed = { mark, at: await $.clock.now() };
}
// The drawing only asks. Everything it says is checked again here, with what this side knows.
async function dispatch($: any, o: Order, { mark, at }: typeof armed) {
	// the last one is the question that was open when the yes came
	const now = await $.clock.now(),
		choice = await kept($, 'actions'); // another window may have turned them off
	if (choice === false && acting) {
		acting = false;
		await post($);
		return note($, 'Actions were turned off in another window. Nothing was sent.', true, true);
	}
	const d: Data | null = await read($, data),
		x: Detail | undefined = (await read($, details))[o.id],
		stop = (text: string) => note($, `${text} Nothing was sent.`, true, true);
	if (!acting || !d || o.key !== d.key) return;
	if (d.error) return stop('Port is not answering.');
	if (ledger.some((j) => j.state === 'sending' && j.key === o.key && j.id === o.id && j.run === o.run && j.verb === o.verb))
		return; // the same yes, pressed twice
	if (sending) return stop('The last action is not finished yet.');
	if (mark !== markOf(o)) return stop('That was not confirmed.');
	if (now - at < ARM) return stop('That yes came too fast to be sure it was meant.');
	const may = { acts: acting, jobs: ledger.filter((j) => j.key === d.key) },
		line = o.verb === 'pause' || o.verb === 'resume',
		l = d.lines.find((l) => l.id === o.id),
		i = d.items.find((i) => i.id === o.id);
	const fits = line
		? l?.status === o.ver && lineOffers(d, l, may).includes(o.verb)
		: !!x &&
			offers(d, i, x, may).includes(o.verb) &&
			x.ver === o.ver &&
			x.run === o.run &&
			(x.ask?.cp ?? '') === o.cp &&
			(x.ask?.seen ?? '') === o.seen;
	if (!fits) return stop('It changed in Port since you read it.');
	if (o.words.length > (WORDS[o.verb]?.most ?? 0) || !complete(o)) return stop('Something is missing.');
	sending = true;
	const mine = who,
		server = d.key.split('|')[0]!,
		job: Job = { key: d.key, verb: o.verb, id: o.id, run: o.run, cp: o.cp, state: 'sending', say: 'Sending…', at: now };
	const call = raw($, server),
		calm =
			(c: Call): Call =>
			(tool, args) =>
				within($, 30000, c(tool, args));
	ledger = [...ledger, job].slice(-200);
	let end: Pick<Job, 'state' | 'say'>;
	try {
		await post($);
		await note($, 'Sending to Port…', true);
		end = await send(o, {
			read: calm(onlyReads(call)),
			write: calm(onlyWrites(call)),
			wait: (ms) =>
				new Promise<void>((r) => {
					$.clock.after(ms, () => r());
				}),
			live: async () => mine === who && acting,
		});
	} catch {
		end = { state: 'unsure', say: 'Something went wrong. Check it in Port before you try again.' };
	} finally {
		sending = false;
	}
	ledger = ledger.map((j) => (j === job ? { ...job, ...end } : j));
	if ((await read($, data))?.key !== d.key) return; // someone else is on screen now
	await post($);
	if (!line)
		await update($, details, (m: Record<string, Detail>) =>
			Object.fromEntries(Object.entries(m).filter(([k]) => k !== o.id)),
		);
	await note($, end.say, end.state !== 'done', end.state !== 'done');
	await load($, true);
}
// Claude can call the same Port tools. While actions are on, here or in another window, a decision, a cancel or a delete needs the person's own yes, whatever they allowed before.
const DECIDING = /^mcp__.+__((decide|cancel|delete)_work_item|submit_input_node_response)$/;

// ---- the line above the prompt
const ring = async ($: any, d: Data) => {
	const m = needsMe(d.items);
	await update($, bell, (b: Bell) => ({
		...b,
		ask: m.ask.length,
		fix: m.fix.length,
		top: (m.ask[0] ?? m.fix[0])?.title ?? '',
		key: d.key,
	}));
};
// Where the session draws. Nowhere in a run without a screen; an app attaches a moment after the start.
const surfaces = async ($: any): Promise<readonly string[]> => {
	try {
		return await $.session.surfaces();
	} catch {
		return ['terminal'];
	}
};
async function check($: any) {
	if (!reminders || quiet || (await read($, view)).shown || !(await surfaces($)).length) return;
	const mine = turn,
		live = () => mine === turn; // signing out, another Port or a load of the panel overtakes a check
	try {
		const on = await where($);
		if (!live()) return;
		if ('kind' in on) {
			if (on.kind !== 'down') {
				quiet = true;
				await hush($);
			}
			return;
		}
		asking = on.server;
		const n = await peek(port($, on.server), on, roles, async (key) => {
			if (live() && (await read($, bell)).key !== key) await hush($);
		});
		if (!live()) return;
		if (!n) {
			quiet = true;
			await hush($);
		} else await update($, bell, (b: Bell) => ({ ...b, ...n }));
	} catch (err) {
		if (live() && refused(err)) await hush($); /* otherwise the next check tries again */
	} finally {
		if (live()) asking = '';
	}
}

// ---- the panel
let timer: any,
	bellTimer: any,
	ticks = 0;
function start($: any) {
	timer?.cancel?.();
	ticks = 0;
	// Every minute, and every 10 seconds while someone is signing in.
	timer = $.clock.every(10000, async () => {
		ticks++;
		if (ticks % 6 === 0 || (!(await read($, data)) && (await read($, gate)).kind === 'signin')) await load($);
	});
}
const show = async ($: any, full: boolean, focus = true) => {
	const { light } = await read($, view),
		inApp = !(await surfaces($)).includes('terminal');
	await update($, view, (v: View) => ({ ...v, full, shown: true }));
	await $.ui.open({
		id: PANE,
		title: 'Port factory',
		...(focus ? { focus } : {}),
		...(inApp ? {} : { backgroundColor: (light ? LIGHT : DARK).bg }),
		...(full ? { placement: 'full' } : { columns: 76 }),
	} as any);
};
// After /clear, /resume, /branch or a reload the pane is still there, but its values or its timer are gone.
let waking = false;
function wake($: any, blank: boolean, shown: boolean) {
	if (waking || (timer && shown && (!blank || began))) return;
	waking = true;
	$.clock.after(1, async () => {
		try {
			await colours($);
			await update($, view, (v: View) => ({ ...v, shown: true }));
			if (!timer) start($);
			if (blank) picking = false;
			await load($);
		} finally {
			waking = false;
		}
	});
}
async function closed($: any) {
	timer?.cancel?.();
	timer = undefined;
	picking = false;
	await update($, view, (v: View) => ({ ...v, shown: false, note: '' }));
	await seenTips($);
}
const colours = async ($: any) => {
	const look: Look | undefined = await kept($, 'look');
	let theme = '';
	if (look !== 'light' && look !== 'dark')
		try {
			theme = String((await $.config.list()).find((r: any) => r.key === 'theme')?.value ?? '');
		} catch {}
	const light = look === 'light' || (look !== 'dark' && /^light/.test(theme));
	await update($, view, (v: View) => ({ ...v, light }));
	await post($);
};
// A message goes away by itself, unless it holds something to copy by hand: that one stays until the next press.
let notes = 0,
	stuck = false;
async function note($: any, text: string, stay = false, bad = false) {
	const n = ++notes;
	stuck = stay;
	await update($, view, (v: View) => ({ ...v, note: text, bad }));
	if (!stay)
		$.clock.after(6000, async () => {
			if (n === notes) await update($, view, (v: View) => ({ ...v, note: '' }));
		});
}
const unstick = async ($: any) => {
	if (stuck) {
		stuck = false;
		await update($, view, (v: View) => ({ ...v, note: '' }));
	}
};
// In the terminal the browser is opened by the system. In the app the links are the app's own.
const OPENER: Record<string, string[]> = {
	macos: ['open'],
	windows: ['rundll32', 'url.dll,FileProtocolHandler'],
	wsl: ['rundll32.exe', 'url.dll,FileProtocolHandler'], // xdg-open can stay for as long as the browser it started, and a command is stopped after 30 seconds: so it is let go.
	linux: [
		'sh',
		'-c',
		'command -v xdg-open >/dev/null && [ -n "$DISPLAY$WAYLAND_DISPLAY$BROWSER" ] || exit 1; nohup xdg-open "$1" >/dev/null 2>&1 </dev/null &',
		'sh',
	],
};
async function browse($: any, url: string) {
	if (!/^https?:\/\//.test(url)) return;
	try {
		const cmd = OPENER[(await $.session.info()).platform ?? 'unknown'];
		if (!cmd) throw new Error('unknown system');
		const r = await $.process.run([...cmd, url]);
		if (r?.exitCode) throw new Error('did not open');
		await note($, 'Opened in your browser. On another computer? Press y to copy the link.');
	} catch {
		await copy($, url, 'terminal', 'The browser did not open, so the link is copied. Paste it in your browser.');
	}
}
async function copy($: any, text: string, surface: string | undefined, said = 'Link copied.') {
	let ok = false;
	try {
		ok = (await $.ui.copy({ text, ...(surface ? { surface } : {}) })).isCopied;
	} catch {}
	await note($, ok ? said : `Copy this yourself: ${text}`, !ok);
}
const seenTips = async ($: any) => {
	if ((await read($, view)).tips) {
		await update($, view, (v: View) => ({ ...v, tips: false }));
		await keep($, 'tips', true);
	}
};
async function act($: any, a: Act | null | undefined, surface?: string, was = { mark: '', at: 0 }) {
	const d: Data | null = await read($, data);
	if (a?.open && d) {
		const url = 'url' in a.open ? a.open.url : webLink(d.region, d.orgId, a.open.kind, a.open.id);
		await (a.copy ? copy($, url, surface) : browse($, url));
	}
	if (a?.admin && d) await copy($, forAdmin(d.org, hiddenFrom(d)), surface, 'Message copied. Paste it to your Port admin.');
	if (a?.tips) await seenTips($);
	if (a?.again) void load($, true);
	if (a?.send) void dispatch($, a.send, was);
}
async function choose($: any, region: Region | null) {
	turn++;
	began = 0;
	quiet = false;
	picking = !region;
	if (region) await keep($, 'region', region);
	else
		try {
			await $.store.delete('region');
		} catch {}
	await forget($, region ? OPENING : { kind: 'region' });
	if (region) await load($, true);
}
// One press on a screen that comes before the factory.
async function setup($: any, key: string, surface: string, url?: string) {
	await unstick($);
	if (key === 'eu' || key === 'us') return choose($, key);
	if (key === 'region') return choose($, null);
	if (key === 'admin')
		return copy($, forAdmin((await read($, gate)).org ?? ''), surface, 'Message copied. Paste it to your Port admin.');
	if (url) return browse($, url);
	return load($, true);
}
// One press in the app: the same step() as a key in the terminal.
async function go($: any, key: string, surface: string) {
	const d = await read($, data),
		det = await read($, details);
	if (!d) return;
	const was = armed;
	await unstick($);
	const v: View = await read($, view),
		n: Nav = click(await read($, nav), key),
		r = step(n, key, d, det, 0, v);
	await update($, nav, () => r.s);
	await arm($, r.s);
	if (r.s.read && r.s.sel) void look($, r.s.sel);
	if (r.s.read !== n.read || r.s.tab !== n.tab)
		void Promise.resolve($.ui.scroll({ in: PANE, to: 'start' })).catch(() => undefined);
	await act($, r.act, surface, was);
	if (r.act?.ask) await ask($, r.act.ask);
}
// The question goes after whatever the person was already typing.
const ask = ($: any, text: string) => $.prompt.fill({ text: ` ${text}`, mode: 'append' });
// Signing in, out, or as someone else happens in /mcp: notice it, and never leave the last person's work on screen.
async function changed($: any, all: { name: string; state: string }[]) {
	const out = (key = '') =>
		all.some((s) => s.name === key.split('|')[0] && (s.state === 'needs-auth' || s.state === 'disabled'));
	const g = await read($, gate);
	if (out((await read($, data))?.key) || out((await read($, bell)).key) || out(asking) || (g.me && out(g.server))) {
		turn++;
		began = 0;
		asking = '';
		await forget($);
	}
	if (!(await read($, view)).shown) quiet = false;
	else if (!(await read($, data)) && all.some((s) => /port/i.test(s.name))) $.clock.after(200, () => load($));
}

export const register: Register = (on) => {
	on('session.start', async ($, e, next) => {
		// Someone's own /factory stays theirs: then the panel is /port-factory.
		try {
			command = (await $.command.list()).some((c: any) => c.name === 'factory' && c.source === 'user')
				? 'port-factory'
				: 'factory';
		} catch {
			command = 'factory';
		}
		try {
			await $.command.register({
				name: command,
				description: 'Your Port factory: what waits on you, all work, and the lines (beta)',
				argumentHint: '[full] [light|dark] [eu|us] [quiet|remind] [actions on|off] [help]',
				immediate: true,
			} as any);
		} catch {}
		reminders = !(await kept($, 'quiet'));
		acting = (await kept($, 'actions')) === true;
		// A reload empties the ledger, not the session. What was on its way then may have gone through.
		if (!ledger.length) {
			const d: Data | null = await read($, data);
			ledger = ((await read($, view)).jobs ?? [])
				.filter((j) => d && j.key === d.key)
				.map((j): Job =>
					j.state === 'sending'
						? {
								...j,
								state: 'unsure',
								say: 'Port did not confirm this. It may have gone through: check it in Port before you try again.',
							}
						: j,
				);
		}
		await post($);
		quiet = false;
		bellTimer?.cancel?.();
		bellTimer = $.clock.every(300000, () => check($));
		$.clock.after(1500, () => check($));
		return next(e);
	});

	for (const name of ['factory', 'port-factory'])
		on('command.run', { command: name }, async ($, e, next) => {
			if (name !== command) return next(e);
			const words = (e.args ?? '').toLowerCase().split(/\s+/),
				look = words.find((w: string) => w === 'light' || w === 'dark'),
				region = REGIONS.find((r) => words.includes(r));
			if (words.includes('quiet') || words.includes('remind')) {
				reminders = words.includes('remind');
				quiet = false;
				const saved = await keep($, 'quiet', !reminders),
					only = saved ? '' : ' This could not be saved, so it is for this session only.';
				await hush($);
				if (reminders) void check($);
				return {
					text:
						(reminders
							? `Reminders are on: one line above the prompt when something in Port waits for you. To turn them off, type /${command} quiet`
							: `Reminders are off. /${command} still opens the panel. To turn them on again, type /${command} remind`) +
						only,
				};
			}
			if (words.includes('actions')) {
				const yes = words.includes('on'),
					off = words.includes('off'),
					what = DECIDES
						? 'approve, reject, answer and retry work items, and pause or resume lines'
						: 'retry failed work items, and pause or resume lines. You still approve and answer in Port';
				if (yes !== off && (e as any).origin?.kind === 'plugin')
					return { text: 'Only you can turn actions on or off, not another plugin.' };
				if (yes === off)
					return {
						text: `Actions are ${acting ? 'on' : 'off'}. Type /${command} actions ${acting ? 'off' : 'on'} to turn them ${acting ? 'off' : 'on'}.`,
					};
				acting = yes;
				const saved = await keep($, 'actions', yes),
					only = saved ? '' : ' This could not be saved, so it is for this session only.';
				await post($);
				return {
					text:
						(yes
							? `Actions are on. From /${command} you can now ${what}. Each action asks you to confirm, and Port checks that you are allowed to. When Claude wants to decide, cancel or delete a work item, Claude Code asks you first. To go back to read-only, type /${command} actions off`
							: `Actions are off. /${command} only reads from Port. To turn them on again, type /${command} actions on`) +
						only,
				};
			}
			if (look) await keep($, 'look', look);
			await colours($);
			if (words.includes('help')) await update($, view, (v: View) => ({ ...v, tips: true }));
			await show($, words.includes('full'));
			start($);
			picking = false;
			if (region && region !== (await read($, data))?.region) void choose($, region);
			else {
				if (region) await keep($, 'region', region);
				void load($);
			}
			return {};
		});

	on('tool.check', { tool: DECIDING } as any, async ($: any, e: any, next: any) => {
		const r = await next(e),
			live = acting || (await kept($, 'actions')) === true;
		return !live || r.decision === 'deny'
			? r
			: {
					decision: 'ask',
					reason: `${/(cancel|delete)_work_item$/.test(e.tool) ? 'This cancels or deletes a Port work item.' : 'This decides something in Port for you.'} Only you can confirm it, because you turned factory actions on.`,
				};
	}).catch((_: any, e: any, next: any) =>
		acting ? { decision: 'deny', reason: 'The person could not be asked.' } : next(e),
	);

	on('ui.close', async ($, e, next) => {
		if ((e as any).id === PANE) await closed($);
		return next(e);
	}).catch(() => undefined);

	on('state.set', { plugin: 'engine', key: 'servers' } as any, async ($: any, e: any, next: any) => {
		const r = await next(e);
		await changed($, e.value ?? []);
		return r;
	});

	on('ui.message', async ($, e, next) => {
		const m = e.data as any,
			whose = m?.nav?.who;
		if (whose && whose !== (await read($, data))?.key) return next(e); // from the screen of someone who has left
		const a = m?.act as Act | null,
			was = armed;
		if (m?.nav) await unstick($);
		if (m?.nav) {
			await update($, nav, () => m.nav as Nav);
			await arm($, m.nav);
		}
		if (typeof m?.sel === 'string' && m.sel) void look($, m.sel);
		if (a) await act($, a, 'terminal', was);
		if (a?.ask) {
			// hand the keys back to the chat, with the question ready to send
			await $.ui.close({ id: PANE });
			await show($, false, false);
			start($);
			await ask($, a.ask);
		}
		return next(e);
	});

	on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
		const El: any = $.ui.resolve(e),
			{ Box, Text } = El,
			app = e.surface !== 'terminal';
		const d = await read($, data),
			det = await read($, details),
			v = await read($, view),
			n = await read($, nav),
			k = await read($, press),
			g = await read($, gate),
			p = v.light ? LIGHT : DARK;
		wake($, !d && g.kind === 'loading', v.shown);
		if (!d)
			return Setup(El, g, { inApp: app, light: v.light, note: v.note, press: (key, url) => setup($, key, e.surface, url) });
		if (app)
			return App(
				El,
				{ d, det, nav: n, view: v, cols: e.props.bodyColumns, now: await $.clock.now() },
				{
					go: (key: string) => go($, key, e.surface),
					type: (t: string) =>
						update($, nav, (y: Nav) =>
							y.mode === 'note' || y.mode === 'form' ? { ...y, note: t.slice(0, WORDS[y.hold!.verb]?.most ?? 4000) } : y,
						),
					find: (t: string) =>
						update($, nav, (y: Nav) => ({ ...y, tab: 1, q: t, sel: '', read: false, hold: null, mode: '' as const })),
				},
			);
		// The item on screen always gets its details; earlier ones only while there is room.
		const id = place(n, d).it?.id ?? '',
			near: Record<string, Detail> = {};
		let room = 92000 - JSON.stringify(d).length; // everything the drawing gets has to stay under 100,000 characters
		for (const q of [id, ...Object.keys(det).reverse()]) {
			const x = det[q];
			if (x && !near[q] && (q === id || JSON.stringify(x).length < room)) {
				near[q] = q === id ? squeeze(x, room) : x;
				room -= JSON.stringify(near[q]).length;
			}
		}
		const rows = e.props.scroll?.bodyRows ?? 40,
			full = e.props.placement === 'full';
		const screen = (
			<El.Client
				key="screen"
				module="./screen.tsx"
				width="100%"
				height={full ? rows : rows - 1}
				autoFocus
				props={{ data: d, details: near, view: v, nav: n, press: k }}
			/>
		);
		return full ? (
			screen
		) : (
			<Box flexDirection="column">
				{screen}
				<Box height={1} justifyContent="flex-end" backgroundColor={p.bg}>
					{n.mode && n.mode !== 'help' ? (
						<Text> </Text>
					) : (
						<El.Button key="full" plain hotkey="f" onPress={() => show($, true)}>
							<Text color={p.muted}>full window </Text>
						</El.Button>
					)}
				</Box>
			</Box>
		);
	});

	// Beside the chat the pane has the keys, not the drawing: pass each one on.
	on('ui.key', { component: 'Pane' } as any, async ($, e, next) => {
		const q = e as any;
		if (q.requestId !== PANE || q.ctrl || q.meta || q.key === 'escape' || q.key === 'tab' || !(await read($, data)))
			return next(e);
		if (q.key === 'f' && ['', 'help'].includes((await read($, nav)).mode)) return next(e); // the button below has it: only a press may take the whole window
		await update($, press, (x: Press) => ({ n: x.n + 1, keys: [...x.keys, q.key].slice(-30) }));
		return {};
	});

	// One quiet row above the prompt, only when something needs this person.
	on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
		const v = await read($, view),
			b = await read($, bell),
			n = b.ask + b.fix;
		if (!reminders || e.props.hasSurvey || v.shown || !n) return next(e);
		const { Box, Text } = $.ui.resolve(e) as any;
		const say = [b.ask && count(b.ask, 'decision'), b.fix && count(b.fix, 'failed item')].filter(Boolean).join(' and ');
		return (
			<Box>
				<Text wrap="truncate-end">
					<Text>{say} for you in Port. </Text>
					<Text dimColor>
						{cut(b.top, 50)}
						{'  /'}
						{command}
					</Text>
				</Text>
			</Box>
		);
	});
};
