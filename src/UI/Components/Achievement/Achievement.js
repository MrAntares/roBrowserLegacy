/**
 * UI/Components/Achievement/Achievement.js
 *
 * Achievement Window
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */
import GUIComponent from 'UI/GUIComponent.js';
import UIManager from 'UI/UIManager.js';
import 'UI/Elements/Elements.js';

import Preferences from 'Core/Preferences.js';
import Renderer from 'Renderer/Renderer.js';
import KEYS from 'Controls/KeyEventHandler.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import Session from 'Engine/SessionStorage.js';
import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import ItemInfo from 'UI/Components/ItemInfo/ItemInfo.js';

import htmlText from './Achievement.html?raw';
import cssText from './Achievement.css?raw';

const _preferences = Preferences.get(
	'Achievement',
	{
		x: 100,
		y: 80
	},
	1.0
);

let MAJOR_CATEGORIES = [];

function escapeHtml(str) {
	return String(str || '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function getCategoryIconSvg(majorId) {
	switch (majorId) {
		case 1: // General
			return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M5.5 21a6.5 6.5 0 0 1 13 0"/></svg>`;
		case 2: // Adventure
			return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>`;
		case 3: // Battle
			return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 17.5L3 6V3h3l11.5 11.5"/><path d="M13 19l6-6"/><path d="M16 16l4 4"/><path d="M19 21l2-2"/></svg>`;
		case 4: // Quest
			return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>`;
		case 5: // Memorial Dungeon
			return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`;
		default: // Feats / Other
			return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>`;
	}
}

function getRewardBadgeHtml(hasReward, isCompleted, isClaimed) {
	if (hasReward && isCompleted && !isClaimed) {
		return `<span class="reward-state is-unclaimed" title="Reward available"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/></svg></span>`;
	}
	if (isCompleted) {
		return `<span class="reward-state is-done" title="Completed"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></span>`;
	}
	if (hasReward) {
		return `<span class="reward-state is-locked" title="Includes reward"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/></svg></span>`;
	}
	return '';
}

function hasAnyReward(info) {
	if (!info || !info.reward) {
		return false;
	}
	return Array.isArray(info.reward) ? info.reward.length > 0 : Object.keys(info.reward).length > 0;
}

class AchievementComponent extends GUIComponent {
	constructor() {
		super('Achievement', cssText);
		this.mouseMode = GUIComponent.MouseMode.STOP;
		this.needFocus = true;
	}

	render() {
		return htmlText;
	}

	init() {
		const root = this.getRoot();

		MAJOR_CATEGORIES = [
			{ id: 0, name: DB.getMessage(2656) || 'Summary' },
			{
				id: 1,
				name: DB.getMessage(2657) || 'General',
				minorCategories: [
					{ id: 0, name: DB.getMessage(2658) || 'Character' },
					{ id: 1, name: DB.getMessage(2659) || 'Community' },
					{ id: 2, name: DB.getMessage(2660) || 'Action' }
				]
			},
			{
				id: 2,
				name: DB.getMessage(2661) || 'Adventure',
				minorCategories: [
					{ id: 0, name: DB.getMessage(2662) || 'Rune-Midgarts' },
					{ id: 1, name: DB.getMessage(2663) || 'Schwarzwald' },
					{ id: 2, name: DB.getMessage(2664) || 'Arunafeltz' },
					{ id: 3, name: DB.getMessage(2665) || 'New World' },
					{ id: 4, name: DB.getMessage(2666) || 'Localizing' },
					{ id: 5, name: DB.getMessage(2667) || 'Dungeon' }
				]
			},
			{
				id: 3,
				name: DB.getMessage(2668) || 'Battle',
				minorCategories: [
					{ id: 0, name: DB.getMessage(2669) || 'Combat' },
					{ id: 1, name: DB.getMessage(2670) || 'Battleground' }
				]
			},
			{
				id: 4,
				name: DB.getMessage(2671) || 'Quest',
				minorCategories: [
					{ id: 0, name: DB.getMessage(2672) || 'Episode' },
					{ id: 1, name: DB.getMessage(2673) || 'Normal' }
				]
			},
			{
				id: 5,
				name: DB.getMessage(2674) || 'Memorial',
				minorCategories: [
					{ id: 0, name: DB.getMessage(2675) || 'Dungeon' },
					{ id: 1, name: DB.getMessage(2676) || 'Boss' },
					{ id: 2, name: DB.getMessage(2677) || 'Special' }
				]
			},
			{ id: 6, name: DB.getMessage(2678) || 'Feat', minorCategories: [] }
		];

		this.currentFilter = 'complete'; // all, complete, incomplete
		this.currentMajor = 0;
		this.currentMinor = -1;
		this.selectedAchId = null;

		this.draggable('.titlebar');

		// Prevent interactive areas and scrollbars from accidentally dragging the window
		root.querySelectorAll('.close, .header, .workspace').forEach(el => {
			el.addEventListener('mousedown', e => e.stopPropagation());
		});

		const closeBtn = root.querySelector('.close');
		if (closeBtn) {
			closeBtn.addEventListener('mousedown', e => e.stopImmediatePropagation());
			closeBtn.addEventListener('click', () => this.toggle());
		}

		// Bind filter pills
		root.querySelectorAll('.js-filters .radio').forEach(el => {
			el.addEventListener('click', () => {
				const filter = el.dataset.filter;
				this.currentFilter = this.currentFilter === filter ? 'all' : filter;
				this.renderList();
			});
		});

		// Bind claim button
		const claimBtn = root.querySelector('.js-d-claim');
		if (claimBtn) {
			claimBtn.addEventListener('click', () => {
				if (this.selectedAchId !== null) {
					const pkt = new PACKET.CZ.REQ_ACH_REWARD();
					pkt.ach_id = this.selectedAchId;
					Network.sendPacket(pkt);
				}
			});
		}

		this.renderSidebar();
		this._host.style.display = 'none';
	}

	_clampPosition() {
		if (!this._host) {
			return;
		}
		const viewW = Renderer.width || window.innerWidth;
		const viewH = Renderer.height || window.innerHeight;
		const rect = this._host.getBoundingClientRect();
		const width = Math.min(rect.width || 760, Math.max(240, viewW - 16));
		const height = Math.min(rect.height || 504, Math.max(200, viewH - 28));

		const curLeft = parseInt(this._host.style.left, 10);
		const curTop = parseInt(this._host.style.top, 10);
		const left = isNaN(curLeft) ? _preferences.x : curLeft;
		const top = isNaN(curTop) ? _preferences.y : curTop;

		const maxLeft = Math.max(8, viewW - width - 8);
		const maxTop = Math.max(8, viewH - height - 12);
		const finalLeft = width >= viewW - 24 ? Math.round((viewW - width) / 2) : Math.min(Math.max(8, left), maxLeft);
		const finalTop = height >= viewH - 36 ? Math.round((viewH - height) / 2) : Math.min(Math.max(8, top), maxTop);

		this._host.style.left = `${Math.max(8, finalLeft)}px`;
		this._host.style.top = `${Math.max(8, finalTop)}px`;
		this._host.style.right = 'auto';
		this._host.style.bottom = 'auto';
	}

	onAppend() {
		this._host.style.left = `${_preferences.x}px`;
		this._host.style.top = `${_preferences.y}px`;
		if (this._fixPositionOverflow) {
			this._fixPositionOverflow();
		}
		this._clampPosition();
		requestAnimationFrame(() => this._clampPosition());
		this.updateHeaderAndView();
	}

	onRemove() {
		const left = parseInt(this._host.style.left, 10);
		const top = parseInt(this._host.style.top, 10);
		if (!isNaN(left)) _preferences.x = left;
		if (!isNaN(top)) _preferences.y = top;
		_preferences.save();
	}

	onKeyDown(event) {
		if (!this._host || this._host.style.display === 'none') {
			return true;
		}
		if (event.which === KEYS.ESCAPE || event.key === 'Escape') {
			this.toggle();
			event.stopImmediatePropagation();
			return false;
		}
		return true;
	}

	toggle() {
		if (this.__active && this._host.style.display !== 'none') {
			const left = parseInt(this._host.style.left, 10);
			const top = parseInt(this._host.style.top, 10);
			if (!isNaN(left)) _preferences.x = left;
			if (!isNaN(top)) _preferences.y = top;
			_preferences.save();
			this._host.style.display = 'none';
		} else {
			this.append();
			this._host.style.display = '';
			if (this._fixPositionOverflow) {
				this._fixPositionOverflow();
			}
			this._clampPosition();
			requestAnimationFrame(() => this._clampPosition());
			this.focus();
			this.updateHeaderAndView();
		}
	}

	onShortCut(key) {
		if (key.cmd === 'TOGGLE') this.toggle();
	}

	updateHeaderAndView() {
		if (!this._host || this._host.style.display === 'none') return;

		const root = this.getRoot();
		const ach = Session.Achievement || { rank: 0, total_points: 0, list: {} };

		root.querySelector('.js-rank').textContent = ach.rank || 0;
		root.querySelector('.js-points').textContent = (ach.total_points || 0).toLocaleString();

		const currentPoints = ach.current_rank_points || 0;
		const nextPoints = ach.next_rank_points || 0;
		const ratio = nextPoints > 0 ? Math.min(100, (currentPoints / nextPoints) * 100) : currentPoints > 0 ? 100 : 0;

		root.querySelector('.js-rank-progress-text').textContent = `${currentPoints}/${nextPoints}`;
		root.querySelector('.js-rank-progress-fill').style.width = `${ratio}%`;

		const catProgressEl = root.querySelector('.js-cat-progress');
		if (this.currentMajor === 0) {
			catProgressEl.style.display = 'none';
			this.renderOverview();
		} else {
			catProgressEl.style.display = 'flex';

			let total = 0;
			let completed = 0;
			const allAch = DB.getAchievementTable() || {};
			const sessAch = Session.Achievement && Session.Achievement.list ? Session.Achievement.list : {};

			Object.keys(allAch).forEach(achId => {
				const info = allAch[achId];
				if (!info || info.major !== this.currentMajor) return;
				if (this.currentMinor !== -1 && info.minor !== this.currentMinor) return;
				total++;
				if (sessAch[achId] && sessAch[achId].completed) completed++;
			});

			let catName = '';
			const majorObj = MAJOR_CATEGORIES.find(m => m.id === this.currentMajor);
			if (majorObj) {
				if (this.currentMinor !== -1 && majorObj.minorCategories) {
					const minorObj = majorObj.minorCategories.find(m => m.id === this.currentMinor);
					if (minorObj) catName = minorObj.name;
				} else {
					catName = majorObj.name;
				}
			}

			root.querySelector('.js-cat-name').textContent = catName;
			root.querySelector('.js-cat-progress-text').textContent = `(${completed}/${total})`;
			const catRatio = total > 0 ? (completed / total) * 100 : 0;
			root.querySelector('.js-cat-progress-fill').style.width = `${catRatio}%`;

			this.renderList();
		}
	}

	renderSidebar() {
		const root = this.getRoot();
		const sidebar = root.querySelector('.js-sidebar');
		sidebar.innerHTML = '';

		MAJOR_CATEGORIES.forEach(major => {
			const mDiv = document.createElement('div');
			mDiv.className = 'major-tab' + (this.currentMajor === major.id ? ' active' : '');
			mDiv.textContent = major.name;
			mDiv.title = major.name;

			mDiv.addEventListener('click', () => {
				this.currentMajor = major.id;
				this.currentMinor = -1;
				this.selectedAchId = null;
				this.renderSidebar();
				this.updateHeaderAndView();
			});
			sidebar.appendChild(mDiv);

			if (this.currentMajor === major.id && major.minorCategories && major.minorCategories.length > 0) {
				const minorContainer = document.createElement('div');
				minorContainer.className = 'minor-tabs';
				major.minorCategories.forEach(minor => {
					const minDiv = document.createElement('div');
					minDiv.className = 'minor-tab' + (this.currentMinor === minor.id ? ' active' : '');
					minDiv.textContent = minor.name;
					minDiv.title = minor.name;

					minDiv.addEventListener('click', () => {
						this.currentMinor = minor.id;
						this.selectedAchId = null;
						this.renderSidebar();
						this.updateHeaderAndView();
					});
					minorContainer.appendChild(minDiv);
				});
				sidebar.appendChild(minorContainer);
			}
		});
	}

	renderOverview() {
		const root = this.getRoot();
		root.querySelector('.js-pane-listd').style.display = 'none';
		root.querySelector('.js-filters').style.display = 'none';
		root.querySelector('.js-pane-overview').style.display = 'block';

		const container = root.querySelector('.js-overview-container');
		container.innerHTML = '';

		const allAch = DB.getAchievementTable() || {};
		const allIds = Object.keys(allAch);
		const sessAch = Session.Achievement && Session.Achievement.list ? Session.Achievement.list : {};

		const counts = {};
		let totalCompleted = 0;
		MAJOR_CATEGORIES.forEach(m => {
			if (m.id !== 0) counts[m.id] = { id: m.id, total: 0, completed: 0, name: m.name };
		});

		allIds.forEach(achId => {
			const info = allAch[achId];
			if (info && counts[info.major] !== undefined) {
				counts[info.major].total++;
				const s = sessAch[achId];
				if (s && s.completed) {
					counts[info.major].completed++;
					totalCompleted++;
				}
			}
		});

		// Total progress card
		const totalRatio = allIds.length > 0 ? (totalCompleted / allIds.length) * 100 : 0;
		const totalGauge = document.createElement('div');
		totalGauge.className = 'category-gauge category-total';
		totalGauge.innerHTML = `
			<div class="gauge-head">
				<div class="name">${escapeHtml(DB.getMessage(2646) || 'Total Achievements')}</div>
				<div class="progress-text">${totalCompleted} / ${allIds.length}</div>
			</div>
			<div class="bar-bg">
				<div class="bar-fill" style="width: ${totalRatio}%"></div>
			</div>
		`;
		container.appendChild(totalGauge);

		// Per-category grid
		const grid = document.createElement('div');
		grid.className = 'overview-grid';

		Object.values(counts).forEach(c => {
			const ratio = c.total > 0 ? (c.completed / c.total) * 100 : 0;
			const gauge = document.createElement('div');
			gauge.className = 'category-gauge';
			gauge.innerHTML = `
				<div class="gauge-head">
					<div class="name">${escapeHtml(c.name)}</div>
					<div class="progress-text">${c.completed} / ${c.total}</div>
				</div>
				<div class="bar-bg">
					<div class="bar-fill" style="width: ${ratio}%"></div>
				</div>
			`;
			gauge.addEventListener('click', () => {
				this.currentMajor = c.id;
				this.currentMinor = -1;
				this.selectedAchId = null;
				this.renderSidebar();
				this.updateHeaderAndView();
			});
			grid.appendChild(gauge);
		});
		container.appendChild(grid);

		// Recent completed achievements
		const completedList = [];
		Object.keys(sessAch).forEach(achId => {
			if (sessAch[achId] && sessAch[achId].completed) {
				completedList.push({ achId, s: sessAch[achId] });
			}
		});
		completedList.sort((a, b) => (b.s.completed_at || 0) - (a.s.completed_at || 0));
		const recentList = completedList.slice(0, 2);

		if (recentList.length > 0) {
			const recentContainer = document.createElement('div');
			recentContainer.className = 'recent-achievements';

			const recentTitle = document.createElement('div');
			recentTitle.className = 'recent-title';
			recentTitle.textContent = DB.getMessage(2651) || 'Recent Achievements';
			recentContainer.appendChild(recentTitle);

			const recentItems = document.createElement('div');
			recentItems.className = 'recent-items';

			recentList.forEach(({ achId, s }) => {
				const info = allAch[achId] || {};
				const isClaimed = !!(s && s.reward);
				const hasReward = hasAnyReward(info);
				const d = new Date((s.completed_at || 0) * 1000);
				const dtStr = s.completed_at ? `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}` : '';

				const item = document.createElement('div');
				item.className = 'ach-item is-completed';
				item.innerHTML = `
					<div class="icon">${getCategoryIconSvg(info.major)}</div>
					<div class="ach-main">
						<div class="title" title="${escapeHtml(info.title || 'Unknown')}">${escapeHtml(info.title || 'Unknown')}</div>
						<div class="desc">${escapeHtml(info.content && info.content.summary ? info.content.summary : '')}</div>
					</div>
					<div class="ach-side">
						<div class="ach-badges">
							${getRewardBadgeHtml(hasReward, true, isClaimed)}
							<span class="reward-pts">${info.score || 0}</span>
						</div>
						<div class="date-completed">${dtStr}</div>
					</div>
				`;

				item.addEventListener('click', () => {
					if (info.major) {
						this.currentMajor = info.major;
						this.currentMinor = -1;
						this.selectedAchId = parseInt(achId, 10);
						this.renderSidebar();
						this.updateHeaderAndView();
					}
				});

				recentItems.appendChild(item);
			});

			recentContainer.appendChild(recentItems);
			container.appendChild(recentContainer);
		}
	}

	renderList() {
		const root = this.getRoot();
		root.querySelector('.js-pane-overview').style.display = 'none';
		root.querySelector('.js-pane-listd').style.display = 'grid';
		root.querySelector('.js-filters').style.display = 'flex';

		// Update filter pill active states
		root.querySelectorAll('.js-filters .radio').forEach(el => {
			el.classList.toggle('is-active', el.dataset.filter === this.currentFilter);
		});

		const listContainer = root.querySelector('.js-list-container');
		if (listContainer) listContainer.scrollTop = 0;

		const listEl = root.querySelector('.js-list');
		listEl.innerHTML = '';

		const allAch = DB.getAchievementTable() || {};
		const sessAch = Session.Achievement && Session.Achievement.list ? Session.Achievement.list : {};

		const list = [];
		Object.keys(allAch).forEach(achId => {
			const info = allAch[achId];
			if (!info || info.major !== this.currentMajor) return;
			if (this.currentMinor !== -1 && info.minor !== this.currentMinor) return;

			const s = sessAch[achId];
			const isCompleted = !!(s && s.completed);

			list.push({ achId: parseInt(achId, 10), info, s, isCompleted });
		});

		if (this.currentFilter === 'complete') {
			list.sort((a, b) => (b.isCompleted === a.isCompleted ? a.achId - b.achId : b.isCompleted ? 1 : -1));
		} else if (this.currentFilter === 'incomplete') {
			list.sort((a, b) => (b.isCompleted === a.isCompleted ? a.achId - b.achId : a.isCompleted ? 1 : -1));
		} else {
			list.sort((a, b) => a.achId - b.achId);
		}

		// Ensure selectedAchId points to a valid entry in this category
		if (list.length > 0 && !list.some(item => item.achId === this.selectedAchId)) {
			this.selectedAchId = list[0].achId;
		} else if (list.length === 0) {
			this.selectedAchId = null;
		}

		list.forEach(({ achId, info, s, isCompleted }) => {
			const isClaimed = !!(s && s.reward);
			const hasReward = hasAnyReward(info);

			let dtStr = '';
			if (isCompleted && s.completed_at) {
				const d = new Date(s.completed_at * 1000);
				dtStr = `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
			}

			const item = document.createElement('div');
			item.className =
				'ach-item' +
				(isCompleted ? ' is-completed' : '') +
				(this.selectedAchId === achId ? ' selected' : '');

			item.innerHTML = `
				<div class="icon">${getCategoryIconSvg(info.major)}</div>
				<div class="ach-main">
					<div class="title" title="${escapeHtml(info.title || 'Unknown')}">${escapeHtml(info.title || 'Unknown')}</div>
					<div class="desc">${escapeHtml(info.content && info.content.summary ? info.content.summary : '')}</div>
				</div>
				<div class="ach-side">
					<div class="ach-badges">
						${getRewardBadgeHtml(hasReward, isCompleted, isClaimed)}
						<span class="reward-pts">${info.score || 0}</span>
					</div>
					${dtStr ? `<div class="date-completed">${dtStr}</div>` : ''}
				</div>
			`;

			item.addEventListener('click', () => {
				this.selectedAchId = achId;
				listEl.querySelectorAll('.ach-item.selected').forEach(el => el.classList.remove('selected'));
				item.classList.add('selected');
				this.renderDetail();
			});

			listEl.appendChild(item);
		});

		this.renderDetail();
	}

	renderDetail() {
		const root = this.getRoot();
		const allAch = DB.getAchievementTable() || {};
		const sessAch = Session.Achievement && Session.Achievement.list ? Session.Achievement.list : {};

		const info = this.selectedAchId !== null ? allAch[this.selectedAchId] : null;
		const s = this.selectedAchId !== null ? sessAch[this.selectedAchId] : null;

		const rewardSection = root.querySelector('.js-d-rewards-section');
		const rewardTitle = root.querySelector('.reward-title');
		const rewardBuff = root.querySelector('.reward-buff');
		const rewardItem = root.querySelector('.reward-item');
		const rewardItemIcon = root.querySelector('.d-reward-item');
		const overlay = root.querySelector('.js-overlay');
		const dStamp = root.querySelector('.d-stamp');
		const claimBtn = root.querySelector('.js-d-claim');

		// Reset handlers & icons cleanly
		rewardTitle.onmouseover = rewardTitle.onmouseout = null;
		rewardBuff.onmouseover = rewardBuff.onmouseout = null;
		rewardItem.onmouseover = rewardItem.onmouseout = rewardItem.oncontextmenu = null;
		if (rewardItemIcon) {
			rewardItemIcon.style.backgroundImage = '';
		}
		if (overlay) {
			overlay.style.display = 'none';
		}

		if (!info) {
			root.querySelector('.js-d-title').textContent = 'Select an achievement';
			root.querySelector('.js-d-desc').textContent = '';
			root.querySelector('.js-d-goals').innerHTML = '';
			dStamp.style.display = 'none';
			claimBtn.style.display = 'none';
			rewardSection.style.display = 'none';
			return;
		}

		root.querySelector('.js-d-title').textContent = info.title || 'Unknown';
		root.querySelector('.js-d-desc').textContent =
			info.content && info.content.details ? info.content.details : '';
		dStamp.style.display = s && s.completed ? 'inline-flex' : 'none';

		const goalsEl = root.querySelector('.js-d-goals');
		goalsEl.innerHTML = '';

		if (info.resource) {
			Object.values(info.resource).forEach((res, idx) => {
				if (res && res.text) {
					const g = document.createElement('div');
					g.className = 'd-goal-item';

					let countHtml = '';
					if (res.count && res.count > 0 && s && Array.isArray(s.count) && typeof s.count[idx] === 'number') {
						const current = Math.min(s.count[idx], res.count);
						countHtml = `<span class="d-goal-count">${current} / ${res.count}</span>`;
					}

					g.innerHTML = `<span class="d-goal-text">${escapeHtml(res.text)}</span>${countHtml}`;
					goalsEl.appendChild(g);
				}
			});
		}

		const bindOverlay = (el, text) => {
			el.onmouseover = () => {
				if (!text) return;
				overlay.textContent = text;
				overlay.style.display = 'block';

				const hostRect = this._host.getBoundingClientRect();
				const elRect = el.getBoundingClientRect();
				const rawLeft = elRect.left - hostRect.left + (elRect.width - overlay.offsetWidth) / 2;
				const clampedLeft = Math.min(Math.max(8, rawLeft), Math.max(8, hostRect.width - overlay.offsetWidth - 8));
				const clampedTop = Math.max(8, elRect.top - hostRect.top - overlay.offsetHeight - 8);

				overlay.style.left = `${Math.round(clampedLeft)}px`;
				overlay.style.top = `${Math.round(clampedTop)}px`;
			};
			el.onmouseout = () => {
				overlay.style.display = 'none';
			};
		};

		const hasReward = hasAnyReward(info);
		if (hasReward) {
			const hasTitle = !!info.reward.title;
			const hasBuff = !!info.reward.buff;
			const hasItem = !!info.reward.item;

			rewardSection.style.display = hasTitle || hasBuff || hasItem ? 'flex' : 'none';

			rewardTitle.style.display = hasTitle ? 'flex' : 'none';
			if (hasTitle) {
				bindOverlay(rewardTitle, DB.getTitleString(info.reward.title));
			}

			rewardBuff.style.display = hasBuff ? 'flex' : 'none';
			if (hasBuff) {
				bindOverlay(rewardBuff, DB.getSkillName(info.reward.buff));
			}

			rewardItem.style.display = hasItem ? 'flex' : 'none';
			if (hasItem) {
				const itemId = info.reward.item;
				const it = DB.getItemInfo(itemId);
				if (it && it.identifiedResourceName) {
					Client.loadFile(DB.INTERFACE_PATH + 'item/' + it.identifiedResourceName + '.bmp', data => {
						if (this.selectedAchId === parseInt(info.id || this.selectedAchId, 10) && rewardItemIcon) {
							rewardItemIcon.style.backgroundImage = `url(${data})`;
						}
					});
					bindOverlay(rewardItem, DB.getItemName({ ITID: itemId, IsIdentified: true }));

					rewardItem.oncontextmenu = event => {
						event.preventDefault();
						event.stopImmediatePropagation();

						if (ItemInfo.uid === itemId) {
							ItemInfo.remove();
						}

						ItemInfo.append();
						ItemInfo.uid = itemId;
						ItemInfo.setItem({ ITID: itemId, IsIdentified: true, count: 1 });
						return false;
					};
				}
			}
		} else {
			rewardSection.style.display = 'none';
			rewardTitle.style.display = 'none';
			rewardBuff.style.display = 'none';
			rewardItem.style.display = 'none';
		}

		if (hasReward && s && s.completed && !s.reward) {
			claimBtn.style.display = 'inline-flex';
		} else {
			claimBtn.style.display = 'none';
		}
	}
}

const Achievement = new AchievementComponent();
export default UIManager.addComponent(Achievement);