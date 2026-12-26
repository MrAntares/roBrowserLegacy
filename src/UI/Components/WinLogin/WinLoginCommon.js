/**
 * WinLoginCommon.js
 *
 * Create a common login window for the game.
 *
 * @author AoShinHo
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import Configs from 'Core/Configs.js';
import Preferences from 'Core/Preferences.js';
import KEYS from 'Controls/KeyEventHandler.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import PerfProbe from 'Core/PerfProbe.js';
import GraphicsOption from 'UI/Components/GraphicsOption/GraphicsOption.js';
import SafariSafeMode from 'UI/SafariSafeMode.js';
import 'UI/Elements/Elements.js';

export function createWinLogin({ name, htmlText, cssText }) {
	const Component = new GUIComponent(name, cssText);
	Component.render = () => SafariSafeMode.stripVideosFromHtml(htmlText);
	Component.needFocus = false;

	const _preferences = Preferences.get('WinLogin', { saveID: true, ID: '' }, 1.0);

	let _inputUsername;
	let _inputPassword;
	let _buttonSave;

function keepGraphicsOnTop() {
		const host = GraphicsOption._host;
		if (!host || !Component.__active || !GraphicsOption.__active) {
			return;
		}
		host.style.zIndex = '100';
	}

	function bringGraphicsToFront() {
		if (typeof GraphicsOption.placeOnTop === 'function') {
			GraphicsOption.placeOnTop();
		}

		const host = GraphicsOption._host;
		if (!host) {
			return;
		}

		// Re-apply z-index right after GUIComponent's mousedown/pointerdown placeOnTop() runs
		if (host.dataset.loginZBound !== '1') {
			host.dataset.loginZBound = '1';
			host.addEventListener('mousedown', () => setTimeout(keepGraphicsOnTop, 0), true);
			host.addEventListener('pointerdown', () => setTimeout(keepGraphicsOnTop, 0), true);
		}

		keepGraphicsOnTop();

		requestAnimationFrame(() => {
			const rect = host.getBoundingClientRect();
			if (rect.width > 0 && rect.height > 0) {
				const left = Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8));
				const top = Math.max(8, Math.min(rect.top, window.innerHeight - rect.height - 8));
				host.style.left = `${left}px`;
				host.style.top = `${top}px`;
			}
		});
	}

	function toggleGraphicsOption() {
		if (GraphicsOption.__active) {
			GraphicsOption.remove();
			return;
		}

		const mountAndRaise = () => {
			if (!GraphicsOption.__active) {
				GraphicsOption.append();
			}
			bringGraphicsToFront();
			setTimeout(bringGraphicsToFront, 50);
		};

		if (!GraphicsOption.__loaded && typeof GraphicsOption.prepare === 'function') {
			GraphicsOption.prepare();

			let attempts = 0;
			const waitReady = () => {
				if (GraphicsOption.__loaded || attempts++ >= 30) {
					mountAndRaise();
				} else {
					setTimeout(waitReady, 50);
				}
			};
			waitReady();
		} else {
			mountAndRaise();
		}
	}

	Component.init = function init() {
		this.draggable();

		const root = this.getRoot();
		// Save element references
		_inputUsername = root.querySelector('.user');
		_inputPassword = root.querySelector('.pass');
		_buttonSave = root.querySelector('.save');

		// Input handlers — focus cleanly without wiping text on mobile tap
		_inputUsername.addEventListener('mousedown', function (event) {
			this.focus();
			event.stopImmediatePropagation();
		});
		_inputPassword.addEventListener('mousedown', function (event) {
			this.focus();
			event.stopImmediatePropagation();
		});

		// Android soft-keyboard Next / Go (Enter) support directly on inputs
		_inputUsername.addEventListener('keydown', event => {
			if (event.key === 'Enter' || event.which === KEYS.ENTER) {
				event.preventDefault();
				event.stopImmediatePropagation();
				_inputPassword.focus();
			}
		});
		_inputPassword.addEventListener('keydown', event => {
			if (event.key === 'Enter' || event.which === KEYS.ENTER) {
				event.preventDefault();
				event.stopImmediatePropagation();
				_inputPassword.blur();
				connect();
			}
		});

		// Save button toggle (also allow tapping the "Remember account" label)
		_buttonSave.addEventListener('mousedown', event => {
			toggleSaveButton();
			event.stopImmediatePropagation();
		});
		const saveLabel = root.querySelector('.save-label');
		if (saveLabel) {
			saveLabel.style.cursor = 'pointer';
			saveLabel.addEventListener('mousedown', event => {
				toggleSaveButton();
				event.stopImmediatePropagation();
			});
		}

		// Connect / Signup / Exit
		root.querySelector('.signup').addEventListener('click', signup);
		root.querySelector('.connect').addEventListener('click', connect);
		root.querySelector('.exit').addEventListener('click', exit);

		// Password visibility toggle (optional, e.g. WinLoginV2)
		const togglePassBtn = root.querySelector('.toggle-pass');
		if (togglePassBtn && _inputPassword) {
			togglePassBtn.addEventListener('mousedown', event => {
				event.stopImmediatePropagation();
			});
			togglePassBtn.addEventListener('click', event => {
				event.preventDefault();
				event.stopImmediatePropagation();
				const isHidden = _inputPassword.type === 'password';
				_inputPassword.type = isHidden ? 'text' : 'password';
				togglePassBtn.textContent = isHidden ? '🙈' : '👁';
			});
		}

		// Safari / Low-Memory No-MP3 toggle button
		const mp3Btn = root.querySelector('.safemode-mp3');
		const syncMp3Btn = () => {
			if (!mp3Btn) return;
			const show = SafariSafeMode.isSafari() || SafariSafeMode.isNoMp3Active();
			mp3Btn.style.display = show ? 'inline-flex' : 'none';
			const muted = SafariSafeMode.isNoMp3Active();
			mp3Btn.textContent = muted ? '🔇 No MP3' : '🔊 MP3 ON';
			mp3Btn.classList.toggle('is-muted', muted);
		};
		if (mp3Btn) {
			mp3Btn.addEventListener('mousedown', event => event.stopImmediatePropagation());
			mp3Btn.addEventListener('click', event => {
				event.preventDefault();
				event.stopImmediatePropagation();
				SafariSafeMode.setNoMp3(!SafariSafeMode.isNoMp3Active());
				syncMp3Btn();
			});
			window.addEventListener('ro:safari-safemode-updated', syncMp3Btn);
			syncMp3Btn();
		}

		// Graphic Settings button (optional, e.g. WinLoginV2)
		const graphicsButton = root.querySelector('.graphics');
		if (graphicsButton) {
			if (!GraphicsOption.__loaded && typeof GraphicsOption.prepare === 'function') {
				GraphicsOption.prepare();
			}
			graphicsButton.addEventListener('mousedown', event => {
				event.stopImmediatePropagation();
			});
			graphicsButton.addEventListener('click', event => {
				event.preventDefault();
				event.stopImmediatePropagation();
				toggleGraphicsOption();
			});
		}

		// Replay Upload, only present on the UI versions supporting replays
		const replayUpload = root.querySelector('.replay-upload');
		const replayButton = root.querySelector('.replay');

		if (!replayUpload || !replayButton) {
			return;
		}

		replayButton.addEventListener('click', () => {
			replayUpload.click();
		});
		replayUpload.addEventListener('change', function () {
			if (!this.files || !this.files.length) {
				return;
			}

			const file = this.files[0];
			this.value = ''; // reset so we can select same file again

			if (!file.name || !file.name.toLowerCase().endsWith('.rrf')) {
				UIManager.showMessageBox('Please select a Ragnarok replay file (.rrf).', 'ok');
				return;
			}

			loadReplay(file);
		});
	};

Component.onAppend = function onAppend() {
		_inputUsername.value = _preferences.saveID ? _preferences.ID : '';
		_inputPassword.value = '';
		_buttonSave.classList.toggle('checked', !!_preferences.saveID);
		Client.loadFile(
			`${DB.INTERFACE_PATH}login_interface/chk_save${_preferences.saveID ? 'on' : 'off'}.bmp`,
			url => {
				_buttonSave.style.backgroundImage = 'url(' + url + ')';
			}
		);

		if (_preferences.ID.length) {
			_inputPassword.focus();
		} else {
			_inputUsername.focus();
		}

		Component.placeOnTop();

		const root = this.getRoot();
		SafariSafeMode.applyBackgroundMode(root);
		const mp3BtnNow = root.querySelector('.safemode-mp3');
		if (mp3BtnNow) {
			const show = SafariSafeMode.isSafari() || SafariSafeMode.isNoMp3Active();
			mp3BtnNow.style.display = show ? 'inline-flex' : 'none';
			const muted = SafariSafeMode.isNoMp3Active();
			mp3BtnNow.textContent = muted ? '🔇 No MP3' : '🔊 MP3 ON';
			mp3BtnNow.classList.toggle('is-muted', muted);
		}
		const video = root.querySelector('video');
		if (video && !SafariSafeMode.isNoVideoActive()) {
			video.muted = true;
			video.play().catch(() => {});
		}

		if (PerfProbe.enabled) {
			PerfProbe.loginShown();
		}
	};

	Component.onRemove = function onRemove() {
		if (GraphicsOption.__active) {
			GraphicsOption.remove();
		}
	};

	Component.onKeyDown = function onKeyDown(event) {
		if (this._host.style.display === 'none') return true;

		switch (event.which) {
			case KEYS.ENTER:
				connect();
				event.stopImmediatePropagation();
				return false;
			case KEYS.ESCAPE:
				if (GraphicsOption.__active) {
					GraphicsOption.remove();
					event.stopImmediatePropagation();
					return false;
				}
				exit();
				event.stopImmediatePropagation();
				return false;
			case KEYS.TAB: {
				const activeEl = this._shadow.activeElement;
				const target = activeEl === _inputUsername ? _inputPassword : _inputUsername;
				target.focus();
				target.select();
				event.stopImmediatePropagation();
				return false;
			}
		}
		return true;
	};

	function toggleSaveButton() {
		_preferences.saveID = !_preferences.saveID;
		_buttonSave.classList.toggle('checked', !!_preferences.saveID);
		Client.loadFile(
			`${DB.INTERFACE_PATH}login_interface/chk_save${_preferences.saveID ? 'on' : 'off'}.bmp`,
			url => {
				_buttonSave.style.backgroundImage = 'url(' + url + ')';
			}
		);
	}

	function exit() {
		Component.onExitRequest();
		return false;
	}

	function connect() {
		const user = _inputUsername.value;
		const pass = _inputPassword.value;
		if (_preferences.saveID) {
			_preferences.saveID = true;
			_preferences.ID = user;
		} else {
			_preferences.saveID = false;
			_preferences.ID = '';
		}
		_preferences.save();
		Component.onConnectionRequest(user, pass);
		return false;
	}

	async function loadReplay(file) {
		try {
			// Loaded on demand, the replay stack pulls in the whole map engine
			const { default: ReplayPlayer } = await import('Engine/Replay/ReplayPlayer.js');
			const replay = new ReplayPlayer();

			await replay.load(file);
			Component.remove();
			replay.start();
		} catch (err) {
			console.error('[Replay] Error loading replay', err);
			UIManager.showMessageBox(`Could not load the replay file.\n${err.message || err}`, 'ok');
		}
	}

	function signup() {
		const url = Configs.get('registrationweb');
		if (url) {
			UIManager.showPromptBox(
				DB.getMessage(662),
				'ok',
				'cancel',
				() => {
					window.open(url);
				},
				null
			);
		} else {
			UIManager.showPromptBox(
				'No registration URL was provided.\nIf this server uses simplified registration, then input your new:\n - Username followed by _M for Male and _F for Female account (Eg: MyUser_M)\n - Password.',
				'ok',
				'cancel',
				null,
				null
			);
		}
	}

	Component.onConnectionRequest = function onConnectionRequest() {};
	Component.onExitRequest = function onExitRequest() {};

	return UIManager.addComponent(Component);
}