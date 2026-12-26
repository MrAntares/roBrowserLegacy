/**
 * UI/Components/Roulette/Roulette.js
 *
 * Roulette window
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author [Your Name]
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import Preferences from 'Core/Preferences.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import PACKETVER from 'Network/PacketVerManager.js';
import htmlText from './Roulette.html?raw';
import cssText from './Roulette.css?raw';

/**
 * Create Component
 */
const Roulette = new GUIComponent('Roulette', cssText);

/**
 * Render HTML
 */
Roulette.render = () => htmlText;

/**
 * @var {Preferences} structure
 */
const _preferences = Preferences.get(
	'Roulette',
	{
		x: 200,
		y: 200,
		show: false,
		iconX: null,
		iconY: null
	},
	1.0
);

/**
 * @var {object} Roulette data
 */
const _rouletteInfo = {
	step: 0,
	idx: 0,
	goldPoint: 0,
	silverPoint: 0,
	bronzePoint: 0,
	additionItemID: 0,
	items: []
};

/**
 * @var {boolean} Is spinning
 */
let _isSpinning = false;

/**
 * Initialize UI
 */
Roulette.init = function init() {
	const root = this.getRoot();

	root.querySelector('.close').addEventListener('click', () => {
		Roulette.onClose();
	});

	root.querySelector('.btn-close').addEventListener('click', () => {
		Roulette.onClose();
	});

	root.querySelector('.btn-spin').addEventListener('click', () => {
		if (!_isSpinning) {
			Roulette.onSpin();
		}
	});

	root.querySelector('.btn-info').addEventListener('click', () => {
		Roulette.onInfo();
	});

	const titlebar = root.querySelector('.titlebar');
	if (titlebar) {
		let activeId = null;
		let startX = 0;
		let startY = 0;
		let origLeft = 0;
		let origTop = 0;
		let moved = false;

		const onWinMove = e => {
			if (activeId !== e.pointerId) return;
			e.preventDefault();
			moved = true;
			const viewW = Renderer.width || window.innerWidth;
			const viewH = Renderer.height || window.innerHeight;
			const w = Roulette._host.offsetWidth || 340;
			const h = Roulette._host.offsetHeight || 300;
			const nextLeft = Math.max(4, Math.min(viewW - w - 4, origLeft + (e.clientX - startX)));
			const nextTop = Math.max(4, Math.min(viewH - h - 4, origTop + (e.clientY - startY)));
			Roulette._host.style.left = `${Math.round(nextLeft)}px`;
			Roulette._host.style.top = `${Math.round(nextTop)}px`;
		};

		const finishWinDrag = e => {
			if (activeId === null) return;
			if (e && e.pointerId !== undefined && activeId !== e.pointerId) return;
			const pid = activeId;
			activeId = null;
			window.removeEventListener('pointermove', onWinMove);
			window.removeEventListener('pointerup', finishWinDrag);
			window.removeEventListener('pointercancel', finishWinDrag);
			window.removeEventListener('blur', finishWinDrag);
			try { titlebar.releasePointerCapture(pid); } catch (_err) {}
			if (moved && Roulette._host) {
				const rect = Roulette._host.getBoundingClientRect();
				_preferences.x = Math.round(rect.left);
				_preferences.y = Math.round(rect.top);
				_preferences.save();
			}
		};

		titlebar.addEventListener('pointerdown', e => {
			if (e.button !== undefined && e.button !== 0) return;
			if (e.target && e.target.closest('button, .close')) return;
			e.preventDefault();
			e.stopPropagation();
			activeId = e.pointerId;
			moved = false;
			const rect = Roulette._host.getBoundingClientRect();
			origLeft = rect.left;
			origTop = rect.top;
			startX = e.clientX;
			startY = e.clientY;
			try { titlebar.setPointerCapture(e.pointerId); } catch (_err) {}
			window.addEventListener('pointermove', onWinMove);
			window.addEventListener('pointerup', finishWinDrag);
			window.addEventListener('pointercancel', finishWinDrag);
			window.addEventListener('blur', finishWinDrag);
			Roulette.focus();
		});
	}
};

/**
 * @var {number} Timeout ID for server response
 */
let _responseTimeout = null;

/**
 * Click on roulette icon
 */
function onClickIcon() {
	if (Roulette._host.style.display !== 'none') {
		Roulette.onClose();
		return;
	}

	const pkt = new PACKET.CZ.REQ_OPEN_ROULETTE();
	Network.sendPacket(pkt);

	if (_responseTimeout) {
		clearTimeout(_responseTimeout);
	}

	_responseTimeout = setTimeout(() => {
		_responseTimeout = null;
	}, 2000);
}

/**
 * Once append to the DOM
 */
Roulette.onAppend = function onAppend() {
	this._host.style.top = Math.min(Math.max(0, _preferences.y), Renderer.height - this._host.offsetHeight) + 'px';
	this._host.style.left = Math.min(Math.max(0, _preferences.x), Renderer.width - this._host.offsetWidth) + 'px';

	if (!_preferences.show) {
		this._host.style.display = 'none';
	}

	if (ROConfig.enableRoulette === false) {
		return;
	}

	if (PACKETVER.value < 20141008) {
		return;
	}

	addRouletteIcon();
};

/**
 * @var {HTMLButtonElement|null} Standalone roulette icon (light DOM)
 */
let _iconBtn = null;

/**
 * Create the roulette icon as a standalone light-DOM button.
 */
function addRouletteIcon() {
	if (_iconBtn) {
		return;
	}
	_iconBtn = document.createElement('button');
	_iconBtn.className = 'rouletteIcon';
	_iconBtn.title = 'Attack System';
	const rIconStyle = {
		position: 'fixed',
		top: '68px',
		right: '158px',
		width: '36px',
		height: '36px',
		padding: '0',
		borderRadius: '8px',
		backgroundColor: 'rgba(240, 249, 255, 0.84)',
		border: '1.5px solid rgba(56, 189, 248, 0.78)',
		color: '#0369a1',
		boxShadow: '0 3px 10px rgba(8, 47, 73, 0.22)',
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'center',
		zIndex: '46',
		cursor: 'grab',
		touchAction: 'none',
		userSelect: 'none',
		webkitUserSelect: 'none',
		transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease'
	};
	if (_preferences.iconX !== null && _preferences.iconY !== null) {
		const viewW = Renderer.width || window.innerWidth;
		const viewH = Renderer.height || window.innerHeight;
		rIconStyle.left = `${Math.max(4, Math.min(viewW - 40, Number(_preferences.iconX) || 0))}px`;
		rIconStyle.top = `${Math.max(4, Math.min(viewH - 40, Number(_preferences.iconY) || 68))}px`;
		rIconStyle.right = 'auto';
	}
	Object.assign(_iconBtn.style, rIconStyle);

	_iconBtn.innerHTML = `
		<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
			<polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5"/>
			<line x1="13" y1="19" x2="19" y2="13"/>
			<line x1="16" y1="16" x2="20" y2="20"/>
			<line x1="19" y1="21" x2="21" y2="19"/>
			<polyline points="14.5 6.5 18 3 21 3 21 6 17.5 9.5"/>
			<line x1="5" y1="14" x2="9" y2="18"/>
			<line x1="7" y1="17" x2="4" y2="20"/>
			<line x1="3" y1="19" x2="5" y2="21"/>
		</svg>
	`;

	_iconBtn.addEventListener('mouseenter', () => {
		_iconBtn.style.backgroundColor = '#0284c7';
		_iconBtn.style.borderColor = '#7dd3fc';
		_iconBtn.style.color = '#ffffff';
	});
	_iconBtn.addEventListener('mouseleave', () => {
		_iconBtn.style.backgroundColor = 'rgba(240, 249, 255, 0.84)';
		_iconBtn.style.borderColor = 'rgba(56, 189, 248, 0.78)';
		_iconBtn.style.color = '#0369a1';
	});

	_iconBtn.addEventListener('mousedown', e => e.stopPropagation());
	_iconBtn.addEventListener('click', e => {
		e.preventDefault();
		e.stopPropagation();
	});

	let iconPtrId = null;
	let iconStartX = 0;
	let iconStartY = 0;
	let iconOrigLeft = 0;
	let iconOrigTop = 0;
	let iconMoved = false;

	const clampIconToViewport = () => {
		if (!_iconBtn) return;
		if (_preferences.iconX === null || _preferences.iconY === null) return;
		const viewW = Renderer.width || window.innerWidth;
		const viewH = Renderer.height || window.innerHeight;
		_iconBtn.style.left = `${Math.max(4, Math.min(viewW - 40, Number(_preferences.iconX) || 0))}px`;
		_iconBtn.style.top = `${Math.max(4, Math.min(viewH - 40, Number(_preferences.iconY) || 68))}px`;
		_iconBtn.style.right = 'auto';
	};

	const onIconMove = e => {
		if (iconPtrId !== e.pointerId || !_iconBtn) return;
		const dx = e.clientX - iconStartX;
		const dy = e.clientY - iconStartY;
		if (!iconMoved && Math.hypot(dx, dy) < 6) return;
		iconMoved = true;
		e.preventDefault();
		const viewW = Renderer.width || window.innerWidth;
		const viewH = Renderer.height || window.innerHeight;
		const nextLeft = Math.max(4, Math.min(viewW - 40, iconOrigLeft + dx));
		const nextTop = Math.max(4, Math.min(viewH - 40, iconOrigTop + dy));
		_iconBtn.style.left = `${Math.round(nextLeft)}px`;
		_iconBtn.style.top = `${Math.round(nextTop)}px`;
		_iconBtn.style.right = 'auto';
	};

	const finishIconDrag = e => {
		if (iconPtrId === null) return;
		if (e && e.pointerId !== undefined && iconPtrId !== e.pointerId) return;
		const pid = iconPtrId;
		const wasCancel = e && (e.type === 'pointercancel' || e.type === 'blur');
		iconPtrId = null;
		window.removeEventListener('pointermove', onIconMove);
		window.removeEventListener('pointerup', finishIconDrag);
		window.removeEventListener('pointercancel', finishIconDrag);
		window.removeEventListener('blur', finishIconDrag);
		if (_iconBtn) {
			_iconBtn.style.cursor = 'grab';
			try { _iconBtn.releasePointerCapture(pid); } catch (_err) {}
		}
		if (iconMoved && _iconBtn) {
			const rect = _iconBtn.getBoundingClientRect();
			_preferences.iconX = Math.round(rect.left);
			_preferences.iconY = Math.round(rect.top);
			_preferences.save();
		} else if (!wasCancel) {
			onClickIcon();
		}
	};

	_iconBtn.addEventListener('pointerdown', e => {
		if (e.button !== undefined && e.button !== 0) return;
		e.preventDefault();
		e.stopPropagation();
		iconPtrId = e.pointerId;
		iconMoved = false;
		const rect = _iconBtn.getBoundingClientRect();
		iconOrigLeft = rect.left;
		iconOrigTop = rect.top;
		iconStartX = e.clientX;
		iconStartY = e.clientY;
		_iconBtn.style.cursor = 'grabbing';
		try { _iconBtn.setPointerCapture(e.pointerId); } catch (_err) {}
		window.addEventListener('pointermove', onIconMove);
		window.addEventListener('pointerup', finishIconDrag);
		window.addEventListener('pointercancel', finishIconDrag);
		window.addEventListener('blur', finishIconDrag);
	});

	window.addEventListener('resize', clampIconToViewport);
	window.addEventListener('orientationchange', clampIconToViewport);
	_iconBtn._cleanupDrag = () => {
		finishIconDrag({ type: 'blur' });
		window.removeEventListener('resize', clampIconToViewport);
		window.removeEventListener('orientationchange', clampIconToViewport);
	};
	document.body.appendChild(_iconBtn);
}

/**
 * Remove from DOM
 */
Roulette.onRemove = function onRemove() {
	if (_iconBtn) {
		if (typeof _iconBtn._cleanupDrag === 'function') {
			_iconBtn._cleanupDrag();
		}
		_iconBtn.remove();
		_iconBtn = null;
	}
	_preferences.show = this._host.style.display !== 'none';
	_preferences.x = parseInt(this._host.style.left, 10);
	_preferences.y = parseInt(this._host.style.top, 10);
	_preferences.save();
};

/**
 * Open Roulette Window
 */
Roulette.onOpen = function onOpen(pkt) {
	if (pkt) {
		_rouletteInfo.step = pkt.step || 0;
		_rouletteInfo.idx = pkt.idx || 0;
		_rouletteInfo.goldPoint = pkt.goldPoint || 0;
		_rouletteInfo.silverPoint = pkt.silverPoint || 0;
		_rouletteInfo.bronzePoint = pkt.bronzePoint || 0;
		_rouletteInfo.additionItemID = pkt.additionItemID || 0;
	}

	this._host.style.display = '';
	this.updateUI();
	this.focus();
};

/**
 * Close Roulette Window
 */
Roulette.onClose = function onClose() {
	Roulette._host.style.display = 'none';

	const pkt = new PACKET.CZ.REQ_CLOSE_ROULETTE();
	Network.sendPacket(pkt);
};

/**
 * Request to spin the roulette
 */
Roulette.onSpin = function onSpin() {
	if (_isSpinning) {
		return;
	}

	const pkt = new PACKET.CZ.REQ_GENERATE_ROULETTE();
	Network.sendPacket(pkt);
};

/**
 * Handle roulette item list response
 */
Roulette.onRouletteInfo = function onRouletteInfo(pkt) {
	if (pkt && pkt.items) {
		_rouletteInfo.items = pkt.items;
		_rouletteInfo.serial = pkt.serial;
	}

	Roulette.generateWheelSlots();
};

/**
 * Show info window
 */
Roulette.onInfo = function onInfo() {
	// TODO: Show information about roulette
};

/**
 * Update UI with current roulette data
 */
Roulette.updateUI = function updateUI() {
	const root = this.getRoot();

	this.generateWheelSlots();

	const btnSpin = root.querySelector('.btn-spin');
	if (btnSpin) {
		btnSpin.disabled = _isSpinning;
	}
};

/**
 * Generate wheel slots from items
 */
Roulette.generateWheelSlots = function generateWheelSlots() {
	const root = this.getRoot();
	const wheelSlots = root.querySelector('.wheel-slots');
	if (!wheelSlots) {
		return;
	}
	wheelSlots.innerHTML = '';

	const items = _rouletteInfo.items || [];
	const numSlots = items.length || 10;

	for (let i = 0; i < numSlots; i++) {
		const angle = (360 / numSlots) * i;
		const distance = 120;
		const radian = (angle - 90) * (Math.PI / 180);

		const x = distance * Math.cos(radian);
		const y = distance * Math.sin(radian);

		const slot = document.createElement('div');
		slot.className = 'wheel-slot';
		slot.setAttribute('data-index', i);
		Object.assign(slot.style, {
			transform: `translate(${x}px, ${y}px) rotate(${angle}deg)`
		});

		if (items[i]) {
			const itemId = items[i].itemId || items[i].item_id || items[i].ItemID;
			if (itemId) {
				Client.loadFile(DB.INTERFACE_PATH + `item/${itemId}.bmp`, function (data) {
					const icon = document.createElement('div');
					icon.className = 'item-icon';
					icon.style.backgroundImage = `url(${data})`;
					slot.appendChild(icon);
				});
			}
		}

		wheelSlots.appendChild(slot);
	}
};

/**
 * Start spinning animation
 */
Roulette.startSpin = function startSpin(resultIndex) {
	if (_isSpinning) {
		return;
	}

	_isSpinning = true;
	const root = this.getRoot();
	const btnSpin = root.querySelector('.btn-spin');
	if (btnSpin) {
		btnSpin.disabled = true;
	}

	const wheelSlots = root.querySelector('.wheel-slots');
	if (!wheelSlots) {
		_isSpinning = false;
		if (btnSpin) {
			btnSpin.disabled = false;
		}
		return;
	}
	const numSlots = _rouletteInfo.items.length || 10;
	const degreesPerSlot = 360 / numSlots;

	const targetRotation = 360 * 5 + resultIndex * degreesPerSlot;

	wheelSlots.style.transform = `translate(-50%, -50%) rotate(${targetRotation}deg)`;

	setTimeout(() => {
		_isSpinning = false;
		const r = Roulette.getRoot();
		const btn = r.querySelector('.btn-spin');
		if (btn) {
			btn.disabled = false;
		}
		Roulette.showResult(resultIndex);
	}, 3000);
};

/**
 * Show result after spin
 */
Roulette.showResult = function showResult(resultIndex) {
	const root = this.getRoot();
	const resultDisplay = root.querySelector('.result-item');
	if (!resultDisplay) {
		return;
	}
	resultDisplay.innerHTML = '';

	if (_rouletteInfo.items[resultIndex]) {
		const item = _rouletteInfo.items[resultIndex];
		const itemId = item.itemId || item.item_id || item.ItemID;

		if (itemId) {
			Client.loadFile(DB.INTERFACE_PATH + `item/${itemId}.bmp`, function (data) {
				resultDisplay.style.backgroundImage = `url(${data})`;
			});
		}
	}
};

/**
 * Handle roulette result from server
 */
Roulette.onResult = function onResult(pkt) {
	if (pkt.step !== undefined) {
		_rouletteInfo.step = pkt.step;
	}

	if (pkt.idx !== undefined) {
		_rouletteInfo.idx = pkt.idx;
	}

	if (pkt.remainGold !== undefined) {
		_rouletteInfo.goldPoint = pkt.remainGold;
	}
	if (pkt.remainSilver !== undefined) {
		_rouletteInfo.silverPoint = pkt.remainSilver;
	}
	if (pkt.remainBronze !== undefined) {
		_rouletteInfo.bronzePoint = pkt.remainBronze;
	}

	if (pkt.idx !== undefined) {
		Roulette.startSpin(pkt.idx);
	}
};

/**
 * Handle item received from server
 */
Roulette.onItemReceived = function onItemReceived(_pkt) {
	Roulette.updateUI();
};

/**
 * Request to receive the roulette item
 */
Roulette.requestReceiveItem = function requestReceiveItem(condition) {
	const pkt = new PACKET.CZ.RECV_ROULETTE_ITEM();
	pkt.condition = condition || 0;
	Network.sendPacket(pkt);
};

/**
 * Export
 */
export default UIManager.addComponent(Roulette);
