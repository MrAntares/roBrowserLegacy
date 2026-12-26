/**
 * UI/Components/Quest/QuestHelperCommon.js
 *
 * Shared factory for the Quest information (helper) windows.
 *
 * Collapses the QuestHelper version siblings into a single
 * createQuestHelper(config) factory. Each version file passes its own
 * htmlText/cssText plus capability flags describing its real differences:
 *   - QuestHelper   : renewal layout (`renewLayout`), poring icons, reward /
 *                     deadline panels, shares the `Quest` preference key.
 *   - QuestHelperV1 : classic layout, monster <select> with killed/limited
 *                     counters, own `QuestHelperV1` preference key.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import Preferences from 'Core/Preferences.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import { LINK_CSS, markupToHtml } from 'UI/GUI/TextMarkup.js';
import { onLinkClick } from 'UI/GUI/TextLinks.js';

/**
 * Create a QuestHelper component from a version-specific configuration.
 *
 * @param {object} config
 * @param {string} config.name - component name (kept per version)
 * @param {string} config.htmlText - raw HTML for this version
 * @param {string} config.cssText - raw CSS for this version
 * @param {string} config.preferencesKey - Preferences key (kept per version)
 * @param {boolean} [config.renewLayout] - renewal layout (poring, rewards, deadline)
 */
export function createQuestHelper(config) {
	const { name, htmlText, cssText, preferencesKey, renewLayout = false } = config;

	/**
	 * Create Component
	 */
	const QuestHelper = new GUIComponent(name, cssText + LINK_CSS);

	QuestHelper.render = () => htmlText;

	/**
	 * @var {Preferences} structure
	 */
	const _preferences = Preferences.get(
		preferencesKey,
		{
			x: 200,
			y: 200,
			show: false
		},
		1.0
	);

	/**
	 * Initialize the component (event listener, etc.)
	 */
	QuestHelper.init = function init() {
		const root = QuestHelper.getRoot();

		const closeBtn = root.querySelector(renewLayout ? '.quest-info-bottom-btn' : '.quest-info-close-btn');
		if (closeBtn) {
			closeBtn.addEventListener('mousedown', e => e.stopImmediatePropagation());
			closeBtn.addEventListener('click', () => onClickClose());
		}

		// Links in the quest text (delegated)
		root.addEventListener('click', onLinkClick);

		this.draggable('.titlebar');

		if (renewLayout) {
			// Load poring images
			root.querySelectorAll('.quest-ui-img-poring').forEach(el => {
				Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/img_poring.bmp`, data => {
					el.style.backgroundImage = `url(${data})`;
				});
			});

			// Load titlebar background
			Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/bg_questsub.bmp`, data => {
				const titlebar = root.querySelector('.titlebar');
				if (titlebar) {
					titlebar.style.backgroundImage = `url(${data})`;
				}
			});
		} else {
			// Load titlebar background
			Client.loadFile(`${DB.INTERFACE_PATH}basic_interface/quest_window.bmp`, data => {
				const titlebar = root.querySelector('.titlebar');
				if (titlebar) {
					titlebar.style.backgroundImage = `url(${data})`;
				}
			});
		}
	};

	/**
	 * Once append to the DOM, start to position the UI
	 */
	QuestHelper.onAppend = function onAppend() {
		if (renewLayout) {
			this._host.style.left = `${Math.min(Math.max(0, _preferences.x + 382), Renderer.width - 342)}px`;
			this._host.style.top = `${Math.min(Math.max(0, _preferences.y), Renderer.height - 412)}px`;
		} else {
			this._host.style.left = `${Math.min(Math.max(0, _preferences.x + 382), Renderer.width - 350)}px`;
			this._host.style.top = `${Math.min(Math.max(0, _preferences.y), Renderer.height - 375)}px`;
		}
	};

	QuestHelper.setQuestInfo = renewLayout
		? function setQuestInfo(quest) {
				const root = QuestHelper.getRoot();
				if (!root) {
					return;
				}
				const titleEl = root.querySelector('.quest-info-title-panel-text');
				if (titleEl) {
					titleEl.innerHTML = markupToHtml(quest.title);
				}

				const descEl = root.querySelector('.quest-info-description-panel-text .quest-ui-text-span');
				if (descEl) {
					descEl.innerHTML = markupToHtml(quest.description);
				}

				const monsterEl = root.querySelector('.quest-info-monster-panel-text .quest-ui-text-span');
				if (monsterEl) {
					const ul = document.createElement('ul');
					ul.className = 'quest-ui-monster-list';
					for (const huntID in quest.hunt_list) {
						const hunt = quest.hunt_list[huntID];
						const li = document.createElement('li');
						li.textContent = `${hunt.mobName} ( ${hunt.huntCount} / ${hunt.maxCount} )`;
						ul.appendChild(li);
					}
					monsterEl.replaceChildren(ul);
				}

				if (quest.reward_exp_base > 0) {
					const baseEl = root.querySelector('.quest-info-reward-li-base');
					if (baseEl) {
						baseEl.textContent = quest.reward_exp_base;
					}
				}
				if (quest.reward_exp_job > 0) {
					const jobEl = root.querySelector('.quest-info-reward-li-job');
					if (jobEl) {
						jobEl.textContent = quest.reward_exp_job;
					}
				}

				for (let i = 0; i < quest.reward_item_list.length; i++) {
					const it = DB.getItemInfo(quest.reward_item_list[i].ItemID);
					const item_li =
						`<li class="quest-reward-item-li"><div class="quest-reward-item" data-index="${quest.reward_item_list[i].ItemID}">` +
						`<div class="quest-icon"></div></div><div class="quest-reward-item-info"><span class="quest-reward-item-name">${markupToHtml(it.identifiedDisplayName)}</span><br><span>${quest.reward_item_list[i].ItemNum}</span></div></li>`;
					const itemListEl = root.querySelector('.quest-info-reward-li-item-list');
					if (itemListEl) {
						itemListEl.insertAdjacentHTML('beforeend', item_li);
					}
					Client.loadFile(`${DB.INTERFACE_PATH}renew_questui/img_questiocn.bmp`, data => {
						const el = root.querySelector(
							`.quest-reward-item[data-index="${quest.reward_item_list[i].ItemID}"]`
						);
						if (el) {
							el.style.backgroundImage = `url(${data})`;
						}
					});
					Client.loadFile(`${DB.INTERFACE_PATH}item/${it.identifiedResourceName}.bmp`, data => {
						const el = root.querySelector(
							`.quest-reward-item[data-index="${quest.reward_item_list[i].ItemID}"] .quest-icon`
						);
						if (el) {
							el.style.backgroundImage = `url(${data})`;
						}
					});
				}

				if (quest.end_time) {
					const d = new Date(0);
					d.setUTCSeconds(quest.end_time);
					const deadlineEl = root.querySelector('.quest-info-bottom-deadline-info-text');
					if (deadlineEl) {
						deadlineEl.textContent = `Deadline [${d.toLocaleString()}]`;
					}
				}
			}
		: function setQuestInfo(quest) {
				const root = QuestHelper.getRoot();
				if (!root) {
					return;
				}
				const titleEl = root.querySelector('.title');
				if (titleEl) {
					titleEl.innerHTML = markupToHtml(quest.title);
				}
				const summaryEl = root.querySelector('.summary');
				if (summaryEl) {
					summaryEl.innerHTML = markupToHtml(quest.summary);
				}
				const objectiveEl = root.querySelector('.objective');
				if (objectiveEl) {
					objectiveEl.innerHTML = markupToHtml(quest.description);
				}

				const monsterEl = root.querySelector('.monster');
				if (monsterEl) {
					const select = document.createElement('select');
					select.className = 'monster-select';
					let first = true;
					for (const huntID in quest.hunt_list) {
						const hunt = quest.hunt_list[huntID];
						if (first) {
							const killedEl = root.querySelector('.killed');
							if (killedEl) {
								killedEl.textContent = hunt.huntCount;
							}
							const limitedEl = root.querySelector('.limited');
							if (limitedEl) {
								limitedEl.textContent = hunt.maxCount;
							}
							first = false;
						}
						const option = document.createElement('option');
						option.setAttribute('current', hunt.huntCount);
						option.setAttribute('max', hunt.maxCount);
						option.textContent = hunt.mobName;
						select.appendChild(option);
					}
					monsterEl.replaceChildren(select);
					select.addEventListener('change', e => onSelectMonster(e));
				}
			};

	QuestHelper.clearQuestDesc = renewLayout
		? function clearQuestDesc() {
				const root = QuestHelper.getRoot();
				if (!root) {
					return;
				}
				const titleEl = root.querySelector('.quest-info-title-panel-text');
				if (titleEl) {
					titleEl.innerHTML = '';
				}
				const descEl = root.querySelector('.quest-info-description-panel-text .quest-ui-text-span');
				if (descEl) {
					descEl.innerHTML = '';
				}
				const monsterEl = root.querySelector('.quest-info-monster-panel-text .quest-ui-text-span');
				if (monsterEl) {
					monsterEl.innerHTML = '<ul class="quest-ui-monster-list"><ul>';
				}
				const baseEl = root.querySelector('.quest-info-reward-li-base');
				if (baseEl) {
					baseEl.textContent = '';
				}
				const jobEl = root.querySelector('.quest-info-reward-li-job');
				if (jobEl) {
					jobEl.textContent = '';
				}
				const deadlineEl = root.querySelector('.quest-info-bottom-deadline-info-text');
				if (deadlineEl) {
					deadlineEl.textContent = '';
				}
				const itemListEl = root.querySelector('.quest-info-reward-li-item-list');
				if (itemListEl) {
					itemListEl.innerHTML = '';
				}
			}
		: function clearQuestDesc() {
				const root = QuestHelper.getRoot();
				if (!root) {
					return;
				}
				const titleEl = root.querySelector('.title');
				if (titleEl) {
					titleEl.innerHTML = '';
				}
				const summaryEl = root.querySelector('.summary');
				if (summaryEl) {
					summaryEl.innerHTML = '';
				}
				const objectiveEl = root.querySelector('.objective');
				if (objectiveEl) {
					objectiveEl.innerHTML = '';
				}
				const monsterEl = root.querySelector('.monster');
				if (monsterEl) {
					monsterEl.innerHTML = '';
				}
				const killedEl = root.querySelector('.killed');
				if (killedEl) {
					killedEl.textContent = '';
				}
				const limitedEl = root.querySelector('.limited');
				if (limitedEl) {
					limitedEl.textContent = '';
				}
			};

	/**
	 * Clean up UI
	 */
	QuestHelper.clean = function clean() {
		QuestHelper.ui.hide();
		onClose();
	};

	/**
	 * Removing the UI from window, save preferences
	 */
	QuestHelper.onRemove = function onRemove() {};

	/**
	 * Show/Hide UI
	 */
	QuestHelper.toggle = function toggle() {
		const hostDisplay = this._host ? getComputedStyle(this._host).display : 'none';
		if (hostDisplay !== 'none') {
			this.ui.hide();
		} else {
			this.ui.show();
		}
	};

	function onClickClose() {
		QuestHelper.ui.hide();
	}

	/**
	 * Close the window
	 */
	function onClose() {
		QuestHelper.ui.hide();
	}

	function onSelectMonster(e) {
		const root = QuestHelper.getRoot();
		const selectedOption = e.currentTarget.options[e.currentTarget.selectedIndex];
		const killedEl = root.querySelector('.killed');
		if (killedEl) {
			killedEl.textContent = selectedOption.getAttribute('current');
		}
		const limitedEl = root.querySelector('.limited');
		if (limitedEl) {
			limitedEl.textContent = selectedOption.getAttribute('max');
		}
	}

	/**
	 * Export
	 */
	return UIManager.addComponent(QuestHelper);
}
