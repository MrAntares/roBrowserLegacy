/**
 * UI/Components/NavigationRouteList/NavigationRouteList.js
 *
 * The route list (UINavigationRuideWnd, WID_NAVIGATIONRUIDEWND), opened and
 * closed by the navigation's route list button (NAVI_BUTTON_ROAD_LIST) while
 * a route is set: every link of the route, "map (x y)", then the
 * destination. It follows the route as it changes and closes when the
 * route is cleared.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */
import Client from 'Core/Client.js';
import DB from 'DB/DBManager.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import { getNavigationRoute } from 'UI/Components/Navigation/NavigationRouteState.js';
import { attachNaviScrollBar } from 'UI/Components/Navigation/NaviScrollBar.js';
import {
	ROUTE_ICONS,
	ROUTE_LIST_SIZE,
	routeListPosition,
	routeRows
} from 'UI/Components/Navigation/NavigationSubWindows.js';
import 'UI/Elements/Elements.js';
import htmlText from './NavigationRouteList.html?raw';
import cssText from './NavigationRouteList.css?raw';

const NavigationRouteList = new GUIComponent('NavigationRouteList', cssText);

NavigationRouteList.render = () => htmlText;

/** Icon URLs by kind, once loaded */
const _icons = {};

/** document listener for route changes, while open */
let _onRouteChanged = null;

NavigationRouteList.init = function init() {
	const root = this.getRoot();

	this.draggable(root.querySelector('.titlebar'));
	root.querySelector('.titlebar .close').addEventListener('click', () => this.remove());
	root.querySelector('.titlebar .close').title = DB.getMessage(3045, '');

	// UIListBox::OnLBtnDown selects the row; a double click (ID_SELECT_ITEM)
	// makes the window refresh, which clears it
	const list = root.querySelector('.list');
	list.addEventListener('mousedown', event => {
		const row = event.target.closest('.row');
		list.querySelectorAll('.row.selected').forEach(node => node.classList.remove('selected'));
		if (row) {
			row.classList.add('selected');
		}
	});
	list.addEventListener('dblclick', () => this.refresh());

	Object.keys(ROUTE_ICONS).forEach(kind => {
		Client.loadFile(DB.INTERFACE_PATH + ROUTE_ICONS[kind], uri => {
			_icons[kind] = uri;
			root.querySelectorAll(`.row .icon[data-kind="${kind}"]`).forEach(icon => {
				icon.style.backgroundImage = `url(${uri})`;
			});
		});
	});
};

NavigationRouteList.onAppend = function onAppend() {
	this._host.style.width = `${ROUTE_LIST_SIZE.width}px`;
	this._host.style.height = `${ROUTE_LIST_SIZE.height}px`;

	_onRouteChanged = () => {
		if (routeRows(getNavigationRoute()).length) {
			this.refresh();
		} else {
			this.remove();
		}
	};
	document.addEventListener('roBrowserNavigationRouteChanged', _onRouteChanged);

	this.refresh();
};

NavigationRouteList.onRemove = function onRemove() {
	if (_onRouteChanged) {
		document.removeEventListener('roBrowserNavigationRouteChanged', _onRouteChanged);
		_onRouteChanged = null;
	}
};

/**
 * RefreshRoute: the list again, from the current route
 */
NavigationRouteList.refresh = function refresh() {
	const list = this.getRoot().querySelector('.list');
	list.textContent = '';

	routeRows(getNavigationRoute()).forEach(({ icon, text }) => {
		const row = document.createElement('div');
		row.className = 'row';

		const image = document.createElement('div');
		image.className = 'icon';
		image.dataset.kind = icon;
		if (_icons[icon]) {
			image.style.backgroundImage = `url(${_icons[icon]})`;
		}

		row.appendChild(image);
		row.appendChild(document.createTextNode(text));
		list.appendChild(row);
	});

	// routeList->Clear() puts it back at the top
	if (!list._naviScroll) {
		list._naviScroll = attachNaviScrollBar(list);
	}
	list._naviScroll.scrollTo(0);
};

/**
 * NAVI_BUTTON_ROAD_LIST: close the window if it is open, else open it
 * beside the navigation window, when there is a route to show
 *
 * @param {HTMLElement} navigation - the navigation window's host
 */
NavigationRouteList.toggle = function toggle(navigation) {
	if (this.__active) {
		this.remove();
		return;
	}

	if (!routeRows(getNavigationRoute()).length) {
		return;
	}

	this.append();

	const rect = navigation.getBoundingClientRect();
	const { x, y } = routeListPosition(
		{ left: navigation.offsetLeft, top: navigation.offsetTop, width: rect.width },
		Renderer.width,
		Renderer.height
	);
	this._host.style.left = `${x}px`;
	this._host.style.top = `${y}px`;
};

/**
 * Close the window, if open (the route was cleared)
 */
NavigationRouteList.close = function close() {
	if (this.__active) {
		this.remove();
	}
};

export default UIManager.addComponent(NavigationRouteList);
