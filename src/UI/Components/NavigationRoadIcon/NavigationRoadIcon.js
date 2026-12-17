/**
 * UI/Components/NavigationRoadIcon/NavigationRoadIcon.js
 *
 * The road icon choice (UINavigationroadiconWnd, WID_NAVIGATIONROADICONWND),
 * opened and closed by the navigation's road icon button (ID_BUTTON1): eight
 * footstep styles; a click on one sets it and moves the frame to it, and
 * the window stays open.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */
import DB from 'DB/DBManager.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import {
	ROAD_ICON_SIZE,
	roadIconMarker,
	roadIconPosition,
	roadIconSlotAt
} from 'UI/Components/Navigation/NavigationSubWindows.js';
import 'UI/Elements/Elements.js';
import htmlText from './NavigationRoadIcon.html?raw';
import cssText from './NavigationRoadIcon.css?raw';

const NavigationRoadIcon = new GUIComponent('NavigationRoadIcon', cssText);

NavigationRoadIcon.render = () => htmlText;

/** The navigation's current icon and setter, given by toggle() */
let _current = () => 1;
let _select = () => {};

NavigationRoadIcon.init = function init() {
	const root = this.getRoot();
	const frame = root.querySelector('#NavigationRoadIcon');

	this.draggable(root.querySelector('.titlebar'));
	root.querySelector('.titlebar .close').addEventListener('click', () => this.remove());
	root.querySelector('.titlebar .close').title = DB.getMessage(3045, '');

	// OnLBtnUp: the slot under the pointer, if any
	frame.addEventListener('mouseup', event => {
		if (event.button !== 0) {
			return;
		}
		const rect = frame.getBoundingClientRect();
		const slot = roadIconSlotAt(event.clientX - rect.left, event.clientY - rect.top);
		if (slot) {
			_select(slot);
			this.placeMarker(slot);
		}
	});
};

NavigationRoadIcon.onAppend = function onAppend() {
	this._host.style.width = `${ROAD_ICON_SIZE.width}px`;
	this._host.style.height = `${ROAD_ICON_SIZE.height}px`;
	this.placeMarker(_current());
};

/**
 * Frame the chosen slot
 *
 * @param {number} slot - 1 to 8
 */
NavigationRoadIcon.placeMarker = function placeMarker(slot) {
	const marker = this.getRoot().querySelector('.marker');
	const { x, y } = roadIconMarker(slot);
	marker.style.left = `${x}px`;
	marker.style.top = `${y}px`;
};

/**
 * ID_BUTTON1: close the window if it is open, else open it over the
 * navigation window's bottom right corner
 *
 * @param {HTMLElement} navigation - the navigation window's host
 * @param {function(): number} current - the icon in use
 * @param {function(number)} select - set the icon
 */
NavigationRoadIcon.toggle = function toggle(navigation, current, select) {
	if (this.__active) {
		this.remove();
		return;
	}

	_current = current;
	_select = select;
	this.append();

	const rect = navigation.getBoundingClientRect();
	const { x, y } = roadIconPosition({
		left: navigation.offsetLeft,
		top: navigation.offsetTop,
		width: rect.width,
		height: rect.height
	});
	this._host.style.left = `${Math.max(0, x)}px`;
	this._host.style.top = `${Math.max(0, y)}px`;
};

export default UIManager.addComponent(NavigationRoadIcon);
