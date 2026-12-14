import { describe, it, expect } from 'vitest';

import DB from 'DB/DBManager.js';

// Client AM_MAKE_CART / AM_MAKE_BIRD / AM_MAKE_WOLF with SpawnMsgEffect: a baby job's companion
// pairs a sprite with its own action file.
const EFFECT = 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/';
const MONSTER = 'data/sprite/\xb8\xf3\xbd\xba\xc5\xcd/';
const BABY = '\xba\xa3\xc0\xcc\xba\xf1';
const CART = '\xbc\xd5\xbc\xf6\xb7\xb9';
const MINI = '_\xb9\xcc\xb4\xcf';

describe('baby companions', () => {
	it('keeps the adult cart for adults', () => {
		expect(DB.getBodyPath('CART_1')).toBe(EFFECT + CART);
		expect(DB.getBodyActPath('CART_1')).toBe(EFFECT + CART);
	});

	it('gives rows 0-5 the adult sprite and a baby action', () => {
		expect(DB.getBodyPath('CART_1_BABY')).toBe(EFFECT + CART);
		expect(DB.getBodyActPath('CART_1_BABY')).toBe(EFFECT + BABY + CART);
		expect(DB.getBodyActPath('CART_3_BABY')).toBe(EFFECT + BABY + CART + '2');
		expect(DB.getBodyPath('CART_0_BABY')).toBe(EFFECT + '\xbd\xb4\xb3\xeb' + CART);
		expect(DB.getBodyActPath('CART_0_BABY')).toBe(EFFECT + BABY + '\xbd\xb4\xb3\xeb' + CART);
	});

	it('gives rows 6-13 baby sprite and action', () => {
		expect(DB.getBodyPath('CART_6_BABY')).toBe(EFFECT + CART + '5' + BABY);
		expect(DB.getBodyActPath('CART_6_BABY')).toBe(EFFECT + CART + '5' + BABY);
		expect(DB.getBodyPath('CART_13_BABY')).toBe(EFFECT + '\xb8\xb6\xb5\xb5\xc4\xab\xc6\xae' + MINI);
		expect(DB.getBodyActPath('CART_13_BABY')).toBe(EFFECT + '\xb8\xb6\xb5\xb5\xc4\xab\xc6\xae' + MINI);
	});

	it('pairs the baby falcon and warg sprites with baby actions', () => {
		expect(DB.getBodyPath('4034_FALCON')).toBe(EFFECT + '\xb8\xc5');
		expect(DB.getBodyActPath('4034_FALCON')).toBe(EFFECT + BABY + '\xb8\xc5');
		expect(DB.getBodyPath('4098_WUG')).toBe(MONSTER + '\xbf\xf6\xb1\xd7');
		expect(DB.getBodyActPath('4098_WUG')).toBe(MONSTER + BABY + '\xbf\xf6\xb1\xd7');
		expect(DB.getBodyActPath('4056_WUG')).toBe(MONSTER + '\xbf\xf6\xb1\xd7');
	});

	it('gives the Gangsi, Death Knight and Collector their birds', () => {
		expect(DB.getBodyPath('4050_FALCON')).toBe(MONSTER + 'demon_pungus');
		expect(DB.getBodyPath('4051_FALCON')).toBe(MONSTER + 'explosion');
		expect(DB.getBodyPath('4052_FALCON')).toBe(MONSTER + 'lude');
	});
});
