/**
 * UI/Components/CashShopIcon/CashShopIcon.js
 *
 * CashShop Icon (Draggable Touch + Mouse, Saved Position)
 *
 * @author Alisonrag
 */

import CashShop from 'UI/Components/CashShop/CashShop.js';
import Network from 'Network/NetworkManager.js';
import PACKETVER from 'Network/PacketVerManager.js';
import PACKET from 'Network/PacketStructure.js';
import Preferences from 'Core/Preferences.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import SafariSafeMode from 'UI/SafariSafeMode.js';
import 'UI/Elements/Elements.js';
import htmlText from './CashShopIcon.html?raw';
import cssText from './CashShopIcon.css?raw';

const CashShopIcon = new GUIComponent('CashShopIcon', cssText);

const _preferences = Preferences.get(
	'CashShopIcon',
	{
		x: null,
		y: null
	},
	1.0
);

CashShopIcon.render = () => htmlText;

function applySavedPosition() {
	if (!CashShopIcon._host || _preferences.x === null || _preferences.y === null) {
		return;
	}
	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;
	const padX = SafariSafeMode.isSafari() ? 16 : 4;
	const padY = SafariSafeMode.isSafari() ? 14 : 4;
	const left = Math.max(padX, Math.min(viewW - 44, Number(_preferences.x) || padX));
	const top = Math.max(padY, Math.min(viewH - 44, Number(_preferences.y) || 26));
	CashShopIcon._host.style.left = `${Math.round(left)}px`;
	CashShopIcon._host.style.top = `${Math.round(top)}px`;
	CashShopIcon._host.style.right = 'auto';
	CashShopIcon._host.style.bottom = 'auto';
}

CashShopIcon.init = function init() {
	const root = this.getRoot();
	SafariSafeMode.applyShadowClasses(root);
	const btn = root.querySelector('.cashshop-icon');
	if (!btn) {
		return;
	}

	['touchstart', 'touchmove', 'touchend', 'touchcancel', 'mousedown'].forEach(evt => {
		btn.addEventListener(evt, e => e.stopPropagation(), { passive: true });
	});

	let activeId = null;
	let startX = 0;
	let startY = 0;
	let origLeft = 0;
	let origTop = 0;
	let moved = false;

	btn.addEventListener('pointerdown', e => {
		if (e.button !== undefined && e.button !== 0) return;
		activeId = e.pointerId;
		moved = false;
		const rect = CashShopIcon._host.getBoundingClientRect();
		origLeft = rect.left;
		origTop = rect.top;
		startX = e.clientX;
		startY = e.clientY;
		try { btn.setPointerCapture(e.pointerId); } catch (_err) {}
		e.stopPropagation();
	});

	btn.addEventListener('pointermove', e => {
		if (activeId !== e.pointerId) return;
		const dx = e.clientX - startX;
		const dy = e.clientY - startY;
		if (!moved && Math.hypot(dx, dy) < 6) return;
		moved = true;
		const viewW = Renderer.width || window.innerWidth;
		const viewH = Renderer.height || window.innerHeight;
		const padX = SafariSafeMode.isSafari() ? 16 : 4;
		const padY = SafariSafeMode.isSafari() ? 14 : 4;
		const nextLeft = Math.max(padX, Math.min(viewW - 44, origLeft + dx));
		const nextTop = Math.max(padY, Math.min(viewH - 44, origTop + dy));
		CashShopIcon._host.style.left = `${Math.round(nextLeft)}px`;
		CashShopIcon._host.style.top = `${Math.round(nextTop)}px`;
		CashShopIcon._host.style.right = 'auto';
		CashShopIcon._host.style.bottom = 'auto';
		e.stopPropagation();
	});

	const finishDrag = e => {
		if (activeId !== e.pointerId) return;
		activeId = null;
		try { btn.releasePointerCapture(e.pointerId); } catch (_err) {}
		if (moved) {
			const rect = CashShopIcon._host.getBoundingClientRect();
			_preferences.x = Math.round(rect.left);
			_preferences.y = Math.round(rect.top);
			_preferences.save();
		} else if (e.type !== 'pointercancel') {
			onClickCashShopIcon();
		}
	};
	btn.addEventListener('pointerup', finishDrag);
	btn.addEventListener('pointercancel', finishDrag);

	if (!CashShopIcon._resizeBound) {
		CashShopIcon._resizeBound = true;
		window.addEventListener('resize', () => {
			if (CashShopIcon._host && CashShopIcon._host.isConnected) {
				applySavedPosition();
			}
		});
	}
};

CashShopIcon.onAppend = function onAppend() {
	SafariSafeMode.applyShadowClasses(this.getRoot());
	applySavedPosition();
};

function onClickCashShopIcon() {
	if (CashShop.ui.is(':visible')) {
		const pkt = new PACKET.CZ.CASH_SHOP_CLOSE();
		Network.sendPacket(pkt);
		CashShop.remove();
	} else {
		if (PACKETVER.value >= 20191224) {
			const pkt = new PACKET.CZ.SE_CASHSHOP_OPEN2();
			pkt.tab = 0;
			Network.sendPacket(pkt);
		} else {
			const pkt = new PACKET.CZ.SE_CASHSHOP_OPEN1();
			Network.sendPacket(pkt);
		}
	}
}

CashShopIcon.needFocus = false;
CashShopIcon.mouseMode = GUIComponent.MouseMode.CROSS;

export default UIManager.addComponent(CashShopIcon);
