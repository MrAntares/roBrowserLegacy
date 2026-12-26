/**
 * UI/Components/ChatBox/ChatBox.js
 *
 * ChatBox windows (Desktop Classic + RO Mobile Bottom-Center Collapsible Drawer)
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import DB from 'DB/DBManager.js';
import Renderer from 'Renderer/Renderer.js';
import Client from 'Core/Client.js';
import Events from 'Core/Events.js';
import Preferences from 'Core/Preferences.js';
import KEYS from 'Controls/KeyEventHandler.js';
import Mouse from 'Controls/MouseEventHandler.js';
import Cursor from 'UI/CursorManager.js';
import BattleMode from 'Controls/BattleMode.js';
import History from './History.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import ContextMenu from 'UI/Components/ContextMenu/ContextMenu.js';
import htmlText from './ChatBox.html?raw';
import cssText from './ChatBox.css?raw';
import Commands from 'Controls/ProcessCommand.js';
import ChatBoxSettings from 'UI/Components/ChatBoxSettings/ChatBoxSettings.js';
import ChatRoomCreate from 'UI/Components/ChatRoomCreate/ChatRoomCreate.js';
import Configs from 'Core/Configs.js';
import EntityManager from 'Renderer/EntityManager.js';
import Session from 'Engine/SessionStorage.js';

const MAX_MSG = 400;
const MAX_LENGTH = 100;
const MAGIC_NUMBER = 3 * 14;

const _historyMessage = new History();
const _historyNickName = new History(true);

let _heightIndex = 2;
let _messageBuffer = [];
let _rafScheduled = false;

// Mobile collapsible chat state ('mini' | 'expanded' | 'bubble')
let _isMobileMode = false;
let _mobileChatState = 'mini';
let _resizeBound = false;

const _preferences = Preferences.get(
	'ChatBox',
	{
		x: 0,
		y: Infinity,
		height: 2,
		fontScale: 1.0,
		magnet_top: false,
		magnet_bottom: true,
		magnet_left: true,
		magnet_right: false,
		tabs: [],
		tabOption: [],
		activeTab: 0
	},
	1.0
);

const ChatBox = new GUIComponent('ChatBox', cssText);

function _root() {
	return ChatBox._shadow || ChatBox._host;
}

function detectMobileChat() {
	return !!(
		Session.isTouchDevice ||
		'ontouchstart' in window ||
		navigator.maxTouchPoints > 0 ||
		window.innerWidth <= 1024
	);
}

let _savedChatZBeforeKb = null;

function isChatBoxInputFocused() {
	const root = _root();
	if (!root) {
		return false;
	}
	const active = KEYS.getDeepActiveElement();
	const msg = root.querySelector('.input-chatbox');
	const nick = root.querySelector('.input .username');
	return !!(active && (active === msg || active === nick));
}

function scrollActiveChatToBottom() {
	const root = _root();
	if (!root) {
		return;
	}
	const active = root.querySelector(`.content[data-content="${ChatBox.activeTab}"]`);
	if (!active) {
		return;
	}
	active.scrollTop = active.scrollHeight;
	requestAnimationFrame(() => {
		active.scrollTop = active.scrollHeight;
	});
	setTimeout(() => {
		active.scrollTop = active.scrollHeight;
	}, 60);
}

function applyMobileHostPosition() {
	if (!_isMobileMode || !ChatBox._host) {
		return;
	}
	let bottomOffset = 20;
	const inputFocused = isChatBoxInputFocused();
	if (inputFocused && window.visualViewport) {
		const vv = window.visualViewport;
		const kbHeight = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
		if (kbHeight > 80) {
			bottomOffset = Math.round(kbHeight + 8);
		}
	}
	ChatBox._host.style.top = 'auto';
	ChatBox._host.style.bottom = `${bottomOffset}px`;
	ChatBox._host.style.right = 'auto';
	ChatBox._host.style.left = '50%';
	ChatBox._host.style.transform = 'translateX(-50%)';
	if (inputFocused && bottomOffset > 20) {
		if (_savedChatZBeforeKb === null) {
			_savedChatZBeforeKb = ChatBox._host.style.zIndex || '';
		}
		ChatBox._host.style.zIndex = '1055';
	} else if (_savedChatZBeforeKb !== null) {
		ChatBox._host.style.zIndex = _savedChatZBeforeKb;
		_savedChatZBeforeKb = null;
	}
	ChatBox.magnet.TOP = false;
	ChatBox.magnet.BOTTOM = false;
	ChatBox.magnet.LEFT = false;
	ChatBox.magnet.RIGHT = false;
}

ChatBox.onResize = function onResize() {
	if (_isMobileMode) {
		applyMobileHostPosition();
		scrollActiveChatToBottom();
	}
};

function setMobileChatState(mode, focusInput = false) {
	if (!_isMobileMode) {
		return;
	}
	const root = _root();
	const chatbox = root && root.querySelector('#chatbox');
	if (!chatbox) {
		return;
	}

	_mobileChatState = mode;
	const inputEl = root.querySelector('.input');
	const bmEl = root.querySelector('.battlemode');
	const bubble = root.querySelector('#mobileChatBubble');
	const header = root.querySelector('.header');
	const body = root.querySelector('.body');
	const inputChatbox = root.querySelector('.input-chatbox');

	if (ChatBox._host) {
		ChatBox._host.style.display = 'block';
	}
	if (header) header.style.display = '';
	if (body) body.style.display = '';

	chatbox.classList.toggle('mobile-collapsed', mode === 'mini');
	chatbox.classList.toggle('mobile-bubble-only', mode === 'bubble');

	if (mode === 'expanded') {
		if (inputEl) inputEl.style.display = 'flex';
		if (bmEl) bmEl.style.display = 'none';
		if (bubble) bubble.classList.remove('has-unread');
		if (focusInput && inputChatbox) {
			inputChatbox.focus();
			setCaretToEnd(inputChatbox);
		}
	} else {
		if (inputEl) inputEl.style.display = 'none';
		if (bmEl) bmEl.style.display = mode === 'mini' ? 'flex' : 'none';
		if (inputChatbox && KEYS.getDeepActiveElement() === inputChatbox) {
			inputChatbox.blur();
		}
	}

	applyMobileHostPosition();
	scrollActiveChatToBottom();
}

ChatBox.render = () => htmlText;
ChatBox.captureKeyEvents = true;

ChatBox.TYPE = {
	SELF: 1 << 0,
	PUBLIC: 1 << 1,
	PRIVATE: 1 << 2,
	PARTY: 1 << 3,
	GUILD: 1 << 4,
	ANNOUNCE: 1 << 5,
	ERROR: 1 << 6,
	INFO: 1 << 7,
	BLUE: 1 << 8,
	ADMIN: 1 << 9,
	MAIL: 1 << 10,
	CLAN: 1 << 11
};

ChatBox.FILTER = {
	PUBLIC_LOG: 0,
	PUBLIC_CHAT: 1,
	WHISPER: 2,
	PARTY: 3,
	GUILD: 4,
	ITEM: 5,
	EQUIP: 6,
	STATUS: 7,
	PARTY_ITEM: 8,
	PARTY_STATUS: 9,
	SKILL_FAIL: 10,
	PARTY_SETUP: 11,
	EQUIP_DAMAGE: 12,
	WOE: 13,
	PARTY_SEARCH: 14,
	BATTLE: 15,
	PARTY_BATTLE: 16,
	EXP: 17,
	PARTY_EXP: 18,
	QUEST: 19,
	BATTLEFIELD: 20,
	CLAN: 21
};

ChatBox.sendTo = ChatBox.TYPE.PUBLIC;

ChatBox.PrivateMessageStorage = {
	nick: '',
	msg: '',
	blockNicks: []
};

ChatBox.lastTabID = -1;
ChatBox.tabCount = 0;
ChatBox.activeTab = 0;
ChatBox.tabs = [];

ChatBox.init = function init() {
	const root = _root();

	if (!ContextMenu.__loaded) ContextMenu.prepare();

	_isMobileMode = detectMobileChat();

	_heightIndex = _preferences.height - 1;
	if (!_isMobileMode) {
		ChatBox.updateHeight();
	}
	ChatBox.applyFontScale();

	if (_isMobileMode) {
		applyMobileHostPosition();
		if (!_resizeBound) {
			_resizeBound = true;
			window.addEventListener('resize', applyMobileHostPosition);
		}
	} else {
		this._host.style.top = `${Math.min(Math.max(0, _preferences.y - (this._host.offsetHeight || 0)), Renderer.height - (this._host.offsetHeight || 0))}px`;
		this._host.style.left = `${Math.min(Math.max(0, _preferences.x), Renderer.width - (this._host.offsetWidth || 0))}px`;

		this.magnet.TOP = _preferences.magnet_top;
		this.magnet.BOTTOM = _preferences.magnet_bottom;
		this.magnet.LEFT = _preferences.magnet_left;
		this.magnet.RIGHT = _preferences.magnet_right;

		this.draggable('.input');
		this.draggable('.battlemode');
	}

	const interactiveSelector = '.input, .chat-function, .battlemode, .event_add_cursor, .mobile-chat-bubble';
	const interactiveEls = root.querySelectorAll(interactiveSelector);
	interactiveEls.forEach(el => {
		let _intersect;
		let _enter = 0;
		el.addEventListener('mouseenter', () => {
			if (_enter === 0) {
				_intersect = Mouse.intersect;
				_enter++;
				if (_intersect) {
					Mouse.intersect = false;
					Cursor.setType(Cursor.ACTION.DEFAULT);
					EntityManager.setOverEntity(null);
				}
			}
		});
		el.addEventListener('mouseleave', () => {
			if (_enter > 0) {
				_enter--;
				if (_enter === 0 && _intersect) {
					Mouse.intersect = true;
					EntityManager.setOverEntity(null);
				}
			}
		});
	});

	if (!_isMobileMode) {
		Client.loadFiles(
			[DB.INTERFACE_PATH + 'basic_interface/dialscr_down.bmp', DB.INTERFACE_PATH + 'basic_interface/dialscr_up.bmp'],
			(down, up) => {
				const scrollbarCSS = [
					'#chatbox .content::-webkit-scrollbar { width: 10px; height: 10px;}',
					'#chatbox .content::-webkit-scrollbar-button:vertical:start:increment,',
					'#chatbox .content::-webkit-scrollbar-button:vertical:end:decrement { display: none;}',
					'#chatbox .content::-webkit-scrollbar-corner:vertical { display:none;}',
					'#chatbox .content::-webkit-scrollbar-resizer:vertical { display:none;}',
					'#chatbox .content::-webkit-scrollbar-button:start:decrement,',
					'#chatbox .content::-webkit-scrollbar-button:end:increment { display: block; border:none;}',
					`#chatbox .content::-webkit-scrollbar-button:vertical:increment { background: url(${down}) no-repeat; height:10px;}`,
					`#chatbox .content::-webkit-scrollbar-button:vertical:decrement { background: url(${up}) no-repeat; height:10px;}`,
					'#chatbox .content::-webkit-scrollbar-track-piece:vertical { background:black; border:none;}',
					'#chatbox .content::-webkit-scrollbar-thumb:vertical { background:grey; -webkit-border-image:none; border-color:transparent;border-width: 0px 0; }'
				].join('\n');

				const style = document.createElement('style');
				style.textContent = scrollbarCSS;
				if (ChatBox._shadow) {
					ChatBox._shadow.appendChild(style);
				}
			}
		);
	}

	const usernameInput = root.querySelector('.input input');
	if (usernameInput) {
		usernameInput.addEventListener('mousedown', function (event) {
			if (!_isMobileMode) {
				this.select();
				event.stopImmediatePropagation();
				event.preventDefault();
			} else {
				event.stopPropagation();
			}
		});
	}

	const inputChatbox = root.querySelector('.input-chatbox');

	if (Configs.get('restoreChatFocus', false) && !_isMobileMode && inputChatbox) {
		inputChatbox.addEventListener('blur', () => {
			if (inputChatbox.dataset.escapeBlur) {
				delete inputChatbox.dataset.escapeBlur;
				return;
			}
			Events.setTimeout(() => {
				const active = KEYS.getDeepActiveElement();
				const movedInsideChatbox = active && root.querySelector('#chatbox').contains(active);
				const isTextInput = active && active.tagName && active.tagName.match(/input|select|textarea/i);
				if (!movedInsideChatbox && !isTextInput) {
					inputChatbox.focus();
				}
			}, 1000);
		});
	}

	if (inputChatbox) {
		inputChatbox.addEventListener('click', function () {
			setCaretToEnd(this);
		});

		inputChatbox.addEventListener('focus', function () {
			setCaretToEnd(this);
		});

		inputChatbox.maxLength = MAX_LENGTH;

		inputChatbox.addEventListener('input', event => {
			const currentText = extractChatMessage(inputChatbox);
			if (currentText.length >= MAX_LENGTH) {
				event.preventDefault();
			}
		});

		inputChatbox.addEventListener('keydown', event => {
			const currentText = extractChatMessage(inputChatbox);
			if (currentText.length >= MAX_LENGTH) {
				const allowedKeys = [
					'ArrowLeft',
					'ArrowUp',
					'ArrowRight',
					'ArrowDown',
					'Backspace',
					'Delete',
					'Enter',
					'Insert'
				];

				if (allowedKeys.includes(event.key)) {
					return true;
				}

				if (event.ctrlKey || event.altKey) {
					return true;
				}
				event.preventDefault();
				return false;
			}
		});

		inputChatbox.addEventListener('paste', event => {
			event.preventDefault();

			const clipboard = (event.originalEvent || event).clipboardData || event.clipboardData;
			let pastedText = clipboard ? clipboard.getData('text/plain') : '';
			if (!pastedText) {
				return;
			}

			pastedText = pastedText.replace(/\u00A0/g, ' ').replace(/\r\n?|\n/g, ' ');

			const currentText = extractChatMessage(inputChatbox);
			const remaining = MAX_LENGTH - currentText.length;
			if (remaining <= 0) {
				return;
			}

			const toInsert = pastedText.substr(0, remaining);

			if (document.queryCommandSupported && document.queryCommandSupported('insertText')) {
				document.execCommand('insertText', false, toInsert);
			} else {
				const node = document.createTextNode(toInsert);
				inputChatbox.appendChild(node);
			}
		});
	}

	// Only restore focus on desktop when restoreChatFocus is explicitly enabled
	const nickBox = root.querySelector('.input .username');
	if (nickBox && Configs.get('restoreChatFocus', false) && !_isMobileMode) {
		nickBox.addEventListener('blur', () => {
			Events.setTimeout(() => {
				const active = KEYS.getDeepActiveElement();
				const movedInsideChatbox = active && root.querySelector('#chatbox').contains(active);
				const isTextInput = active && active.tagName && active.tagName.match(/input|select|textarea/i);
				const isChatMessage = active === inputChatbox;
				if (!movedInsideChatbox && !isTextInput && !isChatMessage) {
					nickBox.focus();
				}
			}, 1000);
		});
	}

	root.querySelectorAll('input[type=text]').forEach(input => {
		input.addEventListener('drop', onDropText);
		input.addEventListener('dragover', stopPropagation);
	});

	const header = root.querySelector('table.header');
	header.addEventListener('dblclick', event => {
		const tab = event.target.closest('table.header tr td.tab');
		const input = tab && tab.querySelector('input');
		if (input) {
			input.readOnly = false;
			input.focus();
			input.select();
		}
	});
	header.addEventListener('keydown', event => {
		const input = event.target.closest('table.header tr td.tab input');
		if (!input || input.readOnly) {
			return;
		}
		if (event.key === 'Enter') {
			event.stopPropagation();
			const name = input.value.trim();
			if (name) {
				ChatBox.tabs[input.closest('td.tab').dataset.tab].name = name;
				input.blur();
			}
		} else if (event.key === 'Escape') {
			event.stopPropagation();
			input.blur();
		}
	});
	header.addEventListener('focusout', event => {
		const input = event.target.closest('table.header tr td.tab input');
		if (input) {
			input.readOnly = true;
			input.value = ChatBox.tabs[input.closest('td.tab').dataset.tab].name;
			ChatBoxSettings.updateTab(ChatBox.activeTab, input.value);
		}
	});

	const listBtn = root.querySelector('.input .list');
	if (listBtn) {
		listBtn.addEventListener('click', function () {
			const names = _historyNickName.list;
			const count = names.length;

			if (!count) {
				ChatBox.addText(DB.getMessage(192), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
				return;
			}

			ContextMenu.remove();
			ContextMenu.append();

			for (let i = 0; i < count; ++i) {
				ContextMenu.addElement(names[i], onPrivateMessageUserSelection(names[i]));
			}

			ContextMenu.addElement('', onPrivateMessageUserSelection(''));

			const pos = this.getBoundingClientRect();
			const ui = ContextMenu.ui.find('.menu');
			ui.css({
				top: Math.max(8, pos.top - ui.height() - 5),
				left: Math.max(8, pos.left - ui.width() - 5)
			});
		});
		listBtn.addEventListener('mousedown', event => {
			event.stopImmediatePropagation();
			event.preventDefault();
		});
	}

	const draggableEl = root.querySelector('.draggable');
	if (draggableEl) {
		draggableEl.addEventListener('mousedown', event => {
			event.stopPropagation();
		});
	}

	const filterBtn = root.querySelector('.input .filter');
	if (filterBtn) {
		filterBtn.addEventListener('click', function () {
			const pos = this.getBoundingClientRect();
			const ui = ContextMenu.ui.find('.menu');

			ContextMenu.remove();
			ContextMenu.append();

			ContextMenu.addElement(DB.getMessage(85), onChangeTargetMessage(ChatBox.TYPE.PUBLIC));
			ContextMenu.addElement(DB.getMessage(86), onChangeTargetMessage(ChatBox.TYPE.PARTY));
			ContextMenu.addElement(DB.getMessage(437), onChangeTargetMessage(ChatBox.TYPE.GUILD));
			ContextMenu.addElement(DB.getMessage(2361), onChangeTargetMessage(ChatBox.TYPE.CLAN));

			ui.css({
				top: Math.max(8, pos.top - ui.height() - 5),
				left: Math.max(8, pos.left)
			});
		});
		filterBtn.addEventListener('mousedown', event => {
			event.stopImmediatePropagation();
			event.preventDefault();
		});
	}

	const sizeBtn = root.querySelector('.input .size');
	if (sizeBtn) {
		sizeBtn.addEventListener('click', event => {
			ChatBox.updateHeight(true);
			event.stopImmediatePropagation();
			event.preventDefault();
		});
	}

	root.querySelectorAll('.content').forEach(el => {
		el.addEventListener('wheel', onScroll);
	});

	(function initTabHoverBlock() {
		let _tabIntersect;
		let _tabEnter = 0;

		root.querySelector('#chatbox').addEventListener(
			'mouseenter',
			event => {
				if (event.target.closest('table.header tr td.tab')) {
					if (_tabEnter === 0) {
						_tabIntersect = Mouse.intersect;
						_tabEnter++;
						if (_tabIntersect) {
							Mouse.intersect = false;
							Cursor.setType(Cursor.ACTION.DEFAULT);
							EntityManager.setOverEntity(null);
						}
					}
				}
			},
			true
		);

		root.querySelector('#chatbox').addEventListener(
			'mouseleave',
			event => {
				if (event.target.closest('table.header tr td.tab')) {
					if (_tabEnter > 0) {
						_tabEnter--;
						if (_tabEnter === 0 && _tabIntersect) {
							Mouse.intersect = true;
							EntityManager.setOverEntity(null);
						}
					}
				}
			},
			true
		);

		root.querySelector('#chatbox').addEventListener(
			'mousedown',
			event => {
				if (event.target.closest('table.header tr td.tab')) {
					event.stopPropagation();

					const input = event.target.closest('td.tab input');
					if (!input || input.readOnly) {
						event.preventDefault();

						const editing = root.querySelector('table.header tr td.tab input:not([readonly])');
						if (editing) {
							editing.blur();
						}
					}
				}
			},
			true
		);
	})();

	const chatBody = root.querySelector('.body');
	if (chatBody) {
		chatBody.addEventListener('mousedown', event => {
			if (event.which !== 3) {
				return;
			}
			event.preventDefault();
			event.stopPropagation();
		});

		// Keep touch scrolling inside expanded mobile chat from moving the game camera
		chatBody.addEventListener(
			'touchstart',
			event => {
				if (_isMobileMode && _mobileChatState === 'expanded') {
					event.stopPropagation();
				}
			},
			{ passive: true }
		);
		chatBody.addEventListener(
			'touchmove',
			event => {
				if (_isMobileMode && _mobileChatState === 'expanded') {
					event.stopPropagation();
				}
			},
			{ passive: true }
		);
	}

	const chatboxEl = root.querySelector('#chatbox');
	if (chatboxEl) {
		chatboxEl.addEventListener('contextmenu', event => {
			const target = event.target;
			if (target.closest('.body, .contentwrapper, .content')) {
				if (target.closest('a, .item-link, .event_add_cursor, .chat-function, td.tab')) {
					return;
				}

				event.preventDefault();
				event.stopPropagation();

				Mouse.screen.x = event.pageX;
				Mouse.screen.y = event.pageY;

				ContextMenu.remove();
				ContextMenu.append();
				ContextMenu.addElement('Chat font x1.0', setChatFontScale(1.0));
				ContextMenu.addElement('Chat font x1.2', setChatFontScale(1.2));
				ContextMenu.addElement('Chat font x1.4', setChatFontScale(1.4));
			}
		});

		chatboxEl.addEventListener('mousedown', event => {
			if (event.target.closest('.content a, .content .item-link')) {
				event.stopPropagation();
			}
		});

		chatboxEl.addEventListener('click', event => {
			const tab = event.target.closest('table.header tr td.tab');
			if (tab) {
				event.stopImmediatePropagation();
				if (ChatBox.activeTab != tab.dataset.tab) {
					ChatBox.switchTab(tab.dataset.tab);
				}
			}
		});
	}

	const bmtoggle = root.querySelector('.battlemode .bmtoggle');
	if (bmtoggle) {
		bmtoggle.addEventListener('mousedown', event => event.stopPropagation());
		bmtoggle.addEventListener('touchstart', event => event.stopPropagation(), { passive: true });
		bmtoggle.addEventListener('click', event => {
			event.stopPropagation();
			if (_isMobileMode) {
				setMobileChatState('expanded', true);
				return;
			}
			const inputEl = root.querySelector('.input');
			const bmEl = root.querySelector('.battlemode');
			if (inputEl) inputEl.style.display = inputEl.style.display === 'none' ? 'block' : 'none';
			if (bmEl) bmEl.style.display = bmEl.style.display === 'none' ? 'block' : 'none';
			if (inputEl && inputEl.style.display !== 'none' && inputChatbox) {
				inputChatbox.focus();
			}
		});
	}

	root.querySelectorAll('.chat-function button').forEach(btn => {
		btn.addEventListener('mousedown', event => event.stopPropagation());
		btn.addEventListener('touchstart', event => event.stopPropagation(), { passive: true });
	});

	const battleopt2 = root.querySelector('.chat-function .battleopt2');
	if (battleopt2) {
		battleopt2.addEventListener('click', () => {
			if (ChatBox.tabCount <= 5) {
				ChatBox.addNewTab(undefined, []);
				if (!_isMobileMode) {
					ChatBox.onAppend();
				}
			}
		});
	}

	const wndminib = root.querySelector('.chat-function .wndminib');
	if (wndminib) {
		wndminib.addEventListener('click', () => {
			if (ChatBox.tabCount > 1) {
				ChatBox.removeTab();
			}
		});
	}

	const chatmodeBtn = root.querySelector('.chat-function .chatmode');
	if (chatmodeBtn) {
		chatmodeBtn.addEventListener('click', () => {
			ChatBox.toggleChat();
		});
	}

	const battleoptBtn = root.querySelector('.chat-function .battleopt');
	if (battleoptBtn) {
		battleoptBtn.addEventListener('click', () => {
			ChatBox.toggleChatBattleOption();
		});
	}

	root.querySelectorAll('.pub-btn').forEach(pubBtn => {
		pubBtn.addEventListener('mousedown', e => e.stopPropagation());
		pubBtn.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
		pubBtn.addEventListener('click', e => {
			e.preventDefault();
			e.stopPropagation();
			if (!ChatRoomCreate.__loaded || !ChatRoomCreate._host || !ChatRoomCreate._host.parentNode) {
				ChatRoomCreate.append();
			}
			ChatRoomCreate.toggle();
		});
	});

	// Mobile-specific drawer controls (Send, Collapse to Mini, Hide to Bubble, Re-open Bubble)
	const mobileCollapseBtn = root.querySelector('.mobile-collapse-btn');
	if (mobileCollapseBtn) {
		mobileCollapseBtn.addEventListener('click', e => {
			e.preventDefault();
			e.stopPropagation();
			setMobileChatState('mini', false);
		});
	}

	const mobileHideBtn = root.querySelector('.mobile-hide-btn');
	if (mobileHideBtn) {
		mobileHideBtn.addEventListener('mousedown', e => e.stopPropagation());
		mobileHideBtn.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
		mobileHideBtn.addEventListener('click', e => {
			e.preventDefault();
			e.stopPropagation();
			setMobileChatState('bubble', false);
		});
	}

	const mobileSendBtn = root.querySelector('.mobile-send');
	if (mobileSendBtn) {
		mobileSendBtn.addEventListener('mousedown', e => e.stopPropagation());
		mobileSendBtn.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
		mobileSendBtn.addEventListener('click', e => {
			e.preventDefault();
			e.stopPropagation();
			ChatBox.submit();
		});
	}

	const mobileBubble = root.querySelector('#mobileChatBubble');
	if (mobileBubble) {
		mobileBubble.addEventListener('mousedown', e => e.stopPropagation());
		mobileBubble.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
		mobileBubble.addEventListener('click', e => {
			e.preventDefault();
			e.stopPropagation();
			setMobileChatState('mini', false);
		});
	}

	ChatBoxSettings.append();

	if (_preferences.tabs.length > 0 && _preferences.tabs.length == _preferences.tabOption.length) {
		for (let i = 0; i < _preferences.tabs.length; i++) {
			if (_preferences.tabs[i]) {
				const tabName = _preferences.tabs[i].name;
				const tabSettings = _preferences.tabOption[i];
				ChatBox.addNewTab(tabName, tabSettings);
			}
		}

		if (_preferences.activeTab !== undefined && ChatBox.tabs[_preferences.activeTab]) {
			ChatBox.switchTab(_preferences.activeTab);
		}
	} else {
		const firstTab = ChatBox.addNewTab(DB.getMessage(1291), [
			ChatBox.FILTER.PUBLIC_LOG,
			ChatBox.FILTER.PUBLIC_CHAT,
			ChatBox.FILTER.WHISPER,
			ChatBox.FILTER.PARTY,
			ChatBox.FILTER.GUILD,
			ChatBox.FILTER.ITEM,
			ChatBox.FILTER.EQUIP,
			ChatBox.FILTER.STATUS,
			ChatBox.FILTER.PARTY_ITEM,
			ChatBox.FILTER.PARTY_STATUS,
			ChatBox.FILTER.SKILL_FAIL,
			ChatBox.FILTER.PARTY_SETUP,
			ChatBox.FILTER.EQUIP_DAMAGE,
			ChatBox.FILTER.WOE,
			ChatBox.FILTER.PARTY_SEARCH,
			ChatBox.FILTER.QUEST,
			ChatBox.FILTER.BATTLEFIELD,
			ChatBox.FILTER.CLAN
		]);

		ChatBox.addNewTab(DB.getMessage(1292));
		ChatBox.switchTab(firstTab);
	}

	makeResizableDiv();

	Commands.add(
		'savechat',
		'Saves current chat tab to txt file.',
		() => {
			ChatBox.saveCurrentTabChat();
			return;
		},
		['sc'],
		false
	);

	ChatBox._setupItemLinkHandler();

	if (chatboxEl && _isMobileMode) {
		chatboxEl.classList.add('is-mobile');
		setMobileChatState('mini', false);
	}
};

ChatBox.clean = function Clean() {
	const root = _root();

	const contents = root.querySelectorAll('.content');
	contents.forEach(content => {
		const matches = content.innerHTML.match(/(blob:[^"]+)/g);
		if (matches) {
			for (let i = 0, count = matches.length; i < count; ++i) {
				window.URL.revokeObjectURL(matches[i]);
			}
		}
		content.innerHTML = '';
	});

	const inputChatbox = root.querySelector('.input-chatbox');
	if (inputChatbox) inputChatbox.innerHTML = '';

	const nickBox = root.querySelector('.input .username');
	if (nickBox) nickBox.value = '';

	_historyMessage.clear();
	_historyNickName.clear();
};

ChatBox.toggleChatBattleOption = function toggleChatBattleOption() {
	const root = _root();
	const onInput = root.querySelector('.header tr td div.on input');
	const tabName = onInput ? onInput.value : '';
	ChatBoxSettings.toggle();
	ChatBoxSettings.updateTab(this.activeTab, tabName);
};

ChatBox.removeTab = function removeTab() {
	const root = _root();
	const tabEl = root.querySelector(`table.header tr td.tab[data-tab="${this.activeTab}"]`);
	if (tabEl) tabEl.remove();

	const contentEl = root.querySelector(`.body .content[data-content="${this.activeTab}"]`);
	if (contentEl) contentEl.remove();

	const _elem = root.querySelectorAll('table.header tr td.tab');
	const lastElem = _elem[_elem.length - 1];

	delete ChatBoxSettings.tabOption[this.activeTab];
	delete this.tabs[this.activeTab];
	this.tabCount--;

	ChatBox.switchTab(lastElem.dataset.tab);

	const onInput = root.querySelector('.header tr td div.on input');
	const tabName = onInput ? onInput.value : '';
	ChatBoxSettings.updateTab(this.activeTab, tabName);
};

ChatBox.addNewTab = function addNewTab(name, settings) {
	const root = _root();

	if (!name) {
		name = 'New Tab';
	}
	if (!settings) {
		settings = [
			ChatBox.FILTER.PUBLIC_LOG,
			ChatBox.FILTER.PUBLIC_CHAT,
			ChatBox.FILTER.WHISPER,
			ChatBox.FILTER.PARTY,
			ChatBox.FILTER.GUILD,
			ChatBox.FILTER.ITEM,
			ChatBox.FILTER.EQUIP,
			ChatBox.FILTER.STATUS,
			ChatBox.FILTER.PARTY_ITEM,
			ChatBox.FILTER.PARTY_STATUS,
			ChatBox.FILTER.SKILL_FAIL,
			ChatBox.FILTER.PARTY_SETUP,
			ChatBox.FILTER.EQUIP_DAMAGE,
			ChatBox.FILTER.WOE,
			ChatBox.FILTER.PARTY_SEARCH,
			ChatBox.FILTER.BATTLE,
			ChatBox.FILTER.PARTY_BATTLE,
			ChatBox.FILTER.EXP,
			ChatBox.FILTER.PARTY_EXP,
			ChatBox.FILTER.QUEST,
			ChatBox.FILTER.BATTLEFIELD,
			ChatBox.FILTER.CLAN
		];
	}

	const tabName = name;
	const tabID = ++this.lastTabID;

	const tab = {};
	tab.id = tabID;
	tab.name = tabName;

	root.querySelectorAll('table.header tr td.tab div').forEach(el => el.classList.remove('on'));
	root.querySelectorAll('.body .content').forEach(el => el.classList.remove('active'));

	const opttab = root.querySelector('table.header tr .opttab');
	if (opttab) {
		opttab.insertAdjacentHTML(
			'beforebegin',
			`
			<td class="tab" data-tab="${tabID}">
				<div class="on">
					<input type="text" value="${ChatBox.escapeHTML(tabName)}" readonly/>
				</div>
			</td>
		`
		);
	}

	const contentWrapper = root.querySelector('.body .contentwrapper');
	if (contentWrapper) {
		contentWrapper.insertAdjacentHTML(
			'beforeend',
			`<div class="content active" data-content="${tabID}" data-scrollbar-skin="chatbox"></div>`
		);
	}

	const newContent = root.querySelector(`.body .content[data-content="${tabID}"]`);
	if (newContent) {
		newContent.addEventListener('wheel', onScroll);
	}

	ChatBoxSettings.tabOption[tabID] = settings;

	this.tabs[tabID] = tab;
	this.activeTab = tabID;
	this.tabCount++;

	ChatBoxSettings.updateTab(this.activeTab, tabName);

	return tabID;
};

ChatBox.switchTab = function switchTab(tabID) {
	const root = _root();

	root.querySelectorAll('table.header tr td.tab div').forEach(el => el.classList.remove('on'));
	root.querySelectorAll('.body .content').forEach(el => el.classList.remove('active'));

	this.activeTab = tabID;

	const tabDiv = root.querySelector(`table.header tr td.tab[data-tab="${this.activeTab}"] div`);
	if (tabDiv) tabDiv.classList.add('on');

	const contentDiv = root.querySelector(`.body .content[data-content="${this.activeTab}"]`);
	if (contentDiv) {
		contentDiv.classList.add('active');
		contentDiv.scrollTop = contentDiv.scrollHeight;
	}

	const onInput = root.querySelector('.header tr td div.on input');
	const tabName = onInput ? onInput.value : '';

	ChatBoxSettings.updateTab(this.activeTab, tabName);
};

ChatBox.onAppend = function OnAppend() {
	const root = _root();

	if (_isMobileMode) {
		setMobileChatState(_mobileChatState === 'bubble' ? 'bubble' : 'mini', false);
		if (!window.__roChatKeyboardBound) {
			window.__roChatKeyboardBound = true;
			const syncKb = () => applyMobileHostPosition();
			if (window.visualViewport) {
				window.visualViewport.addEventListener('resize', syncKb);
				window.visualViewport.addEventListener('scroll', syncKb);
			}
			window.addEventListener('ro:keyboard-toggle', syncKb);
			const msgEl = root && root.querySelector('.input-chatbox');
			const nickEl = root && root.querySelector('.input .username');
			[msgEl, nickEl].forEach(el => {
				if (!el) return;
				el.addEventListener('focus', () => setTimeout(syncKb, 60));
				el.addEventListener('blur', () => setTimeout(syncKb, 60));
			});
		}
		return;
	}

	const inputEl = root.querySelector('.input');
	if (inputEl) inputEl.style.display = 'none';

	const bmEl = root.querySelector('.battlemode');
	if (bmEl) bmEl.style.display = 'block';

	const content = root.querySelector('.content.active');
	if (content) content.scrollTop = content.scrollHeight;
};

ChatBox.onRemove = function OnRemove() {
	if (!_isMobileMode) {
		_preferences.y = (parseInt(this._host.style.top, 10) || 0) + (this._host.offsetHeight || 0);
		_preferences.x = parseInt(this._host.style.left, 10) || 0;
		_preferences.height = _heightIndex;
		_preferences.magnet_top = this.magnet.TOP;
		_preferences.magnet_bottom = this.magnet.BOTTOM;
		_preferences.magnet_left = this.magnet.LEFT;
		_preferences.magnet_right = this.magnet.RIGHT;
	}

	_preferences.tabs = this.tabs;
	_preferences.tabOption = ChatBoxSettings.tabOption;
	_preferences.activeTab = this.activeTab;

	_preferences.save();
};

ChatBox.processBattleMode = function processBattleMode(keyId) {
	const root = _root();
	const bmEl = root.querySelector('.battlemode');
	if (
		(bmEl && bmEl.style.display !== 'none') ||
		KEYS.ALT ||
		KEYS.SHIFT ||
		KEYS.CTRL ||
		(keyId >= KEYS.F1 && keyId <= KEYS.F24) ||
		KEYS.INSERT
	) {
		return BattleMode.process(keyId);
	}

	return false;
};

ChatBox.onKeyDown = function OnKeyDown(event) {
	const root = _root();
	const messageBox = root.querySelector('.input-chatbox');
	const nickBox = root.querySelector('.input .username');

	const activeElement = KEYS.getDeepActiveElement();
	const isChatInputFocused = activeElement === messageBox || activeElement === nickBox;
	const isOtherTextInputFocused =
		activeElement &&
		!isChatInputFocused &&
		((activeElement.tagName && activeElement.tagName.match(/input|select|textarea/i)) ||
			activeElement.isContentEditable);

	if (isOtherTextInputFocused) {
		return true;
	}

	switch (event.which) {
		default:
			if (isChatInputFocused) {
				if (event.which >= KEYS.F1 && event.which <= KEYS.F24) {
					if (event.which === KEYS.F11 || event.which === KEYS.F12) {
						event.preventDefault();
						return true;
					}

					if (ChatBox.processBattleMode(event.which)) {
						event.preventDefault();
						event.stopImmediatePropagation();
						return false;
					}
					event.preventDefault();
					event.stopImmediatePropagation();
					return false;
				}

				if (event.getModifierState && event.getModifierState('AltGraph')) {
					event.stopImmediatePropagation();
					return true;
				}

				if (event.ctrlKey || KEYS.CTRL) {
					const isEditingCombo =
						event.which === KEYS.C ||
						event.which === KEYS.V ||
						event.which === KEYS.X ||
						event.which === KEYS.A ||
						event.which === KEYS.Z ||
						event.which === KEYS.Y;

					if (!isEditingCombo) {
						if (ChatBox.processBattleMode(event.which)) {
							event.preventDefault();
							event.stopImmediatePropagation();
							return false;
						}
						event.preventDefault();
						return true;
					}

					event.stopImmediatePropagation();
					return true;
				}

				if (event.altKey || KEYS.ALT) {
					if (isComposedAltCharacter(event)) {
						event.stopImmediatePropagation();
						return true;
					}

					const isAltEditingCombo =
						event.which === KEYS.LEFT ||
						event.which === KEYS.RIGHT ||
						event.which === KEYS.UP ||
						event.which === KEYS.DOWN ||
						event.which === KEYS.BACKSPACE ||
						event.which === KEYS.DELETE ||
						event.which === KEYS.HOME ||
						event.which === KEYS.END;

					if (!isAltEditingCombo) {
						if (ChatBox.processBattleMode(event.which)) {
							event.preventDefault();
							event.stopImmediatePropagation();
							return false;
						}
						event.preventDefault();
						return true;
					}

					event.stopImmediatePropagation();
					return true;
				}

				if (event.which === KEYS.ESCAPE || event.key === 'Escape') {
					activeElement.dataset.escapeBlur = '1';
					activeElement.blur();
					if (_isMobileMode) {
						setMobileChatState('mini', false);
					}
					event.stopImmediatePropagation();
					return false;
				}

				event.stopImmediatePropagation();
				return true;
			}

			if (
				(event.target.tagName && !event.target.tagName.match(/input|select|textarea/i)) ||
				(event.which >= KEYS.F1 && event.which <= KEYS.F24) ||
				KEYS.ALT ||
				KEYS.SHIFT ||
				KEYS.CTRL
			) {
				if (ChatBox.processBattleMode(event.which)) {
					event.stopImmediatePropagation();
					return false;
				}
			}
			return true;

		case KEYS.UP:
			if (!document.querySelector('#NpcMenu')) {
				if (activeElement === messageBox) {
					if (shouldLetChatInputHandleVerticalArrows(messageBox, 'up')) {
						event.stopImmediatePropagation();
						return true;
					}
					messageBox.innerHTML = _historyMessage.previous();
					break;
				}

				if (activeElement === nickBox) {
					nickBox.value = _historyNickName.previous();
					nickBox.select();
					break;
				}
			}
			return true;

		case KEYS.DOWN:
			if (!document.querySelector('#NpcMenu')) {
				if (activeElement === messageBox) {
					if (shouldLetChatInputHandleVerticalArrows(messageBox, 'down')) {
						event.stopImmediatePropagation();
						return true;
					}
					messageBox.innerHTML = _historyMessage.next();
					break;
				}

				if (activeElement === nickBox) {
					nickBox.value = _historyNickName.next();
					nickBox.select();
					break;
				}
			}
			return true;

		case KEYS.F10:
			this.updateHeight(false);
			{
				const activeContent = root.querySelector(`.content[data-content="${this.activeTab}"]`);
				if (activeContent) activeContent.scrollTop = activeContent.scrollHeight;
			}
			break;

		case KEYS.ENTER: {
			if (activeElement && activeElement.tagName === 'BUTTON' && !root.contains(activeElement)) {
				return true;
			}

			if (document.activeElement.className === 'message input-chatbox' && document.activeElement !== messageBox) {
				return true;
			}

			if (document.querySelector('#NpcMenu, #NpcBox')) {
				return true;
			}

			if (activeElement === messageBox) {
				this.submit();
				event.stopImmediatePropagation();
				return false;
			}

			if (_isMobileMode) {
				setMobileChatState('expanded', true);
				event.stopImmediatePropagation();
				return false;
			}

			const input = root.querySelector('.input');
			if (input && input.style.display === 'none') {
				input.style.display = 'block';
				const bmEl = root.querySelector('.battlemode');
				if (bmEl) bmEl.style.display = 'none';
			}

			messageBox.focus();
			setCaretToEnd(messageBox);
			event.stopImmediatePropagation();
			return false;
		}
	}

	event.stopImmediatePropagation();
	return false;
};

ChatBox.toggleChat = function toggleChat() {
	const root = _root();
	const messageBox = root.querySelector('.input-chatbox');

	const activeElement = KEYS.getDeepActiveElement();
	if (activeElement.tagName === 'INPUT' && activeElement !== messageBox) {
		return true;
	}

	if (document.querySelector('#NpcMenu, #NpcBox')) {
		return true;
	}

	messageBox.focus();
	this.submit();
};

ChatBox.submit = function Submit() {
	const root = _root();
	const inputEl = root.querySelector('.input');
	const $user = root.querySelector('.input .username');
	const $text = root.querySelector('.input-chatbox');

	const user = $user ? $user.value : '';
	const text = extractChatMessage($text);
	const trimmedText = text.replace(/\u00A0/g, ' ').trim();
	let isChatOn = false;

	if (!trimmedText.length) {
		if (_isMobileMode) {
			setMobileChatState(_mobileChatState === 'expanded' ? 'mini' : 'expanded', _mobileChatState !== 'expanded');
			return;
		}

		const bmEl = root.querySelector('.battlemode');
		if (inputEl) inputEl.style.display = inputEl.style.display === 'none' ? 'block' : 'none';
		if (bmEl) bmEl.style.display = bmEl.style.display === 'none' ? 'block' : 'none';

		if (inputEl && inputEl.style.display !== 'none') {
			isChatOn = true;
			$text.focus();
		}
		const chatmode = isChatOn ? 'on' : 'off';
		Client.loadFile(`${DB.INTERFACE_PATH}basic_interface/chatmode_${chatmode}.bmp`, data => {
			const chatmodeBtn = root.querySelector('.chat-function .chatmode');
			if (chatmodeBtn) chatmodeBtn.style.backgroundImage = `url(${data})`;
		});

		return;
	}

	if (user.length && trimmedText[0] !== '/') {
		this.PrivateMessageStorage.nick = user;
		this.PrivateMessageStorage.msg = trimmedText;
		_historyNickName.push(user);
		_historyNickName.previous();
	}

	_historyMessage.push(trimmedText);
	$text.innerHTML = '';

	if (trimmedText[0] === '/') {
		Commands.processCommand.call(this, trimmedText.substr(1));
		return;
	}

	this.onRequestTalk(user, trimmedText, ChatBox.sendTo);
};

function isComposedAltCharacter(event) {
	if (event.ctrlKey || event.metaKey || !event.key) {
		return false;
	}
	if (event.key === 'Dead') {
		return true;
	}
	if (event.key.length !== 1) {
		return false;
	}
	const match = /^(?:Key|Digit)(.)$/.exec(event.code || '');
	return !!match && event.key.toUpperCase() !== match[1];
}

function setCaretToEnd(el) {
	window.getSelection().collapse(el, el.childNodes.length);
}

function extractChatMessage(inputEl) {
	if (!inputEl) return '';
	const clone = inputEl.cloneNode(true);

	clone.querySelectorAll('span.item-link').forEach(el => {
		const itemData = el.getAttribute('data-item') || el.dataset.item || '';
		el.replaceWith(document.createTextNode(itemData));
	});

	let result = clone.textContent;
	result = result.replace(/\u00A0/g, ' ');
	return result;
}

const ITEM_LINK = /(<ITEMLINK>.*?<\/ITEMLINK>|<ITEML>.*?<\/ITEML>|<ITEM>.*?<\/ITEM>)/i;

ChatBox.escapeHTML = function escapeHTML(text) {
	return text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
};

ChatBox.messageToHTML = function messageToHTML(text) {
	return text
		.replace(/\^[0-9A-Fa-f]{6}/g, '')
		.split(ITEM_LINK)
		.map((part, i) => {
			if (!(i % 2)) {
				return ChatBox.escapeHTML(part);
			}
			const item = DB.parseItemLink(part);
			return (
				`<span data-item="${ChatBox.escapeHTML(part)}" class="item-link" style="color:#FFFF63; cursor:pointer;">` +
				`&lt;${ChatBox.escapeHTML(item.name)}&gt;</span>`
			);
		})
		.join('');
};

let _lastAutoNaviKey = '';
let _lastAutoNaviAt  = 0;

ChatBox.addText = function addText(text, colorType, filterType, color, override) {
	text = text.replace(/\^[0-9A-Fa-f]{6}/g, '');

	// Auto-open Navigation window + draw yellow ground arrows + click Auto-Walk
	if (typeof text === 'string' && text.indexOf('[Navigation] Follow the arrow to:') !== -1) {
		const naviMatch = text.match(/\(([a-zA-Z0-9_-]+)\s+(\d+),\s*(\d+)\)/);
		if (naviMatch) {
			const cmd = 'navi ' + naviMatch[1] + ' ' + naviMatch[2] + ' ' + naviMatch[3];
			const now = Date.now();

			if (cmd !== _lastAutoNaviKey || (now - _lastAutoNaviAt) > 1000) {
				_lastAutoNaviKey = cmd;
				_lastAutoNaviAt  = now;

				setTimeout(() => {
					const naviUI = (typeof UIManager !== 'undefined' && UIManager.getComponent)
						? UIManager.getComponent('Navigation')
						: null;

					// 1. Open Navigation window
					if (naviUI) {
						if (!naviUI.__active && typeof naviUI.append === 'function') {
							naviUI.append();
						}
						if (naviUI.ui) {
							naviUI.ui.show();
							if (typeof naviUI.focus === 'function') {
								naviUI.focus();
							}
						}
					}

					// 2. Execute space-separated /navi via imported Commands
					if (typeof Commands === 'function') {
						Commands.call(ChatBox, cmd);
						console.log('[AutoNavi] Executed:', '/' + cmd);
					} else if (Commands && typeof Commands.processCommand === 'function') {
						Commands.processCommand.call(ChatBox, cmd);
						console.log('[AutoNavi] Executed:', '/' + cmd);
					} else {
						console.warn('[AutoNavi] Unexpected Commands export:', Commands);
						return;
					}

					// 3. Click Auto-Walk as soon as pathfinding enables the button
					let attempts = 0;
					const walkTimer = setInterval(() => {
						attempts++;
						if (!naviUI || !naviUI.ui || attempts > 15) {
							clearInterval(walkTimer);
							return;
						}
						let clicked = false;
						naviUI.ui.find('button, input[type="button"], div, span, a').each(function () {
							const label = (this.textContent || this.value || '').trim().toLowerCase();
							if (label === 'stop walk' || label === 'stop') {
								clearInterval(walkTimer);
								return false;
							}
							if (label === 'auto-walk' || label === 'auto walk' || label === 'walk' || label === 'start walk') {
								if (!this.disabled && !this.classList.contains('disabled')) {
									this.click();
									console.log('[AutoNavi] Clicked:', label);
									clicked = true;
									return false;
								}
							}
						});
						if (clicked) {
							clearInterval(walkTimer);
						}
					}, 150);
				}, 200);
			}
		}
	}

	if (!override && ITEM_LINK.test(text)) {
		text = ChatBox.messageToHTML(text);
		override = true;
	}

	if (isNaN(filterType)) {
		filterType = ChatBox.FILTER.PUBLIC_LOG;
	}

	_messageBuffer.push({
		text: text,
		colorType: colorType,
		filterType: filterType,
		color: color,
		override: override
	});

	if (!_rafScheduled) {
		_rafScheduled = true;
		requestAnimationFrame(() => {
			_rafScheduled = false;
			flushMessageBuffer();
		});
	}
};

function flushMessageBuffer() {
	if (_messageBuffer.length === 0) {
		return;
	}

	const root = _root();
	const messages = _messageBuffer.slice();
	_messageBuffer = [];

	const messagesByTab = {};

	messages.forEach(msg => {
		ChatBox.tabs.forEach((tab, TabNum) => {
			const chatTabOption = ChatBoxSettings.tabOption[TabNum];

			if (!chatTabOption || !chatTabOption.includes(msg.filterType)) {
				return;
			}

			if (!messagesByTab[TabNum]) {
				messagesByTab[TabNum] = [];
			}

			messagesByTab[TabNum].push(msg);
		});
	});

	let activeTabUpdated = false;

	Object.keys(messagesByTab).forEach(TabNum => {
		const content = root.querySelector(`.content[data-content="${TabNum}"]`);
		if (!content) return;

		if (String(TabNum) === String(ChatBox.activeTab)) {
			activeTabUpdated = true;
		}

		const fragment = document.createDocumentFragment();
		const wasAtBottom =
			(_isMobileMode && _mobileChatState !== 'expanded') ||
			shouldScrollDownBeforeAdd(content, content.offsetHeight);

		messagesByTab[TabNum].forEach(msg => {
			const color = msg.color || getColorForType(msg.colorType);
			const div = document.createElement('div');
			div.style.color = color;
			if (!msg.override) {
				div.textContent = msg.text;
			} else {
				div.innerHTML = msg.text;
			}
			fragment.appendChild(div);
		});

		content.appendChild(fragment);

		while (content.childElementCount > MAX_MSG) {
			const element = content.firstElementChild;
			const matches = element.innerHTML.match(/(blob:[^"]+)/g);
			if (matches) {
				for (let i = 0; i < matches.length; i++) {
					window.URL.revokeObjectURL(matches[i]);
				}
			}
			element.remove();
		}

		if (wasAtBottom) {
			content.scrollTop = content.scrollHeight;
			requestAnimationFrame(() => {
				content.scrollTop = content.scrollHeight;
			});
		}
	});

	if (activeTabUpdated && _isMobileMode && _mobileChatState === 'bubble') {
		const bubble = root.querySelector('#mobileChatBubble');
		if (bubble) {
			bubble.classList.add('has-unread');
		}
	}
}

function getColorForType(colorType) {
	if (colorType & ChatBox.TYPE.PUBLIC && colorType & ChatBox.TYPE.SELF) {
		return '#00FF00';
	} else if (colorType & ChatBox.TYPE.PARTY) {
		return colorType & ChatBox.TYPE.SELF ? 'rgb(200, 200, 100)' : 'rgb(230,215,200)';
	} else if (colorType & ChatBox.TYPE.GUILD) {
		return 'rgb(180, 255, 180)';
	} else if (colorType & ChatBox.TYPE.PRIVATE) {
		return '#FFFF00';
	} else if (colorType & ChatBox.TYPE.ERROR) {
		return '#FF0000';
	} else if (colorType & ChatBox.TYPE.INFO) {
		return '#FFFF63';
	} else if (colorType & ChatBox.TYPE.BLUE) {
		return '#00FFFF';
	} else if (colorType & ChatBox.TYPE.ADMIN) {
		return '#FFFF00';
	} else if (colorType & ChatBox.TYPE.MAIL) {
		return '#F4D293';
	}
	return 'white';
}

function shouldScrollDownBeforeAdd(container, height) {
	const tolerance = 5;
	const atBottom = container.scrollTop + height >= container.scrollHeight - tolerance;

	if (height >= container.scrollHeight || atBottom) {
		return true;
	}

	return false;
}

ChatBox.updateHeight = function changeHeight(AlwaysVisible) {
	// On mobile, F10 / resize cleanly cycles Mini -> Expanded -> Bubble
	if (_isMobileMode) {
		if (_mobileChatState === 'mini') {
			setMobileChatState('expanded', false);
		} else if (_mobileChatState === 'expanded') {
			setMobileChatState(AlwaysVisible ? 'mini' : 'bubble', false);
		} else {
			setMobileChatState('mini', false);
		}
		return;
	}

	const root = _root();
	const HeightList = [0, 0, MAGIC_NUMBER, MAGIC_NUMBER * 2, MAGIC_NUMBER * 3, MAGIC_NUMBER * 4, MAGIC_NUMBER * 5];
	const content = root.querySelector('.contentwrapper');
	const bottomBefore = getChatBottomAnchorPx(root, this.__lastBottomY);

	_heightIndex = (_heightIndex + 1) % HeightList.length;

	if (_heightIndex === 0 && AlwaysVisible) {
		_heightIndex = 1;
	}

	if (content) content.style.height = `${HeightList[_heightIndex]}px`;

	const header = root.querySelector('.header');
	const body = root.querySelector('.body');
	const inputEl = root.querySelector('.input');

	switch (_heightIndex) {
		case 0:
			this.__lastBottomY = bottomBefore;
			this._host.style.display = 'none';
			break;

		case 1:
			this._host.style.display = 'block';
			if (header) header.style.display = 'none';
			if (body) body.style.display = 'none';
			if (inputEl) inputEl.classList.add('fix');
			break;

		default:
			if (inputEl) inputEl.classList.remove('fix');
			if (header) header.style.display = '';
			if (body) body.style.display = '';
			break;
	}

	if (_heightIndex !== 0 && isFinite(bottomBefore)) {
		const bottomAfter = getChatBottomAnchorPx(root, bottomBefore);
		if (isFinite(bottomAfter)) {
			let top = parseInt(this._host.style.top, 10);
			top = isFinite(top) ? top : 0;
			this._host.style.top = `${top + (bottomBefore - bottomAfter)}px`;
			this.__lastBottomY = bottomBefore;
		}
	}

	const active = root.querySelector(`.content[data-content="${this.activeTab}"]`);
	if (active) {
		active.scrollTop = active.scrollHeight;
	}
};

function getChatBottomAnchorPx(root, fallback) {
	const inputEl = root.querySelector('.input');
	if (inputEl && inputEl.style.display !== 'none') {
		const rect = inputEl.getBoundingClientRect();
		return rect.bottom;
	}

	const bmEl = root.querySelector('.battlemode');
	if (bmEl && bmEl.style.display !== 'none') {
		const rect = bmEl.getBoundingClientRect();
		return rect.bottom;
	}

	return fallback;
}

function shouldLetChatInputHandleVerticalArrows(inputEl, direction) {
	if (!inputEl) {
		return false;
	}

	const sel = window.getSelection();
	if (!sel || sel.rangeCount < 1) {
		return false;
	}

	const range = sel.getRangeAt(0);
	if (!range) {
		return false;
	}

	const anchorNode = sel.anchorNode || range.startContainer;
	if (!anchorNode) {
		return false;
	}

	if (anchorNode !== inputEl && !(inputEl.contains && inputEl.contains(anchorNode))) {
		return false;
	}

	if (!sel.isCollapsed) {
		return true;
	}

	const text = extractChatMessage(inputEl);
	const hasNewline = text.indexOf('\n') > -1;
	const hasOverflow = inputEl.scrollHeight > inputEl.clientHeight + 1;
	if (!hasNewline && !hasOverflow) {
		return false;
	}

	let caretRect;
	try {
		caretRect =
			range.getClientRects && range.getClientRects().length
				? range.getClientRects()[0]
				: range.getBoundingClientRect();
	} catch (_e) {
		return true;
	}

	if (!caretRect) {
		return true;
	}

	const inputRect = inputEl.getBoundingClientRect ? inputEl.getBoundingClientRect() : null;
	if (!inputRect) {
		return true;
	}

	if (direction === 'up') {
		return caretRect.top > inputRect.top + 2;
	}

	if (direction === 'down') {
		return caretRect.bottom < inputRect.bottom - 2;
	}

	return false;
}

ChatBox.saveNickName = function saveNickName(pseudo) {
	_historyNickName.push(pseudo);
};

ChatBox.saveCurrentTabChat = function saveCurrentTabChat() {
	const root = _root();
	let data;

	const tzoffset = new Date().getTimezoneOffset() * 60000;
	let localISOTime = new Date(Date.now() - tzoffset).toISOString().slice(0, -1);
	localISOTime = localISOTime.replace('T', ' ');
	const timezone = new Date().getTimezoneOffset() / 60;
	const date = `${localISOTime} (GMT ${timezone > 0 ? '-' : '+'}${Math.abs(timezone).toString()})`;

	const contentEl = root.querySelector(`.content[data-content="${ChatBox.activeTab}"]`);

	data =
		'<html><head><title>Chat History</title><style> body { background-color: DarkSlateGray; } </style></head><body>';
	data += contentEl ? contentEl.outerHTML : '';
	data += '</body></html>';

	const url = window.URL.createObjectURL(new Blob([data], { type: 'text/plain' }));
	const name = ChatBox.escapeHTML(ChatBox.tabs[ChatBox.activeTab].name);

	ChatBox.addText(
		`Chat History [${name}] ${date} can be saved by <a style="color:#F88" download="ChatHistory [${name}] (${date.replace('/', '-')}).html" href="${url}" target="_blank">clicking here</a>.`,
		ChatBox.TYPE.PUBLIC,
		ChatBox.FILTER.PUBLIC_LOG,
		null,
		true
	);
};

function onScroll(event) {
	let delta;

	if (event.wheelDelta) {
		delta = event.wheelDelta / 120;
		if (window.opera) {
			delta = -delta;
		}
	} else if (event.detail) {
		delta = -event.detail;
	} else if (event.deltaY) {
		delta = -event.deltaY / Math.abs(event.deltaY);
	}

	const lineHeight = getScrollLineHeightPx(this);
	this.scrollTop = Math.floor(this.scrollTop / lineHeight) * lineHeight - (delta || 0) * lineHeight;
	event.preventDefault();
}

function onDropText(event) {
	event.stopImmediatePropagation();
	event.preventDefault();
	let data;
	try {
		data = JSON.parse(event.dataTransfer.getData('Text'));
	} catch (_e) {
		return;
	}

	if (data.type == 'item') {
		return;
	}

	event.currentTarget.value = data;
}

function stopPropagation(event) {
	event.stopImmediatePropagation();
	event.preventDefault();
}

function onPrivateMessageUserSelection(name) {
	return function onPrivateMessageUserSelectionClosure() {
		const root = _root();
		const nickBox = root.querySelector('.input .username');
		if (nickBox) nickBox.value = name;
	};
}

function onChangeTargetMessage(type) {
	return function onChangeTargetMessageClosure() {
		const root = _root();
		const $input = root.querySelector('.input-chatbox');

		if ($input) {
			$input.classList.remove('guild', 'party', 'clan');

			if (type & ChatBox.TYPE.PARTY) {
				$input.classList.add('party');
			} else if (type & ChatBox.TYPE.GUILD) {
				$input.classList.add('guild');
			} else if (type & ChatBox.TYPE.CLAN) {
				$input.classList.add('clan');
			}
		}

		ChatBox.sendTo = type;
	};
}

function setChatFontScale(scale) {
	return function setChatFontScaleClosure() {
		_preferences.fontScale = clampChatFontScale(scale);
		_preferences.save();
		ChatBox.applyFontScale();
	};
}

function clampChatFontScale(scale) {
	const allowed = [1.0, 1.2, 1.4];
	let best = allowed[0];
	let bestDist = Infinity;

	scale = parseFloat(scale);
	if (!isFinite(scale) || scale <= 0) {
		return 1.0;
	}

	for (let i = 0; i < allowed.length; ++i) {
		const dist = Math.abs(allowed[i] - scale);
		if (dist < bestDist) {
			bestDist = dist;
			best = allowed[i];
		}
	}

	return best;
}

function getScrollLineHeightPx(element) {
	let style, lh;

	try {
		style = window.getComputedStyle(element);
		lh = parseFloat(style.lineHeight);
		if (isFinite(lh) && lh > 0) {
			return Math.round(lh);
		}
	} catch (_e) {
		// Ignore
	}

	return 14;
}

ChatBox.applyFontScale = function applyFontScale() {
	const root = _root();
	const scale = clampChatFontScale(_preferences.fontScale || 1.0);
	const baseFont = 12;
	const baseLineHeight = 14;
	const baseInputLineHeight = 18;

	const fontSize = Math.max(10, Math.round(baseFont * scale));
	const lineHeight = Math.max(12, Math.round(baseLineHeight * scale));
	const inputLineHeight = Math.max(14, Math.round(baseInputLineHeight * scale));

	_preferences.fontScale = scale;

	root.querySelectorAll('.content').forEach(el => {
		el.style.fontSize = `${fontSize}px`;
		el.style.lineHeight = `${lineHeight}px`;
	});

	root.querySelectorAll('.input input, .input .message').forEach(el => {
		el.style.fontFamily = 'Arial';
		el.style.fontSize = `${fontSize}px`;
	});

	const message = root.querySelector('.input .message');
	if (message) {
		message.style.lineHeight = `${inputLineHeight}px`;
	}
};

function makeResizableDiv() {
	const root = _root();
	const resizer = root.querySelector('.event_add_cursor');
	if (!resizer) {
		return;
	}

	let originalHeight = 0;
	let originalAnchorY = 0;
	let originalMouseY = 0;

	const fixHeight = height => Math.floor(height / MAGIC_NUMBER) * MAGIC_NUMBER;

	const resize = e => {
		if (_isMobileMode) {
			return;
		}
		let height = fixHeight(originalHeight - (e.pageY - originalMouseY));
		height = Math.max(MAGIC_NUMBER, Math.min(MAGIC_NUMBER * 5, height));

		ChatBox._host.style.top = `${originalAnchorY - height}px`;
		const contentWrapper = root.querySelector('.contentwrapper');
		if (contentWrapper) contentWrapper.style.height = `${height}px`;
		_heightIndex = Math.max(2, Math.min(6, height / MAGIC_NUMBER + 1));

		const active = root.querySelector(`.content[data-content="${ChatBox.activeTab}"]`);
		if (active) {
			active.scrollTop = active.scrollHeight;
		}
	};

	const stopResize = () => {
		window.removeEventListener('mousemove', resize);
		window.removeEventListener('mouseup', stopResize);
	};

	resizer.addEventListener('mousedown', e => {
		if (_isMobileMode) {
			return;
		}
		e.preventDefault();
		const contentWrapper = root.querySelector('.contentwrapper');
		originalHeight = contentWrapper ? contentWrapper.offsetHeight : 0;
		originalAnchorY = (parseInt(ChatBox._host.style.top, 10) || 0) + originalHeight;
		originalMouseY = e.pageY;

		window.addEventListener('mousemove', resize);
		window.addEventListener('mouseup', stopResize);
	});
}

ChatBox._setupItemLinkHandler = function _setupItemLinkHandler() {
	const root = _root();
	if (!root) return;

	root.addEventListener('click', event => {
		const link = event.target.closest('.item-link');
		if (!link) return;

		if (link.closest('.input-chatbox')) {
			event.stopImmediatePropagation();
			return;
		}

		const item = DB.parseItemLink(link.dataset.item || link.getAttribute('data-item'));
		if (!item) return;

		const ItemInfo = UIManager.getComponent('ItemInfo');
		ItemInfo.append();
		ItemInfo.setItem(item);
	});
};

document.addEventListener('click', event => {
	const link = event.target.closest('.item-link');
	if (!link) {
		return;
	}

	if (link.closest('#chatbox .input-chatbox')) {
		event.stopImmediatePropagation();
		event.preventDefault();
		return;
	}

	const item = DB.parseItemLink(link.dataset.item);
	if (!item) {
		return;
	}

	const ItemInfo = UIManager.getComponent('ItemInfo');
	ItemInfo.append();
	ItemInfo.setItem(item);
});

ChatBox.insertText = function (text) {
	const root = _root();
	const input = root.querySelector('.input-chatbox');
	if (!input) return;

	input.appendChild(document.createTextNode(text));
	input.focus();
};

ChatBox.mouseMode = GUIComponent.MouseMode.CROSS;

export default UIManager.addComponent(ChatBox);