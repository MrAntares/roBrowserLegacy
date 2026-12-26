/**
 * UI/Components/WinStats/WinStatsCommon.js
 *
 * Shared factory for all WinStats versions.
 * Supports staged local point allocation (Lv UP / Undo / Reset / Apply),
 * press-and-hold staging, live character HP/SP summary, and legacy fallback.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault, AoShinHo
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import Session from 'Engine/SessionStorage.js';
import Preferences from 'Core/Preferences.js';
import Renderer from 'Renderer/Renderer.js';

const BASE_STATS = ['str', 'agi', 'vit', 'int', 'dex', 'luk'];
const TRAIT_STATS = ['pow', 'sta', 'wis', 'spl', 'con', 'crt'];

const STAT_BUTTON_MAP = {
	str: 13,
	agi: 14,
	vit: 15,
	int: 16,
	dex: 17,
	luk: 18
};

const TRAIT_BUTTON_MAP = {
	pow: 219,
	sta: 220,
	wis: 221,
	spl: 222,
	con: 223,
	crt: 224
};

const APPLY_STEP_MS = 45;

/**
 * Factory: creates a WinStats GUIComponent
 *
 * @param {string}  name      - component name
 * @param {string}  htmlText  - raw HTML
 * @param {string}  cssText   - raw CSS
 * @param {boolean} hasTraits - whether this version has trait stats
 */
export function createWinStats({ name, htmlText, cssText, hasTraits }) {
	const Component = new GUIComponent(name, cssText);
	Component.render = () => htmlText;

	const _preferences = Preferences.get('WinStats', { x: 0, y: 80, show: false, reduce: false }, 1.0);

	let _root = null;
	let _isStagedUi = false;
	let _vitalsTimer = null;
	let _applyTimer = null;
	let _applying = false;
	let _holdTimeout = null;
	let _holdInterval = null;

	const _state = {
		statuspoint: 0,
		t_statuspoint: 0,
		val: {
			str: 1, agi: 1, vit: 1, int: 1, dex: 1, luk: 1,
			pow: 0, sta: 0, wis: 0, spl: 0, con: 0, crt: 0
		},
		bonus: {
			str: '', agi: '', vit: '', int: '', dex: '', luk: '',
			pow: '', sta: '', wis: '', spl: '', con: '', crt: ''
		},
		req: {
			str: 2, agi: 2, vit: 2, int: 2, dex: 2, luk: 2,
			pow: 0, sta: 0, wis: 0, spl: 0, con: 0, crt: 0
		},
		staged: {
			str: 0, agi: 0, vit: 0, int: 0, dex: 0, luk: 0,
			pow: 0, sta: 0, wis: 0, spl: 0, con: 0, crt: 0
		}
	};

	// ─── Helpers ───────────────────────────────────────

	function setText(selector, value) {
		if (!_root) return;
		const el = _root.querySelector(selector);
		if (el) el.textContent = value;
	}

	function setUpVisibility(selector, visible) {
		if (!_root) return;
		const el = _root.querySelector(selector);
		if (el) {
			el.style.opacity = visible ? 1 : 0;
			el.style.pointerEvents = visible ? 'initial' : 'none';
		}
	}

	function safeGetBasicInfo() {
		try {
			const comp =
				UIManager.getComponent('BasicInfo') ||
				UIManager.getComponent('BasicInfoV5') ||
				UIManager.getComponent('BasicInfoV4') ||
				UIManager.getComponent('BasicInfoV3') ||
				UIManager.getComponent('BasicInfoV0');
			if (!comp) return null;
			return typeof comp.getUI === 'function' ? comp.getUI() || comp : comp;
		} catch (_e) {
			return null;
		}
	}

	function clearHoldTimers() {
		if (_holdTimeout) {
			clearTimeout(_holdTimeout);
			_holdTimeout = null;
		}
		if (_holdInterval) {
			clearInterval(_holdInterval);
			_holdInterval = null;
		}
	}

	function clearApplyTimer() {
		if (_applyTimer) {
			clearTimeout(_applyTimer);
			_applyTimer = null;
		}
		_applying = false;
	}

	// ─── Local Staging Cost Math ───────────────────────

	function calcBaseStatCost(stat, currentVal, stagedCount) {
		const serverReq = Number(_state.req[stat]) || 0;
		if (stagedCount === 0) return serverReq;
		if (serverReq <= 0) return 0;

		const maxCap = Session.isRenewal ? 130 : 99;
		if (currentVal >= maxCap) return 0;

		if (currentVal < 100) {
			return Math.floor((currentVal - 1) / 10) + 2;
		}
		return 4 * Math.floor((currentVal - 100) / 5) + 16;
	}

	function calcTraitStatCost(stat, currentVal, stagedCount) {
		const serverReq = Number(_state.req[stat]) || 0;
		if (stagedCount === 0) return serverReq;
		if (serverReq <= 0 || currentVal >= 100) return 0;
		return Math.max(1, serverReq);
	}

	function getSpentBasePoints() {
		let total = 0;
		for (let i = 0; i < BASE_STATS.length; i++) {
			const stat = BASE_STATS[i];
			const count = _state.staged[stat] || 0;
			const base = _state.val[stat] || 1;
			for (let k = 0; k < count; k++) {
				total += calcBaseStatCost(stat, base + k, k);
			}
		}
		return total;
	}

	function getSpentTraitPoints() {
		let total = 0;
		for (let i = 0; i < TRAIT_STATS.length; i++) {
			const stat = TRAIT_STATS[i];
			const count = _state.staged[stat] || 0;
			const base = _state.val[stat] || 0;
			for (let k = 0; k < count; k++) {
				total += calcTraitStatCost(stat, base + k, k);
			}
		}
		return total;
	}

	function getTotalStagedCount() {
		let total = 0;
		for (let i = 0; i < BASE_STATS.length; i++) total += _state.staged[BASE_STATS[i]] || 0;
		if (hasTraits) {
			for (let i = 0; i < TRAIT_STATS.length; i++) total += _state.staged[TRAIT_STATS[i]] || 0;
		}
		return total;
	}

	function resetAllStaged() {
		BASE_STATS.forEach(s => (_state.staged[s] = 0));
		TRAIT_STATS.forEach(s => (_state.staged[s] = 0));
		renderStagedUI();
	}

	function stageStatDelta(stat, isTrait, delta) {
		if (_applying) return false;

		if (delta < 0) {
			if ((_state.staged[stat] || 0) <= 0) return false;
			_state.staged[stat] -= 1;
			renderStagedUI();
			return true;
		}

		const count = _state.staged[stat] || 0;
		const curVal = (_state.val[stat] || 0) + count;
		const nextCost = isTrait
			? calcTraitStatCost(stat, curVal, count)
			: calcBaseStatCost(stat, curVal, count);

		const remaining = isTrait
			? _state.t_statuspoint - getSpentTraitPoints()
			: _state.statuspoint - getSpentBasePoints();

		if (nextCost <= 0 || nextCost > remaining) {
			return false;
		}

		_state.staged[stat] = count + 1;
		renderStagedUI();
		return true;
	}

	function applyStagedPoints() {
		if (_applying) return;

		const queue = [];
		BASE_STATS.forEach(stat => {
			const cnt = _state.staged[stat] || 0;
			const id = STAT_BUTTON_MAP[stat];
			for (let i = 0; i < cnt; i++) {
				queue.push({ id, amount: 1 });
			}
		});
		if (hasTraits) {
			TRAIT_STATS.forEach(stat => {
				const cnt = _state.staged[stat] || 0;
				const id = TRAIT_BUTTON_MAP[stat];
				for (let i = 0; i < cnt; i++) {
					queue.push({ id, amount: 1 });
				}
			});
		}

		if (!queue.length) return;

		_applying = true;
		BASE_STATS.forEach(s => (_state.staged[s] = 0));
		TRAIT_STATS.forEach(s => (_state.staged[s] = 0));
		renderStagedUI();

		const flushNext = () => {
			if (!queue.length) {
				_applying = false;
				_applyTimer = null;
				renderStagedUI();
				return;
			}
			const next = queue.shift();
			Component.onRequestUpdate(next.id, next.amount);
			_applyTimer = setTimeout(flushNext, APPLY_STEP_MS);
		};

		flushNext();
	}

	// ─── Character Info & HP/SP Sync ───────────────────

	function syncCharacterVitals() {
		if (!_root || !_isStagedUi) return;

		const entity = Session.Entity;
		const charData = Session.Character || {};
		const basic = safeGetBasicInfo();
		const bRoot = basic && (typeof basic.getRoot === 'function' ? basic.getRoot() : basic._shadow || basic._host);

		// Name
		const charName =
			(entity && entity.display && entity.display.name) ||
			charData.name ||
			bRoot?.querySelector('.name')?.textContent?.trim() ||
			'Adventurer';
		setText('.ws-char-name', charName);

		// Initials emblem
		const initials = String(charName)
			.trim()
			.slice(0, 2)
			.toUpperCase();
		setText('.ws-avatar-initials', initials || 'RO');

		// Job + Levels
		let jobName = bRoot?.querySelector('.job, .job_name, .jobname')?.textContent?.trim() || '';
		if (!jobName && entity && entity.job !== undefined && DB && typeof DB.getJobName === 'function') {
			try {
				jobName = DB.getJobName(entity.job) || '';
			} catch (_e) {}
		}

		const blv =
			(basic && Number(basic.base_level)) ||
			(charData && Number(charData.level)) ||
			parseInt(bRoot?.querySelector('.blvl')?.textContent || '', 10) ||
			0;
		const jlv =
			(basic && Number(basic.job_level)) ||
			(charData && Number(charData.joblevel)) ||
			parseInt(bRoot?.querySelector('.jlvl')?.textContent || '', 10) ||
			0;

		const cleanJob = jobName.replace(/\s*·.*$/, '').trim();
		const lvlStr = blv > 0 ? `${blv} / ${jlv}` : '';
		setText('.ws-char-meta', cleanJob && lvlStr ? `${cleanJob} · ${lvlStr}` : cleanJob || lvlStr || 'Adventurer');

		// HP & SP
		const life = entity && entity.life;
		let hp = life && typeof life.hp === 'number' && life.hp >= 0 ? life.hp : -1;
		let hpMax = life && typeof life.hp_max === 'number' && life.hp_max > 0 ? life.hp_max : -1;
		let sp = life && typeof life.sp === 'number' && life.sp >= 0 ? life.sp : -1;
		let spMax = life && typeof life.sp_max === 'number' && life.sp_max > 0 ? life.sp_max : -1;

		const parsePair = regex => {
			if (!bRoot) return null;
			const m = String(bRoot.textContent || '').match(regex);
			if (!m) return null;
			const cur = parseInt(m[1].replace(/,/g, ''), 10);
			const max = parseInt(m[2].replace(/,/g, ''), 10);
			return max > 0 ? { cur, max } : null;
		};

		if (hpMax <= 0 && basic && basic.hp_max > 0) {
			hp = Number(basic.hp) || 0;
			hpMax = basic.hp_max;
		}
		if (hpMax <= 0) {
			const res = parsePair(/\bHP\b[^0-9]*(\d[\d,]*)\s*\/\s*(\d[\d,]*)/i);
			if (res) {
				hp = res.cur;
				hpMax = res.max;
			}
		}

		if (spMax <= 0 && basic && basic.sp_max > 0) {
			sp = Number(basic.sp) || 0;
			spMax = basic.sp_max;
		}
		if (spMax <= 0) {
			const res = parsePair(/\bSP\b[^0-9]*(\d[\d,]*)\s*\/\s*(\d[\d,]*)/i);
			if (res) {
				sp = res.cur;
				spMax = res.max;
			}
		}

		const hpPct = hpMax > 0 ? Math.max(0, Math.min(100, (hp * 100) / hpMax)) : 0;
		const spPct = spMax > 0 ? Math.max(0, Math.min(100, (sp * 100) / spMax)) : 0;

		const hpFill = _root.querySelector('.ws-hp-fill');
		const spFill = _root.querySelector('.ws-sp-fill');
		if (hpFill) hpFill.style.width = `${hpPct}%`;
		if (spFill) spFill.style.width = `${spPct}%`;
		setText('.ws-hp-text', hpMax > 0 ? `${hp} / ${hpMax}` : '-- / --');
		setText('.ws-sp-text', spMax > 0 ? `${sp} / ${spMax}` : '-- / --');
	}

	function startVitalsPolling() {
		syncCharacterVitals();
		if (_vitalsTimer) return;
		_vitalsTimer = setInterval(() => {
			if (!Component._host || Component._host.style.display === 'none') {
				stopVitalsPolling();
				return;
			}
			syncCharacterVitals();
		}, 500);
	}

	function stopVitalsPolling() {
		if (_vitalsTimer) {
			clearInterval(_vitalsTimer);
			_vitalsTimer = null;
		}
	}

	// ─── Render Staged Stat Cards ──────────────────────

	function renderStagedUI() {
		if (!_root || !_isStagedUi) return;

		const spentBase = getSpentBasePoints();
		if (!_applying && spentBase > _state.statuspoint) {
			BASE_STATS.forEach(s => (_state.staged[s] = 0));
		}
		const spentTrait = getSpentTraitPoints();
		if (!_applying && spentTrait > _state.t_statuspoint) {
			TRAIT_STATS.forEach(s => (_state.staged[s] = 0));
		}

		const remBase = Math.max(0, _state.statuspoint - getSpentBasePoints());
		const remTrait = Math.max(0, _state.t_statuspoint - getSpentTraitPoints());

		// Base stats (STR - LUK)
		BASE_STATS.forEach(stat => {
			const row = _root.querySelector(`.ws-stat-row[data-stat="${stat}"]`);
			if (!row) return;

			const baseVal = _state.val[stat] || 1;
			const stagedCnt = _state.staged[stat] || 0;
			const displayVal = baseVal + stagedCnt;
			const nextCost = calcBaseStatCost(stat, displayVal, stagedCnt);
			const canAfford = !_applying && nextCost > 0 && nextCost <= remBase;

			row.classList.toggle('is-staged', stagedCnt > 0);

			const baseEl = row.querySelector('.ws-stat-base');
			const deltaEl = row.querySelector('.ws-stat-delta');
			const bonusEl = row.querySelector('.ws-stat-bonus');
			const reqEl = row.querySelector('.ws-stat-req');
			const undoBtn = row.querySelector('.ws-undo-btn');
			const upBtn = row.querySelector('.ws-lvup-btn');

			if (baseEl) baseEl.textContent = String(displayVal);
			if (deltaEl) {
				deltaEl.textContent = stagedCnt > 0 ? `(+${stagedCnt})` : '';
				deltaEl.style.display = stagedCnt > 0 ? '' : 'none';
			}
			if (bonusEl) bonusEl.textContent = _state.bonus[stat] || '';
			if (reqEl) reqEl.textContent = nextCost > 0 ? `${nextCost} pts` : 'MAX';

			if (undoBtn) {
				undoBtn.disabled = _applying || stagedCnt <= 0;
				undoBtn.classList.toggle('is-hidden', stagedCnt <= 0);
			}
			if (upBtn) {
				upBtn.disabled = !canAfford;
				upBtn.classList.toggle('is-disabled', !canAfford);
			}
		});

		// Trait stats (POW - CRT)
		if (hasTraits) {
			TRAIT_STATS.forEach(stat => {
				const row = _root.querySelector(`.ws-stat-row[data-trait="${stat}"]`);
				if (!row) return;

				const baseVal = _state.val[stat] || 0;
				const stagedCnt = _state.staged[stat] || 0;
				const displayVal = baseVal + stagedCnt;
				const nextCost = calcTraitStatCost(stat, displayVal, stagedCnt);
				const canAfford = !_applying && nextCost > 0 && nextCost <= remTrait;

				row.classList.toggle('is-staged', stagedCnt > 0);

				const baseEl = row.querySelector('.ws-stat-base');
				const deltaEl = row.querySelector('.ws-stat-delta');
				const bonusEl = row.querySelector('.ws-stat-bonus');
				const reqEl = row.querySelector('.ws-stat-req');
				const undoBtn = row.querySelector('.ws-undo-btn');
				const upBtn = row.querySelector('.ws-lvup-btn');

				if (baseEl) baseEl.textContent = String(displayVal);
				if (deltaEl) {
					deltaEl.textContent = stagedCnt > 0 ? `(+${stagedCnt})` : '';
					deltaEl.style.display = stagedCnt > 0 ? '' : 'none';
				}
				if (bonusEl) bonusEl.textContent = _state.bonus[stat] || '';
				if (reqEl) reqEl.textContent = nextCost > 0 ? `${nextCost} pt` : 'MAX';

				if (undoBtn) {
					undoBtn.disabled = _applying || stagedCnt <= 0;
					undoBtn.classList.toggle('is-hidden', stagedCnt <= 0);
				}
				if (upBtn) {
					upBtn.disabled = !canAfford;
					upBtn.classList.toggle('is-disabled', !canAfford);
				}
			});
		}

		// Points badges & Reset/Apply buttons
		const totalStaged = getTotalStagedCount();
		const spentDisplay = getSpentBasePoints();
		setText('.statuspoint', spentDisplay > 0 ? `${remBase} (-${spentDisplay})` : String(remBase));
		setText('.trait_point', String(remTrait));

		const resetBtn = _root.querySelector('#wsResetBtn');
		const applyBtn = _root.querySelector('#wsApplyBtn');

		if (resetBtn) {
			resetBtn.disabled = _applying || totalStaged === 0;
		}
		if (applyBtn) {
			applyBtn.disabled = _applying || totalStaged === 0;
			applyBtn.textContent = _applying
				? 'Applying...'
				: totalStaged > 0
					? `Apply (+${totalStaged})`
					: 'Apply';
		}
	}

	// ─── Touch-Friendly Titlebar Drag ──────────────────

	function setupTouchTitlebarDrag() {
		const titlebar = _root.querySelector('.titlebar');
		const host = Component._host;
		if (!titlebar || !host || titlebar.__wsTouchDragBound) return;
		titlebar.__wsTouchDragBound = true;

		let dragging = false;
		let startX = 0;
		let startY = 0;
		let origLeft = 0;
		let origTop = 0;

		const onStart = e => {
			if (e.target.closest('button')) return;
			const pt = e.touches && e.touches[0];
			if (!pt) return;

			const rect = host.getBoundingClientRect();
			dragging = true;
			startX = pt.clientX;
			startY = pt.clientY;
			origLeft = rect.left;
			origTop = rect.top;
			e.stopPropagation();

			document.addEventListener('touchmove', onMove, { passive: false });
			document.addEventListener('touchend', onEnd);
			document.addEventListener('touchcancel', onEnd);
		};

		const onMove = e => {
			if (!dragging) return;
			const pt = e.touches && e.touches[0];
			if (!pt) return;
			if (e.cancelable) e.preventDefault();

			const rect = host.getBoundingClientRect();
			const maxX = Math.max(4, (window.innerWidth || Renderer.width) - rect.width - 4);
			const maxY = Math.max(4, (window.innerHeight || Renderer.height) - rect.height - 4);
			const nextX = Math.min(Math.max(4, origLeft + (pt.clientX - startX)), maxX);
			const nextY = Math.min(Math.max(4, origTop + (pt.clientY - startY)), maxY);
			host.style.left = `${Math.round(nextX)}px`;
			host.style.top = `${Math.round(nextY)}px`;
		};

		const onEnd = () => {
			if (!dragging) return;
			dragging = false;
			document.removeEventListener('touchmove', onMove);
			document.removeEventListener('touchend', onEnd);
			document.removeEventListener('touchcancel', onEnd);
		};

		titlebar.addEventListener('touchstart', onStart, { passive: true });
	}

	// ─── init ──────────────────────────────────────────

	Component.init = function init() {
		this.statuspoint = 0;
		this.t_statuspoint = 0;

		this.draggable('.titlebar');

		_root = this.getRoot();
		_isStagedUi = !!_root.querySelector('#WinStats.ws-stage-ui');

		// Touch + mouse titlebar drag handled natively by UI/GUI/Draggable.js (v6.2)

		// Prevent taps inside the window from walking the character on the map
		const winEl = _root.querySelector('#WinStats');
		if (winEl) {
			['touchstart', 'mousedown', 'click', 'wheel'].forEach(evt => {
				winEl.addEventListener(evt, e => {
					if (evt === 'mousedown' && e.target.closest('.titlebar') && !e.target.closest('button')) {
						return; // let draggable('.titlebar') receive mousedown
					}
					e.stopPropagation();
				});
			});
		}

		if (_isStagedUi) {
			// Staged Lv UP (supports tap + press-and-hold) & Undo (-)
			_root.querySelectorAll('.ws-stat-row').forEach(row => {
				const stat = row.dataset.stat || row.dataset.trait;
				const isTrait = !!row.dataset.trait;
				const upBtn = row.querySelector('.ws-lvup-btn');
				const undoBtn = row.querySelector('.ws-undo-btn');

				if (upBtn && stat) {
					const startHold = e => {
						if (upBtn.disabled) return;
						e.preventDefault();
						clearHoldTimers();
						stageStatDelta(stat, isTrait, 1);
						_holdTimeout = setTimeout(() => {
							_holdInterval = setInterval(() => {
								if (!stageStatDelta(stat, isTrait, 1)) {
									clearHoldTimers();
								}
							}, 75);
						}, 320);
					};

					upBtn.addEventListener('pointerdown', startHold);
					['pointerup', 'pointerleave', 'pointercancel'].forEach(evt => {
						upBtn.addEventListener(evt, clearHoldTimers);
					});
				}

				if (undoBtn && stat) {
					undoBtn.addEventListener('click', () => {
						stageStatDelta(stat, isTrait, -1);
					});
				}
			});

			_root.querySelector('#wsResetBtn')?.addEventListener('click', () => resetAllStaged());
			_root.querySelector('#wsApplyBtn')?.addEventListener('click', () => applyStagedPoints());

			// Help (?) legend toggle
			const helpBtn = _root.querySelector('.titlebar .help');
			const helpBox = _root.querySelector('#wsHelpBox');
			if (helpBtn && helpBox) {
				helpBtn.addEventListener('mousedown', e => e.stopImmediatePropagation());
				helpBtn.addEventListener('click', () => {
					helpBox.classList.toggle('is-open');
				});
			}

			// Start traits collapsed for a clean mobile footprint
			const traitsEl = _root.querySelector('.traits_component');
			if (traitsEl) traitsEl.style.display = 'none';
		} else {
			// Legacy immediate-apply fallback for WinStatsV0 / V1
			_root.querySelectorAll('.up button').forEach(btn => {
				btn.addEventListener('mousedown', () => {
					const id = STAT_BUTTON_MAP[btn.className];
					if (id) Component.onRequestUpdate(id, 1);
				});
			});

			if (hasTraits) {
				_root.querySelectorAll('.t_up button').forEach(btn => {
					btn.addEventListener('mousedown', () => {
						const id = TRAIT_BUTTON_MAP[btn.className];
						if (id) Component.onRequestUpdate(id, 1);
					});
				});
			}
		}

		// Titlebar mini
		const miniBtn = _root.querySelector('.titlebar .mini');
		if (miniBtn) {
			miniBtn.addEventListener('mousedown', e => e.stopImmediatePropagation());
			miniBtn.addEventListener('click', () => {
				const panel = _root.querySelector('.panel');
				if (panel) panel.style.display = panel.style.display === 'none' ? '' : 'none';
			});
		}

		// Titlebar close
		const closeBtn = _root.querySelector('.titlebar .close');
		if (closeBtn) {
			closeBtn.addEventListener('mousedown', e => e.stopImmediatePropagation());
			closeBtn.addEventListener('click', () => {
				stopVitalsPolling();
				this._host.style.display = 'none';
			});
		}

		// View traits toggle
		if (hasTraits) {
			const viewTraitsBtn = _root.querySelector('.view_traits');
			if (viewTraitsBtn) {
				viewTraitsBtn.addEventListener('click', () => toggleTraits());
			}
		}
	};

	// ─── stack ─────────────────────────────────────────

	Component.stack = [];

	// ─── Embed mode ────────────────────────────────────

	const EMBED_CSS = `
		.titlebar { display: none !important; }
		.group { top: 6px !important; }
		.column1 { top: 5px !important; }
		.column2 { top: 5px !important; }
		.up { top: 2px !important; }
	`;

	let _embedStyleEl = null;
	let _embedAnchor = null;
	let _embedObserver = null;

	Component.embed = function embed(anchorHost) {
		if (!this.__loaded) {
			this.prepare();
		}
		if (!this._host.parentNode) {
			document.body.appendChild(this._host);
		}
		if (_embedObserver) {
			_embedObserver.disconnect();
			_embedObserver = null;
		}

		_embedAnchor = anchorHost;

		if (!_embedStyleEl) {
			_embedStyleEl = document.createElement('style');
			_embedStyleEl.textContent = EMBED_CSS;
		}
		if (!_embedStyleEl.parentNode) {
			this._shadow.appendChild(_embedStyleEl);
		}

		const syncPosition = () => {
			const rect = anchorHost.getBoundingClientRect();
			this._host.style.left = rect.left + 'px';
			this._host.style.top = rect.top + rect.height + 'px';
		};
		syncPosition();

		_embedObserver = new MutationObserver(syncPosition);
		_embedObserver.observe(anchorHost, { attributes: true, attributeFilter: ['style'] });

		this._host.style.display = '';
		if (_isStagedUi) {
			renderStagedUI();
			startVitalsPolling();
		}
	};

	Component.unembed = function unembed() {
		if (_embedStyleEl && _embedStyleEl.parentNode) {
			_embedStyleEl.parentNode.removeChild(_embedStyleEl);
		}
		if (_embedObserver) {
			_embedObserver.disconnect();
			_embedObserver = null;
		}
		_embedAnchor = null;
		stopVitalsPolling();
		this._host.style.display = 'none';
	};

	Component.isEmbedded = function isEmbedded() {
		return _embedAnchor !== null;
	};

	// ─── toggle ────────────────────────────────────────

	Component.toggle = function toggle() {
		if (_embedAnchor) {
			this.unembed();
			return;
		}

		if (this._host.style.display === 'none') {
			this._host.style.display = '';
			if (_isStagedUi) {
				// Center cleanly if viewport is tight on mobile
				const vw = window.innerWidth || Renderer.width;
				const vh = window.innerHeight || Renderer.height;
				const w = this._host.offsetWidth || Math.min(580, vw - 16);
				const h = this._host.offsetHeight || 390;
				const curL = parseInt(this._host.style.left, 10);
				const curT = parseInt(this._host.style.top, 10);
				if (!Number.isFinite(curL) || curL + w > vw || curL < 0) {
					this._host.style.left = Math.max(8, Math.round((vw - w) / 2)) + 'px';
				}
				if (!Number.isFinite(curT) || curT + h > vh || curT < 0) {
					this._host.style.top = Math.max(8, Math.round((vh - h) / 2)) + 'px';
				}
				renderStagedUI();
				startVitalsPolling();
			}
			this.focus();
		} else {
			stopVitalsPolling();
			this._host.style.display = 'none';
		}
	};

	// ─── onAppend ──────────────────────────────────────

	Component.onAppend = function onAppend() {
		for (let i = 0, count = this.stack.length; i < count; ++i) {
			this.update.apply(this, this.stack[i]);
		}
		this.stack.length = 0;

		if (!_embedAnchor) {
			const vw = window.innerWidth || Renderer.width;
			const vh = window.innerHeight || Renderer.height;
			const w = this._host.offsetWidth || (_isStagedUi ? Math.min(580, vw - 16) : 280);
			const h = this._host.offsetHeight || (_isStagedUi ? 390 : 140);
			const defX = _preferences.x > 0 ? _preferences.x : Math.round((vw - w) / 2);
			const defY = _preferences.y > 0 ? _preferences.y : Math.round((vh - h) / 2);
			this._host.style.left = Math.min(Math.max(8, defX), Math.max(8, vw - w - 8)) + 'px';
			this._host.style.top = Math.min(Math.max(8, defY), Math.max(8, vh - h - 8)) + 'px';
		}

		if (_isStagedUi) {
			renderStagedUI();
		}

		if (!_preferences.show && !_embedAnchor) {
			this._host.style.display = 'none';
		} else if (_isStagedUi) {
			startVitalsPolling();
		}
	};

	const _origFix = Component._fixPositionOverflow;
	Component._fixPositionOverflow = function () {
		if (!_embedAnchor) _origFix.call(this);
	};

	// ─── update ────────────────────────────────────────

	Component.update = function update(type, val) {
		let str;

		if (!this.__loaded) {
			this.stack.push(arguments);
			return;
		}

		switch (type) {
			// ── Status points ──
			case 'statuspoint':
				this.statuspoint = Number(val) || 0;
				_state.statuspoint = this.statuspoint;
				if (_isStagedUi) {
					renderStagedUI();
				} else {
					_root.querySelectorAll('.requirements div').forEach(div => {
						const req = parseInt(div.textContent, 10);
						setUpVisibility('.up .' + div.className, req > 0 && req <= val);
					});
					setText('.' + type, val);
				}
				break;

			// ── Trait points ──
			case 'trait_point':
				this.t_statuspoint = Number(val) || 0;
				_state.t_statuspoint = this.t_statuspoint;
				if (_isStagedUi) {
					renderStagedUI();
				} else {
					_root.querySelectorAll('.t_requirements div').forEach(div => {
						const req = parseInt(div.textContent, 10);
						setUpVisibility('.t_up .' + div.className, req > 0 && req <= val);
					});
					setText('.trait_point', val);
				}
				break;

			// ── Simple text values ──
			case 'guildname': {
				setText('.guildname', val || '');
				const gRow = _root.querySelector('.ws-guild-badge');
				if (gRow) gRow.style.display = val ? '' : 'none';
				break;
			}
			case 'atak':
			case 'matak':
			case 'def':
			case 'mdef':
			case 'hit':
			case 'flee':
			case 'critical':
			case 'patk':
			case 'smatk':
			case 'hplus':
			case 'crate':
			case 'res':
			case 'mres':
				setText('.' + type, val);
				break;

			// ── ASPD ──
			case 'aspd':
				setText('.' + type, Math.floor(200 - val / 10));
				break;

			// ── Plus values ──
			case 'matak2':
				if (!Session.isRenewal) {
					setText('.' + type, '~' + val);
					break;
				}
			// falls through
			case 'atak2':
			case 'def2':
			case 'mdef2':
			case 'flee2':
				str = val < 0 ? '-' + -val : '+' + val;
				setText('.' + type, str);
				break;

			// ── Base & Trait stats ──
			case 'str':
			case 'agi':
			case 'vit':
			case 'int':
			case 'dex':
			case 'luk':
			case 'pow':
			case 'sta':
			case 'wis':
			case 'spl':
			case 'con':
			case 'crt':
				_state.val[type] = Number(val) || 0;
				if (_isStagedUi) {
					renderStagedUI();
				} else {
					setText('.stats .' + type, val);
				}
				break;

			// ── Base & Trait bonus ──
			case 'str2':
			case 'agi2':
			case 'vit2':
			case 'int2':
			case 'dex2':
			case 'luk2':
			case 'pow2':
			case 'sta2':
			case 'wis2':
			case 'spl2':
			case 'con2':
			case 'crt2': {
				const key = type.replace('2', '');
				str = val < 0 ? '-' + -val : val > 0 ? '+' + val : '';
				_state.bonus[key] = str;
				if (_isStagedUi) {
					renderStagedUI();
				} else {
					setText('.bonus .' + key, str);
				}
				break;
			}

			// ── Base requirements ──
			case 'str3':
			case 'agi3':
			case 'vit3':
			case 'int3':
			case 'dex3':
			case 'luk3': {
				const key = type.replace('3', '');
				_state.req[key] = Number(val) || 0;
				if (_isStagedUi) {
					renderStagedUI();
				} else {
					setText('.requirements .' + key, val);
					setUpVisibility('.up .' + key, val > 0 && val <= this.statuspoint);
				}
				break;
			}

			// ── Trait requirements ──
			case 'pow3':
			case 'sta3':
			case 'wis3':
			case 'spl3':
			case 'con3':
			case 'crt3': {
				const key = type.replace('3', '');
				_state.req[key] = Number(val) || 0;
				if (_isStagedUi) {
					renderStagedUI();
				} else {
					setText('.t_requirements .' + key, val);
					setUpVisibility('.t_up .' + key, val > 0 && val <= this.t_statuspoint);
				}
				break;
			}
		}
	};

	// ─── toggleTraits ─────────────────────────────

	function toggleTraits() {
		const traitsEl = _root.querySelector('.traits_component');
		const selfBtn = _root.querySelector('.view_traits');
		if (!traitsEl) return;

		const isVisible = traitsEl.style.display !== 'none';
		traitsEl.style.display = isVisible ? 'none' : '';
		if (selfBtn) {
			selfBtn.classList.toggle('is-open', !isVisible);
		}
		if (!_isStagedUi) {
			const state = isVisible ? 'on' : 'off';
			Client.loadFile(DB.INTERFACE_PATH + 'statuswnd/expand_' + state + '_normal.bmp', function (data) {
				if (selfBtn) selfBtn.style.backgroundImage = 'url(' + data + ')';
			});
		}
	}

	// ─── onShortCut ────────────────────────────────────

	Component.onShortCut = function onShortCut(key) {
		switch (key.cmd) {
			case 'TOGGLE':
				this.toggle();
				break;
		}
	};

	// ─── onRemove ──────────────────────────────────────

	Component.onRemove = function onRemove() {
		clearHoldTimers();
		clearApplyTimer();
		stopVitalsPolling();

		if (_preferences) {
			if (!_embedAnchor) {
				_preferences.show = this._host.style.display !== 'none';
				_preferences.x = parseInt(this._host.style.left, 10);
				_preferences.y = parseInt(this._host.style.top, 10);
			}
			const panel = _root && _root.querySelector('.panel');
			_preferences.reduce = panel ? panel.style.display === 'none' : false;
			_preferences.save();
		}
	};

	// ─── Abstract ──────────────────────────────────────

	Component.onRequestUpdate = function onRequestUpdate(/*id, amount*/) {};

	return UIManager.addComponent(Component);
}