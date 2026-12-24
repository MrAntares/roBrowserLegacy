import { beforeEach, describe, expect, it, vi } from 'vitest';

import Client from 'Core/Client.js';
import {
	applyHatEffectData,
	callHatScript,
	getEffectType,
	getFootprintEffect,
	getFootprintPngAlpha,
	getFootprintPngDuration,
	getFootprintPngFile,
	getFootprintPngScale,
	getFootprintStrFileBottom,
	getFootprintStrFileTop,
	getFootprintStrGap,
	getFootprintStride,
	getFootprintStrScale,
	getFootprintStrTopHeight,
	getHatEffect,
	getHatEffectExtraDoramY,
	getHatEffectID,
	getHatEfPos,
	getHatEfPosX,
	getHatEfResName,
	getIsEffectPair,
	isAdjustPositionWhenShrinkState,
	isAdjustSizeWhenShrinkState,
	isAttachedToHead,
	isEffectHatItem,
	isFootprintStrAdjustAngle,
	isHatEffect,
	isIgnoredRidingState,
	isIgnoredRidingStateIncludeAttachedToHead,
	isRenderBeforeCharacter,
	loadHatEffectInfo,
	resetHatEffectInfo,
	whenHatScriptLoaded
} from 'DB/Effects/HatEffectLoader.js';

describe('HatEffectLoader', () => {
	beforeEach(() => {
		resetHatEffectInfo();
	});

	it('does not queue whenHatScriptLoaded callbacks when no load is pending (e.g. after resetHatEffectInfo)', () => {
		expect(callHatScript('GetHatEfPosX', 'd>l', [5])).toBe(null);

		const ran = [];
		whenHatScriptLoaded(() => ran.push('immediate'));
		expect(ran).toEqual(['immediate']);

		applyHatEffectData({ hatEffectTable: { 5: { hatEffectPosX: 12 } } });
		expect(callHatScript('GetHatEfPosX', 'd>l', [5])).toEqual([12]);

		// Switching to a server with loadLua disabled calls resetHatEffectInfo without loadHatEffectInfo
		resetHatEffectInfo();
		whenHatScriptLoaded(() => ran.push('after-reset'));
		expect(ran).toEqual(['immediate', 'after-reset']);
	});

	it('queues whenHatScriptLoaded only while loadHatEffectInfo is in progress', async () => {
		const loadSpy = vi.spyOn(Client, 'loadFile').mockImplementation((_path, _onLoad, onError) => {
			setTimeout(() => onError(new Error('not found')), 0);
		});
		try {
			const order = [];
			const done = new Promise(resolve => {
				loadHatEffectInfo('lua files/', () => {
					order.push('onEnd');
					resolve();
				});
			});

			whenHatScriptLoaded(() => order.push('waited'));
			expect(order).toEqual([]);

			await done;
			expect(order).toEqual(['waited', 'onEnd']);

			whenHatScriptLoaded(() => order.push('now'));
			expect(order).toEqual(['waited', 'onEnd', 'now']);
		} finally {
			loadSpy.mockRestore();
		}
	});

	it('knows hatEffectTable keys via isHatEffect and exposes raw entries', () => {
		applyHatEffectData({
			hatEffectTable: {
				5: { resourceFileName: 'efst_test\\test.str', hatEffectPos: -4 },
				7: { hatEffectID: 1377 }
			},
			footPrintEffectTable: {
				20: { Type: 3, PngFile_Left: 'foot_l.png', PngFile_Right: 'foot_r.png' }
			}
		});

		expect([isHatEffect(5), isHatEffect(7), isHatEffect(6), isHatEffect(20)]).toEqual([true, true, false, false]);
		expect(getHatEffect(5)).toEqual({ resourceFileName: 'efst_test\\test.str', hatEffectPos: -4 });
		expect(getHatEffect(999)).toBe(null);
		expect(getFootprintEffect(20)).toEqual({ Type: 3, PngFile_Left: 'foot_l.png', PngFile_Right: 'foot_r.png' });
		expect(getFootprintEffect(999)).toBe(null);
	});

	it('returns exact values when present and fail-safe defaults for omitted properties', () => {
		applyHatEffectData({
			hatEffectTable: {
				// Partial entry: only resourceFileName and hatEffectPosX
				1: {
					resourceFileName: 'efst_blossom\\sakura.str',
					hatEffectPosX: 3.5,
					isRenderBeforeCharacter: true
				},
				// Entry with hatEffectPos + isRenderBeforeCharacter + isAttachedHead + doram offset
				2: {
					resourceFileName: 'efst_aura\\aura.str',
					hatEffectPos: -8,
					isRenderBeforeCharacter: true,
					isAttachedHead: true,
					isAdjustSizeWhenShrinkState: true,
					isAdjustPositionWhenShrinkState: true,
					hatEffectExtraDoramY: -5
				},
				// Hat effect ID only
				3: {
					hatEffectID: 1377,
					isIgnoreRiding: true
				},
				// Effect pair
				4: {
					resourceFileName: 'efst_pair\\pair.str',
					hatEffectID: 999,
					isEffectPair: true
				}
			},
			footPrintEffectTable: {
				10: {
					Type: 3,
					PngFile_Left: 'cat_l.png',
					PngFile_Right: 'cat_r.png',
					Scale: 7.5,
					Aplha: 180,
					Duration: 15,
					Stride: 40
				},
				11: {
					Type: 4,
					StrFile_Bottom_Left: 'bot_l.str',
					StrFile_Bottom_Right: 'bot_r.str',
					Scale_Bottom: 0.2,
					Scale_Top: 0.3,
					Height_Top: 12,
					Gap: 4,
					IsAdjustAngle: true
				},
				// Partial footprint entry with all optional props omitted
				12: {},
				// Explicit empty strings suppress top footprint deliberately
				13: {
					Type: 4,
					StrFile_Bottom_Left: 'bot_l.str',
					StrFile_Bottom_Right: 'bot_r.str',
					StrFile_Top_Left: '',
					StrFile_Top_Right: ''
				}
			},
			effectHatItemTable: [5001, 5002]
		});

		// Hat effect #1: hatEffectPos is omitted -> IsRenderBeforeCharacter follows hateffect_f.lua (false)
		expect(getHatEfResName(1)).toBe('efst_blossom\\sakura.str');
		expect(getHatEfPos(1)).toBe(0);
		expect(getHatEfPosX(1)).toBe(3.5);
		expect(getHatEffectID(1)).toBe(-1);
		expect(isRenderBeforeCharacter(1)).toBe(false);
		expect(isAttachedToHead(1)).toBe(false);
		expect(isIgnoredRidingState(1)).toBe(false);
		expect(isIgnoredRidingStateIncludeAttachedToHead(1)).toBe(false);
		expect(isAdjustSizeWhenShrinkState(1)).toBe(false);
		expect(isAdjustPositionWhenShrinkState(1)).toBe(false);
		expect(getIsEffectPair(1)).toBe(false);
		expect(getHatEffectExtraDoramY(1)).toBe(0);
		expect(getEffectType(1)).toBe(0);

		// Hat effect #2
		expect(getHatEfPos(2)).toBe(-8);
		expect(isRenderBeforeCharacter(2)).toBe(true);
		expect(isAttachedToHead(2)).toBe(true);
		expect(isIgnoredRidingStateIncludeAttachedToHead(2)).toBe(true);
		expect(isAdjustSizeWhenShrinkState(2)).toBe(true);
		expect(isAdjustPositionWhenShrinkState(2)).toBe(true);
		expect(getHatEffectExtraDoramY(2)).toBe(-5);

		// Hat effect #3 & #4
		expect(getHatEfResName(3)).toBe('');
		expect(getHatEffectID(3)).toBe(1377);
		expect(isIgnoredRidingState(3)).toBe(true);
		expect(isIgnoredRidingStateIncludeAttachedToHead(3)).toBe(true);
		expect(getEffectType(3)).toBe(1);
		expect(getIsEffectPair(4)).toBe(true);
		expect(getEffectType(4)).toBe(2);

		// Effect hat items
		expect(isEffectHatItem(5001)).toBe(true);
		expect(isEffectHatItem(5002)).toBe(true);
		expect(isEffectHatItem(9999)).toBe(false);

		// PNG footprint #10
		expect(getEffectType(10)).toBe(3);
		expect(getFootprintPngFile(10)).toEqual(['Effect\\cat_l.png', 'Effect\\cat_r.png']);
		expect(getFootprintPngScale(10)).toBe(7.5);
		expect(getFootprintPngAlpha(10)).toBe(180);
		expect(getFootprintPngDuration(10)).toBe(15);
		expect(getFootprintStride(10)).toBe(40);

		// STR footprint #11 (top files omitted -> [undefined, undefined] so renderer reuses bottom files)
		expect(getEffectType(11)).toBe(4);
		expect(getFootprintStrFileBottom(11)).toEqual(['bot_l.str', 'bot_r.str']);
		expect(getFootprintStrFileTop(11)).toEqual([undefined, undefined]);
		expect(callHatScript('GetFootprintStrFileTop', 'd>ss', [11])).toEqual([undefined, undefined]);
		expect(getFootprintStrScale(11)).toEqual([0.2, 0.3]);
		expect(getFootprintStrTopHeight(11)).toBe(12);
		expect(getFootprintStride(11)).toBe(50);
		expect(getFootprintStrGap(11)).toBe(4);
		expect(isFootprintStrAdjustAngle(11)).toBe(true);

		// Explicit empty strings on #13 suppress top files deliberately
		expect(getFootprintStrFileTop(13)).toEqual(['', '']);
		expect(callHatScript('GetFootprintStrFileTop', 'd>ss', [13])).toEqual(['', '']);

		// Empty footprint #12 and completely missing ID #999 -> fail-safe defaults
		for (const id of [12, 999]) {
			expect(getEffectType(id)).toBe(-1);
			expect(getFootprintPngFile(id)).toEqual(['', '']);
			expect(getFootprintPngScale(id)).toBe(5);
			expect(getFootprintPngAlpha(id)).toBe(250);
			expect(getFootprintPngDuration(id)).toBe(10);
			expect(getFootprintStrFileBottom(id)).toEqual(['', '']);
			expect(getFootprintStrFileTop(id)).toEqual([undefined, undefined]);
			expect(getFootprintStrScale(id)).toEqual([0.05, 0.05]);
			expect(getFootprintStrTopHeight(id)).toBe(0);
			expect(getFootprintStride(id)).toBe(50);
			expect(getFootprintStrGap(id)).toBe(2);
			expect(isFootprintStrAdjustAngle(id)).toBe(false);
		}
	});

	it('caches callHatScript result arrays per key and rejects unknown functions', () => {
		applyHatEffectData({ hatEffectTable: { 5: { hatEffectPosX: 12 } } });

		const first = callHatScript('GetHatEfPosX', 'd>l', [5]);
		expect(first).toEqual([12]);
		expect(callHatScript('GetHatEfPosX', 'd>l', [5])).toBe(first);
		expect(Object.isFrozen(first)).toBe(true);

		expect(callHatScript('GetFootprintPngAplha', 'd>d', [999])).toEqual([250]);
		expect(callHatScript('os.exit', 'd>d', [0])).toBe(null);
	});

	it('clears all loaded state on resetHatEffectInfo', () => {
		applyHatEffectData({
			hatEffectTable: { 5: { hatEffectPosX: 12 } },
			footPrintEffectTable: { 10: { Type: 3 } },
			effectHatItemTable: [5001]
		});
		expect(isHatEffect(5)).toBe(true);
		expect(isEffectHatItem(5001)).toBe(true);
		expect(callHatScript('GetHatEfPosX', 'd>l', [5])).toEqual([12]);

		resetHatEffectInfo();
		expect(isHatEffect(5)).toBe(false);
		expect(isEffectHatItem(5001)).toBe(false);
		expect(getHatEffect(5)).toBe(null);
		expect(getFootprintEffect(10)).toBe(null);
		expect(callHatScript('GetHatEfPosX', 'd>l', [5])).toBe(null);
	});
});
