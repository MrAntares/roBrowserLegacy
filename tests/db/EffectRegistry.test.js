import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Configs from 'Core/Configs.js';
import EffectRegistry, {
	SONG_IDS,
	MAP_PROTECTED_IDS,
	TABLE_PRIORITY_IDS,
	hasVisualRow,
	hasOverrideFlag,
	normalizeMode
} from 'DB/Effects/EffectRegistry.js';
import mergeEz2Effects from 'DB/Effects/Ez2EffectMerge.js';

function createSyntheticTable() {
	return {
		// Curated modern effect (in TABLE_PRIORITY_IDS)
		0: [{ type: 'FUNC', attachedEntity: true, func: () => {} }],
		// Table-priority RAG IDs (Endure, Frost Diver, Fire Bolt, First Aid)
		11: [{ type: 'Endure', attachedEntity: true }],
		27: [{ type: 'FUNC', attachedEntity: true, func: () => {} }],
		31: [{ type: 'FUNC', attachedEntity: true, func: () => {} }],
		309: [{ type: '2D', file: 'effect/pikapika2.bmp' }],
		// CEFFECT with visual table row (Pneuma)
		141: [{ type: 'STR', file: 'pneuma%d', rand: [1, 3], attachedEntity: false }],
		// Matched-silent SpiritSphere table row (Duple Light)
		833: [{ type: 'SpiritSphere', attachedEntity: true }],
		// Legacy visual approximation (not in TABLE_PRIORITY_IDS)
		44: [{ type: '3D', spriteName: 'smoke', attachedEntity: false }],
		// Sound-only stub (no visual type)
		128: [{ wav: 'effect/black_overthrust', attachedEntity: true }],
		// Empty stub (no visual type)
		450: [{}],
		// Incomplete file-only stub (no visual type)
		671: [{ file: 'effect/hanmoon1.tga' }],
		// Legacy cloud FUNC
		230: [{ type: 'FUNC', attachedEntity: false, func: () => {} }],
		// Song unit (277..294)
		277: [{ wav: 'effect/dissonance', attachedEntity: true }],
		// Explicit override: true on a legacy ID
		253: [{ type: 'CYLINDER', textureName: 'ring_blue', override: true }],
		// Windhawk trap IDs (1874, 1878, 1882) are no longer overridden by UI Enchant rows
		1874: [{ type: 'CEFFECT', attachedEntity: true }],
		// Curated UI Enchant STR row in its own named UI namespace
		ef_ui_enchant_intro_yellow: [
			{
				type: 'STR',
				file: 'ui_enchant/ui_intro_yellow/ui_intro_yellow',
				texturePath: 'ui_enchant/ui_intro_yellow/'
			}
		],
		// Named static effect with explicit override
		custom_named_override: [{ type: 'STR', file: 'custom/a', override: true }]
	};
}

describe('EffectRegistry', () => {
	const originalRagEffects = Configs.get('ragEffects');

	beforeEach(() => {
		EffectRegistry.reset();
		Configs.set('ragEffects', undefined);
	});

	afterEach(() => {
		EffectRegistry.reset();
		Configs.set('ragEffects', originalRagEffects);
	});

	it('detects visual rows and override flags accurately', () => {
		expect(hasVisualRow([{ wav: 'effect/a' }])).toBe(false);
		expect(hasVisualRow([{}])).toBe(false);
		expect(hasVisualRow([{ file: 'effect/hanmoon1.tga' }])).toBe(false);
		expect(hasVisualRow([{ wav: 'effect/a' }, { type: 'FUNC' }])).toBe(true);
		expect(hasVisualRow([{ type: 'STR', file: 'pneuma1' }])).toBe(true);
		expect(hasOverrideFlag([{ type: 'STR', override: true }])).toBe(true);
		expect(hasOverrideFlag([{ type: 'STR' }])).toBe(false);
	});

	it('normalizes ragEffects config modes safely', () => {
		expect(normalizeMode(undefined)).toBe('verified');
		expect(normalizeMode('verified')).toBe('verified');
		expect(normalizeMode('table')).toBe('table');
		expect(normalizeMode('legacy')).toBe('legacy');
		expect(normalizeMode('all')).toBe('all');
		expect(normalizeMode('override')).toBe('all');
		expect(normalizeMode('unknown')).toBe('verified');
	});

	it('prioritizes verified RAG/CEFFECT in verified mode while preserving stubs recovery and curated overrides', () => {
		const table = createSyntheticTable();
		EffectRegistry.initStaticTable(table);
		EffectRegistry.registerClientPorts(table, {
			ragIds: [0, 128, 230, 277, 450, 671, 545, 888],
			isVerified: id => [0, 128, 230, 277, 450, 671].includes(id),
			isSilent: id => id === 888,
			clientEffectIds: [44, 253, 1874, 1878, 1882, 974, 1146],
			mode: 'verified'
		});

		// Curated TABLE_PRIORITY_IDS stay on EffectTable
		expect(EffectRegistry.resolve(0).source).toBe('table');
		expect(EffectRegistry.resolve(0).type).toBe('FUNC');

		// Windhawk trap IDs (1874, 1878, 1882) resolve natively to CEFFECT, never hijacked by UI Enchant
		expect(EffectRegistry.resolve(1874).type).toBe('CEFFECT');
		expect(EffectRegistry.resolve(1878).type).toBe('CEFFECT');
		expect(EffectRegistry.resolve(1882).type).toBe('CEFFECT');
		expect(EffectRegistry.resolve('ef_ui_enchant_intro_yellow').source).toBe('table');
		expect(EffectRegistry.resolve('ef_ui_enchant_intro_yellow').type).toBe('STR');

		// Explicit row override: true stays on EffectTable
		expect(EffectRegistry.resolve(253).source).toBe('table');
		expect(EffectRegistry.resolve(253).type).toBe('CYLINDER');

		// Legacy visual approximations (44 EF_SMOKE, 230 EF_CLOUD2) yield to verified CEFFECT/RAG and keep fallback
		expect(EffectRegistry.resolve(44).type).toBe('CEFFECT');
		expect(EffectRegistry.resolve(44).fallback).toHaveLength(1);
		expect(EffectRegistry.resolve(44).fallback[0].type).toBe('3D');
		expect(EffectRegistry.resolveMapKind(44)).toBe('CEFFECT');

		expect(EffectRegistry.resolve(230).type).toBe('RAG');
		expect(EffectRegistry.resolve(230).fallback[0].type).toBe('FUNC');

		// Sound-only / empty / incomplete stubs NEVER block verified RAG
		expect(EffectRegistry.resolve(128).type).toBe('RAG');
		expect(EffectRegistry.resolve(450).type).toBe('RAG');
		expect(EffectRegistry.resolve(671).type).toBe('RAG');

		// Silent ID (888) has no table row so it activates; unverified differing ID (545) stays disabled in verified mode, active in 'all' mode
		expect(EffectRegistry.resolve(888).type).toBe('RAG');
		expect(EffectRegistry.resolve(545).source).toBe('none');
		expect(EffectRegistry.resolve(545, 'all').type).toBe('RAG');

		// Song IDs (277..294) stay on table even in 'all' mode
		expect(SONG_IDS.has(277)).toBe(true);
		expect(EffectRegistry.resolve(277, 'all').source).toBe('song');

		// Map-protected IDs (974, 1146) stay CEFFECT
		expect(MAP_PROTECTED_IDS.has(974)).toBe(true);
		expect(EffectRegistry.resolveMapKind(974)).toBe('CEFFECT');
		expect(EffectRegistry.resolveMapKind(1146)).toBe('CEFFECT');
	});

	it('never lets non-visual stubs block RAG/CEFFECT even in table mode', () => {
		const table = createSyntheticTable();
		EffectRegistry.initStaticTable(table);
		EffectRegistry.registerClientPorts(table, {
			ragIds: [128, 230, 450, 671],
			isVerified: () => true,
			clientEffectIds: [44],
			mode: 'table'
		});

		// Visual table rows win in table mode
		expect(EffectRegistry.resolve(44).source).toBe('table');
		expect(EffectRegistry.resolve(230).source).toBe('table');
		expect(EffectRegistry.resolveMapKind(44)).toBeNull();

		// Non-visual stubs still resolve to RAG in table mode
		expect(EffectRegistry.resolve(128).type).toBe('RAG');
		expect(EffectRegistry.resolve(450).type).toBe('RAG');
		expect(EffectRegistry.resolve(671).type).toBe('RAG');
	});

	it('unwraps fallback rows for STR/SPR consumers like EffectPreload and Enchant', () => {
		const table = createSyntheticTable();
		EffectRegistry.initStaticTable(table);
		EffectRegistry.registerClientPorts(table, {
			ragIds: [11],
			isVerified: () => true,
			clientEffectIds: [1186],
			mode: 'all' // forces 11 to RAG even though it is in TABLE_PRIORITY_IDS
		});

		expect(EffectRegistry.resolve(11).type).toBe('RAG');
		// Fallback unwraps when present; named UI enchant key stays STR directly
		const enchantRows = EffectRegistry.getRenderableRows(table, 'ef_ui_enchant_intro_yellow');
		expect(enchantRows).toHaveLength(1);
		expect(enchantRows[0].type).toBe('STR');
		expect(enchantRows[0].file).toContain('ui_intro_yellow');
	});

	it('registers GRF ez2streffect.bson named & 10000+ IDs and hateffectinfo.lub IDs centrally', () => {
		const table = createSyntheticTable();
		const skillEffect = {};
		EffectRegistry.initStaticTable(table);
		EffectRegistry.registerClientPorts(table, {
			ragIds: [],
			isVerified: () => false,
			clientEffectIds: [],
			mode: 'verified'
		});

		const ez2Data = {
			new_meteor_burst: {
				FilePath: 'wizard\\new_meteor_burst.str',
				SoundPath: '',
				PosX: 0,
				PosY: 0,
				IsFloor: false,
				IsInfinite: false
			},
			custom_named_override: {
				FilePath: 'override\\ignored.str',
				SoundPath: '',
				PosX: 0,
				PosY: 0,
				IsFloor: false,
				IsInfinite: false
			}
		};

		EffectRegistry.registerEz2Effects(table, skillEffect, ez2Data, mergeEz2Effects, [10000]);
		EffectRegistry.registerHatEffects(2485, [1, 42]);

		// Named ez2str entry registered
		expect(EffectRegistry.resolve('new_meteor_burst').source).toBe('ez2str');
		expect(EffectRegistry.resolve('new_meteor_burst').type).toBe('STR');
		// Static override: true named entry preserved
		expect(EffectRegistry.resolve('custom_named_override').source).toBe('table');
		expect(EffectRegistry.resolve('custom_named_override').rows[0].file).toBe('custom/a');
		// Numeric 10000+ ez2str ID registered
		expect(EffectRegistry.resolve(10000).source).toBe('ez2str-id');
		expect(EffectRegistry.resolve(10000).type).toBe('CEFFECT');
		// Hat effects (2485 + 1, 2485 + 42)
		expect(EffectRegistry.hasEffect(2486)).toBe(true);
		expect(EffectRegistry.resolve(2486).source).toBe('hat');
		expect(EffectRegistry.resolve(2527).type).toBe('CEFFECT');
		expect(EffectRegistry.isClientEffect(2527)).toBe(true);

		const listedIds = EffectRegistry.listEntries(table).map(e => e.id);
		expect(listedIds).toContain('new_meteor_burst');
		expect(listedIds).toContain(10000);
		expect(listedIds).toContain(2486);
		expect(TABLE_PRIORITY_IDS.has(0)).toBe(true);
	});

	it('resolves table-priority RAG IDs and table-mode CEFFECT IDs with isClientEffect false', () => {
		const table = createSyntheticTable();
		EffectRegistry.initStaticTable(table);
		EffectRegistry.registerClientPorts(table, {
			ragIds: [11, 27, 31, 309, 833],
			isVerified: id => [11, 27, 31, 309].includes(id),
			isSilent: id => id === 833,
			clientEffectIds: [141],
			mode: 'verified'
		});

		// Table-priority RAG IDs win in default verified mode
		for (const id of [11, 27, 31, 309]) {
			const res = EffectRegistry.resolve(id, 'verified');
			expect(res.source).toBe('table');
			expect(res.isClientEffect).toBe(false);
			expect(res.rows).toHaveLength(1);
			expect(EffectRegistry.isClientEffect(id)).toBe(false);
		}

		// Matched-silent ID with curated table row (833 Duple Light) stays on table in verified/table/legacy, RAG in all
		expect(EffectRegistry.resolve(833, 'verified').source).toBe('table');
		expect(EffectRegistry.resolve(833, 'verified').isClientEffect).toBe(false);
		expect(EffectRegistry.resolve(833, 'table').source).toBe('table');
		expect(EffectRegistry.resolve(833, 'legacy').source).toBe('table');
		expect(EffectRegistry.resolve(833, 'all').source).toBe('rag');
		expect(EffectRegistry.resolve(833, 'all').isClientEffect).toBe(true);

		// Pneuma (141) is CEFFECT in verified mode, and switches to non-client table STR in table/legacy modes
		const pneumaVerified = EffectRegistry.resolve(141, 'verified');
		expect(pneumaVerified.type).toBe('CEFFECT');
		expect(pneumaVerified.isClientEffect).toBe(true);

		for (const mode of ['table', 'legacy']) {
			EffectRegistry.refresh(mode);
			const res = EffectRegistry.resolve(141);
			expect(res.source).toBe('table');
			expect(res.type).toBe('STR');
			expect(res.isClientEffect).toBe(false);
			expect(res.rows[0].file).toBe('pneuma%d');
			expect(EffectRegistry.isClientEffect(141)).toBe(false);
		}
	});
});
