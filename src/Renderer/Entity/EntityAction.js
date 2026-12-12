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
import Session from 'Engine/SessionStorage.js';
import StatusState from 'DB/Status/StatusState.js';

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
	this.repeat = true;
	this.play = true;
	this.next = false;
	this.delay = 0;
	this.save = false;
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
			const attack = DB.getWeaponAction(this.weapon, this._job, this._sex);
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
	anim.speed = option.speed || false;
	anim.length = option.length || false;
	anim.repeat = option.repeat || false;
	anim.play = typeof option.play !== 'undefined' ? option.play : true;
	if (
		this.isFastMoving &&
		option.play === true &&
		this._bodyState !== StatusState.BodyState.STONE &&
		this._bodyState !== StatusState.BodyState.FREEZE
	) {
		this.isMotionFreezed = false;
	}
	anim.next = option.next || false;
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
			}
			break;

		case this.ACTION.IDLE:
			if (typeof this.registerPos === 'function') {
				this.registerPos();
			}
			this.setAction({
				action: this.ACTION.IDLE,
				frame: 0,
				repeat: true,
				play: true,
				...(option || {})
			});
			break;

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
