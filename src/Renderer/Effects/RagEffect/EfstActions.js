/**
 * @module Renderer/Effects/RagEffect/EfstActions
 *
 * CSkillActionMgr's status side (SkillInfo.cpp): OnEfstBegin, OnEfstEnd and OnEfstUpdate build the status's
 * CEfstAction (EfstActionRegistrar: Skill/EfstActions.js, checked against the converted tests/reference/gen/EfstActionHandlers.gen.js)
 * and call it. The client reaches them from AM_STATUS_CHANGE's default case (GameObject.cpp) for a status with no
 * case of its own, and from CPlayer::ReapplySkillEffects; HasEfstAction decides which statuses the packet handlers send on to the
 * player (PlayerStatusChangeSent). Shadow Exceed's trail (EF_KAGEMUSYA) ends in CEfstAction_SHADOW_EXCEED::OnEfstEnd.
 */

import * as rt from './CppRuntime.js';
import { createEfstAction, hasEfstAction, registry } from '../Skill/EfstActions.js';

export { hasEfstAction };

const _failed = new Set();

/** CreateEfstAction, then action->method(...args): a new action each call (std::unique_ptr), none keeps state */
function run(efstId, method, args) {
	const action = createEfstAction(efstId);
	if (!action) {
		return false;
	}
	try {
		action[method](...args);
	} catch (error) {
		// a client member the runtime lacks: reported once
		const key = registry[efstId] + ':' + method;
		if (!_failed.has(key)) {
			_failed.add(key);
			console.warn(`[EfstActions] ${key.replace(':', '::')}`, error);
		}
	}
	return true;
}

/**
 * CSkillActionMgr: the converted code reaches it as g_skillActionMgr and CSkillActionMgr::GetInstance() (registered by
 * SkillDamage.js, the same object); its skill side is SkillActions.js's
 */
Object.assign(rt.g_skillActionMgr, {
	OnEfstBegin(efstId, value1, value2, value3, actor, flag) {
		return run(efstId, 'OnEfstBegin', [efstId, value1, value2, value3, actor, flag]);
	},
	OnEfstEnd(efstId, value1, value2, value3, actor) {
		return run(efstId, 'OnEfstEnd', [efstId, value1, value2, value3, actor]);
	},
	OnEfstUpdate(efstId, value, value2, value3, actor) {
		return run(efstId, 'OnEfstUpdate', [efstId, value, value2, value3, actor]);
	},
	HasEfstAction: hasEfstAction
});
