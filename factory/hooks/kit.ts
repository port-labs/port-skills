// Words, colours and small helpers. The colours are Port's product colours.
import type { Data, Detail, Item, Line } from '../types'
export const DARK = { bg: '#1E1C24', raised: '#29272F', hover: '#322F39', line: '#4A4851', text: '#DFDFDF', text2: '#C6C6C7', muted: '#A1A0A4', pri: '#FFFFFF', priFg: '#1E1C24', info: '#60B1F0', ok: '#73CA58', warn: '#EEC457', bad: '#ED785E', violet: '#8A90F8', ink: '#1E1C24' }
export type Pal = typeof DARK
export const LIGHT: Pal = { bg: '#FFFFFF', raised: '#EFEFF2', hover: '#E4E4EA', line: '#C4C4CE', text: '#1E1C24', text2: '#3A3843', muted: '#55535F', pri: '#1E1C24', priFg: '#FFFFFF', info: '#1A629F', ok: '#276B16', warn: '#7A5600', bad: '#A63A23', violet: '#4F55C9', ink: '#FFFFFF' }
// Port's awaiting_input covers two cases: with people named it needs an answer; with nobody named it waits on a review or a merge.
export const STATE: Record<string, [string, string, keyof Pal]> = {
  ask: ['◆', 'Needs an answer', 'warn'], failed: ['✕', 'Failed', 'bad'], running: ['●', 'Running', 'info'], waiting: ['◇', 'Waiting', 'violet'], queued: ['○', 'Queued', 'muted'],
}
export const STATES = ['ask', 'failed', 'running', 'waiting', 'queued']

// Text from Port is data: no control or direction characters, and every string is as long as it is wide on screen.
// A double-width character is followed by a zero-width one, so .length still counts terminal cells.
const WIDE = /[\u1100-\u115f\u231a\u231b\u23e9-\u23ec\u23f0\u23f3\u25fd\u25fe\u2614\u2615\u2648-\u2653\u267f\u2693\u26a1\u26aa\u26ab\u26bd\u26be\u26c4\u26c5\u26ce\u26d4\u26ea\u26f2\u26f3\u26f5\u26fa\u26fd\u2705\u270a\u270b\u2728\u274c\u274e\u2753-\u2755\u2757\u2795-\u2797\u27b0\u27bf\u2b1b\u2b1c\u2b50\u2b55\u2e80-\u303e\u3041-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/g
export const clean = (s: string) => s.normalize('NFC').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').replace(/\t/g, '  ').replace(/[\u200b-\u200f\u2060\ufeff\ufe00-\ufe0f\u0300-\u036f]|\ud83c[\udffb-\udfff]/g, '')
  .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g, ' ').replace(/[\ue000-\uf8ff]/g, '▯')
  .replace(/\ud83c([\udde6-\uddff])/g, (_, c) => String.fromCharCode(c.charCodeAt(0) - 0xdde6 + 65)).replace(WIDE, '$&\u200b')
// The longest start of s that fits n cells without splitting a wide character.
export const chop = (s: string, n: number) => s.slice(0, n > 0 && n < s.length && (s[n] === '\u200b' || /[\ud800-\udbff]/.test(s[n - 1]!)) ? n - 1 : Math.max(0, n))
export const cut = (s: string, n: number) => (n <= 0 ? '' : s.length > n ? chop(s, n - 1).trimEnd() + '…' : s)
export const pad = (s: string, n: number) => cut(s, n).padEnd(Math.max(0, n))
// Where a link really goes: the part after any "user@", so a look-alike address cannot hide.
export const host = (url: string) => (/^https?:\/\/([^/?#\\]+)/i.exec(url)?.[1] ?? '').split('@').pop()!.replace(/:\d+$/, '').toLowerCase()
export const linkName = (url: string, name = 'link') => { const n = /\/pull\/(\d+)/.exec(url)?.[1]; const h = host(url), repo = /^https?:\/\/[^/]+\/([^/]+\/[^/]+)\/pull\//.exec(url)?.[1]; return h === 'github.com' && n && repo ? `PR #${n}, ${cut(repo, 28)}` : `${name} on ${h.length > 34 ? '…' + h.slice(-33) : h}` }
export const hash = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36) }
export const ago = (iso: string, now: number) => {
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60000))
  return !iso ? '' : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`
}
export const dur = (s: number) => (s < 90 ? `${Math.round(s)}s` : s < 5400 ? `${Math.round(s / 60)}m` : `${(s / 3600).toFixed(1)}h`)
export const usd = (n: number) => `$${n >= 100 ? Math.round(n) : n.toFixed(2)}`
export const who = (e: string) => e.split('@')[0] ?? e
export const team = (t: string) => t.replace(/_+/g, ' ')
export const count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`
export const people = (i: Item, me: string) => {
  const u = i.users.map(x => (x.toLowerCase() === me.toLowerCase() ? 'you' : who(x))).sort((a, b) => Number(b === 'you') - Number(a === 'you'))
  return [...new Set([...u, ...i.teams.map(team), ...i.roles.map(r => `the ${r} role`)])]
}
export const human = (s: string) => s.split(' | ').map(x => x.replace(/^Review: /, '').replace(/^REVIEW_REQUIRED/, 'Review still required').replace(/^CHANGES_REQUESTED/, 'Changes requested').replace(/^APPROVED/, 'Approved').replace(/^UNKNOWN/, 'Review state unknown').replace(/ \(has feedback\)/, ', with feedback to read').replace(/^Required checks: no_required_checks/, 'No required checks').replace(/^Required checks: failure/, 'Required checks failing').replace(/^Required checks: success/, 'Required checks passing').replace(/^Required checks: pending/, 'Required checks still running').replace(/^in merge queue/, 'In the merge queue')).join('. ') + (s ? '.' : '')

export const agent = (r: { who: string } | undefined) => !!r?.who && !/^(none|human)$/.test(r.who)
export const waitsOn = (i: Item, me: string) => people(i, me).join(', ') || (i.state === 'queued' ? 'its turn' : /review/i.test(i.progress) ? 'a pull request review' : /merge/i.test(i.progress + i.stageTitle) ? 'the merge' : i.stageTitle.toLowerCase() || 'the next step')

export const lineName = (d: Data, i: Item) => d.lines.find(l => l.id === i.line)?.title ?? (i.line || 'No line')
// The one button of an item. Port decides who may do what, so "we cannot tell" is never shown as "no".
export const portLabel = (i: Item, x: Detail | undefined): string => {
  const mine = x && !x.error ? x.canAnswer !== false : i.forMe || i.forTeam
  if (i.state === 'ask') return !mine ? 'Open in Port' : x?.ask?.kind === 'question' ? 'Answer in Port' : 'Decide in Port'
  return i.state === 'failed' && x?.canUpdate !== false ? 'Fix in Port' : 'Open in Port'
}
// A failure about access will fail again however often it is retried.
export const locked = (why: string) => /\b(40[13]|denied|forbidden|unauthori[sz]ed|permissions?|credentials?|access token|not enabled)\b/i.test(why.slice(0, 700))
export const nextStage = (l: Line | undefined, i: Item) => { const n = l?.stages.findIndex(s => s.id === i.stage) ?? -1; return n < 0 ? undefined : l!.stages[n + 1] }

// Why queued work has not started. An item keeps its slot until it is done or cancelled, also while it waits or has failed.
// partly: Port has more open items than were read, so the line may hold more than we counted.
export const whyQueued = (l: Line | undefined, partly = false): { say: string; why: string; odd: boolean } => {
  if (!l) return { say: 'No factory line yet', why: 'It starts once someone puts it on a line in Port.', odd: true }
  const stuck = l.stuck
  if (l.status === 'paused') return { say: `${l.title} is paused`, why: 'It starts when the line is resumed.', odd: true }
  if (l.max && l.held >= l.max) return { say: `Waiting for a slot on ${l.title}`, why: `${l.held} of ${l.max} slots are held${stuck ? `, ${stuck} by failed items` : ''}. A slot frees up when an item is done or cancelled.`, odd: false }
  if (partly) return { say: `Queued on ${l.title}`, why: `At least ${l.held} of ${l.max} slots are held. Open the line in Port to see if one is free.`, odd: false }
  return { say: 'Queued, though its line has free slots', why: `${l.held} of ${l.max} slots are held. It should start within minutes. If it does not, open it in Port.`, odd: true }
}

export type Group = { title: string; items: Item[] }
// Longest wait first, in every list: the order never changes between two screens.
const old = (a: Item, b: Item) => (a.since < b.since ? -1 : a.since > b.since ? 1 : a.id < b.id ? -1 : 1)
// "For you" is sorted by what a person can do about it, not by Port's state names.
export const forYou = (items: Item[]): Group[] => {
  const { ask, fix } = needsMe(items)
  const spare = items.filter(i => i.state === 'failed' && i.forTeam && !i.forMe), moving = items.filter(i => i.active && !ask.includes(i) && !fix.includes(i) && !spare.includes(i))
  return [{ title: 'Your decision', items: ask }, { title: 'Yours to fix', items: fix }, { title: 'Yours, in progress', items: moving.filter(i => i.state !== 'queued').sort(old) }, { title: 'Yours, queued', items: moving.filter(i => i.state === 'queued').sort(old) }, { title: 'Your team can pick up', items: spare.sort(old) }].filter(g => g.items.length)
}
export const needsMe = (items: Item[]) => ({ ask: items.filter(i => i.state === 'ask' && (i.forMe || i.forTeam)).sort(old), fix: items.filter(i => i.state === 'failed' && i.forMe).sort(old) })
const has = (text: string, q: string) => { const t = text.toLowerCase().replace(/\u200b/g, ''); return q.toLowerCase().split(/\s+/).filter(Boolean).every(w => t.includes(w)) }
export const findLine = (lines: Line[], q: string) => (q.trim() ? lines.filter(l => has(`${l.title} ${l.id}`, q)) : [])
// before: only items that have waited since before this moment.
export const everything = (items: Item[], q: string, only: { line: string; stage: string } | null, lines: Line[], before = ''): Group[] => {
  const name = new Map(lines.map(l => [l.id, l.title]))
  const hit = items.filter(i => (!before || i.since < before) && (!only || (i.line === only.line && stageOf(i, lines) === only.stage)) && has(`${i.title} ${i.id} ${name.get(i.line)} ${i.stageTitle} ${i.users.join(' ')} ${i.teams.map(t => t + ' ' + team(t)).join(' ')} ${i.roles.join(' ')} ${i.owner} ${i.by} ${STATE[i.state]?.[1]}`, q))
  return STATES.map(s => ({ title: STATE[s]![1], items: hit.filter(i => i.state === s).sort(old) })).filter(g => g.items.length)
}
// Queued work has no stage yet: it stands at the start of its line.
export const stageOf = (i: Item, lines: Line[]) => (lines.find(l => l.id === i.line)?.stages.some(s => s.id === i.stage) ? i.stage : '')
export type Lane = { line: Line; items: Item[]; at: { id: string; title: string; items: Item[] }[] }
export const lanes = (items: Item[], lines: Line[], sort = 0): Lane[] => lines.map(line => {
  const mine = items.filter(i => i.line === line.id).sort(old), lost = mine.filter(i => stageOf(i, lines) === '')
  return { line, items: mine, at: [...(lost.length ? [{ id: '', title: 'Not started', items: lost }] : []), ...line.stages.map(s => ({ ...s, items: mine.filter(i => i.stage === s.id) }))] }
}).sort((a, b) => SORTS[sort % SORTS.length]!.by(b) - SORTS[sort % SORTS.length]!.by(a) || b.items.length - a.items.length || (a.line.title < b.line.title ? -1 : 1))
const DAY = 864e5
// The longest that something has stood still for a person: a question, or a failure.
export const oldest = (l: Lane) => l.items.filter(i => i.state === 'ask' || i.state === 'failed').map(i => i.since).sort()[0] ?? ''
export const avg = (l: Line) => (l.done ? l.doneCost / l.done : 0)
const still = (l: Lane) => { const o = oldest(l); return o ? Date.now() - Date.parse(o) : 0 }
// Most urgent: paused with work, then failures, how long people have been waited for, and full lines that keep work out.
export const SORTS: { name: string; by: (l: Lane) => number }[] = [
  { name: 'most urgent', by: l => (l.line.status === 'paused' && l.items.length ? 100 : 0) + l.line.stuck + Math.min(10, still(l) / DAY) + (l.line.max && l.line.held >= l.line.max && l.line.queued ? 5 : 0) },
  { name: 'longest wait', by: still }, { name: 'fullest', by: l => (l.line.max ? l.line.held / l.line.max : 0) }, { name: 'average cost', by: l => avg(l.line) },
]

// The step an agent recommends, when its reason names one ("Fix: …", "To do: …").
export const advice = (why: string) => /(?:^|\n)[\s>*_#-]*(?:suggested fix|recommended fix|fix|to do|next steps?|what to do|to unblock)\**\s*:\**\s*([^\n]+)/i.exec(why)?.[1]?.trim() ?? ''

// How many decisions wait for this person. With a +, when newer items could not all be checked for their role.
export const forMe = (d: Data) => { const m = needsMe(d.items), n = m.ask.length + m.fix.length; return n ? `${n}${d.more.roles ? '+' : ''}` : '' }
const NAMES: Record<string, string> = { items: 'work items', lines: 'factory lines', stages: 'stage names', runs: 'stage runs' }
export const hiddenFrom = (d: Data) => d.missing.map(m => NAMES[m]).join(' and ')
// A number that Port cut off is never shown as if it were exact.
export const total = (d: Data) => `${d.items.length + d.hidden}${d.more.items ? '+' : ''}`
// What a very large factory leaves out, in one sentence. Empty when everything is here.
export const leftOut = (d: Data): string => [d.hidden || d.more.items ? `Showing ${d.items.length} of ${d.more.items ? 'more than ' : ''}${d.items.length + d.hidden} open items, yours first. The rest are in Port.` : '',
  d.more.lines ? `Only the first ${d.lines.length} lines are shown.` : '', d.more.stages && !d.more.lines ? 'Some stage names could not be loaded.' : '', d.more.roles ? 'Some waiting items were not checked for your role.' : ''].filter(Boolean).join(' ')
export const tips = (inApp: boolean) => ['“For you” lists what waits on you. “Lines” shows where all work is.', `${inApp ? 'Click' : 'Press enter on'} an item to read what is being asked.`, '“Ask Claude” prepares a question in the chat. You send it, and you decide in Port.']
// How full a line is. Without the items it is not known, and with a cut-off list it is at least this much.
export const heldOf = (d: Data, l: Line) => (d.missing.includes('items') ? `${l.max}` : `${l.held}${d.more.items ? '+' : ''} of ${l.max}`)
// How many of a line's items are in this state, with those that did not fit in the panel.
export const countOf = (l: Lane, state: string) => l.items.filter(i => i.state === state).length + (l.line.away[state] ?? 0)
export const awayOf = (l: Line) => Object.values(l.away).reduce((n, x) => n + x, 0)
// All open items in this state, with those that did not fit. With a +, when Port has more than were read.
export const inAll = (d: Data, state: string) => `${d.items.filter(i => i.state === state).length + (d.away[state] ?? 0)}${d.more.items ? '+' : ''}`
// Only when everything was read can the panel say that nothing waits for this person.
export const allRead = (d: Data) => !d.more.items && !d.more.roles
export const UNSURE = 'None of the items checked here needs you. Others may wait for you or your role.'
// Without the right to read items, no line can be called idle.
export const isLive = (l: Lane, d: Data) => d.missing.includes('items') || l.items.length > 0 || awayOf(l.line) > 0 || l.line.status === 'paused'

// Markdown from Port, for the app. Only a target that starts with http(s):// stays a link, a picture becomes a link, so nothing is loaded from elsewhere, and HTML is
// shown as text. An invisible character breaks the rest, in code too: where code starts and ends can be faked.
export const safeText = (t: string) => t.replace(/!(?=\[)/g, '!\u2060').replace(/\](?=[(:])(?!.[ \t\n]{0,9}<?https?:\/\/)/gi, ']\u2060').replace(/<(?=[a-z\/!?])(?!https?:\/\/)/gi, '<\u2060')
