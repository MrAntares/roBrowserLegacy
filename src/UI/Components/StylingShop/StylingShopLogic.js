/**
 * UI/Components/StylingShop/StylingShopLogic.js
 *
 * What the stylist window (UIStylingShopWnd) works out from stylingshopinfo.lub and the
 * character's look: the next style, the costs, which costs are paid, and what to buy. Kept apart
 * from the drawing; every function takes `call`, which runs one of the lua's StylingShop_*
 * functions and returns its results as an array (lua's nil as null).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import { isTreeGroupThree, isThirdJob, isDoram } from 'DB/Jobs/JobClassification.js';

/**
 * The style kinds (STYLE_TABLE_*): rows of the cost list, in the order they are found
 */
export const STYLE = Object.freeze({
	HEAD_PALETTE: 1,
	HEAD_STYLE: 2,
	BODY_PALETTE: 3,
	TOP_ACCESSORY: 4,
	MID_ACCESSORY: 5,
	BOTTOM_ACCESSORY: 6,
	BODY_STYLE: 7
});

/**
 * Client message ids (MSGSTRINGID.h)
 */
export const MSI = Object.freeze({
	SKILL_FAIL: 1575,
	BANK_3: 2773, // "On Hand:"
	BANK_0_MINI: 2780, // "Insufficient Zeny"
	STYLING_SHOP: 2813,
	NEED_COUPON: 2814,
	OPEN_COUPON: 2815,
	DELETE_CHAR: 2816,
	FAIL_TO_ADD_CHAR_TO_LIKE: 2817,
	ADJUST_NEW_CHAR_STYLE: 2818,
	REGISTER_BOOKMARK: 2819,
	SUGGEST_TO_GO_TO_BANK: 2820,
	ACCESSORYWND: 2831,
	SECOND_COSTUMEWND: 2832,
	LIKELISTWND: 2833,
	IS_NOT_COLORING_HEAD: 2834,
	OPENING_COMMENT: 2835,
	SUCCESS: 2836,
	BASICSTYLE: 2837,
	COLOR_RESET: 3912
});

const int = value => (typeof value === 'number' ? value | 0 : 0);
const bool = value => value === true;

/**
 * CSession::IsTreeGroupTwo: the 3rd classes and their mounts, without the 2nd-costume bodies
 */
export function isTreeGroupTwo(job) {
	return isThirdJob(job) && !(job >= 4332 && job <= 4348);
}

// the classes CSession::IsThirdJobOrHigher names on top of the two tree groups
const THIRD_OR_HIGHER = new Set([
	4190,
	4191,
	4192,
	4193, // Super Novice Expanded
	4211,
	4212,
	4213,
	4214,
	4223,
	4224, // Kagerou, Oboro
	4215,
	4216,
	4229,
	4237, // Rebellion
	4218,
	4219,
	4220,
	4221, // Summoner
	4239,
	4240,
	4241,
	4242,
	4243,
	4244,
	4245,
	4246,
	4247,
	4248, // Star Emperor, Soul Reaper
	4353,
	4354 // Karnos
]);

/**
 * CSession::IsThirdJobOrHigher
 */
export function isThirdJobOrHigher(job) {
	return isTreeGroupThree(job) || isTreeGroupTwo(job) || THIRD_OR_HIGHER.has(job);
}

/**
 * Whether the costume tab works for this job (UIStylingShopWnd::OnCreate, SendMsg)
 */
export function hasCostumeTab(job) {
	return isTreeGroupThree(job) || isTreeGroupTwo(job);
}

/**
 * UIDisplayCharacter::GetStyleTable: the lua table of a style kind, a Doram's own for hair and body
 */
export function styleTable(type, displayJob) {
	const name = {
		[STYLE.HEAD_PALETTE]: 'HeadPalette',
		[STYLE.HEAD_STYLE]: 'HeadStyle',
		[STYLE.BODY_PALETTE]: 'BodyPalette',
		[STYLE.BODY_STYLE]: 'BodyStyle',
		[STYLE.TOP_ACCESSORY]: 'TopAccessory',
		[STYLE.MID_ACCESSORY]: 'MidAccessory',
		[STYLE.BOTTOM_ACCESSORY]: 'BottomAccessory'
	}[type];

	switch (type) {
		case STYLE.HEAD_PALETTE:
		case STYLE.TOP_ACCESSORY:
		case STYLE.MID_ACCESSORY:
		case STYLE.BOTTOM_ACCESSORY:
			return name;
		default:
			return isDoram(displayJob) ? 'Doram' + name : name;
	}
}

/**
 * The look a preview starts from (UIDisplayCharacter::LoadSessionStyle)
 *
 * @param {object} session - the character's look (see the component's sessionLook)
 */
export function sessionStyle(session) {
	return {
		robe: session.robe,
		head: session.head,
		job: session.bodyCostume,
		headPalette: session.headPalette,
		bodyStyle: session.bodyPalette, // the body palette, as the client names it
		topAccessory: session.top,
		middleAccessory: session.mid,
		bottomAccessory: session.bottom
	};
}

/**
 * A preview (UIDisplayCharacter)
 */
export function createDisplay(session) {
	return Object.assign(
		{
			slotNumber: 0,
			direction: 0,
			topAccessoryItemId: 0,
			middleAccessoryItemId: 0,
			bottomAccessoryItemId: 0,
			jobs: [] // m_jobs: [job, body style] by job, from LoadCostumes
		},
		sessionStyle(session)
	);
}

/**
 * UIDisplayCharacter::CopyStyle
 */
export function copyStyle(to, from) {
	for (const key of [
		'slotNumber',
		'direction',
		'robe',
		'head',
		'job',
		'headPalette',
		'bodyStyle',
		'topAccessory',
		'middleAccessory',
		'bottomAccessory',
		'topAccessoryItemId',
		'middleAccessoryItemId',
		'bottomAccessoryItemId'
	]) {
		to[key] = from[key];
	}
}

/**
 * UIDisplayCharacter::LoadCostumes: the bodies the character's job can wear, kept by job
 * (a std::map, so walked in job order)
 */
export function loadCostumes(call, display, session) {
	display.job = session.bodyCostume;
	const jobs = new Map();
	const count = int(call('StylingShop_GetCostumeSize', session.job)[0]);
	let value = 0;
	for (let i = 0; i < count; ++i) {
		const result = call('StylingShop_GetChangeCostume', session.job, value);
		const key = int(result[0]);
		value = int(result[1]);
		if (!jobs.has(key)) {
			jobs.set(key, value);
		}
	}
	display.jobs = [...jobs.entries()].sort((a, b) => a[0] - b[0]);
}

/**
 * The 1st-class High Novice to High Thief draw body palettes 0 and 1 the same: there the arrows
 * step over 0 when the character wears 1
 */
function isHighFirstClass(job) {
	return job > 4000 && job <= 4007;
}

/**
 * UIDisplayCharacter::SelectNextStyle
 *
 * @returns {number} the next goods
 */
export function selectNextStyle(call, table, goods, session) {
	let size = int(call('StylingShop_GetSizeInTable', table)[0]);
	if (size === 0) {
		return goods;
	}

	if (!isThirdJobOrHigher(session.displayJob) && (table === 'BodyPalette' || table === 'DoramBodyPalette')) {
		size = 3;
	}

	const high = isHighFirstClass(session.displayJob) && session.bodyPalette === 1;
	if (high && goods === 1 && table === 'BodyPalette') {
		goods = 0;
	}

	let sequence = int(call('StylingShop_GetSeqnumber_by_goods', table, goods)[0]);
	++sequence;
	if (size < sequence) {
		sequence = 1;
	}
	// the client asks GetSeqnumber_by_goods here too, with the sequence as the goods
	goods = int(call('StylingShop_GetSeqnumber_by_goods', table, sequence)[0]);

	if (high && goods === 0) {
		goods = 1;
	}
	return goods;
}

/**
 * UIDisplayCharacter::SelectPreviousStyle
 *
 * @returns {number} the previous goods
 */
export function selectPreviousStyle(call, table, goods, session) {
	let size = int(call('StylingShop_GetSizeInTable', table)[0]);
	if (size === 0) {
		return goods;
	}

	if (!isThirdJobOrHigher(session.displayJob) && (table === 'BodyPalette' || table === 'DoramBodyPalette')) {
		size = 3;
	}

	const high = isHighFirstClass(session.displayJob) && session.bodyPalette === 1;
	if (high && goods === 1) {
		goods = 0;
	}

	let sequence = int(call('StylingShop_GetSeqnumber_by_goods', table, goods)[0]);
	--sequence;
	if (sequence < 1) {
		sequence = size;
	}
	if (sequence <= 0) {
		sequence = 1;
	}
	goods = int(call('StylingShop_GetGoods', table, sequence)[0]);

	if (high && goods === 0) {
		goods = 1;
	}
	return goods;
}

/**
 * Step through the costume bodies (UICostumeChangeWnd::SendMsg, STYLINGSHOP_BUTTON_JOB_PREV/NEXT)
 */
export function stepCostume(display, forward) {
	const jobs = display.jobs;
	if (jobs.length < 2) {
		return;
	}
	let index = jobs.findIndex(entry => entry[0] === display.job);
	if (forward) {
		index = index < 0 ? 0 : (index + 1) % jobs.length;
	} else {
		index = index <= 0 ? jobs.length - 1 : index - 1;
	}
	display.job = jobs[index][0];
}

/**
 * The cost list's state (UIShowInfoWnd)
 */
export function createInfo() {
	return {
		list: [], // the changed styles, in the order found
		changed: [false, false, false, false, false, false],
		costumeChanged: false,
		checks: [false, false, false, false, false, false, false, false],
		buyable: false
	};
}

/**
 * UIShowInfoWnd::ResetCheckBoxes / the reset in CheckColoringGoods
 */
export function clearInfo(info) {
	info.list.length = 0;
	info.changed.fill(false);
	info.costumeChanged = false;
	info.checks.fill(false);
}

/**
 * UIShowInfoWnd::CheckColoringGoods: the list starts again once a style is put back
 */
function checkColoringGoods(call, info, display, session) {
	let coloring = true;
	if (isDoram(session.displayJob)) {
		coloring = bool(call('StylingShop_GetIsColoring_by_goods', display.head)[0]);
	}

	const c = info.changed;
	if (
		coloring &&
		!(
			(c[0] && display.headPalette === session.headPalette) ||
			(c[1] && display.head === session.head) ||
			(info.costumeChanged && display.job === session.bodyCostume) ||
			(c[2] && display.bodyStyle === session.bodyPalette) ||
			(c[3] && (display.topAccessory === session.top || display.topAccessory === 0)) ||
			(c[4] && (display.middleAccessory === session.mid || display.middleAccessory === 0)) ||
			// the client tests the middle accessory here as well
			(c[5] && (display.bottomAccessory === session.bottom || display.middleAccessory === 0))
		)
	) {
		return coloring;
	}

	clearInfo(info);
	return coloring;
}

/**
 * UIShowInfoWnd::UpdateChangedStyles: add the styles that differ from the character's
 */
export function updateChangedStyles(call, info, display, session) {
	const coloring = checkColoringGoods(call, info, display, session);
	const add = type => {
		info.checks[info.list.length] = true;
		info.list.push(type);
	};

	if (!info.changed[0] && display.headPalette !== session.headPalette && coloring) {
		add(STYLE.HEAD_PALETTE);
		info.changed[0] = true;
	}
	if (!info.changed[1] && display.head !== session.head) {
		add(STYLE.HEAD_STYLE);
		info.changed[1] = true;
	}
	if (!info.changed[2] && display.bodyStyle !== session.bodyPalette) {
		add(STYLE.BODY_PALETTE);
		info.changed[2] = true;
	}

	let sequence = int(call('StylingShop_GetSeqnumber_by_goods', 'TopAccessory', display.topAccessoryItemId)[0]);
	if (!info.changed[3] && display.topAccessory !== session.top && display.topAccessory !== 0 && sequence !== 0) {
		add(STYLE.TOP_ACCESSORY);
		info.changed[3] = true;
	}
	sequence = int(call('StylingShop_GetSeqnumber_by_goods', 'MidAccessory', display.middleAccessoryItemId)[0]);
	if (
		!info.changed[4] &&
		display.middleAccessory !== session.mid &&
		display.middleAccessory !== 0 &&
		sequence !== 0
	) {
		add(STYLE.MID_ACCESSORY);
		info.changed[4] = true;
	}
	sequence = int(call('StylingShop_GetSeqnumber_by_goods', 'BottomAccessory', display.bottomAccessoryItemId)[0]);
	if (
		!info.changed[5] &&
		display.bottomAccessory !== session.bottom &&
		display.bottomAccessory !== 0 &&
		sequence !== 0
	) {
		add(STYLE.BOTTOM_ACCESSORY);
		info.changed[5] = true;
	}

	// the costume tab still previews another body where the packet cannot buy it
	if (!info.costumeChanged && session.buysBodyStyle && display.job !== session.bodyCostume) {
		add(STYLE.BODY_STYLE);
		info.costumeChanged = true;
	}
}

/**
 * The goods a row's cost is looked up by
 */
function paymentGoods(type, display) {
	switch (type) {
		case STYLE.HEAD_PALETTE:
			return display.headPalette;
		case STYLE.HEAD_STYLE:
			return display.head;
		case STYLE.BODY_PALETTE:
			return display.bodyStyle;
		case STYLE.TOP_ACCESSORY:
			return display.topAccessoryItemId;
		case STYLE.MID_ACCESSORY:
			return display.middleAccessoryItemId;
		case STYLE.BOTTOM_ACCESSORY:
			return display.bottomAccessoryItemId;
	}
	return 0;
}

/**
 * UIShowInfoWnd::GetPayment: zeny, or the coupon, and the box the coupon comes in
 */
export function getPayment(call, type, display, session) {
	const result =
		type === STYLE.BODY_STYLE
			? call('StylingShop_GetPaymentChangeCostume', session.job, display.job)
			: call(
					'StylingShop_GetPayment_by_goods',
					styleTable(type, session.displayJob),
					paymentGoods(type, display)
				);
	return { zeny: int(result[0]), itemId: int(result[1]), costumeItemId: int(result[2]) };
}

/**
 * The item a row pays for or with, for its icon (UIShowInfoWnd::DrawPaymentItem)
 */
function rowIconItem(type, display, itemId) {
	switch (type) {
		case STYLE.TOP_ACCESSORY:
			return display.topAccessoryItemId;
		case STYLE.MID_ACCESSORY:
			return display.middleAccessoryItemId;
		case STYLE.BOTTOM_ACCESSORY:
			return display.bottomAccessoryItemId;
	}
	return itemId;
}

/**
 * UIShowInfoWnd::DrawPayments, without the drawing: each row's cost and whether it is paid, and
 * whether the whole list can be bought
 *
 * @param {Function} call - lua
 * @param {object} info - the list (UIShowInfoWnd)
 * @param {object} display - its preview
 * @param {object} session - the character (zeny, bank, hasItem)
 * @returns {Array<object>} rows: {type, zeny, itemId, costumeItemId, payable, kind, iconItem, tooltip}
 *   kind 'zeny' (struck through when not payable), 'item' (a coupon, struck through when not payable),
 *   'item icon' (a missing coupon without a box: its icon only), 'coupon box' (the box is there),
 *   'reset' (dye removal), 'costume' (a free body) or 'free' (nothing drawn)
 */
export function paymentRows(call, info, display, session) {
	const rows = [];
	info.buyable = true;
	let totalZeny = 0;

	info.list.forEach((type, row) => {
		const { zeny, itemId, costumeItemId } = getPayment(call, type, display, session);
		const entry = { type, zeny, itemId, costumeItemId, payable: false, kind: 'free', iconItem: 0, tooltip: '' };

		// UIShowInfoWnd::CheckPayment
		if (zeny) {
			const total = zeny + totalZeny;
			if (session.zeny >= total) {
				entry.payable = true;
			} else {
				entry.tooltip = session.zeny + session.bank >= total ? MSI.SUGGEST_TO_GO_TO_BANK : MSI.BANK_0_MINI;
			}
		} else {
			entry.payable = !itemId || session.hasItem(itemId);
		}

		if (entry.payable) {
			// the client adds the cost only for a row already checked, so a row that has just
			// become payable did not count towards the next ones
			totalZeny += zeny;
			info.checks[row] = true;
		} else {
			info.buyable = false;
			info.checks[row] = false;
		}

		if (zeny) {
			entry.kind = 'zeny';
			entry.iconItem = rowIconItem(type, display, 0);
		} else if (itemId) {
			entry.kind = 'item';
			entry.iconItem = rowIconItem(type, display, itemId);
			if (!entry.payable) {
				entry.tooltip = MSI.NEED_COUPON;
				if (!costumeItemId) {
					// no box to name: only the greyed coupon
					entry.kind = 'item icon';
				} else if (session.hasItem(costumeItemId)) {
					// the coupon is still in its box: its icon as payable, the box's name
					entry.kind = 'coupon box';
					entry.tooltip = MSI.OPEN_COUPON;
				}
			}
		} else if (type === STYLE.HEAD_PALETTE) {
			entry.kind = 'reset';
		} else if (type === STYLE.BODY_STYLE) {
			entry.kind = 'costume';
		}

		rows.push(entry);
	});

	for (let i = info.list.length; i < 8; ++i) {
		info.checks[i] = false;
	}

	if (!info.list.length) {
		info.buyable = false;
	}

	return rows;
}

/**
 * UIShowInfoWnd::SendStyleChange: what to buy, as the lua's sequence numbers (0 for none). The
 * 2026 client sends them as CZ_REQ_STYLE_CHANGE_V3 kind/value pairs; servers take them in
 * CZ_REQ_STYLE_CHANGE(2)'s fields.
 *
 * @returns {object|null} the fields, or null when nothing is checked
 */
export function styleChange(call, info, display, session) {
	const fields = {
		HeadPalette: 0,
		HeadStyle: 0,
		BodyPalette: 0,
		TopAccessory: 0,
		MidAccessory: 0,
		BottomAccessory: 0,
		BodyStyle: 0
	};
	const seq = (type, goods) =>
		int(call('StylingShop_GetSeqnumber_by_goods', styleTable(type, session.displayJob), goods)[0]);

	let changed = false;
	info.list.forEach((type, index) => {
		if (!info.checks[index]) {
			return;
		}
		changed = true;
		switch (type) {
			case STYLE.HEAD_PALETTE:
				fields.HeadPalette = seq(type, display.headPalette);
				break;
			case STYLE.HEAD_STYLE:
				fields.HeadStyle = seq(type, display.head);
				break;
			case STYLE.BODY_PALETTE:
				fields.BodyPalette = seq(type, display.bodyStyle);
				break;
			case STYLE.TOP_ACCESSORY:
				fields.TopAccessory = seq(type, display.topAccessoryItemId);
				break;
			case STYLE.MID_ACCESSORY:
				fields.MidAccessory = seq(type, display.middleAccessoryItemId);
				break;
			case STYLE.BOTTOM_ACCESSORY:
				fields.BottomAccessory = seq(type, display.bottomAccessoryItemId);
				break;
			case STYLE.BODY_STYLE: {
				const entry = display.jobs.find(job => job[0] === display.job);
				fields.BodyStyle = entry ? entry[1] : 0;
				break;
			}
		}
	});

	return changed ? fields : null;
}

/**
 * Whether a favourite holds this look (IsSavedStyle)
 */
export function isSavedStyle(slots, display) {
	return slots.some(
		saved =>
			saved &&
			saved.head === display.head &&
			saved.headPalette === display.headPalette &&
			saved.bodyStyle === display.bodyStyle &&
			saved.topAccessory === display.topAccessory &&
			saved.middleAccessory === display.middleAccessory &&
			saved.bottomAccessory === display.bottomAccessory &&
			saved.job === display.job
	);
}

/**
 * The favourites as the client saves them (savedata\LikeListInfoFile.lua, UIMyStyleWnd::SaveLikeList),
 * the other characters' kept as they are
 *
 * @param {string} text - what was saved before
 * @param {string} name - this character
 * @param {Array<object|null>} slots - this character's two favourites
 */
export function saveLikeList(text, name, slots) {
	let out = '';
	for (const style of parseLikeList(text)) {
		if (style.characterName !== name && style.slotNum <= 2) {
			out += formatLikeStyle(style.characterName, style);
		}
	}
	slots.forEach(display => {
		if (display) {
			out += formatLikeStyle(name, {
				slotNum: display.slotNumber,
				headPaletteNum: display.headPalette,
				headStyle: display.head,
				bodyStyle: display.job,
				bodyPaletteNum: display.bodyStyle,
				topAccNum: display.topAccessory,
				midAccNum: display.middleAccessory,
				bottomAccNum: display.bottomAccessory,
				robe: display.robe
			});
		}
	});
	return out;
}

function formatLikeStyle(name, s) {
	return (
		`characterName:${name}\nslotNum:${s.slotNum}\nheadPaletteNum:${s.headPaletteNum}\nheadStyle:${s.headStyle}\n` +
		`bodyStyle:${s.bodyStyle}\nbodyPaletteNum:${s.bodyPaletteNum}\ntopAccNum:${s.topAccNum}\nmidAccNum:${s.midAccNum}\n` +
		`bottomAccNum:${s.bottomAccNum}\nRobe:${s.robe}\n*\n`
	);
}

/**
 * Read the saved favourites (UIMyStyleWnd::LoadLikeList): "key:value" lines, each style ended by "*"
 *
 * @returns {Array<object>} styles
 */
export function parseLikeList(text) {
	const styles = [];
	let style = { slotNum: 0 };
	let name = '';
	for (const raw of String(text || '').split(/\r?\n|\r/)) {
		const line = raw.trim();
		if (line === '*') {
			styles.push(Object.assign({ characterName: name }, style));
			style = { slotNum: 3 };
			continue;
		}
		const colon = line.indexOf(':');
		if (colon < 0) {
			continue;
		}
		const key = line.slice(0, colon);
		const value = line.slice(colon + 1);
		if (key === 'characterName') {
			name = value;
		} else {
			style[key === 'Robe' ? 'robe' : key] = parseInt(value, 10) || 0;
		}
	}
	return styles;
}
