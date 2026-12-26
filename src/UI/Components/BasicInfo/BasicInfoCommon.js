/**
 * UI/Components/BasicInfo/BasicInfoCommon.js
 *
 * Shared factory for the Character Basic Information windows.
 *
 * Collapses the near-identical BasicInfo version siblings into a single
 * createBasicInfo(config) factory. Each version file passes its own
 * htmlText/cssText plus capability flags describing its real differences.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import DB from 'DB/DBManager.js';
import Configs from 'Core/Configs.js';
import PACKETVER from 'Network/PacketVerManager.js';
import MonsterTable from 'DB/Monsters/MonsterTable.js';
import Client from 'Core/Client.js';
import Preferences from 'Core/Preferences.js';
import Renderer from 'Renderer/Renderer.js';
import Session from 'Engine/SessionStorage.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';
import Equipment from 'UI/Components/Equipment/Equipment.js';
import PartyFriends from 'UI/Components/PartyFriends/PartyFriends.js';
import Guild from 'UI/Components/Guild/Guild.js';
import Bank from 'UI/Components/Bank/Bank.js';
import Escape from 'UI/Components/Escape/Escape.js';
import WorldMap from 'UI/Components/WorldMap/WorldMap.js';
import CheckAttendance from 'UI/Components/CheckAttendance/CheckAttendance.js';
import ChatRoomCreate from 'UI/Components/ChatRoomCreate/ChatRoomCreate.js';
import Rodex from 'UI/Components/Rodex/Rodex.js';
import WinStats from 'UI/Components/WinStats/WinStats.js';
import Navigation from 'UI/Components/Navigation/Navigation.js';
import SkillList from 'UI/Components/SkillList/SkillList.js';
import Quest from 'UI/Components/Quest/Quest.js';
import Achievement from 'UI/Components/Achievement/Achievement.js';
import Reputation from 'UI/Components/Reputation/Reputation.js';

export function createBasicInfo(config) {
	const {
		name,
		htmlText,
		cssText,
		prefKey,
		reduceDefault = true,
		innerId,
		topbarItemSelector = '.topbar button',
		topbarDblClick = false,
		toggleButtonsEvent = 'mousedown',
		buttonsSelector = '.buttons button',
		buttonsEvent = 'mousedown',
		buttonKeyBy = 'class',
		infoOpensWinStats = true,
		hasToolbarToggle = false,
	alwaysLarge = false,
	defaultPosition = null,
	prefVersion = 1.0,
		miniLayout = false,
		hideIds = [],
		barScale = 1.27,
		hasApBar = false
	} = config;

	const Component = new GUIComponent(name, cssText);

	/**
	 * Stored data
	 */
	Component.base_exp = 0;
	Component.base_exp_next = 1;
	Component.job_exp = 0;
	Component.job_exp_next = -1;
	Component.weight = 0;
	Component.weight_max = 1;

	Component.render = () => htmlText;

	/**
	 * @let {Preferences} structure
	 */
	const _preferences = Preferences.get(
		prefKey,
		{
			x: defaultPosition ? null : 0,
			y: defaultPosition ? null : 0,
			userMoved: false,
			reduce: alwaysLarge ? false : reduceDefault,
			buttons: !hasToolbarToggle,
			magnet_top: !defaultPosition,
			magnet_bottom: false,
			magnet_left: !defaultPosition,
			magnet_right: false
		},
		prefVersion
	);

	/**
	 * Dispatch a top-level shortcut button to its window.
	 *
	 * @param {string} key button identifier
	 */
	function dispatchButton(key) {
		switch (key) {
			case 'item':
				Inventory.toggle();
				break;
			case 'info':
				(infoOpensWinStats ? WinStats : Equipment).toggle();
				break;
			case 'equip':
				Equipment.toggle();
				break;
			case 'skill':
				SkillList.toggle();
				break;
			case 'option':
				Escape.ui.toggle();
				break;
			case 'party':
				PartyFriends.toggle();
				break;
			case 'guild':
				Guild.toggle();
				break;
			case 'chat':
				ChatRoomCreate.toggle();
				break;
			case 'map':
				WorldMap.toggle();
				break;
			case 'bank':
				Bank.toggle();
				break;
			case 'quest':
				Quest.toggle();
				break;
			case 'mail':
				Rodex.toggle();
				break;
			case 'navigation':
				Navigation.toggle();
				break;
			case 'attendance':
				if (Configs.get('enableCheckAttendance') && PACKETVER.value >= 20180307) {
					CheckAttendance.toggle();
				}
				break;
			case 'achievment':
				if (Configs.get('enableAchievements') && PACKETVER.value >= 20150513) {
					Achievement.toggle();
				}
				break;
			case 'repute':
				Reputation.toggle();
				break;
		}
	}

	/**
	 * Apply the button-panel visibility for the toolbar layout (btn_open/btn_close).
	 */
	function applyToolbarButtons(root) {
		const buttons = root.querySelector('.buttons');
		const btnOpen = root.querySelector('.btn_open');
		const btnClose = root.querySelector('.btn_close');
		const isOpen = !!_preferences.buttons;

		if (isOpen) {
			if (buttons) buttons.style.display = '';
			if (btnOpen) btnOpen.style.display = 'none';
			if (btnClose) btnClose.style.display = '';
		} else {
			if (buttons) buttons.style.display = 'none';
			if (btnOpen) btnOpen.style.display = '';
			if (btnClose) btnClose.style.display = 'none';
		}

		root.querySelectorAll('.toggle_btns').forEach(btn => {
			btn.classList.toggle('is-active', isOpen);
		});
		if (hasToolbarToggle && Component._host) {
			Component._host.style.zIndex = isOpen ? '1050' : '40';
		}
		window.dispatchEvent(new CustomEvent('ro:menu-drawer', { detail: { open: isOpen } }));
	}

	/**
	 * Swap the `.toggle_btns` background between the view-on / view-off images.
	 */
	function loadViewToggleImage(root) {
		const type = _preferences.buttons ? 'off' : 'on';
		Client.loadFile(`${DB.INTERFACE_PATH}basic_interface/view${type}.bmp`, url => {
			const toggleBtn = root.querySelector('.toggle_btns');
			if (toggleBtn) {
				toggleBtn.style.backgroundImage = `url(${url})`;
			}
		});
	}

	/**
	 * Initialize UI
	 */
	Component.init = function init() {
		const root = this.getRoot();

		root.querySelectorAll(topbarItemSelector).forEach(el => {
			el.addEventListener('mousedown', e => e.stopImmediatePropagation());
		});

		if (!alwaysLarge) {
			// --- 30% SCALE MINIMIZE LOGIC (MOBILE ONLY) ---
			let isScaledDown = false;
			const topbar = root.querySelector('.topbar');
			if (topbar) {
				topbar.addEventListener('touchstart', (event) => {
					if (event.target !== topbar) return;
					isScaledDown = !isScaledDown;
					const container = Component.ui ? Component.ui[0] : root;
					if (container) {
						container.style.transform = isScaledDown ? 'scale(0.3)' : 'scale(1)';
						container.style.transformOrigin = 'top left';
						container.style.transition = 'transform 0.2s ease-in-out';
					}
				}, { passive: true });
			}
			if (topbarDblClick && topbar) {
				topbar.addEventListener('dblclick', () => Component.toggleMode());
			}
			const rightBtn = root.querySelector('.topbar .right');
			if (rightBtn) {
				rightBtn.addEventListener('click', () => Component.toggleMode());
			}
		}

		root.querySelectorAll('.toggle_btns').forEach(btn => {
			btn.addEventListener(toggleButtonsEvent, e => Component.toggleButtons(e));
		});

		root.querySelectorAll(buttonsSelector).forEach(el => {
			el.addEventListener(buttonsEvent, () => {
				const key = buttonKeyBy === 'id' ? el.id : el.className.split(' ')[0];
				if (hasToolbarToggle && _preferences.buttons) {
					_preferences.buttons = false;
					applyToolbarButtons(root);
				}
				dispatchButton(key);
			});
		});

		const hudCard = hasToolbarToggle ? root.querySelector('.hud-card') : null;
		if (hudCard) {
			hudCard.addEventListener('mousedown', e => e.stopPropagation());
			let activeId = null;
			let startX = 0;
			let startY = 0;
			let origLeft = 0;
			let origTop = 0;
			let moved = false;

			const onCardMove = e => {
				if (activeId !== e.pointerId) return;
				const dx = e.clientX - startX;
				const dy = e.clientY - startY;
				if (!moved && Math.hypot(dx, dy) < 5) return;
				moved = true;
				const viewW = Renderer.width || window.innerWidth;
				const viewH = Renderer.height || window.innerHeight;
				const hostRect = Component._host.getBoundingClientRect();
				const hostW = hostRect.width || Component._host.offsetWidth || 198;
				const hostH = hostRect.height || Component._host.offsetHeight || 70;
				const nextLeft = Math.max(4, Math.min(viewW - hostW - 4, origLeft + dx));
				const nextTop = Math.max(4, Math.min(viewH - hostH - 18, origTop + dy));
				Component._host.style.left = `${Math.round(nextLeft)}px`;
				Component._host.style.top = `${Math.round(nextTop)}px`;
				Component._host.style.right = 'auto';
				Component._host.style.bottom = 'auto';
			};

			const finishCardDrag = e => {
				if (activeId === null) return;
				if (e && e.pointerId !== undefined && activeId !== e.pointerId) return;
				const pid = activeId;
				activeId = null;
				window.removeEventListener('pointermove', onCardMove);
				window.removeEventListener('pointerup', finishCardDrag);
				window.removeEventListener('pointercancel', finishCardDrag);
				window.removeEventListener('blur', finishCardDrag);
				try { hudCard.releasePointerCapture(pid); } catch (_err) {}
				if (moved && Component._host) {
					const rect = Component._host.getBoundingClientRect();
					_preferences.x = Math.round(rect.left);
					_preferences.y = Math.round(rect.top);
					_preferences.userMoved = true;
					_preferences.save();
				}
			};

			hudCard.addEventListener('pointerdown', e => {
				if (e.button !== undefined && e.button !== 0) return;
				if (e.target && e.target.closest('button')) return;
				e.preventDefault();
				e.stopPropagation();
				activeId = e.pointerId;
				moved = false;
				const rect = Component._host.getBoundingClientRect();
				origLeft = rect.left;
				origTop = rect.top;
				startX = e.clientX;
				startY = e.clientY;
				try { hudCard.setPointerCapture(e.pointerId); } catch (_err) {}
				window.addEventListener('pointermove', onCardMove);
				window.addEventListener('pointerup', finishCardDrag);
				window.addEventListener('pointercancel', finishCardDrag);
				window.addEventListener('blur', finishCardDrag);
			});
		} else {
			this.draggable();
		}
	};

	/**
	 * When append the element to html
	 * Execute elements in memory
	 */
	function applyBasicInfoPosition() {
		if (!Component._host) return;
		const viewW = window.innerWidth || Renderer.width;
		const viewH = window.innerHeight || Renderer.height;
		const hostRect = Component._host.getBoundingClientRect();
		const hostW = hostRect.width || 198;
		const hostH = hostRect.height || 70;
		if (
			defaultPosition === 'bottom-right-menu' &&
			(!_preferences.userMoved || _preferences.x === null || _preferences.y === null)
		) {
			const menuReserve = viewW <= 768 ? 50 : 56;
			const defLeft = Math.max(6, Math.round(viewW - hostW - menuReserve));
			const defTop = Math.max(6, Math.round(viewH - hostH - 20));
			Component._host.style.left = `${defLeft}px`;
			Component._host.style.top = `${defTop}px`;
			Component._host.style.right = 'auto';
			Component._host.style.bottom = 'auto';
		} else {
			const px = Number(_preferences.x) || 0;
			const py = Number(_preferences.y) || 0;
			Component._host.style.top = `${Math.min(Math.max(4, py), Math.max(4, viewH - hostH - 20))}px`;
			Component._host.style.left = `${Math.min(Math.max(4, px), Math.max(4, viewW - hostW - 4))}px`;
			Component._host.style.right = 'auto';
			Component._host.style.bottom = 'auto';
		}
	}

	Component.onResize = function onResize() {
		if (defaultPosition === 'bottom-right-menu') {
			applyBasicInfoPosition();
		}
	};

	Component.onAppend = function onAppend() {
		const root = this.getRoot();
		const inner = root.querySelector(innerId);
		if (inner) {
			inner.classList.remove('small', 'large');
			inner.classList.add(!alwaysLarge && _preferences.reduce ? 'small' : 'large');
		}

		applyBasicInfoPosition();
		requestAnimationFrame(applyBasicInfoPosition);

		if (defaultPosition === 'bottom-right-menu' && !this._resizeAnchorBound) {
			this._resizeAnchorBound = true;
			const onResizeAnchor = () => {
				if (this._host && this._host.isConnected) {
					requestAnimationFrame(applyBasicInfoPosition);
				}
			};
			window.addEventListener('resize', onResizeAnchor);
			window.addEventListener('orientationchange', onResizeAnchor);
		}

		if (defaultPosition === 'bottom-right-menu') {
			this.magnet.TOP = false;
			this.magnet.BOTTOM = false;
			this.magnet.LEFT = false;
			this.magnet.RIGHT = false;
		} else {
			this.magnet.TOP = _preferences.magnet_top;
			this.magnet.BOTTOM = _preferences.magnet_bottom;
			this.magnet.LEFT = _preferences.magnet_left;
			this.magnet.RIGHT = _preferences.magnet_right;
		}

		if (hasToolbarToggle) {
			applyToolbarButtons(root);
		} else if (inner) {
			const buttons = root.querySelector('.buttons');
			if (_preferences.reduce) {
				if (miniLayout) {
					if (buttons) buttons.style.display = 'none';
					const bgAttr = inner.dataset.miniBackground;
					if (bgAttr) {
						Client.loadFile(DB.INTERFACE_PATH + bgAttr, url => {
							inner.style.backgroundImage = `url(${url})`;
						});
					}
				} else if (buttons) {
					buttons.style.display = _preferences.buttons ? '' : 'none';
				}
			} else if (miniLayout && buttons) {
				buttons.style.display = '';
			}
		}

		hideIds.forEach(id => {
			const el = root.querySelector(`#${id}`);
			if (el) {
				el.style.display = 'none';
			}
		});
	};

	/**
	 * Once remove, save preferences
	 */
	Component.onRemove = function onRemove() {
		if (hasToolbarToggle) {
			if (Component._host) {
				Component._host.style.zIndex = '40';
			}
			window.dispatchEvent(new CustomEvent('ro:menu-drawer', { detail: { open: false } }));
		}
		const root = this.getRoot();
		const inner = root.querySelector(innerId);
		const buttons = root.querySelector('.buttons');

		if (!defaultPosition) {
			_preferences.x = parseInt(this._host.style.left, 10);
			_preferences.y = parseInt(this._host.style.top, 10);
		}
		_preferences.reduce = alwaysLarge ? false : (inner ? inner.classList.contains('small') : _preferences.reduce);
		_preferences.buttons = buttons ? buttons.style.display !== 'none' : _preferences.buttons;
		_preferences.magnet_top = this.magnet.TOP;
		_preferences.magnet_bottom = this.magnet.BOTTOM;
		_preferences.magnet_left = this.magnet.LEFT;
		_preferences.magnet_right = this.magnet.RIGHT;
		_preferences.save();
	};

	/**
	 * Process shortcut
	 *
	 * @param {object} key
	 */
	Component.onShortCut = function onShortCut(key) {
		switch (key.cmd) {
			case 'EXTEND':
				this.toggleMode();
				break;
		}
	};

	/**
	 * Switch window size
	 */
	Component.toggleMode = function toggleMode() {
		if (alwaysLarge) {
			return;
		}
		const root = this.getRoot();
		const inner = root.querySelector(innerId);
		if (!inner) {
			return;
		}

		inner.classList.toggle('small');
		inner.classList.toggle('large');

		if (hasToolbarToggle) {
			applyToolbarButtons(root);
			return;
		}

		const buttons = root.querySelector('.buttons');

		if (inner.classList.contains('large')) {
			if (buttons) {
				buttons.style.display = '';
			}
			if (miniLayout) {
				const bgAttr = inner.dataset.background;
				if (bgAttr) {
					Client.loadFile(DB.INTERFACE_PATH + bgAttr, url => {
						inner.style.backgroundImage = `url(${url})`;
					});
				}
			}
			return;
		}

		if (miniLayout) {
			const bgAttr = inner.dataset.miniBackground;
			if (bgAttr) {
				Client.loadFile(DB.INTERFACE_PATH + bgAttr, url => {
					inner.style.backgroundImage = `url(${url})`;
				});
			}
			if (buttons) {
				buttons.style.display = 'none';
			}
		} else {
			if (buttons) {
				buttons.style.display = _preferences.buttons ? '' : 'none';
			}
			loadViewToggleImage(root);
		}
	};

	/**
	 * Toggle the list of buttons
	 */
	Component.toggleButtons = function toggleButtons(event) {
		const root = this.getRoot();
		const buttons = root.querySelector('.buttons');
		if (!buttons) {
			return;
		}

		_preferences.buttons = buttons.style.display === 'none';

		if (hasToolbarToggle) {
			applyToolbarButtons(root);
		} else {
			buttons.style.display = _preferences.buttons ? '' : 'none';
			loadViewToggleImage(root);
		}

		event.stopImmediatePropagation();
	};

/**
	 * Update a gauge bar (hp / sp / ap) and its numeric readouts
	 *
	 * @param {string} type gauge identifier
	 * @param {number} val1 current value
	 * @param {number} val2 maximum value
	 * @param {string} color bar color prefix
	 */
	function updateBar(root, type, val1, val2, color) {
		const perc = Math.floor((val1 * 100) / val2);

		root.querySelectorAll(`.${type}_value`).forEach(el => {
			el.textContent = val1;
		});
		root.querySelectorAll(`.${type}_max_value`).forEach(el => {
			el.textContent = val2;
		});
		root.querySelectorAll(`.${type}_perc`).forEach(el => {
			el.textContent = `${perc}%`;
		});

		// MODERN UI FIX: Directly update the CSS width of our new fill containers
		// and completely bypass the legacy Client.loadFile(.bmp) system.
		const fillBar = root.querySelector(`.${type}-fill`);
		if (fillBar) {
			fillBar.style.width = `${Math.max(0, Math.min(perc, 100))}%`;
		}
	}

	/**
	 * Update UI elements
	 *
	 * @param {string} type identifier
	 * @param {number} val1
	 * @param {number} val2 (optional)
	 */
	Component.update = function update(type, val1, val2) {
		const root = this.getRoot();
		if (!root) {
			return;
		}

		switch (type) {
			case 'name':
			case 'blvl':
			case 'jlvl':
				root.querySelectorAll(`.${type}_value`).forEach(el => {
					el.textContent = val1;
				});
				break;

			case 'zeny': {
				const zeny = val1 || 0;
				Session.zeny = zeny;
				const list = zeny.toString().split('');
				const count = list.length;
				let str = '';
				for (let i = 0; i < count; i++) {
					str = list[count - i - 1] + (i && i % 3 === 0 ? ',' : '') + str;
				}
				root.querySelectorAll(`.${type}_value`).forEach(el => {
					el.textContent = str;
				});
				break;
			}
			case 'job':
				root.querySelectorAll('.job_value').forEach(el => {
					el.textContent = MonsterTable[val1];
				});
				break;

			case 'bexp':
			case 'jexp': {
				const expEl = root.querySelector(`.${type}`);
				if (!val2) {
					if (expEl) {
						expEl.style.display = 'none';
					}
					break;
				}
				if (expEl) {
					expEl.style.display = '';
					const bar = expEl.querySelector('div');
					if (bar) {
						bar.style.width = `${Math.min(100, Math.floor((val1 * 100) / val2))}%`;
					}
					expEl.title = `${((val1 / val2) * 100).toFixed(1)}%`;
				}
				root.querySelectorAll(`.${type}_value`).forEach(el => {
					el.textContent = `${Math.min(100, (Math.floor((val1 * 1000) / val2) * 0.1).toFixed(1))}%`;
				});
				break;
			}

			case 'weight':
				root.querySelectorAll('.weight_value').forEach(el => {
					el.textContent = (val1 / 10) | 0;
				});
				root.querySelectorAll('.weight_total').forEach(el => {
					el.textContent = (val2 / 10) | 0;
				});
				root.querySelectorAll('.weight').forEach(el => {
					el.style.color = val1 < val2 / 2 ? '' : 'red';
					el.title = `${((val1 / val2) * 100).toFixed(1)}%`;
				});
				break;

			case 'hp':
			case 'sp': {
				const perc = Math.floor((val1 * 100) / val2);
				updateBar(root, type, val1, val2, perc < 25 ? 'red' : 'blue');
				break;
			}
			case 'ap': {
				if (!hasApBar) {
					break;
				}
				const perc = Math.floor((val1 * 100) / val2);
				updateBar(root, type, val1, val2, perc === 100 ? 'red' : 'blue');
				break;
			}
		}
	};

	/**
	 * Create component and export it
	 */
	return UIManager.addComponent(Component);
}
