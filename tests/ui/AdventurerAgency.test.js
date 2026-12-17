import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const PACKET = (await import('Network/PacketStructure.js')).default;
const BinaryReader = (await import('Utils/BinaryReader.js')).default;
const Session = (await import('Engine/SessionStorage.js')).default;
const AgencyService = (await import('UI/Components/AdventurerAgency/AgencyService.js')).default;
const { wrapText, defaultLevels, isDigits } = await import('UI/Components/AdventurerAgency/AgencyWidgets.js');

/**
 * Answer every request with this JSON, and keep what was posted
 */
function serve(json) {
	const calls = [];
	globalThis.fetch = vi.fn((url, init) => {
		calls.push({ url, fields: Object.fromEntries(init.body.entries()) });
		return Promise.resolve({ ok: true, json: () => Promise.resolve(json) });
	});
	return calls;
}

const LISTING = {
	AID: 2000002,
	GID: 150002,
	CharName: 'FxTest',
	WorldName: 'rAthena',
	Tanker: 1,
	Healer: 0,
	Dealer: 1,
	Assist: 0,
	MinLV: 100,
	MaxLV: 280,
	Memo: 'hi',
	Type: 2
};

describe('AgencyService', () => {
	const realFetch = globalThis.fetch;

	beforeEach(() => {
		Session.AID = 2000004;
		Session.GID = 150004;
		Session.ServerName = 'rAthena';
		Session.WebToken = 'token';
		AgencyService.registered = false;
		AgencyService.entries = [];
	});

	afterEach(() => {
		globalThis.fetch = realFetch;
	});

	it('browses without a filter, and reads the listings', async () => {
		const calls = serve({ Type: 1, totalPage: 3, data: [LISTING] });
		const pages = await AgencyService.requestList(2, null);

		expect(calls[0].url).toBe('/party/list');
		expect(calls[0].fields).toEqual({
			AID: '2000004',
			GID: '150004',
			WorldName: 'rAthena',
			AuthToken: 'token',
			page: '2'
		});
		expect(pages).toBe(3);
		expect(AgencyService.entries).toEqual([
			{
				characterName: 'FxTest',
				accountId: 2000002,
				characterId: 150002,
				tanker: true,
				healer: false,
				dealer: true,
				assist: false,
				minimumLevel: 100,
				maximumLevel: 280,
				type: 2,
				memo: 'hi'
			}
		]);
	});

	it('searches with only the parts of the filter that are set', async () => {
		const calls = serve({ Type: 1, data: [] });
		await AgencyService.requestList(1, {
			tanker: false,
			healer: true,
			dealer: false,
			assist: true,
			minimumLevel: 115,
			maximumLevel: 125,
			type: 0,
			memo: ''
		});

		expect(calls[0].url).toBe('/party/search');
		expect(calls[0].fields).toEqual({
			AID: '2000004',
			GID: '150004',
			WorldName: 'rAthena',
			AuthToken: 'token',
			MinLV: '115',
			MaxLV: '125',
			Healer: '1',
			Assist: '1',
			page: '1'
		});
	});

	it('gives up on the failure answers', async () => {
		serve({ Type: 3 });
		expect(await AgencyService.requestList(1, null)).toBeNull();
		expect(await AgencyService.requestRegistration({ memo: '' })).toBe(false);
		expect(AgencyService.registered).toBe(false);
	});

	it('fills in what a listing leaves out as the client does', () => {
		expect(AgencyService.parse({ CharName: 'A' })).toMatchObject({
			tanker: true,
			healer: true,
			dealer: true,
			assist: true,
			minimumLevel: 0,
			maximumLevel: 999,
			type: 1,
			memo: ''
		});
	});

	it('lists the party with every role as 0 or 1', async () => {
		const calls = serve({ Type: 1 });
		const done = await AgencyService.requestRegistration({
			characterName: 'FxBrowser2',
			minimumLevel: 100,
			maximumLevel: 280,
			tanker: true,
			healer: false,
			dealer: true,
			assist: false,
			type: 2,
			memo: 'note'
		});

		expect(done).toBe(true);
		expect(AgencyService.registered).toBe(true);
		expect(calls[0].url).toBe('/party/add');
		expect(calls[0].fields).toMatchObject({
			CharName: 'FxBrowser2',
			MinLV: '100',
			MaxLV: '280',
			Tanker: '1',
			Healer: '0',
			Dealer: '1',
			Assist: '0',
			Type: '2',
			Memo: 'note'
		});
	});

	it('reads the own listing: an object, or nothing', async () => {
		serve({ Type: 1, data: LISTING });
		expect((await AgencyService.requestMyParty()).characterName).toBe('FxTest');
		expect(AgencyService.registered).toBe(true);

		serve({ Type: 1 });
		expect(await AgencyService.requestMyParty()).toBeNull();
		expect(AgencyService.registered).toBe(false);
	});

	it('reads one leader’s listing: an array, maybe empty', async () => {
		const calls = serve({ Type: 1, data: [LISTING] });
		expect((await AgencyService.requestInfo(2000002)).accountId).toBe(2000002);
		expect(calls[0].url).toBe('/party/info');
		expect(calls[0].fields.QueryAID).toBe('2000002');

		serve({ Type: 1, data: [] });
		expect(await AgencyService.requestInfo(2000002)).toBeNull();
	});

	it('takes a listing down by its leader', async () => {
		AgencyService.registered = true;
		const calls = serve({ Type: 1 });
		expect(await AgencyService.requestStop(2000004)).toBe(true);
		expect(calls[0].url).toBe('/party/del');
		expect(calls[0].fields.MasterAID).toBe('2000004');
		expect(AgencyService.registered).toBe(false);
	});
});

describe('Adventurer’s Agency packets', () => {
	it('asks a leader to join (0xae6)', () => {
		const pkt = new PACKET.CZ.PARTY_REQ_MASTER_TO_JOIN();
		pkt.CID = 150002;
		pkt.AID = 2000002;
		const view = new DataView(pkt.build().buffer);
		expect(view.byteLength).toBe(10);
		expect(view.getUint16(0, true)).toBe(0xae6);
		expect(view.getUint32(2, true)).toBe(150002);
		expect(view.getUint32(6, true)).toBe(2000002);
	});

	it('answers a request (0xaf8)', () => {
		const pkt = new PACKET.CZ.PARTY_REQ_ACK_MASTER_TO_JOIN();
		pkt.CID = 150002;
		pkt.AID = 2000002;
		pkt.accept = 1;
		const view = new DataView(pkt.build().buffer);
		expect(view.byteLength).toBe(11);
		expect(view.getUint16(0, true)).toBe(0xaf8);
		expect(view.getUint32(2, true)).toBe(150002);
		expect(view.getUint32(6, true)).toBe(2000002);
		expect(view.getUint8(10)).toBe(1);
	});

	it('reads a request to join (0xae7)', () => {
		const buffer = new ArrayBuffer(36);
		const view = new DataView(buffer);
		view.setUint32(0, 150004, true);
		view.setUint32(4, 2000004, true);
		[...'FxBrowser2'].forEach((c, i) => view.setUint8(8 + i, c.charCodeAt(0)));
		view.setUint16(32, 120, true);
		view.setUint16(34, 4253, true);
		const pkt = new PACKET.ZC.PARTY_REQ_MASTER_TO_JOIN(new BinaryReader(buffer), 36);
		expect(pkt).toMatchObject({ CID: 150004, AID: 2000004, name: 'FxBrowser2', level: 120, job: 4253 });
		expect(PACKET.ZC.PARTY_REQ_MASTER_TO_JOIN.size).toBe(38);
	});

	it('reads what came of a request (0xafa)', () => {
		const buffer = new ArrayBuffer(56);
		const view = new DataView(buffer);
		[...'FxTest'].forEach((c, i) => view.setUint8(i, c.charCodeAt(0)));
		[...'CmpTest'].forEach((c, i) => view.setUint8(24 + i, c.charCodeAt(0)));
		view.setUint32(48, 2000002, true);
		view.setUint32(52, 1, true);
		const pkt = new PACKET.ZC.PARTY_JOIN_REQ_ACK_FROM_MASTER(new BinaryReader(buffer), 56);
		expect(pkt).toMatchObject({ playerName: 'FxTest', partyName: 'CmpTest', AID: 2000002, result: 1 });
		expect(PACKET.ZC.PARTY_JOIN_REQ_ACK_FROM_MASTER.size).toBe(58);
	});

	it('skips the shorter layouts of older clients', () => {
		const request = new PACKET.ZC.PARTY_REQ_MASTER_TO_JOIN(new BinaryReader(new ArrayBuffer(28)), 28);
		expect(request.legacy).toBe(true);
		expect(request.CID).toBeUndefined();
		const result = new PACKET.ZC.PARTY_JOIN_REQ_ACK_FROM_MASTER(new BinaryReader(new ArrayBuffer(52)), 52);
		expect(result.legacy).toBe(true);
		expect(result.result).toBeUndefined();
	});
});

describe('Adventurer’s Agency forms', () => {
	it('breaks text between words, and long words where they must', () => {
		expect(wrapText('* Please respect the rules of the server.', 40)).toEqual([
			'* Please respect the rules of the',
			'server.'
		]);
		expect(wrapText('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
	});

	it('proposes levels five either side, never under 1', () => {
		expect(defaultLevels(120)).toEqual(['115', '125']);
		expect(defaultLevels(3)).toEqual(['1', '8']);
	});

	it('takes only digits as a level', () => {
		expect(isDigits('120')).toBe(true);
		expect(isDigits('')).toBe(false);
		expect(isDigits('1a')).toBe(false);
	});
});
