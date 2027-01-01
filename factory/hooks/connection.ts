// Which Port to read, and the choices that are saved on this computer.
import type { EngineInterface } from 'claude-code';
import type { Gate, Region, Scope } from '../types';
import { pick } from './read-port';
import { readData } from './state';

export const REGIONS = ['eu', 'us'] as const;

// ---- which Port
// The server to read from, or what stands in the way.
export async function findPort($: EngineInterface): Promise<Scope | Gate> {
	const [eu, us] = await Promise.all([connectTo($, 'eu'), connectTo($, 'us')]);
	const saved = await savedChoice($, 'region');
	const links = { eu, us };
	const found = pick(
		links,
		REGIONS.find((region) => region === saved),
	);
	if (!('kind' in found)) return found;

	if (found.kind !== 'down') {
		if (!found.region) return found;
		return { ...found, server: await listedServerName($, found.region, links[found.region].message) };
	}

	// A connection that failed is not signed out. connect() never tries it again, but a call does, so go on and ask.
	const region = found.region ?? (eu.reason === 'failed' ? 'eu' : 'us');
	const data = await readData($);
	const server = data?.region === region ? data.key.split('|')[0] : await listedServerName($, region, links[region].message);
	if (!server) return found;
	return { server, region, ...(found.other ? { other: found.other } : {}) };
}

// any: a connected server has a name, and one that is not has a reason and a message. pick() tells them apart.
async function connectTo($: EngineInterface, region: Region): Promise<any> {
	try {
		return await $.mcp.connect(`port-${region}`);
	} catch (error) {
		return { isConnected: false, reason: 'failed', message: String(error) };
	}
}

// The name to look for in /mcp, exactly as it is listed there. The person's own entry for Port can have any name.
async function listedServerName($: EngineInterface, region: Region, message = ''): Promise<string | undefined> {
	const nameInMessage = /MCP server "([^"]+)"/.exec(message)?.[1];
	if (nameInMessage) return nameInMessage;
	const servers = await listedServers($);
	return servers.find((server) => server.name.endsWith(`port-${region}`))?.name;
}

async function listedServers($: EngineInterface): Promise<readonly { name: string }[]> {
	try {
		return (await $.state.get({ plugin: 'engine', key: 'servers' })).value ?? [];
	} catch {
		return [];
	}
}

// ---- saved choices
// False when it could not be saved: then the person is asked again next time.
export async function saveChoice($: EngineInterface, key: string, value: unknown): Promise<boolean> {
	try {
		await $.store.set(key, value);
		return true;
	} catch {
		return false;
	}
}

// any: what is saved under a key can be anything, and each caller compares it with what it expects.
export async function savedChoice($: EngineInterface, key: string): Promise<any> {
	try {
		return await $.store.get(key);
	} catch {
		return undefined;
	}
}
