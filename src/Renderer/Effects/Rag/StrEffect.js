/**
 * Renderer/Effects/Rag/StrEffect.js
 *
 * The effect ids the client draws with nothing but a .str animation over the actor (CRagEffect::EZ2STROnlyEffect
 * and the cases that call its ProcessEZ2STR alone): level ups, potions, foods, the hit sparks of the elements, the
 * status attacks, Strip, the Sage's spells, the crafting results, the item and firecracker animations, Freeze,
 * Stone Curse, Devotion, Concentration, Two-Hand and Spear Quicken, Dragon Fear, Lord of Vermilion, Self-Destruction,
 * Masquerade, Crash Axe and Crash Earth, Cart Revolution (with Blast's cartBlast), Ignition Break (with a skill aura), Meteor Storm, Glass Wall (with its walls, and its rising columns:
 * Heal's raiseColumns), Storm Gust (with Spike's stormSpikes), Reject Sword (with
 * Body's rejectSword), job level 50 (with LevelSlash's cutSlashes), Self-Destruction's
 * explosion (with Hit2's sparks), Signum Crucis (with ScreenFlash's signum: a disc and sparks over the character),
 * Aspersio (with OrbitParticle's aspersio: falling drops) and so on, 221 ids in all.
 *
 * Written for roBrowser to play what the official client plays. It is the map .str player (MapStrEffect), which
 * is checked quad by quad against the reference port of the client's EZ2 player, given each id's .str and cue;
 * tests/renderer/StrEffectDiff.test.js checks every id here against the reference port of its CRagEffect case,
 * frame by frame, sounds included, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What each id does (STR_EFFECTS):
 * - plays its .str (some pick one of several at random, Bubble1 to Bubble4 and the like, with the client's rand()),
 *   80 pixels above the actor's point on the screen (some at another offset), once (Dust Storm 11 times, some for
 *   as long as they last);
 * - when it is over the effect ends, or (some ids) goes on to its time doing nothing, or starts it over;
 * - some play sounds on given ticks (cues): from where the actor is then, or from where the effect was put,
 *   level with the player or so many units up; the Holy Cross sound at the player;
 * - Masquerade's curses (EF_ENERVATION to EF_ENERVATION6) also drop tinted sparkles onto their actor every other
 *   tick (StatusChange's Sparkle);
 * - Lord Knight's Concentration tints its actor yellow every tick, the Archer's (EF_CONCENTRATION2) blue from its 10th
 *   to its 40th tick; the Quickens last 9999 ticks; Dragon Fear and Lord of Vermilion shake the screen on given
 *   ticks; Self-Destruction plays where it is aimed (its target), not over its actor;
 * - the elemental hit sparks (fire, wind, earth, holy) and the Fire Wall also play on frames with no tick of the
 *   client's clock, as the client's master lets them.
 */

import { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { makeStruct, vec3 } from '../RagEffect/CppRuntime.js';
import { MapStrEffect, animationChoices, pickAnimation } from '../Emitter/MapStrEffect.js';
import { Sparkle } from './StatusChange.js';
import { spreadAura } from './SkillAura.js';
import { raiseWalls } from './TextureSheet.js';
import { stormSpikes } from './Spike.js';
import { rejectSword } from './Body.js';
import { cutSlashes } from './LevelSlash.js';
import { sparkBurst } from './ScreenHit.js';
import { raiseColumns } from './Heal.js';
import { raisePillar } from './Cylinder.js';
import { berserk, berserkOver } from './BerserkPotion.js';
import { putSprite } from './SpriteEffect.js';
import { coloredFlash } from './ColoredFlash.js';
import { scatterCoins } from './Scatter.js';
import { signum } from './ScreenFlash.js';
import { aspersio } from './OrbitParticle.js';
import { providencePillar } from './CastRing.js';
import { cartBlast } from './Blast.js';

const f = Math.fround;

/** the client's game message that shakes the screen (MM_QUAKE) */
const QUAKE = 122;

/**
 * A sound on a tick: from where the effect is (follow: moved to its actor first), height units up, relative to
 * the player; at the player when height is null. wave may be a function (a sound picked when it plays); oneIn:
 * played only when the client's rand() % oneIn comes out 0.
 */
function cue(tick, wave, height = 0, more = {}) {
	return { tick, wave, height, follow: true, ...more };
}
/** a sound from where the effect was put, not moved to its actor */
const STAY = { follow: false };

const HEAL = '_heal_effect.wav';
const ENCHANT = cue(10, '_enemy_hit_wind1.wav', -150);
const STRIP = cue(6, 'effect\\\xba\xb9\xc8\xa3\xb0\xdd.wav');
const SUCCESS = cue(0, 'effect\\p_success.wav');
const FAILURE = cue(0, 'effect\\p_failed.wav');
const POTION = cue(0, HEAL, -80);
const POTION_HERB = cue(0, 'effect\\\xc8\xed\xb1\xe2.wav', -80);
const FOOD = cue(0, HEAL);
const CONCENTRATE = cue(0, 'effect\\ac_concentration.wav', 0, STAY);
/** the concentration potions' sound, at the player */
const CONCENTRATION_POTION = tick => cue(tick, 'effect\\ac_concentration.wav', null);
/**
 * a body putting a sprite of SpriteEffect's kinds on the character at the effect's first tick, the effect keeping to
 * the character (the client's TexturedClassChange)
 */
const classSprite = number => (effect, actor, tick) => {
	const at = effect.render.position;
	at.x = actor.render.position.x;
	at.y = actor.render.position.y;
	at.z = actor.render.position.z;
	if (tick === 0) {
		putSprite(effect, number);
	}
};
/** the Fire Pillar's blast, for the crash ids */
const PILLAR = cue(30, 'effect\\wizard_fire_pillar_b.wav', 0, STAY);
const QUICKEN = cue(0, 'effect\\knight_twohandquicken.wav', 0, STAY);

/**
 * when the animation is over: the effect goes on to its end (drawing nothing, but still clearing its actor's
 * flags every tick); it starts over. (Freeze also sets its tick to 9999 as it ends, which nothing reads.)
 */
const KEEP = 'keep';
const AGAIN = 'again';

/** a Korean .str name, as the client's code page writes it */
const POTION_STR = hex => `${hex}\xc6\xf7\xbc\xc7.str`;

/**
 * Each id: name (%d: one of 1 to choices), or option [service option, name when on, name when off];
 * loops: times it plays again; cues: its sounds; everyFrame: plays on frames with no tick; offset: how far
 * down the animation stands from the actor's point on the screen (or a function of the effect), if not -80;
 * end: what happens when the animation is over, if not the end of the effect; tint: the actor's colour, set every
 * tick; quakes: ticks the screen shakes on; atTarget: plays at the effect's target (deltaPos), not its actor;
 * sparkles: tinted sparkles fall onto the actor every other tick; glow: [from, to, colour], the ticks the actor is
 * coloured (and lit, on even ones); lasts: the effect's time, set on its first tick; aura: the type of the skill
 * aura (SkillAura) it spreads on its first tick; walls: the walls (TextureSheet) it raises on its first tick; burst:
 * Hit2's pale sparks (ScreenHit) on its first tick; quakeStrength: the shakes' strength (0 if not told); columns: the
 * pulsing columns (Heal's raiseColumns) it raises on its first tick; pillar: [tick, growth, duration], the faint pillar
 * (Cylinder's raisePillar) it raises then; stop: [tick, what], past that tick it ends, doing what (effect, actor) first;
 * until: from that tick it ends, before playing; blasts: the ticks it lets go Cart Revolution's blasts (cartBlast);
 * pillarOf: it keeps to its actor, raising Providence's pillar (CastRing's providencePillar) on its first tick
 */
/** the Blacksmith's repair hammer, from where the effect was put */
const REPAIR = tick => cue(tick, 'effect\\black_weapon_repair_a.wav', 0, STAY);

/** the fire hit's sound: one of the element's hit sounds, picked as the client picks it */
const fireSound = () => rt.g_session.GetAttrWaveName(3);

/** Lord of Vermilion's sounds */
const METEOR = 'effect\\wizard_meteo.wav';
const BLAST_MINE = 'effect\\hunter_blastmine.wav';

/** an offset so far down, less the height of the actor's mount */
const mounted = down => effect => f(down - effect.state.parent.MountHeightOffset());

export const STR_EFFECTS = new Map([
	[EF.EF_2011RWC, { name: 'rwc2011.str', end: KEEP }],
	[EF.EF_2011RWC2, { name: 'rwc2011_2.str', end: KEEP }],
	[EF.EF_AB_OFFERTORIUM, { name: 'AB_OFFERTORIUM.str', cues: [cue(0, 'effect\\ab_offertorium.wav', 0, STAY)] }],
	[EF.EF_AB_OFFERTORIUM_RING, { name: 'AB_OFFERTORIUM_ring.str', loops: 9999, offset: mounted(-5) }],
	[EF.EF_ADO_STR, { name: 'ado.str', end: KEEP }],
	[EF.EF_AIMED_STR, { name: 'aimed.str', cues: [cue(1, 'aimed.wav')], end: KEEP }],
	[
		EF.EF_ALL_FULL_THROTTLE,
		{ name: 'all_full_throttle.str', cues: [cue(0, 'effect\\all_full_throttle.wav', 0, STAY)] }
	],
	[EF.EF_ALL_RAY_OF_PROTECTION, { name: 'Guardian.str' }],
	[EF.EF_ANGEL, { name: 'angel.str' }],
	[
		EF.EF_ANGELUS,
		{ option: [229, 'jong_mini.str', 'Angelus.str'], cues: [cue(0, 'effect\\EF_Angelus.wav', 0, STAY)] }
	],
	[EF.EF_ARROWSHOT, { name: 'ArrowShot.str' }],
	[EF.EF_ARROWSTORM_STR, { name: 'arrowstorm.str', cues: [cue(1, 'arrowstorm.wav')], end: KEEP }],
	[
		EF.EF_ASPERSIO,
		{ name: 'Aspersio.str', cues: [cue(70, 'effect\\priest_aspersio.wav', 0, STAY)], body: aspersio, end: KEEP }
	],
	[
		EF.EF_ASSUMPTIO2,
		{ name: 'asum.str', cues: [cue(0, 'effect\\\xbe\xc6\xbc\xfb\xc7\xc1\xc6\xbc\xbf\xc0.wav')], end: KEEP }
	],
	[EF.EF_AUTOCOUNTER, { name: 'AutoCounter.str', cues: [cue(0, 'effect\\knight_autocounter.wav', 0, STAY)] }],
	[EF.EF_BAKU, { name: 'fire dragon.str', cues: [cue(0, 'effect\\\xc6\xf8\xbf\xb0\xb7\xe6.wav')], end: KEEP }],
	[EF.EF_BENEDICTIO, { name: 'Benedictio.str', cues: [cue(0, 'effect\\priest_benedictio.wav', 0, STAY)] }],
	[EF.EF_BLASTMINEBOMB, { name: 'BlastMine.str', cues: [cue(20, 'effect\\hunter_blastmine.wav', 0, STAY)] }],
	[EF.EF_BOWLINGSELF, { name: 'Bowling.str' }],
	[EF.EF_BRANDISH2, { name: 'Brandish2.str' }],
	[EF.EF_BRANDISHSPEAR, { name: 'Brandish.str' }],
	[EF.EF_BULLSEYE, { name: '\xba\xd2\xbd\xba\xbe\xc6\xc0\xcc.str', end: KEEP }],
	[EF.EF_CARTBOOST, { name: 'cart.str' }],
	[EF.EF_CHAINCOMBO, { name: '\xbf\xac\xc8\xaf.str', cues: [cue(0, 'effect\\mon_\xbf\xac\xc8\xaf.wav')] }],
	// Mammonite's coins (Scatter's) at its 20th tick, the client ending it past its 99th
	[EF.EF_COIN, { option: [229, 'memor_min.str', 'Maemor.str'], body: scatterCoins, end: KEEP, stop: [99, () => {}] }],
	[EF.EF_CHAINL_STR, { name: 'chainlight.str', cues: [cue(1, 'chainlight.wav')], end: KEEP }],
	[EF.EF_CLAYMORE, { name: 'Claymore.str', cues: [cue(0, 'effect\\hunter_claymoretrap.wav', 0, STAY)] }],
	[EF.EF_COMBOATTACK1, { name: 'yunta_1.str' }],
	[EF.EF_COMBOATTACK2, { name: 'yunta_2.str' }],
	[EF.EF_COMBOATTACK3, { name: 'yunta_3.str' }],
	[EF.EF_COMBOATTACK4, { name: 'yunta_4.str' }],
	[EF.EF_COMBOATTACK5, { name: 'yunta_5.str' }],
	[EF.EF_CONCENTRATION, { name: 'Concentration.str', cues: [CONCENTRATE] }],
	[EF.EF_CONCENTRATION2, { name: 'Concentration.str', cues: [CONCENTRATE], glow: [10, 40, [155, 155, 255]] }],
	[EF.EF_COOKING_FAIL, { name: 'cook_fail.str', cues: [cue(50, 'caramel_die.wav')] }],
	[EF.EF_COOKING_OK, { name: 'cook_suc.str', cues: [cue(45, HEAL)] }],
	[EF.EF_CRASHAXE, { name: 'powerswing.str', cues: [PILLAR], quakes: [35] }],
	[EF.EF_CRASHEARTH, { name: 'CrashEarth.str', cues: [PILLAR], quakes: [35] }],
	[EF.EF_CRIMSON_STR, { name: 'crimson_r.str', cues: [cue(1, 'crimson_r.wav')], end: KEEP }],
	[EF.EF_CRITICALWOUND, { name: 'cwound.str', cues: [cue(1, 'effect\\wideb.wav')], end: KEEP }],
	[EF.EF_CURE, { option: [229, 'cure_min.str', 'Cure.str'], cues: [cue(0, 'effect\\Acolyte_cure.wav', 0, STAY)] }],
	[EF.EF_DANCE_BLADE_ATK, { name: 'dancingblade.str' }],
	[EF.EF_DEATHSUMMON, { name: 'devil.str' }],
	[EF.EF_DEFFENDER, { name: 'Deffender.str' }],
	[EF.EF_DEVIL, { name: 'devil.str' }],
	[EF.EF_DEVOTION, { name: 'devotion.str', offset: -20 }],
	// with its pillar (CastRing's providencePillar)
	[EF.EF_PROVIDENCE, { name: 'providence.str', pillarOf: true }],
	[EF.EF_DHOWL_STR, { name: 'dragon_h.str', end: KEEP }],
	// 합격: the sprite of TexturedClassChange's kind 14 on the character, at its first tick
	[EF.EF_HAPGYEOK, { name: 'itempokjuk.str', body: classSprite(14), end: KEEP }],
	// a red wash over the screen (ColoredFlash's), fading from its 66th tick
	[
		EF.EF_BLEEDING,
		{
			name: 'wideb.str',
			cues: [cue(1, 'effect\\wideb.wav')],
			body: (effect, actor) => coloredFlash(effect, actor, [255, 0, 0], true),
			end: KEEP
		}
	],
	[EF.EF_DRAGONFEAR, { name: 'dfear.str', cues: [cue(1, 'effect\\dragonfear.wav')], quakes: [1], end: KEEP }],
	[EF.EF_DISPELL, { name: '\xb5\xf0\xbd\xba\xc6\xe7.str' }],
	[EF.EF_DUSTSTORM, { name: 'dust.str', loops: 10 }],
	[EF.EF_EARTHHIT, { name: 'EarthHit.str', everyFrame: true }],
	[EF.EF_ENERGYCOAT, { name: 'EnergyCoat.str' }],
	[EF.EF_ERASER_CUTTER, { name: 'eraser_cutter.str' }],
	[EF.EF_ENERVATION, { name: 'enervation.str', sparkles: true, end: KEEP }],
	[EF.EF_ENERVATION2, { name: 'groomy.str', sparkles: true, end: KEEP }],
	[EF.EF_ENERVATION3, { name: 'ignorance.str', sparkles: true, end: KEEP }],
	[EF.EF_ENERVATION4, { name: 'laziness.str', sparkles: true, end: KEEP }],
	[EF.EF_ENERVATION5, { name: 'unlucky.str', sparkles: true, end: KEEP }],
	[EF.EF_ENERVATION6, { name: 'weakness.str', sparkles: true, end: KEEP }],
	[EF.EF_FIREHIT, { name: 'FireHit%d.str', choices: 3, everyFrame: true, cues: [cue(0, fireSound, 0, STAY)] }],
	[EF.EF_FIREHIT2, { name: 'FireHit%d.str', choices: 3, everyFrame: true }],
	[EF.EF_FIREPILLAR, { name: 'FirePillar.str', cues: [cue(75, 'effect\\wizard_fire_pillar_a.wav', 0, STAY)] }],
	[EF.EF_FIREPILLARBOMB, { name: 'FirePillarBomb.str', cues: [cue(0, 'effect\\wizard_fire_pillar_b.wav', 0, STAY)] }],
	[EF.EF_FIREWALL, { name: 'Firewall%d.str', choices: 2, everyFrame: true }],
	[EF.EF_FIREWALL2, { name: 'Firewall_per.str', everyFrame: true }],
	[EF.EF_FLAMELAUNCHER, { name: 'enc_fire.str', cues: [ENCHANT] }],
	[EF.EF_FLOWERLEAF, { name: 'flower_leaf.str', end: KEEP }],
	[EF.EF_FOOD01, { name: 'food_str.str', cues: [FOOD] }],
	[EF.EF_FOOD02, { name: 'food_int.str', cues: [FOOD] }],
	[EF.EF_FOOD03, { name: 'food_vit.str', cues: [FOOD] }],
	[EF.EF_FOOD04, { name: 'food_agi.str', cues: [FOOD] }],
	[EF.EF_FOOD05, { name: 'food_dex.str', cues: [FOOD] }],
	[EF.EF_FOOD06, { name: 'food_luk.str', cues: [FOOD] }],
	[EF.EF_FREEZE, { name: 'Freeze.str' }],
	[EF.EF_FREEZED, { name: 'Freezed.str' }],
	[EF.EF_FREEZING, { name: 'Freezing.str', cues: [cue(0, 'effect\\hunter_freezingtrap.wav', 0, STAY)] }],
	[EF.EF_FROSTWEAPON, { name: 'enc_ice.str', cues: [ENCHANT] }],
	[EF.EF_GC_DARKCROW, { name: 'gc_darkcrow.str', loops: 9999, offset: 40 }],
	[
		EF.EF_GLASSWALL,
		{
			name: 'SafetyWall.str',
			cues: [cue(0, 'effect\\EF_GlassWall.wav', 0, STAY)],
			walls: { texture: 'effect\\ring_blue.tga', across: [3, 2.6], height: 40, fadesIn: true, fadeOver: 6 },
			end: KEEP
		}
	],
	[
		EF.EF_GLASSWALL2,
		{
			name: 'SafetyWall.str',
			cues: [cue(0, 'effect\\EF_GlassWall.wav', 0, STAY)],
			columns: {
				tint: 10,
				texture: 'effect\\alpha_down.tga',
				bands: [
					[34, Math.fround(3.6), 5500],
					[37, Math.fround(3.3), 3080],
					[40, 3, 3080]
				]
			},
			end: KEEP
		}
	],
	[EF.EF_REJECTSWORD, { name: 'sword.str', body: rejectSword }],
	[EF.EF_JOBLVUP50, { name: 'JobLvUP.str', slashes: true, end: KEEP }],
	[
		EF.EF_STORMGUST,
		{
			name: 'StormGust.str',
			cues: [cue(0, 'effect\\wizard_stormgust.wav', 0, STAY)],
			spikes: true
		}
	],
	[
		EF.EF_GLORIA,
		{ option: [229, 'gloria_min.str', 'Gloria.str'], cues: [cue(0, 'effect\\priest_gloria.wav', 1, STAY)] }
	],
	[
		EF.EF_GN_ILLUSIONDOPING,
		{ name: 'GN_ILLUSIONDOPING.str', cues: [cue(0, 'effect\\gn_illusiondoping.wav', 0, STAY)] }
	],
	[EF.EF_GUIDEDATTACK, { name: 'homing.str' }],
	[EF.EF_HAMIDEFENCE, { name: 'defense.str' }],
	[EF.EF_HELL_STR, { name: 'hell_in.str', cues: [cue(1, 'hell_in.wav')], end: KEEP }],
	[EF.EF_HFLIMOON1, { name: 'moonlight_1.str', cues: [cue(0, 'effect\\h_moonlight_1.wav')] }],
	[EF.EF_HFLIMOON2, { name: 'moonlight_2.str', cues: [cue(0, 'effect\\h_moonlight_2.wav')] }],
	[EF.EF_HFLIMOON3, { name: 'moonlight_3.str', cues: [cue(0, 'effect\\h_moonlight_3.wav')] }],
	[EF.EF_HOLYCROSS, { name: 'holy_cross.str', cues: [cue(0, 'effect\\cru_holy cross.wav', null)] }],
	[EF.EF_HOLYHIT, { name: 'HolyHit.str', everyFrame: true }],
	[EF.EF_HO_UP, { name: 'h_levelup.str', cues: [cue(0, 'levelup.wav')] }],
	[EF.EF_HYOUSYOURAKU, { name: 'icy.str', cues: [cue(0, 'effect\\\xba\xf9\xc1\xa4\xb6\xf4.wav')], end: KEEP }],
	[EF.EF_ICECRASH, { name: 'IceCrash.str' }],
	[
		EF.EF_IGN_STR,
		{ name: '\xc0\xcc\xb1\xd7\xb4\xcf\xbc\xc7\xba\xea\xb7\xb9\xc0\xcc\xc5\xa9.str', aura: 7, end: KEEP }
	],
	[EF.EF_IMPOSITIO, { name: 'Impositio.str', cues: [cue(60, 'effect\\priest_impositio.wav', 0, STAY)] }],
	[EF.EF_INVENOM, { name: 'Invenom.str', cues: [cue(0, 'effect\\thief_invenom.wav', 0, STAY)] }],
	[EF.EF_INVINCIBLEOFF2, { name: 'INVINCIBLEOFF2.str' }],
	[EF.EF_ITEM315, { name: 'mobile_ef02.str', end: KEEP }],
	[EF.EF_ITEM316, { name: 'mobile_ef01.str', end: KEEP }],
	[EF.EF_ITEM317, { name: 'mobile_ef03.str', end: KEEP }],
	[EF.EF_ITEMPOKJUK, { name: 'itempokjuk.str', end: KEEP }],
	[EF.EF_JOBCHANGE, { name: 'JobChange.str' }],
	[EF.EF_JOBLVUP, { name: 'JobLvUP.str' }],
	[EF.EF_KEEPING, { name: 'Keeping.str' }],
	[
		EF.EF_KYRIE,
		{
			option: [229, 'kyrie_min.str', 'Kyrie.str'],
			cues: [
				cue(0, 'effect\\priest_kyrie_eleison_b.wav', 0, STAY),
				cue(15, 'effect\\priest_kyrie_eleison_a.wav', 0, STAY)
			]
		}
	],
	[EF.EF_LAMADAN, { name: 'ramadan.str', end: KEEP }],
	[EF.EF_LAUAGNUS_STR, { name: 'lauagnus.str', cues: [cue(1, 'lauagnus.wav')], end: KEEP }],
	[EF.EF_LAULAMUS_STR, { name: 'laulamus.str', cues: [cue(1, 'lauagnus.wav')], end: KEEP }],
	[EF.EF_LAVA_SLIDE, { name: 'lava_slide.str' }],
	[
		EF.EF_LEXAETERNA,
		{
			option: [229, 'lexaeterna_min.str', 'LexAeterna.str'],
			cues: [cue(15, 'effect\\priest_lexaeterna.wav', 0, STAY)]
		}
	],
	[
		EF.EF_LEXDIVINA,
		{
			name: 'LexDivina.str',
			cues: [0, 20, 35, 60, 70].map(tick => cue(tick, 'effect\\priest_lexdivina.wav', 0, STAY))
		}
	],
	[EF.EF_LIGHTBOLT, { name: 'Lightning.str' }],
	[
		EF.EF_LKCONCENTRATION,
		{
			name: 'TwoHand.str',
			cues: [cue(0, 'effect\\knight_twohandquicken.wav', 0, STAY)],
			tint: [255, 255, 160],
			end: KEEP
		}
	],
	[
		EF.EF_LORD,
		{
			name: 'Lord.str',
			cues: [
				cue(0, METEOR, 0, STAY),
				cue(0, BLAST_MINE, 0, STAY),
				cue(10, BLAST_MINE, 0, STAY),
				...[20, 50, 80, 100, 130, 140, 180, 200].map(tick => cue(tick, METEOR, 0, STAY))
			],
			// the client's also shakes it at 250, after Lord.str (241 ticks) is over
			quakes: [50, 100, 150, 200]
		}
	],
	[EF.EF_LIGHTNINGLOADER, { name: 'enc_wind.str', cues: [ENCHANT] }],
	[EF.EF_LOUD, { name: 'loud.str', cues: [cue(0, 'effect\\\xb0\xed\xbc\xba\xb9\xe6\xb0\xa1.wav')] }],
	[EF.EF_LVUP, { name: 'LevelUP.str' }],
	[EF.EF_MAGICALATTHIT, { name: 'magical.str' }],
	[
		EF.EF_MAGICROD,
		{ name: '\xb8\xc5\xc1\xf7\xb7\xce\xb5\xe5.str', cues: [cue(0, 'effect\\sage_magic rod.wav', 0)], end: KEEP }
	],
	[
		EF.EF_MAGNIFICAT,
		{
			option: [229, 'magnificat_min.str', 'Magnificat.str'],
			cues: [cue(0, 'effect\\priest_magnificat.wav', 0, STAY)]
		}
	],
	[
		EF.EF_METEORSTORM,
		{ name: 'Meteor%d.str', choices: 3, cues: [cue(0, 'effect\\wizard_meteor.wav', 0, STAY)], quakes: [40] }
	],
	[EF.EF_MAGNUS, { name: 'Magnus.str', cues: [cue(0, 'effect\\priest_magnus.wav', 1, STAY)] }],
	[EF.EF_MAPAE, { name: 'mapae.str', end: KEEP }],
	[
		EF.EF_MAXPOWER,
		{
			option: [229, 'maximize_min.str', 'MaximizePower.str'],
			cues: [
				cue(0, 'effect\\black_maximize_power_circle.wav', 0, STAY),
				cue(40, 'effect\\black_maximize_power_sword.wav', 0, STAY),
				cue(47, 'effect\\black_maximize_power_sword.wav', 0, STAY),
				cue(65, 'effect\\black_maximize_power_sword_bic.wav', 0, STAY)
			]
		}
	],
	[EF.EF_MELTDOWN, { name: 'melt.str', cues: [cue(0, 'effect\\black_overthrust.wav')], end: KEEP }],
	[EF.EF_MENTALBREAK, { name: 'MentalBreak.str' }],
	[EF.EF_MIDNIGHT_FRENZY, { name: 'mid_frenzy.str' }],
	[EF.EF_MILSHIELD_STR, { name: 'mil_shield.str', end: KEEP }],
	[EF.EF_MIRESULT_MAKE_FAIL, { name: 'changematerial_fa.str', cues: [FAILURE] }],
	[EF.EF_MIRESULT_MAKE_OK, { name: 'changematerial_su.str', cues: [SUCCESS] }],
	[EF.EF_MOCHI, { name: '\xc2\xfd\xbd\xd2\xb6\xb1.str', end: KEEP }],
	[EF.EF_MVP, { name: 'Mvp.str', cues: [cue(0, 'effect\\st_mvp.wav', 0, STAY)] }],
	[EF.EF_NC_MAGMA_ERUPTION, { name: 'NC_MAGMA_ERUPTION.str', loops: 9999, offset: -25 }],
	[EF.EF_NO100_FIRECRACKER, { name: '100.str', end: KEEP }],
	[EF.EF_NPC_CHILL, { name: 'chill.str', loops: 9999 }],
	[
		EF.EF_PERFECTION,
		{
			option: [229, 'WeaponPerfection_min.str', 'WeaponPerfection.str'],
			cues: [cue(0, 'effect\\black_weapon_perfection.wav', 0, STAY)]
		}
	],
	[EF.EF_PETRIFYATTACK, { name: 'StoneCurse.str' }],
	[EF.EF_PHARMACY_FAIL, { name: 'p_failed.str', cues: [FAILURE] }],
	[EF.EF_PHARMACY_OK, { name: 'p_success.str', cues: [SUCCESS] }],
	[EF.EF_PIERCESELF, { name: 'Pierce.str' }],
	[EF.EF_PNEUMA, { name: 'Pneuma%d.str', choices: 3 }],
	[EF.EF_POISONATTACK, { name: 'poison.str' }],
	[EF.EF_POISONREACT, { name: 'PoisonReact_1st.str' }],
	[EF.EF_POISONREACT2, { name: 'PoisonReact.str', cues: [cue(0, 'effect\\assasin_poisonreact.wav', 0, STAY)] }],
	[EF.EF_POISON_MIST, { name: 'poison_mist.str' }],
	[EF.EF_POK_JAP, { name: 'pokjuk_jap.str', end: KEEP }],
	// the concentration potions raise a pillar as they sound
	[EF.EF_POTION_CON, { name: '\xc1\xfd\xc1\xdf.str', cues: [CONCENTRATION_POTION(0)], pillar: [0, 2, 50] }],
	[EF.EF_POTION_, { name: '\xb0\xa2\xbc\xba.str', cues: [CONCENTRATION_POTION(30)], pillar: [30, f(1.9), 30] }],
	// the berserk potions: the character lit, a pillar, rising embers (BerserkPotion), whatever their .str does
	[
		EF.EF_POTION_BERSERK,
		{
			name: '\xb9\xf6\xbc\xad\xc5\xa9.str',
			body: berserk([250, 120, 120], [240, 0, 0], 'effect\\ac_concentration.wav'),
			end: KEEP,
			stop: [150, berserkOver]
		}
	],
	[
		EF.EF_POTION_BERSERK2,
		{
			name: '\xb9\xf6\xbc\xad\xc5\xa9.str',
			body: berserk([250, 250, 200], [240, 240, 120], null),
			end: KEEP,
			stop: [150, berserkOver]
		}
	],
	[EF.EF_POTION1, { name: POTION_STR('\xbb\xa1\xb0\xa3'), cues: [POTION] }],
	[EF.EF_POTION2, { name: POTION_STR('\xc1\xd6\xc8\xab'), cues: [POTION] }],
	[EF.EF_POTION3, { name: POTION_STR('\xb3\xeb\xb6\xf5'), cues: [POTION] }],
	[EF.EF_POTION4, { name: POTION_STR('\xc7\xcf\xbe\xe1'), cues: [POTION] }],
	[EF.EF_POTION5, { name: POTION_STR('\xc6\xc4\xb6\xf5'), cues: [POTION_HERB] }],
	[EF.EF_POTION6, { name: POTION_STR('\xc3\xca\xb7\xcf'), cues: [POTION_HERB] }],
	[EF.EF_POTION7, { name: 'fruit.str', cues: [POTION] }],
	[EF.EF_POTION8, { name: 'fruit_.str', cues: [POTION_HERB] }],
	[
		EF.EF_PROVOKE,
		{
			name: 'Provoke.str',
			cues: [cue(5, 'effect\\swordman_provoke.wav', 0, STAY), cue(30, 'effect\\swordman_provoke.wav', 0, STAY)]
		}
	],
	[
		EF.EF_QUAGMIRE,
		{ name: 'Quagmire.str', cues: [cue(0, 'effect\\wizard_quagmire.wav', -100, { ...STAY, oneIn: 12 })] }
	],
	[EF.EF_RECOVERY, { name: 'Recovery.str', cues: [cue(0, 'effect\\priest_recovery.wav', 0, STAY)] }],
	[EF.EF_REFINEFAIL, { name: 'bs_RefineFailed.str', cues: [cue(5, 'effect\\bs_refinefailed.wav', 0, STAY)] }],
	[EF.EF_REFINEOK, { name: 'bs_RefineSuccess.str', cues: [cue(15, 'effect\\bs_refinesuccess.wav', 0, STAY)] }],
	[EF.EF_REPAIRWEAPON, { name: 'RepairWeapon.str', cues: [REPAIR(20), REPAIR(55)] }],
	[
		EF.EF_RESURRECTION,
		{
			option: [229, 'resurrection_min.str', 'Resurrection.str'],
			cues: [cue(0, 'effect\\priest_resurrection.wav', 0, STAY)]
		}
	],
	[EF.EF_RK_LUXANIMA, { name: 'rk_luxanima.str', cues: [cue(0, 'effect\\rk_luxanima.wav', 0, STAY)] }],
	[EF.EF_RUN_MAKE_FAILURE, { name: 'rune_fail.str', cues: [FAILURE] }],
	[EF.EF_RUN_MAKE_OK, { name: 'rune_success.str', cues: [SUCCESS] }],
	[EF.EF_SANCTUARY, { name: 'Sanctuary.str', cues: [cue(0, 'effect\\priest_sanctuary.wav', 0, STAY)] }],
	[EF.EF_SANDMAN, { name: 'SandMan.str' }],
	[
		EF.EF_SUFFRAGIUM,
		{
			option: [229, 'suffragium_min.str', 'Suffragium.str'],
			cues: [cue(0, 'effect\\priest_suffragium.wav', 0, STAY)]
		}
	],
	[EF.EF_SUICIDE, { name: 'suicide.str', atTarget: true }],
	[EF.EF_CARTREVOLUTION, { name: 'CartRevolution.str', end: KEEP, until: 300, blasts: [7, 20] }],
	[
		EF.EF_SUI_EXPLOSION,
		{
			name: 'sui_explosion.str',
			cues: [cue(0, 'effect\\EF_hit2.wav', 0, STAY)],
			burst: true,
			quakes: [3, 7, 9],
			quakeStrength: 1
		}
	],
	[EF.EF_SEISMICWEAPON, { name: 'enc_earth.str', cues: [ENCHANT] }],
	[EF.EF_SHIELDCHARGE, { name: 'shield_charge.str', offset: 0 }],
	[EF.EF_SHOCKWAVE, { name: 'ShockWave.str', end: AGAIN }],
	[EF.EF_SHOCKWAVE2, { name: 'hunter_shockwave_blue.str', end: AGAIN }],
	[EF.EF_SHOCKWAVEHIT, { name: 'ShockWaveHit.str' }],
	[
		EF.EF_SIGNUM,
		{
			name: 'Cross.str',
			cues: [cue(30, 'effect\\EF_Signum.wav', 0, STAY), cue(30, 'effect\\EF_Bash.wav', 0, STAY)],
			body: signum
		}
	],
	[EF.EF_SILENCEATTACK, { name: 'silence.str' }],
	[EF.EF_SKIDTRAP, { name: 'SkidTrap.str', cues: [cue(0, 'effect\\hunter_skidtrap.wav', 0, STAY)] }],
	[EF.EF_SLEEPATTACK, { name: 'sleep.str' }],
	[EF.EF_SLOWPOISON, { name: 'slowp.str' }],
	[EF.EF_SONICBLOW2, { name: 'SonicBlow.str' }],
	[EF.EF_SONIC_CLAW, { name: 'sonic_claw.str' }],
	[EF.EF_SOULBURN, { name: '\xbc\xd2\xbf\xef\xb9\xf8.str' }],
	[EF.EF_SOULCHANGE, { name: '\xbb\xe7\xb6\xf7\xc8\xbf\xb0\xfa.str' }],
	[
		EF.EF_SO_ELEMENTAL_SHIELD,
		{ name: 'so_elemental_shield.str', cues: [cue(0, 'effect\\so_elemental_shield.wav', 0, STAY)] }
	],
	[EF.EF_SPEARBMRSELF, { name: 'SpearBoomerang.str' }],
	[EF.EF_SPEARQUICKEN, { name: 'TwoHand.str', cues: [QUICKEN], lasts: 9999, end: KEEP }],
	[EF.EF_SPEARSTABSELF, { name: 'SpearStab.str' }],
	[EF.EF_SPELLBREAKER, { name: 'spell.str', cues: [cue(0, 'effect\\sage_spell breake.wav')] }],
	[EF.EF_SPLASHER, { name: 'VenomSplasher.str', cues: [cue(10, 'effect\\assasin_venomsplasher.wav', 0, STAY)] }],
	[EF.EF_SPRINGTRAP, { name: 'Spring.str', cues: [cue(0, 'effect\\hunter_springtrap.wav', 0, STAY)] }],
	[EF.EF_SR_FLASHCOMBO, { name: 'sr_flashcombo.str', cues: [cue(0, 'effect\\sr_flashcombo.wav', 0, STAY)] }],
	[EF.EF_STEALCOIN, { name: 'steal_coin.str' }],
	[EF.EF_STONECURSE, { name: 'StoneCurse.str' }],
	[EF.EF_STORM_MIN, { name: 'storm_min.str', cues: [cue(0, 'effect\\wizard_stormgust.wav', 0, STAY)], end: KEEP }],
	[EF.EF_STRIPARMOR, { name: 'strip_armor.str', cues: [STRIP] }],
	[EF.EF_STRIPHELM, { name: 'strip_helm.str', cues: [STRIP] }],
	[EF.EF_STRIPSHIELD, { name: 'strip_shield.str', cues: [STRIP] }],
	[EF.EF_STRIPWEAPON, { name: 'strip_weapon.str', cues: [STRIP] }],
	[EF.EF_STUNATTACK, { name: 'stun.str' }],
	[EF.EF_TAMINGFAILED, { name: 'TamingFailed.str' }],
	[EF.EF_TAMINGSUCCESS, { name: 'TamingSuccess.str' }],
	[EF.EF_THUNDERSTORM, { name: 'ThunderStorm.str', cues: [cue(0, 'effect\\magician_thunderstorm.wav', 0, STAY)] }],
	[EF.EF_TINDER_BREAKER, { name: 'tinder.str' }],
	[EF.EF_TRACKCASTING, { name: '\xc6\xae\xb7\xa2\xc5\xb7.str', end: KEEP }],
	[EF.EF_TWOHANDQUICKEN, { name: 'TwoHand.str', cues: [QUICKEN], lasts: 9999, end: KEEP }],
	[EF.EF_VENOMDUST, { name: 'VenomDust.str', cues: [cue(0, 'effect\\assasin_poisonreact.wav', 0, STAY)] }],
	[EF.EF_VENOMFOG, { name: 'bubble%d_1.str', choices: 4 }],
	[EF.EF_VOLCANIC_ASH, { name: 'vash00.str' }],
	[EF.EF_WEWISH, { option: [229, 'jong_mini.str', 'Angelus.str'] }],
	[EF.EF_WIDECONFUSE, { name: 'dfear.str', end: KEEP }],
	[EF.EF_WINDHIT, { name: 'WindHit%d.str', choices: 3, everyFrame: true }],
	[EF.EF_WL_TELEKINESIS_INTENSE, { name: 'WL_TELEKINESIS_INTENSE.str', loops: 9999, offset: 0 }]
]);

/** a .str animation over an actor, with its id's sound */
export class StrEffect extends MapStrEffect {
	animationFile(id) {
		const effect = STR_EFFECTS.get(id);
		this.state.loopLimit = effect.loops || 0;
		if (effect.option) {
			const [option, on, off] = effect.option;
			return rt.g_serviceOptions.Get(option) != 0 ? on : off;
		}
		return pickAnimation(effect);
	}

	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		const effect = STR_EFFECTS.get(this.state.type);
		if (rt.g_updateTick === 0 && !effect.everyFrame) {
			return true;
		}
		if (rt.g_updateTick > 0 && actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		if (effect.columns || effect.slashes || effect.pillar) {
			// it keeps to the character, where its sound, columns, slashes and pillar are
			const at = this.render.position;
			at.x = actor.render.position.x;
			at.y = actor.render.position.y;
			at.z = actor.render.position.z;
		}
		if (effect.body) {
			effect.body(this, actor, this.state.stateCnt);
		}
		if (effect.lasts && this.state.stateCnt === 0) {
			this.state.duration = effect.lasts;
		}
		if (effect.glow) {
			this.glow(actor, ...effect.glow);
		}
		for (const sound of effect.cues || []) {
			if (this.state.stateCnt === sound.tick && (!sound.oneIn || Math.max(rt.rand() % sound.oneIn, 0) === 0)) {
				this.playCue(sound);
			}
		}
		if (effect.quakes && effect.quakes.includes(this.state.stateCnt)) {
			rt.g_modeMgr.GetGameMode().SendMsg(QUAKE, effect.quakeStrength ?? 0, 0, 0, 0);
		}
		if (effect.tint) {
			actor.SetColor(-1, ...effect.tint);
		}
		if (effect.sparkles) {
			this.sparkle(actor);
		}
		if (effect.aura !== undefined && this.state.stateCnt === 0) {
			spreadAura(this, effect.aura);
		}
		if (effect.burst && this.state.stateCnt === 0) {
			sparkBurst(this, true);
		}
		if (effect.walls && this.state.stateCnt === 0) {
			raiseWalls(this, effect.walls);
		}
		if (effect.columns && this.state.stateCnt === 0) {
			raiseColumns(this, effect.columns);
		}
		if (effect.pillar && this.state.stateCnt === effect.pillar[0]) {
			raisePillar(this, effect.pillar[1], effect.pillar[2]);
		}
		if (effect.spikes) {
			stormSpikes(this);
		}
		if (effect.slashes) {
			cutSlashes(this);
		}
		if (effect.pillarOf) {
			providencePillar(this, actor);
		}
		if (effect.blasts && effect.blasts.includes(this.state.stateCnt)) {
			cartBlast(this);
		}
		if (effect.until && this.state.stateCnt >= effect.until) {
			return false;
		}
		if (!this.playAt(effect.offset, effect.atTarget)) {
			if (effect.end === AGAIN) {
				if (this.state.resourceData) {
					this.restart();
				}
			} else if (effect.end !== KEEP) {
				return false;
			}
		}
		if (effect.stop && this.state.stateCnt > effect.stop[0]) {
			effect.stop[1](this, actor);
			return false;
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	/**
	 * the effect's point on the screen, where the sparks of its burst are: its .str moves it each tick, to 80 above
	 * the actor (the client's Hit2 also puts it on the actor first, which no spark sees)
	 */
	get screen() {
		return { x: this.state.tlvertX, y: this.state.tlvertY };
	}

	/** from one tick to another, colours the actor, and lights it (its flag 1) on even ticks */
	glow(actor, from, to, color) {
		const tick = this.state.stateCnt;
		if (tick < from || tick > to) {
			return;
		}
		if (tick % 2 === 0 && (actor.render.flags & 1) === 0) {
			actor.render.flags = (actor.render.flags + 1) >>> 0;
		}
		actor.SetColor(-1, ...color);
	}

	/**
	 * keeps to the actor, and drops a sparkle on even ticks; the client also puts the animation on the actor's point
	 * on the screen first, which is where its last frame stays once it is over
	 */
	sparkle(actor) {
		const vertex = makeStruct('RenderVertex', { specular: 0xff000000 });
		rt.g_renderer.Project(actor.render.position, rt.g_modeMgr.GetGameMode().camera.frame.view.values, vertex);
		this.state.tlvertX = vertex.x;
		this.state.tlvertY = vertex.y;
		const at = actor.render.position;
		this.render.position.x = at.x;
		this.render.position.y = at.y;
		this.render.position.z = at.z;
		if ((this.state.stateCnt & 1) === 0) {
			const sparkle = this.LaunchEffectPrim(PP.PP_3DCROSSTEXTURE, vec3(0, 0, 0), Sparkle);
			this.state.currentPrimitive = sparkle;
			sparkle.state.duration = 50;
			sparkle.sparkle(rt.g_texMgr.Load('effect\\ac_center2.tga', 0, 0, 1, 0));
		}
	}

	/** a tick of the animation, at the id's offset; over the effect's target instead of its actor */
	playAt(offset, atTarget) {
		if (atTarget) {
			const at = this.state.parent.render.position;
			const own = { x: at.x, y: at.y, z: at.z };
			Object.assign(at, { x: this.state.deltaPos.x, y: this.state.deltaPos.y, z: this.state.deltaPos.z });
			try {
				return this.playAt(offset);
			} finally {
				Object.assign(at, own);
			}
		}
		if (offset === undefined) {
			return this.play();
		}
		return this.play(0, typeof offset === 'function' ? offset(this) : offset, 0);
	}

	/** a sound of the id's: relative to the player */
	playCue({ wave, height, follow }) {
		const file = typeof wave === 'function' ? wave() : wave;
		if (height === null) {
			rt.g_soundMgr.PlayWave(file, 0, 0, 0, 250, 40, 1.0, 0);
			return;
		}
		if (follow) {
			const at = this.state.parent.render.position;
			this.render.position.x = at.x;
			this.render.position.y = at.y;
			this.render.position.z = at.z;
		}
		const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
		const x = f(this.render.position.x - player.x);
		const z = f(this.render.position.z - player.z);
		rt.g_soundMgr.PlayWave(file, x, height, z, 250, 40, 1.0, 0);
	}
}

/**
 * @param {number} id EF_*
 * @return {Array<string>} the .str files the id may play
 */
export function strEffectNames(id) {
	const effect = STR_EFFECTS.get(id);
	return effect.option ? effect.option.slice(1) : animationChoices(effect);
}

for (const id of STR_EFFECTS.keys()) {
	registerRagEffect(id, StrEffect);
}
