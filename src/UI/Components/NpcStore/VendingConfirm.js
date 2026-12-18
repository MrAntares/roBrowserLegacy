/**
 * UI/Components/NpcStore/VendingConfirm.js
 *
 * The total a vendor's cart costs, asked before buying
 * (UIMerchantItemPurchaseMSGWnd)
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import KEYS from 'Controls/KeyEventHandler.js';
import 'UI/Elements/Elements.js';
import htmlText from './VendingConfirm.html?raw';
import cssText from './VendingConfirm.css?raw';

const MSI_SHOP_ITEM_BAY_MAG2 = 2328; // " Zeny"

const VendingConfirm = new GUIComponent('VendingConfirm', cssText);

VendingConfirm.render = () => htmlText;
VendingConfirm.captureKeyEvents = true;

let _onBuy = null;

VendingConfirm.init = function init() {
	const root = this.getRoot();
	this.draggable(root.querySelector('.titlebar'));
	root.querySelector('.btn.buy').addEventListener('click', () => this.buy());
	root.querySelector('.btn.cancel').addEventListener('click', () => this.remove());
	root.querySelector('#VendingConfirm').addEventListener('mousedown', event => event.stopPropagation());
};

/**
 * Show the total: the window opens in the middle of the screen
 *
 * @param {number} total - price * count of the cart
 * @param {function} onBuy - sends the purchase
 */
VendingConfirm.open = function open(total, onBuy) {
	this.remove();
	_onBuy = onBuy;
	this.append();

	Object.assign(this._host.style, {
		left: Math.floor((Renderer.width - 300) / 2) + 'px',
		top: Math.floor((Renderer.height - 150) / 2) + 'px'
	});

	const grouped = String(total).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
	this.getRoot().querySelector('.second').textContent = grouped + DB.getMessage(MSI_SHOP_ITEM_BAY_MAG2, ' Zeny');
};

/**
 * Buy: ID_OK sends the cart, and both buttons close the window
 */
VendingConfirm.buy = function buy() {
	const onBuy = _onBuy;
	this.remove();
	if (onBuy) {
		onBuy();
	}
};

VendingConfirm.onRemove = function onRemove() {
	_onBuy = null;
};

VendingConfirm.onKeyDown = function onKeyDown(event) {
	if (event.which === KEYS.ESCAPE || event.key === 'Escape') {
		event.stopImmediatePropagation();
		this.remove();
		return false;
	}
	return true;
};

export default UIManager.addComponent(VendingConfirm);
