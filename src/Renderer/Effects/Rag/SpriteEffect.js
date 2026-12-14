/**
 * Renderer/Effects/Rag/SpriteEffect.js
 *
 * The effect ids the client draws as one sprite (.spr and .act) played over the actor
 * (CRagEffect::TexturedClassChange, and CRagEffect::Vallentine): the Hunter's traps and Elemental spells, the Ninja's and Gunslinger's
 * skill sprites, the item and firecracker sprites, the Barmund magic circles, the Valentine sprites and others, 87 ids in all.
 *
 * Written for roBrowser to play what the official client plays. tests/renderer/SpriteEffectDiff.test.js
 * checks every id against the reference port of its CRagEffect case, frame by frame with the client's sprites,
 * sounds included, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What it does:
 * - on its first tick (Triple Action: its 30th), it puts one sprite (EffectSprite) on the actor, set up by the
 *   id's kind (KINDS): its .spr, action, frame rate, whether it loops, how it is blended, its colour;
 * - the sprite follows the actor, plays its action's frames (one every animSpeed ticks), and is over when an
 *   action that does not loop runs out of frames, or when its time is up;
 * - some ids play a sound on a given tick: from where the actor is, level with the player, or at the player;
 * - the NPC earthquake (EF_NPC_EARTHQUAKE) also shakes the screen on its first, 36th and 71st ticks.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, toUint32, toUint8, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

/** the client's sprite folders (이펙트, 몬스터 in its code page) */
const EFFECT = '\xc0\xcc\xc6\xd1\xc6\xae\\';
const MONSTER = '\xb8\xf3\xbd\xba\xc5\xcd\\';

/** a sound from where the actor is, level with the player; or at the player */
const AT_ACTOR = 0;
const AT_PLAYER = 1;

/** the Valentine sprites' sound */
const VALENTINE = 'effect\\vallentine.wav';

/** the client's game message that shakes the screen (MM_QUAKE) */
const QUAKE = 122;

/** stateCnt the client sets past the end to keep an effect alive; it starts over from it */
const RELAY = 99999998;

/** pattern bit: the sprite's colour is its action's own (each layer's), not the kind's */
const LAYER_COLORS = 0x200;

/** the client's rand() % range, never negative */
function clampedRandom(range) {
	const value = rt.rand() % range;
	return value >= 0 ? value : 0;
}
const ClampedRandom = clampedRandom;

/**
 * The sprites: kind → { sprite (no extension), lift (deltaPos2.y: up is negative), renderFlag, animSpeed,
 * repeatAnim, pattern, alpha, size, color, action, facing, wave }. A function is drawn with the client's rand()
 * when the sprite is made, in the order animSpeed, alpha, size, action. facing: the action seen from each
 * quarter of the camera's turn ([0, 90), [90, 180), [180, 270), [270, 360) degrees).
 */
export const KINDS = new Map([
	[0, { sprite: EFFECT + '\xc4\xb3\xbd\xbd\xb8\xb5' }],
	[
		1,
		{
			sprite: EFFECT + '\xba\xed\xb7\xaf\xb5\xe5\xb7\xaf\xbd\xba\xc6\xae',
			wave: ['effect\\h_blood_lust.wav', AT_ACTOR]
		}
	],
	[2, { sprite: EFFECT + 'item_thunder' }],
	[3, { sprite: EFFECT + 'item_cloud' }],
	[4, { sprite: EFFECT + 'item_curse' }],
	[5, { sprite: EFFECT + 'item_zzz' }],
	[6, { sprite: EFFECT + 'item_rain' }],
	[
		7,
		{ sprite: EFFECT + 'm_ef01', animSpeed: 3, pattern: 0, alpha: 220, wave: ['effect\\ef_firehit.wav', AT_ACTOR] }
	],
	[8, { sprite: EFFECT + 'm_ef02', animSpeed: 4, facing: [0, 3, 2, 1] }],
	[9, { sprite: EFFECT + 'm_ef03', animSpeed: 4 }],
	[10, { sprite: EFFECT + 'm_ef04', animSpeed: 4, repeatAnim: 1 }],
	[11, { sprite: EFFECT + 'm_ef05', animSpeed: 4 }],
	[12, { sprite: EFFECT + 'm_ef06', animSpeed: 4 }],
	[13, { sprite: EFFECT + 'm_ef07', animSpeed: 4 }],
	[14, { sprite: EFFECT + '\xc7\xd5\xb0\xdd_' }],
	[
		15,
		{
			sprite: EFFECT + '\xb1\xd7\xb8\xb2\xc0\xda\xba\xa3\xb1\xe2',
			animSpeed: 4,
			action: () => (ClampedRandom(2) === 0 ? 4 : 0)
		}
	],
	[16, { sprite: EFFECT + '\xb4\xd9\xb4\xd9\xb9\xcc', lift: -6, renderFlag: 1, animSpeed: 6, action: 0 }],
	[
		17,
		{
			sprite: EFFECT + '\xbe\xc8\xb0\xb3\xba\xa3\xb1\xe2',
			animSpeed: 4,
			action: () => (ClampedRandom(2) === 0 ? 2 : 0)
		}
	],
	[18, { sprite: EFFECT + '\xc0\xcf\xbc\xb6', lift: -6, animSpeed: 2, action: 0 }],
	[
		19,
		{
			sprite: EFFECT + '\xc8\xad\xbf\xb0\xc1\xf8',
			lift: -1,
			renderFlag: 1,
			animSpeed: () => ClampedRandom(5) + 3,
			repeatAnim: 1,
			action: 0
		}
	],
	[20, { sprite: EFFECT + '\xb5\xa5\xbd\xba\xc6\xe4\xb6\xf3\xb5\xb5', animSpeed: 4, action: 0 }],
	[
		21,
		{
			sprite: EFFECT + '\xb6\xf3\xc0\xcc\xc6\xae\xb4\xd7\xbd\xba\xc7\xc7\xbe\xee',
			lift: -1,
			renderFlag: 1,
			repeatAnim: 1,
			action: 0
		}
	],
	[
		22,
		{
			sprite: EFFECT + '\xba\xed\xb6\xf3\xc0\xce\xb5\xe5\xbd\xba\xc7\xc7\xbe\xee',
			lift: -1,
			renderFlag: 1,
			repeatAnim: 1,
			action: 0
		}
	],
	[
		23,
		{
			sprite: EFFECT + '\xc6\xf7\xc0\xcc\xc1\xf0\xbd\xba\xc7\xc7\xbe\xee',
			lift: -1,
			renderFlag: 1,
			repeatAnim: 1,
			action: 0
		}
	],
	[
		24,
		{
			sprite: EFFECT + '\xc7\xc1\xb8\xae\xc2\xa1\xbd\xba\xc7\xc7\xbe\xee',
			lift: -1,
			renderFlag: 1,
			repeatAnim: 1,
			action: 0
		}
	],
	[
		25,
		{
			sprite: EFFECT + '\xc7\xc3\xb7\xb9\xbe\xee\xbd\xba\xc7\xc7\xbe\xee',
			lift: -1,
			renderFlag: 1,
			repeatAnim: 1,
			action: 0
		}
	],
	[26, { sprite: EFFECT + '\xb7\xa1\xc7\xc7\xb5\xe5\xbb\xfe\xbf\xf6', animSpeed: 4, action: 0 }],
	[27, { sprite: EFFECT + '\xb8\xc5\xc1\xf6\xc4\xc3\xba\xd2\xb8\xb4', animSpeed: 2, action: 0 }],
	[28, { sprite: EFFECT + '\xbd\xba\xc7\xc1\xb7\xb9\xb5\xe5', animSpeed: 4, facing: [0, 6, 4, 2] }],
	[29, { sprite: EFFECT + '\xc6\xae\xb7\xa1\xc5\xb7', animSpeed: 2, action: 0 }],
	[30, { sprite: EFFECT + '\xc6\xae\xb8\xae\xc7\xc3\xbe\xd7\xbc\xc7', animSpeed: 2, action: 0 }],
	[31, { sprite: EFFECT + '\xbe\xee\xbd\xba\xc4\xf9\xc0\xcc\xc5\xa9', animSpeed: 4, action: 0 }],
	[
		32,
		{
			sprite: EFFECT + '\xc6\xf8\xc1\xd7_\xb7\xaf\xba\xea',
			animSpeed: 4,
			wave: ['effect\\itempokjuk.wav', AT_PLAYER],
			action: 0
		}
	],
	[
		33,
		{
			sprite: EFFECT + '\xc6\xf8\xc1\xd7_\xc8\xad\xc0\xcc\xc6\xae\xb5\xa5\xc0\xcc',
			animSpeed: 4,
			wave: ['effect\\itempokjuk.wav', AT_PLAYER],
			action: 0
		}
	],
	[
		34,
		{
			sprite: EFFECT + '\xc6\xf8\xc1\xd7_\xb9\xdf\xb7\xbb\xc5\xb8\xc0\xce',
			animSpeed: 4,
			wave: ['effect\\itempokjuk.wav', AT_PLAYER],
			action: 0
		}
	],
	[
		35,
		{
			sprite: EFFECT + '\xc6\xf8\xc1\xd7_\xbb\xfd\xc0\xcf',
			animSpeed: 4,
			wave: ['effect\\itempokjuk.wav', AT_PLAYER],
			action: 0
		}
	],
	[
		36,
		{
			sprite: EFFECT + '\xc6\xf8\xc1\xd7_\xc5\xa9\xb8\xae\xbd\xba\xb8\xb6\xbd\xba',
			animSpeed: 4,
			wave: ['effect\\itempokjuk.wav', AT_PLAYER],
			action: 0
		}
	],
	[37, { sprite: EFFECT + 'mobile_ef04', animSpeed: 4, action: 0 }],
	[
		38,
		{
			sprite: EFFECT + 'mashofa',
			animSpeed: 4,
			wave: ['effect\\t_\xbf\xa1\xb3\xca\xc1\xf6\xb9\xe6\xc3\xe2.wav', AT_PLAYER],
			action: 0
		}
	],
	[
		39,
		{
			sprite: EFFECT + 'soule',
			animSpeed: 4,
			wave: ['effect\\\xb8\xc5\xc1\xf7 \xc5\xa9\xb7\xa1\xbd\xac.wav', AT_PLAYER],
			action: 0
		}
	],
	[50, { sprite: EFFECT + '\xb1\xe2\xba\xbb\xc6\xae\xb7\xa6', lift: -1, renderFlag: 1, repeatAnim: 1, action: 0 }],
	[
		51,
		{
			sprite: EFFECT + '\xb4\xe3\xc8\xb2\xbb\xf6\xc6\xae\xb7\xa6',
			lift: -1,
			renderFlag: 1,
			repeatAnim: 1,
			action: 0
		}
	],
	[
		52,
		{
			sprite: EFFECT + '\xbe\xcf\xc3\xbb\xbb\xf6\xc6\xae\xb7\xa6',
			lift: -1,
			renderFlag: 1,
			repeatAnim: 1,
			action: 0
		}
	],
	[
		53,
		{
			sprite: EFFECT + '\xc0\xda\xc8\xab\xbb\xf6\xc6\xae\xb7\xa6',
			lift: -1,
			renderFlag: 1,
			repeatAnim: 1,
			action: 0
		}
	],
	[
		54,
		{
			sprite: EFFECT + '\xc3\xbb\xb7\xcf\xbb\xf6\xc6\xae\xb7\xa6',
			lift: -1,
			renderFlag: 1,
			repeatAnim: 1,
			action: 0
		}
	],
	[60, { sprite: MONSTER + 'stapo', lift: -8, animSpeed: 4, action: () => (rt.rand() % 2 === 0 ? 0 : 7) }],
	[
		61,
		{
			sprite: MONSTER + 'Ancient_tree',
			lift: -1,
			renderFlag: 1 | 4,
			animSpeed: () => ClampedRandom(3) + 8,
			repeatAnim: 1,
			pattern: 0,
			alpha: () => (rt.rand() % 71) + 70,
			size: () => f(f((rt.rand() % 11) * f(0.04)) + f(0.4)),
			color: [85, 255, 85],
			action: () => rt.rand() % 8
		}
	],
	[
		62,
		{
			sprite: MONSTER + 'ifrit',
			lift: -1,
			renderFlag: 1 | 4,
			animSpeed: () => ClampedRandom(3) + 8,
			repeatAnim: 1,
			pattern: 0,
			alpha: () => (rt.rand() % 71) + 70,
			size: () => f(f((rt.rand() % 11) * f(0.04)) + f(0.4)),
			color: [85, 255, 85],
			action: () => (rt.rand() % 8) + 0x20
		}
	],
	[
		63,
		{
			sprite: MONSTER + 'mavka_bullet',
			lift: -12,
			renderFlag: 1 | 4,
			animSpeed: 6,
			repeatAnim: 1,
			pattern: 0,
			alpha: 255,
			size: f(0.7),
			color: [155, 255, 155],
			action: () => rt.rand() % 8
		}
	],
	[
		64,
		{
			sprite: MONSTER + 'breeze',
			lift: -1,
			renderFlag: 1 | 4,
			animSpeed: 3,
			repeatAnim: 1,
			pattern: 0,
			alpha: 205,
			size: 2.5,
			color: [155, 155, 155],
			action: 0
		}
	],
	[
		65,
		{
			sprite: MONSTER + 'breeze',
			lift: -1,
			renderFlag: 1 | 4,
			animSpeed: 2,
			repeatAnim: 1,
			pattern: 0,
			alpha: 205,
			size: 2.5,
			color: [155, 155, 155],
			action: 4
		}
	],
	[70, { sprite: EFFECT + '\xb0\xc5\xbd\xba\xc6\xae', repeatAnim: 1 }],
	[71, { sprite: EFFECT + '\xba\xed\xb7\xa1\xbd\xba\xc6\xae', repeatAnim: 1 }],
	[72, { sprite: EFFECT + '\xbe\xc6\xc4\xed\xbe\xc6\xc7\xc3\xb7\xb9\xc0\xcc', repeatAnim: 1 }],
	[73, { sprite: EFFECT + '\xbe\xf7\xc8\xf7\xb9\xfa', repeatAnim: 1 }],
	[74, { sprite: EFFECT + '\xbf\xcd\xc0\xcf\xb5\xe5\xbd\xba\xc5\xe8', repeatAnim: 1 }],
	[75, { sprite: EFFECT + '\xc4\xa5\xb8\xae\xbf\xa1\xbe\xee', repeatAnim: 1 }],
	[76, { sprite: EFFECT + '\xc4\xbf\xc1\xee\xb5\xe5\xbc\xd2\xc0\xcf', repeatAnim: 1 }],
	[77, { sprite: EFFECT + '\xc4\xf0\xb7\xaf', repeatAnim: 1 }],
	[78, { sprite: EFFECT + '\xc6\xae\xb7\xce\xc7\xc8', repeatAnim: 1 }],
	[79, { sprite: EFFECT + '\xc6\xc4\xc0\xcc\xb7\xce\xc5\xd7\xc5\xa9\xb4\xd0', repeatAnim: 1 }],
	[80, { sprite: EFFECT + '\xc6\xe4\xc6\xae\xb7\xd1\xb7\xce\xc1\xf6', repeatAnim: 1 }],
	[81, { sprite: EFFECT + '\xc8\xf7\xc5\xcd', repeatAnim: 1 }],
	[82, { sprite: EFFECT + 'silent_brz', animSpeed: 4, repeatAnim: 1 }],
	[83, { sprite: EFFECT + 'magma_flow', animSpeed: 4, repeatAnim: 0 }],
	[84, { sprite: EFFECT + 'icemine', lift: -1, renderFlag: 1, animSpeed: 10, repeatAnim: 1 }],
	[85, { sprite: EFFECT + 'icemine_', lift: -1, renderFlag: 1, animSpeed: 10, repeatAnim: 0, action: 0 }],
	[86, { sprite: EFFECT + 'RK_DRAGONBREATH_WATER', animSpeed: 4 }],
	[87, { sprite: EFFECT + 'wideweb', animSpeed: 4 }],
	[88, { sprite: EFFECT + 'burnt', animSpeed: 4, repeatAnim: 1 }],
	[
		90,
		{
			sprite: EFFECT + '\xb1\xd7\xb6\xf3\xbf\xee\xb5\xe5\xb5\xe5\xb8\xae\xc7\xc1\xc6\xae',
			lift: -1,
			renderFlag: 1,
			repeatAnim: 1,
			action: 0
		}
	],
	[91, { sprite: EFFECT + '\xb3\xaa\xb9\xb5\xc0\xd9_\xbf\xcf\xbc\xba', lift: -4, animSpeed: 4, repeatAnim: 1 }],
	[94, { sprite: EFFECT + 'Black_Thunder\\Black_Thunder', lift: -4, animSpeed: 4, repeatAnim: 1 }],
	[95, { sprite: EFFECT + 'Black_Thunder\\Black_Thunder_Dark', lift: -4, animSpeed: 4, repeatAnim: 1 }],
	[
		96,
		{
			sprite: EFFECT + 'Barmund_Magic_Circle\\Angel_Magic_Circle',
			renderFlag: 1 | 4 | 8,
			animSpeed: 4,
			repeatAnim: 1
		}
	],
	[
		97,
		{
			sprite: EFFECT + 'Barmund_Magic_Circle\\Animal_Magic_Circle',
			renderFlag: 1 | 4 | 8,
			animSpeed: 4,
			repeatAnim: 1
		}
	],
	[
		98,
		{
			sprite: EFFECT + 'Barmund_Magic_Circle\\Devil_Magic_Circle',
			renderFlag: 1 | 4 | 8,
			animSpeed: 4,
			repeatAnim: 1
		}
	],
	[
		99,
		{
			sprite: EFFECT + 'Barmund_Magic_Circle\\Dragon_Magic_Circle',
			renderFlag: 1 | 4 | 8,
			animSpeed: 4,
			repeatAnim: 1
		}
	],
	[
		100,
		{
			sprite: EFFECT + 'Barmund_Magic_Circle\\Fish_Magic_Circle',
			renderFlag: 1 | 4 | 8,
			animSpeed: 4,
			repeatAnim: 1
		}
	],
	[
		101,
		{
			sprite: EFFECT + 'Barmund_Magic_Circle\\Human_Magic_Circle',
			renderFlag: 1 | 4 | 8,
			animSpeed: 4,
			repeatAnim: 1
		}
	],
	[
		102,
		{
			sprite: EFFECT + 'Barmund_Magic_Circle\\Insect_Magic_Circle',
			renderFlag: 1 | 4 | 8,
			animSpeed: 4,
			repeatAnim: 1
		}
	],
	[
		103,
		{
			sprite: EFFECT + 'Barmund_Magic_Circle\\Nothing_Magic_Circle',
			renderFlag: 1 | 4 | 8,
			animSpeed: 4,
			repeatAnim: 1
		}
	],
	[
		104,
		{
			sprite: EFFECT + 'Barmund_Magic_Circle\\Plant_Magic_Circle',
			renderFlag: 1 | 4 | 8,
			animSpeed: 4,
			repeatAnim: 1
		}
	],
	[
		105,
		{
			sprite: EFFECT + 'Barmund_Magic_Circle\\Undead_Magic_Circle',
			renderFlag: 1 | 4 | 8,
			animSpeed: 4,
			repeatAnim: 1
		}
	],
	// the Valentine and anniversary sprites (CRagEffect::Vallentine): plainly drawn, but EF_RO2YEAR's
	['vallentine', { sprite: EFFECT + 'vallentine', renderFlag: 1, action: 0, wave: [VALENTINE, AT_ACTOR] }],
	['vallentine2', { sprite: EFFECT + 'vallentine', renderFlag: 1, action: 1, wave: [VALENTINE, AT_ACTOR] }],
	['05val', { sprite: EFFECT + '05vallentine', renderFlag: 1, action: 0, wave: [VALENTINE, AT_ACTOR] }],
	['itemfast', { sprite: EFFECT + 'fast', renderFlag: 1, animSpeed: 4, action: 0, wave: [VALENTINE, AT_ACTOR] }],
	['ro2year', { sprite: EFFECT + 'ro2effect', animSpeed: 4, action: 0, wave: [VALENTINE, AT_ACTOR] }]
]);

/** id → { kinds, cue: [tick, wave, where], once (no starting over at the client's relay tick) } */
export const SPRITE_EFFECTS = new Map([
	[EF.EF_BLIND_S, { kinds: [22] }],
	[EF.EF_COBALT_TRAP, { kinds: [52] }],
	[EF.EF_DESPERADO, { kinds: [20], cue: [10, 'effect\\\xb5\xa5\xbd\xba\xc6\xe4\xb6\xf3\xb5\xb5.wav', AT_ACTOR] }],
	[EF.EF_EL_AQUAPLAY, { kinds: [72] }],
	[EF.EF_EL_BLAST, { kinds: [71] }],
	[EF.EF_EL_CHILLY_AIR, { kinds: [75] }],
	[EF.EF_EL_COOLER, { kinds: [77] }],
	[EF.EF_EL_CURSED_SOIL, { kinds: [76] }],
	[EF.EF_EL_GUST, { kinds: [70] }],
	[EF.EF_EL_HEATER, { kinds: [81] }],
	[EF.EF_EL_PETROLOGY, { kinds: [80] }],
	[EF.EF_EL_PYROTECHNIC, { kinds: [79] }],
	[EF.EF_EL_TROPIC, { kinds: [78] }],
	[EF.EF_EL_UPHEAVAL, { kinds: [73] }],
	[EF.EF_EL_WILD_STORM, { kinds: [74] }],
	[EF.EF_FLARE_S, { kinds: [25] }],
	[EF.EF_FREEZING_S, { kinds: [24] }],
	[EF.EF_HAMIBLOOD, { kinds: [1] }],
	[EF.EF_HAMICASTLE, { kinds: [0] }],
	[EF.EF_HELLSPLANT, { kinds: [63] }],
	[EF.EF_ICEMINE, { kinds: [84] }],
	[EF.EF_ICEMINE_1, { kinds: [85] }],
	[EF.EF_NPC_EARTHQUAKE, { kinds: [31], cue: [0, 'effect\\earth_quake.wav', AT_ACTOR], quakes: [0, 35, 70] }],
	[EF.EF_ISSEN, { kinds: [18], cue: [0, 'effect\\\xc0\xcf\xbc\xb6.wav', AT_ACTOR] }],
	[EF.EF_ITEM318, { kinds: [37] }],
	[EF.EF_ITEM_CLOUD, { kinds: [3] }],
	[EF.EF_ITEM_CURSE, { kinds: [4] }],
	[EF.EF_ITEM_RAIN, { kinds: [6] }],
	[EF.EF_ITEM_THUNDER, { kinds: [2] }],
	[EF.EF_ITEM_ZZZ, { kinds: [5] }],
	[EF.EF_KAEN, { kinds: [19] }],
	[EF.EF_KASUMIKIRI, { kinds: [17], cue: [0, 'effect\\\xbe\xc8\xb0\xb3\xba\xa3\xb1\xe2.wav', AT_ACTOR] }],
	[EF.EF_KIRIKAGE, { kinds: [15], cue: [0, 'effect\\\xb1\xd7\xb8\xb2\xc0\xda\xba\xa3\xb1\xe2.wav', AT_ACTOR] }],
	[EF.EF_LIGHTNING_S, { kinds: [21] }],
	[EF.EF_M01, { kinds: [7] }],
	[EF.EF_M02, { kinds: [8], cue: [5, 'effect\\\xc7\xae\xb9\xf6\xbd\xba\xc5\xcd.wav', AT_ACTOR] }],
	[EF.EF_M03, { kinds: [9] }],
	[EF.EF_M04, { kinds: [10] }],
	[EF.EF_M05, { kinds: [11] }],
	[EF.EF_M06, { kinds: [12] }],
	[EF.EF_M07, { kinds: [13] }],
	[EF.EF_MAGENTA_TRAP, { kinds: [53] }],
	[EF.EF_MAGICALBULLET, { kinds: [27], cue: [0, 'effect\\\xb8\xc5\xc1\xf6\xc4\xc3\xba\xed\xb8\xb4.wav', AT_ACTOR] }],
	[EF.EF_MAGMA_FLOW, { kinds: [83] }],
	[EF.EF_MAIZE_TRAP, { kinds: [51] }],
	[EF.EF_NORMAL_TRAP, { kinds: [50] }],
	[EF.EF_NPC_BURNT, { kinds: [88] }],
	[EF.EF_NPC_WIDEWEB, { kinds: [87] }],
	[EF.EF_POISON_S, { kinds: [23] }],
	[EF.EF_POK_100, { kinds: [100] }],
	[EF.EF_POK_101, { kinds: [101] }],
	[EF.EF_POK_102, { kinds: [102] }],
	[EF.EF_POK_103, { kinds: [103] }],
	[EF.EF_POK_104, { kinds: [104] }],
	[EF.EF_POK_105, { kinds: [105] }],
	[EF.EF_POK_94, { kinds: [94] }],
	[EF.EF_POK_95, { kinds: [95] }],
	[EF.EF_POK_96, { kinds: [96] }],
	[EF.EF_POK_97, { kinds: [97] }],
	[EF.EF_POK_98, { kinds: [98] }],
	[EF.EF_POK_99, { kinds: [99] }],
	[EF.EF_POK_BIRTH, { kinds: [35] }],
	[EF.EF_POK_CHRISTMAS, { kinds: [36] }],
	[EF.EF_POK_LOVE, { kinds: [32] }],
	[EF.EF_POK_MAGIC, { kinds: [63] }],
	[EF.EF_POK_THUNDER, { kinds: [91] }],
	[EF.EF_POK_VALEN, { kinds: [34] }],
	[EF.EF_POK_WHITE, { kinds: [33] }],
	[EF.EF_RAPIDSHOWER, { kinds: [26], cue: [20, 'effect\\\xb7\xa1\xc7\xc7\xb5\xe5\xbb\xfe\xbf\xf6.wav', AT_ACTOR] }],
	[EF.EF_RK_DRAGONBREATH_WATER, { kinds: [86] }],
	[EF.EF_SILENT_BREEZE, { kinds: [82] }],
	[EF.EF_SPREADATTACK, { kinds: [28] }],
	[EF.EF_SPR_MASH, { kinds: [38] }],
	[EF.EF_SPR_SOULE, { kinds: [39] }],
	[EF.EF_STONERING, { kinds: [60], cue: [0, 'effect\\wl_siennaexecrate.wav', AT_PLAYER] }],
	[EF.EF_SU_LUNATIC_CARROT_BEAT, { kinds: [90] }],
	[EF.EF_TATAMI, { kinds: [16] }],
	[EF.EF_TRACKING, { kinds: [29] }],
	[EF.EF_TRIPLEACTION, { kinds: [30], cue: [25, 'effect\\\xc6\xae\xb8\xae\xc7\xc3\xbe\xd7\xbc\xc7.wav', AT_PLAYER] }],
	[EF.EF_VACUUM, { kinds: [64, 65] }],
	[EF.EF_VERDURE_TRAP, { kinds: [54] }],
	[EF.EF_WALLOFTHORN, { kinds: [61] }],
	[EF.EF_VALLENTINE, { kinds: ['vallentine'], once: true }],
	[EF.EF_VALLENTINE2, { kinds: ['vallentine2'], once: true }],
	[EF.EF_05VAL, { kinds: ['05val'], once: true }],
	[EF.EF_ITEMFAST, { kinds: ['itemfast'], once: true }],
	[EF.EF_RO2YEAR, { kinds: ['ro2year'], once: true }]
]);

/** a value of a kind's, drawn when it is a function */
function draw(value) {
	return typeof value === 'function' ? value() : value;
}

/**
 * the direction (degrees) of x, y as the client finds it in its cosine table (CEffectPrim::Get_Angle)
 * @return {number}
 */
function heading(x, y) {
	const length = f(Math.sqrt(f(f(x * x) + f(y * y))));
	const normalY = f(y / length);
	const normalX = f(x / length);
	for (let degrees = 0; degrees <= 180; degrees++) {
		if (normalX >= rt.g_angleTables[1508 + degrees]) {
			return normalY >= 0 ? degrees : toInt16(360 - degrees);
		}
	}
	return 180;
}

/** a sprite over an actor: plays its action's frames where its master is */
export class EffectSprite extends Primitive {
	/**
	 * set up as a kind says, after the master's defaults (CRagEffect::TexturedClassChange)
	 * @param {object} kind of KINDS
	 * @param {RagEffect} master
	 */
	dress(kind, master) {
		const s = this.state;
		s.duration = master.state.duration;
		s.deltaPos2.y = 0;
		s.renderFlag = (s.renderFlag | LAYER_COLORS) >>> 0;
		s.pattern = (s.pattern | LAYER_COLORS) >>> 0;
		s.animSpeed = 2;
		s.repeatAnim = 0;
		s.alphaSpeed = 0;
		if ('lift' in kind) {
			s.deltaPos2.y = kind.lift;
		}
		if ('renderFlag' in kind) {
			s.renderFlag = kind.renderFlag;
		}
		if ('repeatAnim' in kind) {
			s.repeatAnim = kind.repeatAnim;
		}
		if ('pattern' in kind) {
			s.pattern = kind.pattern;
		}
		if ('color' in kind) {
			[s.red, s.green, s.blue] = kind.color;
		}
		// the random ones in the client's order
		if ('animSpeed' in kind) {
			s.animSpeed = draw(kind.animSpeed);
		}
		if ('alpha' in kind) {
			s.alpha = draw(kind.alpha);
		}
		if ('size' in kind) {
			s.size = draw(kind.size);
		}
		this.SetSpriteName(`${kind.sprite}.spr`);
		this.SetActionName(`${kind.sprite}.act`);
		if (kind.facing) {
			this.SetAction(facingAction(kind.facing, master), 16, 1);
		} else if ('action' in kind) {
			this.SetAction(draw(kind.action), 16, 1);
		}
		// what it is drawn with until its first tick
		this.shown = { position: { ...this.render.position }, scale: s.size, color: this.colorOf(s.alpha) };
	}

	/** 0xAARRGGBB of an alpha and the sprite's colour */
	colorOf(alpha) {
		const s = this.state;
		const rgb = (toUint8(s.red) << 16) + (toUint8(s.green) << 8) + toUint8(s.blue);
		return ((toUint32(toInt(alpha)) << 24) >>> 0) + rgb;
	}

	/** one tick: false once over */
	onProcess() {
		const s = this.state;
		const master = s.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		// on its master, lifted; it never moves off it (its offset stays zero, which turns a -0 into +0)
		const at = master.render.position;
		const lift = s.deltaPos2;
		s.orgPos.x = f(at.x + lift.x);
		s.orgPos.y = f(at.y + lift.y);
		s.orgPos.z = f(at.z + lift.z);
		this.render.position.x = f(s.orgPos.x + s.deltaPos.x);
		this.render.position.y = f(s.orgPos.y + s.deltaPos.y);
		this.render.position.z = f(s.orgPos.z + s.deltaPos.z);

		this.clampAlpha();
		this.shown = {
			position: { ...this.render.position },
			scale: s.size,
			color: this.colorOf(s.alpha)
		};
		if (!this.animate()) {
			return false;
		}
		++s.stateCnt;
		return s.stateCnt <= s.duration;
	}

	/**
	 * the client keeps alpha within 0 to maxAlpha (254) every tick. It would also fade a sprite out over what is
	 * left of its master's time when it outlives it, but only Triple Action's comes late enough to, and that one
	 * is drawn in its action's own colours, which the fade does not touch: so there is nothing to fade
	 */
	clampAlpha() {
		const s = this.state;
		const atLeast = s.minAlpha > s.alpha ? s.minAlpha : s.alpha;
		s.alpha = s.maxAlpha < atLeast ? s.maxAlpha : atLeast;
	}

	/** the next frame every animSpeed ticks: false when an action that does not loop is done */
	animate() {
		const s = this.state;
		const render = this.render;
		const action = this.GetActRes();
		if (s.stateCnt % s.animSpeed !== 0) {
			return true;
		}
		const frames = action.FrameCount(toUint32(render.previousAnimation));
		++render.curMotion;
		if (s.repeatAnim === 0) {
			return render.curMotion >>> 0 !== frames;
		}
		render.curMotion = toUint32(render.curMotion % (frames | 0)) | 0;
		return true;
	}

	/** shrinks it with its actor as the actor fades in or out (the client's ScaleByMaster) */
	fade(distance) {
		const actor = this.state.master && this.state.master.state.parent;
		if (actor) {
			actor.ScaleByFadePulse(distance);
		}
	}

	/** the frame's layers, as screen quads at the sprite's spot */
	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const view = cameraView().values;
		const s = this.state;
		const sprite = this.GetSprite();
		const action = this.GetActRes();
		const { position, scale, color } = this.shown;
		const depth = f(f(f(f(position.y * view[5]) + f(view[2] * position.x)) + f(view[8] * position.z)) + view[11]);
		const screenX = { v: 0 };
		const screenY = { v: 0 };
		const rhw = { v: 0 };
		rt.g_renderer.ProjectViewport(position, view, screenX, screenY, rhw);
		const distance = { v: rt.g_renderer.ScaleDistance(rhw.v) };
		this.fade(distance);
		const x = screenX.v;
		const y = screenY.v;
		const d = distance.v;
		const { width, height } = rt.g_renderer.viewport;
		const frame = action.Frame(this.render.previousAnimation, this.render.curMotion);
		for (let index = 0; index < frame.cellCount; ++index) {
			const cell = frame.Cell(index);
			if (cell.image === -1) {
				continue;
			}
			const image = sprite.images[cell.imageType][cell.image];
			const fullWidth = Math.imul(image.doubleWidth + 1, image.width) + cell.x;
			const fullHeight = Math.imul(image.doubleHeight + 1, image.height) + cell.y;
			const top = f(cell.y * scale * cell.scaleY * d + y);
			const bottom = f(fullHeight * scale * cell.scaleY * d + y);
			if (top >= height || bottom <= 0) {
				continue;
			}
			const near = f(cell.x * scale * cell.scaleX * d + x);
			const far = f(fullWidth * scale * cell.scaleX * d + x);
			// a mirrored layer runs from its far edge back
			const [left, right] = cell.mirrored & 1 ? [far, near] : [near, far];
			if (cell.mirrored & 1 ? right >= width || left <= 0 : left >= width || right <= 0) {
				continue;
			}
			const quad = makeStruct('SpriteQuad');
			quad.top = top;
			quad.left = left;
			quad.bottom = bottom;
			quad.right = right;
			quad.image = image;
			quad.bottomRhw = f(f(1 / f(f(f(bottom - y) * rt.cameraTangent()) + depth)) + 9.999999747378752e-5);
			quad.topRhw = f(f(1 / f(f(f(top - y) * rt.cameraTangent()) + depth)) + 9.999999747378752e-5);
			if (s.pattern & LAYER_COLORS) {
				const layer = cell.colorChannels;
				quad.color = toUint32((layer.alpha << 24) + (layer.red << 16) + (layer.green << 8) + layer.blue);
			} else {
				quad.color = color;
			}
			quad.angle = f(cell.rotation + s.roll);
			this.DrawQuad(quad, rt.ref(sprite, 'palette'), s.renderFlag, 0, 0, 0);
		}
	}
}

/**
 * the action of a kind seen from the camera: by the direction from the effect's target to its actor
 * @param {Array<number>} facing actions for each quarter turn
 * @param {RagEffect} master
 */
export function facingAction(facing, master) {
	const at = master.render.position;
	const from = master.state.deltaPos;
	const angle = heading(f(at.x - from.x), f(at.z - from.z));
	const camera = rt.g_modeMgr.GetGameMode().camera;
	let turned = toInt16(toInt16(toInt(camera.camera.yaw) + angle) % 360);
	if (turned < 0) {
		turned = toInt16(turned + 360);
	}
	if (turned >= 180 && turned < 270) {
		return facing[2];
	}
	if (turned >= 90 && turned < 180) {
		return facing[1];
	}
	if (turned >= 0 && turned < 90) {
		return facing[0];
	}
	return facing[3];
}

/** the master: a sprite over its actor, and its id's sound */
export class SpriteEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		if (actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		const effect = SPRITE_EFFECTS.get(this.state.type);
		const cue = effect.cue;
		if (cue && this.state.stateCnt === cue[0]) {
			this.follow();
			this.playWave(cue[1], cue[2]);
		}
		for (const kind of effect.kinds) {
			this.show(kind, effect);
		}
		if (effect.quakes && effect.quakes.includes(this.state.stateCnt)) {
			rt.g_modeMgr.GetGameMode().SendMsg(QUAKE, 0, 0, 0, 0);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	/** keeps to the actor */
	follow() {
		const at = this.state.parent.render.position;
		this.render.position.x = at.x;
		this.render.position.y = at.y;
		this.render.position.z = at.z;
	}

	/** puts the kind's sprite on, on its tick */
	show(number, effect) {
		this.follow();
		if (this.state.stateCnt === RELAY && !effect.once) {
			this.state.stateCnt = 0;
		}
		// Triple Action's sprite comes on its 30th tick, the others' on their first
		if (this.state.stateCnt !== (number === 30 ? 30 : 0)) {
			return;
		}
		const kind = putSprite(this, number);
		if (kind.wave) {
			this.playWave(...kind.wave);
		}
	}

	/** a sound from where the actor is, relative to the player; or at the player */
	playWave(wave, where) {
		if (where === AT_PLAYER) {
			rt.g_soundMgr.PlayWave(wave, 0, 0, 0, 250, 40, 1.0, 0);
			return;
		}
		const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
		const x = f(this.render.position.x - player.x);
		const z = f(this.render.position.z - player.z);
		rt.g_soundMgr.PlayWave(wave, x, 0, z, 250, 40, 1.0, 0);
	}
}

/**
 * puts a kind's sprite on an effect (the client's TexturedClassChange, without its sound)
 * @param {RagEffect} effect
 * @param {number} number of KINDS
 * @return {object} the kind
 */
export function putSprite(effect, number) {
	const kind = KINDS.get(number);
	const sprite = effect.LaunchEffectPrim(PP.PP_3DPARTICLE, vec3(0, 0, 0), EffectSprite);
	effect.state.currentPrimitive = sprite;
	sprite.dress(kind, effect);
	return kind;
}

/** @return {Array<string>} every sprite the ids may play (no extension) */
export function spriteNames() {
	return [...new Set([...KINDS.values()].map(kind => kind.sprite))];
}

for (const id of SPRITE_EFFECTS.keys()) {
	registerRagEffect(id, SpriteEffect);
}
