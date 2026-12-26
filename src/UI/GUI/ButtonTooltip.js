/**
 * UI/GUI/ButtonTooltip.js
 *
 * The text box the client shows above a button under the mouse
 * (on mouse hover): one box for the whole
 * game, 20px above the button, kept inside the screen.
 *
 * A window's close button shows the key that toggles the window
 * (as the client's hotkey.lub sets it), here read from
 * roBrowser's own key settings so a changed key shows the new one.
 * Minimize buttons stay quiet, except the basic info window's.
 */

import KEYS from 'Controls/KeyEventHandler.js';
import PerfProbe from 'Core/PerfProbe.js';
import ShortCutControls from 'Preferences/ShortCutControls.js';
import UIVersionManager from 'UI/UIVersionManager.js';

/**
 * The client's box: 0x88000000 behind, a 0x5C5C5C rim,
 * white text with a black shadow in the default font, drawn at (6, 4) in a
 * box of the text's width + 12 by its height (15 at 12px) + 8
 */
const BOX_STYLE = {
	position: 'fixed',
	zIndex: '2147483000',
	pointerEvents: 'none',
	display: 'none',
	whiteSpace: 'nowrap',
	fontFamily: 'Arial, "Liberation Sans", Arimo, sans-serif',
	fontSize: '12px',
	lineHeight: '15px',
	color: '#ffffff',
	textShadow: '1px 1px 0 #000000',
	background: 'rgba(0, 0, 0, 0.533)',
	border: '1px solid #5c5c5c',
	borderRadius: '3px',
	padding: '4px 5px 2px'
};

/** The client lifts the box 20px above the button */
const LIFT = 20;
/** and lets it go 3px past the screen edge */
const EDGE = 3;

let _box = null;
/** The button the shown tooltip belongs to */
let _owner = null;

function box() {
	if (!_box || !_box.isConnected) {
		_box = document.createElement('div');
		_box.className = 'ro-button-tooltip';
		Object.assign(_box.style, BOX_STYLE);
		document.body.appendChild(_box);
	}
	return _box;
}

/**
 * Show the tooltip with its top-left at x, y (page pixels), kept on screen
 *
 * @param {string} text
 * @param {number} x
 * @param {number} y
 * @return {HTMLElement|null}
 */
export function showButtonTooltip(text, x, y) {
	if (!text) {
		hideButtonTooltip();
		return null;
	}
	const el = box();
	el.textContent = text;
	el.style.display = 'block';
	const maxX = window.innerWidth - el.offsetWidth + EDGE;
	const maxY = window.innerHeight - el.offsetHeight + EDGE;
	el.style.left = `${Math.min(Math.max(x, -EDGE), maxX)}px`;
	el.style.top = `${Math.min(Math.max(y, -EDGE), maxY)}px`;
	return el;
}

export function hideButtonTooltip() {
	_owner = null;
	if (_box) {
		_box.style.display = 'none';
	}
}

/**
 * A window removed or hidden under the mouse sends its button no mouseleave:
 * while a tooltip shows, drop it once its button is gone from the screen
 */
function watchOwner() {
	if (!_owner) {
		return;
	}
	const perfOn = PerfProbe.enabled;
	const tipT0 = perfOn ? performance.now() : 0;
	if (!_owner.isConnected || _owner.getClientRects().length === 0) {
		hideButtonTooltip();
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.UI_TOOLTIP_RAF, tipT0);
		}
		return;
	}
	requestAnimationFrame(watchOwner);
	if (perfOn) {
		PerfProbe.endPhase(PerfProbe.PHASE.UI_TOOLTIP_RAF, tipT0);
	}
}

/**
 * Show a tooltip over a button while the mouse is on it
 *
 * @param {Element} button
 * @param {string|function():string} text the text, or a function asked on each hover
 */
export function attachButtonTooltip(button, text) {
	if (!button || button.__roTooltip) {
		return;
	}
	button.__roTooltip = true;
	button.addEventListener('mouseenter', () => {
		const value = typeof text === 'function' ? text() : text;
		const rect = button.getBoundingClientRect();
		if (showButtonTooltip(value, rect.left, rect.top - LIFT)) {
			const watching = _owner !== null;
			_owner = button;
			if (!watching) {
				requestAnimationFrame(watchOwner);
			}
		}
	});
	button.addEventListener('mouseleave', hideButtonTooltip);
	button.addEventListener('mousedown', hideButtonTooltip);
}

/**
 * A key and its modifiers, as one string
 *
 * @param {?object} key - {key, alt, ctrl, shift}
 * @return {string}
 */
function comboOf(key) {
	return key && key.key ? `${key.key}-${!!key.alt}-${!!key.ctrl}-${!!key.shift}` : '';
}

/**
 * The key bound to a window command, as the client writes it ("Alt + E")
 *
 * @param {string} component public name ('Inventory', not 'InventoryV3')
 * @param {string} cmd
 * @return {string} '' when no key is bound
 */
export function shortcutText(component, cmd) {
	const shortcuts = Object.values(ShortCutControls.ShortCuts || {});
	for (const shortcut of shortcuts) {
		if (!shortcut || shortcut.component !== component || shortcut.cmd !== cmd) {
			continue;
		}
		const key = shortcut.cust || shortcut.init;
		if (!key) {
			return '';
		}
		// The key goes to the last shortcut bound to it (BattleMode's key
		// table): name it only when that is this one
		const combo = comboOf(key);
		let owner = null;
		for (const other of shortcuts) {
			if (other && comboOf(other.cust || other.init) === combo) {
				owner = other;
			}
		}
		if (owner && (owner.component !== component || owner.cmd !== cmd)) {
			return '';
		}
		const name = KEYS.toReadableKey(parseInt(key.key, 10));
		if (!name) {
			return '';
		}
		const parts = [];
		if (key.ctrl) {
			parts.push('Ctrl');
		}
		if (key.alt) {
			parts.push('Alt');
		}
		if (key.shift) {
			parts.push('Shift');
		}
		parts.push(name);
		return parts.join(' + ');
	}
	return '';
}

/**
 * The public name a versioned window answers to ('InventoryV3' -> 'Inventory')
 *
 * @param {string} name
 * @return {string}
 */
export function publicName(name) {
	return UIVersionManager.getPublicName(name) || name;
}

/**
 * Give a window's close button (and the basic info window's minimize button)
 * the key that does the same
 *
 * @param {object} component a GUIComponent
 */
export function attachFrameTooltips(component) {
	const root = component.getRoot && component.getRoot();
	if (!root) {
		return;
	}
	const name = () => publicName(component.name);
	root.querySelectorAll('.close').forEach(button => {
		attachButtonTooltip(button, () => shortcutText(name(), 'TOGGLE'));
	});
	// the basic info window's minimize button is its top bar's right button
	root.querySelectorAll('.mini, .topbar > .right').forEach(button => {
		attachButtonTooltip(button, () => (name() === 'BasicInfo' ? shortcutText('BasicInfo', 'EXTEND') : ''));
	});
}
