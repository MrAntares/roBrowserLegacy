/**
 * UI/Components/SkillDelayInfo/SkillDelayInfo.js
 *
 * The skill casting info window (CUISkillDelayInfo, WID_SKILLDELAYINFO):
 * fixed and variable cast time, global delay and cooldown for each level of a
 * skill, from the client's SKILL_DELAY_LIST. The skill description window's
 * button opens it (clients from 2025-07-16).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import SKID from 'DB/Skills/SkillConst.js';
import { getElementalSize, getSkillDelayList, SKILL_DELAY_FLAG } from 'DB/Skills/SkillDelayList.js';
import Session from 'Engine/SessionStorage.js';
import EntityManager from 'Renderer/EntityManager.js';
import Renderer from 'Renderer/Renderer.js';
import KEYS from 'Controls/KeyEventHandler.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import { placeBeside } from 'UI/GUI/PlaceBeside.js';
import { formatDecimal } from 'UI/GUI/Format.js';
import 'UI/Elements/Elements.js';
import htmlText from './SkillDelayInfo.html?raw';
import cssText from './SkillDelayInfo.css?raw';

/**
 * Client message ids (MSGSTRINGID.h)
 */
const MSI = {
	SECOND: ['MSI_SECOND', 1808],
	DISABLE_FIXEDCASTING_REDUCTION: ['MSI_SKILL_DELAY_FLAG_DISABLE_FIXEDCASTING_REDUCTION', 4329],
	NOREDUCT: ['MSI_SKILL_DELAY_FLAG_NOREDUCT', 4330],
	SO_EL_ACTION: ['MSI_SKILL_DELAY_INFO_SO_EL_ACTION', 4335]
};

/**
 * A message by name, as the client finds msgstringtable.csv rows
 *
 * @param {[string, number]} message - name and msgstringtable.txt id
 * @param {string} defaultText
 * @return {string}
 */
function msg([name, id], defaultText) {
	return DB.getClientMessage(name, id, defaultText);
}

const LIST_TOP = 104;
const ROW_HEIGHT = 22;

const SkillDelayInfo = new GUIComponent('SkillDelayInfo', cssText);

SkillDelayInfo.render = () => htmlText;

/**
 * The skill shown, -1 for none
 */
SkillDelayInfo.skillId = -1;

/**
 * CUITime::SetTime: seconds to three decimals, trailing zeros dropped
 * (FormatDecimal(ms / 1000, 3, true)), then the "seconds" word.
 *
 * @param {number} ms
 * @return {string}
 */
function formatDelay(ms) {
	return formatDecimal(ms / 1000, 3, true) + msg(MSI.SECOND, ' sec');
}

/**
 * The skill's name: the first line of its description, as the client takes it
 * from GetSkillDescript, without colour codes.
 *
 * @param {number} skillId
 * @return {string}
 */
function skillTitle(skillId) {
	const text = String(DB.getSkillDescription(skillId) || '');
	const line = text.split(/\r?\n/)[0] || '';
	return line.replace(/\^[0-9a-fA-F]{6}/g, '').trim() || DB.getSkillName(skillId) || '';
}

SkillDelayInfo.init = function init() {
	const root = this.getRoot();
	root.querySelector('.titlebar .close').addEventListener('click', () => this.remove());
	this.draggable(root.querySelector('.titlebar'));
};

SkillDelayInfo.onKeyDown = function onKeyDown(event) {
	if ((event.which === KEYS.ESCAPE || event.key === 'Escape') && this.__active) {
		this.remove();
		event.stopImmediatePropagation();
		return false;
	}
	return true;
};

SkillDelayInfo.onRemove = function onRemove() {
	this.skillId = -1;
};

/**
 * CUISkillDelayInfo::SetSkill: fill the table and size the window to it
 *
 * @param {number} skillId
 */
SkillDelayInfo.setSkill = function setSkill(skillId) {
	this.skillId = skillId;
	const root = this.getRoot();

	root.querySelector('.skill-name').textContent = skillTitle(skillId);

	const elemental = Session.elementalId > -1 ? EntityManager.get(Session.elementalId) : null;
	const { rows, flag } = getSkillDelayList(skillId, {
		elementalSize: elemental ? getElementalSize(elemental._job ?? elemental.job) : 0
	});
	const list = root.querySelector('.rows');
	list.textContent = '';
	rows.forEach((row, index) => {
		const el = document.createElement('div');
		el.className = 'row';
		const level = document.createElement('div');
		level.className = 'level-cell';
		level.textContent = String(index + 1);
		el.appendChild(level);
		for (let type = 0; type < 4; ++type) {
			const time = document.createElement('div');
			time.className = `time t${type}`;
			time.textContent = formatDelay(row[type] || 0);
			el.appendChild(time);
		}
		list.appendChild(el);
	});

	const lines = [];
	if (flag & SKILL_DELAY_FLAG.DISABLE_FIXEDCASTING_REDUCTION) {
		lines.push(msg(MSI.DISABLE_FIXEDCASTING_REDUCTION, ''));
	}
	if (flag & SKILL_DELAY_FLAG.NOREDUCT) {
		if (lines.length) {
			lines.push('');
		}
		lines.push(msg(MSI.NOREDUCT, ''));
	}
	if (skillId === SKID.SO_EL_ACTION) {
		const text = msg(MSI.SO_EL_ACTION, '');
		if (text) {
			lines.push(text);
		}
	}

	const listBottom = LIST_TOP + rows.length * ROW_HEIGHT;
	const description = root.querySelector('.description');
	const body = root.querySelector('#SkillDelayInfo');
	if (!lines.length) {
		description.style.display = 'none';
		body.style.height = `${listBottom + 10}px`;
	} else {
		// msgstringtable writes line breaks as a literal "\n"
		description.textContent = lines.join('\n').replace(/\\n/g, '\n');
		description.style.display = 'block';
		description.style.top = `${listBottom + 10}px`;
		body.style.height = `${listBottom + 10 + description.offsetHeight + 10}px`;
	}
};

/**
 * UM_REFRESH: draw the shown skill again (the elemental changed)
 */
SkillDelayInfo.refresh = function refresh() {
	if (this.__active && this.skillId > -1) {
		this.setSkill(this.skillId);
	}
};

/**
 * Open the window for a skill, beside the window that asked
 * (UISkillDescribeWnd's ID_HELP)
 *
 * @param {number} skillId
 * @param {HTMLElement} [anchor]
 */
SkillDelayInfo.showSkill = function showSkill(skillId, anchor) {
	if (!this.__active) {
		this.append();
	}
	this.setSkill(skillId);
	if (anchor) {
		placeBeside(this._host, anchor, Renderer.width, Renderer.height);
	}
	this.focus();
};

export default UIManager.addComponent(SkillDelayInfo);
