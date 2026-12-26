/**
 * UI/Components/Quest/QuestCommon.js
 *
 * Shared factory for the Quest List windows.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import DB from 'DB/DBManager.js';
import Preferences from 'Core/Preferences.js';
import Client from 'Core/Client.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import QuestTracker from './QuestTracker.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import Session from 'Engine/SessionStorage.js';

function escapeHtml(str) {
	return String(str || '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function stripQuestText(str) {
	return String(str || '')
		.replace(/<NAVI>([^<]+)<INFO>[^<]*<\/INFO><\/NAVI>/gi, '$1')
		.replace(/<ITEM>([^<]+)<INFO>\d+<\/INFO><\/ITEM>/gi, '$1')
		.replace(/\^[0-9A-Fa-f]{6}/g, '')
		.replace(/<[^>]+>/g, '')
		.replace(/\s+/g, ' ')
		.trim();
}

function normalizeQuestEntry(questObj, fallbackId) {
	if (!questObj || typeof questObj !== 'object') {
		return null;
	}
	const questID = Number(questObj.questID ?? questObj.id ?? fallbackId);
	if (!Number.isFinite(questID)) {
		return null;
	}

	let dbInfo = null;
	if (typeof DB.getQuestInfo === 'function') {
		try {
			dbInfo = DB.getQuestInfo(questID) || null;
		} catch (_e) {
			dbInfo = null;
		}
	}

	const title = questObj.title || (dbInfo && dbInfo.Title) || `Quest #${questID}`;
	const summary = questObj.summary || (dbInfo && dbInfo.Summary) || questObj.description || (dbInfo && dbInfo.Description) || '';
	const description = questObj.description || (dbInfo && dbInfo.Description) || summary;
	const icon = questObj.icon || (dbInfo && dbInfo.IconName) || 'ico_nq.bmp';
	const active =
		questObj.active === undefined || questObj.active === null
			? 1
			: questObj.active === false || Number(questObj.active) === 0
				? 0
				: 1;

	const huntList = {};
	if (questObj.hunt_list && typeof questObj.hunt_list === 'object') {
		Object.keys(questObj.hunt_list).forEach(k => {
			if (questObj.hunt_list[k]) {
				huntList[k] = Object.assign({}, questObj.hunt_list[k]);
			}
		});
	}

	return Object.assign({}, questObj, {
		questID,
		title,
		summary,
		description,
		icon,
		active,
		end_time: Number(questObj.end_time) || 0,
		hunt_list: huntList
	});
}

/**
 * Create a Quest component from a version-specific configuration.
 *
 * @param {object} config
 */
export function createQuest(config) {
	const { name, htmlText, cssText, questHelper, questWindow = null, renewLayout = false } = config;

	const Quest = new GUIComponent(name, cssText);

	Quest.render = () => htmlText;

	let _index = -1;
	let _questList = {};
	const _questNotShowList = [];
	let _active_menu = 'active';

	const _preferences = Preferences.get(
		name,
		{
			x: 200,
			y: 200,
			show: false,
			showwindow: true
		},
		1.0
	);

	function isQuestActive(quest) {
		return quest && quest.active !== 0 && quest.active !== false;
	}

	function syncTabVisibility(root) {
		if (!root) {
			return;
		}
		if (!_active_menu) {
			_active_menu = 'active';
		}

		if (renewLayout) {
			const lists = {
				active: root.querySelector('#active-quest-list'),
				feature: root.querySelector('#feature-quest-list'),
				inactive: root.querySelector('#inactive-quest-list'),
				cooldown: root.querySelector('#cooldown-quest-list')
			};
			Object.keys(lists).forEach(key => {
				if (lists[key]) {
					lists[key].style.display = key === _active_menu ? '' : 'none';
				}
			});
			root.querySelectorAll('.quest-menu-item').forEach(el => {
				el.classList.toggle('is-selected', el.id === _active_menu);
			});
		} else {
			const lists = {
				active: root.querySelector('#active-quest-list'),
				inactive: root.querySelector('#inactive-quest-list'),
				all: root.querySelector('#all-quest-list')
			};
			Object.keys(lists).forEach(key => {
				if (lists[key]) {
					lists[key].style.display = key === _active_menu ? '' : 'none';
				}
			});
		}
	}

	function syncTrackerCheckboxUI(root) {
		if (!root) {
			return;
		}
		const showTracker = !!_preferences.showwindow;
		const checkbox = root.querySelector('.toggle-quest-image, input[type="checkbox"]');
		const toggleWrap = root.querySelector('.toggle-quest-list');

		if (toggleWrap) {
			toggleWrap.classList.toggle('is-checked', showTracker);
		}
		if (checkbox) {
			checkbox.classList.toggle('is-checked', showTracker);
			if (checkbox.tagName && checkbox.tagName.toLowerCase() === 'input') {
				checkbox.checked = showTracker;
			}
			const checkboxBg = showTracker ? 'checkbox_on' : 'checkbox_off';
			Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/${checkboxBg}.bmp`, data => {
				checkbox.style.backgroundImage = `url(${data})`;
			});
		}
	}

	function syncTracker() {
		const entries = Object.values(_questList).filter(Boolean);
		QuestTracker.setHiddenIds(_questNotShowList);
		QuestTracker.setVisible(!!_preferences.showwindow);
		QuestTracker.setQuests(entries);

		// Keep legacy right-side QuestWindow hidden to avoid duplicate trackers
		if (questWindow && questWindow.ui && typeof questWindow.ui.hide === 'function') {
			questWindow.ui.hide();
		}
	}

	function renderAllQuestsToUI() {
		const root = Quest.getRoot();
		if (!root) {
			return;
		}
		Quest.ClearQuestList();
		Object.keys(_questList).forEach(questID => {
			if (_questList[questID]) {
				Quest.addQuestToUI(_questList[questID]);
			}
		});
		syncTabVisibility(root);
	}

	function openQuestDetailsWindow(quest) {
		if (!questHelper || !quest) {
			return;
		}
		if (typeof questHelper.clearQuestDesc === 'function') {
			questHelper.clearQuestDesc();
		}
		if (typeof questHelper.setQuestInfo === 'function') {
			questHelper.setQuestInfo(quest);
		}
		if (!questHelper._host || !questHelper._host.isConnected) {
			if (typeof questHelper.prepare === 'function') {
				questHelper.prepare();
			}
			questHelper.append();
		}
		if (questHelper.ui && typeof questHelper.ui.show === 'function') {
			questHelper.ui.show();
		} else if (questHelper._host) {
			questHelper._host.style.display = 'block';
		}
		if (typeof questHelper.focus === 'function') {
			questHelper.focus();
		}
	}

	function showQuestWindow() {
		if (!Quest._host || !Quest._host.isConnected) {
			if (typeof Quest.prepare === 'function') {
				Quest.prepare();
			}
			Quest.append();
		}
		if (Quest.ui && typeof Quest.ui.show === 'function') {
			Quest.ui.show();
		} else if (Quest._host) {
			Quest._host.style.display = 'block';
		}
		renderAllQuestsToUI();
		syncTrackerCheckboxUI(Quest.getRoot());
		if (typeof Quest.focus === 'function') {
			Quest.focus();
		}
	}

	Quest.init = function init() {
		const root = Quest.getRoot();

		questHelper.prepare();
		if (questWindow) {
			questWindow.prepare();
		}

		if (renewLayout) {
			this.draggable('.titlebar');

			const closeBtn = root.querySelector('.close-quest-container-btn');
			if (closeBtn) {
				closeBtn.addEventListener('mousedown', e => e.stopImmediatePropagation());
				closeBtn.addEventListener('click', () => onClose());
			}

			root.querySelectorAll('.quest-menu-item').forEach(item => {
				item.addEventListener('click', e => onClickMenu(e));
			});

			const toggleBtn = root.querySelector('.toggle-quest-list');
			if (toggleBtn) {
				toggleBtn.addEventListener('click', e => {
					e.stopPropagation();
					onClickQuestCheckbox();
				});
			}

			syncTabVisibility(root);
			this.ui.hide();
		} else {
			root.querySelector('.view')?.addEventListener('click', () => onClickView());
			root.querySelector('.close')?.addEventListener('click', () => onClose());
			root.querySelector('.btn-right')?.addEventListener('click', () => onClose());

			root.querySelectorAll('.quest-menu-item').forEach(item => {
				item.addEventListener('click', e => onClickMenu(e));
			});

			syncTabVisibility(root);
			this.draggable('.titlebar');
		}
	};

	Quest.onAppend = function onAppend() {
		const root = Quest.getRoot();

		if (renewLayout) {
			this._host.style.left = `${Math.min(Math.max(0, _preferences.x), Math.max(0, Renderer.width - 381))}px`;
			this._host.style.top = `${Math.min(Math.max(0, _preferences.y), Math.max(0, Renderer.height - 466))}px`;

			syncTrackerCheckboxUI(root);

			Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/bg_quest1.bmp`, data => {
				const el = root && root.querySelector('.titlebar');
				if (el) {
					el.style.backgroundImage = `url(${data})`;
				}
			});

			renderAllQuestsToUI();

			if (!_preferences.show) {
				this.ui.hide();
			}

			if (questWindow) {
				questWindow.append();
				if (questWindow.ui && typeof questWindow.ui.hide === 'function') {
					questWindow.ui.hide();
				}
			}
			syncTracker();
		} else {
			_index = -1;

			this._host.style.left = `${Math.min(Math.max(0, _preferences.x), Math.max(0, Renderer.width - 350))}px`;
			this._host.style.top = `${Math.min(Math.max(0, _preferences.y), Math.max(0, Renderer.height - 250))}px`;

			Client.loadFile(`${DB.INTERFACE_PATH}basic_interface/tab_que_01.bmp`, data => {
				const el = root && root.querySelector('.quest-menu');
				if (el) {
					el.style.backgroundImage = `url(${data})`;
				}
			});

			renderAllQuestsToUI();

			if (!_preferences.show) {
				this.ui.hide();
			}
		}
	};

	Quest.clean = function clean() {
		_active_menu = 'active';
		_questList = {};
		const root = Quest.getRoot();
		if (root) {
			syncTabVisibility(root);
		}
		Quest.ClearQuestList();
		questHelper.clearQuestDesc();
		if (questWindow) {
			questWindow.ClearQuestList();
		}
		QuestTracker.clear();
		onClose();
	};

	Quest.onRemove = function onRemove() {
		const hostDisplay = this._host ? getComputedStyle(this._host).display : 'none';
		_preferences.show = hostDisplay !== 'none';
		_preferences.y = parseInt(this._host.style.top, 10) || 200;
		_preferences.x = parseInt(this._host.style.left, 10) || 200;
		_preferences.save();
	};

	Quest.onShortCut = function onShurtCut(key) {
		switch (key.cmd) {
			case 'TOGGLE': {
				const hostDisplay = this._host && this._host.isConnected ? getComputedStyle(this._host).display : 'none';
				if (hostDisplay !== 'none') {
					this.ui.hide();
				} else {
					showQuestWindow();
				}
				break;
			}
		}
	};

	Quest.toggle = function toggle() {
		const hostDisplay = this._host && this._host.isConnected ? getComputedStyle(this._host).display : 'none';
		if (hostDisplay !== 'none') {
			this.ui.hide();
		} else {
			showQuestWindow();
		}
	};

	Quest.setQuestList = function setQuestList(quests) {
		_questList = {};
		if (quests instanceof Map) {
			quests.forEach((q, id) => {
				const entry = normalizeQuestEntry(q, id);
				if (entry) {
					_questList[entry.questID] = entry;
				}
			});
		} else if (Array.isArray(quests)) {
			quests.forEach(q => {
				const entry = normalizeQuestEntry(q, q && q.questID);
				if (entry) {
					_questList[entry.questID] = entry;
				}
			});
		} else if (quests && typeof quests === 'object') {
			Object.keys(quests).forEach(id => {
				const entry = normalizeQuestEntry(quests[id], id);
				if (entry) {
					_questList[entry.questID] = entry;
				}
			});
		}

		renderAllQuestsToUI();
		syncTracker();
	};

	Quest.addQuest = function addQuest(a, b) {
		const questObj = typeof a === 'object' ? a : b;
		const questID = typeof a === 'object' ? b : a;
		const entry = normalizeQuestEntry(questObj, questID);
		if (!entry) {
			return;
		}
		_questList[entry.questID] = entry;
		renderAllQuestsToUI();
		syncTracker();
	};

	Quest.updateMissionHunt = function updateMissionHunt(hunt_info, questID, huntID) {
		if (Array.isArray(hunt_info) && questID === undefined) {
			hunt_info.forEach(m => {
				if (!m) {
					return;
				}
				const q = _questList[Number(m.questID)];
				if (!q) {
					return;
				}
				const hKey = m.huntID ?? m.mobGID ?? m.mobName;
				if (!q.hunt_list) {
					q.hunt_list = {};
				}
				q.hunt_list[hKey] = Object.assign({}, q.hunt_list[hKey] || {}, m, {
					huntCount: m.huntCount ?? m.count ?? 0,
					maxCount: m.maxCount ?? m.max_count ?? (q.hunt_list[hKey]?.maxCount || 0)
				});
			});
			syncTracker();
			return;
		}

		const q = _questList[Number(questID)] || _questList[questID];
		if (!q || !q.hunt_list || !q.hunt_list[huntID]) {
			return;
		}

		const hunt = q.hunt_list[huntID];
		const prevHuntCount = hunt.huntCount;
		const prevMaxCount = hunt.maxCount;

		if (hunt_info.huntIDCount) {
			hunt.huntIDCount = hunt_info.huntIDCount;
		}
		if (hunt_info.maxCount) {
			hunt.maxCount = hunt_info.maxCount;
		}
		if (typeof hunt_info.huntCount === 'number') {
			hunt.huntCount = hunt_info.huntCount;
		}
		if (hunt_info.mobGID) {
			hunt.mobGID = hunt_info.mobGID;
		}

		if (hunt.huntCount === prevHuntCount && hunt.maxCount === prevMaxCount) {
			syncTracker();
			return;
		}

		const mob_name = hunt.mobName || 'Monster';
		const quest_info = typeof DB.getQuestInfo === 'function' ? DB.getQuestInfo(questID) : null;
		const questTitle = (quest_info && quest_info.Title) || q.title || `Quest #${questID}`;
		const chat_quest_text = `Mission [${questTitle}], you killed [${mob_name}]. (${hunt.huntCount}/${hunt.maxCount})`;
		const self_msg =
			hunt.maxCount == hunt.huntCount
				? `${mob_name} [Completed]`
				: `${mob_name} [${hunt.huntCount}/${hunt.maxCount}]`;

		ChatBox.addText(chat_quest_text, ChatBox.TYPE.ADMIN | ChatBox.TYPE.SELF, ChatBox.FILTER.QUEST);
		if (Session.Entity && Session.Entity.dialog) {
			Session.Entity.dialog.set(self_msg, 'yellow');
		}
		syncTracker();
	};

	Quest.removeQuest = function removeQuest(questID) {
		delete _questList[Number(questID)];
		delete _questList[questID];
		refreshQuestUI();
	};

	Quest.toggleQuestActive = function toggleQuestActive(questID, active) {
		const q = _questList[Number(questID)] || _questList[questID];
		if (!q) {
			return;
		}
		q.active = active !== undefined ? (active ? 1 : 0) : isQuestActive(q) ? 0 : 1;
		refreshQuestUI();
	};

	Quest.getQuestIDByServerID = function getQuestIDByServerID(ID) {
		for (const key in _questList) {
			if (_questList[key] && _questList[key].hunt_list && typeof _questList[key].hunt_list[ID] !== 'undefined') {
				return key;
			}
		}
		return -1;
	};

	Quest.questExists = function questExists(questID) {
		return typeof _questList[Number(questID)] !== 'undefined' || typeof _questList[questID] !== 'undefined';
	};

	Quest.addQuestToUI = function addQuestToUI(rawQuest) {
		const root = Quest.getRoot();
		if (!root) {
			return;
		}

		const quest = normalizeQuestEntry(rawQuest, rawQuest && rawQuest.questID);
		if (!quest) {
			return;
		}

		if (renewLayout) {
			const toggle_id = `qid${quest.questID}`;
			const show_id = `sid${quest.questID}`;
			const cleanTitle = stripQuestText(quest.title);
			const cleanSummary = stripQuestText(quest.summary || quest.description);
			const title = escapeHtml(cleanTitle.length > 34 ? `${cleanTitle.substr(0, 34)}...` : cleanTitle);
			const summary = escapeHtml(cleanSummary.length > 44 ? `${cleanSummary.substr(0, 44)}...` : cleanSummary);
			const bt_check = _questNotShowList.includes(Number(quest.questID)) ? 'bt_check_off' : 'bt_check_on';

			const epoch_seconds = Date.now() / 1000;
			const isCooldown = quest.end_time > 0 && quest.end_time > epoch_seconds;
			const active = isQuestActive(quest);

			let ul_id = '#inactive-quest-list';
			if (isCooldown) {
				ul_id = '#cooldown-quest-list';
			} else if (active) {
				ul_id = '#active-quest-list';
			}

			const ul = root.querySelector(ul_id);
			if (!ul) {
				return;
			}

			const displayHtml =
				!isCooldown && active
					? `<button id="${show_id}" class="quest-item-display-image" type="button" title="Show/Hide on Tracker"><span class="quest-item-display-image-text"></span></button>`
					: `<div class="quest-item-display-image"><span class="quest-item-display-image-text"></span></div>`;

			const toggleHtml = !isCooldown
				? `<button id="${toggle_id}" class="quest-item-toggle-image" type="button" title="Toggle Active/Inactive"><span class="quest-item-toggle-image-text">Toggle</span></button>`
				: `<div class="quest-item-toggle-image"><span class="quest-item-toggle-image-text">Toggle</span></div>`;

			const li = document.createElement('li');
			li.className = 'quest-item';
			li.dataset.questId = String(quest.questID);
			li.innerHTML =
				`<div class="quest-item-icon"><div class="quest-item-icon-image"><span class="quest-item-icon-image-text">Quest</span></div></div>` +
				`<div class="quest-item-title"><span class="quest-item-title-text" title="${escapeHtml(cleanTitle)}">${title}</span></div>` +
				`<div class="quest-item-display">${displayHtml}</div>` +
				`<div class="quest-item-summary"><span class="quest-item-summary-text" title="${escapeHtml(cleanSummary)}">${summary}</span></div>` +
				`<div class="quest-item-toggle" style="display:flex;align-items:center;gap:4px;">` +
				`<button class="quest-item-nav-btn" type="button" title="Move to Quest" style="height:22px;padding:0 8px;border-radius:6px;border:1px solid rgba(56,189,248,0.65);background:rgba(14,116,144,0.45);color:#bae6fd;font-size:10.5px;font-weight:700;cursor:pointer;white-space:nowrap;">Go</button>` +
				`${toggleHtml}` +
				`</div>`;

			Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/bg_questlist.bmp`, data => {
				li.style.backgroundImage = `url(${data})`;
			});

			Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/${quest.icon}`, data => {
				const iconEl = li.querySelector('.quest-item-icon-image');
				if (iconEl) {
					iconEl.style.backgroundImage = `url(${data})`;
				}
			});

			li.addEventListener('click', e => {
				if (e.target.closest('button')) {
					return;
				}
				openQuestDetailsWindow(quest);
			});

			li.addEventListener('mouseenter', () => {
				Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/bg_questlist_check.bmp`, data => {
					li.style.backgroundImage = `url(${data})`;
				});
			});
			li.addEventListener('mouseleave', () => {
				Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/bg_questlist.bmp`, data => {
					li.style.backgroundImage = `url(${data})`;
				});
			});

			ul.appendChild(li);

			const navBtn = li.querySelector('.quest-item-nav-btn');
			if (navBtn) {
				navBtn.addEventListener('click', e => {
					e.preventDefault();
					e.stopPropagation();
					QuestTracker.navigateToQuest(quest);
					onClose();
				});
			}

			const toggleBtn = li.querySelector(`#${toggle_id}`);
			if (toggleBtn) {
				toggleBtn.addEventListener('click', e => {
					e.stopPropagation();
					onClickQuestToggle(e);
				});

				const lockIcon = active ? 'bt_lock_open.bmp' : 'bt_lock.bmp';
				Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/${lockIcon}`, data => {
					toggleBtn.style.backgroundImage = `url(${data})`;
				});
			}

			const showBtn = li.querySelector(`#${show_id}`);
			if (showBtn) {
				showBtn.addEventListener('click', e => {
					e.stopPropagation();
					onClickQuestDisplay(e);
				});
				Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/${bt_check}.bmp`, data => {
					showBtn.style.backgroundImage = `url(${data})`;
				});
			}
			return;
		}

		// Classic layout
		const toggle_id = `qid${quest.questID}`;
		const cleanTitle = stripQuestText(quest.title);
		const title = escapeHtml(cleanTitle.length > 30 ? `${cleanTitle.substr(0, 30)}...` : cleanTitle);
		const quest_icon = /^ico_/.test(quest.icon) ? 'SG_FEEL.bmp' : quest.icon;
		const li_text = `<div class="quest-item-icon"><div class="quest-item-icon-image"></div></div><div class="quest-item-title"><span class="quest-item-title-text">${title}</span></div>`;

		const ul_id = isQuestActive(quest) ? '#active-quest-list' : '#inactive-quest-list';

		const li = document.createElement('li');
		li.id = toggle_id;
		li.className = `quest-item ${toggle_id}`;
		li.innerHTML = li_text;

		Client.loadFile(`${DB.INTERFACE_PATH}item/${quest_icon}`, data => {
			const iconEl = li.querySelector('.quest-item-icon-image');
			if (iconEl) {
				iconEl.style.backgroundImage = `url(${data})`;
			}
		});

		li.addEventListener('contextmenu', e => onClickQuestToggle(e));
		li.addEventListener('click', e => onClickQuest(e));

		const ul = root.querySelector(ul_id);
		if (ul) {
			ul.appendChild(li);
		}

		const liAll = document.createElement('li');
		liAll.className = `quest-item ${toggle_id}`;
		liAll.innerHTML = li_text;

		Client.loadFile(`${DB.INTERFACE_PATH}item/${quest_icon}`, data => {
			const iconEl = liAll.querySelector('.quest-item-icon-image');
			if (iconEl) {
				iconEl.style.backgroundImage = `url(${data})`;
			}
		});

		liAll.addEventListener('click', e => onClickQuest(e));

		const allList = root.querySelector('#all-quest-list');
		if (allList) {
			allList.appendChild(liAll);
		}
	};

	function onClickMenu(e) {
		const root = Quest.getRoot();
		const menuItem = e.currentTarget;
		const menuId = menuItem.id;

		if (_active_menu === menuId) {
			return;
		}
		_active_menu = menuId;
		syncTabVisibility(root);

		if (renewLayout) {
			let background_image = 'bg_quest1';
			if (_active_menu === 'feature') background_image = 'bg_quest2';
			else if (_active_menu === 'inactive') background_image = 'bg_quest3';
			else if (_active_menu === 'cooldown') background_image = 'bg_quest4';

			Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/${background_image}.bmp`, data => {
				const titlebar = root && root.querySelector('.titlebar');
				if (titlebar) {
					titlebar.style.backgroundImage = `url(${data})`;
				}
			});
		} else {
			let background_image = 'tab_que_01';
			if (_active_menu === 'inactive') background_image = 'tab_que_02';
			else if (_active_menu === 'all') background_image = 'tab_que_03';

			Client.loadFile(`${DB.INTERFACE_PATH}basic_interface/${background_image}.bmp`, data => {
				const el = root && root.querySelector('.quest-menu');
				if (el) {
					el.style.backgroundImage = `url(${data})`;
				}
			});
		}

		questHelper.clearQuestDesc();
	}

	function onClickQuest(e) {
		const root = Quest.getRoot();
		const toggleEl = e.currentTarget;
		const tid = toggleEl.id || toggleEl.className.match(/qid(\d+)/)?.[0];
		const id = tid ? tid.replace('qid', '') : null;
		if (!id) {
			return;
		}

		if (_index > -1) {
			root.querySelectorAll(`.qid${_index}`).forEach(el => {
				el.style.backgroundColor = 'white';
			});
			const prevById = root.querySelector(`#qid${_index}`);
			if (prevById) {
				prevById.style.backgroundColor = 'white';
			}
		}
		_index = id;
		toggleEl.style.backgroundColor = 'lightgray';
	}

	function onClickQuestToggle(e) {
		const toggleEl = e.currentTarget;
		const tid = toggleEl.id;
		const id = tid.replace('qid', '');
		const quest = _questList[Number(id)] || _questList[id];
		if (!quest) {
			return;
		}
		const _pkt = new PACKET.CZ.ACTIVE_QUEST();
		_pkt.questID = quest.questID;
		_pkt.active = isQuestActive(quest) ? 0 : 1;
		Network.sendPacket(_pkt);
	}

	function onClickView() {
		if (_index > -1 && _questList[_index]) {
			openQuestDetailsWindow(_questList[_index]);
		}
	}

	function onClickQuestCheckbox() {
		const root = Quest.getRoot();
		_preferences.showwindow = !_preferences.showwindow;
		_preferences.save();
		syncTrackerCheckboxUI(root);
		syncTracker();
	}

	function onClickQuestDisplay(e) {
		const root = Quest.getRoot();
		const displayEl = e.currentTarget;
		const cid = displayEl.id;
		const iid = parseInt(cid.replace('sid', ''), 10);

		let checkbox_background = 'bt_check_on';
		if (_questNotShowList.includes(iid)) {
			_questNotShowList.splice(_questNotShowList.indexOf(iid), 1);
			checkbox_background = 'bt_check_on';
		} else {
			_questNotShowList.push(iid);
			checkbox_background = 'bt_check_off';
		}

		Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/${checkbox_background}.bmp`, data => {
			const el = root && root.querySelector(`#${cid}`);
			if (el) {
				el.style.backgroundImage = `url(${data})`;
			}
		});

		syncTracker();
	}

	function refreshQuestUI() {
		renderAllQuestsToUI();
		syncTracker();
	}

	Quest.ClearQuestList = function ClearQuestList() {
		const root = Quest.getRoot();
		if (!root) {
			return;
		}
		root.querySelectorAll('.quest-list').forEach(el => {
			el.innerHTML = '';
		});
	};

	function onClose() {
		if (Quest.ui && typeof Quest.ui.hide === 'function') {
			Quest.ui.hide();
		} else if (Quest._host) {
			Quest._host.style.display = 'none';
		}
	}

	QuestTracker.setCallbacks({
		openQuestList() {
			Quest.toggle();
		},
		openQuestDetails(quest) {
			openQuestDetailsWindow(quest);
		}
	});

	return UIManager.addComponent(Quest);
}