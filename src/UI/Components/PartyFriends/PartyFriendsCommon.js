/**
 * UI/Components/PartyFriends/PartyFriendsCommon.js
 *
 * Shared factory for the Party & Friends windows.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import DB from 'DB/DBManager.js';
import Camera from 'Renderer/Camera.js';
import MiniMap from 'UI/Components/MiniMap/MiniMap.js';
import Preferences from 'Core/Preferences.js';
import UIPreferences from 'Preferences/UI.js';
import MonsterTable from 'DB/Monsters/MonsterTable.js';
import Client from 'Core/Client.js';
import Renderer from 'Renderer/Renderer.js';
import Session from 'Engine/SessionStorage.js';
import Mouse from 'Controls/MouseEventHandler.js';
import KEYS from 'Controls/KeyEventHandler.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import PACKETVER from 'Network/PacketVerManager.js';
import PartyHelper from './PartyHelper/PartyHelper.js';
import PartyMemberExternal from './PartyMemberExternal/PartyMemberExternal.js';
import ContextMenu from 'UI/Components/ContextMenu/ContextMenu.js';
import Mail from 'UI/Components/Mail/Mail.js';
import Rodex from 'UI/Components/Rodex/Rodex.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import WhisperBox from 'UI/Components/WhisperBox/WhisperBox.js';
import SkillTargetSelection from 'UI/Components/SkillTargetSelection/SkillTargetSelection.js';

export function createPartyFriends(config) {
	const { name: componentName, htmlText, cssText, renewalParty = false } = config;

	const Component = new GUIComponent(componentName, cssText);

	let _index = -1;
	const _friends = [];
	const _party = [];
	const _options = {
		exp_share: 0,
		item_share: 0,
		item_sharing_type: 0
	};

	let _detachedMembers = {}; // Map of AID -> Component
	let _savedPositions = null;
	let _skipSaveOnRemove = false;

	const _prefsDefault = {
		x: 200,
		y: 120,
		width: 12,
		height: 6,
		show: false,
		friend: false,
		lock: false
	};
	if (renewalParty) {
		_prefsDefault.detachedMembers = {};
	}
	const _preferences = Preferences.get(componentName, _prefsDefault, 1.0);

	function _root() {
		return Component.getRoot();
	}

	function _escapeHTML(text) {
		const div = document.createElement('div');
		div.textContent = text;
		return div.innerHTML;
	}

	function _isVisible() {
		return renewalParty ? Component._host.style.display !== 'none' : Component.ui.is(':visible');
	}
	function _showWindow() {
		if (renewalParty) {
			Component._host.style.display = 'block';
			clampHostToViewport();
		} else {
			Component.ui.show();
		}
	}
	function _toggleWindow() {
		if (renewalParty) {
			const nextShow = !_isVisible();
			Component._host.style.display = nextShow ? 'block' : 'none';
			if (nextShow) {
				clampHostToViewport();
			}
		} else {
			Component.ui.toggle();
		}
	}

	function clampHostToViewport() {
		if (!renewalParty || !Component._host) {
			return;
		}
		const viewW = Renderer.width || window.innerWidth;
		const viewH = Renderer.height || window.innerHeight;
		const rect = Component._host.getBoundingClientRect();
		const w = rect.width || 320;
		const h = rect.height || 360;
		const curLeft = parseInt(Component._host.style.left, 10);
		const curTop = parseInt(Component._host.style.top, 10);
		const left = Number.isFinite(curLeft) ? curLeft : _preferences.x;
		const top = Number.isFinite(curTop) ? curTop : _preferences.y;

		Component._host.style.left = `${Math.min(Math.max(8, left), Math.max(8, viewW - w - 8))}px`;
		Component._host.style.top = `${Math.min(Math.max(8, top), Math.max(8, viewH - h - 8))}px`;
	}

	function syncRenewalEmptyStates(root) {
		if (!renewalParty || !root) {
			return;
		}
		const partyEmpty = root.querySelector('.pf-empty-party');
		const friendEmpty = root.querySelector('.pf-empty-friend');
		if (partyEmpty) {
			partyEmpty.style.display = !_preferences.friend && _party.length === 0 ? 'flex' : 'none';
		}
		if (friendEmpty) {
			friendEmpty.style.display = _preferences.friend && _friends.length === 0 ? 'flex' : 'none';
		}
	}

	function syncRenewalTabs(root) {
		if (!renewalParty || !root) {
			return;
		}
		const isFriend = !!_preferences.friend;
		const partyTab = root.querySelector('.pf-tab[data-tab="party"]');
		const friendTab = root.querySelector('.pf-tab[data-tab="friend"]');
		if (partyTab) partyTab.classList.toggle('is-active', !isFriend);
		if (friendTab) friendTab.classList.toggle('is-active', isFriend);
		syncRenewalEmptyStates(root);
	}

	function setActiveTab(isFriend) {
		if (_preferences.friend === !!isFriend) {
			syncRenewalTabs(_root());
			return;
		}
		_preferences.friend = !isFriend;
		onChangeTab();
	}

	function positionContextMenuNearElement(el) {
		if (!el || !ContextMenu || !ContextMenu._host) {
			return;
		}
		const rect = el.getBoundingClientRect();
		const viewW = Renderer.width || window.innerWidth;
		const viewH = Renderer.height || window.innerHeight;
		requestAnimationFrame(() => {
			if (!ContextMenu._host) return;
			const menuW = ContextMenu._host.offsetWidth || 160;
			const menuH = ContextMenu._host.offsetHeight || 120;
			const left = Math.min(Math.max(6, rect.right - menuW), Math.max(6, viewW - menuW - 6));
			const top = Math.min(Math.max(6, rect.bottom + 4), Math.max(6, viewH - menuH - 6));
			ContextMenu._host.style.left = `${left}px`;
			ContextMenu._host.style.top = `${top}px`;
		});
	}

	Component.render = () => htmlText;

	Component.init = function init() {
		const root = _root();

		PartyHelper.prepare();

		// Isolate touch/wheel events on the window so mobile taps/scrolls never move the character
		const winEl = root.querySelector('#PartyFriends');
		if (renewalParty && winEl) {
			['touchstart', 'touchmove', 'touchend', 'touchcancel', 'wheel'].forEach(evt => {
				winEl.addEventListener(evt, e => e.stopPropagation(), { passive: true });
			});
		}

		const baseBtn = root.querySelector('.base');
		if (baseBtn && !renewalParty) {
			baseBtn.addEventListener('mousedown', event => {
				event.stopImmediatePropagation();
				event.preventDefault();
			});
		}

		const closeBtn = root.querySelector('.close');
		if (closeBtn) {
			closeBtn.addEventListener('mousedown', e => e.stopPropagation());
			closeBtn.addEventListener('click', onClose);
		}

		const bindAction = (selector, handler) => {
			root.querySelectorAll(selector).forEach(el => {
				if (renewalParty) {
					el.addEventListener('mousedown', e => e.stopPropagation());
					el.addEventListener('click', e => {
						e.stopPropagation();
						handler(e);
					});
				} else {
					el.addEventListener('mousedown', handler);
				}
			});
		};

		bindAction('.lock', onToggleLock);
		bindAction('.remove', onRequestRemoveSelection);
		bindAction('.privatemessage', onRequestPrivateMessage);
		bindAction('.leave', onRequestLeaveParty);
		bindAction('.mail', onOpenMailCreationWindow);
		bindAction('.party.create', onOpenPartyCreationWindow);
		bindAction('.party.add', onOpenPartyInviteWindow);
		bindAction('.info', onOpenPartyOptionWindow);

		if (renewalParty) {
			bindAction('.party.sort', sortDetachedMembers);

			root.querySelectorAll('.pf-tab[data-tab]').forEach(tab => {
				tab.addEventListener('mousedown', e => e.stopPropagation());
				tab.addEventListener('click', e => {
					e.stopPropagation();
					setActiveTab(tab.dataset.tab === 'friend');
				});
			});
		} else {
			root.querySelectorAll('.switchtab.off').forEach(el => {
				el.addEventListener('mousedown', onChangeTab);
			});

			const resizeBtn = root.querySelector('.resize');
			if (resizeBtn) resizeBtn.addEventListener('mousedown', onResize);
		}

		const content = root.querySelector('.content');
		if (content) {
			if (renewalParty) {
				content.addEventListener('contextmenu', event => {
					const node = event.target.closest('.node');
					if (node) {
						onRightClickInfoRenewal.call(node, event);
					}
				});

				content.addEventListener('mousedown', event => {
					if (event.target.closest('.pf-row-btn')) {
						event.stopPropagation();
						return;
					}
					const node = event.target.closest('.node');
					if (node) {
						onMemberMouseDown.call(node, event);
					}
				});

				content.addEventListener('click', event => {
					const pinBtn = event.target.closest('.pf-pin-btn');
					if (pinBtn) {
						event.preventDefault();
						event.stopPropagation();
						const node = pinBtn.closest('.node');
						const aid = node ? parseInt(node.dataset.aid, 10) : 0;
						const player = _party.find(m => m.AID == aid);
						if (!player || player.state !== 0 || _preferences.lock) {
							return;
						}
						if (_detachedMembers[aid]) {
							_detachedMembers[aid]._closedByUser = true;
							_detachedMembers[aid].remove();
						} else {
							detachMember(aid, player, 0, 0);
							Component.saveDetachedMembers();
						}
						return;
					}

					const chatBtn = event.target.closest('.pf-chat-btn');
					if (chatBtn) {
						event.preventDefault();
						event.stopPropagation();
						const node = chatBtn.closest('.node');
						if (node) {
							onSelectionChangeRenewal.call(node, event);
							onRequestPrivateMessage();
						}
						return;
					}

					const moreBtn = event.target.closest('.pf-more-btn');
					if (moreBtn) {
						event.preventDefault();
						event.stopPropagation();
						const node = moreBtn.closest('.node');
						if (node) {
							onRightClickInfoRenewal.call(node, event);
							positionContextMenuNearElement(moreBtn);
						}
						return;
					}

					// Mobile tap support for skill targeting or selecting a row
					const node = event.target.closest('.node');
					if (node) {
						onSelectionChangeRenewal.call(node, event);
						if (SkillTargetSelection && SkillTargetSelection.__active && !_preferences.friend) {
							const aid = parseInt(node.dataset.aid, 10);
							const player = _party.find(m => m.AID == aid);
							if (player && player.state === 0) {
								SkillTargetSelection.intersectEntityId(player.AID);
							}
							SkillTargetSelection.remove();
						}
					}
				});

				content.addEventListener('mouseover', event => {
					const el = event.target.closest('[data-tooltip]');
					if (el) onTooltipShow.call(el, event);
				});

				content.addEventListener('mousemove', event => {
					const el = event.target.closest('[data-tooltip]');
					if (el) onTooltipMove.call(el, event);
				});

				content.addEventListener('mouseout', event => {
					const el = event.target.closest('[data-tooltip]');
					if (el) onTooltipHide.call(el, event);
				});
			} else {
				content.addEventListener('contextmenu', e => {
					const node = e.target.closest('.node');
					if (node) {
						e.preventDefault();
						e.stopImmediatePropagation();
						onRightClickInfoClassic();
					}
				});
				content.addEventListener('mousedown', e => {
					const node = e.target.closest('.node');
					if (node) {
						onSelectionChangeClassic(node);
					}
				});
			}
		}

		this.draggable('.titlebar');

		if (renewalParty) {
			PartyMemberExternal.onDragEnd = function (movedComponent) {
				const pos = {
					left: movedComponent._host.offsetLeft,
					top: movedComponent._host.offsetTop
				};
				const oldPos = movedComponent._lastPos;

				if (oldPos) {
					for (const aid in _detachedMembers) {
						const other = _detachedMembers[aid];
						if (other && other !== movedComponent && other._host) {
							const otherPos = {
								left: other._host.offsetLeft,
								top: other._host.offsetTop
							};
							if (Math.abs(otherPos.left - pos.left) < 5 && Math.abs(otherPos.top - pos.top) < 5) {
								other._host.style.left = `${oldPos.left}px`;
								other._host.style.top = `${oldPos.top}px`;
								Component.saveDetachedMembers();
								return;
							}
						}
					}
				}

				Component.saveDetachedMembers();
			};
		}
	};

	Component.onAppend = function onAppend() {
		const root = _root();

		// Initialize the tab
		_preferences.friend = !_preferences.friend;
		onChangeTab();

		// Lock features
		const lockOn = root.querySelector('.lock.on');
		const lockOff = root.querySelector('.lock.off');

		if (_preferences.lock) {
			if (lockOn) lockOn.style.display = renewalParty ? 'inline-flex' : 'inline-block';
			if (lockOff) lockOff.style.display = 'none';
		} else {
			if (lockOn) lockOn.style.display = 'none';
			if (lockOff) lockOff.style.display = renewalParty ? 'inline-flex' : 'inline-block';
		}

		if (!renewalParty) {
			this.resize(_preferences.width, _preferences.height);
			this._host.style.top = `${Math.min(Math.max(0, _preferences.y), Renderer.height - (this._host.offsetHeight || 0))}px`;
			this._host.style.left = `${Math.min(Math.max(0, _preferences.x), Renderer.width - (this._host.offsetWidth || 0))}px`;
		} else {
			this._host.style.left = `${_preferences.x}px`;
			this._host.style.top = `${_preferences.y}px`;
			clampHostToViewport();
		}

		if (!_preferences.show) {
			this._host.style.display = 'none';
		}

		if (renewalParty) {
			syncRenewalTabs(root);
			for (let i = 0; i < _party.length; i++) {
				restoreDetachedMember(_party[i]);
			}
		}
	};

	Component.clean = function clean() {
		const root = _root();

		_party.length = 0;
		_friends.length = 0;

		if (renewalParty) {
			_skipSaveOnRemove = true;
			for (const aid in _detachedMembers) {
				if (_detachedMembers[aid]) {
					_detachedMembers[aid].remove();
				}
			}
			_detachedMembers = {};
			_savedPositions = null;
		}

		_options.exp_share = 0;
		_options.item_share = 0;
		_options.item_sharing_type = 0;

		const partyName = root.querySelector('.partyname');
		if (partyName) partyName.textContent = '';

		const friendCount = root.querySelector('.friendcount');
		if (friendCount) friendCount.textContent = '0';

		const partyContent = root.querySelector('.content .party');
		if (partyContent) partyContent.innerHTML = '';

		const friendContent = root.querySelector('.content .friend');
		if (friendContent) friendContent.innerHTML = '';

		if (renewalParty) {
			root.querySelectorAll('.inner-count').forEach(el => {
				el.textContent = '0/12';
			});
		}

		_preferences.friend = !_preferences.friend;
		onChangeTab();
	};

	Component.onRemove = function onRemove() {
		_preferences.show = _isVisible();
		if (renewalParty) {
			_preferences.y = parseInt(this._host.style.top, 10) || 120;
			_preferences.x = parseInt(this._host.style.left, 10) || 200;
		} else {
			_preferences.y = parseInt(this._host.style.top, 10);
			_preferences.x = parseInt(this._host.style.left, 10);
		}
		_preferences.save();

		if (renewalParty) {
			if (!_skipSaveOnRemove && Object.keys(_detachedMembers).length > 0) {
				this.saveDetachedMembers();
			}
			_skipSaveOnRemove = false;
			_savedPositions = null;

			const tooltip = document.getElementById('ro-tooltip-party');
			if (tooltip) tooltip.style.display = 'none';
		}
	};

	Component.onShortCut = function onShortCut(key) {
		switch (key.cmd) {
			case 'FRIEND':
				if (_preferences.friend) {
					_toggleWindow();
				} else {
					_preferences.friend = false;
					onChangeTab();
					_showWindow();
				}

				if (_isVisible()) {
					this.focus();
				}
				break;

			case 'PARTY':
				if (!_preferences.friend) {
					_toggleWindow();
				} else {
					_preferences.friend = true;
					onChangeTab();
					_showWindow();
				}

				if (_isVisible()) {
					this.focus();
				}
				break;
		}
	};

	Component.toggle = function toggle() {
		_toggleWindow();
		PartyHelper.remove();
		if (_isVisible()) {
			this.focus();
		}
	};

	Component.onKeyDown = function onKeyDown(event) {
		if ((event.which === KEYS.ESCAPE || event.key === 'Escape') && _isVisible()) {
			this.toggle();
		}
	};

	function renderFriendNodeHTML(friend) {
		const isOnline = friend.State === 0;
		if (renewalParty) {
			return (
				`<div class="node${isOnline ? ' online' : ''}">` +
				`<span class="pf-status-dot"></span>` +
				`<span class="name">${_escapeHTML(friend.Name)}</span>` +
				`<span class="pf-friend-state">${isOnline ? 'Online' : 'Offline'}</span>` +
				`<div class="pf-row-actions">` +
				`<button class="pf-row-btn pf-chat-btn" type="button" title="1:1 Chat">💬</button>` +
				`<button class="pf-row-btn pf-more-btn" type="button" title="Options">⋮</button>` +
				`</div>` +
				`</div>`
			);
		}
		return (
			`<div class="node${isOnline ? ' online' : ''}">` +
			`<span class="name">${_escapeHTML(friend.Name)}</span>` +
			`</div>`
		);
	}

	Component.setFriends = function setFriends(friends) {
		const root = _root();
		const count = friends.length;
		const friendContainer = root.querySelector('.content .friend');

		_friends.length = friends.length;
		if (friendContainer) friendContainer.innerHTML = '';

		for (let i = 0; i < count; i++) {
			_friends[i] = friends[i];
			if (friendContainer) {
				friendContainer.insertAdjacentHTML('beforeend', renderFriendNodeHTML(friends[i]));
			}
		}

		root.querySelectorAll('.friendcount').forEach(el => {
			el.textContent = String(count);
		});
		_index = -1;
		syncRenewalEmptyStates(root);
	};

	Component.updateFriendState = function updateFriendState(index, state) {
		const root = _root();
		const nodes = root.querySelectorAll('.content .friend .node');
		const node = nodes[index];

		_friends[index].State = state;
		const isOnline = !state;

		if (node) {
			node.classList.toggle('online', isOnline);
			const stEl = node.querySelector('.pf-friend-state');
			if (stEl) stEl.textContent = isOnline ? 'Online' : 'Offline';
		}

		if (state) {
			if (node && !renewalParty) node.style.backgroundImage = '';
			if (UIPreferences.li) {
				ChatBox.addText(
					DB.getMessage(1042, '%s has logged out.').replace('%s', _friends[index].Name),
					ChatBox.TYPE.BLUE,
					ChatBox.FILTER.PUBLIC_LOG
				);
			}
			return;
		}

		if (UIPreferences.li) {
			ChatBox.addText(
				DB.getMessage(1041, '%s has logged in.').replace('%s', _friends[index].Name),
				ChatBox.TYPE.BLUE,
				ChatBox.FILTER.PUBLIC_LOG
			);
		}
		if (!renewalParty) {
			Client.loadFile(DB.INTERFACE_PATH + 'basic_interface/grp_online.bmp', function (url) {
				if (node) node.style.backgroundImage = `url(${url})`;
			});
		}
	};

	Component.updateFriend = function updateFriend(idx, friend) {
		const root = _root();

		if (!_friends[idx]) {
			_friends[idx] = {};

			const friendContainer = root.querySelector('.content .friend');
			if (friendContainer) {
				friendContainer.insertAdjacentHTML(
					'beforeend',
					renderFriendNodeHTML({ Name: friend.Name || '', State: friend.State || 0 })
				);
			}

			root.querySelectorAll('.friendcount').forEach(el => {
				el.textContent = String(_friends.length);
			});
		}

		_friends[idx].Name = friend.Name;
		_friends[idx].GID = friend.GID;
		_friends[idx].AID = friend.AID;
		_friends[idx].State = friend.State || 0;

		const nodes = root.querySelectorAll('.content .friend .node');
		const node = nodes[idx];
		if (node) {
			const isOnline = !_friends[idx].State;
			node.classList.toggle('online', isOnline);
			const nameEl = node.querySelector('.name');
			if (nameEl) nameEl.textContent = friend.Name;
			const stEl = node.querySelector('.pf-friend-state');
			if (stEl) stEl.textContent = isOnline ? 'Online' : 'Offline';
		}

		if (!renewalParty) {
			Client.loadFile(DB.INTERFACE_PATH + 'basic_interface/grp_online.bmp', function (url) {
				if (node) node.style.backgroundImage = `url(${url})`;
			});
		}
		syncRenewalEmptyStates(root);
	};

	Component.removeFriend = function removeFriend(index) {
		const root = _root();
		_friends.splice(index, 1);

		const nodes = root.querySelectorAll('.content .friend .node');
		if (nodes[index]) nodes[index].remove();

		root.querySelectorAll('.friendcount').forEach(el => {
			el.textContent = String(_friends.length);
		});

		if (_index === index) {
			_index = -1;
		}
		syncRenewalEmptyStates(root);
	};

	// ─── Party list (layout-specific) ──────────────────────

	if (renewalParty) {
		function updatePartyCounters(root) {
			if (!root) return;
			root.querySelectorAll('.inner-count').forEach(el => {
				el.textContent = `${_party.length}/12`;
			});
			syncRenewalEmptyStates(root);
		}

		Component.refreshPartyList = function refreshPartyList() {
			const root = _root();
			const partyContent = root.querySelector('.content .party');
			if (partyContent) partyContent.innerHTML = '';

			for (let i = 0; i < _party.length; i++) {
				this.renderPartyMember(_party[i]);
			}

			updatePartyCounters(root);
		};

		Component.setParty = function setParty(name, members) {
			const root = _root();

			const partyName = root.querySelector('.partyname');
			if (partyName) partyName.textContent = name ? `· ${name}` : '';
			Session.isPartyLeader = false;

			const createBtn = root.querySelector('.party.create');
			if (createBtn) createBtn.style.display = 'none';

			const leaveBtn = root.querySelector('.party.leave');
			if (leaveBtn) leaveBtn.style.display = '';

			const sortBtn = root.querySelector('.party.sort');
			if (sortBtn) sortBtn.style.display = '';

			const count = members.length;
			const newAIDs = {};

			for (let i = 0; i < count; i++) {
				const member = members[i];
				newAIDs[member.AID] = true;
				Component.addPartyMember(member);
			}

			if (_party.length > 0 && count > 0) {
				for (let i = 0; i < _party.length; i++) {
					if (!newAIDs[_party[i].AID]) {
						const removed = _party.splice(i, 1)[0];
						const nodeEl = root.querySelector(`.content .party .node[data-aid="${removed.AID}"]`);
						if (nodeEl) nodeEl.remove();
						i--;
					}
				}
			}

			updatePartyCounters(root);

			for (const aid in _detachedMembers) {
				let foundInPacket = false;
				for (let i = 0; i < count; i++) {
					if (members[i].AID == aid || String(members[i].AID) === aid) {
						foundInPacket = true;
						break;
					}
				}
				if (!foundInPacket && _detachedMembers[aid]) {
					_detachedMembers[aid].remove();
				}
			}
		};

		Component.addPartyMember = function addPartyMember(player) {
			const root = _root();
			const role = player.role || 0;
			const count = _party.length;
			let i;

			if (player.AID === Session.AID) {
				Session.isPartyLeader = role === 0;
				const addBtn = root.querySelector('.party.add');
				if (addBtn) {
					addBtn.style.display = Session.isPartyLeader ? '' : 'none';
				}
			}

			for (i = 0; i < count; ++i) {
				if (_party[i].AID === player.AID || _party[i].characterName === player.characterName) {
					break;
				}
			}

			let hasChanged = false;

			if (i < count) {
				const old = _party[i];

				if (
					old.baseLevel !== (player.baseLevel !== undefined ? player.baseLevel : old.baseLevel) ||
					old.class_ !== (player.class_ !== undefined ? player.class_ : old.class_) ||
					old.mapName !== (player.mapName !== undefined ? player.mapName : old.mapName) ||
					old.role !== player.role ||
					old.state !== (player.state !== undefined ? player.state : old.state)
				) {
					hasChanged = true;
				}

				Object.assign(_party[i], player);
				player = _party[i];
			} else {
				player = Object.assign({}, player);
				_party.push(player);
				hasChanged = true;
			}

			if (!hasChanged) {
				return;
			}

			updatePartyCounters(root);

			if (_detachedMembers[player.AID]) {
				_detachedMembers[player.AID].setMember(player.AID, player);
			} else {
				restoreDetachedMember(player);
			}

			Component.renderPartyMember(player);
		};

		Component.renderPartyMember = function renderPartyMember(player) {
			const root = _root();
			const role = player.role || player.Role || 0;
			const job = player.class_ || player.job || player.Job || 0;
			const level = player.baseLevel || player.level || player.Level || 0;
			const isDead = !!player.isDead;
			const isOnline = player.state === 0;
			const isMe = player.AID === Session.AID;
			const isDetached = !!_detachedMembers[player.AID];

			const jobName = MonsterTable[job] || 'Unknown';
			const mapDisplay = DB.getMapName(player.mapName);

			const color = MiniMap && MiniMap.getMemberColor ? MiniMap.getMemberColor(player.AID) : '#0284c7';
			player.color = color;

			const nameTooltip = `${player.characterName} (${mapDisplay})`;
			const hasLife = !!(player.life && player.life.display);
			const barVisibility = hasLife ? 'visible' : 'hidden';

			const html =
				`<div class="node${role === 0 ? ' leader' : ''}${isOnline ? ' online' : ''}${isMe ? ' is-me' : ''}${isDead ? ' is-dead' : ''}${isDetached ? ' detached' : ''}"` +
				` data-aid="${player.AID}"` +
				` data-tooltip="${isOnline ? _escapeHTML(nameTooltip) : ''}"` +
				`>` +
				`<div class="job-icon-container" data-tooltip="${_escapeHTML(jobName)}">` +
				`<div class="job-icon"></div>` +
				`<div class="crown"></div>` +
				`</div>` +
				`<div class="info-container">` +
				`<div class="row1">` +
				`<span class="pf-color-dot" style="background:${color};"></span>` +
				`<span class="level">Lv.${level}</span>` +
				`<span class="name">${_escapeHTML(player.characterName)}</span>` +
				`<span class="map">${_escapeHTML(mapDisplay)}</span>` +
				`</div>` +
				`<div class="row2">` +
				`<div class="hp-bar-container" style="visibility:${barVisibility}">` +
				`<canvas class="life" width="90" height="6"></canvas>` +
				`</div>` +
				`<span class="hp" style="visibility:${barVisibility}"></span>` +
				`<span class="pf-online-pill">${isMe ? 'YOU' : isOnline ? 'ON' : 'OFF'}</span>` +
				`</div>` +
				`</div>` +
				`<div class="pf-row-actions">` +
				(isOnline
					? `<button class="pf-row-btn pf-pin-btn${isDetached ? ' is-pinned' : ''}" type="button" title="${isDetached ? 'Unpin Mini Card' : 'Pin Floating Card'}">📌</button>`
					: '') +
				`<button class="pf-row-btn pf-more-btn" type="button" title="Member Options">⋮</button>` +
				`</div>` +
				`</div>`;

			let node = root.querySelector(`.content .party .node[data-aid="${player.AID}"]`);
			if (node) {
				node.outerHTML = html;
				node = root.querySelector(`.content .party .node[data-aid="${player.AID}"]`);
			} else {
				const partyContent = root.querySelector('.content .party');
				if (partyContent) {
					partyContent.insertAdjacentHTML('beforeend', html);
					node = root.querySelector(`.content .party .node[data-aid="${player.AID}"]`);
				}
			}

			if (!node) return;

			Client.loadFile(
				`${DB.INTERFACE_PATH}renewalparty/icon_jobs_${job}${isDead ? '_die' : ''}.bmp`,
				function (url) {
					const jobIcon = node.querySelector('.job-icon');
					if (jobIcon) jobIcon.style.backgroundImage = `url(${url})`;
				}
			);

			if (role === 0) {
				Client.loadFile(DB.INTERFACE_PATH + 'renewalparty/ico_partycrown.bmp', function (url) {
					const crown = node.querySelector('.crown');
					if (crown) crown.style.backgroundImage = `url(${url})`;
				});
			}

			updateCanvasLife(node, hasLife ? player.life.hp : undefined, hasLife ? player.life.hp_max : undefined);
		};

		Component.removePartyMember = function removePartyMember(AID, characterName) {
			const root = _root();

			if (AID === Session.AID) {
				for (const aid in _detachedMembers) {
					if (_detachedMembers[aid]) {
						_detachedMembers[aid].onRemove = function () {
							delete UIManager.components[this.name];
						};
						_detachedMembers[aid].remove();
					}
				}
				_detachedMembers = {};

				_party.length = 0;
				Session.isPartyLeader = false;

				const partyContent = root.querySelector('.content .party');
				if (partyContent) partyContent.innerHTML = '';

				const partyNameEl = root.querySelector('.partyname');
				if (partyNameEl) partyNameEl.textContent = '';

				const createBtn = root.querySelector('.party.create');
				if (createBtn) createBtn.style.display = '';

				const leaveBtn = root.querySelector('.party.leave');
				if (leaveBtn) leaveBtn.style.display = 'none';

				const addBtn = root.querySelector('.party.add');
				if (addBtn) addBtn.style.display = 'none';

				const sortBtn = root.querySelector('.party.sort');
				if (sortBtn) sortBtn.style.display = 'none';

				updatePartyCounters(root);
				ChatBox.addText(DB.getMessage(84), ChatBox.TYPE.BLUE, ChatBox.FILTER.PARTY_SETUP);
				return;
			}

			const count = _party.length;

			for (let i = 0; i < count; ++i) {
				if (_party[i].AID === AID && _party[i].characterName === characterName) {
					_party.splice(i, 1);
					const nodes = root.querySelectorAll('.content .party .node');
					if (nodes[i]) nodes[i].remove();

					updatePartyCounters(root);

					if (_detachedMembers[AID]) {
						_detachedMembers[AID].remove();
					}

					break;
				}
			}
		};

		Component.updateMemberDead = function updateMemberDead(AID, isDead) {
			const count = _party.length;
			let player = null;

			for (let i = 0; i < count; ++i) {
				if (_party[i].AID === AID) {
					_party[i].isDead = isDead;
					player = _party[i];
					this.renderPartyMember(player);
					break;
				}
			}

			if (player && _detachedMembers[AID]) {
				_detachedMembers[AID].setMember(AID, player);
			}
		};

		Component.updateMemberLife = function updateMemberLife(AID, canvas, hp, maxhp) {
			const root = _root();
			const count = _party.length;

			for (let i = 0; i < count; ++i) {
				if (_party[i].AID === AID) {
					if (!_party[i].life) {
						_party[i].life = {};
					}
					_party[i].life.hp = hp;
					_party[i].life.hp_max = maxhp;
					_party[i].life.display = true;

					if (hp === 0 && !_party[i].isDead) {
						_party[i].isDead = true;
						this.renderPartyMember(_party[i]);
					} else if (hp > 0 && _party[i].isDead) {
						_party[i].isDead = false;
						this.renderPartyMember(_party[i]);
					}
					break;
				}
			}

			if (_detachedMembers[AID]) {
				_detachedMembers[AID].updateMemberLife(hp, maxhp);
			}

			const node = root.querySelector(`.content .party .node[data-aid="${AID}"]`);
			if (node) {
				updateCanvasLife(node, hp, maxhp);
			}
		};

		Component.isLocked = function isLocked() {
			return !!_preferences.lock;
		};

		Component.saveDetachedMembers = function () {
			if (!Session.Entity?.display?.name) {
				return;
			}

			const key = `PartyFriends_${Session.Entity.display.name}_Detached`;
			const saved = {};

			for (const aid in _detachedMembers) {
				const ext = _detachedMembers[aid];
				if (ext && ext._host) {
					saved[aid] = { x: ext._host.offsetLeft, y: ext._host.offsetTop };
				}
			}

			localStorage.setItem(key, JSON.stringify(saved));
		};
	} else {
		Component.setParty = function setParty(name, members) {
			const root = _root();

			const partyName = root.querySelector('.partyname');
			if (partyName) partyName.textContent = `(${name})`;

			const partyContent = root.querySelector('.content .party');
			if (partyContent) partyContent.innerHTML = '';

			Session.isPartyLeader = false;

			const createBtn = root.querySelector('.party.create');
			const leaveBtn = root.querySelector('.party.leave');
			if (createBtn) createBtn.style.display = 'none';
			if (leaveBtn) leaveBtn.style.display = 'inline-block';

			const count = members.length;

			_party.length = 0;
			for (let i = 0; i < count; i++) {
				Component.addPartyMember(members[i]);
			}

			_index = -1;
		};

		Component.addPartyMember = function addPartyMember(player) {
			const role = player.role || player.Role || 0;
			const count = _party.length;
			const root = _root();
			let node;

			if (player.AID === Session.AID) {
				Session.isPartyLeader = role === 0;
				const addBtn = root.querySelector('.party.add');
				if (addBtn) {
					addBtn.style.display = Session.isPartyLeader ? 'inline-block' : 'none';
				}
			}

			const nodes = root.querySelectorAll('.content .party .node');
			for (let i = 0; i < count; ++i) {
				if (_party[i].AID === player.AID && _party[i].characterName === player.characterName) {
					node = nodes[i];
					break;
				}
			}

			if (node) {
				node.classList.remove('leader', 'online');

				if (role === 0) {
					node.classList.add('leader');
				}
				if (player.state === 0) {
					node.classList.add('online');
				}

				node.style.backgroundImage = '';
				const nameEl = node.querySelector('.name');
				if (nameEl) nameEl.textContent = player.characterName;
				const mapEl = node.querySelector('.map');
				if (mapEl) mapEl.textContent = `(${DB.getMapName(player.mapName)})`;
			} else {
				player = Object.assign({}, player);

				_party.push(player);
				const partyContent = root.querySelector('.content .party');
				if (partyContent) {
					const div = document.createElement('div');
					div.className = `node${role === 0 ? ' leader' : ''}${player.state === 0 ? ' online' : ''}`;
					div.innerHTML =
						`<span class="name">${_escapeHTML(player.characterName)}</span>` +
						`<span class="map">(${_escapeHTML(DB.getMapName(player.mapName))})</span>` +
						'<canvas class="life" width="60" height="5"></canvas> <span class="hp"></span>';
					partyContent.appendChild(div);
					node = div;
				}
			}

			if (!node) return;

			const hpEl = node.querySelector('.hp');
			if (hpEl) hpEl.textContent = '';

			const canvas = node.querySelector('canvas');
			if (canvas) {
				const ctx = canvas.getContext('2d');
				ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);

				if (player.life && player.life.display) {
					ctx.drawImage(player.life.canvas, 0, 0, 60, 5, 0, 0, 60, 5);
					if (hpEl) hpEl.textContent = `${player.life.hp}/${player.life.hp_max}`;
				}
			}

			const texture =
				role === 0 && player.state === 0 ? 'grp_leader.bmp' : player.state === 0 ? 'grp_online.bmp' : '';
			if (texture) {
				Client.loadFile(DB.INTERFACE_PATH + 'basic_interface/' + texture, function (url) {
					if (node) node.style.backgroundImage = `url(${url})`;
				});
			}
		};

		Component.removePartyMember = function removePartyMember(AID, characterName) {
			const root = _root();

			if (AID === Session.AID) {
				_party.length = 0;

				const partyContent = root.querySelector('.content .party');
				if (partyContent) partyContent.innerHTML = '';

				const partyName = root.querySelector('.partyname');
				if (partyName) partyName.textContent = '';

				const createBtn = root.querySelector('.party.create');
				if (createBtn) createBtn.style.display = 'inline-block';

				const leaveBtn = root.querySelector('.party.leave');
				const addBtn = root.querySelector('.party.add');
				if (leaveBtn) leaveBtn.style.display = 'none';
				if (addBtn) addBtn.style.display = 'none';

				ChatBox.addText(DB.getMessage(84), ChatBox.TYPE.BLUE, ChatBox.FILTER.PARTY_SETUP);
				return;
			}

			const count = _party.length;
			const nodes = root.querySelectorAll('.content .party .node');

			for (let i = 0; i < count; ++i) {
				if (_party[i].AID === AID && _party[i].characterName === characterName) {
					_party.splice(i, 1);
					if (nodes[i]) nodes[i].remove();
					break;
				}
			}
		};

		Component.updateMemberLife = function updateMemberLife(AID, canvas, hp, maxhp) {
			const count = _party.length;
			const root = _root();
			const nodes = root.querySelectorAll('.content .party .node');

			for (let i = 0; i < count; ++i) {
				if (_party[i].AID === AID && _party[i].state === 0) {
					const node = nodes[i];
					if (!node) break;
					const cvs = node.querySelector('canvas');
					if (cvs) {
						const ctx = cvs.getContext('2d');
						ctx.drawImage(canvas, 0, 0, 60, 5, 0, 0, 60, 5);
					}
					const hpEl = node.querySelector('.hp');
					if (hpEl) hpEl.textContent = `${hp}/${maxhp}`;
					break;
				}
			}
		};
	}

	Component.resize = function resize(width, height) {
		if (renewalParty) {
			return;
		}
		const root = _root();
		width = Math.min(Math.max(width, 12), 13);
		height = Math.min(Math.max(height, 6), 12);

		_preferences.width = width;
		_preferences.height = height;
		_preferences.save();

		const content = root.querySelector('.content');
		if (content) {
			content.style.width = `${width * 20}px`;
			content.style.height = `${height * 20}px`;
		}
	};

	Component.setOptions = function setOptions(exp_share, item_share, item_sharing_type) {
		if (exp_share !== undefined) {
			_options.exp_share = exp_share;
		}
		if (item_share !== undefined) {
			_options.item_share = item_share;
		}
		if (item_sharing_type !== undefined) {
			_options.item_sharing_type = item_sharing_type;
		}
	};

	Component.isGroupMember = function isGroupMember(characterName) {
		const count = _party.length;
		for (let i = 0; i < count; ++i) {
			if (_party[i].characterName === characterName) {
				return true;
			}
		}
		return false;
	};

	// ─── Renewal-only detached member helpers ──────────────

	function onMemberMouseDown(event) {
		if (event.which === 1) {
			event.stopPropagation();
		} else {
			return;
		}

		const node = this;
		const AID = parseInt(node.dataset.aid, 10);

		event.preventDefault();
		onSelectionChangeRenewal.call(node, event);

		const player = _party.find(member => member.AID == AID);
		if (!player) {
			return;
		}

		if (SkillTargetSelection && SkillTargetSelection.__active && !_preferences.friend) {
			if (player.state === 0) {
				SkillTargetSelection.intersectEntityId(player.AID);
			}
			SkillTargetSelection.remove();
			event.preventDefault();
			event.stopImmediatePropagation();
			return;
		}

		if (_detachedMembers[AID] || player.state !== 0 || _preferences.lock) {
			return;
		}

		const startX = event.pageX;
		const startY = event.pageY;
		let isDragging = false;
		const threshold = 6;
		let ghostWrapper = null;
		let ghostInner = null;

		const nodeRect = node.getBoundingClientRect();

		function onMouseMove(moveEvent) {
			if (!isDragging) {
				if (Math.abs(moveEvent.pageX - startX) > threshold || Math.abs(moveEvent.pageY - startY) > threshold) {
					isDragging = true;

					if (ContextMenu) {
						ContextMenu.remove();
					}

					ghostWrapper = document.createElement('div');
					ghostWrapper.className = 'drag-shield';
					ghostWrapper.style.cssText =
						'position:fixed; top:0; left:0; right:0; bottom:0; z-index:10000; background:transparent; cursor:grabbing;';

					ghostInner = document.createElement('div');
					ghostInner.style.cssText =
						'position:absolute; pointer-events:none; opacity:0.85; padding:6px 10px; border-radius:9px; background:rgba(15,23,42,0.92); border:1px solid #e5c365; color:#fef3c7; font:700 11px Inter,Segoe UI,sans-serif; box-shadow:0 8px 20px rgba(0,0,0,0.5);';
					ghostInner.textContent = `📌 ${player.characterName}`;

					ghostWrapper.appendChild(ghostInner);
					document.body.appendChild(ghostWrapper);
				}
			}

			if (isDragging && ghostInner) {
				ghostInner.style.left = `${moveEvent.clientX - (startX - nodeRect.left)}px`;
				ghostInner.style.top = `${moveEvent.clientY - (startY - nodeRect.top)}px`;
				moveEvent.preventDefault();
			}
		}

		function onMouseUp(upEvent) {
			window.removeEventListener('mousemove', onMouseMove);
			window.removeEventListener('mouseup', onMouseUp);

			if (ghostWrapper) {
				ghostWrapper.remove();
				ghostWrapper = null;
				ghostInner = null;
			}

			if (isDragging) {
				upEvent.stopImmediatePropagation();

				const hostEl = Component._host;
				const rect = hostEl.getBoundingClientRect();
				const x = upEvent.pageX;
				const y = upEvent.pageY;

				if (
					x < rect.left - 10 ||
					x > rect.left + rect.width + 10 ||
					y < rect.top - 10 ||
					y > rect.top + rect.height + 10
				) {
					detachMember(AID, player, x, y);
					Component.saveDetachedMembers();
				}
			}
		}

		window.addEventListener('mousemove', onMouseMove);
		window.addEventListener('mouseup', onMouseUp);
	}

	function getNextAvailableSlot() {
		const startX = 10;
		const startY = 110;
		const stepY = 52;
		let currentY = startY;

		let found = true;
		while (found) {
			found = false;
			for (const aid in _detachedMembers) {
				const ext = _detachedMembers[aid];
				if (ext && ext._host) {
					const posLeft = ext._host.offsetLeft;
					const posTop = ext._host.offsetTop;
					if (Math.abs(posLeft - startX) < 10 && Math.abs(posTop - currentY) < 10) {
						currentY += stepY;
						found = true;
						break;
					}
				}
			}
		}

		return { x: startX, y: currentY };
	}

	function sortDetachedMembers() {
		const startX = 10;
		const startY = 110;
		const stepY = 52;
		let currentY = startY;

		for (let i = 0, count = _party.length; i < count; i++) {
			const player = _party[i];
			const external = _detachedMembers[player.AID];

			if (external && external._host) {
				external._host.style.left = `${startX}px`;
				external._host.style.top = `${currentY}px`;
				currentY += stepY;
			}
		}

		Component.saveDetachedMembers();
	}

	function detachMember(AID, player, x, y, restorePos) {
		if (_detachedMembers[AID]) {
			return;
		}

		const external = PartyMemberExternal.clone(`PartyMemberExternal_${AID}`, true);
		external.name = `PartyMemberExternal_${AID}`;
		UIManager.addComponent(external);

		external.onRemove = function () {
			delete _detachedMembers[AID];
			delete UIManager.components[external.name];
			const tooltip = document.getElementById('ro-tooltip-party');
			if (tooltip) tooltip.style.display = 'none';
			Component.refreshPartyList();

			if (external._closedByUser) {
				Component.saveDetachedMembers();
			}
		};

		external.setMember(AID, player);
		external.append();

		let initX;
		let initY;

		if (restorePos) {
			initX = restorePos.x;
			initY = restorePos.y;
		} else {
			const slot = getNextAvailableSlot();
			initX = slot.x;
			initY = slot.y;
		}

		const viewW = Renderer.width || window.innerWidth;
		const viewH = Renderer.height || window.innerHeight;
		external._host.style.left = `${Math.min(Math.max(4, initX), Math.max(4, viewW - 180))}px`;
		external._host.style.top = `${Math.min(Math.max(4, initY), Math.max(4, viewH - 54))}px`;

		_detachedMembers[AID] = external;
		Component.refreshPartyList();
	}

	function restoreDetachedMember(player) {
		if (_detachedMembers[player.AID] || !Session.Entity?.display?.name) {
			return;
		}

		if (_savedPositions === null) {
			const key = `PartyFriends_${Session.Entity.display.name}_Detached`;
			const savedStr = localStorage.getItem(key);
			_savedPositions = {};
			try {
				if (savedStr) {
					_savedPositions = JSON.parse(savedStr);
				}
			} catch (e) {
				console.error('[PartyFriendsV1] Failed to parse saved detached members:', e);
			}
		}

		const entry = _savedPositions[player.AID] || _savedPositions[String(player.AID)];
		if (entry) {
			detachMember(player.AID, player, null, null, entry);
		}
	}

	function updateCanvasLife(node, hp, maxhp) {
		const hasLife = hp !== undefined && maxhp !== undefined && maxhp > 0;
		const lifeRatio = hasLife ? Math.max(0, Math.min(1, hp / maxhp)) : 0;
		const barVisibility = hasLife ? 'visible' : 'hidden';

		const hpBarContainer = node.querySelector('.hp-bar-container');
		if (hpBarContainer) hpBarContainer.style.visibility = barVisibility;

		const hpEl = node.querySelector('.hp');
		if (hpEl) hpEl.style.visibility = barVisibility;

		if (hasLife) {
			const canvas = node.querySelector('canvas');
			if (canvas) {
				const ctx = canvas.getContext('2d');
				const w = canvas.width || 90;
				const h = canvas.height || 6;
				const fillW = Math.floor(lifeRatio * w);
				ctx.clearRect(0, 0, w, h);
				ctx.fillStyle = lifeRatio <= 0.25 ? '#ef4444' : lifeRatio <= 0.5 ? '#f59e0b' : '#22c55e';
				ctx.fillRect(0, 0, fillW, h);
			}
			if (hpEl) hpEl.textContent = `${hp}/${maxhp}`;
		} else {
			if (hpEl) hpEl.textContent = '';
		}
	}

	function onTooltipShow(event) {
		if (event.__tooltipHandled) return;
		event.__tooltipHandled = true;

		const text = this.getAttribute('data-tooltip');
		if (text) {
			let tooltip = document.getElementById('ro-tooltip-party');
			if (!tooltip) {
				tooltip = document.createElement('div');
				tooltip.id = 'ro-tooltip-party';
				tooltip.className = 'ro-tooltip';
				tooltip.style.cssText =
					'display:none;position:fixed;background:rgba(255,255,255,0.97);border:1.5px solid #38bdf8;color:#082f49;padding:4px 8px;white-space:nowrap;z-index:20000;border-radius:6px;pointer-events:none;line-height:1.25;font:600 11px Inter,Segoe UI,sans-serif;box-shadow:0 6px 16px rgba(0,0,0,0.5);';
				document.body.appendChild(tooltip);
			}
			tooltip.textContent = text;
			tooltip.style.display = 'block';
		}
	}

	function onTooltipMove(event) {
		if (event.__tooltipMoved) return;
		event.__tooltipMoved = true;

		const tooltip = document.getElementById('ro-tooltip-party');
		if (tooltip && tooltip.style.display === 'block') {
			tooltip.style.top = `${event.clientY + 15}px`;
			tooltip.style.left = `${event.clientX + 10}px`;
		}
	}

	function onTooltipHide(event) {
		if (event.__tooltipHidden) return;
		event.__tooltipHidden = true;

		const tooltip = document.getElementById('ro-tooltip-party');
		if (tooltip) tooltip.style.display = 'none';
	}

	// ─── Shared interaction handlers ───────────────────────

	function onResize() {
		const host = Component._host;
		const top = host.offsetTop;
		const left = host.offsetLeft;
		let lastWidth = 0;
		let lastHeight = 0;

		function resizing() {
			const extraX = -20;
			const extraY = 25 + 21;

			let w = Math.floor((Mouse.screen.x - left - extraX) / 20);
			let h = Math.floor((Mouse.screen.y - top - extraY) / 20);

			w = Math.min(Math.max(w, 12), 13);
			h = Math.min(Math.max(h, 6), 12);

			if (w === lastWidth && h === lastHeight) {
				return;
			}

			Component.resize(w, h);
			lastWidth = w;
			lastHeight = h;
		}

		const _Interval = setInterval(resizing, 30);

		const onMouseUp = event => {
			if (event.which === 1) {
				clearInterval(_Interval);
				window.removeEventListener('mouseup', onMouseUp);
			}
		};
		window.addEventListener('mouseup', onMouseUp);
	}

	function onClose() {
		Component._host.style.display = 'none';
		PartyHelper.remove();
	}

	function onToggleLock() {
		const root = _root();
		_preferences.lock = !_preferences.lock;
		_preferences.save();

		const lockOn = root.querySelector('.lock.on');
		const lockOff = root.querySelector('.lock.off');

		if (_preferences.lock) {
			if (lockOn) lockOn.style.display = renewalParty ? 'inline-flex' : 'inline-block';
			if (lockOff) lockOff.style.display = 'none';
		} else {
			if (lockOn) lockOn.style.display = 'none';
			if (lockOff) lockOff.style.display = renewalParty ? 'inline-flex' : 'inline-block';
		}
	}

	function onChangeTab() {
		const root = _root();

		_preferences.friend = !_preferences.friend;
		_preferences.save();

		const friendEls = root.querySelectorAll('.friend');
		const partyEls = root.querySelectorAll('.party');

		if (_preferences.friend) {
			friendEls.forEach(el => {
				el.style.display = '';
			});
			partyEls.forEach(el => {
				el.style.display = 'none';
			});
		} else {
			friendEls.forEach(el => {
				el.style.display = 'none';
			});
			partyEls.forEach(el => {
				el.style.display = '';
			});

			if (Session.hasParty) {
				const createBtn = root.querySelector('.party.create');
				if (createBtn) createBtn.style.display = 'none';

				if (renewalParty) {
					const sortBtn = root.querySelector('.party.sort');
					if (sortBtn) sortBtn.style.display = '';
				}

				if (!Session.isPartyLeader) {
					const addBtn = root.querySelector('.party.add');
					if (addBtn) addBtn.style.display = 'none';
				}
			} else {
				const addBtn = root.querySelector('.party.add');
				const leaveBtn = root.querySelector('.party.leave');
				if (addBtn) addBtn.style.display = 'none';
				if (leaveBtn) leaveBtn.style.display = 'none';

				if (renewalParty) {
					const sortBtn = root.querySelector('.party.sort');
					if (sortBtn) sortBtn.style.display = 'none';
				}
			}
		}

		root.querySelectorAll('.node').forEach(n => n.classList.remove('selection'));
		_index = -1;
		syncRenewalTabs(root);
	}

	function onRequestRemoveSelection() {
		if (
			_index < 0 ||
			_preferences.lock ||
			(_preferences.friend && !_friends[_index]) ||
			(!_preferences.friend && !_party[_index])
		) {
			return;
		}

		const text = _preferences.friend ? DB.getMessage(356) : DB.getMessage(363);

		UIManager.showPromptBox(text, 'ok', 'cancel', () => {
			if (_preferences.friend) {
				Component.onRemoveFriend(_index);
			} else {
				Component.onExpelMember(_party[_index].AID, _party[_index].characterName);
			}
		});
	}

	function onRequestPrivateMessage() {
		if (_index < 0 || _preferences.lock) {
			return;
		}

		const name = _preferences.friend ? _friends[_index]?.Name : _party[_index]?.characterName;
		if (!name) {
			return;
		}

		if (renewalParty || PACKETVER.value >= 20090617) {
			WhisperBox.show(name);
			return;
		}

		const chatRoot = ChatBox._shadow || ChatBox._host;
		if (chatRoot) {
			const usernameInput = chatRoot.querySelector('.username');
			if (usernameInput) usernameInput.value = name;
			const messageInput = chatRoot.querySelector('.message');
			if (messageInput) messageInput.focus();
		}
	}

	Component.onOpenChat1to1 = function onOpenChat1to1(name) {
		if (renewalParty || PACKETVER.value >= 20090617) {
			WhisperBox.show(name);
			return;
		}

		const chatRoot = ChatBox._shadow || ChatBox._host;
		if (chatRoot) {
			const usernameInput = chatRoot.querySelector('.username');
			if (usernameInput) usernameInput.value = name;
			const messageInput = chatRoot.querySelector('.message');
			if (messageInput) messageInput.focus();
		}
	};

	function onRightClickInfoClassic() {
		if (_preferences.lock) {
			return;
		}

		ContextMenu.remove();
		ContextMenu.append();

		if (_preferences.friend) {
			ContextMenu.addElement(DB.getMessage(360), onRequestPrivateMessage);

			if (_friends[_index].GID !== Session.GID) {
				ContextMenu.addElement(DB.getMessage(351), onRequestRemoveSelection);
			}
		} else {
			ContextMenu.addElement(DB.getMessage(129), onRequestInformation);

			if (_party[_index].GID === Session.GID) {
				ContextMenu.addElement(DB.getMessage(2055), onRequestLeaveParty);
			} else {
				ContextMenu.addElement(DB.getMessage(360), onRequestPrivateMessage);

				if (Session.isPartyLeader) {
					ContextMenu.addElement(DB.getMessage(97), onRequestRemoveSelection);
					ContextMenu.addElement(DB.getMessage(1532), onRequestPartyDelegation);
				}
			}
		}
	}

	function onRequestInformation() {
		if (_preferences.lock) {
			return;
		}
		UIManager.showMessageBox(DB.getMessage(191), 'ok');
	}

	function onRightClickInfoRenewal(event) {
		if (event) {
			event.stopImmediatePropagation();
			event.preventDefault();
		}

		if (Camera && Camera.rotate) {
			Camera.rotate(false);
		}

		if (_preferences.lock) {
			return;
		}

		onSelectionChangeRenewal.call(this, event);

		if (_index < 0) {
			return;
		}

		ContextMenu.remove();
		ContextMenu.append();

		if (_preferences.friend) {
			const friend = _friends[_index];
			if (!friend) {
				return;
			}

			ContextMenu.addElement(DB.getMessage(98), onOpenMailCreationWindow);
			ContextMenu.addElement(DB.getMessage(360), onRequestPrivateMessage);
			if (friend.GID !== Session.GID) {
				ContextMenu.addElement(DB.getMessage(351), onRequestRemoveSelection);
			}
		} else {
			const player = _party[_index];
			if (!player) {
				return;
			}

			const isMe = player.AID === Session.AID;
			const isLeader = Session.isPartyLeader;
			const isOnline = player.state === 0;

			ContextMenu.addElement(DB.getMessage(98), onOpenMailCreationWindow);

			if (isMe) {
				ContextMenu.addElement(DB.getMessage(2055), onRequestLeaveParty);
			} else {
				ContextMenu.addElement(DB.getMessage(360), onRequestPrivateMessage);

				if (isLeader) {
					ContextMenu.addElement(DB.getMessage(97), onRequestRemoveSelection);
					ContextMenu.addElement(DB.getMessage(1532), onRequestPartyDelegation);
				}
			}

			if (isOnline) {
				if (!_detachedMembers[player.AID]) {
					ContextMenu.addElement(DB.getMessage(3101), () => {
						detachMember(player.AID, player, Mouse.screen.x, Mouse.screen.y);
						Component.saveDetachedMembers();
					});
				} else {
					ContextMenu.addElement(DB.getMessage(3102), () => {
						if (_detachedMembers[player.AID]) {
							_detachedMembers[player.AID]._closedByUser = true;
							_detachedMembers[player.AID].remove();
						}
					});
				}
			}
		}
	}

	function onRequestLeaveParty() {
		if (_preferences.lock) {
			return;
		}

		UIManager.showPromptBox(DB.getMessage(357), 'ok', 'cancel', () => {
			Component.onRequestLeave();
		});
	}

	function onRequestPartyDelegation() {
		if (_preferences.lock) {
			return;
		}

		UIManager.showPromptBox(DB.getMessage(1532), 'ok', 'cancel', () => {
			Component.onRequestChangeLeader(_party[_index].AID);
		});
	}

	function onSelectionChangeClassic(nodeEl) {
		const root = _root();
		root.querySelectorAll('.content .name').forEach(el => el.classList.remove('selection'));

		const nameEl = nodeEl.querySelector('.name');
		if (nameEl) nameEl.classList.add('selection');

		const parent = nodeEl.parentNode;
		const siblings = parent.querySelectorAll('.node');
		_index = Array.prototype.indexOf.call(siblings, nodeEl);

		if (SkillTargetSelection.intersectEntityId) {
			const entityId = _preferences.friend ? _friends[_index].AID : _party[_index].AID;
			SkillTargetSelection.intersectEntityId(entityId);
		}
	}

	function onSelectionChangeRenewal() {
		const root = _root();
		root.querySelectorAll('.node').forEach(el => el.classList.remove('selection'));

		const node = this;
		node.classList.add('selection');

		const AID = parseInt(node.dataset.aid, 10);
		_index = -1;

		if (_preferences.friend) {
			const nodes = Array.from(node.parentNode.querySelectorAll('.node'));
			_index = nodes.indexOf(node);
		} else {
			const player = _party.find(member => member.AID == AID);
			_index = _party.indexOf(player);
		}
	}

	Component.onRequestPartyCreation = function onRequestPartyCreation() {};
	Component.onRequestAddingMember = function onRequestAddingMember() {};
	Component.onRequestLeave = function onRequestLeave() {};
	Component.onRequestChangeLeader = function onRequestChangeLeader() {};
	Component.onExpelMember = function onExpelMember() {};
	Component.onRemoveFriend = function onRemoveFriend() {};
	Component.onRequestSettingUpdate = function onRequestSettingUpdate() {};

	function onOpenPartyOptionWindow() {
		if (renewalParty) {
			if (_preferences.friend) {
				if (PartyHelper.__active && PartyHelper.getType() === PartyHelper.Type.FRIEND_SETUP) {
					PartyHelper.remove();
					return;
				}

				const whisperPrefs = WhisperBox.preferences;

				PartyHelper.append();
				PartyHelper.setType(PartyHelper.Type.FRIEND_SETUP);
				PartyHelper.setFriendOptions(whisperPrefs);
				return;
			}

			if (PartyHelper.__active && PartyHelper.getType() === PartyHelper.Type.SETUP) {
				PartyHelper.remove();
				return;
			}

			PartyHelper.append();
			PartyHelper.setType(PartyHelper.Type.SETUP);
			PartyHelper.setOptions(_options, Session.isPartyLeader);
			return;
		}

		if (_preferences.lock) {
			return;
		}

		const type =
			_preferences.friend && PACKETVER.value >= 20090617 ? PartyHelper.Type.FRIEND_SETUP : PartyHelper.Type.SETUP;
		if (PartyHelper.__active && PartyHelper.getType() === type) {
			PartyHelper.remove();
			return;
		}
		PartyHelper.append();
		if (type === PartyHelper.Type.FRIEND_SETUP) {
			const whisperPrefs = WhisperBox.preferences;
			PartyHelper.setType(PartyHelper.Type.FRIEND_SETUP);
			PartyHelper.setFriendOptions(whisperPrefs);
		} else {
			PartyHelper.setType(PartyHelper.Type.SETUP);
			PartyHelper.setOptions(_options, Session.isPartyLeader);
		}
	}

	function onOpenPartyInviteWindow() {
		if (!renewalParty && _preferences.lock) {
			return;
		}
		if (PartyHelper.__active && PartyHelper.getType() === PartyHelper.Type.INVITE) {
			PartyHelper.remove();
			return;
		}

		PartyHelper.append();
		PartyHelper.setType(PartyHelper.Type.INVITE);
	}

	function onOpenPartyCreationWindow() {
		if (!renewalParty && _preferences.lock) {
			return;
		}
		if (PartyHelper.__active && PartyHelper.getType() === PartyHelper.Type.CREATE) {
			PartyHelper.remove();
			return;
		}

		PartyHelper.append();
		PartyHelper.setType(PartyHelper.Type.CREATE);
	}

	function onOpenMailCreationWindow() {
		if (_preferences.lock) {
			return;
		}

		let recipient = '';
		if (_preferences.friend && _friends[_index]) {
			recipient = _friends[_index].Name;
		} else if (!_preferences.friend && _party[_index]) {
			recipient = _party[_index].characterName;
		}

		if (renewalParty) {
			if (recipient) {
				Rodex.requestOpenWriteRodex(recipient);
			}
		} else {
			if (recipient) {
				Mail.replyNewMailFriends(recipient);
			} else {
				Mail.append();
			}
		}
	}

	Component.mouseMode = GUIComponent.MouseMode.STOP;

	return UIManager.addComponent(Component);
}