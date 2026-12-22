/**
 * Engine/MapEngine/MovementController.js
 *
 * Centralized local-player movement request pipeline matching the official desktop client:
 * - CPlayer::SendMsg(AM_REQ_MOVE / AM_REQ_MOVE_PRIMITIVE)
 * - CGameMode::SendMsg(MM_REQUEST_MOVE) -> ID_CZ_REQUEST_MOVE2
 * - CGameMode::IsMenuWindowOpen / noMove + 5000ms fail-safe
 * - CGameMode::GetClosestValidCell / IsValidCell / IsRegisterCell + CanFindPath
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Session from 'Engine/SessionStorage.js';
import Events from 'Core/Events.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import PACKETVER from 'Network/PacketVerManager.js';
import Altitude from 'Renderer/Map/Altitude.js';
import EntityManager from 'Renderer/EntityManager.js';
import PathFinding from 'Utils/PathFinding.js';
import Configs from 'Core/Configs.js';
import SkillId from 'DB/Skills/SkillConst.js';
import { worldToSubcell } from 'Renderer/Entity/EntityWalk.js';

// Official desktop 9-cell search neighborhood order (ClientMessenger.cpp:4055)
const CLOSEST_OFFSETS = [
	[0, 0],
	[1, 0],
	[1, 1],
	[1, -1],
	[-1, 0],
	[-1, 1],
	[-1, -1],
	[0, 1],
	[0, -1]
];

const MOVE_THROTTLE_MS = 350; // CPlayer::SendMsg(AM_REQ_MOVE_PRIMITIVE): standTick + 350
const HOLD_MOVE_INTERVAL_MS = 600; // CGameMode::ProcessGroundClick: leftBtnClickTick + 600
const NO_MOVE_TIMEOUT_MS = 5000; // CGameMode::ProcessInput: noMoveStartTick + 5000
const PENDING_MOVE_ACTION_GRACE_MS = 1000; // Wait window for server ZC_NOTIFY_PLAYERMOVE before treating approach as cancelled
const MOVE_ACTION_ARRIVED_GRACE_MS = 250; // Window for onWalkEnd 50ms post-arrival dispatch
// movePrediction: rAthena's walk limits (max_walk_path 17 in a straight line, 14 when the path bends), so a walk
// the server would refuse is never seen to start
const PREDICT_MAX_WALK_PATH = 17;
const PREDICT_MAX_BENT_PATH = 14;
const _predictPath = new Int16Array(PathFinding.MAX_WALKPATH * 2);

let _menuWindowCheck = null;
let _lastRequestedDestX = -1;
let _lastRequestedDestY = -1;
let _moveActionRef = null;
let _moveActionDestX = -1;
let _moveActionDestY = -1;
let _moveActionTick = 0;
let _moveActionArrivedTick = 0;
const _companionMoveActions = new Map();

/**
 * Register a callback returning true if a movement-blocking menu window is open
 * (Laphine Synthesis, Laphine Upgrade, Item Reform, Enchant, Rune System — matches CGameMode::IsMenuWindowOpen).
 *
 * @param {function(): boolean} fn
 */
export function setMenuWindowCheck(fn) {
	_menuWindowCheck = fn;
}

/**
 * Check if any movement-blocking menu window is open.
 *
 * @returns {boolean}
 */
export function isMenuWindowOpen() {
	return typeof _menuWindowCheck === 'function' ? !!_menuWindowCheck() : false;
}

/**
 * Set or clear the noMove lock (matches CGameMode::noMove / noMoveStartTick).
 *
 * @param {boolean} locked
 * @param {number} [now=Date.now()]
 */
export function setNoMove(locked, now = Date.now()) {
	Session.noMove = !!locked;
	if (locked) {
		Session.noMoveStartTick = now;
	}
}

/**
 * Clear stale noMove lock after 5000ms on mouse press (matches GameMode.cpp:9973).
 *
 * @param {number} [now=Date.now()]
 */
export function checkNoMoveTimeout(now = Date.now()) {
	if (Session.noMove && now > Session.noMoveStartTick + NO_MOVE_TIMEOUT_MS) {
		Session.noMove = false;
	}
}

/**
 * Check if a cell is walkable (not blocked and not cliff).
 *
 * @param {number} x
 * @param {number} y
 * @returns {boolean}
 */
export function isWalkableCell(x, y) {
	return !!(Altitude.getCellType(x | 0, y | 0) & Altitude.TYPE.WALKABLE);
}

/**
 * Check if a target cell is directly valid for walking (matches CGameMode::IsValidCell).
 *
 * @param {object} player
 * @param {number} x
 * @param {number} y
 * @returns {boolean}
 */
export function isValidMoveCell(player, x, y) {
	const tx = x | 0;
	const ty = y | 0;
	if (!isWalkableCell(tx, ty)) {
		return false;
	}
	if (player.walk && tx === player.walk.destCellX && ty === player.walk.destCellY) {
		return false;
	}
	const sub = worldToSubcell(player.position[0], player.position[1]);
	return PathFinding.canFindPath(sub.col, sub.row, tx, ty) && !EntityManager.isRegisterCell(tx, ty);
}

/**
 * Walk back along the line from clicked `(x, y)` toward the player checking the
 * 9-cell neighborhood at each step for the closest walkable, unregistered, reachable cell
 * (matches CGameMode::GetClosestValidCell in ClientMessenger.cpp:4046-4098).
 *
 * @param {object} player
 * @param {number} x
 * @param {number} y
 * @param {Array<number>} out [x, y]
 * @returns {boolean}
 */
export function getClosestValidCell(player, x, y, out) {
	const tx = x | 0;
	const ty = y | 0;
	const sub = worldToSubcell(player.position[0], player.position[1]);
	const col = sub.col;
	const row = sub.row;
	const deltaX = col - tx;
	const deltaY = row - ty;

	if (Math.abs(deltaX) >= Math.abs(deltaY)) {
		if (deltaX === 0) {
			return false;
		}
		const step = deltaX > 0 ? 1 : -1;
		for (let cellX = tx; cellX !== col; cellX += step) {
			const cellY = Math.trunc(((cellX - tx) * deltaY) / deltaX) + ty;
			for (let i = 0; i < CLOSEST_OFFSETS.length; ++i) {
				const cx = cellX + CLOSEST_OFFSETS[i][0];
				const cy = cellY + CLOSEST_OFFSETS[i][1];
				if (isWalkableCell(cx, cy) && !EntityManager.isRegisterCell(cx, cy)) {
					if (cx === col && cy === row) {
						return false;
					}
					if (PathFinding.canFindPath(col, row, cx, cy)) {
						out[0] = cx;
						out[1] = cy;
						return true;
					}
				}
			}
		}
	} else {
		if (deltaY === 0) {
			return false;
		}
		const step = deltaY > 0 ? 1 : -1;
		for (let cellY = ty; cellY !== row; cellY += step) {
			const cellX = Math.trunc(((cellY - ty) * deltaX) / deltaY) + tx;
			for (let i = 0; i < CLOSEST_OFFSETS.length; ++i) {
				const cx = cellX + CLOSEST_OFFSETS[i][0];
				const cy = cellY + CLOSEST_OFFSETS[i][1];
				if (isWalkableCell(cx, cy) && !EntityManager.isRegisterCell(cx, cy)) {
					if (cx === col && cy === row) {
						return false;
					}
					if (PathFinding.canFindPath(col, row, cx, cy)) {
						out[0] = cx;
						out[1] = cy;
						return true;
					}
				}
			}
		}
	}

	return false;
}

/**
 * Resolve a ground click `(x, y)` to a valid destination cell (matches GameMode.cpp:9608-9628).
 *
 * @param {object} player
 * @param {number} x
 * @param {number} y
 * @param {Array<number>} out
 * @returns {boolean}
 */
export function resolveGroundClickCell(player, x, y, out) {
	const tx = x | 0;
	const ty = y | 0;
	if (isValidMoveCell(player, tx, ty)) {
		out[0] = tx;
		out[1] = ty;
		return true;
	}
	return getClosestValidCell(player, tx, ty, out);
}

/**
 * Low-level move packet sender with 350ms standTick throttle and IsMenuWindowOpen guard
 * (matches CPlayer::SendMsg(AM_REQ_MOVE_PRIMITIVE) -> CGameMode::SendMsg(MM_REQUEST_MOVE)).
 *
 * @param {number} x
 * @param {number} y
 * @param {number} [now=Date.now()]
 * @returns {boolean} True if packet was sent
 */
export function requestMovePrimitive(x, y, now = Date.now()) {
	const player = Session.Entity;
	if (!player || player.action === player.ACTION.DIE) {
		return false;
	}
	if (isMenuWindowOpen()) {
		return false;
	}

	const lastStand = typeof player.standTick === 'number' ? player.standTick : 0;
	if (now <= lastStand + MOVE_THROTTLE_MS) {
		return false;
	}
	player.standTick = now;

	const tx = x | 0;
	const ty = y | 0;
	_lastRequestedDestX = tx;
	_lastRequestedDestY = ty;

	let pkt;
	if (PACKETVER.value >= 20180307) {
		pkt = new PACKET.CZ.REQUEST_MOVE2();
	} else {
		pkt = new PACKET.CZ.REQUEST_MOVE();
	}
	pkt.dest[0] = tx;
	pkt.dest[1] = ty;
	Network.sendPacket(pkt);
	if (Configs.get('movePrediction', true)) {
		predictMove(player, tx, ty, now);
	}
	return true;
}

/**
 * movePrediction (enabled by default; set movePrediction: false in config to disable): start walking before the
 * server answers, through the client's own AM_PREMOVE (Entity.preMove: the walk starts half a ping after the
 * request, on the server's timeline, and the server's ZC_NOTIFY_PLAYERMOVE takes it over). Only from where the
 * server would also start a walk right away, and within its path limits. A request the server never answers walks
 * back, after max(400 ms, 2 x ping + 250 ms), to where the server has the player.
 *
 * @param {Entity} player
 * @param {number} x
 * @param {number} y
 * @param {number} now
 */
function predictMove(player, x, y, now) {
	const action = player.action;
	if (
		player.isFastMoving ||
		player._bodyState ||
		(player.cast && player.cast.display) ||
		(action !== player.ACTION.IDLE && action !== player.ACTION.WALK && action !== player.ACTION.READYFIGHT)
	) {
		return;
	}
	const curX = Math.round(player.position[0]);
	const curY = Math.round(player.position[1]);
	if (curX === x && curY === y) {
		return;
	}
	const steps = PathFinding.search(curX, curY, x, y, 0, _predictPath) - 1;
	if (
		steps < 1 ||
		steps > PREDICT_MAX_WALK_PATH ||
		(steps > PREDICT_MAX_BENT_PATH && !PathFinding.searchLong(curX, curY, x, y, 0, _predictPath).success)
	) {
		return;
	}
	// Where the server has the player until it answers: the end of the walk it confirmed, or the cell it stands on
	const walk = player.walk;
	const walking = walk && walk.count > 1 && walk.destCellX >= 0;
	// Already on the way there (holding the button resends the same cell every 600 ms)
	if (
		(walking && walk.destCellX === x && walk.destCellY === y) ||
		(player.preMoveOn && player.preMoveDestX === x && player.preMoveDestY === y)
	) {
		return;
	}
	const ping = Session.ping && Session.ping.averagePing > 0 ? Session.ping.averagePing : 0;
	player.preMove(x, y);
	player._preMoveFallback = {
		x: walking ? walk.destCellX : curX,
		y: walking ? walk.destCellY : curY,
		deadline: now + Math.max(400, 2 * ping + 250)
	};
}

/**
 * Bind a post-walk action packet together with its destination cell (for callers that
 * send their own movement packet, such as MobileUI and JoystickCharacterControl).
 *
 * @param {object|null} actionPkt
 * @param {number} [x=-1]
 * @param {number} [y=-1]
 * @param {number} [now=Date.now()]
 */
export function setMoveAction(actionPkt, x = -1, y = -1, now = Date.now()) {
	Session.moveAction = actionPkt || null;
	_moveActionRef = Session.moveAction;
	_moveActionTick = Session.moveAction ? now : 0;
	_moveActionArrivedTick = 0;
	if (Session.moveAction && typeof x === 'number' && typeof y === 'number' && x >= 0 && y >= 0) {
		_moveActionDestX = x | 0;
		_moveActionDestY = y | 0;
		_lastRequestedDestX = _moveActionDestX;
		_lastRequestedDestY = _moveActionDestY;
	} else {
		_moveActionDestX = -1;
		_moveActionDestY = -1;
	}
}

/**
 * Check whether an action packet belongs to a companion (homunculus or mercenary) skill.
 *
 * @param {object|null} [action=Session.moveAction]
 * @returns {boolean}
 */
export function isCompanionMoveAction(action = Session.moveAction) {
	if (!action || typeof action.SKID !== 'number') {
		return false;
	}
	return (
		(action.SKID >= SkillId.HOMUN_BEGIN && action.SKID <= SkillId.HOMUN_LAST) ||
		(action.SKID >= SkillId.MERCENARY_BEGIN && action.SKID <= SkillId.MERCENARY_LAST)
	);
}

/**
 * Clear any queued post-walk action and its associated destination.
 */
export function clearMoveAction() {
	Session.moveAction = null;
	_moveActionRef = null;
	_moveActionDestX = -1;
	_moveActionDestY = -1;
	_moveActionTick = 0;
	_moveActionArrivedTick = 0;
}

/**
 * Clear a queued post-walk action only when it belongs to the player, preserving
 * any queued homunculus or mercenary skill cast in `Session.moveAction`.
 */
export function clearPlayerMoveAction() {
	if (!isCompanionMoveAction(Session.moveAction)) {
		clearMoveAction();
	}
}

/**
 * Queue a post-walk skill action on a specific companion (homunculus/mercenary) entity,
 * isolated from the player's `Session.moveAction` so player walks/steering never clear
 * or prematurely dispatch companion casts.
 *
 * @param {object|null} entity Companion entity
 * @param {number} gid Companion GID
 * @param {number} destX Target walk cell X
 * @param {number} destY Target walk cell Y
 * @param {object} actionPkt Skill packet to send once the companion arrives
 */
export function setCompanionMoveAction(entity, gid, destX, destY, actionPkt) {
	if (!actionPkt || typeof gid !== 'number' || gid <= 0) {
		return;
	}
	const entry = {
		pkt: actionPkt,
		destX: destX | 0,
		destY: destY | 0
	};
	_companionMoveActions.set(gid, entry);

	if (entity) {
		entity.onWalkEnd = function onCompanionWalkEnd() {
			const pending = _companionMoveActions.get(gid);
			if (!pending) {
				return;
			}
			if (entity.ACTION && entity.action === entity.ACTION.DIE) {
				_companionMoveActions.delete(gid);
				return;
			}
			const curX = Math.round(entity.position[0]);
			const curY = Math.round(entity.position[1]);
			const atDest =
				(curX === pending.destX && curY === pending.destY) ||
				(entity.walk && entity.walk.destCellX === pending.destX && entity.walk.destCellY === pending.destY);
			if (!atDest) {
				return;
			}
			Events.setTimeout(() => {
				if (
					_companionMoveActions.get(gid) === pending &&
					entity.GID === gid &&
					(!entity.ACTION || entity.action !== entity.ACTION.DIE)
				) {
					_companionMoveActions.delete(gid);
					Network.sendPacket(pending.pkt);
				}
			}, 50);
		};
	}
}

/**
 * Clear a pending post-walk skill action for a specific companion GID.
 *
 * @param {number} gid
 */
export function clearCompanionMoveAction(gid) {
	_companionMoveActions.delete(gid);
}

/**
 * Get the pending post-walk skill action entry for a specific companion GID.
 *
 * @param {number} gid
 * @returns {object|null}
 */
export function getCompanionMoveAction(gid) {
	return _companionMoveActions.get(gid) || null;
}

/**
 * Reset tracked move/action state on map change.
 */
export function resetMoveState() {
	_lastRequestedDestX = -1;
	_lastRequestedDestY = -1;
	_companionMoveActions.clear();
	clearMoveAction();
}

/**
 * Check whether `(tx, ty)` matches the player's currently active or most recently
 * requested walk destination.
 *
 * @param {object} player
 * @param {number} tx
 * @param {number} ty
 * @returns {boolean}
 */
function isSamePendingWalk(player, tx, ty) {
	if (player.walk && player.walk.count > 1 && player.walk.destCellX === tx && player.walk.destCellY === ty) {
		return true;
	}
	return _lastRequestedDestX === tx && _lastRequestedDestY === ty;
}

/**
 * Request an approach walk tied to a post-walk action packet (pickup, attack, skill).
 * - If blocked (dead / menu open): clears any queued action and returns false.
 * - If throttled within 350ms: preserves/updates the queued action when targeting the
 *   same pending or active walk destination (e.g. double-clicking a drop); otherwise
 *   clears any stale action and returns false.
 * - If accepted: sends the move packet and binds the action to `(tx, ty)`.
 *
 * @param {number} x
 * @param {number} y
 * @param {object} actionPkt
 * @param {number} [now=Date.now()]
 * @returns {boolean} True if the action is queued for the active/new walk
 */
export function requestMoveWithAction(x, y, actionPkt, now = Date.now()) {
	const player = Session.Entity;
	if (!player || player.action === player.ACTION.DIE || isMenuWindowOpen()) {
		clearMoveAction();
		return false;
	}

	const tx = x | 0;
	const ty = y | 0;
	const lastStand = typeof player.standTick === 'number' ? player.standTick : 0;
	if (now <= lastStand + MOVE_THROTTLE_MS) {
		if (isSamePendingWalk(player, tx, ty)) {
			setMoveAction(actionPkt, tx, ty, now);
			return true;
		}
		clearMoveAction();
		return false;
	}

	if (requestMovePrimitive(tx, ty, now)) {
		setMoveAction(actionPkt, tx, ty, now);
		return true;
	}

	clearMoveAction();
	return false;
}

/**
 * Check whether the completed walk matches the destination of the queued `Session.moveAction`.
 * Returns true for legacy callers that assign `Session.moveAction` directly without a destination.
 *
 * @param {object} player
 * @returns {boolean}
 */
export function isMoveActionReady(player) {
	if (!Session.moveAction || isCompanionMoveAction(Session.moveAction)) {
		return false;
	}
	if (_moveActionRef !== Session.moveAction || _moveActionDestX < 0 || _moveActionDestY < 0) {
		return true;
	}
	if (!player || !player.position) {
		return false;
	}
	const curX = Math.round(player.position[0]);
	const curY = Math.round(player.position[1]);
	if (curX === _moveActionDestX && curY === _moveActionDestY) {
		return true;
	}
	return !!(player.walk && player.walk.destCellX === _moveActionDestX && player.walk.destCellY === _moveActionDestY);
}

/**
 * Check whether an explicit approach action (e.g., attack/pickup/skill) is actively pending
 * so background auto-follow timers yield instead of rerouting the player off the approach cell.
 * Clears stale actions when the approach is cancelled, rejected, or stopped off-target.
 *
 * @param {object} player
 * @param {number} [now=Date.now()]
 * @returns {boolean}
 */
export function hasPendingMoveAction(player, now = Date.now()) {
	if (!Session.moveAction || isCompanionMoveAction(Session.moveAction)) {
		return false;
	}
	if (!player || player.action === player.ACTION.DIE) {
		clearMoveAction();
		return false;
	}

	const isTracked = _moveActionRef === Session.moveAction && _moveActionDestX >= 0 && _moveActionDestY >= 0;
	const isWalking = !!(player.action === player.ACTION.WALK && player.walk && player.walk.count > 1);

	if (isWalking) {
		if (!isTracked) {
			return true;
		}
		if (player.walk.destCellX === _moveActionDestX && player.walk.destCellY === _moveActionDestY) {
			_moveActionArrivedTick = 0;
			return true;
		}
		if (now - _moveActionTick <= PENDING_MOVE_ACTION_GRACE_MS) {
			return true;
		}
		clearMoveAction();
		return false;
	}

	if (!isTracked) {
		return false;
	}

	if (player.position) {
		const curX = Math.round(player.position[0]);
		const curY = Math.round(player.position[1]);
		if (curX === _moveActionDestX && curY === _moveActionDestY) {
			if (_moveActionArrivedTick === 0) {
				_moveActionArrivedTick = now;
			}
			if (now - _moveActionArrivedTick <= MOVE_ACTION_ARRIVED_GRACE_MS) {
				return true;
			}
			clearMoveAction();
			return false;
		}
	}

	if (now - _moveActionTick <= PENDING_MOVE_ACTION_GRACE_MS) {
		return true;
	}

	clearMoveAction();
	return false;
}

/**
 * Player-initiated move request with attack cancel and special-state pre-engage deferral
 * (matches CPlayer::SendMsg(AM_REQ_MOVE) in Player.cpp:3987-4001).
 *
 * @param {number} x
 * @param {number} y
 * @param {number} [now=Date.now()]
 * @returns {boolean} True if sent immediately, false if deferred or blocked
 */
export function requestMove(x, y, now = Date.now()) {
	const player = Session.Entity;
	if (!player || player.action === player.ACTION.DIE) {
		return false;
	}

	// AM_CANCELATTACK
	clearPlayerMoveAction();

	// If in a special state (attacking, picking up, sitting, special skill), queue walk until state ends
	if (typeof player.isSpecialState === 'function' && player.isSpecialState()) {
		player.isPreengageMove = true;
		player.preengageX = x | 0;
		player.preengageY = y | 0;
		return false;
	}

	player.isPreengageMove = false;
	player.preengageX = -1;
	player.preengageY = -1;
	return requestMovePrimitive(x, y, now);
}

export default {
	MOVE_THROTTLE_MS,
	HOLD_MOVE_INTERVAL_MS,
	NO_MOVE_TIMEOUT_MS,
	setMenuWindowCheck,
	isMenuWindowOpen,
	setNoMove,
	checkNoMoveTimeout,
	isWalkableCell,
	isValidMoveCell,
	getClosestValidCell,
	resolveGroundClickCell,
	requestMovePrimitive,
	requestMoveWithAction,
	setMoveAction,
	isCompanionMoveAction,
	clearMoveAction,
	clearPlayerMoveAction,
	setCompanionMoveAction,
	clearCompanionMoveAction,
	getCompanionMoveAction,
	resetMoveState,
	isMoveActionReady,
	hasPendingMoveAction,
	requestMove
};
