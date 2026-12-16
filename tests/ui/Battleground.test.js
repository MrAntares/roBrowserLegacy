import { describe, expect, it, vi, beforeEach } from 'vitest';

// RankFont: digit n is frame n, a canvas whose size says which digit it is (40 + n wide, 44 + n high)
vi.mock('Core/Client.js', () => ({
	default: {
		loadFile: (path, callback) => callback('data:' + path),
		getFiles: (files, callback) => callback('spr', 'act')
	}
}));
vi.mock('Loaders/Sprite.js', () => ({
	default: class {
		getCanvasFromFrame(index) {
			const canvas = document.createElement('canvas');
			canvas.width = 40 + index;
			canvas.height = 44 + index;
			canvas.dataset.digit = String(index);
			return canvas;
		}
	}
}));
vi.mock('Loaders/Action.js', () => ({
	default: class {
		constructor() {
			this.actions = Array.from({ length: 11 }, (_, i) => ({ animations: [{ layers: [{ index: i }] }] }));
		}
	}
}));

const { default: BattleFieldScore } = await import('UI/Components/BattleFieldScore/BattleFieldScore.js');

/** The digits drawn, as { top, right, width } per canvas, in drawing order */
function digits() {
	const root = document.querySelector('.battlefield-score');
	if (!root || !root.isConnected) {
		return null;
	}
	return [...root.querySelectorAll('canvas')].map(canvas => ({
		top: parseInt(canvas.style.top, 10),
		right: parseInt(canvas.style.right, 10),
		width: canvas.width
	}));
}

describe('BattleFieldScore', () => {
	beforeEach(() => BattleFieldScore.clear());

	it('rounds half a size up, as CActRes::ReCalcClipXY', () => {
		expect(BattleFieldScore._half(41)).toBe(21);
		expect(BattleFieldScore._half(28)).toBe(14);
	});

	it('draws the lion and the eagle at the client rectangles', () => {
		BattleFieldScore.set(0, 0, true);
		const icons = [...document.querySelectorAll('.battlefield-score img')];
		expect(icons.map(img => [img.style.top, img.style.right, img.style.width, img.style.height])).toEqual([
			['26px', '232px', '48px', '48px'],
			['84px', '232px', '48px', '48px']
		]);
		expect(Number(icons[0].style.opacity)).toBeCloseTo(0xcd / 255, 3);
	});

	it('centres one digit on W-207 and each team on y 50 / 108', () => {
		BattleFieldScore.set(3, 0, true);
		// digit 3: 43x47, left = W-207-22, so right = 207 + 22 - 43
		// digit 0: 40x44, left = W-207-20
		expect(digits()).toEqual([
			{ top: 50 - 24, right: 207 + 22 - 43, width: 43 },
			{ top: 108 - 22, right: 207 + 20 - 40, width: 40 }
		]);
	});

	it('lays both scores out two wide once either passes 9', () => {
		BattleFieldScore.set(12, 4, true);
		expect(digits()).toEqual([
			// 12: ones (2) at W-175, tens (1) at W-207
			{ top: 50 - 23, right: 175 + 21 - 42, width: 42 },
			{ top: 50 - 23, right: 207 + 21 - 41, width: 41 },
			// 4: only its ones, at W-175
			{ top: 108 - 24, right: 175 + 22 - 44, width: 44 }
		]);
	});

	it('shows nothing off a battlefield, or after a new map', () => {
		BattleFieldScore.set(1, 2, false);
		expect(digits()).toBeNull();

		BattleFieldScore.set(1, 2, true);
		expect(digits()).toHaveLength(2);
		BattleFieldScore.clear();
		expect(digits()).toBeNull();
	});
});

describe('battleground packets', async () => {
	const { default: PACKET } = await import('Network/PacketStructure.js');
	const { default: BinaryReader } = await import('Utils/BinaryReader.js');
	const { default: PacketRegister } = await import('Network/PacketRegister.js');

	it('reads the 2014 teammate HP (0xa0e) with 4-byte values', () => {
		const buf = new DataView(new ArrayBuffer(12));
		buf.setUint32(0, 2000001, true);
		buf.setInt32(4, 150000, true);
		buf.setInt32(8, 200000, true);
		const pkt = new PACKET.ZC.BATTLEFIELD_NOTIFY_HP2(new BinaryReader(buf.buffer), 12);
		expect(pkt).toMatchObject({ accountID: 2000001, hp: 150000, maxHp: 200000 });
		expect(PACKET.ZC.BATTLEFIELD_NOTIFY_HP2.size).toBe(14);
	});

	it('registers the teammate HP packets (0x2e0, 0xa0e)', () => {
		expect(PacketRegister[0x2e0]).toBe(PACKET.ZC.BATTLEFIELD_NOTIFY_HP);
		expect(PacketRegister[0xa0e]).toBe(PACKET.ZC.BATTLEFIELD_NOTIFY_HP2);
	});

	it('sends team chat with its terminating 0, as the client does (0x2db)', () => {
		const pkt = new PACKET.CZ.BATTLEFIELD_CHAT();
		pkt.msg = 'FxBrowser2 : hi';
		const out = new Uint8Array(pkt.build().buffer);
		expect([out[0], out[1]]).toEqual([0xdb, 0x02]);
		expect(out[2] | (out[3] << 8)).toBe(4 + 15 + 1);
		expect(out.length).toBe(20);
		expect(out[19]).toBe(0);
	});
});
