/**
 * UI/Components/Rodex/Rodex.js
 *
 * Rodex Box
 *
 * @author Alisonrag
 *
 */

import DB from 'DB/DBManager.js';
import Preferences from 'Core/Preferences.js';
import Renderer from 'Renderer/Renderer.js';
import KEYS from 'Controls/KeyEventHandler.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';

import htmlText from './Rodex.html?raw';
import cssText from './Rodex.css?raw';

/**
 * Create Component
 */
const Rodex = new GUIComponent('Rodex', cssText);

Rodex.list = [];
Rodex.pageSize = 6;
Rodex.page = 0;
Rodex.openType = 0;
Rodex.currentTab = 0;
Rodex.searchType = 1;

Rodex.attachmentType = {
	0: '',
	2: 'zeny',
	4: 'item',
	6: 'both',
	12: 'both'
};

const _preferences = Preferences.get(
	'Rodex',
	{
		x: 200,
		y: 140,
		show: false
	},
	2.0
);

function _root() {
	return Rodex._shadow || Rodex._host;
}

function escapeHtml(str) {
	return String(str || '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function getMailIconSvg(isRead) {
	if (isRead) {
		return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
			<path d="M22 10.5V18a2 2 0 01-2 2H4a2 2 0 01-2-2v-7.5l10-6.5 10 6.5z" />
			<polyline points="22 10.5 12 16 2 10.5" />
		</svg>`;
	}
	return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
		<rect x="2" y="4" width="20" height="16" rx="2" />
		<polyline points="22 6 12 13 2 6" />
	</svg>`;
}

function getAttachmentBadgeHtml(type) {
	const kind = Rodex.attachmentType[type];
	if (!kind) {
		return '';
	}
	if (kind === 'zeny') {
		return `<span class="attach-badge" title="Contains Zeny"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9h5l-5 6h5"/></svg></span>`;
	}
	return `<span class="attach-badge" title="${kind === 'both' ? 'Contains Items & Zeny' : 'Contains Items'}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 010-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 000-5C13 2 12 7 12 7z"/></svg></span>`;
}

function clampToViewport() {
	if (!Rodex._host) {
		return;
	}
	const rect = Rodex._host.getBoundingClientRect();
	const width = rect.width || 372;
	const height = rect.height || 520;
	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;

	const x = Math.min(Math.max(10, _preferences.x), Math.max(10, viewW - width - 10));
	const y = Math.min(Math.max(10, _preferences.y), Math.max(10, viewH - height - 10));

	Rodex._host.style.left = Math.round(x) + 'px';
	Rodex._host.style.top = Math.round(y) + 'px';
}

function syncSearchModeUI(root) {
	if (!root) {
		return;
	}
	const titleBtn = root.querySelector('.search-title');
	const senderBtn = root.querySelector('.search-sender');
	if (titleBtn) {
		titleBtn.classList.toggle('is-active', Rodex.searchType === 1);
	}
	if (senderBtn) {
		senderBtn.classList.toggle('is-active', Rodex.searchType === 2);
	}
}

function updatePaginationUI(root, totalItems) {
	if (!root) {
		return;
	}
	const totalPages = Math.max(1, Math.ceil(totalItems / Rodex.pageSize));
	const currentPage = Math.min(Rodex.page + 1, totalPages);
	const indicator = root.querySelector('.page-indicator');
	const prevBtn = root.querySelector('.previous-page');
	const nextBtn = root.querySelector('.next-page');

	if (indicator) {
		indicator.textContent = `${currentPage} / ${totalPages}`;
	}
	if (prevBtn) {
		prevBtn.disabled = Rodex.page <= 0;
	}
	if (nextBtn) {
		nextBtn.disabled = (Rodex.page + 1) * Rodex.pageSize >= totalItems;
	}
}

Rodex.render = () => htmlText;

Rodex.init = function init() {
	const root = _root();

	this.draggable(root.querySelector('.titlebar'));

	root.querySelectorAll('button, input, .rodex-list, .navbar').forEach(el => {
		el.addEventListener('mousedown', e => e.stopPropagation());
	});

	root.querySelector('.close').addEventListener('click', onClickClose);
	root.querySelector('.refresh').addEventListener('click', onClickRefresh);
	root.querySelector('.write').addEventListener('click', onClickWriteMail);
	root.querySelector('.delete-all').addEventListener('click', onClickDeleteAll);
	root.querySelector('.retrieve-all').addEventListener('click', onClickRetrieveAll);
	root.querySelector('.previous-page').addEventListener('click', onClickPreviousPage);
	root.querySelector('.next-page').addEventListener('click', onClickNexPage);
	root.querySelectorAll('.nav-item').forEach(el => el.addEventListener('click', onClickTab));
	root.querySelector('.search-title').addEventListener('click', onClickSearchTitle);
	root.querySelector('.search-sender').addEventListener('click', onClickSearchSender);
	root.querySelector('.search-btn').addEventListener('click', onClickSearchButton);

	const searchInput = root.querySelector('.search');
	if (searchInput) {
		searchInput.addEventListener('keydown', e => {
			if (e.key === 'Enter' || e.which === KEYS.ENTER) {
				e.preventDefault();
				onClickSearchButton(e);
			}
		});
	}
};

Rodex.onAppend = function OnAppend() {
	const root = _root();
	clampToViewport();

	const searchInput = root.querySelector('.search');
	if (searchInput) {
		searchInput.value = '';
	}

	Rodex.openType = 0;
	root.querySelectorAll('.nav-item.active').forEach(el => el.classList.remove('active'));
	const defaultTab = root.querySelector('#tab_0');
	if (defaultTab) {
		defaultTab.classList.add('active');
	}
	Rodex.searchType = 1;
	Rodex.page = 0;
	syncSearchModeUI(root);
	updatePaginationUI(root, 0);
};

Rodex.onRemove = function OnRemove() {
	this.list.length = 0;
	_preferences.show = this._host.style.display !== 'none';
	const y = parseInt(this._host.style.top, 10);
	const x = parseInt(this._host.style.left, 10);
	if (!isNaN(y)) _preferences.y = y;
	if (!isNaN(x)) _preferences.x = x;
	_preferences.save();

	Rodex.openType = 0;
};

Rodex.initData = function initData(pkt) {
	Rodex.list = pkt.MailList || [];
	Rodex.isEnd = pkt.isEnd;
	Rodex.openType = typeof pkt.openType !== 'undefined' ? pkt.openType : 0;
	Rodex.createRodexList(Rodex.openType);
	this._host.style.display = '';
	clampToViewport();
	this.focus();
};

Rodex.createRodexList = function createRodexList(tabID = 0, search = false, term = '') {
	const root = _root();
	const content = root.querySelector('.mail-list');
	content.innerHTML = '';

	let mail_list = [];
	if (search) {
		Rodex.page = 0;
		mail_list = Rodex.searchType === 1 ? Rodex.getMailsByTitle(term) : Rodex.getMailsBySender(term);
	} else {
		mail_list = Rodex.getMailsByTabID(tabID);
	}

	updatePaginationUI(root, mail_list.length);

	if (mail_list.length === 0) {
		return;
	}

	const start = Rodex.pageSize * Rodex.page;
	const readHint = escapeHtml(DB.getMessage(2702) || 'Read Mail');
	const replyHint = escapeHtml(DB.getMessage(2701) || 'Reply');

	let total = 0;
	for (let i = start; total < Rodex.pageSize && i < mail_list.length; i++) {
		const mail = mail_list[i];
		const mailID = mail.MailID;
		const titleEsc = escapeHtml(mail.title);
		const senderEsc = escapeHtml(mail.SenderName);
		const remainingDays = Math.max(0, Math.floor(mail.expireDateTime / 86400));
		const dayLabel = remainingDays > 0 ? `${remainingDays}d` : '< 1d';
		const openType = typeof mail.openType !== 'undefined' ? mail.openType : 0;
		const unreadClass = mail.Isread ? '' : ' is-unread';

		const mail_html = `<li class="mail-item${unreadClass}">
			<div class="mail-image" title="${mail.Isread ? 'Read' : 'Unread'}">${getMailIconSvg(mail.Isread)}</div>
			<div class="mail-text">
				<div class="title">
					<div id="mail_${mailID}" openType="${openType}" class="text event_add_cursor" title="${readHint}: ${titleEsc}">${titleEsc}</div>
				</div>
				<div class="sender">
					<div id="sender_${mailID}" sender="${senderEsc}" class="text event_add_cursor" title="${replyHint}: ${senderEsc}">${senderEsc}</div>
				</div>
			</div>
			<div class="mail-content">${getAttachmentBadgeHtml(mail.type)}</div>
			<div class="expire-days">${dayLabel}</div>
		</li>`;

		content.insertAdjacentHTML('beforeend', mail_html);

		const mailEl = root.querySelector(`#mail_${mailID}`);
		if (mailEl) {
			mailEl.addEventListener('click', onClickReadMail);
		}
		const senderEl = root.querySelector(`#sender_${mailID}`);
		if (senderEl) {
			senderEl.addEventListener('click', onClickReplyMail);
		}
		total++;
	}
};

Rodex.getMailsByTabID = function getMailsByTabID(tabID) {
	return Rodex.list.filter(mail => mail.openType == tabID);
};

Rodex.getMailsBySender = function getMailsBySender(term) {
	const needle = String(term || '').toLowerCase();
	return Rodex.list.filter(mail => String(mail.SenderName || '').toLowerCase().indexOf(needle) > -1);
};

Rodex.getMailsByTitle = function getMailsByTitle(term) {
	const needle = String(term || '').toLowerCase();
	return Rodex.list.filter(mail => String(mail.title || '').toLowerCase().indexOf(needle) > -1);
};

Rodex.getMailByID = function getMailByID(mailID) {
	return Rodex.list.find(mail => mail.MailID == mailID);
};

Rodex.getAll = function getAll() {
	for (let i = 0; i < Rodex.list.length; i++) {
		const mail = Rodex.list[i];
		if (mail.type > 0 && (mail.type === 4 || mail.type === 6)) {
			Rodex.requestItemsFromRodex(mail.openType, mail.MailID);
		}
		if (mail.type > 0 && (mail.type === 2 || mail.type === 6)) {
			Rodex.requestZenyFromRodex(mail.openType, mail.MailID);
		}
	}
};

Rodex.deleteAll = function deleteAll() {
	for (let i = 0; i < Rodex.list.length; i++) {
		const mail = Rodex.list[i];
		if (mail.type === 0) {
			Rodex.requestDeleteRodex(mail.openType, mail.MailID);
		} else {
			ChatBox.addText(DB.getMessage(2612), ChatBox.TYPE.INFO_MAIL, ChatBox.FILTER.PUBLIC_LOG);
		}
	}
};

Rodex.updateDeletedMailContent = function updateDeletedMailContent(openType, MailID) {
	const root = _root();
	const mailEl = root.querySelector(`#mail_${MailID}`);
	if (mailEl) {
		mailEl.textContent = DB.getMessage(2907) || 'Deleted Mail';
		mailEl.classList.add('deleted');
	}
	const senderEl = root.querySelector(`#sender_${MailID}`);
	if (senderEl) {
		senderEl.textContent = '';
	}
};

Rodex.toggle = function toggle() {
	if (this.__active && this._host.style.display !== 'none') {
		Rodex.closeRodexBox();
		this._host.style.display = 'none';
	} else {
		Rodex.openRodexBox();
		Rodex.append();
		this._host.style.display = '';
		clampToViewport();
		this.focus();
	}
};

Rodex.onKeyDown = function onKeyDown(event) {
	if (!this._host || this._host.style.display === 'none') {
		return true;
	}
	if (this.isEditableFocused && this.isEditableFocused()) {
		if (event.which === KEYS.ESCAPE || event.key === 'Escape') {
			this.toggle();
			event.stopImmediatePropagation();
			return false;
		}
		event.stopImmediatePropagation();
		return true;
	}
	if (event.which === KEYS.ESCAPE || event.key === 'Escape') {
		this.toggle();
		event.stopImmediatePropagation();
		return false;
	}
	return true;
};

function onClickClose(e) {
	e.stopImmediatePropagation();
	Rodex.openType = 0;
	Rodex.closeRodexBox();
	const y = parseInt(Rodex._host.style.top, 10);
	const x = parseInt(Rodex._host.style.left, 10);
	if (!isNaN(y)) _preferences.y = y;
	if (!isNaN(x)) _preferences.x = x;
	_preferences.save();
	Rodex._host.style.display = 'none';
}

function onClickRefresh(e) {
	e.stopImmediatePropagation();
	Rodex.requestRefreshRodexPage();
}

function onClickWriteMail(e) {
	e.stopImmediatePropagation();
	Rodex.requestOpenWriteRodex();
}

function onClickDeleteAll(e) {
	e.stopImmediatePropagation();
	UIManager.showPromptBox(DB.getMessage(3590), 'ok', 'cancel', () => {
		Rodex.deleteAll();
	});
}

function onClickRetrieveAll(e) {
	e.stopImmediatePropagation();
	UIManager.showPromptBox(DB.getMessage(3594), 'ok', 'cancel', () => {
		Rodex.getAll();
	});
}

function onClickPreviousPage(e) {
	e.stopImmediatePropagation();
	if (Rodex.page - 1 < 0) {
		return;
	}
	Rodex.page--;
	Rodex.createRodexList(Rodex.openType);
}

function onClickNexPage(e) {
	e.stopImmediatePropagation();
	if ((Rodex.page + 1) * Rodex.pageSize < Rodex.getMailsByTabID(Rodex.openType).length) {
		Rodex.page++;
		Rodex.createRodexList(Rodex.openType);
	}
}

function onClickTab(e) {
	e.stopImmediatePropagation();
	Rodex.page = 0;
	const element = e.currentTarget;
	const id = parseInt(element.id.replace('tab_', ''), 10);
	const root = _root();
	root.querySelectorAll('.nav-item.active').forEach(el => el.classList.remove('active'));
	element.classList.add('active');
	if (id >= 0 && id <= 2) {
		Rodex.openType = id;
		Rodex.createRodexList(Rodex.openType);
	} else {
		root.querySelector('.mail-list').innerHTML = '';
		updatePaginationUI(root, 0);
	}
}

function onClickSearchTitle(e) {
	e.stopImmediatePropagation();
	Rodex.searchType = 1;
	syncSearchModeUI(_root());
}

function onClickSearchSender(e) {
	e.stopImmediatePropagation();
	Rodex.searchType = 2;
	syncSearchModeUI(_root());
}

function onClickSearchButton(e) {
	e.stopImmediatePropagation();
	const root = _root();
	const search = (root.querySelector('.search').value || '').trim();
	root.querySelectorAll('.nav-item.active').forEach(el => el.classList.remove('active'));
	const tab3 = root.querySelector('#tab_3');
	if (tab3) {
		tab3.classList.add('active');
	}
	if (search.length > 0) {
		Rodex.createRodexList(0, true, search);
	} else {
		root.querySelector('.mail-list').innerHTML = '';
		updatePaginationUI(root, 0);
	}
}

function onClickReadMail(e) {
	e.stopImmediatePropagation();
	const element = e.currentTarget;
	const openType = element.getAttribute('openType');
	const id = element.id.replace('mail_', '');
	Rodex.requestReadRodex(openType, id);
}

function onClickReplyMail(e) {
	e.stopImmediatePropagation();
	const element = e.currentTarget;
	const sender = element.getAttribute('sender');
	Rodex.requestOpenWriteRodex(sender);
}

Rodex.mouseMode = GUIComponent.MouseMode.STOP;
Rodex.captureKeyEvents = true;
Rodex.needFocus = true;

export default UIManager.addComponent(Rodex);