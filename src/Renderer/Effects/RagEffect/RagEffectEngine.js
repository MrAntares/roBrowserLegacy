/**
 * @module Renderer/Effects/RagEffect/RagEffectEngine
 *
 * Binds the client globals the converted effect code reads (CppRuntime
 * bindEngine) to roBrowser: the ground's height, actors by account id, the
 * player, the map, sounds, files, the status icons, effects launched from inside
 * an effect, actor tints and afterimages. EffectManager calls bindRagEffects
 * before its first RAG effect.
 */

import Client from 'Core/Client.js';
import { spriteScale } from 'DB/Jobs/JobClassification.js';
import Session from 'Engine/SessionStorage.js';
import EntityManager from 'Renderer/EntityManager.js';
import Altitude from 'Renderer/Map/Altitude.js';
import MapRenderer from 'Renderer/MapRenderer.js';
import Camera from 'Renderer/Camera.js';
import Sound from 'Audio/SoundManager.js';
import SPR from 'Loaders/Sprite.js';
import StatusIcons from 'UI/Components/StatusIcons/StatusIcons.js';
import PartyFriends from 'UI/Components/PartyFriends/PartyFriends.js';
import SkillList from 'UI/Components/SkillList/SkillList.js';
import StatusTable from 'DB/Status/StatusInfo.js';
import DB from 'DB/DBManager.js';
import SkillInfo from 'DB/Skills/SkillInfo.js';
import { bindEngine, imageTexture, setHotkeyScript } from './CppRuntime.js';
import { callHatScript, isHatEffect } from 'DB/Effects/HatEffectLoader.js';
import { bindSpriteLoader } from './SpriteResource.js';
import { STATUS_ICON_ROWS } from './StatusIconRows.js';
import RagEffectRenderer, { actorFor, releaseActor, setTintHook, toRoBrowserUnits } from './RagEffectRenderer.js';
import { registeredEffect } from './Effect.js';
import EffectRegistry from 'DB/Effects/EffectRegistry.js';
import ClientEffectRenderer from './ClientEffectRenderer.js';
import { effectLists } from './ClientEffect.js';
import { addWorldObject, fadeTint } from './ActorLookRenderer.js';
import { loadServiceOptions, serviceOption } from './ServiceOptions.js';
import { TT } from './gen/TalkType.gen.js';
import MapPreferences from 'Preferences/Map.js';
import ControlPreferences from 'Preferences/Controls.js';
import { stepFootprints } from './Footprints.js';
import { setFootprintHook } from 'Renderer/Entity/EntityRender.js';

let _bound = false;

/**
 * @param {object} EffectManager
 */
export function bindRagEffects(EffectManager) {
	if (_bound) {
		return;
	}
	_bound = true;
	setTintHook(fadeTint);
	// an entity removed for good ends the effects it launched
	EntityManager.setEffectRelease(releaseActor);
	// The footprints of Chase Walk and and Running's footprints
	setFootprintHook(stepFootprints);
	// the client's hotkey script: the hat effects and costume footprints, hatEffectTable's ids
	setHotkeyScript(callHatScript, isHatEffect);
	bindSpriteLoader(
		(path, onload, onerror) => Client.loadFile(path, onload, onerror),
		imageTexture,
		(spr, index) => {
			// the cache hands back the parsed SPR without its class
			if (!(spr instanceof SPR)) {
				Object.setPrototypeOf(spr, SPR.prototype);
			}
			return spr.getCanvasFromFrame(index);
		}
	);
	// /mineffect's saved choice (MapPreferences) over GameSettings.lub's default
	loadServiceOptions(
		(path, onload, onerror) => Client.loadFile(path, onload, onerror),
		() => [
			[TT.TT_MIN_EFFECT_ON_OFF, !!MapPreferences.mineffect],
			[TT.TT_QUICKSPELL_ON_OFF, !!ControlPreferences.quickspell],
			[TT.TT_QUICKSPELL2_ON_OFF, !!ControlPreferences.quickspell2]
		]
	);
	bindEngine({
		/** The service options getter, with GameSettings.lub's defaults */
		option: serviceOption,
		/** The skill's id name (WZ_EARTHSPIKE), which names its icon (item\WZ_EARTHSPIKE.bmp) */
		skillName(skill) {
			return SkillInfo[skill]?.Name ?? '';
		},
		/** Learned level of a skill from SkillList */
		skillLevel(skillId) {
			const ui = SkillList.getUI();
			const skill = ui && typeof ui.getSkillById === 'function' ? ui.getSkillById(skillId) : null;
			return (skill && skill.level) | 0;
		},
		/** The ground height at a client point: y up is negative, 5 units to a cell */
		terrainHeight(x, z) {
			return -Altitude.getCellHeight(x / 5 - 0.5, z / 5 - 0.5) * 5;
		},
		/**
		 * The cell rectangle for the GAT cell (column, row): the corners of its GND cell
		 * (10 units, two GAT cells a side) with the GAT cell's heights. The client centres the map
		 * (- width / 2); effect space here starts at its corner, as terrainHeight's.
		 */
		cellRectangle(column, row, out) {
			if (column < 0 || row < 0 || column >= Altitude.width || row >= Altitude.height) {
				return false;
			}
			const x0 = (column >> 1) * 10;
			const z0 = (row >> 1) * 10;
			const cell = Altitude.getCell(column, row);
			const corners = [x0, z0, x0 + 10, z0, x0, z0 + 10, x0 + 10, z0 + 10];
			for (let corner = 0; corner < 4; corner++) {
				out[corner * 3] = corners[corner * 2];
				out[corner * 3 + 1] = cell[corner] * 5;
				out[corner * 3 + 2] = corners[corner * 2 + 1];
			}
			return true;
		},
		/**
		 * The terrain cell corners: the GAT cell (5 units) with its own corner heights, in the
		 * order left-top, right-top, left-bottom, right-bottom (effect space starts at the map's corner)
		 */
		terrainCellCorners(column, row, out) {
			if (column < 0 || row < 0 || column >= Altitude.width || row >= Altitude.height) {
				return false;
			}
			const cell = Altitude.getCell(column, row);
			const corners = [column, row, column + 1, row, column, row + 1, column + 1, row + 1];
			for (let corner = 0; corner < 4; corner++) {
				out[corner * 3] = corners[corner * 2] * 5;
				out[corner * 3 + 1] = cell[corner] * 5;
				out[corner * 3 + 2] = corners[corner * 2 + 1] * 5;
			}
			return true;
		},
		actorByAid(aid) {
			const entity = EntityManager.get(aid);
			return entity ? actorFor(entity) : null;
		},
		get player() {
			return Session.Entity ? actorFor(Session.Entity) : null;
		},
		get accountId() {
			return Session.AID;
		},
		get characterId() {
			return Session.GID;
		},
		isPvpMap() {
			return !!(Session.mapState && Session.mapState.partyRestricted);
		},
		isPartyMember(aid, onlineOnly) {
			return PartyFriends.isPartyAccount ? PartyFriends.isPartyAccount(aid, onlineOnly) : false;
		},
		/**
		 * Spawn on an actor (effect family): played through EffectManager as a CEFFECT
		 * row is, so it ticks and draws with the others; the actor's position is the effect's own
		 */
		hasClientEffect(effectId) {
			return effectLists.HasAllocator(effectId);
		},
		findClientEffect(aid, effectId) {
			return effectLists.Find(aid, effectId);
		},
		/** Retire(actor, id): the first such effect on the actor; or (actor, instance, id): that instance's */
		retireClientEffect(aid, effectId, instance) {
			const effect = instance
				? effectLists.FindInstance(aid, instance, effectId)
				: effectLists.Find(aid, effectId);
			if (effect) {
				effectLists.Retire(effect);
			}
		},
		/** Retire(effect, removeActive): that effect */
		retireClientEffectObject(effect) {
			effectLists.Retire(effect);
		},
		spawnClientEffect(aid, effectId, position, sourceActor, frame, reuse, instance) {
			const entity = aid ? EntityManager.get(aid) : null;
			const resolved = EffectRegistry.resolve(effectId);
			const fallback = resolved.fallback || (!resolved.isClientEffect ? resolved.rows : null);
			if (!effectLists.HasAllocator(effectId)) {
				if (resolved.rows && resolved.rows.length > 0 && !resolved.isClientEffect) {
					EffectManager.spam({
						effectId,
						ownerAID: aid,
						ownerEntity: entity,
						position: entity ? entity.position : position ? toRoBrowserUnits(position) : null,
						startTick: Date.now()
					});
				}
				return null;
			}
			const Params = {
				effect: { type: 'CEFFECT', fallback },
				Inst: {
					effectID: effectId,
					// at a point of the map (no actor): no position, as a map's effects, since
					// EffectManager's 20 cell culling would measure from [0, 0, 0] and never tick it;
					// the effect's own range check
					position: entity ? entity.position : null,
					clientPosition: entity ? undefined : position,
					startTick: Date.now()
				},
				Init: {
					ownerAID: aid,
					ownerEntity: entity,
					sourceActor: sourceActor || 0,
					frame: frame ?? -1,
					reuse: reuse || 0,
					instance: instance || 0
				}
			};
			const renderer = new ClientEffectRenderer(Params);
			if (!renderer.effect) {
				// null, or the retained effect another renderer already ticks
				if (!renderer.spawned && fallback) {
					EffectManager.spamFallback(Params);
				}
				return renderer.spawned || null;
			}
			EffectManager.add(renderer, Params);
			return renderer.effect;
		},
		/** the job tables GetSkillFactor and IsDoramJob read */
		isBaby(job) {
			return DB.isBaby(job);
		},
		/** GetSkillFactor itself, with the client's own baby job list */
		skillFactor(job) {
			return spriteScale(job);
		},
		isDoram(job) {
			return DB.isDoram(job);
		},
		get mapName() {
			return MapRenderer.currentMap;
		},
		/** twoPass = the RSW's flag */
		get twoPass() {
			return MapRenderer.renderFlag === 1;
		},
		/**
		 * Waves and 2D data: x, y, z from the player (client units); silent from the
		 * maximum distance, quieter by minimum / distance beyond the minimum
		 */
		playSound(name, x, y, z, maximumDistance = 250, minimumDistance = 40, scale = 1) {
			const distance = Math.hypot(Math.hypot(x, z), y);
			if (distance >= maximumDistance) {
				return;
			}
			const attenuation = distance > minimumDistance ? minimumDistance / distance : 1;
			Sound.play(name.replace(/\\/g, '/'), attenuation * scale);
		},
		/** The MM_QUAKE message: the screen shake an effect asks for (duration in ms) */
		quake(duration) {
			Camera.setQuake(Date.now(), duration);
		},
		loadFile(path, onload, onerror) {
			// a .str's parse (Client.js) loads its textures at once from data/texture/effect/<texturePath>: give it
			// the .str's own folder, where they are (the client's texture prefix), not the effect folder's root
			const str = /^data\/texture\/effect\/(.*\/)?[^/]+\.str$/i.exec(path);
			Client.loadFile(path, onload, onerror, str ? { texturePath: str[1] || '' } : {});
		},
		/**
		 * LaunchEffect / Spawn: a converted effect on
		 * the actor, as the client launches an effect
		 */
		spawnEffect(owner, effectId, deltaPos) {
			const resolved = EffectRegistry.resolve(effectId);
			const fallback = resolved.fallback || (!resolved.isClientEffect ? resolved.rows : null);
			if (!registeredEffect(effectId)) {
				if (resolved.rows && resolved.rows.length > 0 && !resolved.isClientEffect) {
					const entity = owner && owner.entity ? owner.entity : null;
					const pos = entity
						? entity.position
						: owner && owner.render
							? toRoBrowserUnits(owner.render.position)
							: null;
					if (pos || entity) {
						EffectManager.spam({
							effectId,
							ownerAID: entity ? entity.GID : owner && owner.render ? owner.render.accountId : 0,
							ownerEntity: entity,
							position: pos,
							startTick: Date.now()
						});
					}
				}
				return null;
			}
			const renderer = RagEffectRenderer.spawn(owner, effectId, deltaPos);
			if (fallback) {
				renderer.params.effect.fallback = fallback;
				renderer.params.Inst.onFallback = EffectManager.spamFallback;
			}
			EffectManager.add(renderer, renderer.params);
			return renderer.effect;
		},
		/** afterimages: frozen copies of the actor's entity */
		addWorldObject,
		/** the player's statuses with an icon (the client's status effect list) */
		activeStatuses() {
			return StatusIcons.getActive();
		},
		/**
		 * The client's status icon table: the status's icon in the column's row
		 * `type`: its StateIconImgList row (the Lua tables roBrowser loaded),
		 * else the client's built-in table (StatusIconRows), else none
		 */
		statusIconName(id, type) {
			const info = StatusTable[id];
			if (info && info.icon && info.iconPriority === type) {
				return `effect\\${info.icon}`;
			}
			const taekwon = !!(Session.Entity && DB.isTaeKwon(Session.Entity._job));
			for (const [row, file, taekwonFile] of STATUS_ICON_ROWS[id] || []) {
				if (row === type) {
					return taekwon && taekwonFile ? taekwonFile : file;
				}
			}
			return null;
		}
	});
}
