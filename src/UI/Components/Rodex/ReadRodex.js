/**
 * UI/Components/Rodex/ReadRodex.js
 *
 * Character ReadRodex
 *
 * @author Alisonrag
 *
 */

import DB from 'DB/DBManager.js';
import Preferences from 'Core/Preferences.js';
import Renderer from 'Renderer/Renderer.js';
import Client from 'Core/Client.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import htmlText from './ReadRodex.html?raw';
import cssText from './ReadRodex.css?raw';
import Rodex from 'UI/Components/Rodex/Rodex.js';

const ReadRodex = new GUIComponent('ReadRodex', cssText);

ReadRodex.MailID = 0;
ReadRodex.openType = 0;
ReadRodex.SenderName = '';

const _preferences = Preferences.get(
	'ReadRodex',
	{
		show: false
	},
	1.0
);

function _root() {
	return ReadRodex._shadow || ReadRodex._host;
}

function positionNearRodex() {
	if (!ReadRodex._host) {
		return;
	}
	const rect = ReadRodex._host.getBoundingClientRect();
	const width = rect.width || 344;
	const height = rect.height || 430;
	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;

	const rodexTop = Rodex._host ? parseInt(Rodex._host.style.top, 10) || 140 : 140;
	const rodexLeft = Rodex._host ? parseInt(Rodex._host.style.left, 10) || 160 : 160;
	const rodexWidth = Rodex._host ? Rodex._host.offsetWidth || 372 : 372;

	let targetLeft = rodexLeft + rodexWidth + 12;
	if (targetLeft + width + 10 > viewW) {
		targetLeft = Math.max(10, Math.round((viewW - width) * 0.5));
	}

	const top = Math.min(Math.max(10, rodexTop), Math.max(10, viewH - height - 10));
	const left = Math.min(Math.max(10, targetLeft), Math.max(10, viewW - width - 10));

	ReadRodex._host.style.top = Math.round(top) + 'px';
	ReadRodex._host.style.left = Math.round(left) + 'px';
}

ReadRodex.render = () => htmlText;

/**
 * Bind listeners once (prevents stacking listeners across opened mails)
 */
ReadRodex.init = function init() {
	const root = _root();

	this.draggable(root.querySelector('.titlebar'));

	root.querySelectorAll('button, .content-text').forEach(el => {
		el.addEventListener('mousedown', e => e.stopPropagation());
	});

	root.querySelector('.right .close').addEventListener('click', onClickClose);
	root.querySelector('.get-content').addEventListener('click', onClickGetItems);
	root.querySelector('.get-zeny').addEventListener('click', onClickGetZeny);
	root.querySelector('.delete').addEventListener('click', onClickDelete);
	root.querySelector('.reply').addEventListener('click', onClickReply);
};

ReadRodex.onAppend = function onAppend() {
	positionNearRodex();
};

ReadRodex.onRemove = function OnRemove() {
	_preferences.show = this._host.style.display !== 'none';
	_preferences.save();
};

ReadRodex.initData = function initData(data, mail) {
	const root = _root();

	ReadRodex.MailID = mail.MailID;
	ReadRodex.openType = mail.openType;
	ReadRodex.SenderName = mail.SenderName;

	const nameEl = root.querySelector('.name');
	if (nameEl) {
		nameEl.textContent = mail.SenderName || '';
	}
	const titleEl = root.querySelector('.title-text');
	if (titleEl) {
		titleEl.textContent = mail.title || '';
	}
	const contentEl = root.querySelector('.content-text');
	if (contentEl) {
		contentEl.textContent = data.Textcontent || '';
	}
	const valueEl = root.querySelector('.value');
	if (valueEl) {
		valueEl.textContent = data.zeny > 0 ? `${prettifyZeny(data.zeny)}z` : '0z';
	}

	const content = root.querySelector('.item-list');
	content.innerHTML = '';

	const items = data.ItemList || [];
	for (let i = 0; i < items.length; i++) {
		const item = items[i];
		const it = DB.getItemInfo(item.ITID);
		const itemTitle = it && it.identifiedDisplayName ? it.identifiedDisplayName : `Item #${item.ITID}`;
		content.insertAdjacentHTML(
			'beforeend',
			`<div class="item" data-index="${i}" title="${itemTitle.replace(/"/g, '&quot;')}">` +
				'<div class="icon"></div>' +
				`<div class="amount"><span class="count">${item.count || 1}</span></div>` +
				'</div>'
		);
		if (it && it.identifiedResourceName) {
			Client.loadFile(`${DB.INTERFACE_PATH}item/${it.identifiedResourceName}.bmp`, url => {
				const icon = root.querySelector(`.item[data-index="${i}"] .icon`);
				if (icon) {
					icon.style.backgroundImage = `url(${url})`;
				}
			});
		}
	}

	const getContentBtn = root.querySelector('.get-content');
	if (getContentBtn) {
		getContentBtn.style.display = items.length > 0 ? '' : 'none';
	}

	const getZenyBtn = root.querySelector('.get-zeny');
	if (getZenyBtn) {
		getZenyBtn.style.display = data.zeny > 0 ? '' : 'none';
	}

	this._host.style.display = '';
	positionNearRodex();
	this.focus();
};

function onClickClose(e) {
	e.stopImmediatePropagation();
	ReadRodex.close();
}

function onClickGetItems(e) {
	e.stopImmediatePropagation();
	Rodex.requestItemsFromRodex(ReadRodex.openType, ReadRodex.MailID);
}

function onClickGetZeny(e) {
	e.stopImmediatePropagation();
	Rodex.requestZenyFromRodex(ReadRodex.openType, ReadRodex.MailID);
}

function onClickDelete(e) {
	e.stopImmediatePropagation();
	UIManager.showPromptBox(DB.getMessage(356), 'ok', 'cancel', () => {
		Rodex.requestDeleteRodex(ReadRodex.openType, ReadRodex.MailID);
	});
}

function onClickReply(e) {
	e.stopImmediatePropagation();
	Rodex.requestOpenWriteRodex(ReadRodex.SenderName);
}

ReadRodex.clearItemList = function clearItemList() {
	const root = _root();
	const itemList = root.querySelector('.item-list');
	if (itemList) {
		itemList.innerHTML = '';
	}
	const getContentBtn = root.querySelector('.get-content');
	if (getContentBtn) {
		getContentBtn.style.display = 'none';
	}
};

ReadRodex.clearZeny = function clearZeny() {
	const root = _root();
	const valueEl = root.querySelector('.value');
	if (valueEl) {
		valueEl.textContent = '0z';
	}
	const getZenyBtn = root.querySelector('.get-zeny');
	if (getZenyBtn) {
		getZenyBtn.style.display = 'none';
	}
};

ReadRodex.close = function close() {
	ReadRodex.MailID = 0;
	ReadRodex.openType = 0;
	ReadRodex.SenderName = '';
	if (ReadRodex._host) {
		ReadRodex._host.style.display = 'none';
	}
};

function prettifyZeny(value) {
	const num = String(value);
	let i = 0;
	const len = num.length;
	let out = '';

	while (i < len) {
		out = num[len - i - 1] + out;
		if ((i + 1) % 3 === 0 && i + 1 !== len) {
			out = ',' + out;
		}
		++i;
	}

	return out;
}

ReadRodex.mouseMode = GUIComponent.MouseMode.STOP;
ReadRodex.needFocus = true;

export default UIManager.addComponent(ReadRodex);