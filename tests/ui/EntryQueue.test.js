import { describe, expect, it, vi } from 'vitest';

// The English msgstringtable lines the queue windows use
const MESSAGES = {
	2126: '%s battle begins.',
	2136: 'Battlefield name:%s',
	2137: 'Persons required:%d',
	2138: 'Your position:%d',
	2139: 'Name:',
	2140: 'Goal:',
	2141: 'Format:',
	2142: 'Level:',
	2143: 'Win:',
	2144: 'Draw:',
	2145: 'Loss:',
	2150: '%d VS %d',
	2151: 'LV %d and lower',
	2152: 'LV %d and higher',
	2153: 'LV %d ~ %d',
	2154: 'No restrictions'
};

vi.mock('DB/DBManager.js', () => ({
	default: {
		LUA_PATH: 'data/luafiles514/lua files/',
		getMessage: id => MESSAGES[id] ?? `MSG${id}`
	}
}));

const { MSI, APPLY_TYPE, format, queueFromLua, detailRows, applyError, wrapRichText, loadQueues, resetQueues } =
	await import('UI/Components/EntryQueue/EntryQueueData.js');

// EntryQueueList[3] of the client's EntryQueueList.lub
const KVM_ROW = {
	BattleFieldName: 'KVM (Level 80 and up)',
	DisplayBattleFieldName: 'KVM (Level 80 and up)',
	AllianceNum: 5,
	EnemyNum: 5,
	PrivateApply: 1,
	PartyApply: 1,
	GuildApply: 0,
	JobGroup: 0,
	EnterCondType: 2,
	EnterCondValue1: 80,
	EnterCondValue2: 0,
	RewardWin: '5 KVM Badges',
	RewardDraw: '1 KVM Badge',
	RewardLose: '1 KVM Badge',
	VictoryCond: 'Kill all enemies',
	MiniMapFile: 'kvm.bmp'
};

describe('queueFromLua', () => {
	it('reads every field of an EntryQueueList row', () => {
		expect(queueFromLua('3', KVM_ROW)).toEqual({
			id: 3,
			name: 'KVM (Level 80 and up)',
			displayName: 'KVM (Level 80 and up)',
			alliance: 5,
			enemy: 5,
			privateApply: 1,
			partyApply: 1,
			guildApply: 0,
			jobGroup: 0,
			limitType: 2,
			limitValue: 80,
			limitValueEnd: 0,
			rewardWin: '5 KVM Badges',
			rewardDraw: '1 KVM Badge',
			rewardLose: '1 KVM Badge',
			victory: 'Kill all enemies',
			miniMap: 'kvm.bmp'
		});
	});

	it('gives empty values for missing fields', () => {
		const queue = queueFromLua(7, {});
		expect(queue.name).toBe('');
		expect(queue.alliance).toBe(0);
		expect(queue.miniMap).toBe('');
	});
});

describe('detailRows', () => {
	const kvm = queueFromLua(3, KVM_ROW);

	it('fills the seven rows of SelectQueue', () => {
		expect(detailRows(kvm)).toEqual([
			{ label: 'Name:', value: 'KVM (Level 80 and up)' },
			{ label: 'Goal:', value: 'Kill all enemies' },
			{ label: 'Format:', value: '5 VS 5' },
			{ label: 'Level:', value: 'LV 80 and higher' },
			{ label: 'Win:', value: '5 KVM Badges' },
			{ label: 'Draw:', value: '1 KVM Badge' },
			{ label: 'Loss:', value: '1 KVM Badge' }
		]);
	});

	it('words each EnterCondType', () => {
		const level = (type, a, b) => detailRows({ ...kvm, limitType: type, limitValue: a, limitValueEnd: b })[3].value;
		expect(level(1, 59)).toBe('LV 59 and lower');
		expect(level(2, 80)).toBe('LV 80 and higher');
		expect(level(3, 60, 79)).toBe('LV 60 ~ 79');
		expect(level(0)).toBe('No restrictions');
	});
});

describe('format', () => {
	it('fills %s and %d in order', () => {
		expect(format(MSI.START, 'Flavius')).toBe('Flavius battle begins.');
		expect(format(MSI.LEVEL_D_D, 1, 2)).toBe('LV 1 ~ 2');
	});
});

describe('applyError', () => {
	const kvm = queueFromLua(3, KVM_ROW);
	const free = {
		battlefieldMap: false,
		applyDelay: false,
		party: { count: 3, leader: true, online: 3 },
		guild: { id: 7, master: true, online: 5 }
	};

	it('asks when nothing is in the way', () => {
		expect(applyError(APPLY_TYPE.INDIVIDUAL, kvm, free)).toBe(0);
		expect(applyError(APPLY_TYPE.PARTY, kvm, free)).toBe(0);
		expect(applyError(APPLY_TYPE.GUILD, kvm, free)).toBe(0);
	});

	it('refuses on a battlefield map, then while the apply delay lasts', () => {
		const state = { ...free, battlefieldMap: true, applyDelay: true };
		expect(applyError(APPLY_TYPE.INDIVIDUAL, kvm, state)).toBe(MSI.MSG_NOT_JOINMAP);
		expect(applyError(APPLY_TYPE.GUILD, kvm, state)).toBe(MSI.MSG_NOT_JOINMAP);
		expect(applyError(APPLY_TYPE.PARTY, kvm, { ...free, applyDelay: true })).toBe(MSI.MSG_WAIT_1MM);
	});

	it('checks the party: one, its leader, its online members against a team', () => {
		const party = p => ({ ...free, party: { ...free.party, ...p } });
		expect(applyError(APPLY_TYPE.PARTY, kvm, party({ count: 0 }))).toBe(MSI.MSG_PLZ_PALTYJOIN);
		expect(applyError(APPLY_TYPE.PARTY, kvm, party({ leader: false }))).toBe(MSI.MSG_NOT_PALTYBOSS);
		expect(applyError(APPLY_TYPE.PARTY, kvm, party({ online: 6 }))).toBe(MSI.MSG_OVER_PARTYMEMBER);
		expect(applyError(APPLY_TYPE.PARTY, kvm, party({ online: 5 }))).toBe(0);
	});

	it('checks the guild the same way', () => {
		const guild = g => ({ ...free, guild: { ...free.guild, ...g } });
		expect(applyError(APPLY_TYPE.GUILD, kvm, guild({ id: 0 }))).toBe(MSI.MSG_PLZ_GUILDJOIN);
		expect(applyError(APPLY_TYPE.GUILD, kvm, guild({ master: false }))).toBe(MSI.MSG_NOT_GUILDBOSS);
		expect(applyError(APPLY_TYPE.GUILD, kvm, guild({ online: 6 }))).toBe(MSI.MSG_OVER_GUILDMEMBER);
	});
});

describe('wrapRichText', () => {
	it('breaks after the last space before 38 characters, as the standby window does', () => {
		expect(wrapRichText('Battlefield name:KVM (Level 80 and up)', 38)).toEqual([
			'Battlefield name:KVM (Level 80 and ',
			'up)'
		]);
		expect(wrapRichText('Persons required:10', 38)).toEqual(['Persons required:10']);
	});

	it('cuts a word longer than a line at the limit', () => {
		expect(wrapRichText('a'.repeat(45), 38)).toEqual(['a'.repeat(38), 'a'.repeat(7)]);
	});

	it('gives colour codes no room, and breaks after one as the client does', () => {
		expect(wrapRichText('^ff0000' + 'b'.repeat(37), 38)).toEqual(['^ff0000' + 'b'.repeat(37)]);
		// A full line after the code breaks after the code, then runs on one past the limit, as in the client
		expect(wrapRichText('^ff0000' + 'b'.repeat(40), 38)).toEqual(['^ff0000', 'b'.repeat(39), 'b']);
	});

	it('starts a line at a newline', () => {
		expect(wrapRichText('one\ntwo', 38)).toEqual(['one', 'two']);
	});

	it('gives no line for an empty text', () => {
		expect(wrapRichText('', 38)).toEqual([]);
	});
});

describe('loadQueues', () => {
	it('reads the list once, by id', async () => {
		resetQueues();
		const loader = vi.fn(() => Promise.resolve({ 3: KVM_ROW, 1: { ...KVM_ROW, BattleFieldName: 'Tierra Gorge' } }));
		const queues = await loadQueues(loader);
		expect(queues.map(queue => queue.id)).toEqual([1, 3]);
		expect(queues[0].name).toBe('Tierra Gorge');
		await loadQueues(loader);
		expect(loader).toHaveBeenCalledTimes(1);
		expect(loader.mock.calls[0][0]).toBe('data/luafiles514/lua files/EntryQueue/EntryQueueList.lub');
	});

	it('gives an empty list when the file cannot be read', async () => {
		resetQueues();
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		expect(await loadQueues(() => Promise.reject(new Error('missing')))).toEqual([]);
		error.mockRestore();
		resetQueues();
	});

	it('reads the file again after a failed read', async () => {
		resetQueues();
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		await loadQueues(() => Promise.reject(new Error('missing')));
		error.mockRestore();
		const queues = await loadQueues(() => Promise.resolve({ 3: KVM_ROW }));
		expect(queues.map(queue => queue.id)).toEqual([3]);
		resetQueues();
	});
});

describe('queue packets', async () => {
	const { default: PACKET } = await import('Network/PacketStructure.js');
	const { default: BinaryReader } = await import('Utils/BinaryReader.js');

	const bytes = pkt => new Uint8Array(pkt.build().buffer);
	const text = (array, from, length) =>
		String.fromCharCode(...array.slice(from, from + length)).replace(/\0+$/, '');
	const reader = array => new BinaryReader(array.buffer);

	it('applies with the type and the 24-byte name (0x8d7)', () => {
		const pkt = new PACKET.CZ.REQ_ENTRY_QUEUE_APPLY();
		pkt.type = 2;
		pkt.name = 'Flavius';
		const out = bytes(pkt);
		expect(out.length).toBe(28);
		expect([out[0], out[1], out[2], out[3]]).toEqual([0xd7, 0x08, 2, 0]);
		expect(text(out, 4, 24)).toBe('Flavius');
	});

	it('cancels and answers the lobby (0x8da, 0x8e0)', () => {
		const cancel = new PACKET.CZ.REQ_ENTRY_QUEUE_CANCEL();
		cancel.name = 'Tierra Gorge';
		const out = bytes(cancel);
		expect(out.length).toBe(26);
		expect(text(out, 2, 24)).toBe('Tierra Gorge');

		const reply = new PACKET.CZ.REPLY_LOBBY_ADMISSION();
		reply.result = 2;
		reply.name = 'Tierra Gorge';
		reply.lobbyName = 'Tierra Gorge';
		const answer = bytes(reply);
		expect(answer.length).toBe(51);
		expect(answer[2]).toBe(2);
		expect(text(answer, 3, 24)).toBe('Tierra Gorge');
		expect(text(answer, 27, 24)).toBe('Tierra Gorge');
	});

	it('keeps a name to 23 bytes and its terminator', () => {
		const pkt = new PACKET.CZ.REQ_ENTRY_QUEUE_CANCEL();
		pkt.name = 'x'.repeat(30);
		const out = bytes(pkt);
		expect(out[25]).toBe(0);
		expect(text(out, 2, 24)).toBe('x'.repeat(23));
	});

	it('reads the server answers', () => {
		const status = new Uint8Array(28);
		status.set([...'KVM'].map(c => c.charCodeAt(0)), 0);
		status[24] = 7;
		const fp = reader(status);
		const pkt = new PACKET.ZC.NOTIFY_ENTRY_QUEUE_APPLY(fp, status.length);
		expect(pkt).toMatchObject({ name: 'KVM', ranking: 7 });

		const lobby = new Uint8Array(48);
		lobby.set([...'Flavius'].map(c => c.charCodeAt(0)), 0);
		lobby.set([...'Lobby'].map(c => c.charCodeAt(0)), 24);
		expect(new PACKET.ZC.NOTIFY_LOBBY_ADMISSION(reader(lobby), 48)).toMatchObject({
			name: 'Flavius',
			lobbyName: 'Lobby'
		});

		expect(PACKET.ZC.ACK_ENTRY_QUEUE_APPLY.size).toBe(27);
		expect(PACKET.ZC.NOTIFY_ENTRY_QUEUE_APPLY.size).toBe(30);
		expect(PACKET.ZC.ACK_ENTRY_QUEUE_CANCEL.size).toBe(27);
		expect(PACKET.ZC.NOTIFY_LOBBY_ADMISSION.size).toBe(50);
		expect(PACKET.ZC.REPLY_ACK_LOBBY_ADMISSION.size).toBe(51);
		expect(PACKET.ZC.ENTRY_QUEUE_INIT.size).toBe(2);
	});
});
