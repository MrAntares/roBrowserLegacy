/**
 * Renderer/Entity/EntityAura.js
 *
 * Manages entity level aura effects based on official kRO ExternalSettings
 * (MaxLevelTable, Level99AuraTable, MaxLevelAuraTable) and CGameActor::UpdateMaxLevelAura.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Gulfaraz Rahman
 */

import EffectConst from 'DB/Effects/EffectConst.js';
import ExternalSettings from 'DB/System/ExternalSettings.js';
import * as JobClassification from 'DB/Jobs/JobClassification.js';
import JobId from 'DB/Jobs/JobConst.js';
import MapPreferences from 'Preferences/Map.js';
import Configs from 'Core/Configs.js';
import EntityManager from 'Renderer/EntityManager.js';

const ALL_AURA_EFFECT_IDS = [
	EffectConst.EF_LEVEL99,
	EffectConst.EF_LEVEL99_2,
	EffectConst.EF_LEVEL99_3,
	EffectConst.EF_LEVEL99_4,
	EffectConst.EF_LEVEL99_5,
	EffectConst.EF_LEVEL99_6,
	EffectConst.EF_LEVEL99_150,
	EffectConst.EF_LEVEL99_ORB1,
	EffectConst.EF_LEVEL99_ORB2,
	EffectConst.EF_LEVEL150,
	EffectConst.EF_LEVEL150_SUB,
	EffectConst.EF_LEVEL160,
	EffectConst.EF_LEVEL160_SUB,
	EffectConst.EF_LEVEL185,
	EffectConst.EF_LEVEL185_SUB,
	EffectConst.EF_LEVEL4TH,
	EffectConst.EF_LEVEL4TH_SUB
];

function isAuraOwnerEntity(entity) {
	if (!entity || !entity.constructor) {
		return false;
	}
	const EntityCtor = entity.constructor;
	return entity.objecttype === EntityCtor.TYPE_PC || entity.objecttype === EntityCtor.TYPE_HOM;
}

function positiveOr(value, fallback) {
	return value > 0 ? value : fallback;
}

function hasFiniteNumber(value) {
	return typeof value === 'number' && Number.isFinite(value);
}

function meetsTierLevel(level, tierOverride, officialCap, legacyDefaultLv) {
	if (hasFiniteNumber(tierOverride)) {
		return level === tierOverride;
	}
	if (hasFiniteNumber(legacyDefaultLv)) {
		return level >= legacyDefaultLv;
	}
	return level === officialCap;
}

function isSuperNovice1(job) {
	return (
		job === JobId.SUPERNOVICE ||
		job === JobId.SUPERNOVICE_B ||
		job === JobId.PORING_SNOVICE ||
		job === JobId.PORING_SNOVICE_B
	);
}

function arraysEqual(a, b) {
	if (a.length !== b.length) {
		return false;
	}
	for (let i = 0; i < a.length; i++) {
		if (a[i] !== b[i]) {
			return false;
		}
	}
	return true;
}

/**
 * Resolve the official (first, second) level aura effect IDs for an entity,
 * matching CGameActor::UpdateMaxLevelAura and GameObject.cpp (AM_MAKE_LEVEL*).
 *
 * @param {object} entity
 * @param {object} [serverAuraConfig]
 * @return {{ first: number, second: number } | null}
 */
export function resolveEntityAuraPair(entity, serverAuraConfig) {
	if (!entity) {
		return null;
	}

	const EntityCtor = entity.constructor;
	const isPC = entity.objecttype === EntityCtor.TYPE_PC;
	const isHomun = entity.objecttype === EntityCtor.TYPE_HOM;
	if (!isPC && !isHomun) {
		return null;
	}

	// Official client suppresses aura while monster-transformed
	if (entity._monster_transform || entity._active_monster_transform) {
		return null;
	}

	const job = entity._job;
	const level = entity.clevel | 0;
	const serverCfg = serverAuraConfig || {};
	const legacyDefaultLv = hasFiniteNumber(serverCfg.defaultLv) ? serverCfg.defaultLv : null;

	// 1. 3rd jobs (IsTreeGroupTwo)
	if (JobClassification.isThirdJob(job)) {
		const thirdCap = hasFiniteNumber(serverCfg.thirdLv)
			? serverCfg.thirdLv
			: ExternalSettings.getMaxLevel('BaseLevel3rd');
		if (!meetsTierLevel(level, serverCfg.thirdLv, thirdCap, legacyDefaultLv)) {
			return null;
		}
		const [firstKey, firstFallback, secondKey, secondFallback] =
			thirdCap === 150
				? ['Default150LvAura', EffectConst.EF_LEVEL150, 'Default150LvAura_sub', EffectConst.EF_LEVEL150_SUB]
				: ['Default185LvAura', EffectConst.EF_LEVEL185, 'Default185LvAura_sub', EffectConst.EF_LEVEL185_SUB];
		return {
			first: positiveOr(ExternalSettings.getMaxLevelAura(firstKey), firstFallback),
			second: positiveOr(ExternalSettings.getMaxLevelAura(secondKey), secondFallback)
		};
	}

	// 2. 4th jobs & 4th expanded/Doram (IsTreeGroupThree)
	if (JobClassification.isFourthJob(job)) {
		if (!meetsTierLevel(level, serverCfg.fourthLv, ExternalSettings.getMaxLevel('BaseLevel4th'), legacyDefaultLv)) {
			return null;
		}
		return {
			first: positiveOr(ExternalSettings.getMaxLevelAura('MaxLevelEffect4th'), EffectConst.EF_LEVEL4TH),
			second: positiveOr(ExternalSettings.getMaxLevelAura('MaxLevelEffect4th_sub'), EffectConst.EF_LEVEL4TH_SUB)
		};
	}

	// 3. Super Novice Expanded (IsSuperNovice2Job)
	if (JobClassification.isSuperNovice2(job)) {
		if (
			!meetsTierLevel(
				level,
				serverCfg.extend2Lv,
				ExternalSettings.getMaxLevel('BaseLevelExtend2'),
				legacyDefaultLv
			)
		) {
			return null;
		}
		return {
			first: positiveOr(ExternalSettings.getMaxLevelAura('Default160LvAura'), EffectConst.EF_LEVEL160),
			second: positiveOr(ExternalSettings.getMaxLevelAura('Default160LvAura_sub'), EffectConst.EF_LEVEL160_SUB)
		};
	}

	// 4. Expanded upper jobs (IsExpandedJob)
	if (JobClassification.isExpandedUpperJob(job)) {
		if (
			!meetsTierLevel(
				level,
				serverCfg.upperJobLv,
				ExternalSettings.getMaxLevel('BaseLevelUpperJob'),
				legacyDefaultLv
			)
		) {
			return null;
		}
		return {
			first: positiveOr(ExternalSettings.getMaxLevelAura('UpperJobMaxLvAura'), EffectConst.EF_LEVEL185),
			second: positiveOr(ExternalSettings.getMaxLevelAura('UpperJobMaxLvAura_sub'), EffectConst.EF_LEVEL185_SUB)
		};
	}

	// 5. Homunculus (IsMercenaryJob in official client)
	if (isHomun || JobClassification.isHomunculus(job)) {
		const isHomunS = JobClassification.isHomunculusS(job);
		const homunCap = ExternalSettings.getMaxLevel('BaseLevelHomun');
		if (meetsTierLevel(level, serverCfg.homunLv, homunCap, isHomunS ? legacyDefaultLv : null)) {
			return {
				first: positiveOr(ExternalSettings.getMaxLevelAura('HomunMaxLvAura'), EffectConst.EF_LEVEL150),
				second: positiveOr(ExternalSettings.getMaxLevelAura('HomunMaxLvAura_sub'), EffectConst.EF_LEVEL150_SUB)
			};
		}
		if (!isHomunS && meetsTierLevel(level, null, ExternalSettings.getMaxLevel('BaseLevel'), legacyDefaultLv)) {
			let first = positiveOr(ExternalSettings.getLevel99Aura('Default99LvAura'), EffectConst.EF_LEVEL99);
			let second = positiveOr(
				ExternalSettings.getLevel99Aura('Default99LvAura_sub'),
				EffectConst.EF_LEVEL99_ORB1
			);
			const homunFirst = ExternalSettings.getLevel99Aura('Homun99LvAura');
			const homunSecond = ExternalSettings.getLevel99Aura('Homun99LvAura_sub');
			if (homunFirst > 0) {
				first = homunFirst;
			}
			if (homunSecond > 0) {
				second = homunSecond;
			}
			return { first, second };
		}
		return null;
	}

	// 6. Doram (IsDoramJob)
	if (JobClassification.isDoram(job)) {
		if (
			!meetsTierLevel(level, serverCfg.doramLv, ExternalSettings.getMaxLevel('BaseLevelDoram'), legacyDefaultLv)
		) {
			return null;
		}
		return {
			first: positiveOr(ExternalSettings.getMaxLevelAura('Default160LvAura'), EffectConst.EF_LEVEL160),
			second: positiveOr(ExternalSettings.getMaxLevelAura('Default160LvAura_sub'), EffectConst.EF_LEVEL160_SUB)
		};
	}

	// 7. Base 99 tier (Novice, 1st, 2nd, Baby, Rebirth, Super Novice)
	if (!meetsTierLevel(level, null, ExternalSettings.getMaxLevel('BaseLevel'), legacyDefaultLv)) {
		return null;
	}

	let first = positiveOr(ExternalSettings.getLevel99Aura('Default99LvAura'), EffectConst.EF_LEVEL99);
	let second = positiveOr(ExternalSettings.getLevel99Aura('Default99LvAura_sub'), EffectConst.EF_LEVEL99_ORB1);

	if (JobClassification.isBaby(job)) {
		const babyFirst = ExternalSettings.getLevel99Aura('Baby99LvAura');
		const babySecond = ExternalSettings.getLevel99Aura('Baby99LvAura_sub');
		if (babyFirst > 0) {
			first = babyFirst;
		}
		if (babySecond > 0) {
			second = babySecond;
		}
	} else if (job > 4000 || isSuperNovice1(job)) {
		const secondHighFirst = ExternalSettings.getLevel99Aura('SecondHigh99LvAura');
		const secondHighSecond = ExternalSettings.getLevel99Aura('SecondHigh99LvAura_sub');
		if (secondHighFirst > 0) {
			first = secondHighFirst;
		}
		if (secondHighSecond > 0) {
			second = secondHighSecond;
		}
	}

	return { first, second };
}

/**
 * Resolve desired active effect IDs for an entity given aura preference level.
 *
 * @param {object} entity
 * @param {number} auraMode 0 = off, 1 = simplified, 2 = full
 * @param {object} [serverAuraConfig]
 * @return {number[]}
 */
export function resolveDesiredAuraEffects(entity, auraMode, serverAuraConfig) {
	if (!(auraMode > 0)) {
		return [];
	}
	const pair = resolveEntityAuraPair(entity, serverAuraConfig);
	if (!pair) {
		return [];
	}
	const raw = auraMode >= 2 ? [pair.first, pair.second] : [pair.second];
	return raw.filter(id => id > 0);
}

/**
 * Aura class — handles level 99/max level character aura visual effects
 */
class Aura {
	constructor(entity) {
		this.isLoaded = false;
		this.entity = entity;
		this.lastAuraState = 0;
		this.activeEffects = [];
		this._effectManager = null;
		this._removing = false;
	}

	/**
	 * Show or update aura for the attached entity.
	 */
	load(effectManager) {
		if (!effectManager) {
			return;
		}

		// Ineligible entities (monsters, NPCs, ground skill TYPE_EFFECT units, etc.)
		// never carry level auras; avoid caching manager or calling remove on them
		// unless stale tracked effects exist.
		if (!isAuraOwnerEntity(this.entity)) {
			if (this.isLoaded || this.activeEffects.length > 0) {
				this.remove(effectManager);
			}
			return;
		}

		this._effectManager = effectManager;

		// Never spawn onto detached or vanishing entities
		const gid = this.entity.GID;
		const liveEntity = EntityManager.get(gid);
		const isDeadPc =
			this.entity.objecttype === this.entity.constructor.TYPE_PC &&
			this.entity.action === this.entity.ACTION.DIE &&
			this.entity.remove_tick === 0;
		if (gid < 0 || this.entity.remove_tick > 0 || (liveEntity ? liveEntity !== this.entity : !isDeadPc)) {
			this.remove(effectManager);
			return;
		}

		// Respect /effect toggle and visibility state (hide/cloak/camouflage/shadowform)
		if (!MapPreferences.effect || MapPreferences.aura <= 0 || !this.entity.isVisible()) {
			this.remove(effectManager);
			this.lastAuraState = MapPreferences.aura;
			return;
		}

		const server = Configs.getServer();
		const desired = resolveDesiredAuraEffects(this.entity, MapPreferences.aura, server ? server.aura : null);

		if (desired.length === 0) {
			if (this.isLoaded || this.activeEffects.length > 0) {
				this.remove(effectManager);
			}
			this.lastAuraState = MapPreferences.aura;
			return;
		}

		// Check if already synced AND still present in EffectManager
		const stillPresent =
			this.isLoaded &&
			this.lastAuraState === MapPreferences.aura &&
			arraysEqual(this.activeEffects, desired) &&
			(typeof effectManager.has !== 'function' || desired.every(id => effectManager.has(gid, id)));

		if (stillPresent) {
			return;
		}

		// Remove previous aura effects before spawning the updated set
		this.remove(effectManager);

		for (let i = 0; i < desired.length; i++) {
			effectManager.spam({
				ownerAID: gid,
				ownerEntity: this.entity,
				position: this.entity.position,
				effectId: desired[i]
			});
		}

		this.activeEffects = desired.slice();
		this.isLoaded = true;
		this.lastAuraState = MapPreferences.aura;
	}

	/**
	 * Hide aura
	 */
	remove(effectManager) {
		if (this._removing) {
			return;
		}
		this._removing = true;
		try {
			const manager = effectManager || this._effectManager;
			const entity = this.entity;
			const toRemove =
				this.activeEffects.length > 0
					? this.activeEffects.slice()
					: isAuraOwnerEntity(entity)
						? ALL_AURA_EFFECT_IDS
						: [];

			// Clear local state before calling EffectManager so entity cleanup re-entry cannot recurse.
			this.free();

			if (manager && entity && entity.GID >= 0 && toRemove.length > 0) {
				manager.remove(null, entity.GID, toRemove);
			}
		} finally {
			this._removing = false;
		}
	}

	/**
	 * Reset local aura state
	 */
	free() {
		this.activeEffects.length = 0;
		this.isLoaded = false;
	}
}

/**
 * Export
 */
export default function init() {
	this.aura = new Aura(this);
}
