import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import CLua from 'Vendors/wasmoon-lua5.1.js';
import iconv from 'Vendors/iconv-lite.js';
import Client from 'Core/Client.js';
import DB from 'DB/DBManager.js';
import Session from 'Engine/SessionStorage.js';
import EquipmentPropertiesManager, {
	LUA_FILES,
	PROPERTY_FUNCTIONS,
	categoryJob,
	isPetEgg,
	locationIndex,
	locationMask,
	petRelationship
} from 'DB/EquipmentProperties/EquipmentPropertiesManager.js';
import {
	MODE,
	NO_VALUE,
	addProperty,
	addRandomOption,
	buildDefinitions,
	createStore,
	describe as describeProperty,
	describeStore,
	formatNumber,
	removeDuplicateNames
} from 'DB/EquipmentProperties/PropertyModel.js';
import { parseLine, snapHeight } from 'UI/Components/EquipmentProperties/PropertyLine.js';

const WASM_DATA_URI =
	'data:application/wasm;base64,' +
	fs.readFileSync(path.resolve(process.cwd(), 'src/Vendors/liblua5.1.wasm')).toString('base64');

/** A small EquipmentPropertiesOrder in the GRF's shape */
const ORDER = {
	1: {
		name: 'Stat',
		order: {
			1: {
				name: '{sym}{val}#STR',
				func: { 1: 'AddExtParam', 2: 'SubExtParam' },
				val: { 3: 0 },
				cond: { 1: 0, 2: 103 },
				sym: { 1: '+', 2: '-' },
				rndOpt: 3
			},
			8: {
				name: '{sym}{val}#LUK',
				func: { 1: 'AddExtParam', 2: 'SubExtParam' },
				val: { 3: 0 },
				cond: { 1: 0, 2: 108 },
				sym: { 1: '+', 2: '-' }
			}
		}
	},
	3: {
		name: 'Battle',
		order: {
			1: {
				name: '{sym}{val}%#HP drain, {sep}% chance',
				func: { 1: 'AddHPdrain', 2: 'SubHPdrain' },
				val: { 2: 3 },
				sym: { 1: '+', 2: '-' },
				sep: { 1: 'GetNumber' }
			},
			2: {
				name: 'Endure{sym}',
				func: { 1: 'AddNeverknockback', 2: 'SubNeverknockback' },
				val: { 0: 1 },
				sym: { 1: '', 2: ' Clear' },
				uniq1: 'Endure'
			},
			3: {
				name: 'Endure 2{sym}',
				func: { 1: 'AddNeverknockback' },
				val: { 0: 1 },
				sym: { 1: '', 2: ' Clear' },
				uniq1: 'Endure'
			}
		}
	},
	6: {
		name: 'Skill',
		order: {
			5: {
				name: '{val}s#{sym} After Skill Delay of {sep}',
				func: { 1: 'SubSkillDelay', 2: 'AddSkillDelay' },
				val: { 2: 0 },
				sym: { 1: 'Decreased', 2: 'Increased' },
				sep: { 1: 'GetSkillName' },
				valOpt: { 2: 1000, 3: 2 }
			}
		}
	}
};

const NAMES = {
	skillName: id => ({ 5: 'Bash', 19: 'Fire Bolt' })[id] || '',
	skillGroups: new Map([[1004, [19, 5]]]),
	addDamageSkills: new Map()
};

describe('Equipment properties: definitions and lines (PropertyModel)', () => {
	const definitions = buildDefinitions(ORDER);

	it('rewrites the placeholders and keys the functions by their cond arguments', () => {
		const str = definitions.byName.get('AddExtParam arg1:0 arg2:103');
		expect(str.formatText).toBe('{1}{0}#STR');
		expect(definitions.byName.get('SubExtParam arg1:0 arg2:103')).toBe(str);
		expect(definitions.byRandomOption.get(3)).toBe(str);

		const delay = definitions.byName.get('SubSkillDelay');
		expect(delay.formatText).toBe('{0}s#{2} After Skill Delay of {1}');
		expect(delay.separator).toBe('GetSkillName');
		expect(delay.formatOptions).toEqual({ 2: 1000, 3: 2 });

		expect(definitions.byName.get('AddNeverknockback').formatText).toBe('Endure 2{0}');
	});

	it('signs by the first function and sums: a negative total is red with its label', () => {
		const store = createStore();
		addProperty(definitions.byName, store, 'AddExtParam arg1:0 arg2:103', 'AddExtParam', -1, 3, -1);
		addProperty(definitions.byName, store, 'AddExtParam arg1:0 arg2:103', 'AddExtParam', -1, 3, -1);
		addProperty(definitions.byName, store, 'SubExtParam arg1:0 arg2:103', 'SubExtParam', -1, 8, -1);
		expect(describeStore(store, 0, NAMES)).toEqual(['{~}-2#STR']);
		// a call with no definition is dropped
		addProperty(definitions.byName, store, 'AddExtParam arg1:0 arg2:999', 'AddExtParam', -1, 5, -1);
		expect(store.size).toBe(1);
	});

	it('adds drain chance and percentage into one entry (SUM_INDEX_AND_VALUE)', () => {
		const store = createStore();
		addProperty(definitions.byName, store, 'AddHPdrain', 'AddHPdrain', 2, 5, -1);
		addProperty(definitions.byName, store, 'AddHPdrain', 'AddHPdrain', 3, 1, -1);
		expect(describeStore(store, 3, NAMES)).toEqual(['+6%#HP drain, 5% chance']);
		expect(MODE.SUM_INDEX_AND_VALUE).toBe(3);
	});

	it('keeps the first property of a unique group', () => {
		const store = createStore();
		addProperty(definitions.byName, store, 'AddNeverknockback', 'AddNeverknockback', -1, NO_VALUE, -1);
		expect(describeStore(store, 0, NAMES)).toEqual(['Endure 2']);
		const second = createStore();
		addProperty(
			buildDefinitions({ 3: { order: { 2: ORDER[3].order[2] } } }).byName,
			second,
			'AddNeverknockback',
			'AddNeverknockback',
			-1,
			1,
			-1
		);
		for (const property of second.values()) {
			store.set(property.definition, property);
		}
		removeDuplicateNames(store);
		expect(describeStore(store, 0, NAMES)).toEqual(['Endure']);
	});

	it('divides, floors to the decimals and hides what rounds to 0', () => {
		const delay = definitions.byName.get('SubSkillDelay');
		expect(formatNumber(delay, 500)).toEqual({ number: '0.50', labelIndex: 0 });
		expect(formatNumber(delay, -1250)).toEqual({ number: '1.25', labelIndex: 1 });
		expect(formatNumber(delay, 4)).toBeNull();
	});

	it('names the skills of 2-D lines, highest index first', () => {
		const store = createStore();
		addProperty(definitions.byName, store, 'SubSkillDelay', 'SubSkillDelay', 5, 500, -1);
		addProperty(definitions.byName, store, 'SubSkillDelay', 'SubSkillDelay', 19, 1000, -1);
		addProperty(definitions.byName, store, 'AddSkillDelay', 'AddSkillDelay', 77, 1000, -1);
		const [property] = store.values();
		expect(describeProperty(property, NAMES).split('\n')).toEqual([
			'1.00s#Decreased After Skill Delay of Fire Bolt',
			'0.50s#Decreased After Skill Delay of Bash'
		]);
	});

	it('shows a random option as its raw number', () => {
		const store = createStore();
		addRandomOption(definitions.byRandomOption, store, { id: 3, value: 4, parameter: 0 });
		addRandomOption(definitions.byRandomOption, store, { id: 99, value: 4, parameter: 0 });
		expect(describeStore(store, 0, NAMES)).toEqual(['+4#STR']);
	});
});

describe('Equipment properties window helpers', () => {
	it('splits a line into the number and the text (BindLine)', () => {
		expect(parseLine('+5#LUK')).toEqual({ label: '+5', value: 'LUK', special: false });
		expect(parseLine('{~}-2#STR')).toEqual({ label: '-2', value: 'STR', special: true });
		expect(parseLine('Endure')).toEqual({ label: '', value: 'Endure', special: false });
	});

	it('resizes in rows of 18 between 308 and 470', () => {
		expect(snapHeight(100)).toBe(308);
		expect(snapHeight(330)).toBe(326);
		expect(snapHeight(900)).toBe(470);
	});

	it('maps wear masks to the client location indexes and back', () => {
		expect(locationIndex(0x22)).toBe(4);
		expect(locationIndex(0x301)).toBe(1);
		expect(locationIndex(0x300)).toBe(10);
		expect(locationIndex(0x8000)).toBe(0);
		expect(locationMask(3)).toBe(0x20);
		expect(locationMask(33)).toBe(0x80000);
	});

	it('reads pets and jobs as the getters do', () => {
		expect([100, 101, 250, 750, 900, 901].map(petRelationship)).toEqual([0, 1, 1, 2, 3, 4]);
		expect(isPetEgg(9001)).toBe(true);
		expect(isPetEgg(9500)).toBe(false);
		// Rune Knight: first class Swordman, class line Knight
		expect(categoryJob(1, 4060)).toBe(1);
		expect(categoryJob(2, 4060)).toBe(7);
		expect(categoryJob(9, 4060)).toBe(0);
	});

	it('registers the client property functions', () => {
		expect(PROPERTY_FUNCTIONS).toHaveLength(107);
		expect(new Set(PROPERTY_FUNCTIONS.map(f => f[0])).size).toBe(107);
	});
});

/** The four files, in Lua source */
const LUA = {
	'EquipmentProperties.lub': `
Item = {
	[1201] = { Type = "Mweapon", Stat = {0,1,17,0,0,0,0,0,0,0,1,0,0,0,0,0,0},
		OnStartEquip = function() AddExtParam(0, 108, GetRefineLevel(GetLocation())) end },
	[2103] = { Type = "armor", Stat = {20,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0} },
	[4001] = { Type = "card", Combiitem = {2000000001},
		OnStartEquip = function() AddExtParam(0, 108, 2) AddExtParam(0, 51, 10) end },
	[4197] = { Type = "card", Combiitem = {2000000001}, OnStartEquip = function() SubExtParam(0, 103, 3) end },
	[9001] = { Type = "special", OnStartPretendEquip = true,
		OnStartEquip = function() if GetPetRelationship() == 4 then AddExtParam(0, 108, 3) end end },
	[2220] = { Type = "armor", Stat = {0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0}, OnStartPretendEquip = true,
		OnStartEquip = function() AddExtParam(0, 103, GetEquipWeaponLv(4) * 10) end },
	[77] = { OnStartEquip = function() AddExtParam(0, 108, get(263) * 10 + get(264)) end },
	[2221] = { Type = "armor", Stat = {0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0},
		OnStartEquip = function() if GetMapName() == "prontera" then AddExtParam(0, 51, 10) end end },
}
Combiitem = { [2000000001] = { Item = {4197, 4001}, OnStartEquip = function() AddExtParam(0, 50, 18) end } }
SkillGroup = { [1004] = {19, 5} }
GradeBonus = { NORMAL_WEAPON = { GRADE_MAGIC = { REFINING_WEAPON_ATK_MULTIPLE = 1, REFINING_WEAPON_MATK_MULTIPLE = 1 } } }
RefiningBonus = { WEAPON_ATK = { [1] = {2,4,6,8,10,12,14} }, ARMOR_DEF = { [1] = {1,2,3} } }
`,
	'EnumVar.lub': `EnumVAR = { VAR_ATTPOWER = {17, 41}, VAR_ITEMDEFPOWER = {20, 45}, VAR_ATTMPOWER = {19, 200},
	VAR_STRAMOUNT = {3, 103}, VAR_LUKAMOUNT = {8, 108} }`,
	'AddRandomOptionNameTable.lub': 'NameTable_VAR = {}',
	'EquipmentPropertiesOrder.lub': `
local function ext(id) return { [1] = 0, [2] = id } end
local inc = {"AddExtParam", "SubExtParam"}
local sign = {"+", "-"}
EquipmentPropertiesOrder = {
	[1] = { name = "Stat", order = {
		[1] = { name = "{sym}{val}#STR", func = inc, val = {[3] = 0}, cond = ext(103), sym = sign, rndOpt = 3 },
		[8] = { name = "{sym}{val}#LUK", func = inc, val = {[3] = 0}, cond = ext(108), sym = sign },
	} },
	[2] = { name = "Ability", order = {
		[1] = { name = "{sym}{val}#ATK", func = inc, val = {[3] = 0}, cond = ext(41), sym = sign },
		[2] = { name = "{sym}{val}#MATK", func = inc, val = {[3] = 0}, cond = ext(200), sym = sign },
		[3] = { name = "{sym}{val}#DEF", func = inc, val = {[3] = 0}, cond = ext(45), sym = sign },
		[4] = { name = "{sym}{val}#FLEE", func = inc, val = {[3] = 0}, cond = ext(50), sym = sign },
		[5] = { name = "{sym}{val}#Perfect Dodge", func = inc, val = {[3] = 0}, cond = ext(51), sym = sign,
			valOpt = {[2] = 10} },
	} },
}
`
};

function serveFiles(files) {
	Client.loadFile = (filePath, onload, onerror) => {
		const name = filePath.split('/').pop();
		if (name in files) {
			onload(new Uint8Array(Buffer.from(files[name], 'latin1')));
		} else {
			onerror();
		}
	};
}

const KNIFE = {
	index: 6,
	ITID: 1201,
	RefiningLevel: 7,
	enchantgrade: 1,
	slot: { card1: 4001, card2: 4197, card3: 0, card4: 0 }
};
const BUCKLER = {
	index: 7,
	ITID: 2103,
	RefiningLevel: 2,
	slot: { card1: 0, card2: 0, card3: 0, card4: 0 },
	Options: { 1: { index: 3, value: 5, param: 0 } }
};

describe('EquipmentPropertiesManager (CEquipmentPropertiesMgr)', () => {
	let originalLoadFile;
	let originalLookups;
	let vm;

	beforeEach(async () => {
		originalLoadFile = Client.loadFile;
		originalLookups = EquipmentPropertiesManager.lookups;
		EquipmentPropertiesManager.lookups = { ...originalLookups };
		EquipmentPropertiesManager.reset();
		vm = await CLua.Lua.create({ customWasmUri: WASM_DATA_URI });
	});

	afterEach(() => {
		Client.loadFile = originalLoadFile;
		EquipmentPropertiesManager.lookups = originalLookups;
		EquipmentPropertiesManager.reset();
		try {
			vm.global.close();
		} catch (_error) {
			// already closed
		}
	});

	it('loads the four files in the client order', () => {
		expect(LUA_FILES.map(file => file.split('/').pop())).toEqual(Object.keys(LUA));
	});

	it('is unavailable without the files', async () => {
		serveFiles({});
		expect(await EquipmentPropertiesManager.load({ vm })).toBe(false);
		expect(EquipmentPropertiesManager.available).toBe(false);
	});

	it('adds up stats, refine, grade, cards, options and combos', async () => {
		serveFiles(LUA);
		// equipped before the Lua is in: replayed on load
		EquipmentPropertiesManager.equip(KNIFE, 0x2);
		EquipmentPropertiesManager.equip(BUCKLER, 0x20);
		expect(await EquipmentPropertiesManager.load({ vm })).toBe(true);

		expect(EquipmentPropertiesManager.getDescriptions(0)).toEqual([
			'+2#STR', // option +5, card -3
			'+9#LUK', // refine 7 read by the knife's script, card +2
			'+32#ATK', // 17, refine 14 * (1 + 1/10)
			'+15#MATK',
			'+22#DEF', // 20, refine 2
			'+18#FLEE', // the 4197 + 4001 combo
			'+1#Perfect Dodge'
		]);
		expect(EquipmentPropertiesManager.getDescriptions(2)).toHaveLength(5);

		EquipmentPropertiesManager.unequip(KNIFE.index, 0x2);
		expect(EquipmentPropertiesManager.getDescriptions(0)).toEqual(['+5#STR', '+22#DEF']);
	});

	it("runs no card scripts for a forged weapon's maker data", async () => {
		serveFiles(LUA);
		expect(await EquipmentPropertiesManager.load({ vm })).toBe(true);
		// card1 0x00ff: card3 and card4 hold the forger's character id, here 4001
		EquipmentPropertiesManager.equip({ ...KNIFE, slot: { card1: 0x00ff, card2: 0, card3: 4001, card4: 0 } }, 0x2);
		const lines = EquipmentPropertiesManager.getDescriptions(0);
		expect(lines).toContain('+7#LUK'); // the knife's own refine script only
		expect(lines).not.toContain('+9#LUK');
	});

	it('runs the hatched pet egg with its intimacy', async () => {
		serveFiles(LUA);
		expect(await EquipmentPropertiesManager.load({ vm })).toBe(true);
		Session.pet = { friendly: 950 };
		EquipmentPropertiesManager.setPetEgg(9001);
		expect(EquipmentPropertiesManager.getDescriptions(1)).toEqual(['+3#LUK']);

		Session.pet.friendly = 500;
		EquipmentPropertiesManager.onPetIntimacy(500);
		expect(EquipmentPropertiesManager.getDescriptions(1)).toEqual([]);

		EquipmentPropertiesManager.setPetEgg(0);
		expect(EquipmentPropertiesManager.getDescriptions(0)).toEqual([]);
	});

	it("runs the equipped rune set's script with its slots and grade", async () => {
		serveFiles(LUA);
		// equipped before the Lua is in: replayed on load
		EquipmentPropertiesManager.setRuneSet(77, 2, 3);
		expect(await EquipmentPropertiesManager.load({ vm })).toBe(true);
		expect(EquipmentPropertiesManager.getDescriptions(1)).toEqual(['+23#LUK']);

		// a grade up alone does not run it again (ReceiveRuneGradeResult refreshes on a slot change)
		EquipmentPropertiesManager.setRuneSet(77, 2, 4);
		expect(EquipmentPropertiesManager.getDescriptions(1)).toEqual(['+23#LUK']);
		EquipmentPropertiesManager.setRuneSet(77, 3, 4, true);
		expect(EquipmentPropertiesManager.getDescriptions(1)).toEqual(['+34#LUK']);

		EquipmentPropertiesManager.setRuneSet(0, 0, 0);
		expect(EquipmentPropertiesManager.getDescriptions(1)).toEqual([]);
	});

	/** The order file with the STR line's text in a client codepage */
	function localizedOrder(text, charpage) {
		const bytes = iconv.encode(text, charpage).toString('latin1');
		return { ...LUA, 'EquipmentPropertiesOrder.lub': LUA['EquipmentPropertiesOrder.lub'].replace('#STR', bytes) };
	}

	it('decodes the Lua text with the client codepage (Windows-949)', async () => {
		serveFiles(localizedOrder('#힘 증가', 'windows-949'));
		EquipmentPropertiesManager.lookups.charpage = () => 'windows-949';
		EquipmentPropertiesManager.equip(BUCKLER, 0x20);
		expect(await EquipmentPropertiesManager.load({ vm })).toBe(true);
		expect(EquipmentPropertiesManager.getDescriptions(1)).toEqual(['+5#힘 증가']);
	});

	it('keeps multibyte characters whose second byte is a backslash (Windows-932)', async () => {
		// 表 is 0x95 0x5c, written as escapes in this Lua source
		serveFiles({
			...LUA,
			'EquipmentPropertiesOrder.lub': LUA['EquipmentPropertiesOrder.lub'].replace('#STR', '#\\149\\92')
		});
		EquipmentPropertiesManager.lookups.charpage = () => 'windows-932';
		EquipmentPropertiesManager.equip(BUCKLER, 0x20);
		expect(await EquipmentPropertiesManager.load({ vm })).toBe(true);
		expect(EquipmentPropertiesManager.getDescriptions(1)).toEqual(['+5#表']);
	});

	it('loads on a UTF-16 server: the JSON itself is read without the codepage', async () => {
		serveFiles(LUA);
		EquipmentPropertiesManager.lookups.charpage = () => 'utf-16le';
		EquipmentPropertiesManager.equip(BUCKLER, 0x20);
		expect(await EquipmentPropertiesManager.load({ vm })).toBe(true);
		expect(EquipmentPropertiesManager.getDescriptions(1)).toEqual(['+5#STR']);
	});

	it('gives the scripts the map name without its extension', async () => {
		serveFiles(LUA);
		EquipmentPropertiesManager.lookups.mapName = () => 'prontera.gat';
		EquipmentPropertiesManager.equip({ index: 9, ITID: 2221, slot: {} }, 0x10);
		expect(await EquipmentPropertiesManager.load({ vm })).toBe(true);
		expect(EquipmentPropertiesManager.getDescriptions(2)).toEqual(['+1#Perfect Dodge']);
	});

	it('runs a script reading another slot with every item in, whatever the equip order', async () => {
		const weapon = { index: 8, ITID: 1201, RefiningLevel: 0, slot: {} };
		const armor = { index: 9, ITID: 2220, slot: {} };
		for (const order of [
			[armor, weapon],
			[weapon, armor]
		]) {
			EquipmentPropertiesManager.reset();
			const lua = await CLua.Lua.create({ customWasmUri: WASM_DATA_URI });
			serveFiles(LUA);
			for (const item of order) {
				EquipmentPropertiesManager.equip(item, item === weapon ? 0x2 : 0x10);
			}
			expect(await EquipmentPropertiesManager.load({ vm: lua })).toBe(true);
			expect(EquipmentPropertiesManager.getDescriptions(1)).toEqual(['+10#STR']);
			lua.global.close();
		}
	});

	it('runs the scripts again when a stat update repeats the raised value', async () => {
		serveFiles(LUA);
		expect(await EquipmentPropertiesManager.load({ vm })).toBe(true);
		const refresh = vi.spyOn(EquipmentPropertiesManager, 'refreshPretend');
		EquipmentPropertiesManager.setStat(0, 5, false, false); // ZC_STATUS_CHANGE_ACK
		expect(refresh).not.toHaveBeenCalled();
		EquipmentPropertiesManager.setStat(0, 5, false, true); // ZC_COUPLESTATUS, same value
		expect(refresh).toHaveBeenCalledTimes(1);
		expect(EquipmentPropertiesManager.stats[0]).toBe(5);
		refresh.mockRestore();
	});

	it('loads the Lua again after a server switch brings other client data', async () => {
		const generation = DB.generation;
		try {
			serveFiles(LUA);
			EquipmentPropertiesManager.equip(BUCKLER, 0x20);
			expect(await EquipmentPropertiesManager.load({ vm })).toBe(true);
			expect(EquipmentPropertiesManager.getDescriptions(1)).toEqual(['+5#STR']);

			// a client without the files
			DB.generation++;
			serveFiles({});
			expect(EquipmentPropertiesManager.isAvailable()).toBe(true);
			expect(EquipmentPropertiesManager.getDescriptions(1)).toEqual([]);
			expect(vm.global.isClosed()).toBe(true);
			expect(await EquipmentPropertiesManager.load()).toBe(false);
			expect(EquipmentPropertiesManager.isAvailable()).toBe(false);

			// and back to one with them, in other words
			DB.generation++;
			expect(EquipmentPropertiesManager.isAvailable()).toBe(true);
			serveFiles(localizedOrder('#Strength', 'windows-1252'));
			const lua = await CLua.Lua.create({ customWasmUri: WASM_DATA_URI });
			expect(await EquipmentPropertiesManager.load({ vm: lua })).toBe(true);
			expect(EquipmentPropertiesManager.getDescriptions(1)).toEqual(['+5#Strength']);
			lua.global.close();
		} finally {
			DB.generation = generation;
		}
	});
});
