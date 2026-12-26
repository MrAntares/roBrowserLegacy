/**
 * UI/Components/BasicInfoV4/BasicInfoV4.js
 *
 * Character Basic information window (Compact RO Mobile Card + Full-Width Bottom EXP Bar)
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import Session from 'Engine/SessionStorage.js';
import Entity from 'Renderer/Entity/Entity.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import Camera from 'Renderer/Camera.js';
import htmlText from './BasicInfoV4.html?raw';
import cssText from './BasicInfoV4.css?raw';
import { createBasicInfo } from '../BasicInfoCommon.js';
import SafariSafeMode from 'UI/SafariSafeMode.js';

const BasicInfoV4 = createBasicInfo({
	name: 'BasicInfoV4',
	htmlText,
	cssText,
	prefKey: 'BasicInfoV4',
	reduceDefault: false,
	alwaysLarge: true,
	defaultPosition: 'bottom-right-menu',
	prefVersion: 2.0,
	innerId: '#BasicInfoV4',
	topbarItemSelector: '.topbar div',
	topbarDblClick: false,
	toggleButtonsEvent: 'click',
	buttonsSelector: '.buttons button',
	buttonsEvent: 'click',
	buttonKeyBy: 'id',
	hasToolbarToggle: true,
	hideIds: ['battle', 'replay', 'tipbox', 'shortcut', 'agency'],
	barScale: 1.0
});

let _portraitEntity = null;
let _portraitTimer = null;
let _baseExpPerc = 0;
let _jobExpPerc = 0;

function syncBottomExpDom() {
	const root = BasicInfoV4.getRoot();
	if (!root) {
		return;
	}
	const baseFill = root.querySelector('#bottomBaseFill');
	const basePerc = root.querySelector('#bottomBasePerc');
	const jobFill = root.querySelector('#bottomJobFill');
	const jobPerc = root.querySelector('#bottomJobPerc');

	if (baseFill) {
		baseFill.style.width = `${_baseExpPerc.toFixed(2)}%`;
	}
	if (basePerc) {
		basePerc.textContent = `${_baseExpPerc.toFixed(1)}%`;
	}
	if (jobFill) {
		jobFill.style.width = `${_jobExpPerc.toFixed(2)}%`;
	}
	if (jobPerc) {
		jobPerc.textContent = `${_jobExpPerc.toFixed(1)}%`;
	}
}

const _origUpdate = BasicInfoV4.update;
BasicInfoV4.update = function update(type, val1, val2) {
	if (_origUpdate) {
		_origUpdate.apply(this, arguments);
	}

	const root = BasicInfoV4.getRoot();

	if (type === 'bexp') {
		_baseExpPerc = val2 > 0 ? Math.max(0, Math.min(100, (val1 / val2) * 100)) : 0;
		syncBottomExpDom();
	} else if (type === 'jexp') {
		_jobExpPerc = val2 > 0 ? Math.max(0, Math.min(100, (val1 / val2) * 100)) : 0;
		syncBottomExpDom();
	} else if (type === 'hp' && root) {
		const hpBar = root.querySelector('.hp_bar');
		if (hpBar && val2 > 0) {
			const pct = Math.max(0, Math.min(100, (val1 / val2) * 100));
			hpBar.style.width = `${pct.toFixed(2)}%`;
		}
	} else if (type === 'sp' && root) {
		const spBar = root.querySelector('.sp_bar');
		if (spBar && val2 > 0) {
			const pct = Math.max(0, Math.min(100, (val1 / val2) * 100));
			spBar.style.width = `${pct.toFixed(2)}%`;
		}
	}
};

function renderPortrait() {
	const root = BasicInfoV4.getRoot();
	if (!root || !Session.Entity) {
		return;
	}

	const canvas = root.querySelector('.portrait-canvas');
	if (!canvas) {
		return;
	}

	const ctx = canvas.getContext('2d');
	const src = Session.Entity;

	if (!_portraitEntity) {
		_portraitEntity = new Entity();
		_portraitEntity.hideShadow = true;
	}

	_portraitEntity.set({
		sex: src.sex,
		job: src.job,
		head: src.head,
		headpalette: src.headpalette,
		bodypalette: src.bodypalette,
		accessory: src.accessory,
		accessory2: src.accessory2,
		accessory3: src.accessory3,
		robe: src.robe
	});

	_portraitEntity.direction = 4;
	_portraitEntity.headDir = 0;
	_portraitEntity.action = _portraitEntity.ACTION.IDLE;

	ctx.clearRect(0, 0, canvas.width, canvas.height);

	const prevCamDir = Camera.direction;
	Camera.direction = 4;

	ctx.save();
	ctx.scale(1.8, 1.8);
	SpriteRenderer.bind2DContext(ctx, 25, 110);
	_portraitEntity.renderEntity();
	ctx.restore();

	Camera.direction = prevCamDir;
}

const _origOnAppend = BasicInfoV4.onAppend;
BasicInfoV4.onAppend = function onAppend() {
	if (_origOnAppend) {
		_origOnAppend.apply(this, arguments);
	}
	syncBottomExpDom();
	renderPortrait();
	if (!_portraitTimer) {
		const intervalMs = SafariSafeMode.isSafari() ? 5000 : 250;
		_portraitTimer = setInterval(renderPortrait, intervalMs);
	}
};

const _origOnRemove = BasicInfoV4.onRemove;
BasicInfoV4.onRemove = function onRemove() {
	if (_portraitTimer) {
		clearInterval(_portraitTimer);
		_portraitTimer = null;
	}
	if (_origOnRemove) {
		_origOnRemove.apply(this, arguments);
	}
};

export default BasicInfoV4;