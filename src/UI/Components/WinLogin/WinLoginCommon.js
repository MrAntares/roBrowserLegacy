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
import 'UI/Elements/Elements.js';

export function createWinLogin({ name, htmlText, cssText }) {
	const Component = new GUIComponent(name, cssText);
	Component.render = () => htmlText;
	Component.needFocus = false;

	const _preferences = Preferences.get('WinLogin', { saveID: true, ID: '' }, 1.0);

	let _inputUsername;
	let _inputPassword;
	let _buttonSave;

	/**
	 * The "quit?" prompt while it is open, so a second Escape closes it
	 * instead of stacking another one.
	 */
	let _exitPrompt = null;

	Component.init = function init() {
		this.draggable();

		const root = this.getRoot();
		// Save element references
		_inputUsername = root.querySelector('.user');
		_inputPassword = root.querySelector('.pass');
		_buttonSave = root.querySelector('.save');

		// Clicking a field only focuses it, as the official client's edit
		// boxes do: the saved ID stays put. Stopping the event keeps the
		// click from starting a window drag.
		_inputUsername.addEventListener('mousedown', function (event) {
			this.focus();
			event.stopImmediatePropagation();
		});
		_inputPassword.addEventListener('mousedown', function (event) {
			this.focus();
			event.stopImmediatePropagation();
		});

		// Save button toggle
		_buttonSave.addEventListener('mousedown', event => {
			toggleSaveButton();
			event.stopImmediatePropagation();
		});

		// Connect / Signup / Exit
		root.querySelector('.signup').addEventListener('click', signup);
		root.querySelector('.connect').addEventListener('click', connect);
		root.querySelector('.exit').addEventListener('click', exit);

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
		const isTokenMode = Configs.get('loginMode') === 'token';
		_inputUsername.maxLength = isTokenMode ? 51 : 24;
		_inputPassword.maxLength = isTokenMode ? 32 : 24;

		_inputUsername.value = _preferences.saveID ? _preferences.ID : '';
		_inputPassword.value = '';

		updateSaveButton();

		if (_preferences.ID.length) {
			_inputPassword.focus();
		} else {
			_inputUsername.focus();
		}

		Component.placeOnTop();

		if (PerfProbe.enabled) {
			PerfProbe.loginShown();
		}
	};

	Component.onRemove = function onRemove() {
		closeExitPrompt();
	};

	Component.onKeyDown = function onKeyDown(event) {
		if (this._host.style.display === 'none') return true;

		// The prompt has no keys of its own: Escape answers No. Enter only
		// reaches a prompt button that has focus, never the login behind it.
		if (_exitPrompt) {
			const onPrompt = document.activeElement === _exitPrompt._host;
			if (event.which === KEYS.ESCAPE) {
				closeExitPrompt();
			}
			if (event.which === KEYS.ESCAPE || (event.which === KEYS.ENTER && !onPrompt)) {
				event.stopImmediatePropagation();
				return false;
			}
			return true;
		}

		switch (event.which) {
			case KEYS.ENTER:
				connect();
				event.stopImmediatePropagation();
				return false;
			case KEYS.ESCAPE:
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
		updateSaveButton();
	}

	/**
	 * The template names its checkbox art (data-on / data-off): the 2025
	 * window draws a plain 12x12 box with a separate "Save ID" label, the
	 * older ones a bitmap with the label baked in.
	 */
	function updateSaveButton() {
		const { on = 'login_interface/chk_saveon.bmp', off = 'login_interface/chk_saveoff.bmp' } = _buttonSave.dataset;
		Client.loadFile(`${DB.INTERFACE_PATH}${_preferences.saveID ? on : off}`, url => {
			_buttonSave.style.backgroundImage = 'url(' + url + ')';
		});
	}

	/**
	 * The official client asks before quitting from the login window
	 * (msgstringtable 17), from both the close button and Escape.
	 */
	function exit() {
		if (_exitPrompt) {
			return false;
		}
		_exitPrompt = UIManager.showPromptBox(
			DB.getMessage(17, 'Are you sure that you want to quit?'),
			'ok',
			'cancel',
			() => {
				promptClosed();
				Component.onExitRequest();
			},
			promptClosed
		);
		// Modal: nothing on the login window can be clicked or tabbed to
		// while the question is open
		Component._host.inert = true;
		return false;
	}

	function promptClosed() {
		_exitPrompt = null;
		Component._host.inert = false;
	}

	function closeExitPrompt() {
		const prompt = _exitPrompt;
		promptClosed();
		prompt?.remove();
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
