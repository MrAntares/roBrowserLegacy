/**
 * UI/Components/NavigationHelp/NavigationHelp.js
 *
 * How to use the navigation (UINavigationHelpWnd, WID_NAVIGATIONHELPWND),
 * opened and closed by the navigation's help button (ID_HELP): the
 * navigation help messages in a scrolling text viewer.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */
import DB from 'DB/DBManager.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import { HELP_SIZE, helpLines } from 'UI/Components/Navigation/NavigationSubWindows.js';
import 'UI/Elements/Elements.js';
import htmlText from './NavigationHelp.html?raw';
import cssText from './NavigationHelp.css?raw';

const NavigationHelp = new GUIComponent('NavigationHelp', cssText);

NavigationHelp.render = () => htmlText;

NavigationHelp.init = function init() {
	const root = this.getRoot();

	this.draggable(root.querySelector('.titlebar'));
	root.querySelector('.titlebar .close').addEventListener('click', () => this.remove());

	// The close button's tooltip: MSI_NAVIGATION_END
	root.querySelector('.titlebar .close').title = DB.getMessage(2202, '');
};

/**
 * OnCreate: fill the viewer. UIWindowMgr::MakeWindow puts the window at
 * (100, 100).
 */
NavigationHelp.onAppend = function onAppend() {
	const root = this.getRoot();
	const viewer = root.querySelector('.viewer');

	viewer.textContent = '';
	helpLines(id => DB.getMessage(id, '')).forEach(text => {
		const line = document.createElement('div');
		line.className = 'line';
		line.textContent = text;
		viewer.appendChild(line);
	});
	viewer.scrollTop = 0;

	this._host.style.left = '100px';
	this._host.style.top = '100px';
	this._host.style.width = `${HELP_SIZE.width}px`;
	this._host.style.height = `${HELP_SIZE.height}px`;
};

/**
 * ID_HELP: close the window if it is open, else open it
 */
NavigationHelp.toggle = function toggle() {
	if (this.__active) {
		this.remove();
	} else {
		this.append();
	}
};

export default UIManager.addComponent(NavigationHelp);
