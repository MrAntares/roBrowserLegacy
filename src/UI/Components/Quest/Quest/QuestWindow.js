/**
 * UI/Components/Quest/QuestWindow.js
 *
 * Manage interface for Quest Window
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import Preferences from 'Core/Preferences.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import htmlText from './QuestWindow.html?raw';
import cssText from './QuestWindow.css?raw';

const _preferences = Preferences.get(
	'Quest',
	{
		x: 200,
		y: 200,
		show: false,
		showwindow: true
	},
	1.0
);

/**
 * Create Component
 */
const QuestWindow = new GUIComponent('QuestWindow', cssText);

QuestWindow.render = () => htmlText;

/**
 * Mouse can cross this UI
 */
QuestWindow.mouseMode = GUIComponent.MouseMode.CROSS;

/**
 * Initialize the component (event listener, etc.)
 */
QuestWindow.init = function init() {};

/**
 * Once append to the DOM, start to position the UI
 */
QuestWindow.onAppend = function onAppend() {
	if (!_preferences.showwindow) {
		this.ui.hide();
	}
};

/**
 * Clean up UI
 */
QuestWindow.clean = function clean() {
	QuestWindow.ui.hide();
};

/**
 * Set Quest list
 *
 * @param {Array} quests
 */
QuestWindow.setQuestList = function setQuestList(quests, questNotShowList) {
	let already_show = 0;
	for (const questID in quests) {
		if (!questNotShowList.includes(quests[questID].questID)) {
			if (!isInCooldown(quests[questID])) {
				if (quests[questID].active == 1 && already_show < 4) {
					QuestWindow.addQuestToUI(quests[questID]);
					already_show++;
				}
			}
		}
	}
};

function isInCooldown(quest) {
	if (quest.end_time == 0) {
		return false;
	}
	const epoch_seconds = new Date() / 1000;
	if (quest.end_time > epoch_seconds) {
		return true;
	}
	return false;
}

QuestWindow.ClearQuestList = function ClearQuestList() {
	const root = this.getRoot();
	if (!root) {
		return;
	}
	const ul = root.querySelector('.quest-window-ul');
	if (ul) {
		ul.innerHTML = '';
	}
};

QuestWindow.addQuestToUI = function addQuestToUI(quest) {
	const root = this.getRoot();
	if (!root) {
		return;
	}
	const title = quest.title.length > 25 ? `${quest.title.substr(0, 25)}...` : quest.title;
	const summary = quest.summary.length > 25 ? `${quest.summary.substr(0, 25)}...` : quest.summary;
	const ul = root.querySelector('.quest-window-ul');
	if (!ul) {
		return;
	}

	const li = document.createElement('li');
	li.className = 'quest-window-li';

	const titleDiv = document.createElement('div');
	titleDiv.className = 'quest-window-li-title';
	titleDiv.textContent = title;

	const summaryDiv = document.createElement('div');
	summaryDiv.className = 'quest-window-li-summary';
	summaryDiv.textContent = summary;

	const monsterDiv = document.createElement('div');
	monsterDiv.className = 'quest-window-li-monster';
	const monsterUl = document.createElement('ul');
	for (const huntID in quest.hunt_list) {
		const hunt = quest.hunt_list[huntID];
		const huntLi = document.createElement('li');
		huntLi.textContent = `${hunt.mobName} ( ${hunt.huntCount} / ${hunt.maxCount} )`;
		monsterUl.appendChild(huntLi);
	}
	monsterDiv.appendChild(monsterUl);

	li.append(titleDiv, summaryDiv, monsterDiv);
	ul.appendChild(li);
};

/**
 * Export
 */
export default UIManager.addComponent(QuestWindow);
