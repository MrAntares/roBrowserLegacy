/**
 * UI/Components/MobileUI/AutoPotBar.js
 *
 * Standalone 2-Slot Auto-Potion Hotkey Bar (HP + SP) for manual fighting.
 * - Survives map warps and character switches automatically
 * - Drag from the grip OR swipe-drag anywhere on the bar (16px threshold on slots, 8px on bar)
 * - Hold any slot (450ms) — or drag from Inventory — to open the Auto-Potion menu
 * - Tap a filled slot to toggle ON / OFF
 */

import Preferences from 'Core/Preferences.js';
import Session from 'Engine/SessionStorage.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import PACKETVER from 'Network/PacketVerManager.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';
import DB from 'DB/DBManager.js';
import SafariSafeMode from 'UI/SafariSafeMode.js';

const TICK_MS = 220;
const LONG_PRESS_MS = 450;
const DRAG_THRESHOLD_PX = 8;
const SLOT_DRAG_THRESHOLD_PX = 16;

const DEFAULT_SLOTS = {
	hp: { itemId: 0, name: '', resName: '', threshold: 65, enabled: true, cooldownMs: 500 },
	sp: { itemId: 0, name: '', resName: '', threshold: 35, enabled: true, cooldownMs: 500 }
};

function cloneSlotDefaults(slot) {
	return Object.assign({}, DEFAULT_SLOTS[slot]);
}

function cloneDefaultProfile() {
	return {
		hp: cloneSlotDefaults('hp'),
		sp: cloneSlotDefaults('sp')
	};
}

const _store = Preferences.get(
	'MobileAutoPotBar',
	{
		profiles: {},
		pos: null // { left, top }
	},
	1.0
);

let _root = null;
let _hooks = null;
let _timer = null;
let _lastCharKey = '';
let _lastUseAt = { hp: 0, sp: 0 };
let _renderedIcon = { hp: '', sp: '' };
let _modalState = null; // { slot: 'hp' | 'sp', search: '' }
let _modalOpenedAt = 0;
let _wasDisconnected = false;

function getCharacterKey() {
	const name =
		(Session.Character && Session.Character.name) ||
		(Session.Entity && Session.Entity.display && Session.Entity.display.name) ||
		'';
	return String(name).trim() || 'default';
}

function getProfile() {
	if (!_store.profiles || typeof _store.profiles !== 'object') {
		_store.profiles = {};
	}
	const key = getCharacterKey();
	if (!_store.profiles[key] || typeof _store.profiles[key] !== 'object') {
		_store.profiles[key] = cloneDefaultProfile();
	}
	const prof = _store.profiles[key];
	['hp', 'sp'].forEach(slot => {
		if (!prof[slot] || typeof prof[slot] !== 'object') {
			prof[slot] = cloneSlotDefaults(slot);
		} else {
			Object.keys(DEFAULT_SLOTS[slot]).forEach(k => {
				if (prof[slot][k] === undefined || prof[slot][k] === null) {
					prof[slot][k] = DEFAULT_SLOTS[slot][k];
				}
			});
		}
	});
	return prof;
}

function saveStore() {
	_store.save();
}

function safeGetComponent(name) {
	if (!name || !UIManager || typeof UIManager.getComponent !== 'function') {
		return null;
	}
	try {
		return UIManager.getComponent(name) || null;
	} catch (_e) {
		return null;
	}
}

function getInventoryUI() {
	if (Inventory) {
		return typeof Inventory.getUI === 'function' ? Inventory.getUI() || Inventory : Inventory;
	}
	const comp = safeGetComponent('Inventory');
	if (!comp) {
		return null;
	}
	return typeof comp.getUI === 'function' ? comp.getUI() || comp : comp;
}

function getInventoryList() {
	const inv = getInventoryUI();
	if (inv && Array.isArray(inv.list) && inv.list.length > 0) {
		return inv.list;
	}
	if (Inventory && Array.isArray(Inventory.list) && Inventory.list.length > 0) {
		return Inventory.list;
	}
	if (_hooks && typeof _hooks.getInventoryEntries === 'function') {
		const fallback = _hooks.getInventoryEntries('items');
		if (Array.isArray(fallback)) {
			return fallback;
		}
	}
	return (inv && Array.isArray(inv.list) && inv.list) || [];
}

function getInventoryCountById(itid) {
	const targetId = Number(itid);
	if (!targetId) {
		return 0;
	}
	const list = getInventoryList();
	let total = 0;
	for (let i = 0; i < list.length; i++) {
		const entry = list[i];
		if (entry && Number(entry.ITID) === targetId) {
			total += entry.count !== undefined ? Number(entry.count) || 0 : 1;
		}
	}
	return total;
}

function findInventoryItemById(itid) {
	const targetId = Number(itid);
	if (!targetId) {
		return null;
	}
	const inv = getInventoryUI();
	if (inv && typeof inv.getItemById === 'function') {
		const found = inv.getItemById(targetId);
		if (found && (found.count === undefined || found.count > 0)) {
			return found;
		}
	}
	const list = getInventoryList();
	for (let i = 0; i < list.length; i++) {
		const entry = list[i];
		if (entry && Number(entry.ITID) === targetId && (entry.count === undefined || entry.count > 0)) {
			return entry;
		}
	}
	return null;
}

function useInventoryItem(itid) {
	const item = findInventoryItemById(itid);
	if (!item || item.index === undefined || item.index === null) {
		return false;
	}

	let pkt;
	if (PACKETVER.value >= 20080102 && PACKET.CZ && PACKET.CZ.USE_ITEM2) {
		pkt = new PACKET.CZ.USE_ITEM2();
	} else if (PACKET.CZ && PACKET.CZ.USE_ITEM) {
		pkt = new PACKET.CZ.USE_ITEM();
	} else {
		return false;
	}

	pkt.index = item.index;
	pkt.AID = Session.AID || (Session.Entity && Session.Entity.GID) || 0;
	Network.sendPacket(pkt);
	return true;
}

function readBasicInfoVitals() {
	const names = ['BasicInfo', 'BasicInfoV5', 'BasicInfoV4', 'BasicInfoV3', 'BasicInfoV0'];
	for (let i = 0; i < names.length; i++) {
		const comp = safeGetComponent(names[i]);
		if (!comp) {
			continue;
		}
		const ui = typeof comp.getUI === 'function' ? comp.getUI() || comp : comp;
		if (!ui) {
			continue;
		}

		let hp = typeof ui.hp === 'number' ? ui.hp : -1;
		let hpMax = typeof ui.hp_max === 'number' ? ui.hp_max : -1;
		let sp = typeof ui.sp === 'number' ? ui.sp : -1;
		let spMax = typeof ui.sp_max === 'number' ? ui.sp_max : -1;

		if (hp < 0 || hpMax <= 0 || sp < 0 || spMax <= 0) {
			const root = typeof ui.getRoot === 'function' ? ui.getRoot() : ui.ui && ui.ui[0];
			if (root && typeof root.querySelector === 'function') {
				const hpValEl = root.querySelector('.hp_value');
				const hpMaxEl = root.querySelector('.hp_max_value');
				const spValEl = root.querySelector('.sp_value');
				const spMaxEl = root.querySelector('.sp_max_value');

				if ((hp < 0 || hpMax <= 0) && hpValEl && hpMaxEl) {
					const v = parseInt(hpValEl.textContent, 10);
					const m = parseInt(hpMaxEl.textContent, 10);
					if (Number.isFinite(v) && Number.isFinite(m) && m > 0) {
						hp = v;
						hpMax = m;
					}
				}
				if ((sp < 0 || spMax <= 0) && spValEl && spMaxEl) {
					const v = parseInt(spValEl.textContent, 10);
					const m = parseInt(spMaxEl.textContent, 10);
					if (Number.isFinite(v) && Number.isFinite(m) && m > 0) {
						sp = v;
						spMax = m;
					}
				}
			}
		}

		if (hpMax > 0 || spMax > 0) {
			return { hp, hpMax, sp, spMax };
		}
	}
	return null;
}

function getPlayerVitals() {
	const life = Session.Entity && Session.Entity.life;
	let hp = life && typeof life.hp === 'number' && life.hp >= 0 ? life.hp : -1;
	let hpMax = life && typeof life.hp_max === 'number' && life.hp_max > 0 ? life.hp_max : -1;
	let sp = life && typeof life.sp === 'number' && life.sp >= 0 ? life.sp : -1;
	let spMax = life && typeof life.sp_max === 'number' && life.sp_max > 0 ? life.sp_max : -1;

	if (hp < 0 || hpMax <= 0 || sp < 0 || spMax <= 0) {
		const fallback = readBasicInfoVitals();
		if (fallback) {
			if ((hp < 0 || hpMax <= 0) && fallback.hpMax > 0) {
				hp = fallback.hp;
				hpMax = fallback.hpMax;
			}
			if ((sp < 0 || spMax <= 0) && fallback.spMax > 0) {
				sp = fallback.sp;
				spMax = fallback.spMax;
			}
		}
	}

	return {
		hp,
		hpMax,
		sp,
		spMax,
		hpPct: hpMax > 0 ? (hp * 100) / hpMax : 100,
		spPct: spMax > 0 ? (sp * 100) / spMax : 100
	};
}

function escapeHtml(str) {
	return String(str || '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function flashSlot(slotKey) {
	if (!_root) {
		return;
	}
	const el = _root.querySelector(slotKey === 'hp' ? '#autoPotHpSlot' : '#autoPotSpSlot');
	if (!el) {
		return;
	}
	el.classList.remove('is-trigger');
	void el.offsetWidth;
	el.classList.add('is-trigger');
}

function syncBarUI() {
	if (!_root) {
		return;
	}
	const prof = getProfile();

	['hp', 'sp'].forEach(slotKey => {
		const cfg = prof[slotKey];
		const btn = _root.querySelector(slotKey === 'hp' ? '#autoPotHpSlot' : '#autoPotSpSlot');
		if (!btn) {
			return;
		}
		const iconEl = btn.querySelector('.apSlotIcon');
		const plusEl = btn.querySelector('.apSlotPlus');
		const pctEl = btn.querySelector('.apSlotPct');
		const countEl = btn.querySelector('.apSlotCount');

		const hasItem = Number(cfg.itemId) > 0;
		const stock = hasItem ? getInventoryCountById(cfg.itemId) : 0;

		btn.classList.toggle('is-empty', !hasItem);
		btn.classList.toggle('is-active', hasItem && !!cfg.enabled && stock > 0);
		btn.classList.toggle('is-paused', hasItem && !cfg.enabled);
		btn.classList.toggle('is-out', hasItem && stock <= 0);

		btn.title = hasItem
			? `${slotKey.toUpperCase()} Auto-Pot: ${cfg.name} (< ${cfg.threshold}%) · Tap to Turn ${cfg.enabled ? 'OFF' : 'ON'} · Hold to Edit · Drag to Move`
			: `Hold to assign ${slotKey.toUpperCase()} Auto-Potion · Drag to Move`;

		if (plusEl) {
			plusEl.style.display = hasItem ? 'none' : 'flex';
		}

		if (pctEl) {
			pctEl.textContent = hasItem ? (cfg.enabled ? `${cfg.threshold}%` : 'OFF') : '';
			pctEl.style.display = hasItem ? '' : 'none';
		}

		if (countEl) {
			countEl.textContent = hasItem ? `${stock}` : '';
			countEl.style.display = hasItem ? '' : 'none';
		}

		if (iconEl) {
			if (!hasItem) {
				iconEl.style.backgroundImage = '';
				_renderedIcon[slotKey] = '';
			} else {
				const iconKey = `${cfg.itemId}:${cfg.resName || ''}`;
				if (_renderedIcon[slotKey] !== iconKey) {
					_renderedIcon[slotKey] = iconKey;
					iconEl.style.backgroundImage = '';
					let resName = cfg.resName;
					if (!resName) {
						const info = DB.getItemInfo(cfg.itemId);
						resName = (info && info.identifiedResourceName) || '';
						if (resName) {
							cfg.resName = resName;
						}
					}
					if (resName && _hooks && typeof _hooks.loadPickerIcon === 'function') {
						_hooks.loadPickerIcon(resName, iconEl);
					}
				}
			}
		}
	});
}

function tick() {
	const bar = _root && _root.querySelector('#autoPotBar');
	if (!bar || !bar.isConnected || !Session.Entity || !Session.Entity.position) {
		_wasDisconnected = true;
		return;
	}

	if (_wasDisconnected) {
		_wasDisconnected = false;
		_renderedIcon.hp = '';
		_renderedIcon.sp = '';
		applySavedPosition(bar);
	}

	const curCharKey = getCharacterKey();
	if (curCharKey !== _lastCharKey) {
		_lastCharKey = curCharKey;
		_renderedIcon.hp = '';
		_renderedIcon.sp = '';
	}

	syncBarUI();

	const player = Session.Entity;
	if (player.ACTION && player.action === player.ACTION.DIE) {
		return;
	}

	const prof = getProfile();
	const now = Date.now();
	const { hp, hpMax, spMax, hpPct, spPct } = getPlayerVitals();

	// HP Auto-Pot (skip if dead at 0 HP)
	const hpCfg = prof.hp;
	if (
		hpCfg.itemId > 0 &&
		hpCfg.enabled &&
		hpMax > 0 &&
		hp > 0 &&
		hpPct <= (Number(hpCfg.threshold) || 65) &&
		now - _lastUseAt.hp >= Math.max(250, Number(hpCfg.cooldownMs) || 500)
	) {
		if (useInventoryItem(hpCfg.itemId)) {
			_lastUseAt.hp = now;
			flashSlot('hp');
		}
	}

	// SP Auto-Pot
	const spCfg = prof.sp;
	if (
		spCfg.itemId > 0 &&
		spCfg.enabled &&
		spMax > 0 &&
		spPct <= (Number(spCfg.threshold) || 35) &&
		now - _lastUseAt.sp >= Math.max(250, Number(spCfg.cooldownMs) || 500)
	) {
		if (useInventoryItem(spCfg.itemId)) {
			_lastUseAt.sp = now;
			flashSlot('sp');
		}
	}
}

/* =========================================================================
 * Potion Picker & Threshold Modal
 * ========================================================================= */

function getSortedConsumables(slotKey, query) {
	const raw = _hooks && typeof _hooks.getInventoryEntries === 'function' ? _hooks.getInventoryEntries('items') : [];
	const q = String(query || '').trim().toLowerCase();

	const list = raw.filter(it => !q || String(it.name || '').toLowerCase().includes(q));

	const score = name => {
		const n = String(name || '').toLowerCase();
		const isSp = /blue|sp\b|grape|strawberry|mana|lemon|ygg|royal|honey|berry|seed/i.test(n);
		const isHp = /red|orange|yellow|white|mastela|meat|fish|slim|condensed|ygg|royal|honey|berry|seed/i.test(n);
		if (slotKey === 'sp') {
			return isSp ? 0 : 1;
		}
		return isHp ? 0 : 1;
	};

	return list.sort((a, b) => score(a.name) - score(b.name) || a.name.localeCompare(b.name));
}

function assignSlotItem(slotKey, itemId, name, resName) {
	const prof = getProfile();
	const cfg = prof[slotKey];
	cfg.itemId = Number(itemId) || 0;
	cfg.name = String(name || '').trim() || `Item #${cfg.itemId}`;
	cfg.resName = String(resName || '').trim();
	cfg.enabled = true;
	_renderedIcon[slotKey] = '';
	saveStore();
	syncBarUI();
}

function clearSlot(slotKey) {
	const prof = getProfile();
	const cfg = prof[slotKey];
	cfg.itemId = 0;
	cfg.name = '';
	cfg.resName = '';
	cfg.enabled = true;
	_renderedIcon[slotKey] = '';
	saveStore();
	syncBarUI();
}

function renderModal() {
	if (!_root || !_modalState) {
		return;
	}
	const overlay = _root.querySelector('#autoPotOverlay');
	if (!overlay) {
		return;
	}

	const slotKey = _modalState.slot;
	const prof = getProfile();
	const cfg = prof[slotKey];

	const titleEl = overlay.querySelector('#apModalTitle');
	if (titleEl) {
		titleEl.textContent = slotKey === 'hp' ? 'HP Auto-Potion' : 'SP Auto-Potion';
	}

	const badgeEl = overlay.querySelector('#apModalBadge');
	if (badgeEl) {
		badgeEl.textContent = cfg.itemId > 0 ? cfg.name : 'Empty';
		badgeEl.classList.toggle('is-sp', slotKey === 'sp');
	}

	const pctVal = overlay.querySelector('#apThresholdVal');
	const pctSlider = overlay.querySelector('#apThresholdSlider');
	if (pctVal) {
		pctVal.textContent = `${cfg.threshold}%`;
	}
	if (pctSlider) {
		pctSlider.value = String(cfg.threshold);
	}

	const cdVal = overlay.querySelector('#apCdVal');
	const cdSlider = overlay.querySelector('#apCdSlider');
	if (cdVal) {
		cdVal.textContent = `${cfg.cooldownMs}ms`;
	}
	if (cdSlider) {
		cdSlider.value = String(cfg.cooldownMs);
	}

	const clearBtn = overlay.querySelector('#apClearBtn');
	if (clearBtn) {
		clearBtn.disabled = !(cfg.itemId > 0);
	}

	const grid = overlay.querySelector('#apPickerGrid');
	if (!grid) {
		return;
	}
	grid.innerHTML = '';

	const items = getSortedConsumables(slotKey, _modalState.search);
	if (!items.length) {
		grid.innerHTML = '<div class="apEmpty">No consumable items found in inventory</div>';
		return;
	}

	items.forEach(it => {
		const card = document.createElement('button');
		card.type = 'button';
		card.className = 'apPickCard' + (Number(cfg.itemId) === Number(it.ITID) ? ' is-selected' : '');

		const icon = document.createElement('div');
		icon.className = 'apPickIcon';
		if (it.resName && _hooks && typeof _hooks.loadPickerIcon === 'function') {
			_hooks.loadPickerIcon(it.resName, icon);
		}

		const info = document.createElement('div');
		info.className = 'apPickInfo';
		info.innerHTML = `<div class="apPickName">${escapeHtml(it.name)}</div><div class="apPickSub">Qty: ${it.count}</div>`;

		card.appendChild(icon);
		card.appendChild(info);

		card.addEventListener('click', e => {
			e.stopPropagation();
			if (Date.now() - _modalOpenedAt < 450) {
				return;
			}
			assignSlotItem(slotKey, it.ITID, it.name, it.resName);
			closeModal();
		});

		grid.appendChild(card);
	});
}

function openModal(slotKey) {
	if (!_root) {
		return;
	}
	if (_hooks && typeof _hooks.isEditMode === 'function' && _hooks.isEditMode()) {
		return;
	}
	_modalState = { slot: slotKey, search: '' };
	_modalOpenedAt = Date.now();
	const overlay = _root.querySelector('#autoPotOverlay');
	if (!overlay) {
		return;
	}
	const searchInput = overlay.querySelector('#apSearchInput');
	if (searchInput) {
		searchInput.value = '';
	}
	renderModal();
	overlay.classList.remove('disabled');
	_hooks?.syncHostZIndex?.();
}

function closeModal() {
	_modalState = null;
	if (_root) {
		_root.querySelector('#autoPotOverlay')?.classList.add('disabled');
		_hooks?.syncHostZIndex?.();
	}
}

/* =========================================================================
 * Unified Whole-Bar Drag + Slot Tap / Long-Press + Inventory Drop
 * ========================================================================= */

function applySavedPosition(bar) {
	if (!bar || !_store.pos) {
		return;
	}
	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;
	const w = bar.offsetWidth || 100;
	const h = bar.offsetHeight || 46;
	const padX = SafariSafeMode.isSafari() ? 16 : 4;
	const padY = SafariSafeMode.isSafari() ? 14 : 4;
	const left = Math.max(padX, Math.min(viewW - w - padX, Number(_store.pos.left) || padX));
	const top = Math.max(padY, Math.min(viewH - h - padY, Number(_store.pos.top) || 120));

	bar.style.left = `${Math.round(left)}px`;
	bar.style.top = `${Math.round(top)}px`;
	bar.style.right = 'auto';
	bar.style.bottom = 'auto';
	bar.style.transform = 'none';
}

function bindBarInteractions(bar) {
	if (!bar || bar.__apPointerBound) {
		return;
	}
	bar.__apPointerBound = true;

	// Prevent native long-press callout / text-selection / map-walk interference on Android & Safari
	bar.addEventListener(
		'touchstart',
		e => {
			e.stopPropagation();
			if (e.cancelable) e.preventDefault();
		},
		{ passive: false }
	);
	['touchmove', 'touchend', 'touchcancel', 'mousedown', 'mouseup', 'click', 'wheel'].forEach(evt => {
		bar.addEventListener(evt, e => e.stopPropagation());
	});

	let activePointerId = null;
	let dragging = false;
	let longPressed = false;
	let pressTimer = null;
	let startX = 0;
	let startY = 0;
	let origLeft = 0;
	let origTop = 0;
	let activeSlotBtn = null;
	let activeSlotKey = null;

	const clearTimer = () => {
		if (pressTimer) {
			clearTimeout(pressTimer);
			pressTimer = null;
		}
	};

	const releaseCapture = pointerId => {
		if (pointerId === null || pointerId === undefined) {
			return;
		}
		try {
			if (bar.hasPointerCapture && bar.hasPointerCapture(pointerId)) {
				bar.releasePointerCapture(pointerId);
			}
		} catch (_e) {}
	};

	bar.addEventListener('pointerdown', e => {
		if (e.pointerType === 'mouse' && e.button !== 0) {
			return;
		}
		if (activePointerId !== null) {
			return;
		}

		e.preventDefault();
		e.stopPropagation();

		activePointerId = e.pointerId;
		dragging = false;
		longPressed = false;
		clearTimer();

		const rect = bar.getBoundingClientRect();
		origLeft = rect.left;
		origTop = rect.top;
		startX = e.clientX;
		startY = e.clientY;

		const isHandle = !!(e.target && e.target.closest('#autoPotDragHandle'));
		activeSlotBtn = e.target ? e.target.closest('#autoPotHpSlot, #autoPotSpSlot') : null;
		activeSlotKey = activeSlotBtn ? (activeSlotBtn.id === 'autoPotHpSlot' ? 'hp' : 'sp') : null;

		try {
			bar.setPointerCapture(e.pointerId);
		} catch (_e) {}

		if (isHandle || !activeSlotBtn) {
			dragging = true;
			bar.classList.add('is-dragging');
			return;
		}

		activeSlotBtn.classList.add('pressed');
		const slotForTimer = activeSlotKey;
		pressTimer = setTimeout(() => {
			if (dragging || activePointerId === null) {
				return;
			}
			longPressed = true;
			activeSlotBtn?.classList.remove('pressed');
			releaseCapture(activePointerId);
			activePointerId = null;
			activeSlotBtn = null;
			activeSlotKey = null;
			openModal(slotForTimer);
		}, LONG_PRESS_MS);
	});

	bar.addEventListener('pointermove', e => {
		if (e.pointerId !== activePointerId) {
			return;
		}

		const dx = e.clientX - startX;
		const dy = e.clientY - startY;

		if (!dragging) {
			const dragThreshold = activeSlotBtn ? SLOT_DRAG_THRESHOLD_PX : DRAG_THRESHOLD_PX;
			if (Math.hypot(dx, dy) < dragThreshold) {
				return;
			}
			clearTimer();
			activeSlotBtn?.classList.remove('pressed');
			dragging = true;
			bar.classList.add('is-dragging');
		}

		e.preventDefault();
		e.stopPropagation();

		const viewW = Renderer.width || window.innerWidth;
		const viewH = Renderer.height || window.innerHeight;
		const w = bar.offsetWidth || 100;
		const h = bar.offsetHeight || 46;
		const padX = SafariSafeMode.isSafari() ? 16 : 4;
		const padY = SafariSafeMode.isSafari() ? 14 : 4;
		const nextLeft = Math.max(padX, Math.min(viewW - w - padX, origLeft + dx));
		const nextTop = Math.max(padY, Math.min(viewH - h - padY, origTop + dy));

		bar.style.left = `${Math.round(nextLeft)}px`;
		bar.style.top = `${Math.round(nextTop)}px`;
		bar.style.right = 'auto';
		bar.style.bottom = 'auto';
		bar.style.transform = 'none';
	});

	const finishPointer = (e, cancelled) => {
		if (e.pointerId !== activePointerId) {
			return;
		}

		e.stopPropagation();
		clearTimer();
		releaseCapture(activePointerId);
		activePointerId = null;

		const slotKey = activeSlotKey;
		const wasDragging = dragging;
		const wasLongPress = longPressed;

		activeSlotBtn?.classList.remove('pressed');
		activeSlotBtn = null;
		activeSlotKey = null;
		dragging = false;
		longPressed = false;

		if (wasDragging) {
			bar.classList.remove('is-dragging');
			const rect = bar.getBoundingClientRect();
			_store.pos = { left: Math.round(rect.left), top: Math.round(rect.top) };
			saveStore();
			return;
		}

		if (cancelled || wasLongPress || !slotKey) {
			return;
		}

		// Short tap toggles ON/OFF when a potion is assigned; menu opens strictly via Hold (450ms)
		const prof = getProfile();
		const cfg = prof[slotKey];
		if (cfg.itemId > 0) {
			cfg.enabled = !cfg.enabled;
			saveStore();
			syncBarUI();
		}
	};

	bar.addEventListener('pointerup', e => finishPointer(e, false));
	bar.addEventListener('pointercancel', e => finishPointer(e, true));
	bar.addEventListener('lostpointercapture', e => finishPointer(e, true));
}

function bindSlotDesktopExtras(btn, slotKey) {
	if (!btn || btn.__apExtrasBound) {
		return;
	}
	btn.__apExtrasBound = true;

	btn.addEventListener('contextmenu', e => {
		e.preventDefault();
		e.stopPropagation();
		if (!_modalState && e.pointerType === 'mouse') {
			openModal(slotKey);
		}
	});

	btn.addEventListener('dragover', e => {
		e.preventDefault();
		e.stopPropagation();
		btn.classList.add('is-drop-hover');
	});

	btn.addEventListener('dragleave', () => {
		btn.classList.remove('is-drop-hover');
	});

	btn.addEventListener('drop', e => {
		e.preventDefault();
		e.stopPropagation();
		btn.classList.remove('is-drop-hover');

		const drag = window._OBJ_DRAG_;
		if (!drag || !drag.data || !drag.data.ITID) {
			return;
		}
		const itid = Number(drag.data.ITID);
		const info = DB.getItemInfo(itid);
		const name = (info && info.identifiedDisplayName) || `Item #${itid}`;
		const resName = (info && info.identifiedResourceName) || '';
		assignSlotItem(slotKey, itid, name, resName);
		delete window._OBJ_DRAG_;
	});
}

const AutoPotBar = {
	init(root, hooks) {
		_root = root;
		_hooks = hooks || null;
		_renderedIcon.hp = '';
		_renderedIcon.sp = '';
		_wasDisconnected = false;

		const bar = root.querySelector('#autoPotBar');
		if (bar) {
			applySavedPosition(bar);
			bindBarInteractions(bar);
		}

		bindSlotDesktopExtras(root.querySelector('#autoPotHpSlot'), 'hp');
		bindSlotDesktopExtras(root.querySelector('#autoPotSpSlot'), 'sp');

		const overlay = root.querySelector('#autoPotOverlay');
		if (overlay && !overlay.__apModalBound) {
			overlay.__apModalBound = true;

			['touchstart', 'touchmove', 'touchend', 'touchcancel', 'mousedown', 'mouseup', 'click', 'wheel', 'keydown'].forEach(
				evt => overlay.addEventListener(evt, e => e.stopPropagation())
			);

			overlay.addEventListener('click', e => {
				if (Date.now() - _modalOpenedAt < 450) {
					e.preventDefault();
					e.stopPropagation();
					return;
				}
				if (e.target === overlay) {
					closeModal();
				}
			});

			const safeCloseModal = () => {
				if (Date.now() - _modalOpenedAt < 450) return;
				closeModal();
			};

			overlay.querySelector('#apCloseBtn')?.addEventListener('click', safeCloseModal);
			overlay.querySelector('#apDoneBtn')?.addEventListener('click', safeCloseModal);

			overlay.querySelector('#apClearBtn')?.addEventListener('click', () => {
				if (Date.now() - _modalOpenedAt < 450) return;
				if (!_modalState) return;
				clearSlot(_modalState.slot);
				closeModal();
			});

			overlay.querySelector('#apSearchInput')?.addEventListener('input', e => {
				if (!_modalState) return;
				_modalState.search = e.target.value || '';
				renderModal();
			});

			overlay.querySelector('#apThresholdSlider')?.addEventListener('input', e => {
				if (!_modalState) return;
				const prof = getProfile();
				const val = Math.max(5, Math.min(95, parseInt(e.target.value, 10) || 50));
				prof[_modalState.slot].threshold = val;
				saveStore();
				const valEl = overlay.querySelector('#apThresholdVal');
				if (valEl) valEl.textContent = `${val}%`;
				syncBarUI();
			});

			overlay.querySelector('#apCdSlider')?.addEventListener('input', e => {
				if (!_modalState) return;
				const prof = getProfile();
				const val = Math.max(250, Math.min(3000, parseInt(e.target.value, 10) || 500));
				prof[_modalState.slot].cooldownMs = val;
				saveStore();
				const valEl = overlay.querySelector('#apCdVal');
				if (valEl) valEl.textContent = `${val}ms`;
			});
		}

		syncBarUI();
		if (_timer !== null) {
			clearInterval(_timer);
		}
		_timer = setInterval(tick, TICK_MS);
	},

	onAppend() {
		_wasDisconnected = false;
		_renderedIcon.hp = '';
		_renderedIcon.sp = '';
		const bar = _root && _root.querySelector('#autoPotBar');
		if (bar) {
			applySavedPosition(bar);
		}
		if (_timer === null) {
			_timer = setInterval(tick, TICK_MS);
		}
		syncBarUI();
	},

	isConfigOpen() {
		return !!_modalState;
	},

	destroy() {
		_wasDisconnected = true;
		_lastUseAt.hp = 0;
		_lastUseAt.sp = 0;
		closeModal();
	}
};

export default AutoPotBar;