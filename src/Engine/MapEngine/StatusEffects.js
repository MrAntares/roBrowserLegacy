/**
 * Engine/MapEngine/StatusEffects.js
 *
 * Start and stop the effects listed in DB/Status/StatusEffectTable.js when an
 * actor's status turns on or off.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import StatusEffectTable from 'DB/Status/StatusEffectTable.js';
import EffectManager from 'Renderer/EffectManager.js';
import EntityManager from 'Renderer/EntityManager.js';
import { spawnStatusEffect, retireStatusEffect } from 'Renderer/Effects/RagEffect/SkillActions.js';
import { hasEfstAction } from 'Renderer/Effects/RagEffect/EfstActions.js';

/**
 * @param {number} AID actor id
 * @param {number} status status id (StatusConst)
 * @param {number} state 1 on, 0 off
 */
export function updateStatusEffects(AID, status, state) {
	const row = StatusEffectTable[status];
	// a status with a status action: the client's class plays it (EfstActions.js, through StatusChange.js)
	if (!row || hasEfstAction(status)) {
		return;
	}

	const loops = row.loop || [];
	const entity = EntityManager.get(AID);

	// The client's status actions spawn these by name through its effect manager when a status begins (and
	// when one is sent again) and retire them when it ends: drawn by the converted effect code, a screen
	// effect in front of its actor. roBrowser's own rows are left for names the client manager lacks.
	if (state == 1) {
		(row.start || []).forEach(effectId => {
			if (!spawnStatusEffect(entity, effectId)) {
				EffectManager.spam({ effectId, ownerAID: AID });
			}
		});
		loops.forEach(effectId => {
			// an endless effect is retained: spawned again, the running one is kept (as the client's spawn does)
			if (!spawnStatusEffect(entity, effectId) && !EffectManager.has(AID, effectId)) {
				EffectManager.spam({ effectId, ownerAID: AID, persistent: true });
			}
		});
	} else if (state == 0) {
		loops.forEach(effectId => {
			if (!retireStatusEffect(entity, effectId)) {
				EffectManager.remove(null, AID, effectId);
			}
		});
	}
}
