/**
 * Engine/MapEngine/PartyMemberEffect.js
 *
 * The party ring (EF_PARTY) the client puts under each party member on a PK map
 * (CGameActor::ShowPartyMemberEffect, RenderObject.cpp; CSession's AddPartyMember, ClientMessenger.cpp):
 *   - CWorld::isPKZone is set by ZC_NOTIFY_MAPPROPERTY (FREEPVPZONE, PVPSERVERZONE) and ZC_NOTIFY_MAPPROPERTY2
 *     (PENALTY_FREEPKZONE, NOPENALTY_FREEPKZONE, BATTLEFIELD), isEventPVPMode by EVENTPVPZONE; neither is
 *     cleared but by a new map (a later MAPPROPERTY_NOTHING leaves them)
 *   - a party member entering the view (AM_NEWENTRY / AM_STANDENTRY / AM_MOVEENTRY ...) gets it, once
 *   - a member added to the party list gets it, once
 *   - ClearPartyMembers and a member leaving take it off (AM_DELETE_EFFECT EF_PARTY)
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Session from 'Engine/SessionStorage.js';
import EffectConst from 'DB/Effects/EffectConst.js';
import EntityManager from 'Renderer/EntityManager.js';
import EffectManager from 'Renderer/EffectManager.js';
import PartyFriends from 'UI/Components/PartyFriends/PartyFriends.js';

/** @return {boolean} CWorld::isPKZone || CWorld::isEventPVPMode */
export function inPkZone() {
	return !!(Session.mapState && (Session.mapState.isPKZone || Session.mapState.isEventPVPMode));
}

/**
 * EffectActor::LaunchEffect(EF_PARTY) unless the actor has one (HasId)
 *
 * @param {number} aid
 */
function launchPartyEffect(aid) {
	const entity = EntityManager.get(aid);
	if (!entity || EffectManager.has(aid, EffectConst.EF_PARTY)) {
		return;
	}
	EffectManager.spam({ effectId: EffectConst.EF_PARTY, ownerAID: aid, position: entity.position });
}

/**
 * CGameActor::ShowPartyMemberEffect: an actor that just came into view
 *
 * @param {number} aid
 */
export function showPartyMemberEffect(aid) {
	if (inPkZone() && PartyFriends.isPartyAccount && PartyFriends.isPartyAccount(aid, false)) {
		launchPartyEffect(aid);
	}
}

/**
 * CSession's AddPartyMember: a member new to the list
 *
 * @param {number} aid
 */
export function addPartyMemberEffect(aid) {
	if (inPkZone()) {
		launchPartyEffect(aid);
	}
}

/**
 * AM_DELETE_EFFECT EF_PARTY on the members (ClearPartyMembers, a member leaving)
 *
 * @param {Array<number>} aids
 */
export function removePartyMemberEffects(aids) {
	for (const aid of aids) {
		EffectManager.remove(null, aid, [EffectConst.EF_PARTY]);
	}
}
