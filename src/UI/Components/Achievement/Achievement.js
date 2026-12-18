/**
 * UI/Components/Achievement/Achievement.js
 *
 * The achievement window (UIAchievementWnd, WID_ACHIEVEMENTWND): an upper bar
 * (UIAchUpperWnd), the tabs (UIAchTab), the list (UIAchListWnd), the details
 * (UIAchViewWnd) and the summary (UIAchSummaryWnd), each drawn as its Paint
 * draws it. Clicking a row's icon follows the achievement in the tracing
 * window (UIAchTracingWnd).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */
import GUIComponent from 'UI/GUIComponent.js';
import UIManager from 'UI/UIManager.js';
import 'UI/Elements/Elements.js';

import Renderer from 'Renderer/Renderer.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import Session from 'Engine/SessionStorage.js';
import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import StatusInfo from 'DB/Status/StatusInfo.js';
import ItemInfo from 'UI/Components/ItemInfo/ItemInfo.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import { showButtonTooltip, hideButtonTooltip } from 'UI/GUI/ButtonTooltip.js';
import { textWidth, wrapRichText } from 'UI/GUI/TextWrap.js';

import {
	ACHIEVEMENT_TABS,
	AchievementTable,
	LIST_MODE,
	PROGRESS,
	completionDate,
	findRecord,
	hasReward,
	latestCompleted,
	listOrder,
	hitTestTab,
	TAB
} from './AchievementData.js';
import { isTracked, toggleTracked, hasTracked } from './AchievementTracking.js';
import { createAchScrollBar, attachSwipeScroll } from './AchScrollBar.js';

import htmlText from './Achievement.html?raw';
import cssText from './Achievement.css?raw';

const MSI = {
	RECENT_ACHIEVEMENT: 2651,
	TAB_TOTAL: 2679,
	FAIL_ADD_ACHIEVEMENT_TRACING: 2680,
	NEXT_GRADE: 3105,
	THE_WHOLE: 3106,
	INCOMPLETE: 3107
};

/** COLORREF 0xBBGGRR as CSS */
const COLOR = {
	TEXT: '#3952A5', // 0xA55239
	DATE: '#A55A63', // 0x635AA5
	DESCRIPTION: '#7D97C9', // 0xC9977D
	CONDITION: '#365799', // 0x995736
	CONDITION_PARTIAL: '#E68941', // 0x4189E6
	RECENT: '#5A6B9C', // 0x9C6B5A
	UPPER: '#082758', // 0x582708
	LEVEL: '#584C04', // 0x044C58
	TAB_SELECTED: '#10189C', // 0x9C1810
	TAB_GROUP: '#5A6B9C', // 0x9C6B5A
	TAB_SUB: '#596A9B', // 0x9B6A59
	SUMMARY_LINK: '#367899', // 0x997836
	TRACING_FULL: '#FFFF64' // 0x64FFFF
};

/** UICustomGageBar(): the default colours, and the ones the lists and summary give it */
const GAUGE_DEFAULT = { bar: '#527BCE', background: '#FFFFFF', outer: '#E7E7EF', inner: '#ADADAD' };
const GAUGE_BLUE = { bar: '#718AC7', background: '#FFFFFF', outer: '#FFFFFF', inner: '#96A8DA' };

/** UIAchListWnd::Create(320, 405, 5) */
const LIST = { WIDTH: 320, HEIGHT: 405, ROWS: 5, ROW_HEIGHT: 81, SCROLL_WIDTH: 11 };
/** UIAchTV: UITextViewer's line height */
const TV_LINE_HEIGHT = 18;

const _bitmaps = {};

/**
 * A client bitmap as a data URI, from the interface folder (or a full path)
 */
function loadBitmap(path, callback) {
	if (_bitmaps[path] && _bitmaps[path].uri) {
		callback(_bitmaps[path].uri, _bitmaps[path]);
		return;
	}
	if (!_bitmaps[path]) {
		_bitmaps[path] = { uri: null, width: 0, height: 0, waiting: [] };
		const file = path.startsWith('data/') ? path : DB.INTERFACE_PATH + path;
		Client.loadFile(
			file,
			uri => {
				const entry = _bitmaps[path];
				const image = new Image();
				image.onload = () => {
					entry.uri = uri;
					entry.width = image.width;
					entry.height = image.height;
					entry.waiting.splice(0).forEach(fn => fn(uri, entry));
				};
				image.src = uri;
			},
			() => {
				_bitmaps[path].waiting.length = 0;
			}
		);
	}
	_bitmaps[path].waiting.push(callback);
}

/** UIWindow::DrawBitmap */
function bitmap(parent, path, x, y) {
	const el = document.createElement('div');
	el.className = 'bmp';
	el.style.left = x + 'px';
	el.style.top = y + 'px';
	parent.appendChild(el);
	loadBitmap(path, (uri, entry) => {
		el.style.backgroundImage = `url(${uri})`;
		el.style.width = entry.width + 'px';
		el.style.height = entry.height + 'px';
	});
	return el;
}

/**
 * UIWindow::DrawTextAt and friends
 *
 * @param {HTMLElement} parent
 * @param {number} x
 * @param {number} y
 * @param {string} str
 * @param {object} [style]
 * @param {number} [style.size] font height, 12 by default
 * @param {boolean} [style.bold]
 * @param {string} [style.color]
 * @param {boolean} [style.outlined] DrawOutlinedText with a white outline
 * @param {'left'|'center'|'right'} [style.align] center: within `width` from x; right: ending at x
 * @param {number} [style.width]
 */
function text(parent, x, y, str, style = {}) {
	const el = document.createElement('span');
	el.className = 't';
	if (style.bold) el.classList.add('bold');
	if (style.size === 11) el.classList.add('s11');
	if (style.size === 10) el.classList.add('s10');
	if (style.outlined) el.classList.add('outlined');
	el.style.color = style.color || 'black';
	el.style.top = y + 'px';
	if (style.align === 'center') {
		el.style.left = x + 'px';
		el.style.width = style.width + 'px';
		el.style.textAlign = 'center';
	} else if (style.align === 'right') {
		el.style.right = `calc(100% - ${x}px)`;
	} else {
		el.style.left = x + 'px';
	}
	el.textContent = str;
	parent.appendChild(el);
	return el;
}

/**
 * UICustomGageBar
 */
function gauge(parent, x, y, width, height, colors, value, maximum, label) {
	const el = document.createElement('div');
	el.className = 'gauge';
	Object.assign(el.style, { left: x + 'px', top: y + 'px', width: width + 'px', height: height + 'px' });
	parent.appendChild(el);
	// UICustomGageBar::Paint draws nothing for a value out of range
	if (value < 0 || maximum < 0 || value > maximum) {
		return el;
	}
	el.style.border = `1px solid ${colors.outer}`;
	const inner = document.createElement('div');
	inner.className = 'inner';
	inner.style.border = `1px solid ${colors.inner}`;
	inner.style.background = colors.background;
	el.appendChild(inner);
	const percent = (value * 100) / maximum;
	if (percent > 0) {
		// the bar's width is a share of the whole width, as the client fills it
		const fill = document.createElement('div');
		fill.className = 'fill';
		fill.style.width = Math.trunc((Math.trunc(percent) * width) / 100) + 'px';
		fill.style.height = height - 4 + 'px';
		fill.style.background = colors.bar;
		fill.style.left = '1px';
		fill.style.top = '1px';
		el.appendChild(fill);
	}
	// UICustomGageBar::OnMouseHover: "%s( %d / %d )" 20px above
	el.addEventListener('mouseenter', () => {
		const rect = el.getBoundingClientRect();
		showButtonTooltip(`${label || ''}( ${value} / ${maximum} )`, rect.left, rect.top - 20);
	});
	el.addEventListener('mouseleave', hideButtonTooltip);
	return el;
}

class AchievementComponent extends GUIComponent {
	constructor() {
		super('Achievement', cssText);
		this.group = 0;
		this.sub = -1;
		this.mode = LIST_MODE.ALL;
		this.ids = [];
		this.firstRow = 0;
		this.selectedIndex = 0;
		this.viewId = -1;
		this.tabScroll = 0;
		this.hoverGroup = -1;
		this.hoverSub = -1;
		this.table = null;
		this._tableSource = null;
	}

	render() {
		return htmlText;
	}

	init() {
		const root = this.getRoot();
		this.draggable('.titlebar');

		const close = root.querySelector('.titlebar .close');
		close.addEventListener('mousedown', event => event.stopImmediatePropagation());
		close.addEventListener('click', () => this.remove());

		const tab = root.querySelector('.tab');
		tab.addEventListener('mousedown', event => this.onTabDown(event));
		tab.addEventListener('mousemove', event => this.onTabMove(event));
		tab.addEventListener('mouseleave', () => {
			this.hoverGroup = -1;
			this.hoverSub = -1;
			this.paintTab();
		});
		tab.addEventListener('wheel', event => {
			event.preventDefault();
			this.scrollTab('line', event.deltaY > 0 ? 1 : -1);
		});
		// Touch screens: a swipe scrolls a row per row height
		attachSwipeScroll(tab, TAB.SUB_HEIGHT, rows => this.scrollTab('line', rows));

		const list = root.querySelector('.list');
		list.addEventListener('mousedown', event => this.onListDown(event));
		list.addEventListener('wheel', event => {
			event.preventDefault();
			// UIAchListWnd::OnWheel: three rows
			if (this.ids.length > LIST.ROWS) {
				this.scrollList('line', event.deltaY > 0 ? 3 : -3);
			}
		});
		attachSwipeScroll(list, LIST.ROW_HEIGHT, rows =>
			this.ids.length > LIST.ROWS ? this.scrollList('line', rows) : 0
		);
	}

	onAppend() {
		// UIWindowMgr::EnsureWindow(WID_ACHIEVEMENTWND): centred, on the summary
		this._host.style.left = Math.trunc((Renderer.width - 750) / 2) + 'px';
		this._host.style.top = Math.trunc((Renderer.height - 468) / 2) + 'px';
		this.group = 0;
		this.sub = -1;
		this.mode = LIST_MODE.ALL;
		this.tabScroll = 0;
		this.selectTab(0, -1);
	}

	onRemove() {
		hideButtonTooltip();
	}

	toggle() {
		if (this.__active) {
			this.remove();
		} else {
			this.append();
		}
	}

	onShortCut(key) {
		if (key.cmd === 'TOGGLE') {
			this.toggle();
		}
	}

	/** CAchievementMgr, rebuilt when the table is cleared or loaded again (another server) */
	getTable() {
		const version = DB.getAchievementTableVersion();
		if (!this.table || this._tableVersion !== version) {
			this.table = new AchievementTable(DB.getAchievementTable());
			this._tableVersion = version;
		}
		return this.table;
	}

	records() {
		return (Session.Achievement && Session.Achievement.list) || {};
	}

	/**
	 * UIAchievementWnd::SelectTab
	 */
	selectTab(group, sub) {
		const root = this.getRoot();
		root.querySelector('.view').style.display = group === 0 ? 'none' : '';
		root.querySelector('.list').style.display = group === 0 ? 'none' : '';
		root.querySelector('.summary').style.display = group === 0 ? '' : 'none';
		this.group = group;
		this.sub = sub;
		this.updateTabScroll();
		this.setAchievements();
		this.refresh();
	}

	/** UIAchListWnd::SetAchievements */
	setAchievements() {
		const table = this.getTable();
		this.ids = listOrder(table.groupAchievements(this.group, this.sub), table, this.records(), this.mode);
		this.firstRow = 0;
		this.selectedIndex = 0;
		this.updateListScroll();
		this.viewId = this.ids.length ? this.ids[0] : -1;
	}

	/**
	 * UM_REFRESH: after the achievement packets, and on every tab change
	 */
	refresh() {
		if (!this.__active) {
			return;
		}
		this.paintUpper();
		this.paintTab();
		this.paintList();
		this.paintView();
		this.paintSummary();
	}

	/**
	 * After the achievement packets (the engine's UM_REFRESH)
	 *
	 * Not copied from the client: it only repaints, so the list keeps the order
	 * and rows it had when the tab was chosen; a claimed reward stays under
	 * Incomplete and a new completion stays down the list. The list is ordered
	 * again here, keeping the achievement on view and the scroll position.
	 */
	updateHeaderAndView() {
		if (this.__active && this.group !== 0) {
			this.reorderAchievements();
		}
		this.refresh();
	}

	/** SetAchievements again, without moving the view or the scroll bar */
	reorderAchievements() {
		const table = this.getTable();
		this.ids = listOrder(table.groupAchievements(this.group, this.sub), table, this.records(), this.mode);
		// The viewed achievement stays on view; its row is highlighted only while it is listed
		this.selectedIndex = this.viewId !== -1 ? this.ids.indexOf(this.viewId) : -1;
		this.updateListScroll();
	}

	/**
	 * UIAchievementWnd::SelectAchievement: its tab, then its row
	 */
	selectAchievement(id) {
		const tab = this.getTable().findTab(id);
		if (!tab) {
			return;
		}
		this.selectTab(tab.group, tab.sub);
		// UIAchListWnd::SelectAchievementById
		let index = this.ids.indexOf(Number(id));
		if (index === -1 && this.mode !== LIST_MODE.ALL) {
			// Not copied: the client selects past the end and shows an empty view
			// when Incomplete leaves the linked achievement out; list them all instead
			this.mode = LIST_MODE.ALL;
			this.setAchievements();
			this.refresh();
			index = this.ids.indexOf(Number(id));
		}
		if (index === -1) {
			index = this.ids.length;
		}
		this.selectedIndex = index;
		if (index < LIST.ROWS) {
			this.firstRow = 0;
		} else {
			const limit = Math.max(0, this.ids.length - LIST.ROWS);
			this.firstRow = Math.min(index, limit);
		}
		this.listScroll.setPosition(this.firstRow);
		this.viewId = index < this.ids.length ? this.ids[index] : -1;
		this.paintList();
		this.paintView();
	}

	// ---------------------------------------------------------------- upper

	/** UIAchUpperWnd::Paint */
	paintUpper() {
		const upper = this.getRoot().querySelector('.upper');
		upper.innerHTML = '';
		const achievement = Session.Achievement || {};
		const table = this.getTable();
		const isTotal = this.group === 0;
		bitmap(upper, 'achievement_re/bg_upper.bmp', 0, 0);
		if (!isTotal) {
			bitmap(upper, 'achievement_re/upper_trophy.bmp', 575, 3);
			text(upper, 169, 11, DB.getMessage(MSI.THE_WHOLE));
			text(upper, 169, 26, DB.getMessage(MSI.INCOMPLETE));
			text(upper, 614, 15, this.tabLabel(this.group, this.sub), { size: 11, color: COLOR.UPPER });
			const completed = table.completedCount(this.group, this.sub, this.records());
			const total = table.achievementCount(this.group, this.sub);
			text(upper, 737, 15, `(${completed}/${total})`, { size: 11, color: COLOR.UPPER, align: 'right' });
			gauge(upper, 613, 29, 124, 8, GAUGE_DEFAULT, completed, total);
			[0, 1].forEach(index => {
				const radio = document.createElement('div');
				radio.className = 'radio';
				radio.style.left = '150px';
				radio.style.top = 10 + index * 15 + 'px';
				loadBitmap(index === this.mode ? 'radiobtn_on.bmp' : 'radiobtn_off.bmp', uri => {
					radio.style.backgroundImage = `url(${uri})`;
				});
				radio.addEventListener('mousedown', event => {
					event.stopPropagation();
					// UIAchUpperWnd::SendMsg(ID_RADIOBTN): the list again, in this mode
					this.mode = index;
					this.selectTab(this.group, this.sub);
				});
				upper.appendChild(radio);
			});
		}
		const current = Number(achievement.current_rank_points) || 0;
		const next = Number(achievement.next_rank_points) || 0;
		text(upper, 130, 13, `${current}/${next}`, { size: 11, align: 'right' });
		text(upper, 353, 6, String(Number(achievement.total_points) || 0), {
			bold: true,
			color: COLOR.UPPER,
			align: 'center',
			width: 46
		});
		text(upper, 16, 19, String(Number(achievement.rank) || 0), {
			bold: true,
			color: COLOR.LEVEL,
			align: 'center',
			width: 15
		});
		gauge(upper, 47, 24, 84, 10, GAUGE_DEFAULT, current, next, DB.getMessage(MSI.NEXT_GRADE));
	}

	/** UIAchTab::Label; the upper bar shows the total's name on the summary */
	tabLabel(group, sub) {
		const tab = ACHIEVEMENT_TABS[group];
		if (!tab) {
			return '';
		}
		return DB.getMessage(sub === -1 ? tab.msg : tab.subs[sub]);
	}

	// ---------------------------------------------------------------- tab

	/** UIAchTab::UpdateScrollBar */
	updateTabScroll() {
		const tab = this.getRoot().querySelector('.tab');
		if (!this.tabScrollBar) {
			this.tabScrollBar = createAchScrollBar(tab, (kind, value) => this.scrollTab(kind, value));
		}
		const count = ACHIEVEMENT_TABS[this.group].subs.length;
		const overflow = Math.max(0, count - TAB.VISIBLE_SUBS);
		this.tabScroll = Math.min(Math.max(this.tabScroll, 0), overflow);
		this.tabScrollBar.place(0, (this.group + 1) * TAB.GROUP_HEIGHT, TAB.VISIBLE_SUBS * TAB.SUB_HEIGHT);
		this.tabScrollBar.setRange(overflow, TAB.VISIBLE_SUBS, count);
		this.tabScrollBar.setPosition(overflow ? this.tabScroll : 0);
	}

	/** UIAchTab::SendMsg(UM_SCROLLVERT...) */
	scrollTab(kind, value) {
		const count = ACHIEVEMENT_TABS[this.group].subs.length;
		if (count <= TAB.VISIBLE_SUBS) {
			return 0;
		}
		const previous = this.tabScroll;
		if (kind === 'pageUp') {
			this.tabScroll = previous - TAB.VISIBLE_SUBS + 1;
		} else {
			this.tabScroll = previous + (kind === 'pageDown' ? TAB.VISIBLE_SUBS - 1 : value);
		}
		this.updateTabScroll();
		if (previous !== this.tabScroll) {
			this.paintTab();
		}
		return this.tabScroll - previous;
	}

	/** UIAchTab::Paint, DrawGroup */
	paintTab() {
		const tab = this.getRoot().querySelector('.tab');
		tab.querySelectorAll(':scope > :not(.ach-scrollbar)').forEach(el => el.remove());
		const layer = document.createElement('div');
		tab.insertBefore(layer, tab.firstChild);
		bitmap(layer, 'achievement_re/bg_tab.bmp', 0, 0);

		const subsShown = Math.min(ACHIEVEMENT_TABS[this.group].subs.length, TAB.VISIBLE_SUBS) * TAB.SUB_HEIGHT;
		ACHIEVEMENT_TABS.forEach((entry, group) => {
			let y = TAB.GROUP_HEIGHT * group;
			if (group > this.group) {
				y += subsShown;
			}
			const name = DB.getMessage(entry.msg);
			// textY = (groupHeight - TextHeight) / 2 + y
			const textY = y + Math.trunc((TAB.GROUP_HEIGHT - 14) / 2);
			if (group === this.group) {
				bitmap(layer, 'achievement_re/tab_press.bmp', 0, y);
				text(layer, 11, textY, name, { bold: true, color: COLOR.TAB_SELECTED });
				entry.subs.forEach((msg, index) => {
					const row = index - this.tabScroll;
					if (row < 0 || row >= TAB.VISIBLE_SUBS) {
						return;
					}
					const subY = (group + 1) * TAB.GROUP_HEIGHT + TAB.SUB_HEIGHT * row;
					const subTextY = subY + Math.trunc((TAB.SUB_HEIGHT - 14) / 2);
					if (index === this.sub) {
						bitmap(layer, 'achievement_re/tab_sub_press.bmp', 0, subY);
						bitmap(layer, 'achievement_re/tab_subarrow.bmp', 12, subY + 7);
					} else {
						const hovered = group === this.hoverGroup && index === this.hoverSub;
						bitmap(layer, `achievement_re/${hovered ? 'tab_sub_over' : 'tab_sub_out'}.bmp`, 0, subY);
					}
					text(layer, 26, subTextY, DB.getMessage(msg), { color: COLOR.TAB_SUB });
				});
			} else {
				const hovered = group === this.hoverGroup && this.hoverSub === -1;
				bitmap(layer, `achievement_re/${hovered ? 'tab_over' : 'tab_out'}.bmp`, 0, y);
				text(layer, 11, textY, name, { bold: true, color: COLOR.TAB_GROUP });
			}
		});
	}

	tabPoint(event) {
		const rect = this.getRoot().querySelector('.tab').getBoundingClientRect();
		return { x: event.clientX - rect.left, y: event.clientY - rect.top };
	}

	tabHit(event) {
		const { x, y } = this.tabPoint(event);
		if (x < 0 || x > TAB.WIDTH) {
			return null;
		}
		const hit = hitTestTab(y, this.group, ACHIEVEMENT_TABS[this.group].subs.length, this.tabScroll);
		// Below the last tab there is none (the client would make an empty one)
		if (!hit || hit.group >= ACHIEVEMENT_TABS.length) {
			return null;
		}
		return hit;
	}

	/** UIAchTab::OnLBtnDown: NotifySelection */
	onTabDown(event) {
		if (event.target.closest('.ach-scrollbar')) {
			return;
		}
		event.stopPropagation();
		const hit = this.tabHit(event);
		if (!hit) {
			return;
		}
		if (hit.group !== this.group) {
			this.tabScroll = 0;
		}
		this.selectTab(hit.group, hit.sub);
	}

	/** UIAchTab::OnMouseMove */
	onTabMove(event) {
		const hit = this.tabHit(event) || { group: -1, sub: -1 };
		if (hit.group !== this.hoverGroup || hit.sub !== this.hoverSub) {
			this.hoverGroup = hit.group;
			this.hoverSub = hit.sub;
			this.paintTab();
		}
	}

	// ---------------------------------------------------------------- list

	/** UIAchListWnd::UpdateScroll */
	updateListScroll() {
		const list = this.getRoot().querySelector('.list');
		if (!this.listScroll) {
			this.listScroll = createAchScrollBar(list, (kind, value) => this.scrollList(kind, value));
			this.listScroll.place(LIST.WIDTH - LIST.SCROLL_WIDTH, 0, LIST.HEIGHT);
		}
		const overflow = Math.max(0, this.ids.length - LIST.ROWS);
		this.firstRow = Math.min(Math.max(this.firstRow, 0), overflow);
		this.listScroll.setRange(overflow, LIST.ROWS, this.ids.length);
		this.listScroll.setPosition(this.firstRow);
	}

	/** UIAchListWnd::SendMsg(UM_SCROLLVERT...) */
	scrollList(kind, value) {
		const previous = this.firstRow;
		if (kind === 'pageUp') {
			this.firstRow = previous - LIST.ROWS + 1;
		} else {
			this.firstRow = previous + (kind === 'pageDown' ? LIST.ROWS - 1 : value);
		}
		this.updateListScroll();
		if (previous !== this.firstRow) {
			this.paintList();
		}
		return this.firstRow - previous;
	}

	/** UIAchListWnd::Paint */
	paintList() {
		const list = this.getRoot().querySelector('.list');
		list.querySelectorAll(':scope > :not(.ach-scrollbar)').forEach(el => el.remove());
		const layer = document.createElement('div');
		list.insertBefore(layer, list.firstChild);
		bitmap(layer, 'achievement_re/bg_list.bmp', 0, 0);

		const table = this.getTable();
		const records = this.records();
		for (let row = 0; row < LIST.ROWS; row++) {
			const index = this.firstRow + row;
			if (index >= this.ids.length) {
				continue;
			}
			const id = this.ids[index];
			const info = table.get(id);
			if (!info) {
				continue;
			}
			const record = findRecord(records, id);
			const y = LIST.ROW_HEIGHT * row;
			const completed = record.completed === 1;
			const pressed = this.selectedIndex === index;
			bitmap(layer, `achievement_re/list_${completed ? 'complete_' : ''}${pressed ? 'press' : 'out'}.bmp`, 0, y);
			bitmap(layer, `achievement_re/icon_${info.iconName}.bmp`, 8, y + 3);
			if (isTracked(id)) {
				bitmap(layer, 'achievement_re/list_pin.bmp', 8, y + 3);
			}
			text(layer, 53, y + 14, info.title, { bold: true, color: COLOR.TEXT });
			text(layer, 258, y + 14, String(info.points).padStart(3, ' '), {
				bold: true,
				color: COLOR.TEXT,
				align: 'center',
				width: 40
			});
			text(layer, 10, y + 54, info.summaryText, { color: COLOR.TEXT });
			if (completed) {
				bitmap(layer, 'achievement_re/badge_complete.bmp', 250, y + 5);
			}
			if (hasReward(info) && record.rewarded === 0) {
				bitmap(
					layer,
					`achievement_re/list_rewardbox_${completed ? 'not_receive' : 'default'}.bmp`,
					263,
					y + 49
				);
			}
			if (completed) {
				const date = completionDate(record.completedAt);
				const x = Math.trunc(276 - textWidth(date, 10) * 0.5);
				text(layer, x, y + 55, date, { size: 10, color: COLOR.DATE, outlined: true });
			}
		}

		// UIAchListWnd::Create: a 30 x 30 button over each row's icon (UM_COMMAND: track it)
		for (let row = 0; row < LIST.ROWS; row++) {
			const index = this.firstRow + row;
			if (index >= this.ids.length) {
				continue;
			}
			const button = document.createElement('div');
			button.className = 'pin-button';
			button.style.left = '5px';
			button.style.top = LIST.ROW_HEIGHT * row + 5 + 'px';
			button.addEventListener('mousedown', event => event.stopPropagation());
			button.addEventListener('click', () => this.toggleTracking(this.ids[index]));
			layer.appendChild(button);
		}
	}

	/**
	 * UIAchListWnd::SendMsg(UM_COMMAND): CSession::ToggleTrackedAchievement
	 */
	toggleTracking(id) {
		const result = toggleTracked(id, this.getTable(), this.records());
		const Tracing = UIManager.components.AchievementTracing;
		if (result === 'full') {
			ChatBox.addText(
				DB.getMessage(MSI.FAIL_ADD_ACHIEVEMENT_TRACING),
				ChatBox.TYPE.INFO,
				ChatBox.FILTER.PUBLIC_LOG,
				COLOR.TRACING_FULL
			);
		} else if (Tracing) {
			if (hasTracked()) {
				Tracing.open();
			} else {
				Tracing.remove();
			}
		}
		this.paintList();
	}

	/** UIAchListWnd::OnLBtnDown */
	onListDown(event) {
		if (event.target.closest('.ach-scrollbar')) {
			return;
		}
		event.stopPropagation();
		const rect = this.getRoot().querySelector('.list').getBoundingClientRect();
		const x = event.clientX - rect.left;
		const y = event.clientY - rect.top;
		if (x < 0 || x > LIST.WIDTH - LIST.SCROLL_WIDTH) {
			return;
		}
		const index = this.firstRow + Math.trunc(y / LIST.ROW_HEIGHT);
		// a row with nothing in it selects nothing (the client empties the details)
		if (index >= this.ids.length) {
			return;
		}
		this.selectedIndex = index;
		this.viewId = this.ids[index];
		this.paintList();
		this.paintView();
	}

	// ---------------------------------------------------------------- view

	/** UIAchViewWnd::UpdateInfo and Paint */
	paintView() {
		const view = this.getRoot().querySelector('.view');
		view.innerHTML = '';
		bitmap(view, 'achievement_re/bg_detail.bmp', 0, 0);
		const info = this.viewId !== -1 ? this.getTable().get(this.viewId) : null;
		if (!info) {
			return;
		}
		const record = findRecord(this.records(), this.viewId);
		if (record.completed === 1) {
			bitmap(view, 'achievement_re/detail_stamp.bmp', 264, 3);
		}
		text(view, 15, 14, info.title, { bold: true, color: COLOR.TEXT });

		// the description: a UIAchTV at (12, 34), 300 x 60, outlined
		this.textViewer(view, 12, 34, 60, wrapRichText(info.description, 50), {
			color: COLOR.DESCRIPTION,
			outlined: true
		});

		info.rewards.forEach((reward, index) => {
			const progressIndex = Number.isInteger(reward.progressIndex) ? reward.progressIndex : index;
			const value = record.objectives[progressIndex] || 0;
			let color;
			let done;
			let line = reward.text;
			if (info.progressMode === PROGRESS.COUNT) {
				line = `${reward.text} ( ${value} / ${reward.targetCount} )`;
				done = value === reward.targetCount;
				color = done ? COLOR.DESCRIPTION : value === 0 ? COLOR.CONDITION : COLOR.CONDITION_PARTIAL;
			} else {
				done = value > 0;
				color = done ? COLOR.DESCRIPTION : COLOR.CONDITION;
			}
			const y = info.progressMode === PROGRESS.COUNT ? 105 + 36 * index : 97 + 19 * index;
			const bulletY = info.progressMode === PROGRESS.COUNT ? 111 + 36 * index : 103 + 19 * index;
			bitmap(view, 'achievement_re/detail_bullet.bmp', 20, bulletY);
			const viewer = this.textViewer(view, 28, y, 40, wrapRichText(line, 56), {
				color,
				underline: done,
				width: 280
			});
			// UIAchTV::OnLBtnDown: an objective that is an achievement of its own opens it
			if (reward.conditionId !== -1) {
				viewer.style.pointerEvents = 'auto';
				viewer.addEventListener('mousedown', event => {
					event.stopPropagation();
					this.selectAchievement(reward.conditionId);
				});
			}
			if (info.progressMode === PROGRESS.COUNT) {
				gauge(view, 28, 123 + 36 * index, 254, 10, GAUGE_BLUE, value, reward.targetCount);
			}
		});

		this.paintRewards(view, info);

		// The receive button: shown while a reward waits, usable once completed
		if (hasReward(info) && record.rewarded === 0) {
			const button = document.createElement('ui-button');
			button.className = 'receive';
			const disabled = record.completed !== 1;
			button.setAttribute('bg', `achievement_re/btn_receive_${disabled ? 'disable' : 'out'}.bmp`);
			if (!disabled) {
				button.setAttribute('hover', 'achievement_re/btn_receive_over.bmp');
				button.setAttribute('down', 'achievement_re/btn_receive_press.bmp');
			}
			Object.assign(button.style, {
				position: 'absolute',
				left: '90px',
				top: '372px',
				width: '148px',
				height: '20px'
			});
			button.addEventListener('mousedown', event => event.stopPropagation());
			if (!disabled) {
				button.addEventListener('click', () => {
					const pkt = new PACKET.CZ.REQ_ACH_REWARD();
					pkt.ach_id = this.viewId;
					Network.sendPacket(pkt);
				});
			}
			view.appendChild(button);
		}
	}

	/**
	 * UIAchTV::Paint: the lines that fit, at (3, 18 * row + 4); "underline" is
	 * a 1px line across the middle of the text
	 */
	textViewer(parent, x, y, height, lines, style) {
		const el = document.createElement('div');
		el.className = 'hit';
		Object.assign(el.style, {
			left: x + 'px',
			top: y + 'px',
			width: (style.width || 300) + 'px',
			height: height + 'px',
			pointerEvents: 'none'
		});
		parent.appendChild(el);
		lines.slice(0, Math.trunc(height / TV_LINE_HEIGHT)).forEach((line, row) => {
			text(el, 3, TV_LINE_HEIGHT * row + 4, line, { color: style.color, outlined: style.outlined });
			if (style.underline) {
				const bar = document.createElement('div');
				Object.assign(bar.style, {
					position: 'absolute',
					left: '2px',
					top: TV_LINE_HEIGHT * row + 10 + 'px',
					width: textWidth(line) + 1 + 'px',
					height: '1px',
					background: style.color
				});
				el.appendChild(bar);
			}
		});
		return el;
	}

	/**
	 * UIAchViewWnd: the rewards' UIToolTipBitmapWnd, centred at y 304, 70px apart
	 */
	paintRewards(view, info) {
		if (!hasReward(info)) {
			return;
		}
		const rewards = [];
		if (info.reward.titleId > 0) {
			rewards.push({ file: 'reward_title', tooltip: DB.getTitleString(info.reward.titleId) });
		}
		if (info.reward.buffId > 0) {
			// GetStateIconDescript(buff, 1): the state's first line
			const state = StatusInfo[info.reward.buffId];
			const line = state && state.descript && state.descript[0] ? state.descript[0][0] : '';
			rewards.push({ file: 'reward_buff', tooltip: String(line || '').replace(/\^[0-9a-fA-F]{6}/g, '') });
		}
		if (info.reward.itemId > 0) {
			rewards.push({ file: 'reward_item', item: info.reward.itemId });
		}
		const width = rewards.length * 62;
		let x = Math.trunc((328 - rewards.length * 8 - width + 8) * 0.5);
		rewards.forEach(reward => {
			const el = document.createElement('div');
			el.className = 'hit';
			Object.assign(el.style, { left: x + 'px', top: '304px', width: '62px', height: '62px' });
			bitmap(el, `achievement_re/${reward.file}.bmp`, 0, 0);
			if (reward.item) {
				const item = DB.getItemInfo(reward.item);
				if (item && item.identifiedResourceName) {
					bitmap(el, `item/${item.identifiedResourceName}.bmp`, 20, 15);
				}
				// UIToolTipBitmapWnd::OnRBtnDown on the icon: the item's description
				el.addEventListener('contextmenu', event => {
					event.preventDefault();
					event.stopPropagation();
					const rect = el.getBoundingClientRect();
					const ix = event.clientX - rect.left;
					const iy = event.clientY - rect.top;
					if (ix < 20 || ix > 44 || iy < 15 || iy > 39) {
						return;
					}
					if (ItemInfo.uid === reward.item) {
						ItemInfo.remove();
					}
					ItemInfo.append();
					ItemInfo.uid = reward.item;
					ItemInfo.setItem({ ITID: reward.item, IsIdentified: true, count: 1 });
				});
			}
			if (reward.tooltip) {
				el.addEventListener('mouseenter', () => {
					const rect = el.getBoundingClientRect();
					showButtonTooltip(reward.tooltip, rect.left, rect.top - 20);
				});
				el.addEventListener('mouseleave', hideButtonTooltip);
			}
			view.appendChild(el);
			x += 70;
		});
	}

	// ---------------------------------------------------------------- summary

	/** UIAchSummaryWnd::UpdateInfo and Paint */
	paintSummary() {
		const summary = this.getRoot().querySelector('.summary');
		summary.innerHTML = '';
		if (this.group !== 0) {
			return;
		}
		const table = this.getTable();
		const records = this.records();
		bitmap(summary, 'achievement_re/bg_summary.bmp', 0, 0);

		const counts = index => ({
			completed: table.completedCount(index, -1, records),
			total: table.achievementCount(index, -1)
		});
		const all = counts(0);
		text(summary, 82, 27, DB.getMessage(MSI.TAB_TOTAL), { bold: true, color: COLOR.TEXT });
		text(summary, 600, 28, `${all.completed}/${all.total}`, { size: 11, color: COLOR.DATE, align: 'right' });
		gauge(summary, 43, 49, 558, 10, GAUGE_BLUE, all.completed, all.total);

		for (let index = 0; index < 6; index++) {
			const row = Math.trunc(index / 2) * 50;
			const column = index % 2;
			const count = counts(index + 1);
			text(summary, column * 302 + 82, row + 107, DB.getMessage(ACHIEVEMENT_TABS[index + 1].msg), {
				bold: true,
				color: COLOR.TEXT
			});
			text(summary, column * 304 + 296, row + 108, `${count.completed}/${count.total}`, {
				size: 11,
				color: COLOR.DATE,
				align: 'right'
			});
			gauge(summary, column * 304 + 43, row + 123, 254, 10, GAUGE_BLUE, count.completed, count.total);
		}

		text(summary, 9, 292, DB.getMessage(MSI.RECENT_ACHIEVEMENT), { bold: true, color: COLOR.RECENT });

		latestCompleted(records).forEach((id, slot) => {
			const info = table.get(id);
			if (!info) {
				return;
			}
			const offset = slot * 316;
			const record = findRecord(records, id);
			bitmap(summary, `achievement_re/icon_${info.iconName}.bmp`, offset + 18, 314);
			bitmap(summary, 'achievement_re/badge_complete.bmp', offset + 260, 316);
			text(summary, offset + 283, 325, String(info.points), { bold: true, color: COLOR.TEXT });
			text(summary, offset + 19, 365, info.summaryText, { color: COLOR.DESCRIPTION });
			if (hasReward(info) && record.rewarded === 0) {
				bitmap(summary, 'achievement_re/list_rewardbox_not_receive.bmp', offset + 272, 360);
			}
			text(summary, offset + 257, 366, completionDate(record.completedAt), {
				size: 10,
				color: COLOR.DATE,
				outlined: true
			});

			// The title is a UITextButton at (62, 325): it opens the achievement
			const link = document.createElement('span');
			link.className = 'text-button';
			link.style.left = offset + 62 + 'px';
			link.style.top = '325px';
			link.style.color = COLOR.SUMMARY_LINK;
			link.textContent = info.title;
			link.addEventListener('mouseenter', () => (link.style.color = COLOR.DATE));
			link.addEventListener('mouseleave', () => (link.style.color = COLOR.SUMMARY_LINK));
			link.addEventListener('mousedown', event => event.stopPropagation());
			link.addEventListener('click', () => this.selectAchievement(id));
			summary.appendChild(link);
		});
	}
}

const Achievement = new AchievementComponent();
export default UIManager.addComponent(Achievement);
