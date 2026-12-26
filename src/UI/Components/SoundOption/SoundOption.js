/**
 * UI/Components/SoundOption/SoundOption.js
 *
 * Manage sound volume
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault, AoShinHo
 */

import Preferences from 'Core/Preferences.js';
import AudioSettings from 'Preferences/Audio.js';
import AudioManager from 'Audio/BGM.js';
import SoundManager from 'Audio/SoundManager.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import htmlText from './SoundOption.html?raw';
import cssText from './SoundOption.css?raw';
import SafariSafeMode from 'UI/SafariSafeMode.js';

const SoundOption = new GUIComponent('SoundOption', cssText);

SoundOption.render = () => htmlText;

const _preferences = Preferences.get('SoundOption', { x: 300, y: 300 }, 1.0);

/**
 * Update slider fill track, percentage label, muted styling, and Mute All button state
 */
function syncUI() {
	const root = SoundOption.getRoot();
	if (!root) {
		return;
	}

	const bgmVal = Math.round((AudioSettings.BGM.volume || 0) * 100);
	const soundVal = Math.round((AudioSettings.Sound.volume || 0) * 100);
	const noMp3 = SafariSafeMode.isNoMp3Active();
	const bgmOn = !noMp3 && !!AudioSettings.BGM.play;
	const soundOn = !!AudioSettings.Sound.play;

	const bgmSlider = root.querySelector('.bgm');
	const soundSlider = root.querySelector('.sound');
	const bgmState = root.querySelector('.bgm_state');
	const soundState = root.querySelector('.sound_state');
	const bgmValueEl = root.querySelector('.bgm-value');
	const soundValueEl = root.querySelector('.sound-value');
	const bgmCard = root.querySelector('.bgm-card');
	const soundCard = root.querySelector('.sound-card');
	const muteBtn = root.querySelector('.mute-all-btn');
	const muteLabel = root.querySelector('.mute-all-label');

	if (bgmSlider) {
		bgmSlider.value = bgmVal;
		bgmSlider.style.setProperty('--fill', bgmVal + '%');
	}
	if (soundSlider) {
		soundSlider.value = soundVal;
		soundSlider.style.setProperty('--fill', soundVal + '%');
	}
	if (bgmState) {
		bgmState.checked = bgmOn;
	}
	if (soundState) {
		soundState.checked = soundOn;
	}
	if (bgmValueEl) {
		bgmValueEl.textContent = noMp3 ? 'NO MP3' : bgmOn ? bgmVal + '%' : 'OFF';
	}
	if (bgmCard) {
		bgmCard.classList.toggle('is-nomp3-locked', noMp3);
	}
	const noMp3State = root.querySelector('.nomp3_state');
	const noMp3Val = root.querySelector('.nomp3-value');
	if (noMp3State) noMp3State.checked = noMp3;
	if (noMp3Val) noMp3Val.textContent = noMp3 ? 'ON' : 'OFF';
	if (soundValueEl) {
		soundValueEl.textContent = soundOn ? soundVal + '%' : 'OFF';
	}
	if (bgmCard) {
		bgmCard.classList.toggle('is-muted', !bgmOn);
	}
	if (soundCard) {
		soundCard.classList.toggle('is-muted', !soundOn);
	}

	const allMuted = !bgmOn && !soundOn;
	if (muteBtn) {
		muteBtn.classList.toggle('is-muted', allMuted);
	}
	if (muteLabel) {
		muteLabel.textContent = allMuted ? 'Unmute All' : 'Mute All';
	}
}

/**
 * Keep window safely inside viewport bounds
 */
function positionWindow() {
	if (!SoundOption._host) {
		return;
	}
	const rect = SoundOption._host.getBoundingClientRect();
	const width = rect.width || 300;
	const height = rect.height || 230;
	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;

	const x = Math.min(Math.max(12, _preferences.x), Math.max(12, viewW - width - 12));
	const y = Math.min(Math.max(12, _preferences.y), Math.max(12, viewH - height - 12));

	SoundOption._host.style.left = Math.round(x) + 'px';
	SoundOption._host.style.top = Math.round(y) + 'px';
}

SoundOption.init = function init() {
	const root = this.getRoot();

	root.querySelectorAll('button, input, label').forEach(function (el) {
		el.addEventListener('mousedown', function (event) {
			event.stopPropagation();
		});
	});

	const closeBtn = root.querySelector('.close');
	if (closeBtn) {
		closeBtn.addEventListener('click', function () {
			SoundOption.remove();
		});
	}

	const soundSlider = root.querySelector('.sound');
	if (soundSlider) {
		soundSlider.addEventListener('input', onSoundVolumePreview);
		soundSlider.addEventListener('change', onSoundVolumeUpdate);
	}

	const bgmSlider = root.querySelector('.bgm');
	if (bgmSlider) {
		bgmSlider.addEventListener('input', onBGMVolumePreview);
		bgmSlider.addEventListener('change', onBGMVolumeUpdate);
	}

	const soundState = root.querySelector('.sound_state');
	if (soundState) {
		soundState.addEventListener('change', onToggleSound);
	}

	const bgmState = root.querySelector('.bgm_state');
	if (bgmState) {
		bgmState.addEventListener('change', onToggleBGM);
	}

	const noMp3El = root.querySelector('.nomp3_state');
	if (noMp3El) {
		noMp3El.addEventListener('change', function () {
			SafariSafeMode.setNoMp3(!!this.checked);
			syncUI();
		});
	}

	const muteAllBtn = root.querySelector('.mute-all-btn');
	if (muteAllBtn) {
		muteAllBtn.addEventListener('click', onToggleMuteAll);
	}

	this.draggable('.titlebar');
};

SoundOption.onAppend = function onAppend() {
	syncUI();
	positionWindow();
};

SoundOption.onRemove = function onRemove() {
	const x = parseInt(this._host.style.left, 10);
	const y = parseInt(this._host.style.top, 10);
	if (!isNaN(x)) _preferences.x = x;
	if (!isNaN(y)) _preferences.y = y;
	_preferences.save();
};

function onSoundVolumePreview() {
	const vol = parseInt(this.value, 10) / 100;
	AudioSettings.Sound.volume = vol;
	if (AudioSettings.Sound.play) {
		SoundManager.setVolume(vol);
	}
	syncUI();
}

function onSoundVolumeUpdate() {
	AudioSettings.Sound.volume = parseInt(this.value, 10) / 100;
	AudioSettings.save();
	if (AudioSettings.Sound.play) {
		SoundManager.setVolume(AudioSettings.Sound.volume);
	}
	syncUI();
}

function onToggleSound() {
	if (this.checked && SafariSafeMode.isNoSfxActive()) {
		SafariSafeMode.setNoSfx(false);
	}
	const oldVolume = AudioSettings.Sound.volume;
	AudioSettings.Sound.play = this.checked;

	if (AudioSettings.Sound.play) {
		SoundManager.setVolume(AudioSettings.Sound.volume);
	} else {
		SoundManager.setVolume(0);
		SoundManager.stop();
	}

	AudioSettings.Sound.volume = oldVolume;
	AudioSettings.save();
	syncUI();
}

function onBGMVolumePreview() {
	const vol = parseInt(this.value, 10) / 100;
	AudioSettings.BGM.volume = vol;
	if (AudioSettings.BGM.play) {
		AudioManager.setVolume(vol);
	}
	syncUI();
}

function onBGMVolumeUpdate() {
	AudioSettings.BGM.volume = parseInt(this.value, 10) / 100;
	AudioSettings.save();
	if (AudioSettings.BGM.play) {
		AudioManager.setVolume(AudioSettings.BGM.volume);
	}
	syncUI();
}

function onToggleBGM() {
	if (this.checked && SafariSafeMode.isNoMp3Active()) {
		SafariSafeMode.setNoMp3(false);
	}
	AudioSettings.BGM.play = this.checked;
	AudioSettings.save();

	if (AudioSettings.BGM.play) {
		if (AudioManager.filename) {
			AudioManager.play(AudioManager.filename);
		}
		AudioManager.setVolume(AudioSettings.BGM.volume);
	} else {
		AudioManager.stop();
	}
	syncUI();
}

function onToggleMuteAll() {
	const enableAll = (!AudioSettings.BGM.play || SafariSafeMode.isNoMp3Active()) && !AudioSettings.Sound.play;
	if (enableAll) {
		if (SafariSafeMode.isNoMp3Active()) SafariSafeMode.setNoMp3(false);
		if (SafariSafeMode.isNoSfxActive()) SafariSafeMode.setNoSfx(false);
	}
	const oldSoundVolume = AudioSettings.Sound.volume;

	AudioSettings.BGM.play = enableAll;
	AudioSettings.Sound.play = enableAll;

	if (enableAll) {
		SoundManager.setVolume(oldSoundVolume);
		if (AudioManager.filename) {
			AudioManager.play(AudioManager.filename);
		}
		AudioManager.setVolume(AudioSettings.BGM.volume);
	} else {
		SoundManager.setVolume(0);
		SoundManager.stop();
		AudioManager.stop();
	}

	AudioSettings.Sound.volume = oldSoundVolume;
	AudioSettings.save();
	syncUI();
}

SoundOption.mouseMode = GUIComponent.MouseMode.STOP;
SoundOption.needFocus = true;

export default UIManager.addComponent(SoundOption);