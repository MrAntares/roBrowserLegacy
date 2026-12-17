/**
 * UI/GUI/TextLinks.js
 *
 * What a click on a markup link does (UITextViewer::Activate), for the
 * windows that show TextMarkup links.
 */

import ItemInfo from 'UI/Components/ItemInfo/ItemInfo.js';
import Navigation from 'UI/Components/Navigation/Navigation.js';
import UIManager from 'UI/UIManager.js';

/**
 * Item: its description (the client's item collection window), the
 * <INFO> arguments being "itemId[,identity]"
 *
 * @param {string} info
 */
function openItem(info) {
	const itemId = parseInt(info, 10);
	if (!itemId) {
		return;
	}
	if (ItemInfo.uid === itemId) {
		ItemInfo.remove();
		return;
	}
	ItemInfo.append();
	ItemInfo.uid = itemId;
	ItemInfo.setItem({ ITID: itemId, IsIdentified: true });
}

/**
 * Navigation: "map,x,y[,type,policy,option,target]"
 *
 * @param {string} info
 * @param {string} name
 */
function openNavigation(info, name) {
	if (!info) {
		return;
	}
	const shown = Navigation._host && getComputedStyle(Navigation._host).display !== 'none';
	if (Navigation.uid === info && shown) {
		Navigation.hide();
		return;
	}
	Navigation.show();
	Navigation.uid = info;
	Navigation.setNaviInfo(info, name);
}

/**
 * URL: the client opens it with the system's browser; here a new tab,
 * web addresses only. The client splits the link's info at its commas
 * (SplitTextLinkArguments) and opens the first part (Activate: GetLine(0)),
 * so a comma ends the address there too.
 *
 * @param {string} info
 */
function openUrl(info) {
	const url = String(info).split(',')[0].trim();
	if (/^https?:\/\//i.test(url)) {
		window.open(url, '_blank', 'noopener,noreferrer');
	}
}

/**
 * Quest: the quest window on that quest (CRenewQuestMgr::ShowQuestInfo).
 * Looked up when clicked: the quest window imports the windows that use
 * these links.
 *
 * @param {string} info - the quest id
 */
function openQuest(info) {
	const questID = parseInt(info, 10);
	if (!questID) {
		return;
	}
	const Quest = UIManager.getComponent('Quest');
	if (typeof Quest.showQuestInfo === 'function') {
		Quest.showQuestInfo(questID);
	}
}

/**
 * Tip: the tip box on that tip (UITipboxWnd::ShowTip). Looked up when
 * clicked: the tip box uses these links.
 *
 * @param {string} info - the tip id
 */
function openTip(info) {
	const id = parseInt(info, 10);
	if (!id) {
		return;
	}
	const TipBox = UIManager.getComponent('TipBox');
	if (typeof TipBox.showTip === 'function') {
		TipBox.showTip(id);
	}
}

/**
 * A tip tag in a chat line (UIItemTagButton with a tip): the tip box on
 * that tip
 *
 * @param {MouseEvent} event
 * @return {boolean} whether the click was on a tip tag
 */
export function onTipTagClick(event) {
	const tag = event.target && event.target.closest && event.target.closest('.tip-link');
	if (!tag) {
		return false;
	}
	openTip(tag.dataset.tip);
	return true;
}

/**
 * Handle a click on a markup link
 *
 * @param {MouseEvent} event
 * @return {boolean} whether the click was on a link
 */
export function onLinkClick(event) {
	const link = event.target && event.target.closest && event.target.closest('.ro-link');
	if (!link) {
		return false;
	}
	const info = link.dataset.linkInfo || '';
	switch (link.dataset.link) {
		case 'item':
			openItem(info);
			break;
		case 'navi':
			openNavigation(info, link.dataset.linkName);
			break;
		case 'quest':
			openQuest(info);
			break;
		case 'tip':
			openTip(info);
			break;
		case 'url':
			openUrl(info);
			break;
	}
	return true;
}
