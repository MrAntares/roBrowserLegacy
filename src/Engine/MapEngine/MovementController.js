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
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import PACKETVER from 'Network/PacketVerManager.js';
import Altitude from 'Renderer/Map/Altitude.js';
import EntityManager from 'Renderer/EntityManager.js';
import PathFinding from 'Utils/PathFinding.js';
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

let _menuWindowCheck = null;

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
					if (!PathFinding.canFindPath(col, row, cx, cy)) {
						return false;
					}
					out[0] = cx;
					out[1] = cy;
					return true;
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
					if (!PathFinding.canFindPath(col, row, cx, cy)) {
						return false;
					}
					out[0] = cx;
					out[1] = cy;
					return true;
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

	let pkt;
	if (PACKETVER.value >= 20180307) {
		pkt = new PACKET.CZ.REQUEST_MOVE2();
	} else {
		pkt = new PACKET.CZ.REQUEST_MOVE();
	}
	pkt.dest[0] = x | 0;
	pkt.dest[1] = y | 0;
	Network.sendPacket(pkt);
	return true;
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
	Session.moveAction = null;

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
	requestMove
};
