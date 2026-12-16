import { describe, it, expect } from 'vitest';

const { GRID, fitToGrid, scrollMax, itemAt, selectSameItems } = await import('UI/Components/MergeItem/MergeItemGrid.js');
const PACKET = (await import('Network/PacketStructure.js')).default;
const BinaryReader = (await import('Utils/BinaryReader.js')).default;

/**
 * @param {object} pkt - a CZ packet
 * @return {Array<number>} its bytes
 */
function bytes(pkt) {
	return [...new Uint8Array(pkt.build().buffer)];
}

/**
 * @param {Function} Packet - a ZC packet
 * @param {Array<number>} body - the bytes after the header (and length)
 * @return {object}
 */
function read(Packet, body) {
	const fp = new BinaryReader(new Uint8Array(body).buffer);
	return new Packet(fp, body.length);
}

describe('MergeItem grid (CMergeItemWnd::FitToGrid)', () => {
	it('opens at 5 columns by 3 rows from its 1x1 start', () => {
		expect(fitToGrid(1, 1)).toEqual({ width: 195, height: 155, columns: 5, rows: 3 });
	});

	it('snaps to whole cells', () => {
		expect(fitToGrid(250, 200)).toEqual({ width: 230, height: 190, columns: 6, rows: 4 });
	});

	it('keeps to 10 columns by 6 rows at most', () => {
		expect(fitToGrid(1000, 1000)).toEqual({ width: 370, height: 260, columns: 10, rows: 6 });
	});
});

describe('MergeItem hit test (ItemAt)', () => {
	const { CELL, TOP, LEFT, SLOT_X, SLOT_Y, RADIUS } = GRID;
	// the centre of the clickable circle of a cell
	const centre = (column, row) => [LEFT + CELL * column + SLOT_X + RADIUS, TOP + CELL * row + SLOT_Y + RADIUS];

	it('finds the item whose circle is under the mouse', () => {
		expect(itemAt(...centre(0, 0), 5, 3, 0, 4)).toBe(0);
		expect(itemAt(...centre(3, 0), 5, 3, 0, 4)).toBe(3);
	});

	it('counts the rows scrolled past', () => {
		expect(itemAt(...centre(1, 0), 5, 3, 2, 22)).toBe(11);
	});

	it('only finds the rows shown, not the next one scrolled out of sight', () => {
		expect(itemAt(...centre(0, 3), 5, 3, 0, 22)).toBe(-1);
	});

	it('misses outside the circle, past the items and in the margins', () => {
		const [x, y] = centre(0, 0);
		expect(itemAt(x + RADIUS, y, 5, 3, 0, 4)).toBe(-1);
		expect(itemAt(...centre(4, 0), 5, 3, 0, 4)).toBe(-1);
		expect(itemAt(LEFT - 3, y, 5, 3, 0, 4)).toBe(-1);
	});
});

describe('MergeItem scroll (UpdateScroll)', () => {
	it('scrolls by the rows the items take past those shown', () => {
		expect(scrollMax(4, 5, 3)).toBe(0);
		expect(scrollMax(15, 5, 3)).toBe(0);
		expect(scrollMax(16, 5, 3)).toBe(1);
		expect(scrollMax(22, 5, 3)).toBe(2);
	});
});

describe('MergeItem Ctrl+click (SelectSameItems)', () => {
	const list = (...checked) =>
		[16258, 16259, 16259, 16258].map((itemId, i) => ({ itemId, checked: Boolean(checked[i]) }));
	const state = entries => entries.map(entry => entry.checked);

	it('checks every stack of the item clicked and unchecks the others', () => {
		const entries = list(false, true, false, true);
		entries[0].checked = true; // the click toggled it
		selectSameItems(entries, 0);
		expect(state(entries)).toEqual([true, false, false, true]);
	});

	it('checks them all while another stack of it is unchecked', () => {
		const entries = list(true, false, false, false);
		entries[0].checked = false;
		selectSameItems(entries, 0);
		expect(state(entries)).toEqual([true, false, false, true]);
	});

	it('unchecks them all when the click unchecked the last one', () => {
		const entries = list(true, false, false, true);
		entries[3].checked = false;
		selectSameItems(entries, 3);
		expect(state(entries)).toEqual([false, false, false, false]);
	});

	it('unchecks everything when the click is on no item', () => {
		const entries = list(true, true, false, true);
		selectSameItems(entries, -1);
		expect(state(entries)).toEqual([false, false, false, false]);
	});
});

describe('MergeItem packets', () => {
	it('sends the checked indexes in CZ_REQ_MERGE_ITEM (0x96e)', () => {
		const pkt = new PACKET.CZ.REQ_MERGE_ITEM();
		pkt.indexes = [5, 0x108];
		expect(bytes(pkt)).toEqual([0x6e, 0x09, 8, 0, 5, 0, 0x08, 0x01]);
	});

	it('gives up with CZ_CANCEL_MERGE_ITEM (0x974)', () => {
		expect(bytes(new PACKET.CZ.CANCEL_MERGE_ITEM())).toEqual([0x74, 0x09]);
	});

	it('reads the stacks of ZC_MERGE_ITEM_OPEN (0x96d)', () => {
		expect(read(PACKET.ZC.MERGE_ITEM_OPEN, [5, 0, 8, 0, 0x65, 0]).indexes).toEqual([5, 8, 101]);
	});

	it('reads ZC_ACK_MERGE_ITEM (0x96f)', () => {
		expect(read(PACKET.ZC.ACK_MERGE_ITEM, [5, 0, 3, 0, 0])).toMatchObject({ index: 5, count: 3, result: 0 });
	});

	it('reads the 3-byte ZC_ACK_MERGE_ITEM of the early 2012 clients', () => {
		expect(read(PACKET.ZC.ACK_MERGE_ITEM, [2])).toMatchObject({ index: 0, count: 0, result: 2 });
	});
});
