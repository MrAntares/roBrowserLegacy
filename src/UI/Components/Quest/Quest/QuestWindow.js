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
 * Escape HTML to prevent raw quest strings from breaking tracker markup
 */
function escapeHtml(str) {
	return String(str || '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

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

	const title = escapeHtml(quest.title);
	const summary = escapeHtml(quest.summary);
	let list = '';

	for (const huntID in quest.hunt_list) {
		const mob = quest.hunt_list[huntID];
		const isDone = mob.maxCount > 0 && mob.huntCount >= mob.maxCount;
		list += `<li><span class="mob-name">${escapeHtml(mob.mobName)}</span><span class="mob-count${isDone ? ' is-complete' : ''}">${mob.huntCount} / ${mob.maxCount}</span></li>`;
	}

	const monsterBlock = list ? `<div class="quest-window-li-monster"><ul>${list}</ul></div>` : '';
	const ul = root.querySelector('.quest-window-ul');
	if (ul) {
		ul.insertAdjacentHTML(
			'beforeend',
			`<li class="quest-window-li"><div class="quest-window-li-title" title="${title}">${title}</div>${summary ? `<div class="quest-window-li-summary">${summary}</div>` : ''}${monsterBlock}</li>`
		);
	}
};

/**
 * Export
 */
export default UIManager.addComponent(QuestWindow);