/**
 * Renderer/EntityWalk.js
 *
 * Manage entity walking, movement route interpolation, stop/fast-move,
 * damage knockback interpolation, and companion (cart/falcon/owl/wug) follow physics.
 *
 * Matches official desktop client movement mechanics:
 * - Movement route building and actor route finding (subcell start + 10/13 expired retry)
 * - Route interpolation (next point) + dtNow/dtNext steering
 * - AM_STOPMOVE / AM_FASTMOVE / AM_PREMOVE / ST_DAMAGE knockback interpolation
 * - Owner following / processing / AM_REQ_ATTACK for MET_CART, MET_BIRD, MET_WARG
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import PathFinding from 'Utils/PathFinding.js';
import Altitude from 'Renderer/Map/Altitude.js';
import Session from 'Engine/SessionStorage.js';
import StatusState from 'DB/Status/StatusState.js';

// Server & desktop C++ use a fixed 1.414 factor for diagonal steps
const DIAGONAL_FACTOR = 1.414;

// Desktop timer at 60 Hz -> frameFreq = 1000 / 60 = 16 ms
const DESKTOP_EFFECT_TICK_MS = 16;
// Desktop MET_BIRD explicitly calls SetAnimationSpeed(6.0f)
const BIRD_ANIM_SPEED_MS = 6 * DESKTOP_EFFECT_TICK_MS;
// Fallback tick cap for Warg attack if off-screen or ACT not yet loaded
const WARG_ATTACK_FALLBACK_TICKS = 120;

// Reusable scratch objects (zero per-frame allocations)
const _subcellScratch = { col: 0, row: 0, subX: 8, subY: 8 };
const _nextPointScratch = { index: -1, nextTick: 0, x: 0, y: 0 };

/**
 * Convert world cell-center float coordinate (where integer `c` is the center of cell `c`)
 * into `(col, row, subX, subY)` with `subX, subY` in `[0..15]` (8 = cell center).
 * Matches the client's world subcell conversion.
 *
 * @param {number} x
 * @param {number} y
 * @param {object} [out]
 * @returns {{col: number, row: number, subX: number, subY: number}}
 */
export function worldToSubcell(x, y, out = _subcellScratch) {
	const gx = x + 0.5;
	const gy = y + 0.5;
	const col = Math.floor(gx);
	const row = Math.floor(gy);
	const subX = Math.max(0, Math.min(15, Math.floor((gx - col) * 16)));
	const subY = Math.max(0, Math.min(15, Math.floor((gy - row) * 16)));
	out.col = col;
	out.row = row;
	out.subX = subX;
	out.subY = subY;
	return out;
}

/**
 * Convert a server `(cell, subcell)` pair (`subcell` in `0..15`, `8` = cell center)
 * into roBrowser float cell coordinates.
 *
 * @param {number} cell
 * @param {number} [sub=8]
 * @returns {number}
 */
export function subcellToCoord(cell, sub = 8) {
	return cell + ((typeof sub === 'number' ? sub : 8) - 8) * 0.0625;
}

/**
 * Build per-waypoint arrival timestamps on `walk.ticks`
 * (matches the client's movement route building).
 *
 * @param {WalkStructure} walk
 * @param {number} count Number of waypoints (path pairs)
 * @param {number} routeStartTick Server timestamp in ms
 * @param {number} startX Fractional start X
 * @param {number} startY Fractional start Y
 * @param {number} speed Step duration in ms per straight cell
 */
export function buildMovementRoute(walk, count, routeStartTick, startX, startY, speed) {
	walk.startX = startX;
	walk.startY = startY;
	walk.count = count;
	walk.total = count * 2;
	walk.index = 2;

	if (count <= 0) {
		return;
	}

	const start = routeStartTick >>> 0;
	walk.ticks[0] = start;

	if (count > 1) {
		const path = walk.path;
		const dx0 = path[2] - startX;
		const dy0 = path[3] - startY;
		const initDuration = Math.floor(Math.hypot(dx0, dy0) * speed);
		walk.ticks[1] = (start + initDuration) >>> 0;

		const diagDuration = Math.floor(speed * DIAGONAL_FACTOR);
		for (let i = 1; i < count - 1; ++i) {
			const isDiag = path[(i + 1) * 2] !== path[i * 2] && path[(i + 1) * 2 + 1] !== path[i * 2 + 1];
			walk.ticks[i + 1] = (walk.ticks[i] + (isDiag ? diagDuration : speed)) >>> 0;
		}
	}
}

/**
 * Find the active target waypoint for `serverTime`
 * (matches the client's route interpolation).
 *
 * @param {WalkStructure} walk
 * @param {number} serverTime
 * @param {object} [out]
 * @returns {{index: number, nextTick: number, x: number, y: number}}
 */
export function nextPoint(walk, serverTime, out = _nextPointScratch) {
	const count = walk.count;
	if (count < 2 || walk.ticks[0] === 0) {
		out.index = -1;
		out.nextTick = 0;
		out.x = walk.lastPos[0];
		out.y = walk.lastPos[1];
		return out;
	}

	const path = walk.path;
	const ticks = walk.ticks;

	// Route hasn't started yet
	if (((ticks[0] - serverTime) | 0) > 0) {
		out.index = 0;
		out.nextTick = ticks[1];
		out.x = path[2];
		out.y = path[3];
		return out;
	}

	const last = count - 1;
	for (let i = 0; i < last; ++i) {
		if (((serverTime - ticks[i]) | 0) >= 0 && ((ticks[i + 1] - serverTime) | 0) > 0) {
			out.index = i;
			out.nextTick = ticks[i + 1];
			out.x = path[(i + 1) * 2];
			out.y = path[(i + 1) * 2 + 1];
			return out;
		}
	}

	out.index = -1;
	out.nextTick = ticks[last];
	out.x = path[last * 2];
	out.y = path[last * 2 + 1];
	return out;
}

/**
 * WalkStructure — pathfinding movement controller for entity walking
 *
 * @class WalkStructure
 */
function WalkStructure() {
	this.speed = 150;
	this.tick = 0;
	this.prevTick = 0;
	this.lastServerTime = 0;
	this.dist = 0;
	this.path = new Int16Array((PathFinding.MAX_WALKPATH + 1) * 2);
	this.ticks = new Uint32Array(PathFinding.MAX_WALKPATH + 1);
	this.pos = new Float32Array(3);
	this.lastPos = new Float32Array(3);
	this.startX = 0;
	this.startY = 0;
	this.pathStartCell = 0;
	this.destCellX = -1;
	this.destCellY = -1;
	this.onEnd = null;
	this.index = 0;
	this.total = 0;
	this.count = 0;
}

/**
 * Convert dx/dy offset to a floating-point direction in [0..8).
 * 0 = south, 2 = west, 4 = north, 6 = east.
 */
function offsetToFloatDir(dx, dy) {
	if (dx === 0 && dy === 0) {
		return 0;
	}
	const angle = Math.atan2(dy, dx);
	let dir = (-angle / (Math.PI / 4) + 6) % 8;
	if (dir < 0) {
		dir += 8;
	}
	return dir;
}

/**
 * Quantize floating-point direction to integer [0..7].
 */
function quantizeDir(floatDir) {
	return Math.round(floatDir) % 8;
}

/**
 * Check whether this entity should reserve a cell in the stationary actor registry
 * (matches the client's position registration: no-op for the player, exclusions for NPCs).
 *
 * @param {object} entity
 * @returns {boolean}
 */
function isBlockingActor(entity) {
	if (entity === Session.Entity || entity.GID === undefined || entity.GID === null || entity.GID < 0) {
		return false;
	}
	const Ctor = entity.constructor;
	const type = entity.objecttype;
	if (typeof type !== 'number' || type < 0) {
		return false;
	}
	if (
		(Ctor.TYPE_ITEM !== undefined && type === Ctor.TYPE_ITEM) ||
		(Ctor.TYPE_ITEM2 !== undefined && type === Ctor.TYPE_ITEM2) ||
		(Ctor.TYPE_SKILL !== undefined && type === Ctor.TYPE_SKILL) ||
		(Ctor.TYPE_CHAT !== undefined && type === Ctor.TYPE_CHAT) ||
		(Ctor.TYPE_PET !== undefined && type === Ctor.TYPE_PET) ||
		(Ctor.TYPE_NPC2 !== undefined && type === Ctor.TYPE_NPC2)
	) {
		return false;
	}
	// Exclude warp and hidden NPCs (as the client does when registering NPC positions)
	if (entity._job === 45 || entity._job === 111 || entity._job === 139) {
		return false;
	}
	return true;
}

/**
 * Register this actor's current cell in the stationary actor registry
 * (matches the client's position registration; no-op for the local player).
 */
function registerPos() {
	if (!isBlockingActor(this)) {
		return;
	}
	const Manager = this.constructor && this.constructor.Manager;
	if (!Manager || typeof Manager.registerPos !== 'function') {
		return;
	}
	const sub = worldToSubcell(this.position[0], this.position[1]);
	Manager.registerPos(this.GID, sub.col, sub.row);
}

/**
 * Unregister this actor from the stationary actor registry
 * (matches the client's position unregistration; no-op for the local player).
 */
function unregisterPos() {
	if (this === Session.Entity) {
		return;
	}
	const Manager = this.constructor && this.constructor.Manager;
	if (Manager && typeof Manager.unregisterPos === 'function') {
		Manager.unregisterPos(this.GID);
	}
}

/**
 * Compute and store a movement route from `(startX, startY, subX, subY)` to `(destX, destY)`
 * (matches the client's actor route finding).
 *
 * @param {number} startX
 * @param {number} startY
 * @param {number} subX
 * @param {number} subY
 * @param {number} destX
 * @param {number} destY
 * @param {number} [speed]
 * @param {number} [routeStartTick]
 * @param {number} [range=0]
 * @returns {boolean}
 */
function findRoute(startX, startY, subX, subY, destX, destY, speed, routeStartTick, range = 0) {
	const sx = startX | 0;
	const sy = startY | 0;
	const dx = destX | 0;
	const dy = destY | 0;

	if (sx === dx && sy === dy) {
		return false;
	}

	const moveSpeed = Math.max(1, (typeof speed === 'number' && speed > 0 ? speed : this.walk.speed) | 0);
	const path = this.walk.path;
	const count = PathFinding.search(sx, sy, dx, dy, range || 0, path);
	if (!count || count <= 1) {
		return false;
	}

	const sCoordX = subcellToCoord(sx, subX);
	const sCoordY = subcellToCoord(sy, subY);
	const nowServer = Session.getServerTime();
	let startTick = typeof routeStartTick === 'number' && routeStartTick > 0 ? routeStartTick >>> 0 : nowServer >>> 0;

	buildMovementRoute(this.walk, count, startTick, sCoordX, sCoordY, moveSpeed);

	// Desktop route finding: if endTick <= now, retry from now at speed * 10 / 13
	const endTick = this.walk.ticks[count - 1];
	if (((endTick - nowServer) | 0) <= 0) {
		const retrySpeed = Math.max(1, Math.floor((moveSpeed * 10) / 13));
		startTick = nowServer >>> 0;
		buildMovementRoute(this.walk, count, startTick, sCoordX, sCoordY, retrySpeed);
	}

	this.walk.tick = startTick;
	this.walk.prevTick = Session.getReplayNow();
	this.walk.lastServerTime = nowServer;
	this.walk.pathStartCell = 0;
	this.walk.destCellX = dx;
	this.walk.destCellY = dy;
	this.walk.pos.set(this.position);
	this.walk.lastPos.set(this.position);

	return true;
}

/**
 * Start walking to a destination cell (AM_MOVE / AM_INITMOVEENTRY / AM_MOVEENTRY).
 *
 * @param {number} from_x
 * @param {number} from_y
 * @param {number} to_x
 * @param {number} to_y
 * @param {number} [range]
 * @param {number} [moveStartTime]
 * @param {number} [moveEndTime]
 * @param {boolean} [isFastMove=false]
 * @param {number} [fastSpeed]
 * @param {number} [subX=8]
 * @param {number} [subY=8]
 * @param {boolean} [isMoveEntryUpdate=false] True for existing-actor AM_MOVEENTRY (does not force ST_STAND on failure)
 */
function walkTo(
	from_x,
	from_y,
	to_x,
	to_y,
	range,
	moveStartTime,
	moveEndTime,
	isFastMove,
	fastSpeed,
	subX = 8,
	subY = 8,
	isMoveEntryUpdate = false
) {
	// the client's actor stands when the walk ends (setting ST_STAND then the action: attackMotion -1),
	// which the next frame-sequence skill state keeps (SkillDamage.playerSkillMotion)
	this.attackMotionState = -1;
	this.attackMotionSpeed = undefined;
	this.attackMotionUntil = undefined;

	if (isFastMove) {
		this.stopMove(to_x, to_y, fastSpeed || 15, false);
		return;
	}

	const isLocalPlayer = this === Session.Entity;
	if (isLocalPlayer) {
		this.preMoveOn = false;
		this._preMoveFallback = null; // the server answered a predicted walk (movePrediction)
	}

	// If position is completely uninitialized (0,0) and we're starting a walk, seed from server start + subcell
	const curX = this.position[0];
	const curY = this.position[1];
	if (!isFinite(curX) || !isFinite(curY) || (curX === 0 && curY === 0)) {
		this.position[0] = subcellToCoord(from_x | 0, subX);
		this.position[1] = subcellToCoord(from_y | 0, subY);
		this.position[2] = Altitude.getCellHeight(this.position[0], this.position[1]);
	}

	const hadRoute = this.walk && this.walk.count > 1;
	const moveSpeed = this.walk.speed || 150;

	let found = this.findRoute(from_x, from_y, subX, subY, to_x, to_y, moveSpeed, moveStartTime, range || 0);

	// Player AM_MOVE: if server start route fails, retry from player's current world subcell
	if (!found && isLocalPlayer) {
		const sub = worldToSubcell(this.position[0], this.position[1]);
		found = this.findRoute(sub.col, sub.row, sub.subX, sub.subY, to_x, to_y, moveSpeed, moveStartTime, range || 0);
	}

	if (found) {
		if (!hadRoute) {
			this.walk.dist = 0;
		}
		this._knockbackDestX = null;
		this._knockbackDestY = null;
		this.isNeverAnimation = false;
		this.isFastMoving = false;
		this._fastMoveTrail = false;
		this._preserveDirection = false;
		this.setState(this.ACTION.WALK, true);
		this.walk.pathStartCell = 0;

		if (this.walk.count >= 2) {
			const initDir = offsetToFloatDir(
				this.walk.path[2] - this.position[0],
				this.walk.path[3] - this.position[1]
			);
			this.direction = quantizeDir(initDir);
			this._facingFromPacket = false;
		}
	} else if (!isLocalPlayer && !isMoveEntryUpdate) {
		// AM_MOVE / AM_INITMOVEENTRY: fall back to ST_STAND
		this.resetRoute();
		this.setState(this.ACTION.IDLE, true);
	}
}

/**
 * Stop actor movement (matches the client's AM_STOPMOVE).
 * Handles both ID_ZC_STOPMOVE (isForce=false, customSpeed=0), ID_ZC_STOPMOVE_FORCE (isForce=true, customSpeed=0),
 * and ID_ZC_FASTMOVE (isForce=false, customSpeed=15).
 *
 * @param {number} x Target X cell
 * @param {number} y Target Y cell
 * @param {number} [customSpeed=0] 0 for standard stop (2ms/cell, 55ms if Asura), >0 for fast move (e.g. 15)
 * @param {boolean} [isForce=false] True for ID_ZC_STOPMOVE_FORCE (0x8cd): does not reset ST_DAMAGE position
 * @returns {boolean} True if a route was created
 */
function stopMove(x, y, customSpeed = 0, isForce = false) {
	const tx = x | 0;
	const ty = y | 0;
	const routeStartTick = Session.getServerTime();
	const sub = worldToSubcell(this.position[0], this.position[1]);
	const speed = customSpeed === 0 ? (this.isAsuraAttack ? 55 : 2) : customSpeed;
	const resetPosition = !isForce;

	if (this === Session.Entity) {
		this.preMoveOn = false;
		this._preMoveFallback = null;
	}

	const found = this.findRoute(sub.col, sub.row, sub.subX, sub.subY, tx, ty, speed, routeStartTick);
	this.walk.destCellX = tx;
	this.walk.destCellY = ty;

	if (found) {
		this.unregisterPos();
		if (customSpeed === 0) {
			// Standard / forced stop packet
			this.position[0] = tx;
			this.position[1] = ty;
			this.position[2] = Altitude.getCellHeight(tx, ty);
			if (resetPosition) {
				this.damageDestX = tx;
				this.damageDestY = ty;
				this._knockbackDestX = null;
				this._knockbackDestY = null;
			}
			this.setState(this.ACTION.WALK, resetPosition);
			this.walk.pathStartCell = 0;
			this.isNeverAnimation = true;
		} else {
			// Fast relocation with a usable route: preserve launch position so walkProcess()
			// interpolates forward through waypoints instead of snapping to the landing cell
			// and pulling backward on the first frames.
			this._knockbackDestX = null;
			this._knockbackDestY = null;
			this.setState(this.ACTION.WALK, false);
			this.walk.pathStartCell = 0;
			this.isNeverAnimation = false;
			this.isMotionFreezed = true;
		}
		return true;
	}

	// Pathfinding is optional for visual interpolation: when the destination is unreachable
	// across impassable terrain or already in the actor's current cell (fractional position),
	// apply the authoritative server coordinates directly while preserving ID_ZC_STOPMOVE_FORCE
	// (isForce=true) rules for active ST_DAMAGE.
	const inDamage = this.action === this.ACTION.HURT;
	this.resetRoute();
	if (resetPosition || !inDamage) {
		this.position[0] = tx;
		this.position[1] = ty;
		this.position[2] = Altitude.getCellHeight(tx, ty);
		this.walk.lastPos.set(this.position);
		if (resetPosition) {
			this.damageDestX = tx;
			this.damageDestY = ty;
			this._knockbackDestX = null;
			this._knockbackDestY = null;
		}
	}
	this.setState(this.ACTION.IDLE, resetPosition);
	return false;
}

/**
 * Fast relocation (matches the client's AM_FASTMOVE).
 *
 * @param {number} x
 * @param {number} y
 */
function fastMove(x, y) {
	const isPC = this.objecttype === this.constructor.TYPE_PC;
	if (isPC) {
		this._fastMoveTrail = true;
	}
	this.isFastMoving = true;
	if (this.stopMove(x, y, 15, false)) {
		// Desktop AM_FASTMOVE: freeze motion on frame 7 until arrival
		this.animation.frame = 7;
		this.animation.startFrame = 7;
		this.isMotionFreezed = true;
	}
}

/**
 * Compatibility wrapper for fast relocation callers.
 *
 * @param {number} to_x
 * @param {number} to_y
 * @param {number} [speed=15]
 * @param {function} [onEnd]
 * @param {boolean} [keepDirection=false]
 * @returns {boolean}
 */
function fastMoveTo(to_x, to_y, speed = 15, onEnd = null, keepDirection = false) {
	this._preserveDirection = !!keepDirection;
	const started = this.stopMove(to_x, to_y, speed || 15, false);
	if (started) {
		this.isFastMoving = true;
		if (onEnd) {
			this.walk.onEnd = onEnd;
		}
	} else if (onEnd) {
		onEnd();
	}
	return started;
}

/**
 * Desktop AM_PREMOVE handler.
 *
 * @param {number} x
 * @param {number} y
 */
function preMove(x, y) {
	this.preMoveOn = true;
	this.preMoveStartTick = Session.getReplayNow();
	this.preMoveDestX = x | 0;
	this.preMoveDestY = y | 0;
}

/**
 * Queue a delayed hit impact (matches the client's AM_WILL_BE_ATTACKED list).
 *
 * @param {object} msg
 */
function queueDamage(msg) {
	this.damageQueue.push(msg);
}

/**
 * Snap entity to any pending knockback destination (`_knockbackDestX/Y` or `damageDestX/Y`)
 * and update terrain height before starting death (as the client does for ST_DEAD, 1).
 */
export function applyPendingKnockback() {
	let destX = null;
	let destY = null;
	if (
		typeof this._knockbackDestX === 'number' &&
		typeof this._knockbackDestY === 'number' &&
		isFinite(this._knockbackDestX) &&
		isFinite(this._knockbackDestY)
	) {
		destX = this._knockbackDestX;
		destY = this._knockbackDestY;
		this._knockbackDestX = null;
		this._knockbackDestY = null;
	} else if (
		this.ACTION &&
		this.action === this.ACTION.HURT &&
		typeof this.damageDestX === 'number' &&
		typeof this.damageDestY === 'number' &&
		isFinite(this.damageDestX) &&
		isFinite(this.damageDestY)
	) {
		destX = this.damageDestX;
		destY = this.damageDestY;
		this.damageDestX = null;
		this.damageDestY = null;
	}

	if (destX !== null && destY !== null && (destX !== this.position[0] || destY !== this.position[1])) {
		this.position[0] = destX;
		this.position[1] = destY;
		this.position[2] = Altitude.getCellHeight(destX, destY);
		if (this.walk && this.walk.lastPos) {
			this.walk.lastPos.set(this.position);
		}
	}
}

/**
 * Process due damage impacts on the frame loop before movement/state processing
 * (matches the client's damage message processing + AM_ATTACKED*).
 */
function processDamageMessages() {
	const queue = this.damageQueue;
	if (!queue || queue.length === 0) {
		if (this.willBeDead) {
			this.willBeDead = false;
			applyPendingKnockback.call(this);
			if (typeof this.remove === 'function') {
				this.remove(this.constructor.VT.DEAD);
			}
		}
		return;
	}

	const now = Session.getReplayNow();
	for (let i = 0; i < queue.length; ) {
		const msg = queue[i];
		if (now >= msg.time) {
			queue.splice(i, 1);

			if (typeof msg.onImpact === 'function') {
				msg.onImpact();
			}

			const hasKnockback =
				typeof msg.cellX === 'number' && typeof msg.cellY === 'number' && msg.cellX >= 0 && msg.cellY >= 0;

			if (this === Session.Entity && hasKnockback) {
				this.preMoveOn = false;
				this._preMoveFallback = null;
			}

			// Enter ST_DAMAGE only when hit deals positive damage, is not endure, actor is alive,
			// and (for players) not currently in an attack motion
			const isPC =
				this.objecttype === this.constructor.TYPE_PC || this.objecttype === this.constructor.TYPE_DISGUISED;
			const isAttacking =
				this.action === this.ACTION.ATTACK ||
				this.action === this.ACTION.ATTACK1 ||
				this.action === this.ACTION.ATTACK2 ||
				this.action === this.ACTION.ATTACK3;
			const motionSpeed = typeof msg.attackedMT === 'number' ? msg.attackedMT / 288.0 : 1.0;
			const skipMonsterNegMotion = !isPC && motionSpeed < -0.00001;
			const shouldEnterHurt =
				msg.damage > 0 &&
				!msg.isEndure &&
				this.action !== this.ACTION.DIE &&
				!(isPC && isAttacking) &&
				!skipMonsterNegMotion;

			if (shouldEnterHurt) {
				this.damageDestX = hasKnockback ? msg.cellX : this.position[0];
				this.damageDestY = hasKnockback ? msg.cellY : this.position[1];
				this._knockbackDestX = null;
				this._knockbackDestY = null;
				// Matches the client:
				// - motionSpeed > 1.0: play at normal ACT speed and hold last frame until progress/count >= motionSpeed
				// - motionSpeed <= 1.0 (> 0): PC scales ACT speed by motionSpeed; non-PC sets raw speed = motionSpeed
				const opt = {};
				if (motionSpeed > 1.0) {
					opt.motionFinishThreshold = motionSpeed;
				} else if (motionSpeed > 0) {
					if (isPC) {
						opt.speedScale = motionSpeed;
					} else {
						opt.overrideSpeed = motionSpeed;
					}
				}
				this.setState(this.ACTION.HURT, true, opt);
			} else if (hasKnockback) {
				// Apply server-provided knockback even when the hurt pose is skipped
				// (zero damage, Endure, player attack motion, or already dead).
				if (this.action === this.ACTION.HURT) {
					this.damageDestX = msg.cellX;
					this.damageDestY = msg.cellY;
					this.damageStartTick = now;
				} else {
					if (this.action === this.ACTION.WALK && !this.isFastMoving) {
						this.resetRoute();
						this.setState(this.ACTION.IDLE, false);
					}
					this.damageDestX = null;
					this.damageDestY = null;
					this._knockbackDestX = msg.cellX;
					this._knockbackDestY = msg.cellY;
					this._knockbackStartTick = now;
				}
			}

			// Matches the client:
			// apply authoritative knockback destination before starting deferred death (0ms extra delay).
			if (this.willBeDead && queue.length === 0) {
				this.willBeDead = false;
				applyPendingKnockback.call(this);
				if (typeof this.remove === 'function') {
					this.remove(this.constructor.VT.DEAD);
				}
			}
		} else {
			++i;
		}
	}
}

/**
 * Process walking and ST_DAMAGE interpolation each frame
 * (matches the client's player preMoveOn + ST_MOVE & ST_DAMAGE state processing).
 */
function walkProcess() {
	// Companion entities (Falcon/Owl, Warg/Wolf, Cart) are driven exclusively by owner.entitiesWalkProcess()
	if (
		this.objecttype === this.constructor.TYPE_FALCON ||
		this.objecttype === this.constructor.TYPE_WUG ||
		this.objecttype === this.constructor.TYPE_CART
	) {
		return;
	}

	const now = Session.getReplayNow();
	const serverTime = Session.getServerTime(now);
	const walk = this.walk;
	const pos = this.position;

	// Desktop player processing: AM_PREMOVE check
	if (this === Session.Entity && this.preMoveOn) {
		if (this.action !== this.ACTION.IDLE && this.action !== this.ACTION.READYFIGHT) {
			this.preMoveOn = false;
			this._preMoveFallback = null;
		} else {
			const halfPing = (Session.ping && Session.ping.averagePing ? Session.ping.averagePing : 0) >> 1;
			if (now > halfPing + this.preMoveStartTick) {
				this.preMoveOn = false;
				const sub = worldToSubcell(pos[0], pos[1]);
				if (
					this.findRoute(
						sub.col,
						sub.row,
						sub.subX,
						sub.subY,
						this.preMoveDestX,
						this.preMoveDestY,
						walk.speed,
						serverTime
					)
				) {
					this.setState(this.ACTION.WALK, true);
					walk.pathStartCell = 0;
				} else {
					this._preMoveFallback = null;
				}
			}
		}
	}

	// movePrediction: a predicted walk the server never answered goes back to where the server has the player
	if (this === Session.Entity && this._preMoveFallback && now > this._preMoveFallback.deadline) {
		if (this.action === this.ACTION.DIE) {
			this._preMoveFallback = null;
		} else if (this.action !== this.ACTION.HURT && this.action !== this.ACTION.SIT) {
			const fallback = this._preMoveFallback;
			this._preMoveFallback = null;
			this.stopMove(fallback.x, fallback.y);
		}
	}

	// Apply server-provided knockback displacement independently when hurt pose was skipped
	// (e.g. zero-damage pushback, Endure, or PC attack pose) without altering current action.
	if (
		typeof this._knockbackDestX === 'number' &&
		typeof this._knockbackDestY === 'number' &&
		isFinite(this._knockbackDestX) &&
		isFinite(this._knockbackDestY)
	) {
		const remaining = this._knockbackStartTick - now + 200;
		const elapsed = this.lastProcessStateTime ? Math.max(0, now - this.lastProcessStateTime) : 0;
		if (remaining > 0 && elapsed > 0) {
			const ratio = Math.min(elapsed / remaining, 1);
			pos[0] += (this._knockbackDestX - pos[0]) * ratio;
			pos[1] += (this._knockbackDestY - pos[1]) * ratio;
			pos[2] = Altitude.getCellHeight(pos[0], pos[1]);
		} else if (remaining <= 0) {
			pos[0] = this._knockbackDestX;
			pos[1] = this._knockbackDestY;
			pos[2] = Altitude.getCellHeight(pos[0], pos[1]);
			walk.lastPos.set(pos);
			this._knockbackDestX = null;
			this._knockbackDestY = null;
			if (this.action !== this.ACTION.WALK && this.action !== this.ACTION.DIE) {
				this.registerPos();
			}
		}
	}

	// Desktop state processing, case ST_DAMAGE
	if (this.action === this.ACTION.HURT) {
		const hasDest =
			typeof this.damageDestX === 'number' &&
			typeof this.damageDestY === 'number' &&
			isFinite(this.damageDestX) &&
			isFinite(this.damageDestY);
		if (hasDest) {
			const remaining = this.damageStartTick - now + 200;
			const elapsed = this.lastProcessStateTime ? Math.max(0, now - this.lastProcessStateTime) : 0;
			if (remaining > 0 && elapsed > 0) {
				const ratio = Math.min(elapsed / remaining, 1);
				pos[0] += (this.damageDestX - pos[0]) * ratio;
				pos[1] += (this.damageDestY - pos[1]) * ratio;
				pos[2] = Altitude.getCellHeight(pos[0], pos[1]);
			}
		}
		// Safeguard: if entity is hidden/culled/invisible, calcAnimation does not run;
		// finish ST_DAMAGE once expected hurt duration elapses so actor is never stuck.
		if (this.animation.play && (this.culled || this.hideEntity || (this.effectColor && !this.effectColor[3]))) {
			const rawSpeed = typeof this.getActiveRenderSpeed === 'function' ? this.getActiveRenderSpeed() : 4.0;
			const threshold =
				typeof this.animation.motionFinishThreshold === 'number' && this.animation.motionFinishThreshold > 0
					? this.animation.motionFinishThreshold
					: 1.0;
			const expectedHurtMs = 3 * rawSpeed * 24.0 * threshold;
			if (now - this.animation.tick >= expectedHurtMs) {
				this.animation.play = false;
			}
		}
		if (!this.animation.play) {
			if (hasDest) {
				pos[0] = this.damageDestX;
				pos[1] = this.damageDestY;
				pos[2] = Altitude.getCellHeight(pos[0], pos[1]);
			}
			this.setState(this.ACTION.IDLE, true);
		}
		this.lastProcessStateTime = now;
		walk.lastServerTime = serverTime;
		return;
	}

	// Desktop state processing, case ST_MOVE.
	// Advance active fast-move routes (relocation skills with ATTACK/SKILL poses) independently of action.
	if ((this.action === this.ACTION.WALK || this.isFastMoving) && walk.count >= 2 && walk.ticks[0] !== 0) {
		const oldX = pos[0];
		const oldY = pos[1];
		const pt = nextPoint(walk, serverTime);
		walk.pathStartCell = pt.index;

		const lastServer = walk.lastServerTime || serverTime;
		const dtNext = Math.max(0, (pt.nextTick - lastServer) | 0);
		const dtNow = Math.max(0, (serverTime - lastServer) | 0);

		if (dtNext > 0 && dtNow > 0) {
			const ratio = Math.min(dtNow / dtNext, 1);
			pos[0] = oldX + (pt.x - oldX) * ratio;
			pos[1] = oldY + (pt.y - oldY) * ratio;
		}

		if (!this.isNeverAnimation) {
			if (!this._preserveDirection && (pos[0] !== oldX || pos[1] !== oldY)) {
				this.direction = quantizeDir(offsetToFloatDir(pos[0] - oldX, pos[1] - oldY));
				this._facingFromPacket = false;
			}
			const stepDist = Math.hypot(pos[0] - oldX, pos[1] - oldY);
			walk.dist += stepDist;
		}

		walk.lastPos[0] = pos[0];
		walk.lastPos[1] = pos[1];
		walk.index = pt.index >= 0 ? (pt.index + 1) * 2 : walk.total;
		walk.prevTick = now;

		if (pt.index !== -1 || ((serverTime - pt.nextTick) | 0) < 0) {
			pos[2] = Altitude.getCellHeight(pos[0], pos[1]);
			this.lastProcessStateTime = now;
			walk.lastServerTime = serverTime;
			return;
		}

		// Reached final destination
		pos[0] = pt.x;
		pos[1] = pt.y;
		pos[2] = Altitude.getCellHeight(pt.x, pt.y);
		walk.lastPos.set(pos);

		this.isNeverAnimation = false;
		this.isMotionFreezed = false;
		this.isFastMoving = false;
		this._fastMoveTrail = false;
		this._preserveDirection = false;
		this.isAsuraAttack = false;

		this.setState(this.ACTION.IDLE, true, { action: this.ACTION.IDLE });
		this.onWalkEnd();

		if (walk.onEnd) {
			const cb = walk.onEnd;
			walk.onEnd = null;
			cb();
		}

		this.resetRoute();
		this.lastProcessStateTime = now;
		walk.lastServerTime = serverTime;
		return;
	}

	this.lastProcessStateTime = now;
	walk.lastServerTime = serverTime;
}

/**
 * Trigger companion attack lunge/dive (matches the client's AM_REQ_ATTACK).
 *
 * @param {number} targetX Target cell X
 * @param {number} targetY Target cell Y
 * @param {number} [targetZ] Target world height (optional)
 */
function triggerCompanionAttack(targetX, targetY, targetZ) {
	if (this.objecttype === this.constructor.TYPE_FALCON) {
		const tz = typeof targetZ === 'number' ? targetZ : Altitude.getCellHeight(targetX, targetY);
		this._velX = (targetX - this.position[0]) / 10.0;
		this._velY = (targetY - this.position[1]) / 10.0;
		this._velZ = (tz - this.position[2]) / 10.0;
		this._activeMotion = 1;
		this._motionInitialized = false;
		this._attackTick = 0;
		this._attackClimbing = false;
	} else if (this.objecttype === this.constructor.TYPE_WUG) {
		this._velX = (targetX - this.position[0]) / 10.0;
		this._velY = (targetY - this.position[1]) / 10.0;
		this._activeMotion = 1;
		this._attackTick = 0;
		this.setAction({
			action: this.ACTION.ATTACK,
			frame: 0,
			repeat: false,
			play: true,
			next: false
		});
	}
}

/**
 * Update attached companion entities (Cart, Falcon/Owl/Windhawk Hawk, Wug/Baby Warg/Windhawk Wolf)
 * using exact desktop owner following & processing physics (normalized to 60Hz ticks).
 *
 * Scale conversion: desktop cellSize = 5.0 world units = 1.0 roBrowser map cell.
 */
function entitiesWalkProcess() {
	if (!this.cart && !this.falcon && !this.wug) {
		return;
	}

	const now = Session.getReplayNow();
	const dtTick = this._companionLastTick
		? Math.min(Math.max((now - this._companionLastTick) / DESKTOP_EFFECT_TICK_MS, 0), 4)
		: 1;
	this._companionLastTick = now;

	const ownerX = this.position[0];
	const ownerY = this.position[1];
	const isOwnerHidden =
		!!this.hideEntity ||
		!!(
			this._effectState &
			(StatusState.EffectState.INVISIBLE | StatusState.EffectState.HIDE | StatusState.EffectState.CLOAK)
		);

	// -------------------------------------------------------------------------
	// 1. Cart (MET_CART)
	//    Desktop radius = 5.0 world units = 1.0 cell.
	// -------------------------------------------------------------------------
	if (this.cart) {
		const cart = this.cart;
		const retDist = 1.0;
		const dx = cart.position[0] - ownerX;
		const dy = cart.position[1] - ownerY;
		const dist = Math.hypot(dx, dy);

		if (dist > retDist) {
			const factor = retDist / dist;
			const newX = ownerX + dx * factor;
			const newY = ownerY + dy * factor;
			const deltaMove = Math.hypot(newX - cart.position[0], newY - cart.position[1]);

			cart.position[0] = newX;
			cart.position[1] = newY;
			cart.position[2] = Altitude.getCellHeight(newX, newY);
			if (cart.walk) {
				cart.walk.dist += deltaMove;
			}
			cart.direction = quantizeDir(offsetToFloatDir(ownerX - newX, ownerY - newY));

			if (cart.action !== cart.ACTION.WALK) {
				cart.setAction({
					action: cart.ACTION.WALK,
					play: true,
					repeat: true
				});
			}
		} else if (cart.action !== cart.ACTION.IDLE) {
			cart.setAction({
				action: cart.ACTION.IDLE,
				frame: cart.animation.frame,
				play: false,
				repeat: true
			});
		}

		cart.effectColor.set(this.effectColor);
		cart.hideEntity = isOwnerHidden;
	}

	// -------------------------------------------------------------------------
	// 2. Bird: Falcon, Owl, Windhawk Hawk (MET_BIRD)
	//    Desktop thresholds: 25.0 (5.0 cells), 12.0 (2.4 cells), 3.0 (0.6 cells),
	//    altitude offset = -25.0 world units (+5.0 cells in roBrowser),
	//    animation speed = SetAnimationSpeed(6.0f) -> 6 * 16ms = 96ms/frame.
	// -------------------------------------------------------------------------
	if (this.falcon) {
		const bird = this.falcon;
		const birdX = bird.position[0];
		const birdY = bird.position[1];

		if (bird._activeMotion === 1) {
			// Attack dive/swoop
			const toOwnerX = ownerX - birdX;
			const toOwnerY = ownerY - birdY;
			if (toOwnerX !== 0 || toOwnerY !== 0) {
				const towardOwner = quantizeDir(offsetToFloatDir(toOwnerX, toOwnerY));
				bird.direction = (towardOwner + 4) % 8;
			} else if (bird._velX !== 0 || bird._velY !== 0) {
				bird.direction = quantizeDir(offsetToFloatDir(bird._velX, bird._velY));
			}

			if (bird.action !== bird.ACTION.WALK || bird.animation.play !== false) {
				bird.setAction({
					action: bird.ACTION.WALK,
					frame: 0,
					play: false,
					repeat: false
				});
			}

			bird.position[0] += bird._velX * dtTick;
			bird.position[1] += bird._velY * dtTick;
			if (bird._attackTick <= 10 || bird._attackTick >= 25) {
				bird.position[2] += bird._velZ * dtTick;
			}
			if (!bird._attackClimbing && bird._attackTick >= 25) {
				bird._attackClimbing = true;
				bird._velZ *= -1.9;
			}
			bird._attackTick += dtTick;
			if (bird._attackTick > 35) {
				bird._activeMotion = 0;
				bird._attackClimbing = false;
				bird._motionInitialized = false;
			}
		} else {
			// Follow owner
			const dist = Math.hypot(birdX - ownerX, birdY - ownerY);
			let approach = false;
			if (dist > 5.0 && !bird._motionInitialized) {
				approach = true;
			} else if (dist <= 5.0 && !bird._motionInitialized) {
				bird._motionInitialized = true;
				approach = true;
			}

			if (approach) {
				const step = Math.min(dtTick / 25.0, 1);
				bird.position[0] += (ownerX - birdX) * step;
				bird.position[1] += (ownerY - birdY) * step;
				if (bird.action !== bird.ACTION.IDLE || bird.animation.play !== false || bird.animation.frame !== 8) {
					bird.setAction({
						action: bird.ACTION.IDLE,
						frame: 8,
						play: false,
						repeat: true
					});
				}
			} else {
				if (dist > 2.4) {
					const stepDist = Math.min(0.2 * dtTick, dist);
					bird.position[0] += ((ownerX - birdX) / dist) * stepDist;
					bird.position[1] += ((ownerY - birdY) / dist) * stepDist;
				} else if (dist > 0.6) {
					const step = Math.min(dtTick / 20.0, 1);
					bird.position[0] += (ownerX - birdX) * step;
					bird.position[1] += (ownerY - birdY) * step;
				}
				if (
					bird.action !== bird.ACTION.IDLE ||
					!bird.animation.play ||
					bird.animation.speed !== BIRD_ANIM_SPEED_MS
				) {
					bird.setAction({
						action: bird.ACTION.IDLE,
						frame: 0,
						play: true,
						repeat: true,
						speed: BIRD_ANIM_SPEED_MS
					});
				}
			}

			bird.direction = quantizeDir(offsetToFloatDir(ownerX - bird.position[0], ownerY - bird.position[1]));
			bird.position[2] = Altitude.getCellHeight(bird.position[0], bird.position[1]) + 5.0;
		}

		bird.effectColor[3] = this.effectColor[3];
		bird.hideEntity = isOwnerHidden;
	}

	// -------------------------------------------------------------------------
	// 3. Wolf: Warg, Baby Warg, Windhawk Wolf (MET_WARG)
	//    Desktop thresholds: 15.0 (3.0 cells), step 0.7 (0.14 cells/tick), clamp 14.9 (2.98 cells),
	//    stand settle 16.0 (3.2 cells) / 14.0 (2.8 cells).
	// -------------------------------------------------------------------------
	if (this.wug) {
		const wug = this.wug;
		const wugX = wug.position[0];
		const wugY = wug.position[1];

		if (wug._activeMotion === 1) {
			// Desktop owner following: action 2 (ATTACK), facing 180° away from owner
			const toOwnerX = ownerX - wugX;
			const toOwnerY = ownerY - wugY;
			if (toOwnerX !== 0 || toOwnerY !== 0) {
				const towardOwner = quantizeDir(offsetToFloatDir(toOwnerX, toOwnerY));
				wug.direction = (towardOwner + 4) % 8;
			} else if (wug._velX !== 0 || wug._velY !== 0) {
				wug.direction = quantizeDir(offsetToFloatDir(wug._velX, wug._velY));
			}

			if (wug._attackTick < 8) {
				const moveTicks = Math.min(dtTick, 8 - wug._attackTick);
				wug.position[0] += wug._velX * moveTicks;
				wug.position[1] += wug._velY * moveTicks;
			}
			wug._attackTick += dtTick;
			// Desktop processing: ends when curMotion >= frames - 1 (!animation.play)
			if (!wug.animation.play || wug._attackTick >= WARG_ATTACK_FALLBACK_TICKS) {
				wug._activeMotion = 0;
			}
		} else {
			const dist = Math.hypot(wugX - ownerX, wugY - ownerY);
			const isOwnerMoving = this.action === this.ACTION.WALK || this.isFastMoving;
			let desiredAction = wug.action;

			if (dist > 3.0) {
				const dx = wugX - ownerX;
				const dy = wugY - ownerY;
				const radius = dist - 0.14 * dtTick;
				const nextRadius = radius <= 3.0 ? 2.98 : radius;
				const scale = nextRadius / dist;
				const newX = ownerX + dx * scale;
				const newY = ownerY + dy * scale;

				wug.walk.dist += Math.hypot(newX - wugX, newY - wugY);
				wug.position[0] = newX;
				wug.position[1] = newY;

				if (
					!isOwnerMoving &&
					this.action !== this.ACTION.HURT &&
					this.action !== this.ACTION.DIE &&
					(dist < 3.2 || nextRadius <= 3.0)
				) {
					desiredAction = wug.ACTION.IDLE;
				} else {
					desiredAction = wug.ACTION.WALK;
				}
			} else if (this.action === this.ACTION.HURT) {
				desiredAction = wug.ACTION.HURT;
			} else if (this.action === this.ACTION.DIE) {
				desiredAction = wug.ACTION.DIE;
			} else if (!isOwnerMoving || dist <= 2.8 || wug.action !== wug.ACTION.WALK) {
				desiredAction = wug.ACTION.IDLE;
			}

			if (wug.action !== desiredAction) {
				wug.setAction({
					action: desiredAction,
					frame: 0,
					play: true,
					repeat: desiredAction !== wug.ACTION.DIE
				});
			}

			wug.direction = quantizeDir(offsetToFloatDir(ownerX - wug.position[0], ownerY - wug.position[1]));
		}

		wug.position[2] = Altitude.getCellHeight(wug.position[0], wug.position[1]);
		wug.effectColor[3] = this.effectColor[3];
		wug.hideEntity = isOwnerHidden;
	}
}

/**
 * Reset active route state.
 *
 * @param {boolean} [keepDistance=false]
 */
function resetRoute(keepDistance) {
	if (
		this.isFastMoving &&
		this._bodyState !== StatusState.BodyState.STONE &&
		this._bodyState !== StatusState.BodyState.FREEZE
	) {
		this.isMotionFreezed = false;
	}
	this.isFastMoving = false;
	this._fastMoveTrail = false;
	this._preserveDirection = false;
	this.isNeverAnimation = false;
	this.walk.tick = 0;
	this.walk.prevTick = 0;
	if (!keepDistance) {
		this.walk.dist = 0;
	}
	this.walk.path.fill(0);
	this.walk.ticks.fill(0);
	this.walk.lastPos[0] = 0;
	this.walk.lastPos[1] = 0;
	this.walk.lastPos[2] = 0;
	this.walk.pathStartCell = 0;
	if (this.walk.onEnd) {
		const cb = this.walk.onEnd;
		this.walk.onEnd = null;
		cb();
	}
	this.walk.index = 0;
	this.walk.total = 0;
	this.walk.count = 0;
}

/**
 * Legacy helper kept for compatibility if external plugins invoke it.
 */
function walkToNonWalkableGround(from_x, from_y, to_x, to_y, range, isOverShoot, isAttacking) {
	if (
		(this.objecttype === this.constructor.TYPE_FALCON || this.objecttype === this.constructor.TYPE_WUG) &&
		isAttacking
	) {
		this.triggerCompanionAttack(to_x, to_y);
	}
}

function distance(entity1, entity2) {
	const x1 = entity1.position[0];
	const y1 = entity1.position[1];
	const x2 = entity2.position[0];
	const y2 = entity2.position[1];
	return Math.hypot(x2 - x1, y2 - y1);
}

/**
 * Initialize and export methods
 */
export default function Init() {
	this.onWalkEnd = function onWalkEnd() {};
	this._preserveDirection = false;
	this.isFastMoving = false;
	this._fastMoveTrail = false;
	this._enableTrail = false;
	this.lastProcessStateTime = 0;
	this.standTick = Session.getReplayNow() - 1200;
	this.preMoveOn = false;
	this.preMoveStartTick = 0;
	this.preMoveDestX = -1;
	this.preMoveDestY = -1;
	this.damageQueue = [];
	this.willBeDead = false;
	this._knockbackDestX = null;
	this._knockbackDestY = null;
	this._knockbackStartTick = 0;
	this._companionLastTick = 0;
	this._activeMotion = 0;
	this._motionInitialized = false;
	this._attackTick = 0;
	this._attackClimbing = false;
	this._velX = 0;
	this._velY = 0;
	this._velZ = 0;
	this.walk = new WalkStructure();
	this.findRoute = findRoute;
	this.walkTo = walkTo;
	this.stopMove = stopMove;
	this.fastMove = fastMove;
	this.fastMoveTo = fastMoveTo;
	this.preMove = preMove;
	this.walkToNonWalkableGround = walkToNonWalkableGround;
	this.walkProcess = walkProcess;
	this.entitiesWalkProcess = entitiesWalkProcess;
	this.triggerCompanionAttack = triggerCompanionAttack;
	this.queueDamage = queueDamage;
	this.processDamageMessages = processDamageMessages;
	this.registerPos = registerPos;
	this.unregisterPos = unregisterPos;
	this.resetRoute = resetRoute;
	this.distance = distance;
}
