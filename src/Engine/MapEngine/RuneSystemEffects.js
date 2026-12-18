/**
 * Engine/MapEngine/RuneSystemEffects.js
 *
 * The rune tablet's flashes (CEZ2STRScreenEffect): the client spawns them on the player and pins them to the
 * tablet with SetWindowOffset(offset, 1, WID_RUNESYSTEMWND), at the offsets below; while they play the screen
 * darkens behind them. They are drawn over the windows (UiOverlay.js) and hide once the tablet is closed, as
 * the client's do.
 *
 * - ReceiveRuneRewardPacket: a disassembly, EF_RUNE_BROKEN at (598, 219)
 * - ReceiveRuneGradeResult: a grade up EF_RUNESET_UPGRADE_SUCCESS, a level up EF_RUNESET_UPGRADE_FAIL, both at
 *   (784, 161); else an activation, a set's EF_RUNESET_ACTIVE at (473, 286) or a rune's EF_RUNE_ACTIVE_FINISH
 *   at (598, 271)
 * - UIRuneSystemWnd UM_RUNE_REWARD_EFFECT (ReceiveRuneRewardResult, step > 0): the reward circle's step,
 *   EF_RUNE_SLOT_SMALL on the six around it, EF_RUNE_SLOT_BIG on the middle one
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import EffectManager from 'Renderer/EffectManager.js';
import Renderer from 'Renderer/Renderer.js';
import { bindRagEffects } from 'Renderer/Effects/RagEffect/RagEffectEngine.js';
import { g_effectMgr, setEffectWindow } from 'Renderer/Effects/RagEffect/CppRuntime.js';
import { EF } from 'Renderer/Effects/RagEffect/RagEffectData.js';
import Session from 'Engine/SessionStorage.js';
import { GRADE_UPDATE, RUNE_TYPE } from 'DB/RuneSystem/RuneSystemManager.js';
import RuneSystem from 'UI/Components/RuneSystem/RuneSystem.js';

/** the client's WID_RUNESYSTEMWND */
export const WID_RUNESYSTEMWND = 361;

/** UIRuneSystemWnd's UM_RUNE_REWARD_EFFECT: each reward step's place on the tablet, and its effect */
const REWARD_PLACES = [
	[712, 144],
	[799, 169],
	[853, 244],
	[853, 337],
	[799, 412],
	[711, 438],
	[712, 290]
];

let _registered = false;

/** The tablet, for LookupWindow(WID_RUNESYSTEMWND): its top left on the game's canvas while it is open */
function registerWindow() {
	if (_registered) {
		return;
	}
	_registered = true;
	setEffectWindow(WID_RUNESYSTEMWND, () => {
		if (!RuneSystem.__active || !RuneSystem._host || !Renderer.canvas) {
			return null;
		}
		const window = RuneSystem._host.getBoundingClientRect();
		const canvas = Renderer.canvas.getBoundingClientRect();
		return { geometry: { x: window.left - canvas.left, y: window.top - canvas.top } };
	});
}

/**
 * EffectLists::Spawn on the player, then SetWindowOffset(offset, 1, WID_RUNESYSTEMWND)
 *
 * @param {number} effectId
 * @param {number} x - on the tablet
 * @param {number} y
 */
export function playWindowEffect(effectId, x, y) {
	registerWindow();
	bindRagEffects(EffectManager);
	const effect = g_effectMgr.Spawn(Session.AID, effectId, 0.0, 0.0, 0.0, 0, -1, 0, 0);
	if (effect && typeof effect.SetWindowOffset === 'function') {
		effect.SetWindowOffset({ x, y, z: 0 }, 1, WID_RUNESYSTEMWND);
	}
}

/** ReceiveRuneRewardPacket: a disassembly went through */
export function playDecomposeEffect() {
	playWindowEffect(EF.EF_RUNE_BROKEN, 598, 219);
}

/**
 * ReceiveRuneGradeResult
 *
 * @param {number} state - GRADE_UPDATE from setRuneGrade
 * @param {number} type - RUNE_TYPE
 */
export function playGradeEffect(state, type) {
	if (state === GRADE_UPDATE.GRADE_INCREASED) {
		playWindowEffect(EF.EF_RUNESET_UPGRADE_SUCCESS, 784, 161);
	} else if (state === GRADE_UPDATE.LEVEL_INCREASED) {
		playWindowEffect(EF.EF_RUNESET_UPGRADE_FAIL, 784, 161);
	} else if (type === RUNE_TYPE.SET) {
		playWindowEffect(EF.EF_RUNESET_ACTIVE, 473, 286);
	} else {
		playWindowEffect(EF.EF_RUNE_ACTIVE_FINISH, 598, 271);
	}
}

/**
 * ReceiveRuneRewardResult: the step just rewarded (from 1), while the tablet is open
 *
 * @param {number} step
 */
export function playRewardEffect(step) {
	const place = REWARD_PLACES[step - 1];
	if (!place || !RuneSystem.__active) {
		return;
	}
	playWindowEffect(step === REWARD_PLACES.length ? EF.EF_RUNE_SLOT_BIG : EF.EF_RUNE_SLOT_SMALL, place[0], place[1]);
}
