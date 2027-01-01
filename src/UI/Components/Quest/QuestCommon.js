/**
 * UI/Components/Quest/QuestCommon.js
 *
 * Shared factory for the Quest List windows.
 *
 * Collapses the Quest version siblings (Quest, QuestV1) into a single
 * createQuest(config) factory. Each version file passes its own
 * htmlText/cssText, its QuestHelper sibling and capability flags describing
 * its real differences:
 *   - Quest   : renewal layout (`renewLayout`), active/feature/inactive/cooldown
 *               tabs, show-window companion (`questWindow`), per-quest display
 *               toggle (`_questNotShowList`), renew_questui assets.
 *   - QuestV1 : classic layout, active/inactive/all tabs, selection index
 *               (`_index`) with a View button, basic_interface assets.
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
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import Session from 'Engine/SessionStorage.js';

/**
 * Create a Quest component from a version-specific configuration.
 *
 * @param {object} config
 * @param {string} config.name - component name (kept per version)
 * @param {string} config.htmlText - raw HTML for this version
 * @param {string} config.cssText - raw CSS for this version
 * @param {object} config.questHelper - QuestHelper sibling component
 * @param {object} [config.questWindow] - QuestWindow companion (renewal only)
 * @param {boolean} [config.renewLayout] - renewal layout (tabs/assets/list items)
 */
export function createQuest(config) {
	const { name, htmlText, cssText, questHelper, questWindow = null, renewLayout = false } = config;

	/**
	 * Create Component
	 */
	const Quest = new GUIComponent(name, cssText);

	Quest.render = () => htmlText;

	/**
	 * @var {number} index of selection (classic layout)
	 */
	let _index = -1;

	/**
	 * @var {Array} quest list
	 */
	let _questList = [];

	/**
	 * @var {Array} quests hidden from the show-window (renewal layout)
	 */
	const _questNotShowList = [];

	/**
	 * @var {string} _active_menu active click menu
	 */
	let _active_menu = 'active';

	/**
	 * @var {Preferences} structure
	 */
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

	/**
	 * Initialize the component (event listener, etc.)
	 */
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

			const activeList = root.querySelector('#active-quest-list');
			if (activeList) {
				activeList.style.display = 'block';
			}

			const toggleBtn = root.querySelector('.toggle-quest-list');
			if (toggleBtn) {
				toggleBtn.addEventListener('click', () => onClickQuestCheckbox());
			}

			this.ui.hide();
		} else {
			root.querySelector('.view').addEventListener('click', () => onClickView());
			root.querySelector('.close').addEventListener('click', () => onClose());
			root.querySelector('.btn-right').addEventListener('click', () => onClose());

			root.querySelectorAll('.quest-menu-item').forEach(item => {
				item.addEventListener('click', e => onClickMenu(e));
			});

			const activeList = root.querySelector('#active-quest-list');
			if (activeList) {
				activeList.style.display = 'block';
			}

			this.draggable('.titlebar');
		}
	};

	/**
	 * Once append to the DOM, start to position the UI
	 */
	Quest.onAppend = function onAppend() {
		if (renewLayout) {
			this._host.style.left = `${Math.min(Math.max(0, _preferences.x), Renderer.width - 381)}px`;
			this._host.style.top = `${Math.min(Math.max(0, _preferences.y), Renderer.height - 466)}px`;

			const root = Quest.getRoot();

			const checkbox_background = _preferences.showwindow ? 'checkbox_on' : 'checkbox_off';
			Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/${checkbox_background}.bmp`, data => {
				const el = root.querySelector('.toggle-quest-image');
				if (el) {
					el.style.backgroundImage = `url(${data})`;
				}
			});

			Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/bg_quest1.bmp`, data => {
				const el = root.querySelector('.titlebar');
				if (el) {
					el.style.backgroundImage = `url(${data})`;
				}
			});

			if (!_preferences.show) {
				this.ui.hide();
			}

			questWindow.append();
		} else {
			_index = -1;

			this._host.style.left = `${Math.min(Math.max(0, _preferences.x), Renderer.width - 350)}px`;
			this._host.style.top = `${Math.min(Math.max(0, _preferences.y), Renderer.height - 250)}px`;

			const root = Quest.getRoot();

			Client.loadFile(`${DB.INTERFACE_PATH}basic_interface/tab_que_01.bmp`, data => {
				const el = root.querySelector('.quest-menu');
				if (el) {
					el.style.backgroundImage = `url(${data})`;
				}
			});

			root.querySelector('#active-quest-list').style.display = 'block';
			root.querySelector('#inactive-quest-list').style.display = 'none';
			root.querySelector('#all-quest-list').style.display = 'none';

			if (!_preferences.show) {
				this.ui.hide();
			}
		}
	};

	/**
	 * Clean up UI
	 */
	Quest.clean = function clean() {
		_active_menu = '';
		_questList = {};
		const root = Quest.getRoot();
		if (root) {
			if (renewLayout) {
				const activeList = root.querySelector('#active-quest-list');
				if (activeList) {
					activeList.style.display = 'block';
				}
				const inactiveList = root.querySelector('#inactive-quest-list');
				if (inactiveList) {
					inactiveList.style.display = 'none';
				}
				const featureList = root.querySelector('#feature-quest-list');
				if (featureList) {
					featureList.style.display = 'none';
				}
				const cooldownList = root.querySelector('#cooldown-quest-list');
				if (cooldownList) {
					cooldownList.style.display = 'none';
				}
			} else {
				const activeList = root.querySelector('#active-quest-list');
				if (activeList) {
					activeList.style.display = 'none';
				}
				const inactiveList = root.querySelector('#inactive-quest-list');
				if (inactiveList) {
					inactiveList.style.display = 'none';
				}
				const allList = root.querySelector('#all-quest-list');
				if (allList) {
					allList.style.display = 'none';
				}
			}
		}
		Quest.ClearQuestList();
		questHelper.clearQuestDesc();
		if (questWindow) {
			questWindow.ClearQuestList();
		}
		onClose();
	};

	/**
	 * Removing the UI from window, save preferences
	 */
	Quest.onRemove = function onRemove() {
		const hostDisplay = this._host ? getComputedStyle(this._host).display : 'none';
		_preferences.show = hostDisplay !== 'none';
		_preferences.y = parseInt(this._host.style.top, 10);
		_preferences.x = parseInt(this._host.style.left, 10);
		_preferences.save();
	};

	/**
	 * Window Shortcuts
	 */
	Quest.onShortCut = function onShurtCut(key) {
		switch (key.cmd) {
			case 'TOGGLE': {
				const hostDisplay = this._host ? getComputedStyle(this._host).display : 'none';
				if (hostDisplay !== 'none') {
					this.ui.hide();
				} else {
					this.ui.show();
					this.focus();
				}
				break;
			}
		}
	};

	/**
	 * Show/Hide UI
	 */
	Quest.toggle = function toggle() {
		const hostDisplay = this._host ? getComputedStyle(this._host).display : 'none';
		if (hostDisplay !== 'none') {
			this.ui.hide();
		} else {
			this.ui.show();
		}
	};

	/**
	 * Show the quest window, and the details of one quest when it is in the list
	 *
	 * @param {number} questID - 0 to only show the window
	 */
	Quest.showQuest = function showQuest(questID) {
		if (questID) {
			Quest.showQuestInfo(questID);
			return;
		}
		this.ui.show();
		this.focus();
	};

	/**
	 * Set Quest list
	 *
	 * @param {Array} quests
	 */
	Quest.setQuestList = function setQuestList(quests) {
		_questList = quests;
		Quest.ClearQuestList();
		for (const questID in quests) {
			Quest.addQuestToUI(quests[questID]);
		}
		if (questWindow) {
			questWindow.ClearQuestList();
			questWindow.setQuestList(_questList, _questNotShowList);
		}
	};

	/**
	 * Add new Quest
	 *
	 * @param {object} quest
	 * @param {number} questID
	 */
	Quest.addQuest = function addQuest(quest, questID) {
		_questList[questID] = quest;
		Quest.addQuestToUI(quest);
		if (questWindow) {
			questWindow.ClearQuestList();
			questWindow.setQuestList(_questList, _questNotShowList);
		}
	};

	/**
	 * Update Quest from list
	 *
	 * @param {object} hunt_info
	 * @param {number} questID
	 * @param {number} huntID
	 */
	Quest.updateMissionHunt = function updateMissionHunt(hunt_info, questID, huntID) {
		const hunt = _questList[questID].hunt_list[huntID];
		const prevHuntCount = hunt.huntCount;
		const prevMaxCount = hunt.maxCount;

		if (hunt_info.huntIDCount) {
			hunt.huntIDCount = hunt_info.huntIDCount;
		}
		if (hunt_info.maxCount) {
			hunt.maxCount = hunt_info.maxCount;
		}
		// A count can go back to 0, so take any number the server sends
		if (typeof hunt_info.huntCount === 'number') {
			hunt.huntCount = hunt_info.huntCount;
		}
		if (hunt_info.mobGID) {
			hunt.mobGID = hunt_info.mobGID;
		}

		// rAthena sends the same counts twice when a quest is added (0x8fe, then 0x9fa).
		// Only announce a change, so each objective is printed once.
		if (hunt.huntCount === prevHuntCount && hunt.maxCount === prevMaxCount) {
			if (questWindow) {
				questWindow.ClearQuestList();
				questWindow.setQuestList(_questList, _questNotShowList);
			}
			return;
		}

		const mob_name = _questList[questID].hunt_list[huntID].mobName;
		const quest_info = DB.getQuestInfo(questID);
		const chat_quest_text = `Mission [${quest_info.Title}], you killed [${mob_name}]. (${_questList[questID].hunt_list[huntID].huntCount}/${_questList[questID].hunt_list[huntID].maxCount})`;
		let self_msg;
		if (_questList[questID].hunt_list[huntID].maxCount == _questList[questID].hunt_list[huntID].huntCount) {
			self_msg = `${mob_name} [Completed]`;
		} else {
			self_msg = `${mob_name} [${_questList[questID].hunt_list[huntID].huntCount}/${_questList[questID].hunt_list[huntID].maxCount}]`;
		}

		ChatBox.addText(chat_quest_text, ChatBox.TYPE.ADMIN | ChatBox.TYPE.SELF, ChatBox.FILTER.QUEST);
		if (Session.Entity) {
			Session.Entity.dialog.set(self_msg, 'yellow');
		}
		if (questWindow) {
			questWindow.ClearQuestList();
			questWindow.setQuestList(_questList, _questNotShowList);
		}
	};

	/**
	 * Remove Quest from list
	 *
	 * @param {number} questID
	 */
	Quest.removeQuest = function removeQuest(questID) {
		delete _questList[questID];
		scheduleRefreshQuestUI();
	};

	/**
	 * Toggle Quest Active/Inactive
	 *
	 * @param {number} questID
	 * @param {boolean} active
	 */
	Quest.toggleQuestActive = function toggleQuestActive(questID, active) {
		_questList[questID].active = active;
		scheduleRefreshQuestUI();
	};

	/**
	 * return questID based on huntID/mobGID
	 *
	 * @param {number} ID
	 */
	Quest.getQuestIDByServerID = function getQuestIDByServerID(ID) {
		for (const key in _questList) {
			if (typeof _questList[key].hunt_list[ID] !== 'undefined') {
				return key;
			}
		}
		return -1;
	};

	/**
	 * Check if quest exists
	 *
	 * @param {number} questID
	 */
	Quest.questExists = function questExists(questID) {
		return typeof _questList[questID] !== 'undefined' ? true : false;
	};

	Quest.addQuestToUI = function addQuestToUI(quest) {
		const root = Quest.getRoot();
		if (!root) {
			return;
		}

		if (renewLayout) {
			let ul_id = '';
			const toggle_id = `qid${quest.questID}`;
			const show_id = `sid${quest.questID}`;
			const title = quest.title.length > 30 ? `${quest.title.substr(0, 30)}...` : quest.title;
			const summary = quest.summary.length > 30 ? `${quest.summary.substr(0, 30)}...` : quest.summary;
			const bt_check = _questNotShowList.includes(parseInt(Number(quest.questID)))
				? 'bt_check_off'
				: 'bt_check_on';

			const epoch_seconds = new Date() / 1000;
			let li_text;
			if (quest.end_time > 0 && quest.end_time > epoch_seconds) {
				ul_id = '#cooldown-quest-list';
				li_text =
					'<li> <div class="quest-item-icon"> <div class="quest-item-icon-image">' +
					' <span class="quest-item-icon-image-text">Quest</span> </div> </div>  <div class="quest-item-title"> <span class="quest-item-title-text">' +
					title +
					'</span>  </div> <div class="quest-item-display"> <div class="quest-item-display-image"> <span class="quest-item-display-image-text"></span> </div></div><div class="quest-item-summary"><span class="quest-item-summary-text">' +
					summary +
					'</span></div>				<div class="quest-item-toggle"><div class="quest-item-toggle-image"><span class="quest-item-toggle-image-text">Toggle</span></div></div></li>';
			} else if (quest.active == 1) {
				ul_id = '#active-quest-list';
				li_text =
					'<li> <div class="quest-item-icon"> <div class="quest-item-icon-image">' +
					' <span class="quest-item-icon-image-text">Quest</span> </div> </div>  <div class="quest-item-title"> <span class="quest-item-title-text">' +
					title +
					'</span>  </div> <div class="quest-item-display"> <button id="' +
					show_id +
					'" class="quest-item-display-image"> <span class="quest-item-display-image-text"></span> </button></div><div class="quest-item-summary"><span class="quest-item-summary-text">' +
					summary +
					'</span></div>				<div class="quest-item-toggle"><button id="' +
					toggle_id +
					'" class="quest-item-toggle-image"><span class="quest-item-toggle-image-text">Toggle</span></button></div></li>';
			} else {
				ul_id = '#inactive-quest-list';
				li_text =
					'<li> <div class="quest-item-icon"> <div class="quest-item-icon-image">' +
					' <span class="quest-item-icon-image-text">Quest</span> </div> </div>  <div class="quest-item-title"> <span class="quest-item-title-text">' +
					title +
					'</span>  </div> <div class="quest-item-display"> <div class="quest-item-display-image"> <span class="quest-item-display-image-text"></span> </div></div><div class="quest-item-summary"><span class="quest-item-summary-text">' +
					summary +
					'</span></div>				<div class="quest-item-toggle"><button id="' +
					toggle_id +
					'" class="quest-item-toggle-image"><span class="quest-item-toggle-image-text">Toggle</span></button></div></li>';
			}

			const ul = root.querySelector(ul_id);
			if (!ul) {
				return;
			}

			const li = document.createElement('li');
			li.className = 'quest-item';
			li.innerHTML = li_text;

			// Load background images for the quest item
			Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/bg_questlist.bmp`, data => {
				li.style.backgroundImage = `url(${data})`;
			});

			// Load quest icon
			Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/${quest.icon}`, data => {
				const iconEl = li.querySelector('.quest-item-icon-image');
				if (iconEl) {
					iconEl.style.backgroundImage = `url(${data})`;
				}
			});

			li.addEventListener('click', e => {
				if (e.target.tagName.toLowerCase() === 'button') {
					return;
				}
				questHelper.clearQuestDesc();
				questHelper.setQuestInfo(quest);
				questHelper.prepare();
				questHelper.append();
				questHelper.ui.show();
			});

			// Hover effect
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

			// Bind toggle button
			const toggleBtn = root.querySelector(`#${toggle_id}`);
			if (toggleBtn) {
				toggleBtn.addEventListener('click', e => onClickQuestToggle(e));

				// Load toggle icon
				if (quest.active == 1) {
					Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/bt_lock_open.bmp`, data => {
						toggleBtn.style.backgroundImage = `url(${data})`;
					});
				} else {
					Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/bt_lock.bmp`, data => {
						toggleBtn.style.backgroundImage = `url(${data})`;
					});
				}
			}

			// Bind show button
			const showBtn = root.querySelector(`#${show_id}`);
			if (showBtn) {
				showBtn.addEventListener('click', e => onClickQuestDisplay(e));
				Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/${bt_check}.bmp`, data => {
					showBtn.style.backgroundImage = `url(${data})`;
				});
			}
			return;
		}

		const toggle_id = `qid${quest.questID}`;
		const title = quest.title.length > 30 ? `${quest.title.substr(0, 30)}...` : quest.title;
		const pattern = /^ico_/;
		const quest_icon = pattern.test(quest.icon) ? 'SG_FEEL.bmp' : quest.icon;
		const li_text = `<div class="quest-item-icon"> <div class="quest-item-icon-image"></div> </div> <div class="quest-item-title"> <span class="quest-item-title-text">${title}</span> </div>`;

		const ul_id = quest.active == 1 ? '#active-quest-list' : '#inactive-quest-list';

		// Create list item for main list
		const li = document.createElement('li');
		li.id = toggle_id;
		li.className = `quest-item ${toggle_id}`;
		li.innerHTML = li_text;

		// Load quest icon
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

		// Create duplicate for "all" list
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

		if (renewLayout) {
			let background_image = '';
			root.querySelector('#active-quest-list').style.display = 'none';
			root.querySelector('#inactive-quest-list').style.display = 'none';
			root.querySelector('#feature-quest-list').style.display = 'none';
			root.querySelector('#cooldown-quest-list').style.display = 'none';

			switch (_active_menu) {
				case 'feature':
					background_image = 'bg_quest2';
					root.querySelector('#feature-quest-list').style.display = 'block';
					break;
				case 'inactive':
					background_image = 'bg_quest3';
					root.querySelector('#inactive-quest-list').style.display = 'block';
					break;
				case 'cooldown':
					background_image = 'bg_quest4';
					root.querySelector('#cooldown-quest-list').style.display = 'block';
					break;
				default:
					background_image = 'bg_quest1';
					root.querySelector('#active-quest-list').style.display = 'block';
			}

			Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/${background_image}.bmp`, data => {
				const titlebar = root.querySelector('.titlebar');
				if (titlebar) {
					titlebar.style.backgroundImage = `url(${data})`;
				}
			});
		} else {
			let background_image = '';
			root.querySelector('#active-quest-list').style.display = 'none';
			root.querySelector('#inactive-quest-list').style.display = 'none';
			root.querySelector('#all-quest-list').style.display = 'none';

			switch (_active_menu) {
				case 'inactive':
					background_image = 'tab_que_02';
					root.querySelector('#inactive-quest-list').style.display = 'block';
					break;
				case 'all':
					background_image = 'tab_que_03';
					root.querySelector('#all-quest-list').style.display = 'block';
					break;
				default:
					background_image = 'tab_que_01';
					root.querySelector('#active-quest-list').style.display = 'block';
			}

			Client.loadFile(`${DB.INTERFACE_PATH}basic_interface/${background_image}.bmp`, data => {
				const el = root.querySelector('.quest-menu');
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

		selectQuestRow(root, id, toggleEl);
	}

	/**
	 * The quest View opens: the old row unmarked, this one marked
	 *
	 * @param {ShadowRoot} root
	 * @param {number|string} id
	 * @param {?HTMLElement} row
	 */
	function selectQuestRow(root, id, row) {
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
		if (row) {
			row.style.backgroundColor = 'lightgray';
		}
	}

	function onClickQuestToggle(e) {
		const toggleEl = e.currentTarget;
		const tid = toggleEl.id;
		const id = tid.replace('qid', '');
		const _pkt = new PACKET.CZ.ACTIVE_QUEST();
		_pkt.questID = _questList[id].questID;
		_pkt.active = _questList[id].active == 1 ? 0 : 1;
		Network.sendPacket(_pkt);
	}

	function onClickView() {
		if (_index > -1) {
			questHelper.clearQuestDesc();
			questHelper.setQuestInfo(_questList[_index]);
			questHelper.prepare();
			questHelper.append();
			questHelper.ui.show();
		}
	}

	function onClickQuestCheckbox() {
		const root = Quest.getRoot();
		let checkbox_background;
		if (_preferences.showwindow) {
			checkbox_background = 'checkbox_off';
			questWindow.ui.hide();
		} else {
			checkbox_background = 'checkbox_on';
			questWindow.ui.show();
		}
		_preferences.showwindow = !_preferences.showwindow;
		_preferences.save();

		Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/${checkbox_background}.bmp`, data => {
			const el = root.querySelector('.toggle-quest-image');
			if (el) {
				el.style.backgroundImage = `url(${data})`;
			}
		});
	}

	function onClickQuestDisplay(e) {
		const root = Quest.getRoot();
		const displayEl = e.currentTarget;
		const cid = displayEl.id;
		const id = cid.replace('sid', '');
		const iid = parseInt(Number(id));

		let checkbox_background = '';
		if (_questNotShowList.includes(iid)) {
			const index = _questNotShowList.indexOf(iid);
			_questNotShowList.splice(index, 1);
			checkbox_background = 'bt_check_on';
		} else {
			_questNotShowList.push(iid);
			checkbox_background = 'bt_check_off';
		}

		Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/${checkbox_background}.bmp`, data => {
			const el = root.querySelector(`#${cid}`);
			if (el) {
				el.style.backgroundImage = `url(${data})`;
			}
		});

		questWindow.ClearQuestList();
		questWindow.setQuestList(_questList, _questNotShowList);
	}

	let _refreshQuestRaf = 0;

	function refreshQuestUI() {
		if (_refreshQuestRaf) {
			cancelAnimationFrame(_refreshQuestRaf);
			_refreshQuestRaf = 0;
		}
		Quest.ClearQuestList();
		Quest.setQuestList(_questList);
		if (questWindow) {
			questWindow.ClearQuestList();
			questWindow.setQuestList(_questList, _questNotShowList);
		}
	}

	function scheduleRefreshQuestUI() {
		if (_refreshQuestRaf) {
			return;
		}
		_refreshQuestRaf = requestAnimationFrame(() => {
			_refreshQuestRaf = 0;
			refreshQuestUI();
		});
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

	/**
	 * Close the window
	 */
	function onClose() {
		Quest.ui.hide();
	}

	/**
	 * Open the window on one quest, as a quest link does:
	 * show the window, go to the tab that
	 * lists the quest and show it. A quest in no list gets the client's
	 * "Not found Quest Info" box.
	 *
	 * @param {number} questID
	 */
	Quest.showQuestInfo = function showQuestInfo(questID) {
		const quest = _questList[questID];
		if (!quest) {
			UIManager.showMessageBox(`Not found Quest Info = ${questID}`, 'ok');
			return;
		}

		Quest.ui.show();
		Quest.focus();

		const root = Quest.getRoot();
		let menuId = quest.active == 1 ? 'active' : 'inactive';
		if (renewLayout) {
			// A quest goes into a tab when the lists are built: build them again,
			// so a cooldown that has run out is where the tab below looks for it
			refreshQuestUI();
			if (quest.end_time > 0 && quest.end_time > Date.now() / 1000) {
				menuId = 'cooldown';
			}
		}
		const menuItem = root && root.querySelector(`#${menuId}`);
		if (menuItem) {
			onClickMenu({ currentTarget: menuItem });
		}

		if (renewLayout) {
			_index = questID;
		} else {
			// the classic window's View opens the marked row: mark this one
			selectQuestRow(root, questID, root?.querySelector(`#${menuId}-quest-list .qid${questID}`));
		}
		questHelper.clearQuestDesc();
		questHelper.setQuestInfo(quest);
		questHelper.prepare();
		questHelper.append();
		questHelper.ui.show();
	};

	/**
	 * Export
	 */
	return UIManager.addComponent(Quest);
}
