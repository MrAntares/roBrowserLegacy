/**
 * Engine/MapEngine/RuneSystem.js
 *
 * The rune tablet's packets (clients from 2023-08-02): the window toggled by
 * the server (ZC_RUNE_UI_TOGGLE), the activated runes and sets of a tag, the
 * results of activating, upgrading and equipping, decomposition, and the
 * sets' collection rewards (clients from 2024-10-16). Requests follow
 * CRuneSystemMgr::SendRequest; results follow the CGameMode handlers.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import RuneSystemManager, { RUNE_TYPE, countActiveSlots } from 'DB/RuneSystem/RuneSystemManager.js';
import RuneSystem from 'UI/Components/RuneSystem/RuneSystem.js';
import RuneDecomResult from 'UI/Components/RuneSystem/RuneDecomResult.js';
import EquipmentPropertiesManager from 'DB/EquipmentProperties/EquipmentPropertiesManager.js';
import { playDecomposeEffect, playGradeEffect, playRewardEffect } from './RuneSystemEffects.js';
import {
	REQUEST,
	RESULT_MESSAGES,
	DECOMPOSE_MESSAGES,
	REWARD_MESSAGES,
	YELLOW,
	notice,
	confirm,
	hasRewards,
	isSupported,
	sendRequest,
	sendWindowState
} from './RuneSystemRequest.js';

export { MIN_PACKETVER, REWARD_PACKETVER, isSupported } from './RuneSystemRequest.js';

/** CGameMode::HandleRuneResult: the message of a failure; the result back */
export function handleResult(result) {
	const name = RESULT_MESSAGES[result];
	if (name) {
		// TABLE_NOT_EXIST: DB_LOAD_NOT_YET in the chat, TABLE_NOT_EXIT in the box
		notice(result === 10 ? 'MSI_RUNESYSTEM_DB_LOAD_NOT_YET' : name);
		confirm(name);
	}
	return result;
}

/**
 * The equipment attributes window's rune set (SetCurRuneSet's Remove/AddExpansion, RefreshExpansion): the
 * equipped set, its active slots and grade
 *
 * @param {boolean} [refresh] - the active slots changed
 */
function syncEquipmentRuneSet(refresh = false) {
	const mgr = RuneSystemManager;
	const set = mgr.curRuneSet;
	EquipmentPropertiesManager.setRuneSet(set ? set.id : 0, set ? mgr.curSlotCount : 0, set ? set.grade : 0, refresh);
}

/** The window's UM_REFRESH, then UM_SET_PRESSED 1000 */
function refreshPressed() {
	if (RuneSystem.__active) {
		RuneSystem.refresh();
		RuneSystem.setPressed(1000);
	}
}

/**
 * ZC_RUNE_ACTIVATION_LIST (ReceiveRuneActivation)
 *
 * @param {object} pkt
 */
export function onActivationList(pkt) {
	RuneSystemManager.load().then(() => {
		const mgr = RuneSystemManager;
		pkt.ids.forEach(id => mgr.setRuneGrade(pkt.tagId, RUNE_TYPE.RUNE, id, 0, 0));
		const tag = mgr.getTag(pkt.tagId);
		if (!tag) {
			return;
		}
		mgr.updateActiveCount(tag, RUNE_TYPE.RUNE);
		RuneSystem.refresh();
	});
}

/**
 * ZC_RUNESET_GRADE_LIST (ReceiveRuneSetGrades): the tag is now known
 *
 * @param {object} pkt
 */
export function onGradeList(pkt) {
	RuneSystemManager.load().then(() => {
		const mgr = RuneSystemManager;
		pkt.sets.forEach(set => mgr.setRuneGrade(pkt.tagId, RUNE_TYPE.SET, set.id, set.grade, set.gradeLevel));
		const tag = mgr.getTag(pkt.tagId);
		if (!tag) {
			return;
		}
		mgr.updateActiveCount(tag, RUNE_TYPE.SET);
		tag.locked = true;
		if (mgr.curRuneSet && mgr.curRuneSet.tagId === pkt.tagId) {
			// get(264) reads the equipped set's grade when a script runs: the grade learnt here, without running
			// it again (the client refreshes neither here nor in ReceiveRuneActivation)
			syncEquipmentRuneSet();
		}
		RuneSystem.refresh();
	});
}

/**
 * ReceiveRuneGradeResult: a rune or set activated, a set upgraded
 *
 * @param {number} type - RUNE_TYPE
 * @return {function(object)}
 */
function onGradeResult(type) {
	return pkt =>
		RuneSystemManager.load().then(() => {
			const mgr = RuneSystemManager;
			if (handleResult(pkt.result) === 0) {
				const previous = mgr.curSlotCount;
				const state = mgr.setRuneGrade(pkt.tagId, type, pkt.runeId, pkt.grade | 0, pkt.gradeLevel | 0);
				playGradeEffect(state, type);
				const set = mgr.curRuneSet;
				if (set) {
					const slots = countActiveSlots(set);
					if (previous !== slots) {
						mgr.curSlotCount = slots;
					}
					// the slot count and the grade its script reads; it runs again when the slots changed
					syncEquipmentRuneSet(previous !== slots);
				}
			}
			mgr.requestPending = false;
			refreshPressed();
		});
}

export const onRuneActivateResult = onGradeResult(RUNE_TYPE.RUNE);
export const onRuneSetResult = onGradeResult(RUNE_TYPE.SET);

/**
 * ApplyRuneSetResultWithRequest: the equipped set, then the tag's state
 *
 * @param {object} pkt
 * @param {boolean} withGrade - ZC_RUNESET_CURRENT_WITH_GRADE
 */
function applyCurrent(pkt, withGrade) {
	return RuneSystemManager.load().then(() => {
		const mgr = RuneSystemManager;
		if (withGrade) {
			mgr.curRuneSet = null;
		}
		if (handleResult(pkt.result) === 0) {
			mgr.setCurRuneSet(pkt.tagId, pkt.runeId, withGrade ? pkt.grade : -1, withGrade ? pkt.gradeLevel : -1);
			syncEquipmentRuneSet();
		}
		sendRequest(REQUEST.TAG_INFO, null, pkt.tagId);
		RuneSystem.refresh();
	});
}

export const onCurrent = pkt => applyCurrent(pkt, false);
export const onCurrentWithGrade = pkt => applyCurrent(pkt, true);

/**
 * ZC_RUNESET_EQUIP_RESULT (ApplyRuneSetResult)
 *
 * @param {object} pkt
 */
export function onEquipResult(pkt) {
	return RuneSystemManager.load().then(() => {
		if (handleResult(pkt.result) === 0) {
			RuneSystemManager.setCurRuneSet(pkt.tagId, pkt.runeId, -1, -1);
			syncEquipmentRuneSet();
		}
		RuneSystem.refresh();
	});
}

/**
 * ZC_RUNE_DECOMPOSE_RESULT (ReceiveRuneRewardPacket)
 *
 * @param {object} pkt
 */
export function onDecomposeResult(pkt) {
	if (pkt.result === 0) {
		playDecomposeEffect();
		RuneSystem.refresh();
		RuneDecomResult.open(pkt.itemIds, pkt.counts);
	} else if (DECOMPOSE_MESSAGES[pkt.result]) {
		notice(DECOMPOSE_MESSAGES[pkt.result]);
		if (pkt.result !== 1) {
			confirm(DECOMPOSE_MESSAGES[pkt.result]);
		}
	}
	RuneSystemManager.requestPending = false;
	refreshPressed();
}

/**
 * ZC_RUNE_UI_TOGGLE (ToggleWindow169)
 *
 * @param {object} pkt
 */
export function onToggle(pkt) {
	if (pkt.open) {
		RuneSystem.open();
	} else {
		RuneSystem.close();
	}
}

/**
 * ZC_RUNE_UI_OPEN_REQUEST (RequestWindow169): the client asks back with CZ_RUNE_UI_OPEN 0
 *
 * @param {object} pkt
 */
export function onOpenRequest(pkt) {
	if (pkt.open) {
		if (!RuneSystem.__active) {
			sendWindowState(0);
		}
	} else {
		RuneSystem.close();
	}
}

/**
 * ZC_RUNESET_REWARD_STEPS (ReceiveRuneRewardSteps)
 *
 * @param {object} pkt
 */
export function onRewardSteps(pkt) {
	return RuneSystemManager.load().then(() => {
		pkt.steps.forEach(entry => RuneSystemManager.setRewardStep(pkt.tagId, entry.id, entry.step));
		RuneSystem.refresh();
	});
}

/**
 * ZC_RUNESET_REWARD_RESULT (ReceiveRuneRewardResult)
 *
 * @param {object} pkt
 */
export function onRewardResult(pkt) {
	if (pkt.result === 0) {
		return RuneSystemManager.load().then(() => {
			RuneSystemManager.setRewardStep(pkt.tagId, pkt.runeId, pkt.step);
			RuneSystem.refresh();
			playRewardEffect(pkt.step);
		});
	}
	if (REWARD_MESSAGES[pkt.result]) {
		notice(REWARD_MESSAGES[pkt.result], YELLOW);
	}
	return Promise.resolve();
}

/**
 * A handler that runs only while the current server's client version has the feature:
 * the map engine hooks once per page, and another server can have another version
 *
 * @param {function(): boolean} supported
 * @param {function(object)} handler
 * @return {function(object)}
 */
function when(supported, handler) {
	return pkt => (supported() ? handler(pkt) : undefined);
}

/**
 * Hook the packets, whatever the first server's version: each checks the current one
 */
export default function RuneSystemEngine() {
	const hook = (packet, handler) => Network.hookPacket(packet, when(isSupported, handler));
	hook(PACKET.ZC.RUNE_ACTIVATION_LIST, onActivationList);
	hook(PACKET.ZC.RUNESET_GRADE_LIST, onGradeList);
	hook(PACKET.ZC.RUNE_ACTIVATE_RESULT, onRuneActivateResult);
	hook(PACKET.ZC.RUNESET_ACTIVATE_RESULT, onRuneSetResult);
	hook(PACKET.ZC.RUNESET_UPGRADE_RESULT, onRuneSetResult);
	hook(PACKET.ZC.RUNESET_CURRENT, onCurrent);
	hook(PACKET.ZC.RUNESET_CURRENT_WITH_GRADE, onCurrentWithGrade);
	hook(PACKET.ZC.RUNESET_EQUIP_RESULT, onEquipResult);
	hook(PACKET.ZC.RUNE_DECOMPOSE_RESULT, onDecomposeResult);
	hook(PACKET.ZC.RUNE_UI_TOGGLE, onToggle);
	hook(PACKET.ZC.RUNE_UI_OPEN_REQUEST, onOpenRequest);
	Network.hookPacket(PACKET.ZC.RUNESET_REWARD_STEPS, when(hasRewards, onRewardSteps));
	Network.hookPacket(PACKET.ZC.RUNESET_REWARD_RESULT, when(hasRewards, onRewardResult));
}
