import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const files = vi.hoisted(() => new Map());
vi.mock('Core/Client.js', () => ({
	default: {
		loadFile: (path, resolve, reject) => (files.has(path) ? resolve(files.get(path)) : reject(new Error(path)))
	}
}));
vi.mock('DB/Loaders/LuaRuntime.js', () => ({ lua: null }));

import TextEncoding from 'Utils/CodepageManager.js';
import TipBoxManager, { TIP_IMAGE, trimTitle } from 'DB/TipBox/TipBoxManager.js';

/** wasmoon hands Lua strings over as bytes, here in the Korean client's codepage */
const bytes = text => new Uint8Array(TextEncoding.encode(text, 'windows-949'));

/**
 * A Lua engine whose tipbox.lub main() is a JS function calling the
 * registered functions as tipbox.lub does
 */
function fakeLua(main) {
	const ctx = {};
	const lua = {
		ctx,
		mounted: [],
		mountFile: name => lua.mounted.push(name),
		unmountFile: name => (lua.mounted = lua.mounted.filter(file => file !== name)),
		doFile: async () => {},
		doStringSync: code => (code.includes('main()') ? main(ctx) : null)
	};
	return lua;
}

function tipboxLub(ctx) {
	// AddTip(DocumentNum, INFO.Title, INFO.Search, INFO.Image)
	ctx.AddTip(1, bytes('Tip Box'), 1, bytes('유저인터페이스\\tipbox\\tip00001'));
	ctx.AddImgcoord(1, 5, 100);
	// no PageEX: nine arguments, read from the top of the stack
	ctx.AddPageEx(1, -1, 0, 0, 0, 0, 0, 0, 0);
	ctx.AddPage(1, bytes('Page one'));
	ctx.AddPage(1, bytes('Page two'));

	ctx.AddTip(2, bytes('Stats: STR(Strength)#Stats'), 1, bytes(''));
	ctx.AddImgcoord(2, 5, 100);
	ctx.AddPageEx(2, 3, 1, 120, 158, 120, 158, 0);
	ctx.AddPageEx(2, 6, 0, 10, 20, 110, 20, 4);
	ctx.AddPage(2, bytes('Strength'));

	ctx.AddTip(1500, bytes('Tip List'), 1, bytes(''));
	ctx.AddImgcoord(1500, 5, 100);
	ctx.AddPage(1500, bytes('list'));

	ctx.AddTip(3, bytes('Hidden'), 0, bytes(''));
	ctx.AddImgcoord(3, 1, 70);
	ctx.AddPage(3, bytes('hidden'));
	return null;
}

function reset() {
	TipBoxManager.entries = new Map();
	TipBoxManager.results = [];
	TipBoxManager._loading = null;
	TipBoxManager.loaded = false;
	TipBoxManager.paragraphIndex = 0;
	TipBoxManager.currentTipId = 0;
}

describe('TipBoxManager (CTipBoxMgr)', () => {
	beforeAll(() => TextEncoding.setCharset('windows-949'));
	afterAll(() => TextEncoding.setCharset('windows-1252'));

	beforeEach(() => {
		reset();
		files.clear();
		files.set('System/tipbox.lub', new ArrayBuffer(4));
	});

	it('loads the tips tipbox.lub adds, and cleans up after main()', async () => {
		const lua = fakeLua(tipboxLub);
		expect(await TipBoxManager.load(lua)).toBe(true);
		expect([...TipBoxManager.entries.keys()].sort((a, b) => a - b)).toEqual([1, 2, 3, 1500]);

		const first = TipBoxManager.getTip(1);
		expect(first.title).toBe('Tip Box');
		expect(first.randomEligible).toBe(true);
		expect(first.bitmapName).toBe('유저인터페이스\\tipbox\\tip00001');
		expect(first.paragraphs).toEqual(['Page one', 'Page two']);
		// the nine-argument AddPageEx adds no effect
		expect(first.images).toEqual([]);
		expect(first.searchable).toBe(true);

		expect(TipBoxManager.getTip(2).images).toEqual([
			{ kind: 3, blink: 1, fromX: 120, fromY: 158, toX: 120, toY: 158, duration: 0 },
			{ kind: 6, blink: 0, fromX: 10, fromY: 20, toX: 110, toY: 20, duration: 4 }
		]);
		expect(TipBoxManager.getTip(3).randomEligible).toBe(false);

		expect(lua.mounted).toEqual([]);
		expect(lua.ctx.AddTip).toBeUndefined();
	});

	it('tries tipbox.lua before tipbox.lub, and has no tips without either', async () => {
		files.clear();
		expect(await TipBoxManager.load(fakeLua(tipboxLub))).toBe(false);

		reset();
		files.set('System/tipbox.lua', new ArrayBuffer(4));
		const lua = fakeLua(tipboxLub);
		const mounted = [];
		lua.mountFile = name => mounted.push(name);
		await TipBoxManager.load(lua);
		expect(mounted).toEqual(['tipbox.lua']);
	});

	it('has no tips when main() reports an error', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const lua = fakeLua(() => bytes('2st argment is must string'));
		expect(await TipBoxManager.load(lua)).toBe(false);
		console.error.mockRestore();
	});

	it('draws random tips from those below 1000 that may be drawn', async () => {
		await TipBoxManager.load(fakeLua(tipboxLub));
		TipBoxManager.selectRandomTip(undefined, () => 0);
		expect(TipBoxManager.results).toEqual([1, 2]);
		expect(TipBoxManager.currentTipId).toBe(1);
		TipBoxManager.selectRandomTip(undefined, () => 0.99);
		expect(TipBoxManager.currentTipId).toBe(2);
	});

	it('searches titles, case ignored, the part after # included', async () => {
		await TipBoxManager.load(fakeLua(tipboxLub));
		expect(TipBoxManager.search('stats')).toEqual([2]);
		expect(TipBoxManager.search('TIP')).toEqual([1, 1500]);
		// a tip that cannot be drawn at random is not found
		expect(TipBoxManager.search('hidden')).toEqual([]);
		expect(TipBoxManager.hasSearchResults()).toBe(false);
	});

	it('selects a tip on page 1, and keeps the tip for an unknown id', async () => {
		await TipBoxManager.load(fakeLua(tipboxLub));
		TipBoxManager.selectTip(1);
		expect(TipBoxManager.isLastPage()).toBe(false);
		TipBoxManager.paragraphIndex = 1;
		expect(TipBoxManager.isLastPage()).toBe(true);
		TipBoxManager.selectTip(999);
		expect(TipBoxManager.currentTipId).toBe(1);
		expect(TipBoxManager.paragraphIndex).toBe(0);
	});

	it('trims a title at #', () => {
		expect(trimTitle('Help: Command List#/h')).toBe('Help: Command List');
		expect(trimTitle('Tip Box')).toBe('Tip Box');
	});

	it('lays the picture out in its cell, clipped at the area (Sub7ACF50)', async () => {
		await TipBoxManager.load(fakeLua(tipboxLub));
		const size = () => ({ width: 240, height: 320 });

		TipBoxManager.selectTip(1, size);
		expect(TipBoxManager.image).toMatchObject({ kind: TIP_IMAGE.BITMAP, x: 0 + 1, y: 17, clipX: 1, clipY: 0 });
		expect(TipBoxManager.image.path).toBe('유저인터페이스\\tipbox\\tip00001.bmp');

		const tip = TipBoxManager.getTip(1);
		tip.imageCell = 1;
		tip.imageScalePercent = 50;
		TipBoxManager.selectTip(1, () => ({ width: 100, height: 60 }));
		// cell 1 is centred at (40, 17 + 53.33), the bitmap 50x30
		expect(TipBoxManager.image.x).toBeCloseTo(15);
		expect(TipBoxManager.image.y).toBeCloseTo(17 + 320 / 6 - 15);
		expect(TipBoxManager.image.width).toBe(50);
		expect(TipBoxManager.image.scale).toBe(0.5);

		TipBoxManager.selectTip(2, size);
		expect(TipBoxManager.image.kind).toBe(TIP_IMAGE.NONE);
	});

	it('knows the interface folder whatever codepage the names were read in', async () => {
		TextEncoding.setCharset('windows-1252');
		try {
			await TipBoxManager.load(fakeLua(tipboxLub));
			TipBoxManager.selectTip(1, () => ({ width: 240, height: 320 }));
			expect(TipBoxManager.image.kind).toBe(TIP_IMAGE.BITMAP);
			expect(TipBoxManager.image.path).toBe('À¯ÀúÀÎÅÍÆäÀÌ½º\\tipbox\\tip00001.bmp');
		} finally {
			TextEncoding.setCharset('windows-949');
		}
	});

	it("reads text in the player's codepage and file names in the GRF's", async () => {
		TextEncoding.setCharset('windows-1252');
		try {
			const korean = ctx => {
				ctx.AddTip(1, bytes('도움말#Help'), 1, bytes('유저인터페이스\\tipbox\\tip00001'));
				ctx.AddImgcoord(1, 5, 100);
				ctx.AddPage(1, bytes('첫 페이지'));
				return null;
			};
			await TipBoxManager.load(fakeLua(korean), { charset: 'windows-949' });
			const tip = TipBoxManager.getTip(1);
			expect(tip.title).toBe('도움말#Help');
			expect(tip.paragraphs).toEqual(['첫 페이지']);
			expect(TipBoxManager.search('도움말')).toEqual([1]);
			TipBoxManager.selectTip(1, () => ({ width: 240, height: 320 }));
			expect(TipBoxManager.image.path).toBe('À¯ÀúÀÎÅÍÆäÀÌ½º\\tipbox\\tip00001.bmp');
		} finally {
			TextEncoding.setCharset('windows-949');
		}
	});

	it('forgets the tips for another client data, and loads again', async () => {
		await TipBoxManager.load(fakeLua(tipboxLub));
		const generation = TipBoxManager.generation;
		TipBoxManager.reset();
		expect(TipBoxManager.entries.size).toBe(0);
		expect(TipBoxManager.maxTipId).toBe(0);
		expect(TipBoxManager.generation).toBe(generation + 1);
		const other = ctx => {
			ctx.AddTip(9, bytes('Other'), 1, bytes(''));
			ctx.AddPage(9, bytes('other'));
			return null;
		};
		expect(await TipBoxManager.load(fakeLua(other))).toBe(true);
		expect([...TipBoxManager.entries.keys()]).toEqual([9]);
	});
});
