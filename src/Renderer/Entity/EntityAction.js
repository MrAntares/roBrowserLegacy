/**
 * Renderer/EntityAction.js
 *
 * Manage entity action (animation state, action mapping, setAction).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

/**
 * @typedef {Object} EntityAnimationState
 * @property {number} tick Animation start tick
 * @property {number} frame Current frame index
 * @property {boolean} repeat Loop animation
 * @property {boolean} play Play animation flag
 * @property {boolean} next Next frame ready flag
 * @property {number} delay Animation frame delay
 * @property {boolean|Object} save Saved pending action option
 * @property {boolean|Object} sequence Frame schedule {frames, interval ms, loop} (CRenderObject::SetFrameSequence)
 */

/**
 * EntityAction mixin
 * Adds animation action state, action constants, and setAction method to Entity.
 *
 * @mixin EntityAction
 * @property {Action} ACTION Action mapping constants (IDLE, WALK, ATTACK, etc.)
 * @property {EntityAnimationState} animation Current animation playback state
 * @property {function(Object): void} setAction Set entity animation action
 */

import DB from 'DB/DBManager.js';
import Altitude from 'Renderer/Map/Altitude.js';
import Client from 'Core/Client.js';
import Session from 'Engine/SessionStorage.js';
import StatusState from 'DB/Status/StatusState.js';

// Desktop client timing constants (RenderObject.cpp:168, Player.cpp:94,595-608)
const ACT_TICK_MS = 24.0;
const AVG_ATTACK_SPEED = 432.0;
const MAX_ATTACK_SPEED = 432;

/**
 * Action frames
 */
function Action() {
	this.IDLE = 0;
	this.ATTACK = -2;

	this.WALK = -1;
	this.SIT = -1;
	this.PICKUP = -1;
	this.READYFIGHT = -1;
	this.FREEZE = -1;
	this.HURT = -1;
	this.DIE = -1;
	this.FREEZE2 = -1;
	this.ATTACK1 = -1;
	this.ATTACK2 = -1;
	this.ATTACK3 = -1;
	this.SKILL = -1;
	this.ACTION = -1;

	this.SPECIAL = -1;
	this.PERF1 = -1;
	this.PERF2 = -1;
	this.PERF3 = -1;
}

/**
 * Animation object
 */
function Animation() {
	this.tick = 0;
	this.frame = 0;
	this.startFrame = 0;
	this.repeat = true;
	this.play = true;
	this.next = false;
	this.delay = 0;
	this.save = false;
	this.speed = false;
	this.length = false;
	this.speedScale = 1.0;
	this.motionSpeedScale = 1.0;
	this.overrideSpeed = null;
	this.motionFinishThreshold = 1.0;
}

/**
 * Set pending motion speed scale factor from attackMT
 * (matches CPc::SetModifyFactorOfmotionSpeed in Player.cpp:595-608 and
 * CGameActor::SetModifyFactorOfmotionSpeed in RenderObject.cpp:2700-2707).
 * Consumed and reset to 1.0 on the next setAction() call.
 *
 * @param {number} value attackMT in ms
 */
function setModifyFactorOfMotionSpeed(value) {
	if (typeof value !== 'number' || !isFinite(value) || value <= 0) {
		this.animation.motionSpeedScale = 1.0;
		return;
	}

	let speed = value;
	const isPC = this.objecttype === this.constructor.TYPE_PC || this.objecttype === this.constructor.TYPE_DISGUISED;
	const isBow = isPC && DB.isBow(DB.getWeaponType(this.weapon, true));

	if (!isBow && speed > MAX_ATTACK_SPEED) {
		speed = MAX_ATTACK_SPEED;
	}

	this.animation.motionSpeedScale = speed / AVG_ATTACK_SPEED;
}

/**
 * Override active animation speed in raw ACT 24ms-tick units
 * (matches CRenderObject::SetAnimationSpeed in RenderObject.cpp:658-665).
 *
 * @param {number} rawSpeed
 */
function setAnimationSpeed(rawSpeed) {
	if (typeof rawSpeed === 'number' && isFinite(rawSpeed) && rawSpeed > 0) {
		this.animation.overrideSpeed = rawSpeed;
	}
}

/**
 * Resolve raw ACT speed (in 24ms ticks, clamped >= 1.0) for an action entry.
 *
 * @param {object|null} actAction
 * @returns {number}
 */
function getRawActionSpeed(actAction) {
	if (actAction && typeof actAction.speed === 'number' && actAction.speed > 0) {
		return Math.max(actAction.speed, 1.0);
	}
	if (actAction && typeof actAction.delay === 'number' && actAction.delay > 0) {
		return Math.max(actAction.delay / ACT_TICK_MS, 1.0);
	}
	return 4.0;
}

/**
 * Resolve the entity's current body ACT action entry (if cached in Client/MemoryManager).
 *
 * @param {number} [actionOverride]
 * @returns {{ act: object, action: object }|null}
 */
function getCachedBodyAction(actionOverride) {
	const files = this.files && this.files.body;
	if (!files || !files.act) {
		return null;
	}
	const act = Client.loadFile(files.act);
	if (!act || !act.actions || !act.actions.length) {
		return null;
	}
	const safeAction =
		typeof actionOverride === 'number' && actionOverride >= 0
			? actionOverride
			: this.action < 0
				? this.ACTION.IDLE
				: this.action;
	const actionIdx = (safeAction * 8) % act.actions.length;
	const action = act.actions[actionIdx];
	if (!action || !action.animations || !action.animations.length) {
		return null;
	}
	return { act, action };
}

/**
 * Compute active render.speed in raw ACT 24ms-tick units
 * (matches CRenderObject::SetAction in RenderObject.cpp:499-535).
 *
 * @param {number} [actionOverride]
 * @returns {number}
 */
function getActiveRenderSpeed(actionOverride) {
	const anim = this.animation;
	if (anim && typeof anim.speed === 'number' && anim.speed > 0) {
		return anim.speed / ACT_TICK_MS;
	}
	if (anim && typeof anim.overrideSpeed === 'number' && anim.overrideSpeed > 0) {
		return anim.overrideSpeed;
	}
	const cached = getCachedBodyAction.call(this, actionOverride);
	const baseSpeed = cached ? getRawActionSpeed(cached.action) : 4.0;
	const scale = anim && typeof anim.speedScale === 'number' && anim.speedScale > 0 ? anim.speedScale : 1.0;
	return baseSpeed * scale;
}

/**
 * Scan the entity's current attack action for the "atk" sound frame
 * (matches CGameActor::GetAttackMotion in RenderObject.cpp:2297-2314).
 *
 * @param {number} [actionOverride]
 * @returns {number}
 */
function getAttackMotionFrame(actionOverride) {
	const cached = getCachedBodyAction.call(this, actionOverride);
	if (!cached) {
		return -1;
	}
	const { act, action } = cached;
	const count = Math.max(action.animations.length, 1);
	const sounds = act.sounds || [];
	for (let frame = 0; frame < count; ++frame) {
		const soundIdx = action.animations[frame].sound;
		if (soundIdx !== -1 && sounds[soundIdx] === 'atk') {
			return frame;
		}
	}
	return count - (count !== 1 ? 2 : 1);
}

/**
 * Check whether an action represents a special state where walk requests are
 * deferred (pre-engaged) until the state ends (matches CPlayer::IsSpecialState).
 *
 * @param {object} entity
 * @param {number} action
 * @returns {boolean}
 */
function isSpecialState(entity, action) {
	const A = entity.ACTION;
	if (action === -1 || action === undefined) {
		return false;
	}
	// Matches CPlayer::IsSpecialState (Player.cpp:553-579):
	// ST_SKILL and ST_BEGIN_SKILL are intentionally NOT special states so walk
	// requests are never trapped during cast poses or after a skill fails.
	return (
		action === A.ATTACK ||
		action === A.ATTACK1 ||
		action === A.ATTACK2 ||
		action === A.ATTACK3 ||
		action === A.PICKUP ||
		action === A.SIT ||
		action === A.SPECIAL ||
		action === A.PERF1 ||
		action === A.PERF2 ||
		action === A.PERF3
	);
}

/**
 * Flush any deferred (pre-engaged) move request when leaving a special state
 * (matches CPlayer::SetState lines 5721-5728).
 *
 * @param {object} entity
 * @param {number} previousAction
 */
function flushPreengageMove(entity, previousAction) {
	if (entity === Session.Entity && entity.isPreengageMove && isSpecialState(entity, previousAction)) {
		const x = entity.preengageX;
		const y = entity.preengageY;
		entity.isPreengageMove = false;
		entity.preengageX = -1;
		entity.preengageY = -1;
		if (typeof entity.onPreengageMove === 'function') {
			entity.onPreengageMove(x, y);
		}
	}
}

/**
 * Modify action, reinitialize animation
 *
 * @param {object} option
 */
function setAction(option) {
	const anim = this.animation;

	// CPc::SetState: in ST_NATURE_PROTECTION (the tree) the actor takes no other state but death
	if (this.natureProtection && option.action !== this.ACTION.DIE) {
		return;
	}

	if (option.delay) {
		const targetDelay = option.delay < 1000000000 ? Date.now() + option.delay : option.delay;
		if (targetDelay > Date.now()) {
			anim.delay = targetDelay;
			option.delay = 0;
			anim.save = option;
			anim.next = false;
			return;
		}
		option.delay = 0;
	}
	// Know attack frame based on weapon type
	if (option.action === this.ACTION.ATTACK) {
		if (this.objecttype === this.constructor.TYPE_PC) {
			let attack = DB.getWeaponAction(this.weapon, this._job, this._sex);
			if (attack === 0 && this.weapon > 0 && DB.isSecondaryAttackMode(this._job, this._sex, this.weapon)) {
				attack = 2;
			}
			option.action = [this.ACTION.ATTACK1, this.ACTION.ATTACK2, this.ACTION.ATTACK3][attack];

			if (!option.length) {
				const slice = DB.getAttackSlice(this._job, this.weapon);
				if (slice) {
					if (typeof option.frame === 'undefined' || option.frame === 0) {
						option.frame = slice.frame;
					}
					option.length = slice.length;
				}
			}
		}

		// No action loaded yet
		if (option.action === -2) {
			option.action = this.ACTION.ATTACK1;
		}
	}

	const prevAction = this.action;
	const wasWalking = prevAction === this.ACTION.WALK;
	const newAction = option.action === -1 || typeof option.action === 'undefined' ? this.ACTION.IDLE : option.action;
	const willWalk = newAction === this.ACTION.WALK;

	if (
		wasWalking &&
		!willWalk &&
		!this.isFastMoving &&
		this.walk &&
		this.walk.total > 0 &&
		this.objecttype !== this.constructor.TYPE_FALCON &&
		this.objecttype !== this.constructor.TYPE_WUG
	) {
		this.resetRoute();
	}

	this.action = newAction;
	anim.tick = Date.now() + 0;
	anim.delay = 0;
	anim.frame = option.frame || 0;
	anim.startFrame = anim.frame;
	anim.speed = option.speed || false;
	anim.length = option.length || false;
	anim.repeat = option.repeat || false;
	anim.play = typeof option.play !== 'undefined' ? option.play : true;

	// Consume pending motionSpeedScale and reset (matches CRenderObject::SetAction in RenderObject.cpp:517-531)
	anim.speedScale =
		typeof option.speedScale === 'number' && option.speedScale > 0
			? option.speedScale
			: typeof anim.motionSpeedScale === 'number' && anim.motionSpeedScale > 0
				? anim.motionSpeedScale
				: 1.0;
	anim.motionSpeedScale = 1.0;
	anim.overrideSpeed =
		typeof option.overrideSpeed === 'number' && option.overrideSpeed > 0 ? option.overrideSpeed : null;
	anim.motionFinishThreshold =
		typeof option.motionFinishThreshold === 'number' && option.motionFinishThreshold > 0
			? option.motionFinishThreshold
			: 1.0;
	if (
		this.isFastMoving &&
		option.play === true &&
		this._bodyState !== StatusState.BodyState.STONE &&
		this._bodyState !== StatusState.BodyState.FREEZE
	) {
		this.isMotionFreezed = false;
	}
	anim.next = option.next || false;
	anim.sequence = option.sequence || false;
	anim.save = false;

	// Reset sounds
	this.sound.free();

	// Flush deferred move when transitioning out of a special state (e.g. attack/pickup finished via animation.next)
	if (prevAction !== newAction) {
		flushPreengageMove(this, prevAction);
	}
}

/**
 * Official-parity state transition (matches CPlayer::SetState -> CPc::SetState -> CGameActor::SetState).
 *
 * @param {number} state Target ACTION constant
 * @param {boolean} [resetPosition=true] Whether leaving ST_DAMAGE snaps to damageDestX/Y (false for STOPMOVE_FORCE)
 * @param {object} [option] Optional animation overrides
 */
function setState(state, resetPosition = true, option = null) {
	if (this.action === this.ACTION.DIE || state === -1 || typeof state === 'undefined') {
		return;
	}

	const prevAction = this.action;

	// CPlayer::SetState
	if (this === Session.Entity) {
		if (state !== this.ACTION.WALK && this.walk) {
			this.walk.destCellX = -1;
			this.walk.destCellY = -1;
		}
		flushPreengageMove(this, prevAction);
	}

	// CPc::SetState / CGameActor::SetState: snap to damage destination when exiting ST_DAMAGE with resetPosition=true
	if (prevAction === this.ACTION.HURT) {
		if (
			resetPosition &&
			typeof this.damageDestX === 'number' &&
			typeof this.damageDestY === 'number' &&
			isFinite(this.damageDestX) &&
			isFinite(this.damageDestY)
		) {
			this.position[0] = this.damageDestX;
			this.position[1] = this.damageDestY;
			this.position[2] = Altitude.getCellHeight(this.damageDestX, this.damageDestY);
		}
		if (state !== this.ACTION.HURT) {
			this.damageDestX = null;
			this.damageDestY = null;
		}
	}

	switch (state) {
		case this.ACTION.WALK:
			this.isCounter = false;
			if (this._bodyState !== StatusState.BodyState.STONE && this._bodyState !== StatusState.BodyState.FREEZE) {
				this.isMotionFreezed = false;
			}
			this.headDir = 0;
			if (typeof this.unregisterPos === 'function') {
				this.unregisterPos();
			}
			if (!this.isAsuraAttack && this.action !== this.ACTION.WALK) {
				this.setAction({
					action: this.ACTION.WALK,
					frame: 0,
					repeat: true,
					play: true,
					...(option || {})
				});
			} else {
				this.action = this.ACTION.WALK;
				this.animation.delay = 0;
				this.animation.save = false;
				this.animation.next = false;
			}
			break;

		case this.ACTION.IDLE: {
			if (typeof this.registerPos === 'function') {
				this.registerPos();
			}
			// Matches CPc::SetState(ST_STAND) in Player.cpp:4524-4558:
			// Exiting ST_ATTACK / ST_DAMAGE / ST_BEGIN_SKILL enters ATTACKWAIT (READYFIGHT).
			// Exiting ST_WALK always returns to IDLE (even with active healthState buffs such as Angelus).
			const isPC =
				this.objecttype === this.constructor.TYPE_PC || this.objecttype === this.constructor.TYPE_DISGUISED;
			const wasCombatPose =
				prevAction === this.ACTION.ATTACK ||
				prevAction === this.ACTION.ATTACK1 ||
				prevAction === this.ACTION.ATTACK2 ||
				prevAction === this.ACTION.ATTACK3 ||
				prevAction === this.ACTION.HURT ||
				(prevAction === this.ACTION.SKILL && !this.animation.play);
			const standAction =
				isPC && this.ACTION.READYFIGHT !== -1 && wasCombatPose ? this.ACTION.READYFIGHT : this.ACTION.IDLE;
			this.setAction({
				action: standAction,
				frame: 0,
				repeat: true,
				play: true,
				...(option || {})
			});
			break;
		}

		case this.ACTION.HURT:
			if (typeof this.registerPos === 'function') {
				this.registerPos();
			}
			if (typeof this.damageDestX !== 'number' || typeof this.damageDestY !== 'number') {
				this.damageDestX = this.position[0];
				this.damageDestY = this.position[1];
			}
			this.damageStartTick = Date.now();
			this.setAction({
				action: this.ACTION.HURT,
				frame: 0,
				repeat: false,
				play: true,
				...(option || {})
			});
			break;

		case this.ACTION.SIT:
			if (typeof this.registerPos === 'function') {
				this.registerPos();
			}
			this.setAction({
				action: this.ACTION.SIT,
				frame: 0,
				repeat: true,
				play: true,
				...(option || {})
			});
			break;

		case this.ACTION.DIE:
			this.isMotionFreezed = false;
			this.isCounter = false;
			if (typeof this.unregisterPos === 'function') {
				this.unregisterPos();
			}
			this.setAction({
				action: this.ACTION.DIE,
				frame: 0,
				repeat: this.objecttype === this.constructor.TYPE_PC,
				play: true,
				next: false,
				...(option || {})
			});
			break;

		default:
			if (typeof this.registerPos === 'function') {
				this.registerPos();
			}
			this.setAction({
				action: state,
				frame: 0,
				repeat: false,
				play: true,
				...(option || {})
			});
			break;
	}
}

/**
 * Initialize Entity action
 */
export default function Init() {
	this.ACTION = new Action();
	this.animation = new Animation();
	this.setAction = setAction;
	this.setState = setState;
	this.setModifyFactorOfMotionSpeed = setModifyFactorOfMotionSpeed;
	this.setAnimationSpeed = setAnimationSpeed;
	this.getActiveRenderSpeed = getActiveRenderSpeed;
	this.getAttackMotionFrame = getAttackMotionFrame;
	this.isSpecialState = function (act) {
		return isSpecialState(this, typeof act === 'number' ? act : this.action);
	};
	this.isMotionFreezed = false;
	this.isNeverAnimation = false;
	this.isAsuraAttack = false;
	this.isCounter = false;
	this.isPreengageMove = false;
	this.preengageX = -1;
	this.preengageY = -1;
	this.onPreengageMove = null;
	this.damageDestX = null;
	this.damageDestY = null;
	this.damageStartTick = 0;
	const Entity = this.constructor;

	switch (this.objecttype) {
		// Define action, base on type
		case Entity.TYPE_PC:
		case Entity.TYPE_DISGUISED:
			this.ACTION.IDLE = 0;
			this.ACTION.WALK = 1;
			this.ACTION.SIT = 2;
			this.ACTION.PICKUP = 3;
			this.ACTION.READYFIGHT = 4;
			this.ACTION.ATTACK1 = 5;
			this.ACTION.HURT = 6;
			this.ACTION.FREEZE = 7;
			this.ACTION.DIE = 8;
			this.ACTION.FREEZE2 = 9;
			this.ACTION.ATTACK2 = 10;
			this.ACTION.ATTACK3 = 11;
			this.ACTION.SKILL = 12;
			break;

		case Entity.TYPE_MERC:
			if (this._job == 6017) {
				// Bowman
				this.ACTION.IDLE = 0;
				this.ACTION.WALK = 1;
				this.ACTION.SIT = 2;
				this.ACTION.PICKUP = 3;
				this.ACTION.DIE = 4;
				this.ACTION.ATTACK1 = 5;
				this.ACTION.HURT = 6;
				this.ACTION.FREEZE = 7;
				this.ACTION.FREEZE2 = 8;
				// this.ACTION.READYFIGHT = 9; // Gets stuck
				this.ACTION.ATTACK2 = 10;
				this.ACTION.ATTACK3 = 11;
				this.ACTION.SKILL = 12;
			} else if (this._job == 6027 || this._job == 6037) {
				// Spearman/Fencer
				this.ACTION.IDLE = 0;
				this.ACTION.WALK = 1;
				this.ACTION.SIT = 2;
				this.ACTION.PICKUP = 3;
				// this.ACTION.READYFIGHT = 4; // Gets stuck
				this.ACTION.ATTACK1 = 5;
				this.ACTION.HURT = 6;
				this.ACTION.FREEZE = 7;
				this.ACTION.DIE = 8;
				this.ACTION.FREEZE2 = 9;
				this.ACTION.ATTACK2 = 10;
				this.ACTION.ATTACK3 = 11;
				this.ACTION.SKILL = 12;
			} else {
				// Monsters
				this.ACTION.IDLE = 0;
				this.ACTION.WALK = 1;
				this.ACTION.ATTACK = 2;
				this.ACTION.HURT = 3;
				this.ACTION.DIE = 4;
				this.ACTION.ATTACK2 = 5;
				this.ACTION.ATTACK3 = 6;
				this.ACTION.ACTION = 7;
			}
			break;

		// Mob action
		case Entity.TYPE_MOB:
		case Entity.TYPE_NPC_ABR:
		case Entity.TYPE_NPC_BIONIC:
		case Entity.TYPE_WUG:
			this.ACTION.IDLE = 0;
			this.ACTION.WALK = 1;
			this.ACTION.ATTACK = 2;
			this.ACTION.HURT = 3;
			this.ACTION.DIE = 4;
			break;

		case Entity.TYPE_PET:
			this.ACTION.IDLE = 0;
			this.ACTION.WALK = 1;
			this.ACTION.ATTACK = 2;
			this.ACTION.HURT = 3;
			this.ACTION.DIE = 4;
			this.ACTION.SPECIAL = 5;
			this.ACTION.PERF1 = 6;
			this.ACTION.PERF2 = 7;
			this.ACTION.PERF3 = 8;
			break;

		// NPC action
		case Entity.TYPE_NPC:
		case Entity.TYPE_NPC2:
			this.ACTION.IDLE = 0;
			// For those NPC that move with unitwalk scriptcommand
			this.ACTION.WALK = 1;
			break;

		// When you see a warp with /effect, it's 3 times bigger.
		// TODO: put it somewhere else
		case Entity.TYPE_WARP:
			this.xSize = 20;
			this.ySize = 20;
			break;

		// Homunculus
		case Entity.TYPE_HOM:
		case Entity.TYPE_ELEM:
			this.ACTION.IDLE = 0;
			this.ACTION.WALK = 1;
			this.ACTION.ATTACK = 2;
			this.ACTION.HURT = 3;
			this.ACTION.DIE = 4;
			this.ACTION.ATTACK2 = 5;
			this.ACTION.ATTACK3 = 6;
			this.ACTION.ACTION = 7;
			break;

		case Entity.TYPE_FALCON:
		case Entity.TYPE_CART:
			this.ACTION.IDLE = 0;
			this.ACTION.WALK = 1;
			break;
	}
}
