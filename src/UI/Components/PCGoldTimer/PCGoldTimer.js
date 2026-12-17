/**
 * UI/Components/PCGoldTimer/PCGoldTimer.js
 *
 * PCGoldTimer Icon
 *
 * @author Alisonrag
 */

import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import htmlText from './PCGoldTimer.html?raw';
import cssText from './PCGoldTimer.css?raw';
import PACKET from 'Network/PacketStructure.js';
import Network from 'Network/NetworkManager.js';
import Client from 'Core/Client.js';
import DB from 'DB/DBManager.js';
import Session from 'Engine/SessionStorage.js';
import Preferences from 'Core/Preferences.js';
import MapState from 'DB/Map/MapState.js';
import { showButtonTooltip, hideButtonTooltip } from 'UI/GUI/ButtonTooltip.js';

const MAX_GOLDPC_VAR = 300;

/** MSI_MILEAGE_HELP: "You can accumulate points of Internet cafe Gold up to %d points maximum." */
const MSI_MILEAGE_HELP = 2619;

/** /goldpc (TT_SHOW_GOLDPCCAFE_ON_OFF, on by default) */
const _preferences = Preferences.get('PCGoldTimer', { show: true }, 1.0);

const _data = {
	isActive: 0,
	mode: 0,
	point: 0,
	playedTime: 0,
	backgroundImage: 'mileage_bg1.bmp'
};

/**
 * Create Component
 */
const PCGoldTimer = new GUIComponent('PCGoldTimer', cssText);

PCGoldTimer.render = () => htmlText;

/**
 * Initialize component and bind click event
 */
PCGoldTimer.init = function init() {
	const root = this.getRoot();
	const container = root.querySelector('.container');
	if (container) {
		container.addEventListener('click', onClickPCGoldTimer);
		// UIMileageWnd::OnMouseHover: the help 20px above, 10px in
		container.addEventListener('mouseenter', () => {
			const rect = container.getBoundingClientRect();
			// By name: msgstringtable rows are not always in id order
			const text = DB.getClientMessage(
				'MSI_MILEAGE_HELP',
				MSI_MILEAGE_HELP,
				'You can accumulate points of Internet cafe Gold up to %d points maximum.'
			).replace('%d', MAX_GOLDPC_VAR);
			showButtonTooltip(text, rect.left + 10, rect.top - 20);
		});
		container.addEventListener('mouseleave', hideButtonTooltip);
	}
};

/**
 * Apply preferences once append to body
 */
PCGoldTimer.onAppend = function onAppend() {
	const root = this.getRoot();

	// set background image
	Client.loadFile(`${DB.INTERFACE_PATH}basic_interface/${_data.backgroundImage}`, function (url) {
		const container = root.querySelector('.container');
		if (container) {
			container.style.backgroundImage = `url(${url})`;
		}
	});

	if (!this.timer) {
		this.startTimer();
	}
};

/**
 * Shown while the cafe is active, unless /goldpc turned it off
 */
PCGoldTimer.open = function open() {
	if (Session.PCGoldTimer && _preferences.show) {
		this.append();
	} else {
		this.remove();
	}
};

/**
 * /goldpc
 */
PCGoldTimer.toggle = function toggle() {
	_preferences.show = !_preferences.show;
	_preferences.save();
	this.open();
};

PCGoldTimer.setData = function setData(packet) {
	_data.startTime = Date.now();
	// set packet data to _data
	_data.isActive = packet.isActive ? packet.isActive : 0;
	_data.mode = packet.mode ? packet.mode : 0;
	_data.point = packet.point ? packet.point : 0;
	_data.playedTime = packet.playedTime ? packet.playedTime : 0;
	_data.backgroundImage = packet.mode == 1 ? 'mileage_bg1.bmp' : 'mileage_bg2.bmp';
	// an inactive packet closes the window
	Session.PCGoldTimer = _data.isActive ? _data : null;
};

function onClickPCGoldTimer() {
	// UIMileageWnd::OnLBtnUp: not on PvP tournament maps
	if (Session.mapState && Session.mapState.type === MapState.MapType.PVP_TOURNAMENT) {
		return;
	}
	// send CZ_DYNAMICNPC_CREATE_REQUEST packet to server
	const packet = new PACKET.CZ.DYNAMICNPC_CREATE_REQUEST();
	packet.name = 'GOLDPCCAFE';
	Network.sendPacket(packet);
}

PCGoldTimer.startTimer = function startTimer() {
	const root = this.getRoot();
	const tick = function () {
		const text = PCGoldTimer.formatTime(_data.point, _data.playedTime, Date.now() - _data.startTime);

		const timerEl = root.querySelector('.timer-text-value');
		const pointsEl = root.querySelector('.total-points-value');
		if (timerEl) timerEl.textContent = text;
		if (pointsEl) pointsEl.textContent = _data.point;
	};
	tick();
	this.timer = setInterval(tick, 1000);
};

PCGoldTimer.stopTimer = function stopTimer() {
	// stop timer
	if (this.timer) {
		clearInterval(this.timer);
		this.timer = null;
	}
};

PCGoldTimer.onRemove = function onRemove() {
	// stop timer
	this.stopTimer();
	hideButtonTooltip();
};

/**
 * UIMileageWnd::Paint: the time left in the hour as "%02d : %02d", counting whole seconds,
 * or "-- : --" once the points are full
 *
 * @param {number} point
 * @param {number} playedTime seconds of the hour already played
 * @param {number} elapsed milliseconds since the packet
 * @return {string}
 */
PCGoldTimer.formatTime = function formatTime(point, playedTime, elapsed) {
	if (point >= MAX_GOLDPC_VAR) {
		return '-- : --';
	}
	const remaining = Math.max(3600 - playedTime - Math.floor(elapsed / 1000), 0);
	const pad = value => value.toString().padStart(2, '0');
	return pad(Math.floor(remaining / 60)) + ' : ' + pad(remaining % 60);
};

PCGoldTimer.needFocus = false;

/**
 * Create component and export it
 */
export default UIManager.addComponent(PCGoldTimer);
