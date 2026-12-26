/**
 * UI/Components/ShortCutOption/ShortCutOption.js
 *
 * Short Cut Settings
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 */

import KEYS from 'Controls/KeyEventHandler.js';
import Preferences from 'Core/Preferences.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import ShortCutControls from 'Preferences/ShortCutControls.js';
import BattleMode from 'Controls/BattleMode.js';
import htmlText from './ShortCutOption.html?raw';
import cssText from './ShortCutOption.css?raw';
import Controls from 'Preferences/Controls.js';

const ShortCutOption = new GUIComponent('ShortCutOption', cssText);

const ShortCuts = ShortCutControls.ShortCuts;
let ShortCutsTemp = {};

ShortCutOption.isCapturing = false;

/**
 * @var {Preferences} structure
 */
const _preferences = Preferences.get(
	'ShortCutOption',
	{
		x: 240,
		y: 120
	},
	1.0
);

/**
 * Render HTML
 */
ShortCutOption.render = () => htmlText;

/**
 * Format keybind label for display
 */
function formatShortcut(sc) {
	const key = getKey(sc);
	if (!key) {
		return 'N/A';
	}
	return (
		(getAlt(sc) ? 'ALT + ' : '') +
		(getCtrl(sc) ? 'CTRL + ' : '') +
		(getShift(sc) ? 'SHIFT + ' : '') +
		KEYS.toReadableKey(parseInt(key, 10))
	);
}

/**
 * Update capture hint banner and Apply button highlight
 */
function updateCaptureState(active) {
	ShortCutOption.isCapturing = !!active;
	const root = ShortCutOption.getRoot();
	if (!root) {
		return;
	}
	const panel = root.querySelector('#ShortCutOption');
	const hintText = root.querySelector('.hint-text');
	if (panel) {
		panel.classList.toggle('is-capturing', ShortCutOption.isCapturing);
	}
	if (hintText) {
		hintText.textContent = ShortCutOption.isCapturing
			? 'Press any key combo to bind — ESC to clear'
			: 'Click a keybind slot to rebind';
	}
}

function updateDirtyIndicator() {
	const root = ShortCutOption.getRoot();
	if (!root) {
		return;
	}
	const okBtn = root.querySelector('.button.ok');
	if (okBtn) {
		okBtn.classList.toggle('has-changes', Object.keys(ShortCutsTemp).length > 0);
	}
}

/**
 * Sync gamepad inputs & slider fills with Controls preferences
 */
function syncGamepadUI() {
	const root = ShortCutOption.getRoot();
	if (!root) {
		return;
	}

	const targetEl = root.querySelector('.attackTargetMode');
	if (targetEl && Controls.attackTargetMode !== undefined) {
		targetEl.value = String(Controls.attackTargetMode);
	}

	const quickEl = root.querySelector('.joyQuick');
	if (quickEl && Controls.joyQuick !== undefined) {
		quickEl.value = String(Controls.joyQuick);
	}

	const senseEl = root.querySelector('.joySense');
	const senseValEl = root.querySelector('.joySense-value');
	if (senseEl) {
		const sense = Controls.joySense !== undefined ? Number(Controls.joySense) : Number(senseEl.value);
		senseEl.value = sense;
		const pct = ((sense - 1) / 99) * 100;
		senseEl.style.setProperty('--fill', Math.max(0, Math.min(100, pct)) + '%');
		if (senseValEl) {
			senseValEl.textContent = String(Math.round(sense));
		}
	}

	const deadEl = root.querySelector('.joyDeadline');
	const deadValEl = root.querySelector('.joyDeadline-value');
	if (deadEl) {
		const dead = Controls.joyDeadline !== undefined ? Number(Controls.joyDeadline) : Number(deadEl.value);
		deadEl.value = dead;
		const pct = dead * 100;
		deadEl.style.setProperty('--fill', Math.max(0, Math.min(100, pct)) + '%');
		if (deadValEl) {
			deadValEl.textContent = dead.toFixed(2);
		}
	}

	const disableVM = root.querySelector('.joyDisableVirtualMouse');
	if (disableVM && Controls.joyDisableVirtualMouse !== undefined) {
		disableVM.checked = !!Controls.joyDisableVirtualMouse;
	}

	const reverseStick = root.querySelector('.joyReverseStick');
	if (reverseStick && Controls.joyReverseStick !== undefined) {
		reverseStick.checked = !!Controls.joyReverseStick;
	}

	const autoHide = root.querySelector('.joyAutoHide');
	if (autoHide && Controls.joyAutoHide !== undefined) {
		autoHide.checked = !!Controls.joyAutoHide;
	}
}

/**
 * Clamp window position safely inside viewport
 */
function positionWindow() {
	if (!ShortCutOption._host) {
		return;
	}
	const rect = ShortCutOption._host.getBoundingClientRect();
	const width = rect.width || 470;
	const height = rect.height || 480;
	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;

	const x = Math.min(Math.max(10, _preferences.x), Math.max(10, viewW - width - 10));
	const y = Math.min(Math.max(10, _preferences.y), Math.max(10, viewH - height - 10));

	ShortCutOption._host.style.left = Math.round(x) + 'px';
	ShortCutOption._host.style.top = Math.round(y) + 'px';
	ShortCutOption._host.style.zIndex = 100;
}

/**
 * Initialize UI
 */
ShortCutOption.init = function () {
	const root = this.getRoot();

	function bindCloseBtn(btn) {
		if (!btn) {
			return;
		}
		btn.addEventListener('mousedown', function (e) {
			e.stopImmediatePropagation();
		});
		btn.addEventListener('click', function (e) {
			e.stopImmediatePropagation();
			ShortCutOption.remove();
		});
	}

	bindCloseBtn(root.querySelector('.titlebar .close'));
	bindCloseBtn(root.querySelector('.button.close'));

	root.querySelectorAll('.tabs button').forEach(function (btn) {
		btn.addEventListener('click', function () {
			root.querySelectorAll('td.selected').forEach(function (el) {
				el.classList.remove('selected');
			});
			updateCaptureState(false);

			root.querySelectorAll('.selectedtab').forEach(function (el) {
				el.classList.remove('selectedtab');
			});
			const tab = this.dataset.index;
			root.querySelectorAll('.' + tab).forEach(function (el) {
				el.classList.add('selectedtab');
			});
		});
	});

	root.querySelectorAll('td').forEach(function (td) {
		td.addEventListener('click', function () {
			if (this.classList.contains('customize')) {
				const alreadySelected = this.classList.contains('selected');
				root.querySelectorAll('td.selected').forEach(function (el) {
					el.classList.remove('selected');
				});
				if (!alreadySelected) {
					this.classList.add('selected');
					updateCaptureState(true);
				} else {
					updateCaptureState(false);
				}
			} else {
				root.querySelectorAll('td.selected').forEach(function (el) {
					el.classList.remove('selected');
				});
				updateCaptureState(false);
			}
		});
	});

	// Gamepad bindings
	const bindEvent = function (selector, eventName, handler) {
		const el = root.querySelector(selector);
		if (el) el.addEventListener(eventName, handler);
	};

	bindEvent('.attackTargetMode', 'change', onUpdateTargetOption);
	bindEvent('.joyQuick', 'change', onUpdateJoyQuick);
	bindEvent('.joySense', 'input', onPreviewSense);
	bindEvent('.joySense', 'change', onUpdateSense);
	bindEvent('.joyDeadline', 'input', onPreviewJoyDeadline);
	bindEvent('.joyDeadline', 'change', onUpdateJoyDeadline);
	bindEvent('.joyReverseStick', 'change', onUpdateReverseStick);
	bindEvent('.joyAutoHide', 'change', onUpdateAutoHide);
	bindEvent('.joyDisableVirtualMouse', 'change', onUpdateDisableVirtualMouse);

	const resetBtn = root.querySelector('.button.reset');
	if (resetBtn) {
		resetBtn.addEventListener('click', function () {
			resetKeysToDefault();
		});
	}

	const okBtn = root.querySelector('.button.ok');
	if (okBtn) {
		okBtn.addEventListener('click', function () {
			applySettings();
		});
	}

	const cancelBtn = root.querySelector('.button.cancel');
	if (cancelBtn) {
		cancelBtn.addEventListener('click', function () {
			cancelSettings();
		});
	}

	updateKeyList();
	syncGamepadUI();
	this.draggable('.titlebar');
};

/**
 * Apply preferences once append to body
 */
ShortCutOption.onAppend = function () {
	updateKeyList();
	syncGamepadUI();
	updateCaptureState(false);
	updateDirtyIndicator();
	positionWindow();
};

/**
 * Remove from window (and so clean up)
 */
ShortCutOption.onRemove = function () {
	const root = this.getRoot();
	if (root) {
		root.querySelectorAll('td.selected').forEach(function (el) {
			el.classList.remove('selected');
		});
	}
	updateCaptureState(false);

	const x = parseInt(this._host.style.left, 10);
	const y = parseInt(this._host.style.top, 10);
	if (!isNaN(x)) _preferences.x = x;
	if (!isNaN(y)) _preferences.y = y;
	_preferences.save();
};

/**
 * Checks if there is a match in the temporary settings
 * Returns the name of the conflicting shortcut, or false if no conflict
 */
function tempMatch(key) {
	const TempState = {};
	let matchSC = false;

	Object.keys(ShortCuts).forEach(function (SC) {
		if (ShortCuts[SC].cust) {
			TempState[SC] = {
				key: ShortCuts[SC].cust.key,
				alt: ShortCuts[SC].cust.alt,
				ctrl: ShortCuts[SC].cust.ctrl,
				shift: ShortCuts[SC].cust.shift
			};
		} else {
			TempState[SC] = {
				key: ShortCuts[SC].init.key,
				alt: ShortCuts[SC].init.alt,
				ctrl: ShortCuts[SC].init.ctrl,
				shift: ShortCuts[SC].init.shift
			};
		}
	});

	Object.keys(ShortCutsTemp).forEach(function (SC) {
		if (ShortCutsTemp[SC].cust) {
			TempState[SC] = {
				key: ShortCutsTemp[SC].cust.key,
				alt: ShortCutsTemp[SC].cust.alt,
				ctrl: ShortCutsTemp[SC].cust.ctrl,
				shift: ShortCutsTemp[SC].cust.shift
			};
		} else {
			TempState[SC] = {
				key: ShortCuts[SC].init.key,
				alt: ShortCuts[SC].init.alt,
				ctrl: ShortCuts[SC].init.ctrl,
				shift: ShortCuts[SC].init.shift
			};
		}
	});

	Object.keys(TempState).every(function (SC) {
		if (TempState[SC]) {
			if (
				TempState[SC].key == key &&
				TempState[SC].alt == KEYS.ALT &&
				TempState[SC].ctrl == KEYS.CTRL &&
				TempState[SC].shift == KEYS.SHIFT
			) {
				matchSC = SC;
				return false;
			}
		}
		return true;
	});

	return matchSC;
}

/**
 * Process key
 *
 * @param {object} event
 */
ShortCutOption.onKeyDown = function (event) {
	if (ShortCutOption.isCapturing) {
		if (16 != event.which && 17 != event.which && 18 != event.which) {
			const root = ShortCutOption.getRoot();
			const box = root.querySelector('td.selected');
			const currentSC = box ? box.dataset.button : null;

			if (!box || !currentSC || !ShortCuts[currentSC]) {
				if (box) {
					console.warn('Shortcut "' + currentSC + '" is not defined in ShortCutControls');
				}
				root.querySelectorAll('td.selected').forEach(function (el) {
					el.classList.remove('selected');
				});
				updateCaptureState(false);
				event.preventDefault();
				event.stopImmediatePropagation();
				return false;
			}

			if (event.which == 27) {
				// Escape — clear shortcut
				ShortCutsTemp[currentSC] = {
					cust: {
						key: '',
						alt: false,
						ctrl: false,
						shift: false
					}
				};
			} else {
				const conflictSC = tempMatch(event.which);

				if (conflictSC && conflictSC !== currentSC) {
					const oldKey = getKey(currentSC);
					const oldAlt = getAlt(currentSC);
					const oldCtrl = getCtrl(currentSC);
					const oldShift = getShift(currentSC);

					ShortCutsTemp[conflictSC] = {
						cust: {
							key: oldKey,
							alt: oldAlt,
							ctrl: oldCtrl,
							shift: oldShift
						}
					};

					const conflictCell = root.querySelector("td[data-button='" + conflictSC + "']");
					if (conflictCell) {
						const formatted = formatShortcut(conflictSC);
						conflictCell.classList.add('changed');
						conflictCell.classList.toggle('is-empty', formatted === 'N/A');
						conflictCell.textContent = formatted;
					}
				}

				ShortCutsTemp[currentSC] = {
					cust: {
						key: event.which,
						alt: KEYS.ALT,
						ctrl: KEYS.CTRL,
						shift: KEYS.SHIFT
					}
				};
			}

			const label = formatShortcut(currentSC);
			box.textContent = label;
			box.classList.toggle('is-empty', label === 'N/A');

			root.querySelectorAll('td.selected').forEach(function (el) {
				el.classList.add('changed');
				el.classList.remove('selected');
			});
			updateCaptureState(false);
			updateDirtyIndicator();

			event.preventDefault();
			event.stopImmediatePropagation();
			return false;
		}
	}
};

/**
 * Updates the key list on the UI
 */
function updateKeyList() {
	const root = ShortCutOption.getRoot();
	if (!root) {
		return;
	}
	const cells = root.querySelectorAll('td[data-button]');
	for (let i = 0; i < cells.length; i++) {
		const btnName = cells[i].dataset.button;
		const label = formatShortcut(btnName);
		cells[i].textContent = label;
		cells[i].classList.toggle('is-empty', label === 'N/A');
	}
}

/**
 * Resets key bindings to initial
 */
function resetKeysToDefault() {
	const root = ShortCutOption.getRoot();
	Object.keys(ShortCuts).forEach(function (SC) {
		ShortCutsTemp[SC] = { cust: false };
		const cell = root.querySelector("td[data-button='" + SC + "']");
		if (cell) {
			if (ShortCuts[SC].cust != ShortCutsTemp[SC].cust) {
				cell.classList.add('changed');
			} else {
				cell.classList.remove('changed');
			}
		}
	});
	updateKeyList();
	updateDirtyIndicator();
}

/**
 * Applies the key bindings
 */
function applySettings() {
	Object.keys(ShortCutsTemp).forEach(function (SC) {
		if (ShortCutsTemp[SC].cust) {
			ShortCuts[SC].cust = {
				key: ShortCutsTemp[SC].cust.key,
				alt: ShortCutsTemp[SC].cust.alt,
				ctrl: ShortCutsTemp[SC].cust.ctrl,
				shift: ShortCutsTemp[SC].cust.shift
			};
		} else {
			ShortCuts[SC].cust = false;
		}
	});

	ShortCutControls.save();
	BattleMode.reload();
	ShortCutsTemp = {};
	updateKeyList();
	updateDirtyIndicator();

	const root = ShortCutOption.getRoot();
	root.querySelectorAll('td.changed, td.selected').forEach(function (el) {
		el.classList.remove('changed');
		el.classList.remove('selected');
	});
	updateCaptureState(false);

	// Update ShortCut tooltips if the component is loaded
	const ShortCut = UIManager.getComponent('ShortCut');
	if (ShortCut && ShortCut.updateAllTooltips) {
		ShortCut.updateAllTooltips();
	}
}

/**
 * Cancels the key bindings
 */
function cancelSettings() {
	ShortCutsTemp = {};
	updateKeyList();
	updateDirtyIndicator();

	const root = ShortCutOption.getRoot();
	root.querySelectorAll('td.changed, td.selected').forEach(function (el) {
		el.classList.remove('changed');
		el.classList.remove('selected');
	});
	updateCaptureState(false);
}

/**
 * Get shortcut key setting
 */
function getKey(sc) {
	if (ShortCutsTemp[sc]) {
		return ShortCutsTemp[sc].cust ? ShortCutsTemp[sc].cust.key : ShortCuts[sc].init.key;
	} else if (ShortCuts[sc]) {
		return ShortCuts[sc].cust ? ShortCuts[sc].cust.key : ShortCuts[sc].init.key;
	}
	return false;
}

/**
 * Get shortcut alt setting
 */
function getAlt(sc) {
	if (ShortCutsTemp[sc]) {
		return ShortCutsTemp[sc].cust ? ShortCutsTemp[sc].cust.alt : ShortCuts[sc].init.alt;
	} else if (ShortCuts[sc]) {
		return ShortCuts[sc].cust ? ShortCuts[sc].cust.alt : ShortCuts[sc].init.alt;
	}
	return false;
}

/**
 * Get shortcut ctrl setting
 */
function getCtrl(sc) {
	if (ShortCutsTemp[sc]) {
		return ShortCutsTemp[sc].cust ? ShortCutsTemp[sc].cust.ctrl : ShortCuts[sc].init.ctrl;
	} else if (ShortCuts[sc]) {
		return ShortCuts[sc].cust ? ShortCuts[sc].cust.ctrl : ShortCuts[sc].init.ctrl;
	}
	return false;
}

/**
 * Get shortcut shift setting
 */
function getShift(sc) {
	if (ShortCutsTemp[sc]) {
		return ShortCutsTemp[sc].cust ? ShortCutsTemp[sc].cust.shift : ShortCuts[sc].init.shift;
	} else if (ShortCuts[sc]) {
		return ShortCuts[sc].cust ? ShortCuts[sc].cust.shift : ShortCuts[sc].init.shift;
	}
	return false;
}

// Gamepad handlers
function onUpdateTargetOption() {
	Controls.attackTargetMode = parseInt(this.value, 10);
	Controls.save();
}

function onPreviewSense() {
	Controls.joySense = parseFloat(this.value);
	syncGamepadUI();
}

function onUpdateSense() {
	Controls.joySense = parseFloat(this.value);
	Controls.save();
	syncGamepadUI();
}

function onUpdateJoyQuick() {
	Controls.joyQuick = parseInt(this.value, 10);
	Controls.save();
}

function onPreviewJoyDeadline() {
	Controls.joyDeadline = parseFloat(this.value);
	syncGamepadUI();
}

function onUpdateJoyDeadline() {
	Controls.joyDeadline = parseFloat(this.value);
	Controls.save();
	syncGamepadUI();
}

function onUpdateAutoHide() {
	Controls.joyAutoHide = !!this.checked;
	Controls.save();
}

function onUpdateReverseStick() {
	Controls.joyReverseStick = !!this.checked;
	Controls.save();
}

function onUpdateDisableVirtualMouse() {
	Controls.joyDisableVirtualMouse = !!this.checked;
	Controls.save();
}

ShortCutOption.mouseMode = GUIComponent.MouseMode.STOP;
ShortCutOption.needFocus = true;
export default UIManager.addComponent(ShortCutOption);