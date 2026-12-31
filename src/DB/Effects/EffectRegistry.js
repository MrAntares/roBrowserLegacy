/**
 * @module DB/Effects/EffectRegistry
 *
 * Central registry and resolution authority for all client visual effects:
 * - Static EffectTable rows (table-native implementations, modern curated overrides, legacy approximations, stubs)
 * - Converted client CRagEffect ports (type: 'RAG', VERIFIED_IDS / CONVERTED_IDS)
 * - Ported client CEffect family (type: 'CEFFECT', CLIENT_EFFECT_IDS)
 * - Dynamic GRF-loaded effects (ez2streffect.bson named & 10000+ IDs, hateffectinfo.lub EF_HAT_EFFECT_BASE+)
 * - Map-loaded effects (RSW records, EffectTool indexed IDs, MapSkyData weather effects)
 *
 * Pure DB module: never imports Renderer/, UI/, Engine/, Network/, Controls/, or Audio/
 * so DB unit tests remain self-contained and compatible with Vitest boundaries.
 */

import Configs from 'Core/Configs.js';
import EffectConst from 'DB/Effects/EffectConst';

export const RAG_EFFECT_MODES = ['verified', 'table', 'legacy', 'all', 'override'];

/** Bard/Dancer songs (277..294) always keep roBrowser's ground-unit/SongEffectMode handling. */
export const SONG_IDS = new Set(Array.from({ length: 294 - 277 + 1 }, (_, i) => 277 + i));

/**
 * Map EffectTool indexed IDs (EF_EMITTER, EF_MAGIC_FLOOR, EF_EVILS_PAW, EF_ANIMATED_EMITTER,
 * EF_NEW_RANGEDATTACK, EF_WIND_EFFECT) plus EF_MAP_CLOUD (1146).
 * Kept on CEFFECT unless explicitly overridden on the table so per-map EffectTool indexing never breaks.
 */
export const MAP_PROTECTED_IDS = new Set([
	EffectConst.EF_EMITTER,
	EffectConst.EF_MAGIC_FLOOR,
	EffectConst.EF_EVILS_PAW,
	EffectConst.EF_ANIMATED_EMITTER,
	EffectConst.EF_NEW_RANGEDATTACK,
	EffectConst.EF_WIND_EFFECT,
	EffectConst.EF_MAP_CLOUD
]);

/**
 * Modern, deliberately curated EffectTable implementations built specifically for roBrowser
 * (HitEffects, Endure, SoulStrike, MagnumBreak, BoltRain/IceSpikes, 4th-job cast circles/cones/rings,
 * FirstAid, BlackBody, and Enchant UI STR effects used by Enchant.js).
 */
export const TABLE_PRIORITY_IDS = new Set([
	// HitEffects (PR #1610)
	EffectConst.EF_HIT1,
	EffectConst.EF_HIT2,
	EffectConst.EF_HIT3,
	EffectConst.EF_HIT4,
	EffectConst.EF_HIT5,
	EffectConst.EF_HIT6,

	// Endure (EndureEffect.js), Soul Strike (SoulStrikeEffect.js), Magnum Break (EffectPrim)
	EffectConst.EF_ENDURE,
	EffectConst.EF_SOULSTRIKE,
	EffectConst.EF_MAGNUMBREAK,

	// Cold Bolt / Frost Diver / Fire Bolt (BoltRain, IceSpikes)
	EffectConst.EF_ICEARROW,
	EffectConst.EF_FROSTDIVER,
	EffectConst.EF_FROSTDIVER2,
	EffectConst.EF_FIREARROW,

	// Map emitters (custom smoke and original torch)
	EffectConst.EF_SMOKE,
	EffectConst.EF_TORCH,

	// 4th-job & tinted cast shapes (CastCircle, CastCone, CastRing, CastFunnel, RotateLine, CasterMarks)
	EffectConst.EF_BEGINSPELL2,
	EffectConst.EF_BEGINSPELL3,
	EffectConst.EF_BEGINSPELL5,
	EffectConst.EF_BEGINSPELL7,
	EffectConst.EF_BLUECASTING,
	EffectConst.EF_PIERCEBODY,
	EffectConst.EF_BEGINSPELL_N1,
	EffectConst.EF_BEGINSPELL_N2,
	EffectConst.EF_BEGINSPELL_N3,
	EffectConst.EF_BEGINSPELL_N4,
	EffectConst.EF_BEGINSPELL_N5,
	EffectConst.EF_BEGINSPELL_N6,
	EffectConst.EF_BEGINSPELL_N8,
	EffectConst.EF_GREENCASTING,
	EffectConst.EF_GUMGANG6,
	EffectConst.EF_ROTATE_LINE_GRAY,
	EffectConst.EF_NEW_JACKFROST_CAST,
	EffectConst.EF_NEW_FROSTMISTY,
	EffectConst.EF_NEW_HEAL_BLUE,
	EffectConst.EF_NEW_HEAL_YELLOW,
	EffectConst.EF_NEW_EARTHDRIVE_CAST,
	EffectConst.EF_MYSTERY_ILLUSION_CAST_BOTTOM,
	EffectConst.EF_NEW_BATTLE_W_ENTITY,
	EffectConst.EF_ACIDIFIED_ZONE_GROUND_CAST,
	EffectConst.EF_ACIDIFIED_ZONE_GROUND_CAST_BOTTOM,
	EffectConst.EF_BEGINSPELL_RING_YELLOW,
	EffectConst.EF_BEGINSPELL_SWIRL,
	EffectConst.EF_BEGINSPELL_RING_WHITE,
	EffectConst.EF_VOLCANO_BLACK,

	// First Aid (TwoDEffect)
	EffectConst.EF_FIRSTAID,
	// Black Body (EffectPrim + CasterStrobe)
	EffectConst.EF_BLACKBODY
]);

/** @type {object|null} */
let _effectTable = null;
/** @type {Map<string|number, object>} */
const _descriptors = new Map();
/** @type {Set<number>} */
const _ez2NumericIds = new Set();
/** @type {Map<number, number>} full effectId -> hatId */
const _hatEffectIds = new Map();
/** @type {number} */
let _hatBaseId = EffectConst.EF_HAT_EFFECT_BASE;
/** @type {string|null} */
let _lastAppliedMode = null;
/** @type {string|null} */
let _pinnedMode = null;

/**
 * Normalize raw `ragEffects` config value to a canonical mode.
 *
 * @param {string} [rawMode]
 * @return {'verified'|'table'|'legacy'|'all'}
 */
export function normalizeMode(rawMode) {
	const value = typeof rawMode === 'string' ? rawMode.toLowerCase() : '';
	if (value === 'all' || value === 'override') {
		return 'all';
	}
	if (value === 'table' || value === 'legacy' || value === 'verified') {
		return value;
	}
	return 'verified';
}

/**
 * Current active mode from `Configs.get('ragEffects', 'verified')`.
 *
 * @return {'verified'|'table'|'legacy'|'all'}
 */
export function getMode() {
	return normalizeMode(Configs.get('ragEffects', 'verified'));
}

/**
 * Whether an EffectTable row list defines at least one renderable visual entry (has a `type` string).
 * Sound-only (`{ wav }`), empty (`{}`), or incomplete (`{ file }` without `type`) stubs return false.
 *
 * @param {Array<object>|undefined|null} rows
 * @return {boolean}
 */
export function hasVisualRow(rows) {
	return Array.isArray(rows) && rows.some(row => row && typeof row.type === 'string' && row.type.length > 0);
}

function firstVisualType(rows) {
	if (!Array.isArray(rows)) {
		return null;
	}
	const found = rows.find(row => row && typeof row.type === 'string' && row.type.length > 0);
	return found ? found.type : null;
}

/**
 * Whether any row in an EffectTable entry explicitly sets `override: true`.
 *
 * @param {Array<object>|undefined|null} rows
 * @return {boolean}
 */
export function hasOverrideFlag(rows) {
	return Array.isArray(rows) && rows.some(row => row && row.override === true);
}

function toKey(id) {
	if (typeof id === 'number') {
		return id;
	}
	if (typeof id === 'string' && /^-?\d+$/.test(id)) {
		return Number(id);
	}
	return String(id);
}

function ensureDescriptor(key) {
	let desc = _descriptors.get(key);
	if (!desc) {
		desc = {
			id: key,
			tableRows: null,
			hasVisual: false,
			override: false,
			isSong: typeof key === 'number' && SONG_IDS.has(key),
			mapProtected: typeof key === 'number' && MAP_PROTECTED_IDS.has(key),
			ragAvailable: false,
			ragVerified: false,
			ragSilent: false,
			ceffectAvailable: false,
			ez2Rows: null,
			ez2Id: false,
			hatId: null,
			activeSource: 'none',
			activeType: null,
			activeRows: null,
			fallbackRows: null
		};
		_descriptors.set(key, desc);
	}
	return desc;
}

function resolveDescriptor(desc, mode) {
	if (desc.hatId !== null) {
		return {
			source: 'hat',
			type: 'CEFFECT',
			rows: [{ type: 'CEFFECT', attachedEntity: true }],
			fallback: null
		};
	}

	if (desc.ez2Id) {
		if (desc.override && desc.hasVisual) {
			return { source: 'table', type: firstVisualType(desc.tableRows), rows: desc.tableRows, fallback: null };
		}
		if (mode === 'table' && desc.hasVisual) {
			return { source: 'table', type: firstVisualType(desc.tableRows), rows: desc.tableRows, fallback: null };
		}
		return {
			source: 'ez2str-id',
			type: 'CEFFECT',
			rows: [{ type: 'CEFFECT', attachedEntity: true }],
			fallback: desc.hasVisual ? desc.tableRows : null
		};
	}

	if (desc.isSong) {
		if (desc.tableRows && desc.tableRows.length > 0) {
			return {
				source: 'song',
				type: firstVisualType(desc.tableRows),
				rows: desc.tableRows,
				fallback: null
			};
		}
		return { source: 'none', type: null, rows: null, fallback: null };
	}

	const fallback = desc.hasVisual ? desc.tableRows : desc.ez2Rows || null;
	const makeClient = (type, source) => ({
		source,
		type,
		rows: [fallback ? { type, attachedEntity: true, fallback } : { type, attachedEntity: true }],
		fallback
	});

	if (mode === 'all') {
		if (desc.ceffectAvailable) {
			return makeClient('CEFFECT', 'ceffect');
		}
		if (desc.ragAvailable) {
			return makeClient('RAG', 'rag');
		}
	} else if (mode === 'verified') {
		if (desc.override && desc.hasVisual && !desc.mapProtected) {
			return { source: 'table', type: firstVisualType(desc.tableRows), rows: desc.tableRows, fallback: null };
		}
		if (desc.override && desc.hasVisual && desc.mapProtected) {
			// Explicit row `override: true` wins even over map-protected defaults if explicitly flagged on row
			if (hasOverrideFlag(desc.tableRows)) {
				return { source: 'table', type: firstVisualType(desc.tableRows), rows: desc.tableRows, fallback: null };
			}
		}
		if (desc.ceffectAvailable) {
			return makeClient('CEFFECT', 'ceffect');
		}
		if (desc.ragVerified) {
			return makeClient('RAG', 'rag');
		}
		if (!desc.hasVisual && desc.ragSilent) {
			return makeClient('RAG', 'rag');
		}
	} else if (mode === 'table') {
		if (desc.hasVisual && (!desc.mapProtected || hasOverrideFlag(desc.tableRows))) {
			return { source: 'table', type: firstVisualType(desc.tableRows), rows: desc.tableRows, fallback: null };
		}
		if (desc.ceffectAvailable) {
			return makeClient('CEFFECT', 'ceffect');
		}
		if (desc.ragVerified || desc.ragSilent) {
			return makeClient('RAG', 'rag');
		}
	} else if (mode === 'legacy') {
		if (desc.hasVisual && (!desc.mapProtected || hasOverrideFlag(desc.tableRows))) {
			return { source: 'table', type: firstVisualType(desc.tableRows), rows: desc.tableRows, fallback: null };
		}
		if (desc.ceffectAvailable) {
			return makeClient('CEFFECT', 'ceffect');
		}
		if (desc.ragVerified) {
			return makeClient('RAG', 'rag');
		}
	}

	if (desc.ez2Rows && desc.ez2Rows.length > 0 && !(desc.override && desc.hasVisual)) {
		return {
			source: 'ez2str',
			type: firstVisualType(desc.ez2Rows),
			rows: desc.ez2Rows,
			fallback: desc.hasVisual ? desc.tableRows : null
		};
	}

	if (desc.tableRows && desc.tableRows.length > 0) {
		return {
			source: 'table',
			type: firstVisualType(desc.tableRows),
			rows: desc.tableRows,
			fallback: null
		};
	}

	return { source: 'none', type: null, rows: null, fallback: null };
}

function applyDescriptorToTable(desc, mode) {
	const resolved = resolveDescriptor(desc, mode);
	desc.activeSource = resolved.source;
	desc.activeType = resolved.type;
	desc.activeRows = resolved.rows;
	desc.fallbackRows = resolved.fallback;

	if (_effectTable && desc.hatId === null) {
		if (resolved.rows) {
			_effectTable[desc.id] = resolved.rows;
		} else if (desc.id in _effectTable && !desc.tableRows && !desc.ez2Rows) {
			delete _effectTable[desc.id];
		}
	}
	return resolved;
}

function syncIfModeChanged() {
	const mode = _pinnedMode || getMode();
	if (_effectTable && _lastAppliedMode !== mode) {
		_lastAppliedMode = mode;
		for (const desc of _descriptors.values()) {
			applyDescriptorToTable(desc, mode);
		}
	}
	return mode;
}

const EffectRegistry = {
	RAG_EFFECT_MODES,
	SONG_IDS,
	MAP_PROTECTED_IDS,
	TABLE_PRIORITY_IDS,
	hasVisualRow,
	hasOverrideFlag,
	normalizeMode,
	getMode,

	/**
	 * Snapshot static EffectTable entries before client ports or GRF merges run.
	 *
	 * @param {object} EffectTable
	 * @param {object} [options]
	 * @param {Set<number>} [options.tablePriorityIds]
	 * @param {Set<number>} [options.songIds]
	 */
	initStaticTable(EffectTable, options = {}) {
		_effectTable = EffectTable;
		const priorityIds = options.tablePriorityIds || TABLE_PRIORITY_IDS;
		const songIds = options.songIds || SONG_IDS;

		for (const rawKey of Object.keys(EffectTable)) {
			const key = toKey(rawKey);
			const rows = EffectTable[rawKey];
			const desc = ensureDescriptor(key);
			desc.tableRows = Array.isArray(rows) ? rows : null;
			desc.hasVisual = hasVisualRow(desc.tableRows);
			desc.isSong = typeof key === 'number' && songIds.has(key);
			desc.mapProtected = typeof key === 'number' && MAP_PROTECTED_IDS.has(key);
			desc.override = hasOverrideFlag(desc.tableRows) || (typeof key === 'number' && priorityIds.has(key));
			desc.activeSource = desc.isSong ? 'song' : 'table';
			desc.activeType = desc.tableRows && desc.tableRows[0] ? desc.tableRows[0].type || null : null;
			desc.activeRows = desc.tableRows;
			desc.fallbackRows = null;
		}
	},

	/**
	 * Register converted CRagEffect (`RAG`) and CEffect (`CEFFECT`) IDs and apply precedence to `EffectTable`.
	 *
	 * @param {object} EffectTable
	 * @param {object} config
	 * @param {Iterable<number>} [config.ragIds] - All converted RAG IDs (excluding EFFECT_LISTS_IDS)
	 * @param {function(number): boolean} [config.isVerified] - Whether a RAG ID is 1:1 verified
	 * @param {Iterable<number>} [config.clientEffectIds] - All CEFFECT IDs
	 * @param {string} [config.mode]
	 */
	registerClientPorts(
		EffectTable,
		{ ragIds = [], isVerified = () => false, isSilent = () => false, clientEffectIds = [], mode } = {}
	) {
		if (!_effectTable) {
			EffectRegistry.initStaticTable(EffectTable);
		}
		for (const id of ragIds) {
			const numId = Number(id);
			const desc = ensureDescriptor(numId);
			desc.ragAvailable = true;
			desc.ragVerified = Boolean(isVerified(numId));
			desc.ragSilent = Boolean(isSilent(numId));
		}
		for (const id of clientEffectIds) {
			const desc = ensureDescriptor(Number(id));
			desc.ceffectAvailable = true;
		}

		_pinnedMode = mode ? normalizeMode(mode) : null;
		const activeMode = _pinnedMode || getMode();
		_lastAppliedMode = activeMode;
		for (const desc of _descriptors.values()) {
			applyDescriptorToTable(desc, activeMode);
		}
	},

	/**
	 * Register GRF-loaded `ez2streffect.bson` named effects and numeric `10000+` CEFFECT IDs.
	 *
	 * @param {object} EffectTable
	 * @param {object} SkillEffect
	 * @param {object} Ez2streffect
	 * @param {function(object, object, object): void} mergeFn
	 * @param {Iterable<number>} [ez2NumericIds]
	 */
	registerEz2Effects(EffectTable, SkillEffect, Ez2streffect, mergeFn, ez2NumericIds = []) {
		if (!_effectTable) {
			EffectRegistry.initStaticTable(EffectTable);
		}
		const snapshotOverrides = new Map();
		for (const [key, desc] of _descriptors) {
			if (typeof key === 'string' && desc.override && desc.hasVisual) {
				snapshotOverrides.set(key, desc.tableRows);
			}
		}

		if (typeof mergeFn === 'function') {
			mergeFn(EffectTable, SkillEffect, Ez2streffect);
		}

		const mode = getMode();
		if (Ez2streffect && typeof Ez2streffect === 'object') {
			for (const effectName of Object.keys(Ez2streffect)) {
				const desc = ensureDescriptor(effectName);
				const mergedRows = EffectTable[effectName];
				if (snapshotOverrides.has(effectName)) {
					desc.ez2Rows = Array.isArray(mergedRows) ? mergedRows : null;
					EffectTable[effectName] = snapshotOverrides.get(effectName);
				} else if (Array.isArray(mergedRows)) {
					desc.ez2Rows = mergedRows;
				}
				applyDescriptorToTable(desc, mode);
			}
		}

		for (const id of ez2NumericIds) {
			const numId = Number(id);
			_ez2NumericIds.add(numId);
			const desc = ensureDescriptor(numId);
			desc.ez2Id = true;
			desc.ceffectAvailable = true;
			applyDescriptorToTable(desc, mode);
		}
	},

	/**
	 * Register GRF-loaded `hateffectinfo.lub` hat effect IDs (`baseId + hatId`).
	 *
	 * @param {number} baseId - `EF.EF_HAT_EFFECT_BASE` (2485)
	 * @param {Iterable<number>} hatIds
	 */
	registerHatEffects(baseId, hatIds) {
		_hatBaseId = Number(baseId) || EffectConst.EF_HAT_EFFECT_BASE;
		// Remove stale hat descriptors if reloaded
		for (const fullId of _hatEffectIds.keys()) {
			const desc = _descriptors.get(fullId);
			if (desc && desc.hatId !== null) {
				desc.hatId = null;
				if (!desc.tableRows && !desc.ragAvailable && !desc.ceffectAvailable && !desc.ez2Id) {
					_descriptors.delete(fullId);
				}
			}
		}
		_hatEffectIds.clear();

		const mode = getMode();
		for (const hatId of hatIds || []) {
			const numHat = Number(hatId);
			const fullId = _hatBaseId + numHat;
			_hatEffectIds.set(fullId, numHat);
			const desc = ensureDescriptor(fullId);
			desc.hatId = numHat;
			desc.ceffectAvailable = true;
			applyDescriptorToTable(desc, mode);
		}
	},

	/**
	 * Resolve the authoritative implementation for an effect ID under the current (or given) mode.
	 *
	 * @param {number|string} id
	 * @param {string} [modeOverride]
	 * @return {object}
	 */
	resolve(id, modeOverride) {
		const activeMode = syncIfModeChanged();
		const effectiveMode = modeOverride ? normalizeMode(modeOverride) : activeMode;
		const key = toKey(id);
		const desc = _descriptors.get(key);
		if (!desc) {
			// Check fallback directly on EffectTable in case a caller inserted a key dynamically
			const rawRows = _effectTable && key in _effectTable ? _effectTable[key] : null;
			if (Array.isArray(rawRows) && rawRows.length > 0) {
				return {
					id: key,
					source: 'table',
					type: firstVisualType(rawRows),
					rows: rawRows,
					fallback: null,
					isClientEffect: rawRows[0]?.type === 'RAG' || rawRows[0]?.type === 'CEFFECT',
					override: hasOverrideFlag(rawRows),
					hasVisual: hasVisualRow(rawRows),
					mapProtected: false
				};
			}
			return {
				id: key,
				source: 'none',
				type: null,
				rows: null,
				fallback: null,
				isClientEffect: false,
				override: false,
				hasVisual: false,
				mapProtected: false
			};
		}

		const resolved = modeOverride
			? resolveDescriptor(desc, effectiveMode)
			: {
					source: desc.activeSource,
					type: desc.activeType,
					rows: desc.activeRows,
					fallback: desc.fallbackRows
				};

		return {
			id: key,
			source: resolved.source,
			type: resolved.type,
			rows: resolved.rows,
			fallback: resolved.fallback,
			isClientEffect: resolved.type === 'RAG' || resolved.type === 'CEFFECT',
			override: desc.override,
			hasVisual: desc.hasVisual,
			mapProtected: desc.mapProtected
		};
	},

	/**
	 * Whether an effect ID has at least one registered entry (static, client port, EZ2STR, or hat).
	 *
	 * @param {number|string} id
	 * @return {boolean}
	 */
	hasEffect(id) {
		const res = EffectRegistry.resolve(id);
		return Boolean(res.rows && res.rows.length > 0);
	},

	/**
	 * Whether an effect ID currently routes to client-ported code (`RAG` or `CEFFECT`).
	 *
	 * @param {number|string} id
	 * @return {boolean}
	 */
	isClientEffect(id) {
		return EffectRegistry.resolve(id).isClientEffect;
	},

	/**
	 * Resolve how `Renderer/Map/Effects.js` should spawn a map `.rsw` effect record.
	 * Returns `'RAG'`, `'CEFFECT'`, or `null` (legacy EffectManager.spam).
	 *
	 * @param {number} id
	 * @return {'RAG'|'CEFFECT'|null}
	 */
	resolveMapKind(id) {
		const res = EffectRegistry.resolve(id);
		if (res.type === 'RAG' || res.type === 'CEFFECT') {
			return res.type;
		}
		return null;
	},

	/**
	 * Return fallback rows for an effect ID if its active entry wraps a fallback list.
	 *
	 * @param {number|string} id
	 * @return {Array<object>|null}
	 */
	getFallbackRows(id) {
		return EffectRegistry.resolve(id).fallback;
	},

	/**
	 * Return renderable rows (unwrapping `fallback` when the active row is `RAG`/`CEFFECT`)
	 * for consumers that inspect `STR`/`SPR` metadata directly (EffectPreload, Enchant, Ez2EffectMerge).
	 *
	 * @param {object} EffectTable
	 * @param {number|string} id
	 * @return {Array<object>}
	 */
	getRenderableRows(EffectTable, id) {
		const res = EffectRegistry.resolve(id);
		if (res.fallback && res.fallback.length > 0) {
			return res.fallback;
		}
		if (res.rows && res.rows.length > 0) {
			return res.rows;
		}
		const raw = EffectTable ? EffectTable[id] : null;
		if (!Array.isArray(raw)) {
			return [];
		}
		return raw.flatMap(row => (row && Array.isArray(row.fallback) ? [row, ...row.fallback] : [row]));
	},

	/**
	 * List all registered entries (static, RAG, CEFFECT, EZ2STR, Hat) for EffectViewer and diagnostics.
	 *
	 * @param {object} [EffectTable]
	 * @return {Array<{id: string|number, source: string, type: string|null, hasFallback: boolean}>}
	 */
	listEntries(EffectTable) {
		syncIfModeChanged();
		const entries = [];
		const seen = new Set();

		for (const desc of _descriptors.values()) {
			if (!desc.activeRows || !desc.activeRows.length) {
				continue;
			}
			seen.add(String(desc.id));
			entries.push({
				id: desc.id,
				source: desc.activeSource,
				type: desc.activeType,
				hasFallback: Boolean(desc.fallbackRows && desc.fallbackRows.length > 0)
			});
		}

		if (EffectTable) {
			for (const rawKey of Object.keys(EffectTable)) {
				if (seen.has(rawKey)) {
					continue;
				}
				const rows = EffectTable[rawKey];
				if (Array.isArray(rows) && rows.length > 0) {
					entries.push({
						id: toKey(rawKey),
						source: 'table',
						type: rows[0]?.type || null,
						hasFallback: false
					});
				}
			}
		}

		return entries;
	},

	/**
	 * Force re-evaluation of EffectTable entries when `Configs` changes at runtime.
	 *
	 * @param {string} [modeOverride]
	 */
	refresh(modeOverride) {
		_pinnedMode = modeOverride ? normalizeMode(modeOverride) : null;
		_lastAppliedMode = null;
		syncIfModeChanged();
	},

	/**
	 * Clear internal registry state (for isolated unit tests).
	 */
	reset() {
		_effectTable = null;
		_descriptors.clear();
		_ez2NumericIds.clear();
		_hatEffectIds.clear();
		_lastAppliedMode = null;
		_pinnedMode = null;
	}
};

export default EffectRegistry;
