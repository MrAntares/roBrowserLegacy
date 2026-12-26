/**
 * UI/Components/WinPopup/WinPopup.js
 *
 * Popup windows
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import htmlText from './WinPopup.html?raw';
import cssText from './WinPopup.css?raw';

/**
 * Create Component
 */
const WinPopup = new GUIComponent('WinPopup', cssText);

WinPopup.render = () => htmlText;

/**
 * Initialize popup
 * Positioning & layering are handled cleanly by :host CSS across desktop/mobile viewports.
 */
WinPopup.init = function init() {};

WinPopup.needFocus = true;
WinPopup.mouseMode = GUIComponent.MouseMode.FREEZE;

/**
 * Create component based on view file and export it
 */
export default UIManager.addComponent(WinPopup);