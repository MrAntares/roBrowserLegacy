/**
 * UI/Components/Quest/QuestTracker.js
 *
 * RO Mobile-style collapsible on-screen Quest Tracker HUD with one-tap Move-to-Quest Navigation.
 * Supports <NAVI> tags, plain map coordinates, hunting targets, and Talk-to-NPC quests.
 */

import Preferences from 'Core/Preferences.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import Navigation from 'UI/Components/Navigation/Navigation.js';
import DB from 'DB/DBManager.js';
import Session from 'Engine/SessionStorage.js';
import EntityManager from 'Renderer/EntityManager.js';
import MapRenderer from 'Renderer/MapRenderer.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import PACKETVER from 'Network/PacketVerManager.js';
import PathFinding from 'Utils/PathFinding.js';
import Commands from 'Controls/ProcessCommand.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import { resolveQuestNavi } from './QuestNaviDB.js';

const cssText = `
:host {
	position: fixed;
	top: 156px;
	left: 10px;
	z-index: 30;
	font-family: 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif;
	user-select: none;
	-webkit-user-select: none;
	pointer-events: none;
	box-sizing: border-box;
}

*,
*::before,
*::after {
	box-sizing: border-box;
}

#QuestTracker {
	pointer-events: auto;
	display: flex;
	flex-direction: column;
	width: 204px;
	max-width: 54vw;
	border-radius: 10px;
	background: linear-gradient(180deg, rgba(255, 255, 255, 0.97) 0%, rgba(232, 246, 255, 0.96) 100%);
	border: 1px solid rgba(14, 165, 233, 0.49);
	box-shadow: 0 8px 20px rgba(8, 47, 73, 0.16);
	color: #082f49;
	overflow: hidden;
	backdrop-filter: none;
	-webkit-backdrop-filter: none;
	transition: width 0.16s ease;
}

#QuestTracker.is-empty,
#QuestTracker.is-hidden {
	display: none;
}

#QuestTracker.is-collapsed {
	width: auto;
}

#QuestTracker.is-collapsed .qt-body {
	display: none;
}

/* Header */
.qt-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 6px;
	padding: 6px 7px 6px 9px;
	background: rgba(240, 249, 255, 0.95);
	border-bottom: 1px solid rgba(14, 165, 233, 0.35);
	cursor: move;
	touch-action: none;
}

#QuestTracker.is-collapsed .qt-header {
	border-bottom: none;
	padding: 5px 8px;
}

.qt-header-left {
	display: flex;
	align-items: center;
	gap: 6px;
	min-width: 0;
	cursor: pointer;
}

.qt-dot {
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: #0284c7;
	box-shadow: 0 0 6px rgba(14, 165, 233, 0.42);
	flex-shrink: 0;
}

.qt-title {
	font-size: 11px;
	font-weight: 800;
	letter-spacing: 0.45px;
	color: #0369a1;
	text-transform: uppercase;
	white-space: nowrap;
}

.qt-count {
	font-size: 9.5px;
	font-weight: 700;
	padding: 0 5px;
	height: 15px;
	line-height: 15px;
	border-radius: 999px;
	background: rgba(14, 165, 233, 0.20);
	color: #0369a1;
	border: 1px solid rgba(14, 165, 233, 0.55);
}

.qt-header-actions {
	display: flex;
	align-items: center;
	gap: 4px;
	flex-shrink: 0;
}

.qt-icon-btn {
	width: 20px;
	height: 20px;
	padding: 0;
	border-radius: 6px;
	border: 1px solid rgba(14, 165, 233, 0.36);
	background: rgba(224, 242, 254, 0.92);
	color: #0c4a6e;
	display: flex;
	align-items: center;
	justify-content: center;
	cursor: pointer;
	touch-action: manipulation;
}

.qt-icon-btn:hover {
	border-color: rgba(14, 165, 233, 0.75);
	color: #082f49;
}

.qt-icon-btn svg {
	width: 11px;
	height: 11px;
	stroke: currentColor;
	fill: none;
	stroke-width: 2.3;
	stroke-linecap: round;
	stroke-linejoin: round;
	pointer-events: none;
}

/* Quest Cards List */
.qt-body {
	display: flex;
	flex-direction: column;
	gap: 5px;
	padding: 6px;
	max-height: 210px;
	overflow-y: auto;
	overflow-x: hidden;
	overscroll-behavior: contain;
	scrollbar-width: thin;
	scrollbar-color: rgba(14, 165, 233, 0.50) transparent;
}

.qt-body::-webkit-scrollbar {
	width: 4px;
}

.qt-body::-webkit-scrollbar-thumb {
	background: rgba(14, 165, 233, 0.26);
	border-radius: 999px;
}

.qt-card {
	position: relative;
	display: flex;
	flex-direction: column;
	gap: 3px;
	padding: 6px 7px 6px 9px;
	border-radius: 8px;
	border: 1px solid rgba(14, 165, 233, 0.30);
	border-left: 3px solid #0ea5e9;
	background: rgba(240, 249, 255, 0.95);
	cursor: pointer;
	touch-action: pan-y;
	transition: background 0.12s ease, border-color 0.12s ease, transform 0.08s ease;
}

.qt-card:hover {
	background: rgba(224, 242, 254, 0.98);
	border-color: rgba(14, 165, 233, 0.70);
	border-left-color: #facc15;
}

.qt-card:active {
	transform: scale(0.98);
}

.qt-card.is-complete {
	border-left-color: #22c55e;
}

.qt-card.is-navigating {
	border-color: rgba(56, 189, 248, 0.72);
	border-left-color: #38bdf8;
	background: rgba(252, 254, 255, 0.97);
}

.qt-card-top {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 5px;
}

.qt-card-title {
	flex: 1;
	min-width: 0;
	font-size: 11px;
	font-weight: 700;
	color: #0369a1;
	line-height: 1.25;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}

.qt-card-btns {
	display: flex;
	align-items: center;
	gap: 3px;
	flex-shrink: 0;
}

.qt-nav-badge {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 17px;
	height: 17px;
	border-radius: 50%;
	background: rgba(14, 165, 233, 0.18);
	border: 1px solid rgba(14, 165, 233, 0.65);
	color: #0369a1;
}

.qt-card.is-navigating .qt-nav-badge {
	background: rgba(56, 189, 248, 0.24);
	border-color: #38bdf8;
	color: #0284c7;
	animation: qtPulse 1.4s ease-in-out infinite;
}

.qt-nav-badge svg {
	width: 10px;
	height: 10px;
	fill: currentColor;
	pointer-events: none;
}

.qt-info-btn {
	width: 17px;
	height: 17px;
	padding: 0;
	border-radius: 50%;
	border: 1px solid rgba(14, 165, 233, 0.42);
	background: rgba(224, 242, 254, 0.98);
	color: #0c4a6e;
	font-size: 9.5px;
	font-weight: 800;
	line-height: 1;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	cursor: pointer;
}

.qt-info-btn:hover {
	border-color: rgba(14, 165, 233, 0.85);
	color: #082f49;
}

.qt-hunts {
	display: flex;
	flex-direction: column;
	gap: 2px;
}

.qt-hunt-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 6px;
	font-size: 10px;
	color: #0c4a6e;
	line-height: 1.25;
}

.qt-hunt-row.is-done {
	color: #047857;
}

.qt-hunt-name {
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
	min-width: 0;
}

.qt-hunt-val {
	font-weight: 700;
	font-variant-numeric: tabular-nums;
	color: #0284c7;
	flex-shrink: 0;
}

.qt-hunt-row.is-done .qt-hunt-val {
	color: #047857;
}

.qt-desc {
	font-size: 9.5px;
	line-height: 1.3;
	color: #3b6380;
	display: -webkit-box;
	-webkit-line-clamp: 2;
	-webkit-box-orient: vertical;
	overflow: hidden;
	word-break: break-word;
}

.qt-dest-tag {
	font-size: 9.5px;
	font-weight: 600;
	color: #0284c7;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}

@keyframes qtPulse {
	0%, 100% {
		box-shadow: 0 0 0 0 rgba(56, 189, 248, 0.55);
	}
	50% {
		box-shadow: 0 0 0 4px rgba(56, 189, 248, 0);
	}
}

@media (orientation: portrait) {
	:host {
		top: 152px;
		left: 8px;
	}

	#QuestTracker {
		width: 180px;
	}

	.qt-body {
		max-height: 164px;
	}
}

/* Light-Blue & White Mobile Visibility Polish */
#QuestTracker {
	width: 222px;
	border: 1.5px solid #38bdf8;
	background: linear-gradient(180deg, rgba(255, 255, 255, 0.96) 0%, rgba(232, 246, 255, 0.95) 100%);
	color: #082f49;
}
.qt-title { font-size: 12px; color: #0369a1; }
.qt-item-title, .qt-name { font-size: 12px !important; color: #082f49 !important; font-weight: 800; }
.qt-sub, .qt-meta, .qt-desc { font-size: 11px !important; color: #0c4a6e !important; }
`;

const htmlText = `
<div id="QuestTracker" class="is-empty">
	<div class="qt-header">
		<div class="qt-header-left" title="Open Quest List">
			<span class="qt-dot"></span>
			<span class="qt-title">Quests</span>
			<span class="qt-count">0</span>
		</div>
		<div class="qt-header-actions">
			<button class="qt-icon-btn qt-list-btn" type="button" title="Open Quest List">
				<svg viewBox="0 0 24 24"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><circle cx="3.5" cy="6" r="1" fill="currentColor" stroke="none"/><circle cx="3.5" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="3.5" cy="18" r="1" fill="currentColor" stroke="none"/></svg>
			</button>
			<button class="qt-icon-btn qt-collapse-btn" type="button" title="Collapse / Expand">
				<svg viewBox="0 0 24 24"><polyline points="15 18 9 12 15 6"/></svg>
			</button>
		</div>
	</div>
	<div class="qt-body"></div>
</div>
`;

const QuestTracker = new GUIComponent('QuestTracker', cssText);
QuestTracker.render = () => htmlText;
QuestTracker.mouseMode = GUIComponent.MouseMode.CROSS;
QuestTracker.needFocus = false;

const _preferences = Preferences.get(
	'QuestTracker',
	{
		x: null,
		y: null,
		collapsed: false
	},
	1.0
);

let _quests = [];
let _hiddenQuestIds = new Set();
let _visible = true;
let _activeNavQuestId = null;
let _callbacks = {
	openQuestList: null,
	openQuestDetails: null
};
let _resizeBound = false;
let _navActionTimers = [];

const NON_MAP_WORDS = new Set([
	'level', 'stage', 'floor', 'count', 'items', 'quest', 'total',
	'reward', 'minute', 'second', 'hours', 'target', 'monster', 'party'
]);

const GENERIC_NPC_WORDS = new Set([
	'him', 'her', 'them', 'someone', 'anyone', 'npc', 'person', 'people',
	'the', 'a', 'an', 'your', 'my', 'this', 'that', 'again', 'back'
]);

const NPC_TITLE_PREFIXES =
	/^(?:high\s+priest(?:ess)?|grand\s+master|guild\s+master|father|sister|brother|priest(?:ess)?|master|sir|lady|lord|captain|chief|elder|sage|wizard|knight|guard|officer|instructor|trainer|guide|npc|dr\.?|mr\.?|mrs\.?|ms\.?)\s+/i;

function clearNavActionTimers() {
	while (_navActionTimers.length) {
		clearTimeout(_navActionTimers.pop());
	}
}

function escapeHtml(str) {
	return String(str || '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function stripQuestMarkup(text) {
	if (!text) {
		return '';
	}
	return String(text)
		.replace(/<NAVI>([^<]+)<INFO>[^<]*<\/INFO><\/NAVI>/gi, '$1')
		.replace(/<ITEM>([^<]+)<INFO>\d+<\/INFO><\/ITEM>/gi, '$1')
		.replace(/\^[0-9A-Fa-f]{6}/g, '')
		.replace(/<[^>]+>/g, '')
		.replace(/[ \t]+/g, ' ')
		.trim();
}

function getCurrentMapName() {
	return String((MapRenderer && MapRenderer.currentMap) || '')
		.replace(/\.(gat|rsw)$/i, '')
		.toLowerCase();
}

function getNavigationInstance() {
	if (!Navigation) {
		return null;
	}
	return typeof Navigation.getUI === 'function' ? Navigation.getUI() || Navigation : Navigation;
}

function isNavigationAlreadyWalking(nav) {
	if (Session.autoWalk) {
		return true;
	}
	if (!nav) {
		return false;
	}
	if (nav.isAutoWalking || nav.autoWalking || nav.walking || nav._autoWalkTimer || nav.autoWalkTimer) {
		return true;
	}
	const navRoot = typeof nav.getRoot === 'function' ? nav.getRoot() : nav._shadow || nav._host;
	if (navRoot) {
		const activeStopBtn = Array.from(navRoot.querySelectorAll('button, [role="button"], .btn')).find(el => {
			if (!el || el.offsetParent === null) {
				return false;
			}
			const txt = (el.textContent || '').trim();
			const title = (el.getAttribute('title') || '').trim();
			return (
				/\bstop\b/i.test(txt) ||
				/\bstop\s*auto/i.test(title) ||
				el.classList.contains('is-walking') ||
				(el.classList.contains('active') && /auto[\s-]?walk/i.test(`${txt} ${title} ${el.className}`))
			);
		});
		if (activeStopBtn) {
			return true;
		}
	}
	return false;
}

function findButtonByPattern(root, selector, textRegex) {
	if (!root) {
		return null;
	}
	const bySel = selector ? root.querySelector(selector) : null;
	if (bySel && !bySel.disabled && bySel.offsetParent !== null) {
		return bySel;
	}
	const candidates = root.querySelectorAll('button, [role="button"], .btn, input[type="button"], a');
	for (let i = 0; i < candidates.length; i++) {
		const el = candidates[i];
		if (!el || el.disabled || el.offsetParent === null) {
			continue;
		}
		const txt = (el.textContent || el.value || '').trim();
		const title = (el.getAttribute('title') || el.getAttribute('aria-label') || '').trim();
		if (textRegex.test(txt) || textRegex.test(title)) {
			return el;
		}
	}
	return null;
}

function clickElementSmart(el, fallbackMouseDown = false) {
	if (!el) {
		return false;
	}
	if (fallbackMouseDown) {
		el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
		el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }));
	}
	el.click();
	return true;
}

function ensureNavigationMounted(showWindow = true) {
	const nav = getNavigationInstance();
	if (!nav) {
		return null;
	}
	if (!nav._host || !nav._host.isConnected) {
		if (typeof nav.prepare === 'function') {
			nav.prepare();
		}
		if (typeof nav.append === 'function') {
			nav.append();
		}
	}
	if (showWindow) {
		if (nav.ui && typeof nav.ui.show === 'function') {
			nav.ui.show();
		} else if (typeof nav.show === 'function') {
			nav.show();
		} else if (nav._host) {
			nav._host.style.display = 'block';
		}
	}
	return nav;
}

function sendDirectWalkTo(tx, ty) {
	const player = Session.Entity;
	if (!player) {
		return false;
	}
	const px = Math.round(player.position[0]);
	const py = Math.round(player.position[1]);
	const x = Math.round(tx);
	const y = Math.round(ty);
	if (Math.hypot(x - px, y - py) <= 2) {
		return true;
	}

	let destX = x;
	let destY = y;
	const out = [];
	const count = PathFinding.search(px, py, x, y, 2, out);
	if (count >= 2) {
		const stepIdx = Math.min(count - 1, 10);
		destX = out[stepIdx * 2 + 0];
		destY = out[stepIdx * 2 + 1];
	}

	const pkt =
		PACKETVER.value >= 20180307 && PACKET.CZ.REQUEST_MOVE2
			? new PACKET.CZ.REQUEST_MOVE2()
			: new PACKET.CZ.REQUEST_MOVE();
	pkt.dest[0] = destX;
	pkt.dest[1] = destY;
	Network.sendPacket(pkt);
	return true;
}

function findMatchingEntityOnCurrentMap(query, kind) {
	const player = Session.Entity;
	if (!player || !query) {
		return null;
	}
	const qLower = query.toLowerCase();
	const stripped = query.replace(NPC_TITLE_PREFIXES, '').trim().toLowerCase();
	const Ctor = player.constructor;
	const wantType = kind === 'mob' ? Ctor.TYPE_MOB : Ctor.TYPE_NPC;

	let best = null;
	let bestDist = Infinity;

	EntityManager.forEach(entity => {
		if (!entity || entity === player || entity.objecttype !== wantType) {
			return;
		}
		const name = String((entity.display && entity.display.name) || '').toLowerCase();
		if (!name || (!name.includes(qLower) && (!stripped || !name.includes(stripped)))) {
			return;
		}
		const d = Math.hypot(entity.position[0] - player.position[0], entity.position[1] - player.position[1]);
		if (d < bestDist) {
			bestDist = d;
			best = entity;
		}
	});

	return best;
}

function parseNaviInfoString(naviInfo) {
	if (!naviInfo) {
		return null;
	}
	const parts = String(naviInfo).split(',');
	if (parts.length < 3) {
		return null;
	}
	const map = parts[0].trim().replace(/\.(gat|rsw)$/i, '').toLowerCase();
	const x = parseInt(parts[1], 10);
	const y = parseInt(parts[2], 10);
	if (!map || !Number.isFinite(x) || !Number.isFinite(y)) {
		return null;
	}
	return { map, x, y };
}

function extractNpcNameFromText(text) {
	if (!text) {
		return '';
	}

	// Split strictly on sentence/line boundaries so names never bleed into the next sentence
	const segments = stripQuestMarkup(text)
		.split(/[\r\n.!?;]+/)
		.map(s => s.trim())
		.filter(Boolean);

	const patterns = [
		/(?:talk|speak|return|report|go back|head back|check in)\s+(?:to|with)\s+(?:the\s+)?([A-Z0-9][A-Za-z0-9'’\- ]{1,36})/i,
		/(?:meet|find|visit|ask|locate|contact)\s+(?:with\s+)?(?:the\s+)?([A-Z0-9][A-Za-z0-9'’\- ]{1,36})/i,
		/(?:deliver|give|bring|hand)\s+.{1,30}?\s+to\s+(?:the\s+)?([A-Z0-9][A-Za-z0-9'’\- ]{1,36})/i
	];

	for (let s = 0; s < segments.length; s++) {
		const seg = segments[s];
		for (let i = 0; i < patterns.length; i++) {
			const m = seg.match(patterns[i]);
			if (!m || !m[1]) {
				continue;
			}
			let candidate = m[1]
				.split(
					/\s+(?:in|at|near|inside|outside|on|from|for|to|and|who|about|located|standing|around|you|he|she|they)\b/i
				)[0]
				.replace(/[,()\[\]"':]+$/g, '')
				.trim();

			const words = candidate.split(/\s+/);
			if (words.length > 4) {
				candidate = words.slice(0, 4).join(' ');
			}

			if (candidate.length >= 3 && !GENERIC_NPC_WORDS.has(candidate.toLowerCase())) {
				return candidate;
			}
		}
	}
	return '';
}

/**
 * Extract the best navigation target from a quest object:
 * 1) Official <NAVI>Name<INFO>map,x,y,...</INFO></NAVI> tag (from quest or DB)
 * 2) Plain-text map coordinates (e.g. "prt_church 184, 41")
 * 3) First unfinished hunting monster name
 * 4) Talk-to-NPC / Visit NPC name (checked in summary first, then description)
 */
function extractQuestNavTarget(quest) {
	if (!quest) {
		return null;
	}

	let dbSummary = '';
	let dbDesc = '';
	if (typeof DB.getQuestInfo === 'function' && quest.questID) {
		try {
			const info = DB.getQuestInfo(quest.questID);
			if (info) {
				dbSummary = info.Summary || '';
				dbDesc = info.Description || '';
			}
		} catch (_e) {}
	}

	const combined = `${quest.summary || ''}\n${quest.description || ''}\n${dbSummary}\n${dbDesc}`;

	// 1. Official <NAVI> tag
	const naviMatch = combined.match(/<NAVI>([^<]+)<INFO>([^<]+)<\/INFO><\/NAVI>/i);
	if (naviMatch) {
		const naviInfo = naviMatch[2].trim();
		const parsed = parseNaviInfoString(naviInfo);
		return {
			kind: 'navi',
			displayName: stripQuestMarkup(naviMatch[1]) || stripQuestMarkup(quest.title),
			naviInfo,
			map: parsed ? parsed.map : '',
			x: parsed ? parsed.x : 0,
			y: parsed ? parsed.y : 0
		};
	}

	// 2. Plain coordinates in summary/description
	const clean = stripQuestMarkup(combined);
	const coordRegex = /\b([a-z][a-z0-9_]{2,15})\s*(?:,|\s*\(|\s+)\s*(\d{1,3})\s*,\s*(\d{1,3})\)?/gi;
	let m;
	while ((m = coordRegex.exec(clean)) !== null) {
		const mapName = m[1].toLowerCase();
		const x = parseInt(m[2], 10);
		const y = parseInt(m[3], 10);
		if (!NON_MAP_WORDS.has(mapName) && x > 0 && x < 512 && y > 0 && y < 512) {
			return {
				kind: 'navi',
				displayName: `${mapName} (${x}, ${y})`,
				naviInfo: `${mapName},${x},${y},0,000,0`,
				map: mapName,
				x,
				y
			};
		}
	}

	// 3. Unfinished hunting target (prioritize hunting while kills remain)
	let finishedHuntPick = null;
	if (quest.hunt_list && typeof quest.hunt_list === 'object') {
		const entries = Object.values(quest.hunt_list);
		const unfinished = entries.find(h => h && (Number(h.huntCount) || 0) < (Number(h.maxCount) || 0));
		if (unfinished && unfinished.mobName) {
			const mobName = stripQuestMarkup(unfinished.mobName);
			return {
				kind: 'mob',
				displayName: mobName,
				query: mobName
			};
		}
		finishedHuntPick = entries[0] || null;
	}

	// 4. Exact Quest ID lookup from Pre-Renewal QuestNaviDB (covers Talk-to-NPC & finished hunt turn-ins)
	const npcNameFromText =
		extractNpcNameFromText(quest.summary) ||
		extractNpcNameFromText(dbSummary) ||
		extractNpcNameFromText(quest.description) ||
		extractNpcNameFromText(dbDesc);

	const dbHit = resolveQuestNavi(quest.questID, npcNameFromText);
	if (dbHit && dbHit.map && dbHit.x > 0 && dbHit.y > 0) {
		return {
			kind: 'navi',
			displayName: npcNameFromText || dbHit.name || stripQuestMarkup(quest.title),
			naviInfo: `${dbHit.map},${dbHit.x},${dbHit.y},0,000,0`,
			map: dbHit.map,
			x: dbHit.x,
			y: dbHit.y
		};
	}

	// 5. Talk-to-NPC / Visit quest text-search fallback
	if (npcNameFromText) {
		return {
			kind: 'npc',
			displayName: npcNameFromText,
			query: npcNameFromText
		};
	}

	// 6. Finished hunting mob fallback if no turn-in NPC was found
	if (finishedHuntPick && finishedHuntPick.mobName) {
		const mobName = stripQuestMarkup(finishedHuntPick.mobName);
		return {
			kind: 'mob',
			displayName: mobName,
			query: mobName
		};
	}

	return null;
}

/**
 * Click Navigation's Find / Auto-Walk button or invoke its walk method.
 */
function triggerNavigationFindAndWalk(nav, fallbackSameMapCoords = null) {
	if (!nav) {
		return;
	}

	const getNavRoot = () => (typeof nav.getRoot === 'function' ? nav.getRoot() : nav._shadow || nav._host);

	const clickFindIfPresent = () => {
		const navRoot = getNavRoot();
		const findBtn = findButtonByPattern(
			navRoot,
			'button.find:not([disabled]), .btn-find:not([disabled]), .find-btn:not([disabled]), #find:not([disabled])',
			/^find$/i
		);
		if (findBtn) {
			clickElementSmart(findBtn, false);
			return true;
		}
		return false;
	};

	const tryStartAutoWalk = (useMouseFallback = false) => {
		if (isNavigationAlreadyWalking(nav)) {
			return true;
		}

		// 1. Direct Auto-Walk methods if exposed on Navigation
		const methods = ['startAutoWalk', 'beginAutoWalk', 'autoWalkToTarget', 'walkToDestination'];
		for (let i = 0; i < methods.length; i++) {
			if (typeof nav[methods[i]] === 'function') {
				try {
					nav[methods[i]]();
					if (isNavigationAlreadyWalking(nav)) {
						return true;
					}
				} catch (_e) {}
			}
		}

		// 2. Click the dedicated Auto-Walk button (strictly excluding "Find" and "Stop")
		const navRoot = getNavRoot();
		const autoBtn = findButtonByPattern(
			navRoot,
			'button.autowalk:not([disabled]):not(.active), button.btn-autowalk:not([disabled]):not(.active), button.auto-walk:not([disabled]):not(.active), .autowalk-btn:not([disabled]):not(.active), [data-action="autowalk"]:not([disabled])',
			/^(start\s+)?auto[\s-]?walk$/i
		);
		if (autoBtn && !/\bstop\b/i.test(autoBtn.textContent || '')) {
			clickElementSmart(autoBtn, useMouseFallback);
			return true;
		}

		return false;
	};

	// Step 1: Plot route with Find
	_navActionTimers.push(
		setTimeout(() => {
			clickFindIfPresent();
		}, 120)
	);

	// Step 2: Trigger Auto-Walk once the route & Auto-Walk button are ready
	const retryDelays = [320, 620, 980, 1400];
	retryDelays.forEach((delay, idx) => {
		_navActionTimers.push(
			setTimeout(() => {
				if (isNavigationAlreadyWalking(nav)) {
					return;
				}
				const triggered = tryStartAutoWalk(idx >= 2);
				if (
					idx === retryDelays.length - 1 &&
					!triggered &&
					!isNavigationAlreadyWalking(nav) &&
					fallbackSameMapCoords &&
					fallbackSameMapCoords.map === getCurrentMapName()
				) {
					sendDirectWalkTo(fallbackSameMapCoords.x, fallbackSameMapCoords.y);
				}
			}, delay)
		);
	});
}

function setNavigationDropdown(navRoot, filterKey) {
	const select = navRoot && navRoot.querySelector('select');
	if (!select || !select.options || !select.options.length) {
		return;
	}
	const want = String(filterKey || 'all').toLowerCase();
	const opts = Array.from(select.options);
	const match = opts.find(o => {
		const v = String(o.value || '').toLowerCase();
		const t = String(o.textContent || '').trim().toLowerCase();
		if (want === 'mob') {
			return v.includes('mob') || v.includes('mon') || t.includes('mob') || t.includes('mon');
		}
		if (want === 'npc') {
			return v.includes('npc') || t.includes('npc');
		}
		return v === 'all' || t === 'all' || v === '' || v === '0';
	});
	if (match && select.value !== match.value) {
		select.value = match.value;
		select.dispatchEvent(new Event('change', { bubbles: true }));
	}
}

function findNavigationResultRows(navRoot) {
	if (!navRoot) {
		return [];
	}
	const candidates = Array.from(
		navRoot.querySelectorAll(
			'.search-result li, .search-results li, .result-list li, .result-item, .navi-item, .list-item, .search-list li, .results li, .result-row, tbody tr, ul li'
		)
	);
	return candidates.filter(el => {
		if (!el || el.offsetParent === null) {
			return false;
		}
		if (el.closest('.tabs, .tab-bar, nav, .titlebar, .header')) {
			return false;
		}
		const txt = (el.textContent || '').trim();
		if (!txt || /^no results?\b/i.test(txt) || /^search result\[/i.test(txt)) {
			return false;
		}
		return true;
	});
}

function buildSearchAttempts(query, kind) {
	const base = String(query || '').trim();
	if (!base) {
		return [];
	}
	const primaryFilter = kind === 'mob' ? 'mob' : 'npc';
	const attempts = [{ query: base, filter: primaryFilter }];

	const stripped = base.replace(NPC_TITLE_PREFIXES, '').trim();
	if (stripped && stripped.toLowerCase() !== base.toLowerCase() && stripped.length >= 3) {
		attempts.push({ query: stripped, filter: primaryFilter });
	}

	attempts.push({ query: base, filter: 'all' });
	if (stripped && stripped.toLowerCase() !== base.toLowerCase() && stripped.length >= 3) {
		attempts.push({ query: stripped, filter: 'all' });
	}
	return attempts;
}

/**
 * Search Navigation UI for an NPC or Monster (with automatic title-stripped fallback),
 * select the best match, and click Find / Auto-Walk.
 */
function searchAndMoveViaNavigation(nav, query, kind) {
	if (!nav || !query) {
		return;
	}

	const navRoot = typeof nav.getRoot === 'function' ? nav.getRoot() : nav._shadow || nav._host;
	if (!navRoot) {
		return;
	}

	const input = navRoot.querySelector(
		'input[type="search"], input[type="text"], input.search-input, .search input, #search input, input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"])'
	);
	if (!input) {
		return;
	}

	const searchBtn =
		navRoot.querySelector(
			'.search-btn, .btn-search, button.search, .search button, button[type="submit"], #search-btn'
		) ||
		(input.nextElementSibling &&
		['BUTTON', 'DIV', 'SPAN', 'INPUT'].includes(input.nextElementSibling.tagName)
			? input.nextElementSibling
			: null);

	const attempts = buildSearchAttempts(query, kind);

	const runAttempt = idx => {
		if (idx >= attempts.length) {
			return;
		}
		const { query: qText, filter } = attempts[idx];

		setNavigationDropdown(navRoot, filter);

		input.value = qText;
		input.dispatchEvent(new Event('input', { bubbles: true }));
		input.dispatchEvent(new Event('change', { bubbles: true }));

		if (searchBtn) {
			searchBtn.click();
		} else {
			input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
			input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
		}

		_navActionTimers.push(
			setTimeout(() => {
				const rows = findNavigationResultRows(navRoot);
				if (!rows.length) {
					// Retry with stripped title (e.g. "Rubalkabara") or "all" filter
					runAttempt(idx + 1);
					return;
				}

				const qLower = qText.toLowerCase();
				const bestRow =
					rows.find(el => (el.textContent || '').toLowerCase().includes(qLower)) || rows[0];

				bestRow.click();
				bestRow.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));

				const rowGoBtn = bestRow.querySelector('button');
				if (rowGoBtn) {
					rowGoBtn.click();
				}

				triggerNavigationFindAndWalk(nav, null);
			}, 260)
		);
	};

	runAttempt(0);
}

function navigateToQuest(quest) {
	if (!quest) {
		return;
	}

	clearNavActionTimers();
	const target = extractQuestNavTarget(quest);

	// 1. Direct map + coordinates (<NAVI>, parsed coords, or QuestNaviDB lookup)
	if (target && target.kind === 'navi') {
		const nav = ensureNavigationMounted(true);
		const runSlashNavi = () => {
			if (!target.map || !target.x || !target.y) {
				return;
			}
			const cmd = `navi ${target.map} ${target.x} ${target.y}`;
			try {
				if (typeof Commands === 'function') {
					Commands.call(ChatBox, cmd);
				} else if (Commands && typeof Commands.processCommand === 'function') {
					Commands.processCommand.call(ChatBox, cmd);
				}
			} catch (_e) {}
		};

		if (nav) {
			nav.uid = target.naviInfo;
			if (typeof nav.setNaviInfo === 'function') {
				nav.setNaviInfo(target.naviInfo, target.displayName);
			} else {
				runSlashNavi();
			}
			// Fallback: if setNaviInfo did not plot/enable Auto-Walk, dispatch /navi <map> <x> <y> directly
			_navActionTimers.push(
				setTimeout(() => {
					if (!isNavigationAlreadyWalking(nav)) {
						const navRoot = typeof nav.getRoot === 'function' ? nav.getRoot() : nav._shadow || nav._host;
						const autoBtn = findButtonByPattern(
							navRoot,
							'button.autowalk:not([disabled]), button.btn-autowalk:not([disabled]), button.auto-walk:not([disabled]), .autowalk-btn:not([disabled]), [data-action="autowalk"]:not([disabled])',
							/^(start\s+)?auto[\s-]?walk$/i
						);
						if (!autoBtn) {
							runSlashNavi();
						}
					}
				}, 420)
			);
			triggerNavigationFindAndWalk(nav, { map: target.map, x: target.x, y: target.y });
		} else if (target.map === getCurrentMapName()) {
			sendDirectWalkTo(target.x, target.y);
		} else {
			runSlashNavi();
		}
		_activeNavQuestId = quest.questID;
		renderTracker();
		return;
	}

	// 2. NPC or Monster target: first check if already on the current map
	if (target && (target.kind === 'npc' || target.kind === 'mob')) {
		const onMapEntity = findMatchingEntityOnCurrentMap(target.query, target.kind);
		if (onMapEntity) {
			const curMap = getCurrentMapName();
			const tx = Math.round(onMapEntity.position[0]);
			const ty = Math.round(onMapEntity.position[1]);
			const naviInfo = `${curMap},${tx},${ty},0,000,0`;
			const nav = ensureNavigationMounted(false);
			if (nav && typeof nav.setNaviInfo === 'function') {
				nav.uid = naviInfo;
				nav.setNaviInfo(naviInfo, target.displayName);
				triggerNavigationFindAndWalk(nav, { map: curMap, x: tx, y: ty });
			} else {
				sendDirectWalkTo(tx, ty);
			}
			_activeNavQuestId = quest.questID;
			renderTracker();
			return;
		}

		// Otherwise open Navigation, search for the NPC/Mob, pick best match, and click Find
		const nav = ensureNavigationMounted(true);
		if (nav) {
			searchAndMoveViaNavigation(nav, target.query, target.kind);
			_activeNavQuestId = quest.questID;
			renderTracker();
			return;
		}
	}

	// 3. Fallback: open full quest details if no location/NPC/monster exists
	if (_callbacks.openQuestDetails) {
		_callbacks.openQuestDetails(quest);
	}
}

function clampHostToViewport() {
	if (!QuestTracker._host) {
		return;
	}
	if (_preferences.x === null || _preferences.y === null) {
		QuestTracker._host.style.left = '';
		QuestTracker._host.style.top = '';
		return;
	}
	const rect = QuestTracker._host.getBoundingClientRect();
	const w = rect.width || 204;
	const h = rect.height || 120;
	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;
	const x = Math.min(Math.max(4, _preferences.x), Math.max(4, viewW - w - 4));
	const y = Math.min(Math.max(4, _preferences.y), Math.max(4, viewH - h - 4));
	QuestTracker._host.style.left = `${x}px`;
	QuestTracker._host.style.top = `${y}px`;
}

function applyCollapseState() {
	const root = QuestTracker.getRoot();
	if (!root) {
		return;
	}
	const wrap = root.querySelector('#QuestTracker');
	const btn = root.querySelector('.qt-collapse-btn');
	const collapsed = !!_preferences.collapsed;

	if (wrap) {
		wrap.classList.toggle('is-collapsed', collapsed);
	}
	if (btn) {
		btn.innerHTML = collapsed
			? '<svg viewBox="0 0 24 24"><polyline points="9 18 15 12 9 6"/></svg>'
			: '<svg viewBox="0 0 24 24"><polyline points="15 18 9 12 15 6"/></svg>';
	}
}

function renderTracker() {
	const root = QuestTracker.getRoot();
	if (!root) {
		return;
	}

	const wrap = root.querySelector('#QuestTracker');
	const body = root.querySelector('.qt-body');
	const countEl = root.querySelector('.qt-count');
	if (!wrap || !body) {
		return;
	}

	const nowSec = Date.now() / 1000;
	const activeQuests = _quests.filter(
		q =>
			q &&
			q.active !== 0 &&
			q.active !== false &&
			!(q.end_time > 0 && q.end_time > nowSec) &&
			!_hiddenQuestIds.has(Number(q.questID))
	);

	if (countEl) {
		countEl.textContent = String(activeQuests.length);
	}

	wrap.classList.toggle('is-hidden', !_visible);

	if (activeQuests.length === 0) {
		wrap.classList.add('is-empty');
		body.innerHTML = '';
		return;
	}

	wrap.classList.remove('is-empty');
	applyCollapseState();
	body.innerHTML = '';

	activeQuests.forEach(quest => {
		const navTarget = extractQuestNavTarget(quest);
		const hunts =
			quest.hunt_list && typeof quest.hunt_list === 'object'
				? Object.values(quest.hunt_list).filter(Boolean)
				: [];
		const allHuntsDone =
			hunts.length > 0 && hunts.every(h => (Number(h.huntCount) || 0) >= (Number(h.maxCount) || 1));

		const card = document.createElement('div');
		card.className =
			'qt-card' +
			(allHuntsDone ? ' is-complete' : '') +
			(_activeNavQuestId === quest.questID ? ' is-navigating' : '');
		card.dataset.questId = String(quest.questID);

		const titleText = stripQuestMarkup(quest.title) || `Quest #${quest.questID}`;
		let detailsHtml = '';

		if (hunts.length > 0) {
			detailsHtml += '<div class="qt-hunts">';
			hunts.slice(0, 3).forEach(h => {
				const cur = Number(h.huntCount) || 0;
				const max = Number(h.maxCount) || 0;
				const done = max > 0 && cur >= max;
				const mName = stripQuestMarkup(h.mobName) || 'Target';
				detailsHtml +=
					`<div class="qt-hunt-row${done ? ' is-done' : ''}">` +
					`<span class="qt-hunt-name">${escapeHtml(mName)}</span>` +
					`<span class="qt-hunt-val">${cur}/${max}</span>` +
					`</div>`;
			});
			detailsHtml += '</div>';
		} else {
			const preview = stripQuestMarkup(quest.summary || quest.description);
			if (preview) {
				detailsHtml += `<div class="qt-desc">${escapeHtml(preview)}</div>`;
			}
		}

		if (navTarget && navTarget.displayName) {
			detailsHtml += `<div class="qt-dest-tag">▸ Move: ${escapeHtml(navTarget.displayName)}</div>`;
		}

		const navBadgeHtml = navTarget
			? `<span class="qt-nav-badge" title="Tap to Move to Quest">` +
				`<svg viewBox="0 0 24 24"><polygon points="3 11 22 2 13 21 11 13 3 11"/></svg>` +
				`</span>`
			: '';

		card.innerHTML =
			`<div class="qt-card-top">` +
			`<span class="qt-card-title" title="${escapeHtml(titleText)}">${escapeHtml(titleText)}</span>` +
			`<div class="qt-card-btns">` +
			navBadgeHtml +
			`<button class="qt-info-btn" type="button" title="Quest Details">i</button>` +
			`</div>` +
			`</div>` +
			detailsHtml;

		const infoBtn = card.querySelector('.qt-info-btn');
		if (infoBtn) {
			const onInfo = e => {
				e.preventDefault();
				e.stopPropagation();
				if (_callbacks.openQuestDetails) {
					_callbacks.openQuestDetails(quest);
				}
			};
			infoBtn.addEventListener('click', onInfo);
			infoBtn.addEventListener('touchend', onInfo, { passive: false });
		}

		let downX = 0;
		let downY = 0;
		let lastTouchNavAt = 0;

		card.addEventListener(
			'touchstart',
			e => {
				if (e.touches && e.touches.length === 1) {
					downX = e.touches[0].clientX;
					downY = e.touches[0].clientY;
				}
				e.stopPropagation();
			},
			{ passive: true }
		);

		card.addEventListener(
			'touchend',
			e => {
				if (e.target.closest('.qt-info-btn')) {
					return;
				}
				const pt = e.changedTouches && e.changedTouches[0];
				if (!pt || Math.hypot(pt.clientX - downX, pt.clientY - downY) > 10) {
					return;
				}
				e.preventDefault();
				e.stopPropagation();
				lastTouchNavAt = Date.now();
				navigateToQuest(quest);
			},
			{ passive: false }
		);

		card.addEventListener('click', e => {
			if (e.target.closest('.qt-info-btn')) {
				return;
			}
			e.stopPropagation();
			if (Date.now() - lastTouchNavAt < 450) {
				return;
			}
			navigateToQuest(quest);
		});

		body.appendChild(card);
	});
}

function setupDragging(root) {
	const header = root.querySelector('.qt-header');
	if (!header) {
		return;
	}

	let dragging = false;
	let moved = false;
	let startX = 0;
	let startY = 0;
	let origLeft = 0;
	let origTop = 0;

	const onStart = e => {
		if (e.target.closest('button')) {
			return;
		}
		const pt = e.touches ? e.touches[0] : e;
		if (!pt || !QuestTracker._host) {
			return;
		}
		const rect = QuestTracker._host.getBoundingClientRect();
		dragging = true;
		moved = false;
		startX = pt.clientX;
		startY = pt.clientY;
		origLeft = rect.left;
		origTop = rect.top;
		e.stopPropagation();

		document.addEventListener('mousemove', onMove);
		document.addEventListener('mouseup', onEnd);
		document.addEventListener('touchmove', onMove, { passive: false });
		document.addEventListener('touchend', onEnd);
		document.addEventListener('touchcancel', onEnd);
	};

	const onMove = e => {
		if (!dragging || !QuestTracker._host) {
			return;
		}
		const pt = e.touches ? e.touches[0] : e;
		const dx = pt.clientX - startX;
		const dy = pt.clientY - startY;
		if (!moved && Math.hypot(dx, dy) < 6) {
			return;
		}
		moved = true;
		e.preventDefault();

		const rect = QuestTracker._host.getBoundingClientRect();
		const viewW = Renderer.width || window.innerWidth;
		const viewH = Renderer.height || window.innerHeight;
		const nextX = Math.min(Math.max(4, origLeft + dx), Math.max(4, viewW - rect.width - 4));
		const nextY = Math.min(Math.max(4, origTop + dy), Math.max(4, viewH - rect.height - 4));

		QuestTracker._host.style.left = `${nextX}px`;
		QuestTracker._host.style.top = `${nextY}px`;
		_preferences.x = Math.round(nextX);
		_preferences.y = Math.round(nextY);
	};

	const onEnd = () => {
		if (!dragging) {
			return;
		}
		dragging = false;
		if (moved) {
			_preferences.save();
		}
		document.removeEventListener('mousemove', onMove);
		document.removeEventListener('mouseup', onEnd);
		document.removeEventListener('touchmove', onMove);
		document.removeEventListener('touchend', onEnd);
		document.removeEventListener('touchcancel', onEnd);
	};

	header.addEventListener('mousedown', onStart);
	header.addEventListener('touchstart', onStart, { passive: true });
}

QuestTracker.init = function init() {
	const root = this.getRoot();
	const wrap = root.querySelector('#QuestTracker');

	['mousedown', 'mouseup', 'click', 'wheel'].forEach(type => {
		wrap.addEventListener(type, e => e.stopPropagation());
	});

	const collapseBtn = root.querySelector('.qt-collapse-btn');
	if (collapseBtn) {
		const toggleCollapse = e => {
			e.preventDefault();
			e.stopPropagation();
			_preferences.collapsed = !_preferences.collapsed;
			_preferences.save();
			applyCollapseState();
		};
		collapseBtn.addEventListener('click', toggleCollapse);
	}

	const openList = e => {
		e.stopPropagation();
		if (_callbacks.openQuestList) {
			_callbacks.openQuestList();
		}
	};
	root.querySelector('.qt-list-btn')?.addEventListener('click', openList);
	root.querySelector('.qt-header-left')?.addEventListener('dblclick', openList);

	setupDragging(root);

	if (!_resizeBound) {
		_resizeBound = true;
		window.addEventListener('resize', () => requestAnimationFrame(clampHostToViewport));
		window.addEventListener('orientationchange', () => requestAnimationFrame(clampHostToViewport));
	}

	applyCollapseState();
	renderTracker();
};

QuestTracker.onAppend = function onAppend() {
	clampHostToViewport();
	applyCollapseState();
	renderTracker();
};

QuestTracker.setCallbacks = function setCallbacks(callbacks) {
	_callbacks = Object.assign(_callbacks, callbacks || {});
};

QuestTracker.setHiddenIds = function setHiddenIds(ids) {
	_hiddenQuestIds = new Set((Array.isArray(ids) ? ids : []).map(Number));
	renderTracker();
};

QuestTracker.setVisible = function setVisible(visible) {
	_visible = !!visible;
	renderTracker();
};

QuestTracker.navigateToQuest = function (quest) {
	navigateToQuest(quest);
};

QuestTracker.setQuests = function setQuests(questArray) {
	_quests = Array.isArray(questArray) ? questArray : [];
	if (_quests.some(q => q && q.active !== 0 && q.active !== false)) {
		if (!this._host || !this._host.isConnected) {
			this.append();
		}
	}
	renderTracker();
};

QuestTracker.clear = function clear() {
	clearNavActionTimers();
	_quests = [];
	_activeNavQuestId = null;
	renderTracker();
};

export default UIManager.addComponent(QuestTracker);