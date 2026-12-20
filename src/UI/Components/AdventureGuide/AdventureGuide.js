/**
 * UI/Components/AdventureGuide/AdventureGuide.js
 *
 * The adventure guide (CUIAdventureGuide, WID_ADVENTUREGUIDE 10002): tabs on
 * the left, the chosen tab's page on the right. The tabs and what they list
 * come from the guide's Lua (DB/AdventureGuide/AdventureGuideManager), for
 * the character's level:
 * - Content: the guide's picture and what each tab is for;
 * - Episode, Quest, Dungeon: the quests of a sub tab, titled from their tips,
 *   with their rewards; Find guides to the quest's place, Move flies there
 *   with the Private Airship;
 * - Monster: monsters to hunt, with what they drop; Navi searches them in
 *   the navigation window;
 * - Weapon, Armor: items, what they give, whether they can be refined,
 *   enchanted and graded, and where to get them; a right click shows the
 *   item, Find and Move go to where they are got.
 * It opens from the menu's adventure guide button (MENUICON_ADVENTURE_GUIDE).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import Session from 'Engine/SessionStorage.js';
import Renderer from 'Renderer/Renderer.js';
import MapRenderer from 'Renderer/MapRenderer.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import PACKETVER from 'Network/PacketVerManager.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import ItemInfo from 'UI/Components/ItemInfo/ItemInfo.js';
import { mobAttributeLines, SEARCH } from 'UI/Components/Navigation/NavigationWindowModel.js';
import TipBoxManager from 'DB/TipBox/TipBoxManager.js';
import AdventureGuideManager, { GUIDE } from 'DB/AdventureGuide/AdventureGuideManager.js';
import { LINK_CSS } from 'UI/GUI/TextMarkup.js';
import { onLinkClick } from 'UI/GUI/TextLinks.js';
import { createScrollBar } from './GuideScrollBar.js';
import {
	questTitleLines,
	dungeonTitleLines,
	itemDescriptionLines,
	parseNavigationTarget,
	navigationSearchText,
	lineToHtml
} from './AdventureGuideText.js';
import 'UI/Elements/Elements.js';
import htmlText from './AdventureGuide.html?raw';
import cssText from './AdventureGuide.css?raw';

/**
 * Client message ids (MSGSTRINGID.h)
 */
const MSI = {
	ADVENTURE_GUIDE: [4053, 'Adventure Guide'],
	REFINING_POSSIBLE: [4034, 'Refineable'],
	REFINING_IMPOSSIBLE: [4035, 'Cannot be refined'],
	ENCHANT_POSSIBLE: [4036, 'Enchantable'],
	ENCHANT_IMPOSSIBLE: [4037, 'Cannot be enchanted'],
	GRADE_ENCHANT_POSSIBLE: [4038, 'Can be graded'],
	GRADE_ENCHANT_IMPOSSIBLE: [4039, 'Cannot be graded'],
	CANNOT_MOVE_INDOOR_MAP: [4241, 'You cannot move to an indoor map.']
};

function msg([id, defaultText]) {
	return DB.getMessage(id, defaultText);
}

const WIDTH = 750;
const HEIGHT = 468;

/** CZ_QUEST_STATUS_REQ is read by servers from this date (rAthena's packet table) */
const QUEST_STATUS_PACKETVER = 20230802;

/** ZC_QUEST_STATUS_LIST states */
const QUEST_STATE = { COMPLETED: 1, UNKNOWN: 2 };

/** Each type's page (CUIAdventureGuide::OnInit) */
const PAGE_OF_TYPE = {
	[GUIDE.INTRO]: 'intro',
	[GUIDE.EPISODE]: 'quest',
	[GUIDE.MONSTER]: 'monster',
	[GUIDE.QUEST]: 'quest',
	[GUIDE.DUNGEON]: 'quest',
	[GUIDE.ITEM]: 'item',
	[GUIDE.EQUIPMENT]: 'item'
};

/** The colours the rows set (COLORREF turned around) */
const COLOR = {
	POSSIBLE: '#6464c8',
	IMPOSSIBLE: '#c86464',
	BOSS: '#ff6464'
};

const AdventureGuide = new GUIComponent('AdventureGuide', cssText + LINK_CSS);

AdventureGuide.render = () => htmlText;

/** CRenewQuestMgr's m_newQuests (completed) and m_statusRequests, for the session */
const _completedQuests = new Set();
const _statusRequests = new Set();
let _questsOf = null;

/** The quests' states are the character's: forgotten for another one */
function checkCharacter() {
	const gid = Session.Entity ? Session.Entity.GID : null;
	if (_questsOf !== gid) {
		_questsOf = gid;
		_completedQuests.clear();
		_statusRequests.clear();
	}
}

/** Interface bitmaps: path -> Promise<{uri, width, height}|null> */
const _bitmaps = new Map();

/**
 * A bitmap from the GRF, as a data URI and its size
 *
 * @param {string} path - under data/
 * @return {Promise<?{uri: string, width: number, height: number}>}
 */
function loadBitmap(path) {
	if (!_bitmaps.has(path)) {
		_bitmaps.set(
			path,
			new Promise(resolve => {
				Client.loadFile(
					path,
					uri => {
						if (typeof uri !== 'string') {
							resolve(null);
							return;
						}
						const image = new Image();
						image.onload = () => resolve({ uri, width: image.width, height: image.height });
						image.onerror = () => resolve(null);
						image.src = uri;
					},
					() => resolve(null)
				);
			})
		);
	}
	return _bitmaps.get(path);
}

/** A bitmap under the interface folder */
function loadInterface(path) {
	return loadBitmap(DB.INTERFACE_PATH + path);
}

/** An element's picture, from the interface folder */
function paint(element, path) {
	loadInterface(path).then(bitmap => {
		element.style.backgroundImage = bitmap ? `url(${bitmap.uri})` : '';
	});
}

/** A file name the Lua gives (from 유저인터페이스\ on), under texture\ */
function textureFile(name) {
	return 'data/texture/' + name.replace(/\\/g, '/');
}

function el(parent, className, tag = 'div') {
	const element = document.createElement(tag);
	element.className = className;
	parent.appendChild(element);
	return element;
}

/** ^i[id]: the item's icon (UIItemImage), filled once in the page */
function itemIconHtml(id) {
	return `<span class="item-icon" data-item="${id}"></span>`;
}

function paintItemIcons(root) {
	root.querySelectorAll('.item-icon[data-item]').forEach(icon => {
		const it = DB.getItemInfo(Number(icon.dataset.item));
		if (it && it.identifiedResourceName) {
			paint(icon, 'item/' + it.identifiedResourceName + '.bmp');
		}
		icon.removeAttribute('data-item');
	});
}

/**
 * CUITextViewer: its lines, each wrapped, under the viewer's own style
 *
 * @param {HTMLElement} viewer
 * @param {Array<{text: string, bold?: boolean, color?: string}>} lines
 */
function setViewerLines(viewer, lines) {
	viewer.innerHTML = '';
	const content = el(viewer, 'content');
	for (const line of lines) {
		const element = el(content, 'line' + (line.bold ? ' bold' : ''));
		if (line.color) {
			element.style.color = line.color;
		}
		element.innerHTML = lineToHtml(line.text, itemIconHtml);
	}
	paintItemIcons(content);
	if (viewer.classList.contains('middle') || viewer.classList.contains('bottom')) {
		viewerObserver().observe(content);
	}
}

/**
 * CUITextViewer::Relayout with textY 6 (centred) or 8 (bottom): the lines
 * moved down by what is left of the height, halved and truncated for the
 * centre; at the top when they do not fit
 */
let _viewerObserver = null;

function viewerObserver() {
	if (!_viewerObserver) {
		_viewerObserver = new ResizeObserver(entries => {
			for (const { target } of entries) {
				const viewer = target.parentNode;
				if (!viewer) {
					continue;
				}
				const style = getComputedStyle(viewer);
				const visible = viewer.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
				const free = visible - target.offsetHeight;
				const middle = viewer.classList.contains('middle');
				target.style.top = (free > 0 ? (middle ? Math.trunc(free / 2) : free) : 0) + 'px';
			}
		});
	}
	return _viewerObserver;
}

/**
 * CUIListBoxEx: rows of `rowHeight`, those of `data`, under a scroll bar;
 * a row's bitmap is list_N_normal, _over under the mouse, _press when chosen
 *
 * @param {HTMLElement} list
 * @param {object} options
 * @return {object}
 */
function createList(list, { images, rowHeight, itemWidth, bar, bind, onSelect, onRightClick }) {
	const rows = el(list, 'rows');
	const state = { data: [], selected: -1, hovered: -1, position: 0, elements: new Map() };
	const bitmaps = {};
	Promise.all(images.map(loadInterface)).then(([normal, press, over]) => {
		bitmaps.normal = normal;
		bitmaps.press = press;
		bitmaps.over = over;
		state.elements.forEach(refreshRow);
	});

	function refreshRow(row) {
		const bitmap =
			row._index === state.selected
				? bitmaps.press
				: row._index === state.hovered
					? bitmaps.over
					: bitmaps.normal;
		row.style.backgroundImage = bitmap ? `url(${bitmap.uri})` : '';
	}

	function refreshAll() {
		state.elements.forEach(refreshRow);
	}

	function removeRow(index) {
		const row = state.elements.get(index);
		if (row) {
			if (row._dispose) {
				row._dispose();
			}
			row.remove();
			state.elements.delete(index);
		}
	}

	function createRow(index) {
		const value = state.data[index];
		const row = el(rows, 'row');
		row._index = index;
		Object.assign(row.style, {
			top: index * rowHeight + 'px',
			width: itemWidth + 'px',
			height: rowHeight + 'px'
		});
		// SetOnHover: the row under the mouse lit, the others not
		row.addEventListener('mouseenter', () => {
			state.hovered = index;
			refreshAll();
		});
		row.addEventListener('mouseleave', () => {
			if (state.hovered === index) {
				state.hovered = -1;
				refreshRow(row);
			}
		});
		// SetOnPress: the row chosen, onSelect when it is another one
		row.addEventListener('mousedown', event => {
			if (event.button !== 0 || event.target.closest('.ro-link') || state.selected === index) {
				return;
			}
			state.selected = index;
			refreshAll();
			if (onSelect) {
				onSelect(row, value);
			}
		});
		if (onRightClick) {
			row.addEventListener('contextmenu', event => {
				event.preventDefault();
				onRightClick(row, value);
			});
		}
		bind(row, value, index);
		refreshRow(row);
		state.elements.set(index, row);
	}

	/** Only the rows in view exist, as the client binds only those */
	function layout() {
		const visible = parseInt(bar.height, 10);
		const first = Math.floor(state.position / rowHeight);
		const last = Math.min(state.data.length - 1, Math.floor((state.position + visible - 1) / rowHeight));
		for (const index of Array.from(state.elements.keys())) {
			if (index < first || index > last) {
				removeRow(index);
			}
		}
		for (let index = first; index <= last; index++) {
			if (!state.elements.has(index)) {
				createRow(index);
			}
		}
	}

	const scroll = createScrollBar(list.parentNode, {
		...bar,
		bitmap: loadInterface,
		onChange: position => {
			state.position = position;
			rows.style.top = -position + 'px';
			layout();
		}
	});

	list.addEventListener('wheel', event => {
		event.preventDefault();
		scroll.wheel(event.deltaY < 0 ? 1 : -1);
	});

	return {
		scroll,
		/** ClearData, the data pushed, UpdateScrollBar */
		setData(data) {
			Array.from(state.elements.keys()).forEach(removeRow);
			state.data = data;
			state.selected = -1;
			state.hovered = -1;
			state.position = 0;
			scroll.update(data.length * rowHeight, parseInt(bar.height, 10));
			scroll.setPosition(0);
		},
		/** The rows there are */
		rows: () => Array.from(state.elements.values()),
		/** Free the rows */
		clear() {
			Array.from(state.elements.keys()).forEach(removeRow);
			state.data = [];
		}
	};
}

/**
 * The window's state while it is open
 */
let _root = null;
let _tabs = [];
let _selectedTab = null;
let _tabScroll = null;
let _lists = {};
let _targets = {};

function q(selector) {
	return _root.querySelector(selector);
}

function characterLevel() {
	return (Session.Entity && Session.Entity.clevel) || 0;
}

AdventureGuide.init = function init() {
	_root = this.getRoot();
	this.draggable(q('.titlebar'));
	paint(q('.background'), 'AdventureGuide/bg_guide.bmp');
	paint(q('.titlebar .left'), 'basic_interface/titlebar_left.bmp');
	paint(q('.titlebar .mid'), 'basic_interface/titlebar_mid.bmp');
	paint(q('.titlebar .right'), 'basic_interface/titlebar_right.bmp');
	paint(q('.intro .banner'), 'AdventureGuide/bg_banner.bmp');
	q('.titlebar .close').addEventListener('click', () => this.close());
	// CUITextViewer::SendMsg: a link's click
	_root.addEventListener('click', event => onLinkClick(event));
	_root.addEventListener('contextmenu', event => event.preventDefault());

	q('.quest .find').addEventListener('click', () => requestNavigation(_targets.quest));
	q('.quest .move').addEventListener('click', () => searchNavigation(_targets.quest, true));
	q('.item .find').addEventListener('click', () => requestNavigation(_targets.item));
	q('.item .move').addEventListener('click', () => searchNavigation(_targets.item, false));
	q('.monster .navi').addEventListener('click', () => searchMonster(_targets.monster));
};

/**
 * Build the pages' lists (their OnCreate)
 */
function createPages() {
	const bar = (x, height, step = 20) => ({ x, y: 0, width: 8, height, step });
	_lists.intro = createList(q('.intro .list'), {
		images: ['AdventureGuide/list_1.bmp', 'AdventureGuide/list_1.bmp', 'AdventureGuide/list_1.bmp'],
		rowHeight: 44,
		itemWidth: 603,
		// at (595, 0) of the list, hidden (CUIIntro::OnInit)
		bar: { ...bar(10 + 595, 166, 44), y: 207, hidden: true },
		bind: bindIntroRow
	});
	const listImages = n => [
		`AdventureGuide/list_${n}_normal.bmp`,
		`AdventureGuide/list_${n}_press.bmp`,
		`AdventureGuide/list_${n}_over.bmp`
	];
	_lists.quest = createList(q('.quest .list'), {
		images: listImages(2),
		rowHeight: 97,
		itemWidth: 603,
		bar: bar(619, 355),
		bind: bindQuestRow,
		onSelect: row => selectTarget('quest', row._target)
	});
	_lists.monster = createList(q('.monster .list'), {
		images: listImages(3),
		rowHeight: 128,
		itemWidth: 603,
		bar: bar(619, 355),
		bind: bindMonsterRow,
		onSelect: row => selectTarget('monster', row._target)
	});
	_lists.item = createList(q('.item .list'), {
		images: listImages(3),
		rowHeight: 128,
		itemWidth: 603,
		bar: bar(619, 355),
		bind: bindItemRow,
		onSelect: row => selectTarget('item', row._target),
		onRightClick: (row, data) => showItem(data)
	});
}

/** CUIIntro::BindContents */
function bindIntroRow(row, contents) {
	const title = el(row, 'text title');
	title.textContent = contents.first;
	const desc = el(row, 'text desc');
	desc.textContent = contents.second;
}

/** BindQuestInfo */
function bindQuestRow(row, data) {
	const stamp = el(row, 'stamp');
	paint(stamp, 'AdventureGuide/stamp_completed.bmp');
	const titles = el(row, 'viewer titles');
	const lines = el(row, 'viewer lines middle');
	const status = el(row, 'viewer status');

	const tip = TipBoxManager.getTip(data.id);
	const titleLines = data.type === GUIDE.DUNGEON ? dungeonTitleLines(tip, data.id) : questTitleLines(tip, data.id);
	setViewerLines(titles, titleLines);
	setViewerLines(
		lines,
		data.contents.values.map(text => ({ text, bold: true }))
	);
	setViewerLines(status, [{ text: data.contents.second }]);
	row._target = data.contents.first;
	row._questId = data.type === GUIDE.EPISODE ? data.contents.questId : 0;
	stamp.classList.toggle('shown', !!row._questId && _completedQuests.has(row._questId));
}

/** CUIMonster::BindMonster, CUIMonsterInfo::SetMonster */
function bindMonsterRow(row, data) {
	const canvas = el(row, 'sprite', 'canvas');
	canvas.width = 124;
	canvas.height = 124;
	const name = el(row, 'text name');
	const details = el(row, 'viewer details middle');
	const values = el(row, 'viewer values middle');
	setViewerLines(
		values,
		data.values.map(text => ({ text }))
	);
	const Navigation = UIManager.getComponent('Navigation');
	const mob = Navigation.findMobByTitle(data.name);
	if (!mob) {
		name.textContent = data.name;
		row._target = data.name;
		return;
	}
	name.textContent = mob.name;
	row._target = mob.name;
	setViewerLines(
		details,
		mobAttributeLines(mob, id => DB.getMessage(id)).map(line => ({
			text: line.text,
			color: line.boss ? COLOR.BOSS : ''
		}))
	);
	row._dispose = Navigation.renderMobSprite(canvas, mob, 124);
}

/** CUIItem::BindItem */
function bindItemRow(row, data) {
	const it = DB.getItemInfo(data.id) || {};
	const picture = el(row, 'picture');
	if (it.identifiedResourceName) {
		paint(picture, 'collection/' + it.identifiedResourceName + '.bmp');
	}
	const name = el(row, 'text name');
	name.textContent = it.identifiedDisplayName || '';
	const description = el(row, 'viewer description middle');
	const options = el(row, 'viewer options bottom');
	const sources = el(row, 'viewer sources middle');

	// SetStatusLines
	const status = (flag, yes, no) => ({
		text: msg(flag ? yes : no),
		color: flag ? COLOR.POSSIBLE : COLOR.IMPOSSIBLE
	});
	setViewerLines(options, [
		status(data.entry.firstFlag, MSI.REFINING_POSSIBLE, MSI.REFINING_IMPOSSIBLE),
		status(data.entry.secondFlag, MSI.ENCHANT_POSSIBLE, MSI.ENCHANT_IMPOSSIBLE),
		status(data.entry.thirdFlag, MSI.GRADE_ENCHANT_POSSIBLE, MSI.GRADE_ENCHANT_IMPOSSIBLE)
	]);
	setViewerLines(
		description,
		itemDescriptionLines(it.identifiedDescriptionName).map(text => ({ text }))
	);
	setViewerLines(
		sources,
		data.entry.values.map(text => ({ text }))
	);
	row._target = data.entry.text;
}

/**
 * OnSelectQuest, OnSelectMonster, OnSelectItem: the row's target kept, the
 * page's buttons shown while there is one
 */
function selectTarget(page, target) {
	_targets[page] = target || '';
	const shown = !!_targets[page];
	_root.querySelectorAll(`.${page} ui-button`).forEach(button => button.classList.toggle('shown', shown));
}

/**
 * CUIItemInfo::OnRBtnDown: the item's description
 */
function showItem(data) {
	if (ItemInfo.uid === data.id) {
		ItemInfo.remove();
	}
	ItemInfo.append();
	ItemInfo.uid = data.id;
	ItemInfo.setItem({ ITID: data.id, IsIdentified: true });
}

/**
 * RequestNavigation (Find): the navigation to "map,x,y", to the map when
 * x or y is -1
 *
 * @param {string} target
 */
function requestNavigation(target) {
	const where = parseNavigationTarget(target);
	if (!where) {
		return;
	}
	const Navigation = UIManager.getComponent('Navigation');
	if (!Navigation.__active) {
		Navigation.append();
	}
	const player = Session.Entity ? Session.Entity.position : [0, 0];
	Navigation.navigateTo({
		startMap: MapRenderer.currentMap,
		startX: player[0] | 0,
		startY: player[1] | 0,
		endMap: where.map,
		endX: where.mapOnly ? -1 : where.x,
		endY: where.mapOnly ? -1 : where.y,
		displayName: where.mapOnly ? where.map : `${where.map} (${where.x}, ${where.y})`,
		mapOnly: where.mapOnly,
		force: true
	});
}

/**
 * SearchNavigation (Move): the map searched in the navigation window, then
 * the Private Airship to it. A quest whose map is not found (an indoor map)
 * is guided to instead.
 *
 * @param {string} target
 * @param {boolean} quest
 */
function searchNavigation(target, quest) {
	const text = navigationSearchText(target);
	if (!text) {
		return;
	}
	const Navigation = UIManager.getComponent('Navigation');
	const found = Navigation.searchFor(text, SEARCH.ALL);
	if (!found && quest) {
		requestNavigation(target);
		ChatBox.addText(msg(MSI.CANNOT_MOVE_INDOOR_MAP), ChatBox.TYPE.INFO, ChatBox.FILTER.PUBLIC_LOG);
		return;
	}
	// Nothing found: no flight. The client flies to the route it already has.
	if (!found) {
		return;
	}
	Navigation.onAirshipMove();
}

/**
 * CUIMonster::SearchNavigation (Navi): the monster searched in the
 * navigation window
 *
 * @param {string} name
 */
function searchMonster(name) {
	if (name) {
		const Navigation = UIManager.getComponent('Navigation');
		Navigation.searchFor(name, SEARCH.MOB);
	}
}

/**
 * CUICharacterInfo::OnInit
 */
function fillCharacter() {
	const entity = Session.Entity;
	if (!entity) {
		return;
	}
	paint(q('.character .job'), `renewalparty/icon_jobs_${entity._job}.bmp`);
	q('.character .level').textContent = `Lv. ${entity.clevel | 0}`;
	q('.character .job-level').textContent = `Jv. ${entity.joblevel | 0}`;
	q('.character .name').textContent = entity.display ? entity.display.name : '';
}

/**
 * CUIAdventureGuide::OnInit: a tab for each of the guide's menus, with the
 * sub tabs that have something for the level, the first tab chosen
 */
function createTabs() {
	const level = characterLevel();
	// g_session.m_job
	const job = Session.Entity ? Session.Entity._job : -1;
	const items = q('.tabs .items');
	items.innerHTML = '';
	_tabs = [];
	_selectedTab = null;

	Promise.all(
		[
			'AdventureGuide/tab_btn_normal.bmp',
			'AdventureGuide/tab_btn_press.bmp',
			'AdventureGuide/tab_btn_over.bmp',
			'AdventureGuide/tab_btn_sub_normal.bmp',
			'AdventureGuide/tab_btn_sub_press.bmp',
			'AdventureGuide/tab_btn_sub_over.bmp'
		].map(loadInterface)
	).then(images => {
		_tabImages = images;
		_tabs.forEach(refreshTab);
	});

	for (const intro of AdventureGuideManager.getIntros()) {
		const element = el(items, 'tab');
		element.style.height = '40px';
		const label = el(element, 'label');
		label.textContent = intro.text;
		const tab = {
			type: intro.type,
			title: intro.title,
			page: PAGE_OF_TYPE[intro.type] || null,
			element,
			subTabs: [],
			open: false,
			hovered: false,
			selectedSub: null
		};
		element.addEventListener('mouseenter', event => {
			if (event.target === element) setHovered(tab);
		});
		element.addEventListener('mousedown', event => {
			if (event.button === 0 && !event.target.closest('.subtab')) {
				selectTab(tab);
			}
		});
		_tabs.push(tab);

		const details = Array.from(intro.details.entries())
			.sort((a, b) => a[0] - b[0])
			.filter(([id]) => AdventureGuideManager.isAvailable(intro.type, id, level, job));
		if (!details.length) {
			continue;
		}
		// CreateSubTabList: 98 wide at (0, 40), a row of 26 for each
		const list = el(element, 'subtabs');
		for (const [id, detail] of details) {
			const sub = el(list, 'subtab');
			el(sub, 'label').textContent = detail.text;
			const stamp = el(sub, 'stamp');
			paint(stamp, 'AdventureGuide/stamp_completed_sub.bmp');
			const subTab = { id, questId: detail.questId, element: sub, stamp, hovered: false };
			if (tab.type === GUIDE.EPISODE) {
				const completed = _completedQuests.has(detail.questId);
				stamp.classList.toggle('shown', completed);
				if (!completed) {
					_statusRequests.add(detail.questId);
				}
			}
			sub.addEventListener('mouseenter', () => {
				tab.subTabs.forEach(other => (other.hovered = other === subTab));
				tab.subTabs.forEach(other => refreshSubTab(tab, other));
			});
			sub.addEventListener('mousedown', event => {
				if (event.button === 0) {
					selectSubTab(tab, subTab);
				}
			});
			tab.subTabs.push(subTab);
		}
	}
	updateTabScroll();
	if (_tabs.length) {
		selectTab(_tabs[0]);
	}
	sendQuestStatusRequest();
}

let _tabImages = [];

function refreshTab(tab) {
	const [normal, press, over] = _tabImages;
	const bitmap = tab === _selectedTab ? press : tab.hovered ? over : normal;
	tab.element.style.backgroundImage = bitmap ? `url(${bitmap.uri})` : '';
	tab.subTabs.forEach(sub => refreshSubTab(tab, sub));
}

function refreshSubTab(tab, sub) {
	const [, , , normal, press, over] = _tabImages;
	const bitmap = sub === tab.selectedSub ? press : sub.hovered ? over : normal;
	sub.element.style.backgroundImage = bitmap ? `url(${bitmap.uri})` : '';
}

function setHovered(tab) {
	_tabs.forEach(other => {
		other.hovered = other === tab;
		refreshTab(other);
	});
}

/** The tabs' heights, under their scroll bar (CUIListBox::UpdateScrollBar) */
function updateTabScroll() {
	const total = _tabs.reduce((sum, tab) => sum + 40 + (tab.open ? tab.subTabs.length * 26 : 0), 0);
	_tabScroll.update(total, 372);
}

/**
 * CUIListBox<CUITab>::SelectItem: the other tabs closed, this one chosen;
 * choosing the chosen tab again opens or closes its sub tabs
 * (CUITab::SetSelected)
 */
function selectTab(tab) {
	for (const other of _tabs) {
		if (other !== tab) {
			setTabSelected(other, false);
		}
	}
	setTabSelected(tab, true);
	const changed = _selectedTab !== tab;
	_selectedTab = tab;
	_tabs.forEach(refreshTab);
	updateTabScroll();
	if (changed) {
		onSelectTab(tab);
	}
}

function setTabSelected(tab, selected) {
	const expand = selected && tab.subTabs.length > 0 && !tab.open;
	tab.open = expand;
	tab.element.classList.toggle('open', expand);
	tab.element.style.height = 40 + (expand ? tab.subTabs.length * 26 : 0) + 'px';
	if (tab.page) {
		q('.page.' + tab.page).classList.toggle('shown', selected);
	}
}

/**
 * CUIAdventureGuide::OnSelectTab: the tab's title, its first sub tab
 * chosen, its page loaded
 */
function onSelectTab(tab) {
	q('.heading').textContent = tab.title;
	if (!tab.page) {
		return;
	}
	if (tab.subTabs.length) {
		tab.selectedSub = tab.subTabs[0];
		tab.subTabs.forEach(sub => refreshSubTab(tab, sub));
		loadPage(tab, tab.selectedSub.id);
	} else {
		loadPage(tab, 0);
	}
}

/** CUITab::OnSelectSubTab */
function selectSubTab(tab, sub) {
	if (tab.selectedSub === sub) {
		return;
	}
	tab.selectedSub = sub;
	tab.subTabs.forEach(other => refreshSubTab(tab, other));
	loadPage(tab, sub.id);
}

/**
 * The pages' LoadPage
 */
function loadPage(tab, id) {
	switch (tab.page) {
		case 'quest': {
			const level = characterLevel();
			const rows = AdventureGuideManager.getContentsList(tab.type, id, level).map(row => ({
				...row,
				type: tab.type
			}));
			if (tab.type === GUIDE.EPISODE) {
				rows.forEach(row => {
					if (!_completedQuests.has(row.contents.questId)) {
						_statusRequests.add(row.contents.questId);
					}
				});
			}
			_lists.quest.setData(rows);
			if (tab.type === GUIDE.EPISODE) {
				sendQuestStatusRequest();
			}
			hideButtons('quest');
			break;
		}
		case 'item':
			_lists.item.setData(
				AdventureGuideManager.getEntryList(tab.type, id).map(row => ({ ...row, type: tab.type }))
			);
			hideButtons('item');
			break;
		case 'monster':
			hideButtons('monster');
			break;
	}
}

function hideButtons(page) {
	_root.querySelectorAll(`.${page} ui-button`).forEach(button => button.classList.remove('shown'));
}

/**
 * CRenewQuestMgr::SendQuestStatusRequest: the episodes' quests not known
 * to be completed
 */
function sendQuestStatusRequest() {
	if (PACKETVER.value < QUEST_STATUS_PACKETVER || !_statusRequests.size) {
		return;
	}
	const pkt = new PACKET.CZ.QUEST_STATUS_REQ();
	pkt.questIds = Array.from(_statusRequests);
	Network.sendPacket(pkt);
}

/**
 * CGameMode::ReceiveQuestStates: completed quests get their stamp
 *
 * @param {Array<{questId: number, state: number}>} states
 */
AdventureGuide.onQuestStates = function onQuestStates(states) {
	checkCharacter();
	for (const { questId, state } of states) {
		if (state === QUEST_STATE.COMPLETED) {
			_completedQuests.add(questId);
			_statusRequests.delete(questId);
			if (this.__active) {
				markQuest(questId);
			}
		} else if (state === QUEST_STATE.UNKNOWN) {
			_statusRequests.delete(questId);
		}
	}
};

/** CUIAdventureGuide::MarkQuest */
function markQuest(questId) {
	for (const tab of _tabs) {
		if (tab.type !== GUIDE.EPISODE) {
			continue;
		}
		const sub = tab.subTabs.find(other => other.questId === questId);
		if (sub) {
			sub.stamp.classList.add('shown');
		}
	}
	const row = _lists.quest.rows().find(other => other._questId === questId);
	if (row) {
		row.querySelector('.stamp').classList.add('shown');
	}
}

/**
 * Open: centred (CUIAdventureGuide::Initialize), filled for the character
 */
AdventureGuide.open = async function open() {
	const charset = DB.userCharpage || null;
	const [ok] = await Promise.all([
		AdventureGuideManager.load({ charset }),
		TipBoxManager.load(undefined, { charset })
	]);
	if (!ok || this.__active) {
		return;
	}
	checkCharacter();
	this.append();
	const width = Renderer.width || window.innerWidth;
	const height = Renderer.height || window.innerHeight;
	this._host.style.left = `${Math.trunc((width - WIDTH) / 2)}px`;
	this._host.style.top = `${Math.trunc((height - HEIGHT) / 2)}px`;

	q('.titlebar .title').textContent = msg(MSI.ADVENTURE_GUIDE);
	_root.querySelectorAll('.page .list').forEach(list => (list.innerHTML = ''));
	_root.querySelectorAll('.guide-scroll').forEach(bar => bar.remove());
	_lists = {};
	_targets = {};
	createPages();
	_tabScroll = createScrollBar(q('.tabs'), {
		x: 0,
		y: 0,
		width: 8,
		height: 372,
		step: 20,
		bitmap: loadInterface,
		onChange: position => {
			q('.tabs .items').style.top = -position + 'px';
		}
	});
	q('.tabs').onwheel = event => {
		event.preventDefault();
		_tabScroll.wheel(event.deltaY < 0 ? 1 : -1);
	};

	fillCharacter();

	// CUIIntro::OnInit
	const texts = AdventureGuideManager.getIntroTexts();
	_lists.intro.setData(texts);
	const news = AdventureGuideManager.tables.introPage.title;
	const newsElement = q('.intro .news');
	newsElement.style.backgroundImage = '';
	if (news) {
		loadBitmap(textureFile(news)).then(bitmap => {
			newsElement.style.backgroundImage = bitmap ? `url(${bitmap.uri})` : '';
		});
	}

	// CUIMonster::OnInit
	_lists.monster.setData(AdventureGuideManager.getEpisodeList(characterLevel()));

	createTabs();
};

/**
 * CloseWindow(WID_ADVENTUREGUIDE)
 */
AdventureGuide.close = function close() {
	this.remove();
};

AdventureGuide.onRemove = function onRemove() {
	Object.values(_lists).forEach(list => list.clear());
	_tabs = [];
	_selectedTab = null;
};

/**
 * MENUICON_ADVENTURE_GUIDE: ToggleWindow
 */
AdventureGuide.toggle = function toggle() {
	if (this.__active) {
		this.close();
	} else {
		this.open();
	}
};

/**
 * Whether the client data has a guide (CAdventureGuideMgr::Create), read
 * once per client data on the first map
 *
 * @return {Promise<boolean>}
 */
AdventureGuide.hasGuide = function hasGuide() {
	return AdventureGuideManager.load({ charset: DB.userCharpage || null });
};

AdventureGuide.WIDTH = WIDTH;
AdventureGuide.HEIGHT = HEIGHT;

export default UIManager.addComponent(AdventureGuide);
