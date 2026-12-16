import { describe, it, expect, beforeEach } from 'vitest';

const { CATEGORY, splitLogs, pageCount, pageRows, pageText } = await import(
	'UI/Components/GuildStorageLog/GuildStorageLogPages.js'
);
const PACKET = (await import('Network/PacketStructure.js')).default;
const PACKETVER = (await import('Network/PacketVerManager.js')).default;
const BinaryWriter = (await import('Utils/BinaryWriter.js')).default;
const BinaryReader = (await import('Utils/BinaryReader.js')).default;

const log = (id, action, time) => ({ id, action, time });

describe('GuildStorageLog pages', () => {
	const logs = [
		log(1, 1, '2026-12-15 09:00:00'),
		log(2, 0, '2026-12-16 11:57:22'),
		log(3, 1, '2026-12-16 11:57:06'),
		log(4, 0, '2026-12-15 09:02:00')
	];

	it('puts the newest first and splits what was put in from what was taken out', () => {
		const lists = splitLogs(logs);
		expect(lists[CATEGORY.ALL].map(entry => entry.id)).toEqual([2, 3, 4, 1]);
		expect(lists[CATEGORY.IN].map(entry => entry.id)).toEqual([3, 1]);
		expect(lists[CATEGORY.OUT].map(entry => entry.id)).toEqual([2, 4]);
	});

	it('keeps the server order between entries of the same time', () => {
		const same = [log(5, 1, '2026-12-16 11:57:08'), log(6, 1, '2026-12-16 11:57:08')];
		expect(splitLogs(same)[CATEGORY.ALL].map(entry => entry.id)).toEqual([5, 6]);
	});

	it('counts ten rows a page, one page at least', () => {
		expect(pageCount(0)).toBe(1);
		expect(pageCount(10)).toBe(1);
		expect(pageCount(11)).toBe(2);
		expect(pageCount(22)).toBe(3);
	});

	it('shows each entry once, page after page', () => {
		const list = Array.from({ length: 22 }, (_, i) => i);
		expect(pageRows(list, 1)).toEqual(list.slice(0, 10));
		expect(pageRows(list, 2)).toEqual(list.slice(10, 20));
		expect(pageRows(list, 3)).toEqual([20, 21]);
	});

	it('writes the page as "%02d / %02d"', () => {
		expect(pageText(1, 3)).toBe('01 / 03');
		expect(pageText(12, 12)).toBe('12 / 12');
	});
});

describe('ZC_ACK_GUILDSTORAGE_LOG (0x9da)', () => {
	let version;
	beforeEach(() => {
		version = PACKETVER.value;
		return () => {
			PACKETVER.value = version;
		};
	});

	/**
	 * One entry as rAthena's clif_guild_storage_log writes it
	 */
	function packet(ids4) {
		const entry = 4 + (ids4 ? 4 : 2) + 4 + 1 + 4 + 8 + 1 + 2 + (ids4 ? 16 : 8) + 24 + 24 + 1;
		const fp = new BinaryWriter(4 + entry);
		fp.writeUShort(1); // final
		fp.writeUShort(1);
		fp.writeULong(7);
		ids4 ? fp.writeULong(1000280) : fp.writeUShort(1201);
		fp.writeLong(250);
		fp.writeUChar(0);
		fp.writeLong(4);
		fp.writeULong(0);
		fp.writeULong(0);
		fp.writeUChar(1);
		fp.writeUShort(5);
		for (let i = 1; i <= 4; ++i) {
			ids4 ? fp.writeULong(4000 + i) : fp.writeUShort(4000 + i);
		}
		fp.writeString('FxTest', 24);
		fp.writeString('2026-12-15 09:07:00', 24);
		fp.writeUChar(1);
		return fp.buffer;
	}

	const read = buffer =>
		new PACKET.ZC.ACK_GUILDSTORAGE_LOG(new BinaryReader(buffer), buffer.byteLength);

	it('reads 4-byte item and card ids from 2018-11-21', () => {
		PACKETVER.value = 20250402;
		const pkt = read(packet(true));
		expect(pkt.result).toBe(1);
		expect(pkt.logs).toEqual([
			{
				id: 7,
				ITID: 1000280,
				count: 250,
				action: 0,
				RefiningLevel: 4,
				IsIdentified: 1,
				type: 5,
				slot: { card1: 4001, card2: 4002, card3: 4003, card4: 4004 },
				name: 'FxTest',
				time: '2026-12-15 09:07:00',
				attribute: 1
			}
		]);
	});

	it('reads nothing from the 2-byte packet of the 2013-09 clients', () => {
		const pkt = read(new ArrayBuffer(0));
		expect(pkt).toMatchObject({ result: -1, logs: [] });
	});

	it('stops at an entry the packet does not hold whole', () => {
		const fp = new BinaryWriter(8);
		fp.writeUShort(1);
		fp.writeUShort(1);
		fp.writeULong(7);
		expect(read(fp.buffer)).toMatchObject({ result: 1, logs: [] });
	});

	it('reads 2-byte ids before', () => {
		PACKETVER.value = 20150513;
		const pkt = read(packet(false));
		expect(pkt.logs[0]).toMatchObject({ ITID: 1201, count: 250, slot: { card1: 4001, card4: 4004 }, attribute: 1 });
	});
});
