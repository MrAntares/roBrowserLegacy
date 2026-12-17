import fs from 'fs';
import path from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const files = {};
vi.mock('Core/Client.js', () => ({
	default: {
		loadFile: (name, onload, onerror) => (name in files ? onload(files[name]) : onerror())
	}
}));

import CLua from 'Vendors/wasmoon-lua5.1.js';
import MonsterSizeEffect from 'DB/Monsters/MonsterSizeEffect.js';

const WASM =
	'data:application/wasm;base64,' +
	fs.readFileSync(path.resolve(process.cwd(), 'src/Vendors/liblua5.1.wasm')).toString('base64');

const vm = () => CLua.Lua.create({ customWasmUri: WASM });

/** the shape of the client's file: tables walked by main(), which answers (ok, message) */
const SCRIPT = `
local items = { {1039, 1}, {1136, 1.5}, {2605, 1.2}, {3626, 2}, {1136, 3} }
local effects = { {1039, 678}, {1039, 679}, {1039, 680}, {1136, 1048}, {1136, 418}, {3626, -1}, {1002, 300} }
function main()
	for _, v in ipairs(items) do
		local ok, msg = AddItem(v[1], v[2])
		if not ok then return false, msg end
	end
	for _, v in ipairs(effects) do
		local ok, msg = AddEffect(v[1], v[2])
		if not ok then return false, msg end
	end
	return true, 'good'
end
`;

function fakeEffects() {
	const running = new Set();
	return {
		spammed: [],
		removed: [],
		has(aid, id) {
			return running.has(aid + ':' + id);
		},
		spam(init) {
			this.spammed.push(init.effectId);
			running.add(init.ownerAID + ':' + init.effectId);
		},
		remove(effect, aid, id) {
			this.removed.push(id);
			running.delete(aid + ':' + id);
		}
	};
}

describe('Champion monsters (CChampionMonsterMgr, monster_size_effect_new.lub)', () => {
	beforeEach(() => {
		for (const name in files) {
			delete files[name];
		}
		MonsterSizeEffect.reset();
	});

	it('changes nothing without the file', async () => {
		expect(await MonsterSizeEffect.load(await vm())).toBe(false);
		expect(MonsterSizeEffect.isChampion(1039)).toBe(false);
		expect(MonsterSizeEffect.getSize(1136)).toBe(0);
		expect(MonsterSizeEffect.getEffects(1039)).toEqual([]);
	});

	it('runs the file as the client does: AddItem, AddEffect, then main()', async () => {
		files['System/monster_size_effect_new.lub'] = new TextEncoder().encode(SCRIPT);
		expect(await MonsterSizeEffect.load(await vm())).toBe(true);
		expect(MonsterSizeEffect.isChampion(1039)).toBe(true);
		expect(MonsterSizeEffect.getSize(1039)).toBe(1);
		// std::map::insert keeps the first size of a job
		expect(MonsterSizeEffect.getSize(1136)).toBe(1.5);
		// stored as a float, as lcData::m_value
		expect(MonsterSizeEffect.getSize(2605)).toBe(Math.fround(1.2));
		expect(MonsterSizeEffect.getEffects(1039)).toEqual([678, 679, 680]);
		expect(MonsterSizeEffect.getEffects(1136)).toEqual([1048, 418]);
		// AddEffect for a job without a size is dropped
		expect(MonsterSizeEffect.isChampion(1002)).toBe(false);
		expect(MonsterSizeEffect.getEffects(1002)).toEqual([]);
	});

	it('falls back to the older monster_size_effect.lub', async () => {
		files['System/monster_size_effect.lub'] = new TextEncoder().encode(SCRIPT);
		expect(await MonsterSizeEffect.load(await vm())).toBe(true);
		expect(MonsterSizeEffect.getSize(3626)).toBe(2);
	});

	it('reads the SystemEN table with the English Translation Project', async () => {
		files['SystemEN/monster_size_effect.lub'] = new TextEncoder().encode(SCRIPT);
		expect(await MonsterSizeEffect.load(await vm())).toBe(false);
		expect(await MonsterSizeEffect.load(await vm(), MonsterSizeEffect.getFiles(true))).toBe(true);
		expect(MonsterSizeEffect.getSize(3626)).toBe(2);
		expect(MonsterSizeEffect.getFiles(true).indexOf('SystemEN/monster_size_effect.lub')).toBeLessThan(
			MonsterSizeEffect.getFiles(true).indexOf('System/monster_size_effect.lub')
		);
	});

	it('takes a dead champion\'s effects off with it', async () => {
		files['System/monster_size_effect_new.lub'] = new TextEncoder().encode(SCRIPT);
		await MonsterSizeEffect.load(await vm());
		const effects = fakeEffects();
		MonsterSizeEffect.removeEffects(1039, 7, effects);
		expect(effects.removed).toEqual([678, 679, 680]);
		MonsterSizeEffect.removeEffects(1002, 8, effects);
		expect(effects.removed).toEqual([678, 679, 680]);
	});

	it('starts the missing effects while shown and deletes them while hidden (ApplyEffects)', async () => {
		files['System/monster_size_effect_new.lub'] = new TextEncoder().encode(SCRIPT);
		await MonsterSizeEffect.load(await vm());
		const effects = fakeEffects();
		const baphomet = { GID: 7, position: [0, 0, 0] };

		MonsterSizeEffect.applyEffects(1039, baphomet, effects, true);
		expect(effects.spammed).toEqual([678, 679, 680]);
		// running already: not started again
		MonsterSizeEffect.applyEffects(1039, baphomet, effects, true);
		expect(effects.spammed).toEqual([678, 679, 680]);
		// hidden or cloaked: deleted, back when shown
		MonsterSizeEffect.applyEffects(1039, baphomet, effects, false);
		expect(effects.removed).toEqual([678, 679, 680]);
		MonsterSizeEffect.applyEffects(1039, baphomet, effects, true);
		expect(effects.spammed).toEqual([678, 679, 680, 678, 679, 680]);

		// -1 entries spawn nothing; jobs without an entry are left alone
		const other = fakeEffects();
		MonsterSizeEffect.applyEffects(3626, { GID: 8, position: [0, 0, 0] }, other, true);
		MonsterSizeEffect.applyEffects(1002, { GID: 9, position: [0, 0, 0] }, other, false);
		expect(other.spammed).toEqual([]);
		expect(other.removed).toEqual([]);
	});

	it('keeps nothing from a file whose main() fails', async () => {
		files['System/monster_size_effect_new.lub'] = new TextEncoder().encode('AddItem(1039, 1) function main() error("x") end');
		expect(await MonsterSizeEffect.load(await vm())).toBe(false);
		expect(MonsterSizeEffect.isChampion(1039)).toBe(false);
		files['System/monster_size_effect_new.lub'] = new TextEncoder().encode(
			'function main() AddItem(1039, 1) return false, "bad row" end'
		);
		expect(await MonsterSizeEffect.load(await vm())).toBe(false);
		expect(MonsterSizeEffect.isChampion(1039)).toBe(false);
	});
});
