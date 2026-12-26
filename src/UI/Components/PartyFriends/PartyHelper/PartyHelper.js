/**
 * UI/Components/PartyFriends/PartyHelper/PartyHelper.js
 *
 * Helper for the PartyFriends window child (to manage party creation, invitation and updating settings).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import KEYS from 'Controls/KeyEventHandler.js';
import PACKETVER from 'Network/PacketVerManager.js';
import htmlText from './PartyHelper.html?raw';
import cssText from './PartyHelper.css?raw';
import WhisperBox from 'UI/Components/WhisperBox/WhisperBox.js';

const PartyHelper = new GUIComponent('PartyHelper', cssText);

PartyHelper.Type = {
	CREATE: 0,
	SETUP: 1,
	INVITE: 2,
	FRIEND_SETUP: 3
};

let _type = PartyHelper.Type.CREATE;

function _root() {
	return PartyHelper._shadow || PartyHelper._host;
}

function getPartyFriendsComp() {
	const names = ['PartyFriends', 'PartyFriendsV1', 'PartyFriendsV0'];
	for (let i = 0; i < names.length; i++) {
		try {
			const comp = UIManager.getComponent(names[i]);
			if (comp) {
				return typeof comp.getUI === 'function' ? comp.getUI() || comp : comp;
			}
		} catch (_e) {}
	}
	return null;
}

function clampToViewport() {
	if (!PartyHelper._host) {
		return;
	}
	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;
	const rect = PartyHelper._host.getBoundingClientRect();
	const w = rect.width || 270;
	const h = rect.height || 220;
	const curLeft = parseInt(PartyHelper._host.style.left, 10);
	const curTop = parseInt(PartyHelper._host.style.top, 10);
	const left = Number.isFinite(curLeft) ? curLeft : Math.round((viewW - w) / 2);
	const top = Number.isFinite(curTop) ? curTop : Math.round((viewH - h) / 2);

	PartyHelper._host.style.left = `${Math.min(Math.max(8, left), Math.max(8, viewW - w - 8))}px`;
	PartyHelper._host.style.top = `${Math.min(Math.max(8, top), Math.max(8, viewH - h - 8))}px`;
}

PartyHelper.render = () => htmlText;
PartyHelper.captureKeyEvents = true;

PartyHelper.init = function init() {
	const root = _root();

	const box = root.querySelector('#PartyHelper');
	if (box) {
		['touchstart', 'touchmove', 'touchend', 'touchcancel', 'wheel'].forEach(evt => {
			box.addEventListener(evt, e => e.stopPropagation(), { passive: true });
		});
	}

	const closeBtn = root.querySelector('.close');
	if (closeBtn) {
		closeBtn.addEventListener('mousedown', e => e.stopPropagation());
		closeBtn.addEventListener('click', () => PartyHelper.remove());
	}

	const cancelBtn = root.querySelector('.cancel');
	if (cancelBtn) {
		cancelBtn.addEventListener('click', () => PartyHelper.remove());
	}

	const okBtn = root.querySelector('.ok');
	if (okBtn) {
		okBtn.addEventListener('click', () => onValidate());
	}

	const nameInput = root.querySelector('.name');
	if (nameInput) {
		nameInput.addEventListener('keydown', event => {
			if (event.which === 13 || event.key === 'Enter') {
				onValidate();
				event.preventDefault();
				event.stopImmediatePropagation();
			}
		});
	}

	// Setting-row toggle handler (WhisperBox preferences)
	root.querySelectorAll('.setting-row').forEach(row => {
		row.addEventListener('click', event => {
			const on = row.querySelector('.on');
			const off = row.querySelector('.off');
			if (!on || !off) return;

			on.classList.remove('on');
			on.classList.add('off');
			off.classList.remove('off');
			off.classList.add('on');

			const prefs = WhisperBox.preferences;
			const rootEl = _root();

			const strangerOn = rootEl.querySelector('.open1to1Stranger .on');
			const friendOn = rootEl.querySelector('.open1to1Friend .on');
			const alarmOn = rootEl.querySelector('.alarm1to1 .on');

			prefs.open1to1Stranger = strangerOn ? parseInt(strangerOn.dataset.value, 10) === 1 : prefs.open1to1Stranger;
			prefs.open1to1Friend = friendOn ? parseInt(friendOn.dataset.value, 10) === 1 : prefs.open1to1Friend;
			prefs.alarm1to1 = alarmOn ? parseInt(alarmOn.dataset.value, 10) === 1 : prefs.alarm1to1;
			prefs.save();

			event.stopPropagation();
		});
	});

	// Radio button toggle logic (works cleanly on both mouse and mobile tap)
	root.addEventListener('click', event => {
		const off = event.target.closest('.ph-radio-group .off');
		if (!off) return;

		const contentEl = root.querySelector('.party-content');
		if (contentEl && contentEl.classList.contains('disabled')) return;

		const on = off.parentNode.querySelector('.on');
		if (!on) return;

		on.classList.remove('on');
		on.classList.add('off');
		off.classList.remove('off');
		off.classList.add('on');
	});

	this.draggable('.titlebar');
};

PartyHelper.onKeyDown = function onKeyDown(event) {
	const shadow = this._shadow || this._host;
	const focused = shadow ? shadow.activeElement : null;

	if (focused && focused.tagName && focused.tagName.match(/input|select|textarea/i)) {
		if (event.which === KEYS.ESCAPE || event.key === 'Escape') {
			PartyHelper.remove();
			event.stopImmediatePropagation();
			return false;
		}
		if (event.which === KEYS.ENTER || event.key === 'Enter') {
			return true;
		}
		event.stopImmediatePropagation();
		return true;
	}

	if (event.which === KEYS.ESCAPE || event.key === 'Escape') {
		PartyHelper.remove();
		event.stopImmediatePropagation();
		return false;
	}

	return true;
};

PartyHelper.onAppend = function onAppend() {
	const base = getPartyFriendsComp();
	const root = _root();

	const partyContent = root.querySelector('.party-content');
	const friendContent = root.querySelector('.friend-content');
	if (partyContent) partyContent.style.display = 'none';
	if (friendContent) friendContent.style.display = 'none';

	const nameInput = root.querySelector('.name');
	if (nameInput) nameInput.value = '';

	const viewW = Renderer.width || window.innerWidth;
	const helperW = 270;

	if (base && base._host && base._host.style.display !== 'none') {
		const bRect = base._host.getBoundingClientRect();
		const preferRight = bRect.right + 10;
		const preferLeft = bRect.left - helperW - 10;
		const left = preferRight + helperW <= viewW - 8 ? preferRight : preferLeft >= 8 ? preferLeft : (viewW - helperW) / 2;
		this._host.style.top = `${Math.max(8, Math.round(bRect.top))}px`;
		this._host.style.left = `${Math.max(8, Math.round(left))}px`;
	} else {
		this._host.style.left = `${Math.round((viewW - helperW) / 2)}px`;
		this._host.style.top = '140px';
	}

	requestAnimationFrame(clampToViewport);
	window.addEventListener('keydown', this._onKeyDown, true);
};

PartyHelper.onRemove = function onRemove() {
	const root = _root();

	const partyContent = root.querySelector('.party-content');
	const friendContent = root.querySelector('.friend-content');
	if (partyContent) partyContent.style.display = 'none';
	if (friendContent) friendContent.style.display = 'none';

	const nameInput = root.querySelector('.name');
	if (nameInput) nameInput.value = '';

	window.removeEventListener('keydown', this._onKeyDown, true);
};

PartyHelper.setType = function setType(type) {
	const root = _root();

	const contentEls = root.querySelectorAll('.content');
	contentEls.forEach(el => el.classList.remove('disabled'));

	const footer = root.querySelector('.footer');

	if (type === PartyHelper.Type.FRIEND_SETUP && PACKETVER.value < 20090617) {
		type = PartyHelper.Type.SETUP;
	}

	const innerRoot = root.querySelector('#PartyHelper');
	const friendContent = root.querySelector('.friend-content');
	const partyContent = root.querySelector('.party-content');

	const show = sel =>
		root.querySelectorAll(sel).forEach(el => {
			el.style.display = '';
		});
	const hide = sel =>
		root.querySelectorAll(sel).forEach(el => {
			el.style.display = 'none';
		});

	switch (type) {
		case PartyHelper.Type.CREATE:
			if (innerRoot) innerRoot.style.width = '268px';
			if (friendContent) friendContent.style.display = 'none';
			if (partyContent) partyContent.style.display = 'flex';
			hide('.setup');
			hide('.invite');
			show('.create');
			hide('.titlebar .setup');
			hide('.titlebar .invite');
			hide('.titlebar .friend-setup');
			show('.titlebar .create');
			if (footer) footer.style.display = 'flex';
			break;

		case PartyHelper.Type.INVITE:
			if (innerRoot) innerRoot.style.width = '268px';
			if (friendContent) friendContent.style.display = 'none';
			if (partyContent) partyContent.style.display = 'flex';
			hide('.setup');
			hide('.create');
			show('.invite');
			hide('.titlebar .setup');
			hide('.titlebar .create');
			hide('.titlebar .friend-setup');
			show('.titlebar .invite');
			if (footer) footer.style.display = 'flex';
			break;

		case PartyHelper.Type.SETUP:
			if (innerRoot) innerRoot.style.width = '268px';
			if (friendContent) friendContent.style.display = 'none';
			if (partyContent) partyContent.style.display = 'flex';
			hide('.create');
			hide('.invite');
			show('.setup');
			hide('.titlebar .create');
			hide('.titlebar .invite');
			hide('.titlebar .friend-setup');
			show('.titlebar .setup');
			if (footer) footer.style.display = 'flex';
			break;

		case PartyHelper.Type.FRIEND_SETUP:
			if (innerRoot) innerRoot.style.width = '286px';
			if (partyContent) partyContent.style.display = 'none';
			if (friendContent) friendContent.style.display = 'flex';
			hide('.titlebar .create');
			hide('.titlebar .invite');
			hide('.titlebar .setup');
			show('.titlebar .friend-setup');
			if (footer) footer.style.display = 'none';
			break;
	}

	_type = type;
	requestAnimationFrame(clampToViewport);
};

PartyHelper.setOptions = function setOptions(options, editable) {
	const root = _root();

	function swap(off) {
		const on = off.parentNode.querySelector('.on');
		if (!on) return;
		on.classList.remove('on');
		on.classList.add('off');
		off.classList.remove('off');
		off.classList.add('on');
	}

	const list = ['exp_share', 'item_share', 'item_sharing_type'];
	for (let i = 0; i < list.length; ++i) {
		if (options[list[i]] === undefined) continue;
		const container = root.querySelector(`.${list[i]}`);
		if (!container) continue;
		const element = container.querySelector('.off');
		if (element && options[list[i]] == element.dataset.value) {
			swap(element);
		}
	}

	const contentEls = root.querySelectorAll('.content');
	contentEls.forEach(el => el.classList.toggle('disabled', !editable));
};

PartyHelper.setFriendOptions = function setFriendOptions(options) {
	const root = _root();

	function swap(off) {
		const on = off.parentNode.querySelector('.on');
		if (!on) return;
		on.classList.remove('on');
		on.classList.add('off');
		off.classList.remove('off');
		off.classList.add('on');
	}

	const list = ['open1to1Stranger', 'open1to1Friend', 'alarm1to1'];
	for (let i = 0; i < list.length; ++i) {
		const value = options[list[i]] === true || options[list[i]] == 1;
		const row = root.querySelector(`.${list[i]}`);
		if (!row) continue;
		const on = row.querySelector('.on');
		const off = row.querySelector('.off');

		if (on && off && value !== (on.dataset.value == 1)) {
			swap(off);
		}
	}
};

PartyHelper.getType = function getType() {
	return _type;
};

function onValidate() {
	const root = _root();
	const PartyFriends = getPartyFriendsComp();
	if (!PartyFriends) {
		return;
	}

	switch (_type) {
		case PartyHelper.Type.CREATE: {
			const nameInput = root.querySelector('.content .name');
			const name = nameInput ? nameInput.value.trim() : '';
			if (name.length) {
				const itemShareOn = root.querySelector('.item_share .on');
				const itemSharingOn = root.querySelector('.item_sharing_type .on');
				PartyFriends.onRequestPartyCreation(
					name,
					itemShareOn ? parseInt(itemShareOn.dataset.value, 10) : 0,
					itemSharingOn ? parseInt(itemSharingOn.dataset.value, 10) : 0
				);
				PartyHelper.remove();
			}
			break;
		}

		case PartyHelper.Type.INVITE: {
			const nameInput = root.querySelector('.content .name');
			const name = nameInput ? nameInput.value.trim() : '';
			if (name.length) {
				PartyFriends.onRequestAddingMember(0, name);
				PartyHelper.remove();
			}
			break;
		}

		case PartyHelper.Type.SETUP: {
			const expShareOn = root.querySelector('.exp_share .on');
			const itemShareOn = root.querySelector('.item_share .on');
			const itemSharingOn = root.querySelector('.item_sharing_type .on');
			PartyFriends.onRequestSettingUpdate(
				expShareOn ? parseInt(expShareOn.dataset.value, 10) : 0,
				itemShareOn ? parseInt(itemShareOn.dataset.value, 10) : 0,
				itemSharingOn ? parseInt(itemSharingOn.dataset.value, 10) : 0
			);
			PartyHelper.remove();
			break;
		}
	}
}

PartyHelper.onCreate = function onCreate() {};
PartyHelper.onInvite = function onInvite() {};
PartyHelper.onSetupUpdate = function onSetUpUpdate() {};

PartyHelper.mouseMode = GUIComponent.MouseMode.STOP;

export default UIManager.addComponent(PartyHelper);