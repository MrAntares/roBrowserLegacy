/**
 * @module Renderer/Effects/RagEffect/RagEffectRenderer
 *
 * Plays an effect id ported from the official client's effect code
 * through roBrowser's EffectManager.
 *
 * Effect table entry: { type: 'RAG' } (EffectManager.spam). The master runs on
 * the client's clock, a tick every 16 ms, catching up on the ticks elapsed since
 * the last frame; its primitives' triangles go to PrimRenderQueue, drawn once
 * per pass in afterRender.
 */

import { createEffect } from './Effect.js';
// the effect ids written for roBrowser (registerRagEffect), in place of the converted effect's cases
import '../Rag/ActorMark.js';
import '../Rag/StrEffect.js';
import '../Rag/SpriteEffect.js';
import '../Rag/CastRing.js';
import '../Rag/RisingFan.js';
import '../Rag/Blind.js';
import '../Rag/SkillAura.js';
import '../Rag/FanBeam.js';
import '../Rag/GroundSong.js';
import '../Rag/SkillIcon.js';
import '../Rag/GlowAura.js';
import '../Rag/GroundHalo.js';
import '../Rag/KyrieGuard.js';
import '../Rag/Spray.js';
import '../Rag/SpiritSphere.js';
import '../Rag/SkyCloud.js';
import '../Rag/StatusChange.js';
import '../Rag/ThrowItem.js';
import '../Rag/LineStreak.js';
import '../Rag/Pressure.js';
import '../Rag/PulseWall.js';
import '../Rag/Footprints.js';
import '../Rag/SoulBreaker.js';
import '../Rag/MonsterSprites.js';
import '../Rag/GroundGlow.js';
import '../Rag/PoisonSmoke.js';
import '../Rag/StormKick.js';
import '../Rag/FloorColumns.js';
import '../Rag/RisingOrbs.js';
import '../Rag/HitPlates.js';
import '../Rag/FacingSprite.js';
import '../Rag/TetraVortex.js';
import '../Rag/GumgangBubbles.js';
import '../Rag/HitLine.js';
import '../Rag/PrimeCharge.js';
import '../Rag/LightPrints.js';
import '../Rag/LineLink.js';
import '../Rag/AgilityUp.js';
import '../Rag/ShieldBoomerang.js';
import '../Rag/Twilight.js';
import '../Rag/RisingBubbles.js';
import '../Rag/SlashFan.js';
import '../Rag/EnergyDrain.js';
import '../Rag/SoulStrike.js';
import '../Rag/CharacterOnly.js';
import '../Rag/Dance.js';
import '../Rag/IncAgility.js';
import '../Rag/Sight.js';
import '../Rag/Endure.js';
import '../Rag/ScreenHit.js';
import '../Rag/SpreadWalls.js';
import '../Rag/Fireballs.js';
import '../Rag/Fireworks.js';
import '../Rag/BodyTint.js';
import '../Rag/ActorCopies.js';
import '../Rag/TextureSheet.js';
import '../Rag/Heal.js';
import '../Rag/Spike.js';
import '../Rag/Body.js';
import '../Rag/LevelSlash.js';
import '../Rag/Confetti.js';
import '../Rag/Melody.js';
import '../Rag/FeatherRing.js';
import '../Rag/FloatingDust.js';
import '../Rag/NoteFlurry.js';
import '../Rag/HealBubbles.js';
import '../Rag/LightSphere.js';
import '../Rag/ColdThrow.js';
import '../Rag/TeiHit.js';
import '../Rag/StormLight.js';
import '../Rag/FirstAid.js';
import '../Rag/GroundSprite.js';
import '../Rag/Maple.js';
import '../Rag/SuperAngel.js';
import '../Rag/Mavka.js';
import '../Rag/MagnumBreak.js';
import '../Rag/CallZone.js';
import '../Rag/TeleportRings.js';
import '../Rag/DoubleRing.js';
import '../Rag/FrostMotes.js';
import '../Rag/QuadRings.js';
import '../Rag/CloudTrail.js';
import '../Rag/PoisonGrid.js';
import '../Rag/SaintWing.js';
import '../Rag/ElectricRing.js';
import '../Rag/ElectricArc.js';
import '../Rag/ShockwaveRing.js';
import '../Rag/FloorSlash.js';
import '../Rag/Cylinder.js';
import '../Rag/SlashSpin.js';
import '../Rag/BubbleDrop.js';
import '../Rag/BottomDust.js';
import '../Rag/ChargeFan.js';
import '../Rag/MeleeHit.js';
import '../Rag/ColoredFlash.js';
import '../Rag/Peong.js';
import '../Rag/WaterFade.js';
import '../Rag/Scatter.js';
import '../Rag/Asura.js';
import '../Rag/Stretch.js';
import '../Rag/FireThrow.js';
import '../Rag/InfraredScan.js';
import '../Rag/HalfSphere.js';
import '../Rag/CartSparks.js';
import '../Rag/HermodeCube.js';
import '../Rag/Ripple.js';
import '../Rag/ScreenFlash.js';
import '../Rag/Rainbow.js';
import '../Rag/OrbitParticle.js';
import '../Rag/CrossStreak.js';
import '../Rag/DriftParticle.js';
import '../Rag/TwinkleRing.js';
import '../Rag/SoulLight.js';
import '../Rag/Portal.js';
import '../Rag/FreezeSphere.js';
import '../Rag/Sma.js';
import '../Rag/LinkParticle.js';
import '../Rag/SoulLink.js';
import '../Rag/Blast.js';
import '../Rag/HomingBlade.js';
import '../Rag/FoldingRibbon.js';
import '../Rag/ColdHit.js';
import '../Rag/AttackEnergy2.js';
import '../Rag/SmaRing.js';
import '../Rag/GroundSample.js';
import '../Rag/MelodyBeam.js';
import '../Rag/FlowerCast.js';
import '../Rag/GrandCross.js';
import '../Rag/FireSplash.js';
import '../Rag/KingsGrace.js';
import '../Rag/AcidDemon.js';
import '../Rag/BottomOut.js';
import '../Rag/GThunder.js';
import '../Rag/DigitalSpace.js';
import '../Rag/Kouenka.js';
import '../Rag/FrostMisty.js';
import '../Rag/GlowColumn.js';
import { initQueue, clearQueues, flush, flushOverUI } from './PrimRenderQueue.js';
import {
	makeStruct,
	vset,
	vec3,
	setView,
	viewport,
	pendingResources,
	syncStatuses,
	renderTwoPass,
	RenderObjectDefaults,
	g_texMgr,
	g_effectMgr,
	g_session,
	CellCenterX,
	CellCenterZ
} from './CppRuntime.js';
import { EF } from './RagEffectData.js';

/**
 * The status texts the client draws (EF_STATUS_*_UP/DOWN). It sizes the text once, from the texture,
 * on its first frame; the client loads textures synchronously, roBrowser does not, so a text used for the first
 * time drew at size 0 (March of Prontera's "P.ATK UP!", 2026-12-07). Loaded with the queue, they have their size by
 * then.
 */
const STATUS_TEXTS = [
	'C_rate_Down',
	'C_rate_Up',
	'H_plus_Down',
	'H_plus_Up',
	'Mres_Down',
	'Mres_Up',
	'P_atk_Down',
	'P_atk_S_matk_Up',
	'P_atk_Up',
	'Res_Down',
	'Res_Up',
	'S_matk_Down',
	'S_matk_Up'
].map(name => 'effect\\status_effect\\' + name + '.bmp');
import { pendingSprites } from './SpriteResource.js';
import { ActorGeometry, ObjectGeometry } from './ObjectGeometry.js';
import { StatusChangeMethods } from '../Status/StatusChangeEffects.js';
import { SkillMessageMethods } from '../Skill/SkillMessage.js';
import Camera from 'Renderer/Camera.js';
import DB from 'DB/DBManager.js';
import PerfProbe from 'Core/PerfProbe.js';
import StatusConst from 'DB/Status/StatusState.js';
import Renderer from 'Renderer/Renderer.js';
import Damage from 'Renderer/Effects/Damage.js';
import { skillClassPose } from 'DB/Skills/StatePose.js';

/** ST_NATURE_PROTECTION, the tree */
const ST_NATURE_PROTECTION = 81;

/** the option bits of a mount (EntityState's RIDING): peco, dragons, warg, Madogear */
const RIDING_STATES =
	StatusConst.EffectState.RIDING |
	StatusConst.EffectState.DRAGON1 |
	StatusConst.EffectState.DRAGON2 |
	StatusConst.EffectState.DRAGON3 |
	StatusConst.EffectState.DRAGON4 |
	StatusConst.EffectState.DRAGON5 |
	StatusConst.EffectState.WUGRIDER |
	StatusConst.EffectState.MADOGEAR;

/**
 * The sprite side of a status (the actor setters StatusChange calls): roBrowser's entity does it
 * (Engine/MapEngine/Entity.js), so on the stand-in they do nothing
 */
const SPRITE_SETTERS = Object.fromEntries(
	[
		'SetState',
		'WeaponActionBase',
		'SetTransformJob',
		'SetRiding',
		'SetSprRobe',
		'SetImfFileName',
		'SetHeadPaletteName',
		'SetBodyPaletteName',
		'SetBodyPalette',
		'SetInstantValue',
		// the level auras are roBrowser's (EntityAura.js)
		'UpdateMaxLevelAura',
		// the Druid / Alitea forms are roBrowser's (SkillActions.js applyAnimalForm); Nature Protection's tree is
		// the stand-in's own (ApplyNatureProtection)
		'SetShapeShift',
		'GetShapeShiftJob'
	].map(name => [name, () => {}])
);

/** @var {number} ms per tick of the client's effect clock: a 60 Hz timer keeps an integer frameFreq, 1000 / 60 = 16 ms (62.5 Hz) */
export const RAG_TICK_MS = 16;

/** most ticks run in one frame, so a long stall does not freeze the page */
const MAX_CATCH_UP = 30;

/** effect ids that threw, warned about once */
const _failed = new Set();

/** frame state for afterRender */
let _fog = null;

/**
 * A roBrowser position (cells, z up) in the client's world units: 5 to a cell,
 * y pointing down, from the cell's corner (roBrowser draws entities at cell + 0.5).
 *
 * @param {Array<number>} position
 * @return {object} vec3
 */
export function toClientUnits(position) {
	return {
		x: (position[0] + 0.5) * 5,
		y: -position[2] * 5,
		z: (position[1] + 0.5) * 5
	};
}

/**
 * A client point in roBrowser's units: the inverse of toClientUnits
 *
 * @param {object} point vec3
 * @return {Array<number>}
 */
export function toRoBrowserUnits(point) {
	return [point.x / 5 - 0.5, point.z / 5 - 0.5, -point.y / 5];
}

/** ACTORMESSAGE values the effects send their actor */
const AM_MASTER_DEAD = 24;
const AM_SETCOUNT = 44;
const AM_SETPOS = 14;
/** AM_SET_DURATION: the frames an effect lasts (AM_MAKE_BEGIN_SPELL / AM_MAKE_MAGIC_TARGET send delay / 16) */
const AM_SET_DURATION = 80;

/** EF_CHOOKGI, EF_CHOOKGI2, EF_CHOOKGI3: the spirit spheres, counted by AM_SETPOS */
const SPIRIT_IDS = new Set([228, 504, 629, 833]);
const AM_DELETE_EFFECT = 109;
const AM_MAKE_LASSITUDE_EFFECT = 152;
const AM_DELETE_LASSITUDE_EFFECT = 153;
const AM_MAKE_MISFORTUNE_EFFECT = 154;
const AM_DELETE_MISFORTUNE_EFFECT = 155;
const AM_MAKE_DEEPSILENCE_EFFECT = 156;
const AM_DELETE_DEEPSILENCE_EFFECT = 157;

/** The AM_MAKE_NUMBER message, and its MET_NUMBER_HEAL style */
const AM_MAKE_NUMBER = 88;
const MET_NUMBER_HEAL = 114;
const AM_MAKE_SLEEP_EFFECT = 69;
const AM_DELETE_SLEEP_EFFECT = 70;

/**
 * the message icon each AM_MAKE_*_EFFECT spawns: emotion.act action,
 * or a sprite of its own (Status-sleep, whose slot roBrowser's sleep shares: statusEffects[5])
 */
const MSG_ICONS = {
	[AM_MAKE_SLEEP_EFFECT]: { action: 0, uid: 'status-sleep', file: 'status-sleep' },
	[AM_MAKE_LASSITUDE_EFFECT]: { action: 5, uid: 'msg-lassitude' },
	[AM_MAKE_MISFORTUNE_EFFECT]: { action: 28, uid: 'msg-misfortune' },
	[AM_MAKE_DEEPSILENCE_EFFECT]: { action: 10, uid: 'msg-deepsilence' }
};
const AM_CHANGE_COLOR = 127;
const AM_RETURN_COLOR = 128;

/** The render object members of the stand-in actor */
const ACTOR_PROTOTYPE = Object.assign(
	{},
	RenderObjectDefaults,
	ObjectGeometry,
	ActorGeometry,
	SPRITE_SETTERS,
	StatusChangeMethods,
	// the client's skill message handling and no-action check (SkillDamage.js runs them)
	SkillMessageMethods,
	{
		/**
		 * The client's stacked effect setter: exclusiveEffects is a std::set, kept here as a
		 * sorted array; on, every effect of the set is taken off and put back with the new one
		 */
		SetStackedEffect(effectId, on) {
			const set = this.exclusiveEffects || (this.exclusiveEffects = []);
			if (on) {
				for (const id of set) {
					this.ApplyEffectState(id, false);
				}
				if (!set.includes(effectId)) {
					set.push(effectId);
					set.sort((a, b) => a - b);
				}
				for (const id of set) {
					this.ApplyEffectState(id, true);
				}
			} else {
				const index = set.indexOf(effectId);
				if (index !== -1) {
					set.splice(index, 1);
				}
				this.ApplyEffectState(effectId, false);
			}
		},

		/**
		 * The client's job sprite setter: EFST_DRESS_UP sets mountedState first, and 1 draws the JT_SUMMER2 outfit
		 * (EntityState.js costumeJob); the rest of the job's sprite is the entity's own
		 */
		SetSprJob() {
			const entity = this.entity;
			const dressUp = this.mountedState === 1;
			if (entity && !!entity._dressUp !== dressUp) {
				entity._dressUp = dressUp;
				entity.effectState = entity._effectState | 0;
			}
		},

		/**
		 * The client's madogear type setter (EFST_MADOGEAR_TYPE): the entity draws its Madogear under the armour's
		 * names for MADOGEAR_TYPE_ARMOR (EntityView's madogearArmorPath), so it loads its body again
		 */
		SetMadogearType(type) {
			this.madogearType = type;
			const entity = this.entity;
			if (!entity || (entity._madogearType | 0) === type) {
				return;
			}
			entity._madogearType = type;
			if (entity._job >= 0 && entity.files && entity.files.body) {
				entity.job = entity.costume || entity._job;
				entity.bodypalette = entity._bodypalette;
			}
		},

		/**
		 * The client's nature protection (EFST_NATURE_PROTECTION): the actor held in ST_NATURE_PROTECTION, the
		 * tree (the skill action's frame 5, StatePose's state 81), its motion locked (the state change leaves the state
		 * only to die: Entity's natureProtection lock)
		 */
		ApplyNatureProtection() {
			const entity = this.entity;
			if (!entity || entity.natureProtection || !entity.ACTION) {
				return;
			}
			const pose = skillClassPose(ST_NATURE_PROTECTION);
			entity.natureProtection = false;
			entity.setAction({
				action: entity.ACTION[pose.action],
				frame: pose.frames[0],
				repeat: false,
				play: true,
				next: false,
				sequence: { frames: pose.frames, interval: pose.interval, loop: false }
			});
			entity.natureProtection = true;
		},

		/** End of the saved shape shift: unlocked, standing again unless dead */
		ApplySavedShapeShift() {
			const entity = this.entity;
			if (!entity || !entity.natureProtection) {
				return;
			}
			entity.natureProtection = false;
			if (entity.ACTION && entity.action !== entity.ACTION.DIE) {
				entity.setAction({ action: entity.ACTION.IDLE, frame: 0, repeat: true, play: true, next: false });
			}
		},

		/** The actor's shape shift: the Druid's animal form (SkillActions' applyAnimalForm) */
		HasShapeShift() {
			return !!this.entity && (this.entity.shapeShift | 0) !== 0;
		},

		GetShapeShift() {
			return this.entity ? this.entity.shapeShift | 0 : 0;
		},

		/** The actor's effective job: the entity's job (its costume jobs are roBrowser's own) */
		GetEffectiveJob() {
			const entity = this.entity;
			return entity ? (entity._job ?? entity.job ?? 0) : 0;
		},

		/**
		 * The actor's name height: the head's height in sprite units, which head-attached
		 * screen effects (Dragonic Aura's buff, hat effects) rise by. 23 for a rider, 19 for a baby or a
		 * novice-line rider, 18 for anyone else (monsters, NPCs, Doram, Gunslinger/Rebellion/Night Watch).
		 */
		GetNameHeight() {
			const entity = this.entity;
			if (!entity || entity.objecttype !== 0) {
				return 18;
			}
			const job = entity._job ?? entity.job ?? 0;
			const riding = !!((entity._effectState | 0) & RIDING_STATES) || !!entity._allRidingState;
			if (!riding || DB.isDoram(job)) {
				return 18;
			}
			// the client's mount jobs (CHICKEN_B, MADOGEAR_B...) for a baby: 19
			if (DB.isBaby(job)) {
				return 19;
			}
			switch (job) {
				case 24: // JT_GUNSLINGER
				case 4215: // JT_REBELLION
				case 4306: // JT_NIGHT_WATCH
					return 18;
				case 0: // JT_NOVICE
				case 23: // JT_SUPERNOVICE
				case 4001: // JT_NOVICE_H
				case 4190: // JT_SUPERNOVICE2
				case 4307: // JT_HYPER_NOVICE
				case 4351: // JT_DRUID
				case 4353: // JT_KARNOS
				case 4355: // JT_ALITEA
					return 19;
				default:
					return 23;
			}
		},

		/** Whether an effect is visible */
		EffectVisible() {
			return this.render.visible !== 0 && this.render.enabled !== 0;
		},

		/** Whether an effect of this type is still on the actor */
		HasId(id) {
			const numericId = Number(id);
			if (
				(this.effectList || []).some(
					renderer => renderer && !renderer.needCleanUp && renderer.effectId === numericId
				)
			) {
				return true;
			}
			const aid = this.entity ? this.entity.GID : this.render ? this.render.accountId : 0;
			return aid ? _hasManagedEffect(aid, numericId) : false;
		},

		/**
		 * The actor messages effects send
		 * their actor: a tint, and ending an effect launched on it.
		 */
		SendMsg(sender, message, b, c, d) {
			const render = this.render;
			switch (Number(message)) {
				case AM_CHANGE_COLOR: {
					render.colorLocked = 1;
					const saved = render.savedTintChannels;
					if (saved.alpha === 0 && saved.red === 0 && saved.green === 0 && saved.blue === 0) {
						const argb = render.colorChannels;
						saved.alpha = argb.alpha;
						saved.red = argb.red;
						saved.green = argb.green;
						saved.blue = argb.blue;
					}
					const target = render.targetTintChannels;
					target.alpha = 0xff;
					target.red = Number(b) & 0xff;
					target.green = Number(c) & 0xff;
					target.blue = Number(d) & 0xff;
					render.color = (0xff000000 | (Number(b) << 16) | (Number(c) << 8) | Number(d)) >>> 0;
					break;
				}
				// the damage digits spawn from (sender, b, colour c, style d); the skill actions send MET_NUMBER_HEAL
				// numbers in a colour of their own: Soul Stealing's SP (0xFF0000FF, blue), the homunculus heal's
				// HP (0xFF00FF00). b -29999 draws nothing
				case AM_MAKE_NUMBER:
					if (this.entity && Number(d) === MET_NUMBER_HEAL && Number(b) !== -29999) {
						Damage.add(
							Number(b),
							this.entity,
							Renderer.sceneTick || Renderer.tick,
							null,
							Damage.TYPE.HEAL,
							Number(c) & 0xffffff
						);
					}
					break;
				case AM_RETURN_COLOR:
					render.savedTintColor = 0;
					render.colorLocked = 0;
					break;
				// AM_MAKE_*_EFFECT: the client's looping emotion.spr icons over the
				// head (MET_SILENCE_EFFECT action 10, MET_LASSITUDE_EFFECT 5, MET_MISFORTUNE_EFFECT 28), as
				// roBrowser draws its own silence icon (EntityState); AM_DELETE_*_EFFECT takes it off
				case AM_MAKE_SLEEP_EFFECT:
				case AM_MAKE_LASSITUDE_EFFECT:
				case AM_MAKE_MISFORTUNE_EFFECT:
				case AM_MAKE_DEEPSILENCE_EFFECT:
					if (this.entity) {
						const icon = MSG_ICONS[Number(message)];
						this.entity.attachments.add({
							frame: icon.action,
							file: icon.file || 'emotion',
							uid: icon.uid,
							// as the client's message effect does: 20 client units over the owner
							worldOffset: [0, 0, 4],
							repeat: true,
							depth: 5.0
						});
						// SetState(ST_SLEEP): the client breaks a monster's ice as it falls asleep
						if (
							Number(message) === AM_MAKE_SLEEP_EFFECT &&
							this.entity.objecttype === this.entity.constructor.TYPE_MOB &&
							this.entity.breakIceIfFrozen
						) {
							this.entity.breakIceIfFrozen();
						}
					}
					break;
				case AM_DELETE_SLEEP_EFFECT:
				case AM_DELETE_LASSITUDE_EFFECT:
				case AM_DELETE_MISFORTUNE_EFFECT:
				case AM_DELETE_DEEPSILENCE_EFFECT:
					if (this.entity) {
						this.entity.attachments.remove(MSG_ICONS[Number(message) - 1].uid);
					}
					break;
				case AM_DELETE_EFFECT: {
					const effectId = Number(b);
					const list = this.effectList || [];
					const index = list.findIndex(renderer => renderer.effectId === effectId);
					if (index !== -1) {
						list[index].effect.SendMsg(this, AM_MASTER_DEAD, 0, 0, 0, 0, 0, 0);
						list.splice(index, 1);
					} else {
						const aid = this.entity ? this.entity.GID : this.render ? this.render.accountId : 0;
						if (aid) {
							_removeManagedEffect(aid, effectId);
						}
					}
					break;
				}
			}
			return 0;
		}
	}
);

/**
 * The actor's attackMotion: the attack's hit frame, which the skill actions hold an effect to
 * (attackMotion * render.speed * 16 ms). roBrowser keeps the attack's whole motion (attack_speed); its hit
 * lands two thirds in.
 */
Object.defineProperty(ACTOR_PROTOTYPE, 'attackMotion', {
	get() {
		const entity = this.entity;
		const motion = entity && entity.attack_speed > 0 ? entity.attack_speed : 300;
		return (motion * 2) / 3 / 16 / (this.render.speed || 1);
	}
});

// The actor's charmType: the Soul Reaper / Shiranui charms' element (ZC_SPIRITS_ATTRIBUTE, kept on the entity)
Object.defineProperty(ACTOR_PROTOTYPE, 'charmType', {
	get() {
		return this.entity ? this.entity.charmType | 0 : 0;
	}
});

// The actor's stateFlags: the entity's effect state (option bits: hiding, cloaking, invisible…)
Object.defineProperty(ACTOR_PROTOTYPE, 'stateFlags', {
	get() {
		return this.entity ? this.entity._effectState | 0 : 0;
	}
});

/** called when an effect changes an actor's colour (the engine fades it back) */
let _onTint = () => {};
/** hooks to inspect/remove table-redirected effects managed by EffectManager */
let _hasManagedEffect = () => false;
let _removeManagedEffect = () => {};

/**
 * @param {function(object)} hook the actor whose colour an effect changed
 */
export function setTintHook(hook) {
	_onTint = hook;
}

/**
 * @param {{hasEffect?: function(number, number): boolean, removeEffect?: function(number, number)}} hooks
 */
export function setActorEffectHooks(hooks) {
	_hasManagedEffect = hooks && typeof hooks.hasEffect === 'function' ? hooks.hasEffect : () => false;
	_removeManagedEffect = hooks && typeof hooks.removeEffect === 'function' ? hooks.removeEffect : () => {};
}

/**
 * The actor's render.color (and its colorChannels view) over the entity's
 * _effectTint, one of the colours roBrowser multiplies into effectColor.
 */
function bindTint(actor, entity) {
	const tint = entity._effectTint;
	if (!tint) {
		return;
	}
	const byte = value => Math.round(Math.min(Math.max(value, 0), 1) * 255);
	Object.defineProperty(actor.render, 'color', {
		configurable: true,
		enumerable: true,
		get: () => ((byte(tint[3]) << 24) | (byte(tint[0]) << 16) | (byte(tint[1]) << 8) | byte(tint[2])) >>> 0,
		set: value => {
			const color = value >>> 0;
			tint[3] = (color >>> 24) / 255;
			tint[0] = ((color >>> 16) & 0xff) / 255;
			tint[1] = ((color >>> 8) & 0xff) / 255;
			tint[2] = (color & 0xff) / 255;
			if (typeof entity.recalculateBlendingColor === 'function') {
				entity.recalculateBlendingColor();
			}
			_onTint(actor);
		}
	});
}

/**
 * The actor an effect follows (its parent), standing in for the
 * roBrowser entity: a RenderObjectState and the few actor methods effects ask.
 *
 * @return {object}
 */
export function createEffectActor() {
	const render = makeStruct('RenderObjectState');
	render.isCharacter = 0; // not a character: its effects are always shown
	render.color = 0xffffffff; // the render object state: white, opaque
	// The actor's positionDelta (an entity's actor lifts its sprite: bindPositionDelta)
	return Object.assign(Object.create(ACTOR_PROTOTYPE), {
		render,
		entity: null,
		effectList: [],
		positionDelta: vec3(),
		// The actor members StatusChange keeps: the Tetra Vortex ball per slot, the stacked effects,
		// a player's virtue / appearance bits (Steel Body)
		movementState: [0, 0, 0, 0, 0],
		exclusiveEffects: [],
		virtue: 0,
		appearanceFlags: 0,
		alternateDoramAppearance: [0]
	});
}

/** the stand-in actor of each roBrowser entity */
const _actors = new WeakMap();

/**
 * The effect actor standing in for a roBrowser entity, at its current position
 *
 * @param {Entity} entity
 * @return {object}
 */
export function actorFor(entity) {
	let actor = _actors.get(entity);
	if (!actor) {
		actor = createEffectActor();
		actor.entity = entity;
		// The skill's range (0x42C), which the cell range effect reads from any owner: on a player the client
		// reads its imfName's capacity there (the player's std::string at 0x418), 15 for the short name it has
		Object.defineProperty(actor, 'range', {
			get: () => (entity.objecttype === 0 ? 15 : entity.range | 0),
			configurable: true
		});
		bindTint(actor, entity);
		bindPositionDelta(actor, entity);
		_actors.set(entity, actor);
		// EntityRender reads the actor's render.flags (an added body, a glow copy) and clears them after a draw
		Object.defineProperty(entity, '_effectActor', { value: actor, configurable: true, writable: true });
	}
	syncActor(actor);
	return actor;
}

/**
 * The AM_FASTMOVE message, which ZC_FASTMOVE sends the actor: a player's
 * Fallen Angel moves its feathers to the cell it snaps to, at the height the actor still has. Called before roBrowser
 * moves the entity (Entity.js onEntityFastMove); the after-image and the motion are roBrowser's own.
 *
 * @param {Entity} entity
 * @param {number} x the cell it moves to
 * @param {number} y
 */
export function fastMoveEffects(entity, x, y) {
	const actor = actorFor(entity);
	if (!g_session.IsPlayerJob(actor.GetEffectiveJob(-1))) {
		return;
	}
	const fallenAngel = g_effectMgr.Find(actor.render.accountId, EF.EF_FALLEN_ANGEL);
	if (fallenAngel) {
		fallenAngel.SetPosition(vec3(CellCenterX(x), actor.render.position.y, CellCenterZ(y)));
	}
}

/**
 * Destroying an actor sends AM_MASTER_DEAD to each effect it launched, and a
 * effect with no parent ends (OnProcess). Removing a skill deletes it right after AM_DISAPPEAR,
 * so the effects a unit launches on itself (Magma Eruption's, Ice Mine's processing loops) end with it.
 *
 * @param {Entity} entity
 */
export function releaseActor(entity) {
	const actor = _actors.get(entity);
	if (!actor || !actor.effectList) {
		return;
	}
	for (const renderer of actor.effectList) {
		if (renderer.effect) {
			renderer.effect.SendMsg(actor, AM_MASTER_DEAD, 0, 0, 0, 0, 0, 0);
		}
	}
	actor.effectList = [];
}

/**
 * The actor's positionDelta, which its state processing adds to its position: its y
 * (client units, up is negative) lifts the entity's sprite (_effectLift, cells, up is positive)
 */
function bindPositionDelta(actor, entity) {
	const delta = { x: 0, z: 0 };
	Object.defineProperty(delta, 'y', {
		enumerable: true,
		get: () => -(entity._effectLift || 0) * 5,
		set: value => {
			entity._effectLift = -value / 5;
		}
	});
	actor.positionDelta = delta;
}

/** the actor's position, from its entity */
function syncActor(actor) {
	const entity = actor.entity;
	if (entity) {
		// a player sets isCharacter; the client's state change clears render.enabled on
		// Hide (state bit 1) and render.visible and enabled on Cloak (bit 2): the effect visibility check then
		// hides the effects of another player who is hidden or cloaked
		const render = actor.render;
		const state = entity._effectState | 0;
		render.isCharacter = entity.objecttype === 0 ? 1 : 0;
		render.accountId = entity.GID >>> 0;
		render.visible = state & 0x4 ? 0 : 1;
		render.enabled = state & 0x6 ? 0 : 1;
		// The actor's render.angle: (server direction + 4) * 45, with roBrowser's direction
		// (4 - server direction) & 7. The hit effects (Hit1..Hit6) spray toward 180 - angle.
		if (typeof entity.direction === 'number') {
			// an effect that turns its actor (EF_AUTOSHADOWSPELL_ACTIVE's and EF_CASTSPIN's spin, EF_FALCONASSAULT's
			// target) changes render.angle between syncs: the entity faces the way it turned. Otherwise the angle
			// follows the entity's direction whenever roBrowser turns it.
			if (actor.syncedDirection === entity.direction && actor.syncedAngle !== undefined) {
				if (render.angle !== actor.syncedAngle) {
					entity.direction = (8 - Math.round(render.angle / 45)) & 7;
				}
			} else {
				render.angle = ((8 - entity.direction) & 7) * 45;
			}
			actor.syncedAngle = render.angle;
			actor.syncedDirection = entity.direction;
			// previousAnimation, the action drawn: action * 8 + the direction on screen
			// (EntityRender), which the skill actions flip an effect by (% 8 >= 4: facing right)
			render.previousAnimation = (entity.action | 0) * 8 + ((Camera.direction + entity.direction + 8) % 8);
			// animation, the action's first direction: previousAnimation - animation is the
			// direction on screen (Axe Stomp's crack picks its file by it)
			render.animation = (entity.action | 0) * 8;
		}
		// The render.speed: the body action's Speed (EntityRender's calcAnimation). Not while a
		// skill message sets the caster's state (SkillDamage.playerSkillMotion): ProcessSkillMessage reads
		// scene->player, which syncs the local player's actor between its SetState and the hit delay
		if (!actor.skillMotionActive) {
			render.speed = entity._renderSpeed || 1;
		}
	}
	if (actor.entity && actor.entity.position) {
		vset(actor.render.position, toClientUnits(actor.entity.position));
		// The actor's state processing adds positionDelta to its position: effects on it follow
		if (actor.entity._effectLift) {
			actor.render.position.y -= actor.entity._effectLift * 5;
		}
	}
}

export default class RagEffectRenderer {
	/**
	 * @param {object} Params EffectManager parameters
	 */
	constructor(Params) {
		// EffectManager keeps this position on the entity
		this.position = Params.Inst.position;
		// an effect placed on its owner's entity plays on that actor:
		// its tints and afterimages are the entity's
		const owner = Params.Init && Params.Init.ownerEntity;
		const onOwner = owner && owner.position && Params.Inst.position === owner.position;
		this.parent = Params.Inst.parentActor || (onOwner ? actorFor(owner) : createEffectActor());
		this.followParent = !!Params.Inst.parentActor || !!onOwner;
		if (this.followParent && this.parent.effectList) {
			// The actor's effectList: the effects still playing on the actor (AM_DELETE_EFFECT)
			this.parent.effectList = this.parent.effectList.filter(other => !other.needCleanUp);
			this.parent.effectList.push(this);
		}
		this.deltaPos = Params.Inst.deltaPos || vec3();
		// a map's effect the record's point in client units, and its parameters (AM_SETPARAM)
		this.clientPosition = Params.Inst.clientPosition || null;
		this.param = Params.Inst.param || null;
		// AM_SETCOUNT the launcher sends after LaunchEffect (EF_TOPRANK's rank)
		const count = typeof Params.Inst.count === 'number' ? Params.Inst.count : Params.Init && Params.Init.count;
		this.count = typeof count === 'number' ? count : null;
		// a cast's aura and lock-on circle last the cast: Init.castDuration ms, sent as delay / 16 frames
		const castDuration = Params.Init && Params.Init.castDuration;
		this.stateDuration = castDuration > 0 ? Math.trunc(castDuration / 16) : null;
		// the spirit spheres' count, sent as AM_SETPOS's x (EF_CHOOKGI, EF_CHOOKGI2, EF_CHOOKGI3)
		const spirits = Params.Init && Params.Init.spiritNum;
		this.spiritCount = typeof spirits === 'number' && SPIRIT_IDS.has(Number(Params.Inst.effectID)) ? spirits : null;
		this.effectId = Number(Params.Inst.effectID); // the effect viewer gives a string
		this.startTick = Params.Inst.startTick;
		this.ticks = 0;
		this.syncParent();
		this.effect = this.launch();

		// .str animations load in the background: start again once they are in
		const pending = pendingResources();
		if (pending.length) {
			this.waiting = true;
			// the messages the launcher sends the first effect (AM_SET_DURATION after
			// launching it): the new one gets them too
			const first = this.effect;
			const sent = [];
			if (first && first.SendMsg) {
				const send = first.SendMsg;
				first.SendMsg = (...args) => {
					sent.push(args);
					return send.apply(first, args);
				};
			}
			Promise.all(pending).then(() => {
				this.effect = this.launch();
				for (const args of sent) {
					this.effect.SendMsg(...args);
				}
				this.waiting = false;
				this.restart = true;
			});
		}
	}

	/**
	 * A converted effect launched from inside another
	 *
	 * @param {object} owner the actor that launches it
	 * @param {number} effectId
	 * @param {object} [deltaPos] vec3
	 * @return {RagEffectRenderer} with its EffectManager parameters in .params
	 */
	static spawn(owner, effectId, deltaPos) {
		const params = {
			effect: { type: 'RAG' },
			Inst: {
				effectID: effectId,
				// an owner with no entity (a launcher at a cell: Storm Gust's blizzard) keeps its client point:
				// EffectManager culls by this position, which at the map's corner hid the effect
				position:
					owner && owner.entity
						? owner.entity.position
						: owner && owner.render
							? toRoBrowserUnits(owner.render.position)
							: [0, 0, 0],
				parentActor: owner || null,
				deltaPos: deltaPos ? { x: deltaPos.x, y: deltaPos.y, z: deltaPos.z } : vec3(),
				startTick: Date.now()
			},
			Init: {}
		};
		const renderer = new RagEffectRenderer(params);
		renderer.params = params;
		return renderer;
	}

	/** Launches the effect, then the parameters the launcher sends (AM_SETPARAM) */
	launch() {
		const effect = createEffect(this.parent, this.effectId, this.deltaPos);
		if (this.param) {
			for (let i = 0; i < 4; ++i) {
				effect.state.param[i] = Math.fround(this.param[i]);
			}
		}
		if (this.count !== null) {
			effect.SendMsg(null, AM_SETCOUNT, 0, this.count, 0, 0, 0, 0);
		}
		if (this.spiritCount !== null) {
			effect.SendMsg(null, AM_SETPOS, 0, vec3(this.spiritCount, 0, 0), 0, 0, 0, 0);
		}
		if (this.stateDuration !== null) {
			effect.SendMsg(null, AM_SET_DURATION, 0, this.stateDuration, 0, 0, 0, 0);
		}
		return effect;
	}

	/** the parent's position this tick: its entity's, or the effect's own */
	syncParent() {
		if (this.followParent) {
			syncActor(this.parent);
		} else if (this.clientPosition) {
			vset(this.parent.render.position, this.clientPosition);
		} else if (this.position) {
			vset(this.parent.render.position, toClientUnits(this.position));
		}
	}

	init() {
		this.ready = true;
	}

	reset() {
		this.ready = false;
		this.needInit = true;
	}

	free() {
		this.needCleanUp = true;
		this.ready = false;
	}

	/**
	 * @param {object} gl
	 * @param {number} tick
	 */
	render(gl, tick) {
		if (this.waiting) {
			return;
		}
		if (this.restart) {
			this.restart = false;
			this.startTick = tick;
			this.ticks = 0;
		}
		if (this.resume) {
			// the effect stood still while its sprites loaded: it goes on from where it was
			this.resume = false;
			this.startTick = tick - this.ticks * RAG_TICK_MS;
		}
		if (tick < this.startTick) {
			return;
		}
		const perfOn = PerfProbe.enabled;
		const ragT0 = perfOn ? performance.now() : 0;
		const due = Math.min(Math.floor((tick - this.startTick) / RAG_TICK_MS) + 1, this.ticks + MAX_CATCH_UP);
		if (due - this.ticks >= MAX_CATCH_UP) {
			// a long stall (hidden tab): no catching up on what nobody saw, or the backlog would play back
			// at MAX_CATCH_UP ticks a frame (the client runs every missed tick in one frame)
			this.startTick = tick - this.ticks * RAG_TICK_MS;
		}
		try {
			while (this.ticks < due) {
				this.ticks++;
				this.syncParent();
				if (!this.effect.tick()) {
					this.needCleanUp = true;
					return;
				}
				// a sprite asked for this tick is not in yet: wait for it (the client loads it at once)
				const sprites = pendingSprites();
				if (sprites.length) {
					this.waiting = true;
					Promise.all(sprites).then(() => {
						this.waiting = false;
						this.resume = true;
					});
					break;
				}
			}
			this.effect.draw();
			this._drewOnce = true;
		} catch (error) {
			// converted code reaching something roBrowser does not provide yet: end this effect only
			this.needCleanUp = true;
			const onFallback = this._Params?.Inst?.onFallback || this._Params?.effect?.onFallback;
			if (!this._drewOnce && !this._fallbackTriggered && typeof onFallback === 'function') {
				this._fallbackTriggered = true;
				onFallback(this._Params);
			}
			// and do not start it again: a persistent one (a skill unit's) would fail again every frame
			if (this._Params && this._Params.Inst) {
				this._Params.Inst.persistent = false;
				this._Params.Inst.repeatEnd = false;
			}
			if (!_failed.has(this.effect.state.type)) {
				_failed.add(this.effect.state.type);
				console.warn(`[RagEffect] effect ${this.effect.state.type} stopped:`, error);
			}
		} finally {
			if (perfOn) {
				PerfProbe.addEffectTime('Rag:' + this.effectId, performance.now() - ragT0, 1, 1);
			}
		}
	}

	static init(gl) {
		initQueue(gl);
		for (const name of STATUS_TEXTS) {
			g_texMgr.Load(name);
		}
		this.ready = true;
		// processed before the entities: what the client draws before the actors' sprites is drawn then
		// (afterRender), the rest after them (flushLate, from MapRenderer)
		this.renderBeforeEntities = true;
	}

	/**
	 * EffectManager calls this whenever the last effect of the kind ends: the
	 * queue keeps its program and textures for the next one (the client's
	 * texture manager keeps them too), only the triangles go.
	 */
	static free() {
		clearQueues();
		this.ready = false;
	}

	/**
	 * The frame's camera becomes the client's view and viewport: effects
	 * project their vertices to the screen as the client does.
	 */
	static beforeRender(gl, modelView, projection, fog) {
		_fog = fog;
		syncStatuses();
		const canvas = gl.canvas;
		setView(
			modelView,
			projection,
			canvas.clientWidth || gl.drawingBufferWidth,
			canvas.clientHeight || gl.drawingBufferHeight
		);
	}

	static afterRender(gl) {
		flush(gl, viewport(), _fog, renderTwoPass(), 'early');
	}

	/** the queues the client draws after the actors' sprites: MapRenderer calls it once the entities are drawn */
	static flushLate(gl) {
		if (_fog) {
			flush(gl, viewport(), _fog, renderTwoPass(), 'late');
		}
	}

	/** what the client draws over its windows (a window's effects, the dimming behind them): UiOverlay.js */
	static flushOverUI(gl) {
		flushOverUI(gl, viewport());
	}
}

/** before EffectManager adds the first one (it reads this then): see init */
RagEffectRenderer.renderBeforeEntities = true;

/**
 * The client's world render has the scene's objects render, the actors' effects with them, before
 * the client's effect manager draws its effects (ClientEffectRenderer): their quads reach the shared queues first,
 * so All in the Sky's characters (an EZ2STR effect) lie over the turquoise cast cone (EF_BEGINSPELL_N8)
 */
RagEffectRenderer.renderOrder = -1;
