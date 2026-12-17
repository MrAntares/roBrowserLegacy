import { describe, expect, it } from 'vitest';

const PACKET = (await import('Network/PacketStructure.js')).default;
const BinaryReader = (await import('Utils/BinaryReader.js')).default;
const Data = await import('UI/Components/DressRoom/DressRoomData.js');
const { TABS, tableName, readEntries, findEntryIndex, selectedValue, turn } = Data;

describe('ZC_DRESSROOM_OPEN (0x0a02)', () => {
	it('reads its 2 bytes after the opcode', () => {
		const fp = new BinaryReader(new Uint8Array([0, 0]).buffer);
		const pkt = new PACKET.ZC.DRESSROOM_OPEN(fp, 2);
		expect(pkt.view).toBe(0);
		expect(PACKET.ZC.DRESSROOM_OPEN.size).toBe(4);
	});
});

describe('Dress room lists', () => {
	it('follow the combo box order and its messages', () => {
		expect(TABS.map(tab => tab.msg)).toEqual([2763, 2764, 2765, 2766]);
		expect(TABS.map(tab => tab.look)).toEqual(['headPalette', 'head', 'bodyPalette', 'body']);
		expect(TABS.filter(tab => tab.byJob).length).toBe(1);
	});

	it('read the table of the sex', () => {
		expect(tableName('_DressHeadstyleList', 0)).toBe('_DressHeadstyleList_f');
		expect(tableName('_DressHeadstyleList', 1)).toBe('_DressHeadstyleList_m');
	});

	it('read lua rows from 1 until the first hole', () => {
		const table = { 1: { 1: '(0) Basic', 2: 0 }, 2: { 1: '(1) Second Costume', 2: 1 }, 4: { 1: 'lost', 2: 9 } };
		expect(readEntries(table)).toEqual([
			{ name: '(0) Basic', value: 0 },
			{ name: '(1) Second Costume', value: 1 }
		]);
		const map = new Map([[1, new Map([[1, '(5) Blue'], [2, 5]])]]);
		expect(readEntries(map)).toEqual([{ name: '(5) Blue', value: 5 }]);
		expect(readEntries(null)).toEqual([]);
	});
});

describe('Dress room selection', () => {
	const entries = [
		{ name: '(0) Default Color', value: 0 },
		{ name: '(2) Black', value: 2 },
		{ name: '(3) White', value: 3 }
	];

	it('starts on the row of the character, else the first (FindEntryIndex)', () => {
		expect(findEntryIndex(entries, 3)).toBe(2);
		expect(findEntryIndex(entries, 7)).toBe(0);
		expect(findEntryIndex([], 7)).toBe(0);
	});

	it('wears the selected value, 0 without one (SelectedEntryValue)', () => {
		expect(selectedValue(entries, 1)).toBe(2);
		expect(selectedValue(entries, 5)).toBe(0);
		expect(selectedValue([], 0)).toBe(0);
	});

	it('turns through the 8 directions both ways', () => {
		expect(turn(0, 1)).toBe(1);
		expect(turn(7, 1)).toBe(0);
		expect(turn(0, -1)).toBe(7);
	});
});
