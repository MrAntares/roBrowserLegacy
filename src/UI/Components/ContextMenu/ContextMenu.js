/**
 * UI/Components/ContextMenu/ContextMenu.js
 *
 * Manage ContextMenu (right click on a target)
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Renderer from 'Renderer/Renderer.js';
import Mouse from 'Controls/MouseEventHandler.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import cssText from './ContextMenu.css?raw';

/**
 * Create Component
 */
const ContextMenu = new GUIComponent('ContextMenu', cssText);

/**
 * Render HTML
 */
ContextMenu.render = () => '<div id="ContextMenu"><div class="menu"></div></div>';

/**
 * @var {boolean} focus this UI
 */
ContextMenu.needFocus = true;

let _openedAt = 0;

/**
 * Initialize event handler
 */
ContextMenu.init = function init() {
	const root = this.getRoot();
	const overlay = root.querySelector('#ContextMenu');
	const menu = root.querySelector('.menu');

	const dismiss = () => {
		if (Date.now() - _openedAt < 280) {
			return;
		}
		ContextMenu.remove();
	};

	// Click/tap anywhere on the overlay → close
	overlay.addEventListener('mousedown', dismiss);
	overlay.addEventListener('touchstart', dismiss, { passive: true });

	// Prevent menu item clicks/taps from closing via overlay
	menu.addEventListener('mousedown', event => {
		event.stopImmediatePropagation();
	});
	menu.addEventListener('touchstart', event => {
		event.stopImmediatePropagation();
	}, { passive: true });
};

/**
 * Position menu at mouse/touch cursor and clamp inside viewport after items render
 */
ContextMenu.onAppend = function onAppend() {
	_openedAt = Date.now();
	const root = this.getRoot();
	const menu = root.querySelector('.menu');
	const viewW = window.innerWidth || Renderer.width;
	const viewH = window.innerHeight || Renderer.height;
	const anchorX = Mouse.screen.x;
	const anchorY = Mouse.screen.y;

	const applyClamp = (useAnchor) => {
		const width = menu.offsetWidth || 180;
		const height = menu.offsetHeight || 40;
		let x = useAnchor ? anchorX : (parseFloat(menu.style.left) || anchorX);
		let y = useAnchor ? anchorY : (parseFloat(menu.style.top) || anchorY);
		if (useAnchor && x + width > viewW - 8) {
			x = x - width;
		}
		if (useAnchor && y + height > viewH - 8) {
			y = y - height;
		}
		x = Math.max(8, Math.min(x, Math.max(8, viewW - width - 8)));
		y = Math.max(8, Math.min(y, Math.max(8, viewH - height - 8)));
		menu.style.top = `${Math.round(y)}px`;
		menu.style.left = `${Math.round(x)}px`;
	};

	applyClamp(true);
	const initTop = menu.style.top;
	const initLeft = menu.style.left;

	requestAnimationFrame(() => {
		if (!menu.isConnected) return;
		const overridden = menu.style.top !== initTop || menu.style.left !== initLeft;
		applyClamp(!overridden);
	});
};

/**
 * Clean up menu contents
 */
ContextMenu.onRemove = function onRemove() {
	const root = this.getRoot();
	root.querySelector('.menu').innerHTML = '';
};

/**
 * Add a clickable node to the context menu
 *
 * @param {string} text
 * @param {function} callback once clicked
 */
ContextMenu.addElement = function addElement(text, callback) {
	const root = this.getRoot();
	const item = document.createElement('div');
	item.textContent = text;
	item.addEventListener('click', () => {
		ContextMenu.remove();
		callback();
	});
	root.querySelector('.menu').appendChild(item);
};

/**
 * Add a delimiter to the links
 */
ContextMenu.nextGroup = function nextGroup() {
	const root = this.getRoot();
	root.querySelector('.menu').appendChild(document.createElement('hr'));
};

/**
 * Create component and export it
 */
export default UIManager.addComponent(ContextMenu);
