import { describe, expect, it, vi } from 'vitest';

vi.mock('Core/Client.js', () => ({ default: { loadFile: () => null } }));

const { madogearArmorPath, madogearShadowSize, isBodyToDraw, shapeShiftPalPath } = await import(
	'Renderer/Entity/EntityView.js'
);
const { graphemes } = await import('Renderer/Entity/EntityDisplay.js');
const { clientBodyPalette } = await import('DB/Jobs/ClientBodyPalette.js');
const { robePlacement } = await import('Renderer/Entity/EntityRender.js');

const BODY = 'data/sprite/\xc0\xce\xb0\xa3\xc1\xb7/\xb8\xf6\xc5\xeb/\xb3\xb2/';

describe("the Mado armour's body (CPlayer::LoadEquip)", () => {
	it("swaps the Meister's MEISTER_MADOGEAR1 for MEISTER_MADOGEAR2", () => {
		expect(madogearArmorPath(BODY + 'meister_madogear1_\xb3\xb2')).toBe(BODY + 'meister_madogear2_\xb3\xb2');
	});

	it("swaps the Mechanic's 마도기어_ for 마도아머_", () => {
		expect(madogearArmorPath(BODY + '\xb8\xb6\xb5\xb5\xb1\xe2\xbe\xee_\xb3\xb2')).toBe(
			BODY + '\xb8\xb6\xb5\xb5\xbe\xc6\xb8\xd3_\xb3\xb2'
		);
	});

	it('leaves any other body', () => {
		expect(madogearArmorPath(BODY + 'knight_\xb3\xb2')).toBe(BODY + 'knight_\xb3\xb2');
	});
});

describe("the Mado armour's palette (EquipmentResourceMgr::GetBodyPalName)", () => {
	const PAL = 'data/palette/\xb8\xf6/';

	it("swaps the Mechanic's 미케닉_마도기어_ palette for 미케닉_마도아머_", () => {
		expect(madogearArmorPath(PAL + '\xb9\xcc\xc4\xc9\xb4\xd0_\xb8\xb6\xb5\xb5\xb1\xe2\xbe\xee_\xb3\xb2_3.pal')).toBe(
			PAL + '\xb9\xcc\xc4\xc9\xb4\xd0_\xb8\xb6\xb5\xb5\xbe\xc6\xb8\xd3_\xb3\xb2_3.pal'
		);
	});

	it("swaps the Meister's MEISTER_MADOGEAR1 palette, in either case", () => {
		expect(madogearArmorPath(PAL + 'meister_madogear1_\xb3\xb2_3.pal')).toBe(PAL + 'meister_madogear2_\xb3\xb2_3.pal');
		expect(madogearArmorPath(PAL + 'MEISTER_MADOGEAR1_\xb3\xb2_3.pal')).toBe(PAL + 'meister_madogear2_\xb3\xb2_3.pal');
	});

	it('leaves the folder alone', () => {
		const dir = 'data/palette/\xb8\xb6\xb5\xb5\xb1\xe2\xbe\xee_/';
		expect(madogearArmorPath(dir + 'knight_\xb3\xb2_3.pal')).toBe(dir + 'knight_\xb3\xb2_3.pal');
	});
});

describe("the Mado armour's shadow (CPc::SetSprJob)", () => {
	it('is 1.5 for the Mechanic and Meister armour, 1.12 for the baby', () => {
		expect(madogearShadowSize(4086, 2, 2)).toBe(1.5);
		expect(madogearShadowSize(4087, 2, 2)).toBe(1.5);
		expect(madogearShadowSize(4279, 2, 2)).toBe(1.5);
		expect(madogearShadowSize(4112, 2, 2)).toBe(1.12);
	});

	it("keeps the lua's size for the regular Madogear and other jobs", () => {
		expect(madogearShadowSize(4279, 1, 2)).toBe(2);
		expect(madogearShadowSize(4279, 0, 2)).toBe(2);
		expect(madogearShadowSize(4253, 2, 1)).toBe(1);
	});
});

describe('nameplate text', () => {
	it('keeps a Thai letter with its vowel and tone marks', () => {
		// ก + ◌ี + ◌่ : one cluster, then ม
		expect(graphemes('\u0e01\u0e35\u0e48\u0e21')).toEqual(['\u0e01\u0e35\u0e48', '\u0e21']);
	});

	it('cuts plain text into its letters', () => {
		expect(graphemes('abc')).toEqual(['a', 'b', 'c']);
	});
});

describe('a helm robe (TB_Layer_Priority.IsHelmRobe)', () => {
	const ACTION = { DIE: 8 };
	it('is drawn in the headgear slot, not hidden', () => {
		expect(robePlacement({ robe: 9, _robeIsHelm: true, action: 0, ACTION }, 0)).toBe('helm');
	});

	it('is not drawn on a dead actor', () => {
		expect(robePlacement({ robe: 9, _robeIsHelm: true, action: 8, ACTION }, 0)).toBe('none');
	});
});

describe('the body loaded for a form on a cash mount (CPc::LoadEquip)', () => {
	const WEREWOLF = 4356;
	const DRUID_RIDING = 4358;
	it("keeps the mount's body while the effective job is the form", () => {
		expect(isBodyToDraw(DRUID_RIDING, WEREWOLF, DRUID_RIDING)).toBe(true);
	});

	it('drops a body that is neither the effective job nor the mount', () => {
		expect(isBodyToDraw(DRUID_RIDING, WEREWOLF, 0)).toBe(false);
		expect(isBodyToDraw(4351, WEREWOLF, DRUID_RIDING)).toBe(false);
		expect(isBodyToDraw(WEREWOLF, WEREWOLF, 0)).toBe(true);
	});
});

// CPc::SetBodyPaletteName and ShapeShiftName: palette/몸/<form>_<n>.pal, mounted or not
describe("a Druid form's palette", () => {
	const DIR = 'data/palette/\xb8\xf6/';
	const [KARNOS, ALITEA, WEREWOLF, WERERAPTOR, DRUID] = [4353, 4355, 4356, 4357, 4351];
	it("names the form's palette for the rider's job, without the sex", () => {
		expect(shapeShiftPalPath(WEREWOLF, DRUID, 2)).toBe(DIR + 'WEREWOLF_2.pal');
		expect(shapeShiftPalPath(WEREWOLF, KARNOS, 2)).toBe(DIR + 'WEREWOLF2_2.pal');
		expect(shapeShiftPalPath(WERERAPTOR, ALITEA, 5)).toBe(DIR + 'WERERAPTOR3_5.pal');
	});

	it('keeps the form\'s own colours for palette 0, and is not used outside a form', () => {
		expect(shapeShiftPalPath(WEREWOLF, DRUID, 0)).toBeNull();
		expect(shapeShiftPalPath(null, DRUID, 2)).toBeUndefined();
	});

	it("reads the value as the rider's job does first: 0 and 1 are the form's own colours", () => {
		for (const sent of [0, 1]) {
			expect(shapeShiftPalPath(WEREWOLF, DRUID, clientBodyPalette(DRUID, sent, null))).toBeNull();
		}
		expect(shapeShiftPalPath(WEREWOLF, DRUID, clientBodyPalette(DRUID, 2, null))).toBe(DIR + 'WEREWOLF_2.pal');
	});
});
