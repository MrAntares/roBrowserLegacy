/**
 * UI/Components/Rodex/RodexIcon.js
 *
 * Rodex Icon
 *
 * @author Alisonrag
 *
 */

import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import htmlText from './RodexIcon.html?raw';
import cssText from './RodexIcon.css?raw';
import Rodex from 'UI/Components/Rodex/Rodex.js';
import SafariSafeMode from 'UI/SafariSafeMode.js';

const RodexIcon = new GUIComponent('RodexIcon', cssText);

function _root() {
	return RodexIcon._shadow || RodexIcon._host;
}

RodexIcon.render = () => htmlText;

RodexIcon.init = function init() {
	const root = _root();
	SafariSafeMode.applyShadowClasses(root);
	const icon = root.querySelector('.rodex-icon');
	if (icon) {
		icon.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
		icon.addEventListener('click', onClickRodexIcon);
	}
};

RodexIcon.onAppend = function OnAppend() {
	SafariSafeMode.applyShadowClasses(_root());
};

RodexIcon.toggle = function toggle() {
	if (this._host.style.display === 'none') {
		this._host.style.display = '';
		this.focus();
	} else {
		this._host.style.display = 'none';
	}
};

function onClickRodexIcon() {
	Rodex.openRodexBox();
	Rodex.append();
	Rodex._host.style.display = '';
	Rodex.focus();
}

RodexIcon.mouseMode = GUIComponent.MouseMode.STOP;

export default UIManager.addComponent(RodexIcon);