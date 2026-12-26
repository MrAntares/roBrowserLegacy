/**
 * UI/Components/MobileUI/MobileCombatAssist.js
 *
 * Mobile Arcade Combat & Controls Pack:
 * 1. Smart Ground-Skill & Target Casting (no double-tap aiming)
 * 2. One-Tap Target Cycle ("NEXT" Mob button synced with TargetHud)
 * 3. Context-Aware Primary Action Button (Smart Talk / Loot / Attack)
 * 4. One-Tap Auto-Fill Skill Deck (Active Skills + HP/SP Pots + Fly Wing)
 */

import Preferences from 'Core/Preferences.js';
import Session from 'Engine/SessionStorage.js';
import EntityManager from 'Renderer/EntityManager.js';
import Network from 'Network/NetworkManager.js';
import PACKETVER from 'Network/PacketVerManager.js';
import PACKET from 'Network/PacketStructure.js';
import PathFinding from 'Utils/PathFinding.js';
import Altitude from 'Renderer/Map/Altitude.js';
import UIManager from 'UI/UIManager.js';
import DB from 'DB/DBManager.js';
import SkillTargetSelection from 'UI/Components/SkillTargetSelection/SkillTargetSelection.js';

const CONTEXT_TICK_MS = 300;
const TARGET_MAX_RANGE = 18;
const NPC_TALK_RANGE = 4.5;
const LOOT_RANGE = 5.0;

const FLY_WING_IDS = [12887, 12323, 601];

// Ground skills that should always drop at the player's own feet under Smart Cast
const SELF_FOOT_GROUND_SKILLS = new Set([
	12,  // MG_SAFETYWALL
	25,  // AL_PNEUMA
	70,  // PR_SANCTUARY
	285, // SA_VOLCANO
	286, // SA_DELUGE
	287, // SA_VIOLENTGALE
	288, // SA_LANDPROTECTOR
	362, // HP_BASILICA
	369  // PA_GOSPEL
]);

// Non-combat skills that must always use normal manual selection
const SMART_CAST_EXCLUDE = new Set([
	26,  // AL_TELEPORT
	27,  // AL_WARP
	28,  // AL_HEAL
	29,  // AL_INCAGI
	34,  // AL_BLESSING
	35,  // AL_CURE
	41,  // MC_VENDING
	54,  // ALL_RESURRECTION
	66,  // PR_IMPOSITIO
	67,  // PR_SUFFRAGIUM
	68,  // PR_ASPERSIO
	72,  // PR_RECOVERY
	73,  // PR_KYRIE
	143, // NV_TRICKDEAD
	361  // HP_ASSUMPTIO
]);

const PASSIVE_PLANT_REGEX = /\b(plant|mushroom|shining|blue herb|red herb|yellow herb|white herb|green herb)\b/i;

const _prefs = Preferences.get(
	'MobileCombatAssist',
	{
		smartCast: true,
		rightOffset: 16,
		bottomOffset: 158
	},
	1.0
);

let _root = null;
let _hooks = null;
let _ctxTimer = null;
let _toastTimer = null;
let _cycleHistory = []; // recently cycled mob GIDs
let _lastActionAt = 0;
let _currentContext = { mode: 'scan', entity: null, label: 'SCAN' };

/* =========================================================================
 * Self-Contained Styles (Injected into MobileUI ShadowRoot)
 * ========================================================================= */

const MCA_STYLES = `
#mcaCluster {
	position: fixed;
	right: calc(var(--mca-right, 16px) + env(safe-area-inset-right, 0px));
	bottom: calc(var(--mca-bottom, 158px) + env(safe-area-inset-bottom, 0px));
	z-index: 98;
	display: flex;
	flex-direction: column;
	align-items: flex-end;
	gap: 7px;
	pointer-events: none;
	user-select: none;
	-webkit-user-select: none;
	font-family: 'Inter', 'Segoe UI', system-ui, sans-serif;
}
#mcaCluster.is-hidden {
	display: none !important;
}
.mca-pill-bar {
	display: flex;
	align-items: center;
	gap: 5px;
	pointer-events: auto;
}
.mca-mini-pill {
	appearance: none;
	-webkit-appearance: none;
	height: 26px;
	padding: 0 8px;
	border-radius: 999px;
	border: 1px solid rgba(14, 165, 233, 0.46);
	background: rgba(240, 249, 255, 0.95);
	color: #0c4a6e;
	font-family: inherit;
	font-size: 10px;
	font-weight: 800;
	letter-spacing: 0.3px;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 4px;
	box-shadow: 0 3px 10px rgba(8, 47, 73, 0.16);
	cursor: pointer;
	touch-action: manipulation;
	transition: transform 0.08s ease, background 0.14s ease, border-color 0.14s ease;
}
.mca-mini-pill:active {
	transform: scale(0.93);
}
.mca-mini-pill.is-on {
	background: rgba(14, 165, 233, 0.24);
	border-color: rgba(14, 165, 233, 0.88);
	color: #0369a1;
}
.mca-drag-grip {
	width: 24px;
	height: 26px;
	border-radius: 999px;
	border: 1px solid rgba(14, 165, 233, 0.38);
	background: rgba(240, 249, 255, 0.95);
	color: #3b6380;
	font-size: 12px;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	cursor: move;
	touch-action: none;
}
.mca-action-row {
	display: flex;
	align-items: center;
	gap: 8px;
	pointer-events: auto;
}
.mca-cycle-btn {
	appearance: none;
	-webkit-appearance: none;
	width: 44px;
	height: 44px;
	border-radius: 50%;
	border: 1.5px solid rgba(56, 189, 248, 0.65);
	background: linear-gradient(180deg, rgba(255, 255, 255, 0.96) 0%, rgba(224, 242, 254, 0.96) 100%);
	color: #0369a1;
	font-family: inherit;
	font-size: 10px;
	font-weight: 800;
	line-height: 1.05;
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: 1px;
	box-shadow: 0 5px 14px rgba(8, 47, 73, 0.18);
	cursor: pointer;
	touch-action: manipulation;
	transition: transform 0.08s ease, box-shadow 0.14s ease;
}
.mca-cycle-btn:active {
	transform: scale(0.91);
	box-shadow: 0 0 12px rgba(56, 189, 248, 0.7);
}
.mca-cycle-ico {
	font-size: 14px;
	line-height: 1;
}
.mca-primary-btn {
	appearance: none;
	-webkit-appearance: none;
	width: 56px;
	height: 56px;
	border-radius: 50%;
	border: 2px solid rgba(14, 165, 233, 0.88);
	background: linear-gradient(180deg, rgba(255, 255, 255, 0.96) 0%, rgba(224, 242, 254, 0.96) 100%);
	color: #082f49;
	font-family: inherit;
	font-size: 10.5px;
	font-weight: 900;
	letter-spacing: 0.35px;
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: 2px;
	box-shadow: 0 6px 18px rgba(8, 47, 73, 0.21);
	cursor: pointer;
	touch-action: manipulation;
	transition: transform 0.08s ease, border-color 0.14s ease, box-shadow 0.14s ease;
}
.mca-primary-btn:active {
	transform: scale(0.91);
}
.mca-primary-btn.mode-attack {
	border-color: rgba(248, 113, 113, 0.9);
	background: radial-gradient(circle at 30% 25%, rgba(127, 29, 29, 0.94), rgba(69, 10, 10, 0.95));
	color: #fee2e2;
	box-shadow: 0 5px 16px rgba(239, 68, 68, 0.42);
}
.mca-primary-btn.mode-loot {
	border-color: rgba(52, 211, 153, 0.9);
	background: radial-gradient(circle at 30% 25%, rgba(6, 95, 70, 0.94), rgba(6, 78, 59, 0.95));
	color: #d1fae5;
	box-shadow: 0 5px 16px rgba(16, 185, 129, 0.42);
}
.mca-primary-btn.mode-talk {
	border-color: rgba(250, 204, 21, 0.92);
	background: radial-gradient(circle at 30% 25%, rgba(113, 63, 18, 0.94), rgba(66, 32, 6, 0.95));
	color: #fef9c3;
	box-shadow: 0 5px 16px rgba(234, 179, 8, 0.42);
}
.mca-primary-ico {
	font-size: 17px;
	line-height: 1;
}
#mcaToast {
	position: fixed;
	bottom: calc(96px + env(safe-area-inset-bottom, 0px));
	left: 50%;
	transform: translateX(-50%);
	z-index: 1040;
	padding: 5px 12px;
	border-radius: 999px;
	background: rgba(252, 254, 255, 0.97);
	border: 1px solid rgba(14, 165, 233, 0.75);
	color: #0369a1;
	font-family: 'Inter', 'Segoe UI', system-ui, sans-serif;
	font-size: 11.5px;
	font-weight: 700;
	box-shadow: 0 4px 14px rgba(8, 47, 73, 0.20);
	pointer-events: none;
	white-space: nowrap;
	opacity: 0;
	transition: opacity 0.16s ease;
}
#mcaToast.is-visible {
	opacity: 1;
}


/* MobileRAGNAPH Light-Blue & White Combat Assist Polish */
.mca-mini-pill {
	height: 30px;
	padding: 0 10px;
	font-size: 11px;
	background: rgba(255, 255, 255, 0.95);
	border: 1.5px solid #38bdf8;
	color: #082f49;
}
.mca-mini-pill.is-on {
	background: linear-gradient(180deg, #38bdf8 0%, #0284c7 100%);
	border-color: #ffffff;
	color: #ffffff;
}
.mca-cycle-btn {
	width: 48px;
	height: 48px;
	font-size: 11px;
	background: linear-gradient(180deg, rgba(255, 255, 255, 0.96), rgba(224, 242, 254, 0.96));
	border: 2px solid #0ea5e9;
	color: #0369a1;
}
.mca-primary-btn {
	width: 60px;
	height: 60px;
	font-size: 11.5px;
	border: 2px solid #0ea5e9;
	background: linear-gradient(180deg, rgba(255, 255, 255, 0.96), rgba(224, 242, 254, 0.96));
	color: #082f49;
}
`;

/* =========================================================================
 * Helpers: Entity Queries, LOS, Packets & Toast
 * ========================================================================= */

function showToast(msg, durationMs = 1500) {
	if (!_root) return;
	const el = _root.querySelector('#mcaToast');
	if (!el) return;
	el.textContent = msg;
	el.classList.add('is-visible');
	if (_toastTimer) clearTimeout(_toastTimer);
	_toastTimer = setTimeout(() => {
		el.classList.remove('is-visible');
	}, durationMs);
}

function safeGetComponent(name) {
	if (!name || !UIManager || typeof UIManager.getComponent !== 'function') return null;
	try {
		return UIManager.getComponent(name) || null;
	} catch (_e) {
		return null;
	}
}

function getEntityName(entity) {
	if (!entity) return '';
	if (entity.display && entity.display.name) return String(entity.display.name);
	const id = entity.job || entity._job;
	if (id && _hooks && typeof _hooks.getMobInfo === 'function') {
		const info = _hooks.getMobInfo(id);
		if (info && info.name) return String(info.name);
	}
	return '';
}

function distCells(a, b) {
	return Math.hypot(a.position[0] - b.position[0], a.position[1] - b.position[1]);
}

function chebDist(a, b) {
	return Math.max(
		Math.abs(Math.round(a.position[0]) - Math.round(b.position[0])),
		Math.abs(Math.round(a.position[1]) - Math.round(b.position[1]))
	);
}

function isCellShootable(x, y, xs, ys) {
	if (x < 0 || y < 0 || x >= xs || y >= ys) return false;
	const type = Altitude.getCellType(x, y);
	const mask = Altitude.TYPE.WALKABLE | (Altitude.TYPE.SNIPABLE || 0);
	return (type & mask) !== 0;
}

function isLosClear(x0, y0, x1, y1) {
	const xs = Altitude.width | 0;
	const ys = Altitude.height | 0;
	if (xs <= 0 || ys <= 0) return true;

	let x = x0 | 0;
	let y = y0 | 0;
	const tx = x1 | 0;
	const ty = y1 | 0;
	const sx = x < tx ? 1 : -1;
	const sy = y < ty ? 1 : -1;
	const dx = Math.abs(tx - x);
	const dy = -Math.abs(ty - y);
	let err = dx + dy;

	while (true) {
		if ((x !== (x0 | 0) || y !== (y0 | 0)) && (x !== tx || y !== ty)) {
			if (!isCellShootable(x, y, xs, ys)) return false;
		}
		if (x === tx && y === ty) return true;
		const e2 = err << 1;
		if (e2 >= dy) {
			err += dy;
			x += sx;
		}
		if (e2 <= dx) {
			err += dx;
			y += sy;
		}
	}
}

function focusEntity(entity) {
	if (!entity) return;
	const current = EntityManager.getFocusEntity();
	if (current && current.GID === entity.GID) return;
	if (current && typeof current.onFocusEnd === 'function') {
		current.onFocusEnd();
	}
	if (typeof entity.onFocus === 'function') {
		entity.onFocus();
	}
	EntityManager.setFocusEntity(entity);
}

function sendMoveTo(x, y) {
	const dx = Math.floor(Number(x));
	const dy = Math.floor(Number(y));
	if (!Number.isFinite(dx) || !Number.isFinite(dy) || dx < 0 || dy < 0) return false;

	const pkt =
		PACKETVER.value >= 20180307 && PACKET.CZ.REQUEST_MOVE2
			? new PACKET.CZ.REQUEST_MOVE2()
			: new PACKET.CZ.REQUEST_MOVE();
	pkt.dest[0] = dx;
	pkt.dest[1] = dy;
	Network.sendPacket(pkt);
	return true;
}

function sendAttackMob(mob) {
	const player = Session.Entity;
	if (!player || !mob) return false;

	focusEntity(mob);

	const weaponRange = Math.max(1, Number(player.attack_range) || 1);
	const px = player.position[0] | 0;
	const py = player.position[1] | 0;
	const tx = mob.position[0] | 0;
	const ty = mob.position[1] | 0;
	const cDist = Math.max(Math.abs(px - tx), Math.abs(py - ty));
	const hasLos = isLosClear(px, py, tx, ty);

	const actPkt =
		PACKETVER.value >= 20180307 && PACKET.CZ.REQUEST_ACT2
			? new PACKET.CZ.REQUEST_ACT2()
			: new PACKET.CZ.REQUEST_ACT();
	actPkt.action = 7; // continuous attack
	actPkt.targetGID = mob.GID;

	if (cDist <= Math.max(2, weaponRange) && hasLos) {
		Session.moveAction = null;
		Network.sendPacket(actPkt);
		return true;
	}

	const out = [];
	const count = PathFinding.search(px, py, tx, ty, hasLos ? Math.max(2, weaponRange) : 2, out);
	if (count >= 2) {
		Session.moveAction = hasLos ? actPkt : null;
		sendMoveTo(out[(count - 1) * 2 + 0], out[(count - 1) * 2 + 1]);
		return true;
	}
	return false;
}

function sendTalkToNpc(npc) {
	if (!npc) return false;
	focusEntity(npc);
	if (PACKET.CZ && PACKET.CZ.CONTACTNPC) {
		const pkt = new PACKET.CZ.CONTACTNPC();
		pkt.NAID = npc.GID;
		pkt.type = 1;
		Network.sendPacket(pkt);
		return true;
	}
	return false;
}

function sendPickUpItem(item) {
	if (!item) return false;
	if (_hooks && typeof _hooks.pickUpItem === 'function') {
		_hooks.pickUpItem(item);
		return true;
	}
	const PacketCtor =
		PACKET.CZ &&
		(PACKETVER.value >= 20180307 && PACKET.CZ.ITEM_PICKUP2 ? PACKET.CZ.ITEM_PICKUP2 : PACKET.CZ.ITEM_PICKUP);
	if (PacketCtor) {
		const pkt = new PacketCtor();
		pkt.ITAID = item.GID;
		Network.sendPacket(pkt);
		return true;
	}
	return false;
}

function getNearbyMobs(maxRange = TARGET_MAX_RANGE) {
	const player = Session.Entity;
	if (!player || !player.constructor) return [];
	const Ctor = player.constructor;

	const normal = [];
	const passive = [];

	EntityManager.forEach(entity => {
		if (!entity || entity === player || entity.objecttype !== Ctor.TYPE_MOB || entity.action === entity.ACTION.DIE) {
			return;
		}
		const dist = distCells(player, entity);
		if (dist > maxRange) return;

		const name = getEntityName(entity);
		const entry = { entity, dist, name };
		if (PASSIVE_PLANT_REGEX.test(name)) {
			passive.push(entry);
		} else {
			normal.push(entry);
		}
	});

	const sortFn = (a, b) => a.dist - b.dist;
	normal.sort(sortFn);
	passive.sort(sortFn);
	return normal.length ? normal : passive;
}

function getFocusedAliveMob(maxRange = TARGET_MAX_RANGE) {
	const player = Session.Entity;
	const focus = EntityManager.getFocusEntity();
	if (
		!player ||
		!focus ||
		focus.objecttype !== player.constructor.TYPE_MOB ||
		focus.action === focus.ACTION.DIE
	) {
		return null;
	}
	if (distCells(player, focus) > maxRange) return null;
	return focus;
}

/* =========================================================================
 * Feature 1: Smart Ground-Skill & Target Casting
 * ========================================================================= */

function hookSmartCast() {
	if (!SkillTargetSelection || typeof SkillTargetSelection.set !== 'function' || SkillTargetSelection.set.__mcaWrapped) {
		return;
	}

	const origSet = SkillTargetSelection.set;
	const wrappedSet = function (skill, targetType, ...rest) {
		try {
			if (_prefs.smartCast && Session.Playing && Session.Entity && skill && skill.SKID) {
				const skid = Number(skill.SKID);
				const lv = Number(skill.level) || 1;
				const player = Session.Entity;

				if (!SMART_CAST_EXCLUDE.has(skid)) {
					const rawType = typeof targetType === 'number' ? targetType : Number(skill.type) || 0;
					const isGround = SELF_FOOT_GROUND_SKILLS.has(skid) || (rawType & 2) !== 0 || (rawType & 32) !== 0;
					const isEnemyTarget = (rawType & 1) !== 0;

					// A. Defensive ground skill -> cast immediately at player's own feet
					if (SELF_FOOT_GROUND_SKILLS.has(skid) && typeof SkillTargetSelection.onUseSkillToPos === 'function') {
						SkillTargetSelection.onUseSkillToPos(
							skid,
							lv,
							Math.round(player.position[0]),
							Math.round(player.position[1])
						);
						return;
					}

					// B. Offensive ground AoE -> cast at locked target (or nearest mob in range)
					if (isGround && typeof SkillTargetSelection.onUseSkillToPos === 'function') {
						const maxR = Math.max(9, (Number(skill.attackRange) || Number(skill.range) || 9) + 2);
						const mob = getFocusedAliveMob(maxR) || (getNearbyMobs(maxR)[0]?.entity || null);
						if (mob) {
							focusEntity(mob);
							SkillTargetSelection.onUseSkillToPos(
								skid,
								lv,
								Math.round(mob.position[0]),
								Math.round(mob.position[1])
							);
							return;
						}
					}

					// C. Single-target offensive skill -> cast directly on locked target (or nearest mob in range)
					if (isEnemyTarget && !isGround && typeof SkillTargetSelection.onUseSkillToId === 'function') {
						const maxR = Math.max(9, (Number(skill.attackRange) || Number(skill.range) || 9) + 2);
						const mob = getFocusedAliveMob(maxR) || (getNearbyMobs(maxR)[0]?.entity || null);
						if (mob) {
							focusEntity(mob);
							SkillTargetSelection.onUseSkillToId(skid, lv, mob.GID);
							return;
						}
					}
				}
			}
		} catch (_e) {}

		// Fallback to normal manual target / ground cursor
		return origSet.call(this, skill, targetType, ...rest);
	};

	wrappedSet.__mcaWrapped = true;
	SkillTargetSelection.set = wrappedSet;
}

/* =========================================================================
 * Feature 2: One-Tap Target Cycle ("NEXT" Mob)
 * ========================================================================= */

function cycleNextMob() {
	if (!Session.Playing || !Session.Entity) return;
	const mobs = getNearbyMobs(TARGET_MAX_RANGE);
	if (!mobs.length) {
		showToast('No monsters nearby');
		return;
	}

	const curFocus = EntityManager.getFocusEntity();
	const curGid = curFocus ? curFocus.GID : 0;

	// Pick first mob not yet visited in the current cycle
	let chosen = mobs.find(m => m.entity.GID !== curGid && !_cycleHistory.includes(m.entity.GID));
	if (!chosen) {
		_cycleHistory = curGid ? [curGid] : [];
		chosen = mobs.find(m => m.entity.GID !== curGid) || mobs[0];
	}

	if (chosen) {
		_cycleHistory.push(chosen.entity.GID);
		if (_cycleHistory.length > 10) _cycleHistory.shift();
		focusEntity(chosen.entity);
		const name = chosen.name || 'Monster';
		showToast(`Target: ${name} (${Math.round(chosen.dist)}c)`, 1300);
		refreshContextButton();
	}
}

/* =========================================================================
 * Feature 3: Context-Aware Primary Action Button (Talk / Loot / Attack)
 * ========================================================================= */

function computeActionContext() {
	const player = Session.Entity;
	if (!player || !Session.Playing || !player.constructor) {
		return { mode: 'scan', entity: null, label: 'SCAN', icon: '◎' };
	}

	const Ctor = player.constructor;
	const focusedMob = getFocusedAliveMob(15);
	const mobs = getNearbyMobs(15);
	const nearestMob = focusedMob || (mobs[0] ? mobs[0].entity : null);
	const mobVeryClose = !!(nearestMob && distCells(player, nearestMob) <= 3.5);

	// 1. Nearby NPC (highest priority when not actively being hit at melee range)
	let bestNpc = null;
	let bestNpcDist = NPC_TALK_RANGE;
	if (!mobVeryClose && Ctor.TYPE_NPC !== undefined) {
		EntityManager.forEach(e => {
			if (!e || e.objecttype !== Ctor.TYPE_NPC) return;
			const d = distCells(player, e);
			if (d < bestNpcDist) {
				bestNpcDist = d;
				bestNpc = e;
			}
		});
	}
	if (bestNpc) {
		return { mode: 'talk', entity: bestNpc, label: 'TALK', icon: '💬' };
	}

	// 2. Nearby ground drop (when no mob is right on top of us)
	let bestLoot = null;
	let bestLootDist = LOOT_RANGE;
	if (!mobVeryClose && Ctor.TYPE_ITEM !== undefined) {
		EntityManager.forEach(e => {
			if (!e || e.objecttype !== Ctor.TYPE_ITEM) return;
			const d = distCells(player, e);
			if (d < bestLootDist) {
				bestLootDist = d;
				bestLoot = e;
			}
		});
	}
	if (bestLoot) {
		return { mode: 'loot', entity: bestLoot, label: 'LOOT', icon: '✋' };
	}

	// 3. Focused or nearest mob -> Attack
	if (nearestMob) {
		return { mode: 'attack', entity: nearestMob, label: 'ATK', icon: '⚔' };
	}

	return { mode: 'scan', entity: null, label: 'SCAN', icon: '◎' };
}

function refreshContextButton() {
	if (!_root) return;
	const cluster = _root.querySelector('#mcaCluster');
	const btn = _root.querySelector('#mcaPrimaryBtn');
	if (!cluster || !btn) return;

	if (!Session.Playing || !Session.Entity) {
		cluster.classList.add('is-hidden');
		return;
	}
	cluster.classList.remove('is-hidden');

	_currentContext = computeActionContext();
	btn.classList.remove('mode-attack', 'mode-loot', 'mode-talk');
	if (_currentContext.mode !== 'scan') {
		btn.classList.add(`mode-${_currentContext.mode}`);
	}

	const icoEl = btn.querySelector('.mca-primary-ico');
	const lblEl = btn.querySelector('.mca-primary-lbl');
	if (icoEl) icoEl.textContent = _currentContext.icon;
	if (lblEl) lblEl.textContent = _currentContext.label;
}

function executePrimaryAction() {
	const now = Date.now();
	if (now - _lastActionAt < 220) return;
	_lastActionAt = now;

	_currentContext = computeActionContext();
	const { mode, entity } = _currentContext;

	if (mode === 'talk' && entity) {
		sendTalkToNpc(entity);
		return;
	}
	if (mode === 'loot' && entity) {
		sendPickUpItem(entity);
		return;
	}
	if (mode === 'attack' && entity) {
		sendAttackMob(entity);
		return;
	}

	cycleNextMob();
}

/* =========================================================================
 * Feature 4: One-Tap Auto-Fill Skill Deck (Skills + HP/SP Pots + Fly Wing)
 * ========================================================================= */

function sendShortcutSlot(slotIndex, isSkill, id, levelOrCount) {
	// Sync to server shortcut table (CZ_SHORTCUT_KEY_CHANGE)
	if (PACKET.CZ && PACKET.CZ.SHORTCUT_KEY_CHANGE) {
		try {
			const pkt = new PACKET.CZ.SHORTCUT_KEY_CHANGE();
			pkt.Index = slotIndex;
			pkt.ShortCutKey = {
				isSkill: isSkill ? 1 : 0,
				ID: Number(id),
				count: Number(levelOrCount) || 1
			};
			Network.sendPacket(pkt);
		} catch (_e) {}
	}

	// Update local ShortCut component immediately if loaded
	const sc = safeGetComponent('ShortCut');
	const scUI = sc && typeof sc.getUI === 'function' ? sc.getUI() || sc : sc;
	if (scUI) {
		try {
			if (typeof scUI.addElement === 'function') {
				scUI.addElement(slotIndex, isSkill ? 1 : 0, Number(id), Number(levelOrCount) || 1);
			} else if (typeof scUI.setElement === 'function') {
				scUI.setElement(slotIndex, isSkill ? 1 : 0, Number(id), Number(levelOrCount) || 1);
			}
		} catch (_e) {}
	}
}

function autoFillSkillDeck() {
	if (!_hooks || !Session.Playing) return;

	const skills = typeof _hooks.getLearnedSkills === 'function' ? _hooks.getLearnedSkills() : [];
	const items = typeof _hooks.getInventoryEntries === 'function' ? _hooks.getInventoryEntries('items') : [];

	// Pick top 5 active non-passive skills (prioritizing offensive / higher-tier skills)
	const activeSkills = skills
		.filter(sk => sk && sk.SKID && Number(sk.level) > 0 && !SMART_CAST_EXCLUDE.has(Number(sk.SKID)))
		.filter(sk => {
			// Skip basic passive skills (type === 0 when present)
			if (typeof sk.type === 'number' && sk.type === 0) return false;
			return true;
		})
		.sort((a, b) => Number(b.SKID) - Number(a.SKID))
		.slice(0, 5);

	// Pick best HP pot, SP pot, and Fly Wing from inventory
	const hpPot = items.find(it =>
		/white|condensed|ygg|mastela|orange|yellow|red|compact|siege\s*white|novice\s*potion|meat|fish/i.test(it.name || '')
	);
	const spPot = items.find(it =>
		/blue|strawberry|grape|lemon|royal|honey|ygg/i.test(it.name || '') && (!hpPot || it.ITID !== hpPot.ITID)
	);
	const flyWing = items.find(it => FLY_WING_IDS.includes(Number(it.ITID)));

	const slots = [];
	activeSkills.forEach(sk => {
		slots.push({ isSkill: true, id: sk.SKID, count: sk.level, name: sk.name });
	});
	if (hpPot) slots.push({ isSkill: false, id: hpPot.ITID, count: hpPot.count || 1, name: hpPot.name });
	if (spPot) slots.push({ isSkill: false, id: spPot.ITID, count: spPot.count || 1, name: spPot.name });
	if (flyWing) slots.push({ isSkill: false, id: flyWing.ITID, count: flyWing.count || 1, name: flyWing.name });

	if (!slots.length) {
		showToast('No skills or potions found to fill');
		return;
	}

	slots.slice(0, 9).forEach((entry, idx) => {
		sendShortcutSlot(idx, entry.isSkill, entry.id, entry.count);
	});

	if (typeof _hooks.refreshSkillDeck === 'function') {
		setTimeout(() => _hooks.refreshSkillDeck(), 150);
	}

	showToast(`Auto-Filled ${Math.min(slots.length, 9)} deck slots`, 2000);
}

/* =========================================================================
 * UI Mounting & Draggable Thumb Cluster
 * ========================================================================= */

function applyClusterOffsets(cluster) {
	if (!cluster) return;
	cluster.style.setProperty('--mca-right', `${Math.round(_prefs.rightOffset)}px`);
	cluster.style.setProperty('--mca-bottom', `${Math.round(_prefs.bottomOffset)}px`);
}

function bindClusterDrag(cluster, grip) {
	if (!cluster || !grip || grip.__mcaDragBound) return;
	grip.__mcaDragBound = true;

	let dragging = false;
	let startX = 0;
	let startY = 0;
	let origRight = 0;
	let origBottom = 0;

	const onStart = e => {
		const pt = e.touches ? e.touches[0] : e;
		if (!pt) return;
		dragging = true;
		startX = pt.clientX;
		startY = pt.clientY;
		origRight = Number(_prefs.rightOffset) || 16;
		origBottom = Number(_prefs.bottomOffset) || 158;
		e.stopPropagation();

		document.addEventListener('mousemove', onMove);
		document.addEventListener('mouseup', onEnd);
		document.addEventListener('touchmove', onMove, { passive: false });
		document.addEventListener('touchend', onEnd);
		document.addEventListener('touchcancel', onEnd);
	};

	const onMove = e => {
		if (!dragging) return;
		const pt = e.touches ? e.touches[0] : e;
		if (!pt) return;
		if (e.cancelable) e.preventDefault();

		const maxRight = Math.max(20, (window.innerWidth || 360) - 130);
		const maxBottom = Math.max(40, (window.innerHeight || 640) - 140);
		_prefs.rightOffset = Math.min(maxRight, Math.max(8, origRight - (pt.clientX - startX)));
		_prefs.bottomOffset = Math.min(maxBottom, Math.max(16, origBottom - (pt.clientY - startY)));
		applyClusterOffsets(cluster);
	};

	const onEnd = () => {
		if (!dragging) return;
		dragging = false;
		_prefs.save();
		document.removeEventListener('mousemove', onMove);
		document.removeEventListener('mouseup', onEnd);
		document.removeEventListener('touchmove', onMove);
		document.removeEventListener('touchend', onEnd);
		document.removeEventListener('touchcancel', onEnd);
	};

	grip.addEventListener('mousedown', onStart);
	grip.addEventListener('touchstart', onStart, { passive: true });
}

function mountCluster(root) {
	if (!root) return;

	if (!root.querySelector('#mcaStyles')) {
		const style = document.createElement('style');
		style.id = 'mcaStyles';
		style.textContent = MCA_STYLES;
		root.appendChild(style);
	}

	const mobileRoot = root.querySelector('#MobileUI') || root;

	if (!root.querySelector('#mcaCluster')) {
		const cluster = document.createElement('div');
		cluster.id = 'mcaCluster';
		cluster.className = 'is-hidden';
		cluster.innerHTML = `
			<div class="mca-pill-bar">
				<button id="mcaSmartBtn" class="mca-mini-pill${_prefs.smartCast ? ' is-on' : ''}" type="button" title="Toggle Smart Ground & Target Cast">SMART ${_prefs.smartCast ? 'ON' : 'OFF'}</button>
				<button id="mcaFillBtn" class="mca-mini-pill" type="button" title="Auto-fill hotbar with skills & potions">FILL</button>
				<span id="mcaDragGrip" class="mca-drag-grip" title="Drag combat controls">⠿</span>
			</div>
			<div class="mca-action-row">
				<button id="mcaCycleBtn" class="mca-cycle-btn" type="button" title="Cycle Next Monster">
					<span class="mca-cycle-ico">⌖</span>
					<span>NEXT</span>
				</button>
				<button id="mcaPrimaryBtn" class="mca-primary-btn" type="button" title="Smart Action (Talk / Loot / Attack)">
					<span class="mca-primary-ico">◎</span>
					<span class="mca-primary-lbl">SCAN</span>
				</button>
			</div>
		`;
		mobileRoot.appendChild(cluster);
		applyClusterOffsets(cluster);
	}

	if (!root.querySelector('#mcaToast')) {
		const toast = document.createElement('div');
		toast.id = 'mcaToast';
		mobileRoot.appendChild(toast);
	}
}

/* =========================================================================
 * Public Module API
 * ========================================================================= */

const MobileCombatAssist = {
	init(root, hooks) {
		_root = root;
		_hooks = hooks;
		mountCluster(root);
		hookSmartCast();

		const cluster = root.querySelector('#mcaCluster');
		const grip = root.querySelector('#mcaDragGrip');
		bindClusterDrag(cluster, grip);

		const stopEvt = e => {
			if (hooks && typeof hooks.stopPropagation === 'function') {
				hooks.stopPropagation(e);
			} else {
				e.stopPropagation();
			}
		};

		const smartBtn = root.querySelector('#mcaSmartBtn');
		smartBtn?.addEventListener('click', e => {
			stopEvt(e);
			if (hooks && hooks.isEditMode && hooks.isEditMode()) return;
			_prefs.smartCast = !_prefs.smartCast;
			_prefs.save();
			smartBtn.classList.toggle('is-on', _prefs.smartCast);
			smartBtn.textContent = `SMART ${_prefs.smartCast ? 'ON' : 'OFF'}`;
			showToast(_prefs.smartCast ? 'Smart Cast: ON (Instant AoE/Target)' : 'Smart Cast: OFF (Manual Aim)');
		});

		const fillBtn = root.querySelector('#mcaFillBtn');
		fillBtn?.addEventListener('click', e => {
			stopEvt(e);
			if (hooks && hooks.isEditMode && hooks.isEditMode()) return;
			autoFillSkillDeck();
		});

		const cycleBtn = root.querySelector('#mcaCycleBtn');
		cycleBtn?.addEventListener('click', e => {
			stopEvt(e);
			if (hooks && hooks.isEditMode && hooks.isEditMode()) return;
			cycleNextMob();
		});

		const primaryBtn = root.querySelector('#mcaPrimaryBtn');
		primaryBtn?.addEventListener('click', e => {
			stopEvt(e);
			if (hooks && hooks.isEditMode && hooks.isEditMode()) return;
			executePrimaryAction();
		});

		if (_ctxTimer !== null) clearInterval(_ctxTimer);
		_ctxTimer = setInterval(refreshContextButton, CONTEXT_TICK_MS);
		refreshContextButton();
	},

	destroy() {
		if (_ctxTimer !== null) {
			clearInterval(_ctxTimer);
			_ctxTimer = null;
		}
		if (_toastTimer !== null) {
			clearTimeout(_toastTimer);
			_toastTimer = null;
		}
		_cycleHistory = [];
		_root?.querySelector('#mcaCluster')?.classList.add('is-hidden');
	}
};

export default MobileCombatAssist;