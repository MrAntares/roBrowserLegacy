/**
 * UI/Components/PartyFriends/PartyMemberExternal/PartyMemberExternal.js
 *
 * Floating mini-window for a single party member (Desktop + Mobile Touch).
 */

import Client from 'Core/Client.js';
import DB from 'DB/DBManager.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import htmlText from './PartyMemberExternal.html?raw';
import cssText from './PartyMemberExternal.css?raw';
import ContextMenu from 'UI/Components/ContextMenu/ContextMenu.js';
import SkillTargetSelection from 'UI/Components/SkillTargetSelection/SkillTargetSelection.js';
import PartyFriendsV1 from 'UI/Components/PartyFriends/PartyFriendsV1/PartyFriendsV1.js';
import Camera from 'Renderer/Camera.js';
import Rodex from 'UI/Components/Rodex/Rodex.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import Session from 'Engine/SessionStorage.js';
import WhisperBox from 'UI/Components/WhisperBox/WhisperBox.js';
import PartyFriends from 'UI/Components/PartyFriends/PartyFriends.js';

const PartyMemberExternal = new GUIComponent('PartyMemberExternal', cssText);

function _root(comp) {
	return comp._shadow || comp._host;
}

PartyMemberExternal.render = () => htmlText;

PartyMemberExternal.init = function init() {
	const self = this;
	const root = _root(this);
	const card = root.querySelector('#PartyMemberExternal');

	// One-tap unpin/close button
	const closeBtn = root.querySelector('.close-mini');
	if (closeBtn) {
		const onCloseMini = event => {
			event.preventDefault();
			event.stopPropagation();
			self._closedByUser = true;
			self.remove();
		};
		closeBtn.addEventListener('mousedown', e => e.stopPropagation());
		closeBtn.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
		closeBtn.addEventListener('click', onCloseMini);
	}

	root.addEventListener('mousedown', event => {
		if (event.target.closest('.close-mini')) {
			return;
		}
		self._lastPos = {
			top: self._host.offsetTop,
			left: self._host.offsetLeft
		};
		event.preventDefault();
		event.stopPropagation();

		if (ContextMenu) {
			ContextMenu.remove();
		}

		if (SkillTargetSelection && SkillTargetSelection.__active) {
			if (event.which === 1 && self._player && self._player.state === 0) {
				SkillTargetSelection.intersectEntityId(self._aid);
			}
			SkillTargetSelection.remove();
			event.stopImmediatePropagation();
			return;
		}

		if (PartyFriendsV1 && PartyFriendsV1.isLocked && PartyFriendsV1.isLocked()) {
			event.stopImmediatePropagation();
		}
	});

	// Mobile touch drag + tap-to-target skill casting
	if (card) {
		let touchDragging = false;
		let touchMoved = false;
		let startX = 0;
		let startY = 0;
		let origLeft = 0;
		let origTop = 0;

		card.addEventListener('wheel', e => e.stopPropagation(), { passive: true });

		card.addEventListener(
			'touchstart',
			event => {
				event.stopPropagation();
				if (event.target.closest('.close-mini')) {
					return;
				}
				if (SkillTargetSelection && SkillTargetSelection.__active) {
					if (self._player && self._player.state === 0) {
						SkillTargetSelection.intersectEntityId(self._aid);
					}
					SkillTargetSelection.remove();
					if (event.cancelable) event.preventDefault();
					return;
				}
				if (PartyFriendsV1 && PartyFriendsV1.isLocked && PartyFriendsV1.isLocked()) {
					return;
				}
				const pt = event.touches && event.touches[0];
				if (!pt || !self._host) return;

				const rect = self._host.getBoundingClientRect();
				self._lastPos = { top: self._host.offsetTop, left: self._host.offsetLeft };
				touchDragging = true;
				touchMoved = false;
				startX = pt.clientX;
				startY = pt.clientY;
				origLeft = rect.left;
				origTop = rect.top;
			},
			{ passive: false }
		);

		card.addEventListener(
			'touchmove',
			event => {
				event.stopPropagation();
				if (!touchDragging || !self._host) return;
				const pt = event.touches && event.touches[0];
				if (!pt) return;

				const dx = pt.clientX - startX;
				const dy = pt.clientY - startY;
				if (!touchMoved && Math.hypot(dx, dy) < 6) return;
				touchMoved = true;
				if (event.cancelable) event.preventDefault();

				const rect = self._host.getBoundingClientRect();
				const viewW = Renderer.width || window.innerWidth;
				const viewH = Renderer.height || window.innerHeight;
				const nextX = Math.min(Math.max(4, origLeft + dx), Math.max(4, viewW - rect.width - 4));
				const nextY = Math.min(Math.max(4, origTop + dy), Math.max(4, viewH - rect.height - 4));
				self._host.style.left = `${Math.round(nextX)}px`;
				self._host.style.top = `${Math.round(nextY)}px`;
			},
			{ passive: false }
		);

		const finishTouch = event => {
			event.stopPropagation();
			if (!touchDragging) return;
			touchDragging = false;
			if (touchMoved && PartyMemberExternal.onDragEnd) {
				PartyMemberExternal.onDragEnd(self);
			}
		};

		card.addEventListener('touchend', finishTouch, { passive: true });
		card.addEventListener('touchcancel', finishTouch, { passive: true });
	}

	// Right-click context menu
	root.addEventListener('contextmenu', event => {
		event.preventDefault();
		event.stopImmediatePropagation();

		if (Camera && Camera.rotate) {
			Camera.rotate(false);
		}

		if (PartyFriendsV1 && PartyFriendsV1.isLocked && PartyFriendsV1.isLocked()) {
			return;
		}

		if (!ContextMenu) {
			return;
		}

		ContextMenu.remove();
		ContextMenu.append();

		ContextMenu.addElement(DB.getMessage(98), () => {
			if (!self._player) return;
			if (Rodex) {
				Rodex.requestOpenWriteRodex(self._player.characterName);
			}
		});

		const isMe = self._player && Session && self._player.AID === Session.AID;

		if (isMe) {
			ContextMenu.addElement(DB.getMessage(2055), () => {
				UIManager.showPromptBox(DB.getMessage(357), 'ok', 'cancel', () => {
					const pf =
						(PartyFriends && typeof PartyFriends.getUI === 'function' ? PartyFriends.getUI() : PartyFriends) ||
						PartyFriendsV1;
					if (pf && pf.onRequestLeave) {
						pf.onRequestLeave();
					}
				});
			});
		} else {
			ContextMenu.addElement(DB.getMessage(360), () => {
				if (!self._player) return;
				if (WhisperBox) {
					WhisperBox.show(self._player.characterName);
				} else if (ChatBox) {
					const chatRoot = ChatBox._shadow || ChatBox._host;
					if (chatRoot) {
						const usernameInput = chatRoot.querySelector('.username');
						if (usernameInput) usernameInput.value = self._player.characterName;
						const messageInput = chatRoot.querySelector('.message');
						if (messageInput) messageInput.focus();
					}
				}
			});
		}

		ContextMenu.addElement('Remove small party window', () => {
			self._closedByUser = true;
			self.remove();
		});
	});

	this.gridSnap = {
		width: 186,
		height: 52,
		padX: 10,
		padY: 6
	};
	this.snapDuration = 80;
	this.draggable();

	this.onDragEnd = function () {
		if (PartyMemberExternal.onDragEnd) {
			PartyMemberExternal.onDragEnd(this);
		}
	};

	const hostEl = this._host;
	hostEl.addEventListener('mouseenter', onTooltipShow);
	hostEl.addEventListener('mousemove', onTooltipMove);
	hostEl.addEventListener('mouseleave', onTooltipHide);
};

PartyMemberExternal.onAppend = function onAppend() {
	if (this._player) {
		this.update(this._player);
	}
};

PartyMemberExternal.setMember = function setMember(AID, player) {
	this._aid = AID;
	this._player = player;
	if (this.__active) {
		this.update(player);
	}
};

PartyMemberExternal.update = function update(player) {
	const root = _root(this);
	if (!root) return;

	const level = player.baseLevel || player.level || player.Level || 0;
	const jobID = player.class_ || player.job || player.Job || 0;
	const state = player.state || 0;
	const role = player.role || 0;

	const isOnline = state === 0;
	const isLeader = role === 0;

	const nameEl = root.querySelector('.name');
	if (nameEl) nameEl.textContent = player.characterName;

	const levelEl = root.querySelector('.level');
	if (levelEl) levelEl.textContent = `Lv.${level}`;

	updateCanvasLife(
		root,
		player.life && player.life.display ? player.life.hp : undefined,
		player.life && player.life.display ? player.life.hp_max : undefined
	);

	const jobIcon = root.querySelector('.job-icon');
	const isDead = !!player.isDead;
	const asset = isDead ? `icon_jobs_${jobID}_die.bmp` : `icon_jobs_${jobID}.bmp`;

	Client.loadFile(DB.INTERFACE_PATH + 'renewalparty/' + asset, function (url) {
		if (jobIcon) jobIcon.style.backgroundImage = `url(${url})`;
	});

	const crownEl = root.querySelector('.crown');
	if (crownEl) {
		crownEl.style.display = isLeader ? 'block' : 'none';
	}
	if (isLeader) {
		Client.loadFile(DB.INTERFACE_PATH + 'renewalparty/ico_partycrown.bmp', function (url) {
			if (crownEl) crownEl.style.backgroundImage = `url(${url})`;
		});
	}

	const mapDisplay = DB.getMapName(player.mapName || '');
	const tooltipText = `Lv.${level} ${player.characterName} (${mapDisplay})`;
	this._host.dataset.tooltip = tooltipText;

	const mapEl = root.querySelector('.map');
	if (mapEl) {
		mapEl.textContent = `(${mapDisplay})`;
	}

	const innerRoot = root.querySelector('#PartyMemberExternal');
	if (innerRoot) {
		innerRoot.classList.toggle('online', isOnline);
		innerRoot.classList.toggle('is-leader', isLeader);
	}
};

function onTooltipShow(event) {
	const text = event.currentTarget.dataset.tooltip;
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
	const tooltip = document.getElementById('ro-tooltip-party');
	if (tooltip && tooltip.style.display === 'block') {
		tooltip.style.top = `${event.clientY + 15}px`;
		tooltip.style.left = `${event.clientX + 10}px`;
	}
}

function onTooltipHide() {
	const tooltip = document.getElementById('ro-tooltip-party');
	if (tooltip) {
		tooltip.style.display = 'none';
	}
}

PartyMemberExternal.updateMemberLife = function updateMemberLife(hp, maxhp) {
	const root = _root(this);
	if (root) updateCanvasLife(root, hp, maxhp);
};

function updateCanvasLife(root, hp, maxhp) {
	const hasLife = hp !== undefined && maxhp !== undefined && maxhp > 0;
	const lifeRatio = hasLife ? Math.max(0, Math.min(1, hp / maxhp)) : 0;

	const hpBarContainer = root.querySelector('.hp-bar-container');
	if (hpBarContainer) hpBarContainer.style.visibility = 'visible';

	const canvas = root.querySelector('canvas');
	const hpText = root.querySelector('.hp-text');

	if (hasLife) {
		if (canvas) {
			const ctx = canvas.getContext('2d');
			const w = canvas.width || 104;
			const h = canvas.height || 6;
			const fillW = Math.floor(lifeRatio * w);
			ctx.clearRect(0, 0, w, h);
			ctx.fillStyle = lifeRatio <= 0.25 ? '#ef4444' : lifeRatio <= 0.5 ? '#f59e0b' : '#22c55e';
			ctx.fillRect(0, 0, fillW, h);
		}
		if (hpText) hpText.textContent = `${Math.round(lifeRatio * 100)}%`;
	} else {
		if (canvas) {
			const ctx = canvas.getContext('2d');
			ctx.clearRect(0, 0, canvas.width || 104, canvas.height || 6);
		}
		if (hpText) hpText.textContent = '';
	}
}

export default UIManager.addComponent(PartyMemberExternal);