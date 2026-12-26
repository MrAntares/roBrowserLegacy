/**
 * UI/Components/Intro/Intro.js
 *
 * Intro Manager — GUIComponent
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 * @refactor AoShinHo
 */

import KEYS from 'Controls/KeyEventHandler.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import htmlText from './Intro.html?raw';
import cssText from './Intro.css?raw';
import Context from 'Core/Context.js';
import Configs from 'Core/Configs.js';
import Particle from './Particle.js';
import Preferences from './Preferences.js';
import FileSystem from './FileSystem.js';
import WebInstaller from './WebInstaller.js';
import SafariSafeMode from 'UI/SafariSafeMode.js';
import ThemeManager from 'UI/ThemeManager.js';
import { roInitSpinner } from 'App/PreLoader.js';

/**
 * Create Intro component
 */
const Intro = new GUIComponent('Intro', cssText);

Intro.render = () => htmlText;

/**
 * @var {FileList}
 */
Intro.files = [];

let _isInstalling = false;
let _autoStartTimer = null;
const AUTO_START_KEY = 'ro_intro_autostart';

function isAutoStartEnabled() {
	try {
		return localStorage.getItem(AUTO_START_KEY) === '1';
	} catch (_e) {
		return false;
	}
}

function setAutoStartEnabled(val) {
	try {
		localStorage.setItem(AUTO_START_KEY, val ? '1' : '0');
	} catch (_e) {}
}

function cancelAutoStart() {
	if (_autoStartTimer !== null) {
		clearTimeout(_autoStartTimer);
		_autoStartTimer = null;
	}
}

function syncSafariSafeCard(root) {
	if (!root) return;
	const card = root.querySelector('.safari-safe-card');
	if (!card) return;
	const st = SafariSafeMode.getState();
	const showCard = st.isSafari && isAllowedClient();
	card.style.display = showCard ? 'flex' : 'none';
	if (!showCard) return;

	const labels = {
		noVideo: st.noVideo ? 'Static UI' : 'Video BG',
		veryLowGraphics: st.veryLowGraphics ? '25% Ultra-Low' : 'Normal GFX',
		greyMap: st.greyMap ? 'Greymap ON' : 'Greymap OFF',
		noMp3: st.noMp3 ? 'No MP3 BGM' : 'MP3 BGM ON',
		noSfx: st.noSfx ? 'No WAV SFX' : 'WAV SFX ON',
		noEffects: st.noEffects ? 'No Skill FX' : 'Skill FX ON'
	};
	card.querySelectorAll('.safe-chip').forEach(btn => {
		const key = btn.dataset.safeKey;
		if (!key) return;
		const active = !!st[key];
		btn.classList.toggle('is-on', active);
		if (labels[key]) btn.textContent = labels[key];
	});
	const badge = card.querySelector('.safari-safe-badge');
	if (badge) {
		const allOn = st.noVideo && st.veryLowGraphics && st.greyMap && st.noSfx && st.noEffects;
		badge.textContent = allOn ? 'Combat Safe Active' : 'Custom Safe Mode';
	}
}

// Option 2: Allow Official Android APK + iOS/iPadOS browsers; block Android browsers & PC emulators
// Must match APK_UA_TOKEN in MainActivity.kt and .htaccess (rotate all 3 before public release)
const APK_UA_TOKEN = 'MobileRAGNAPH-APK/9f3c7a21';
const APK_DOWNLOAD_URL = 'https://mobileragnaph.xyz/MobileRAGNAPH.apk';
const LATEST_APK_VERSION = 4;
// Set to true to block older APK versions from clicking START NOW until they update
const FORCE_APK_UPDATE = false;
// Set to true if you also want to require core files downloaded before START NOW unlocks
const REQUIRE_INSTALLED_TO_START = false;

function isOfficialApk() {
	try {
		return typeof navigator !== 'undefined' && String(navigator.userAgent || '').includes(APK_UA_TOKEN);
	} catch (_e) {
		return false;
	}
}

function getApkVersion() {
	try {
		const ua = String(navigator.userAgent || '');
		const m = ua.match(/MobileRAGNAPH-Ver\/(\d+)/i);
		return m ? parseInt(m[1], 10) : 0;
	} catch (_e) {
		return 0;
	}
}

function needsApkUpdate() {
	return isOfficialApk() && getApkVersion() < LATEST_APK_VERSION;
}

function isIosDevice() {
	try {
		if (typeof navigator === 'undefined') return false;
		const ua = String(navigator.userAgent || '');
		const platform = String(navigator.platform || '');
		const maxTouch = typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0;
		if (/Android/i.test(ua)) return false;
		if (/iPhone|iPad|iPod/i.test(ua)) return true;
		// iPadOS 13+ desktop-class Safari reports Macintosh/MacIntel with multi-touch
		if ((platform === 'MacIntel' || /Macintosh/i.test(ua)) && maxTouch > 1) return true;
		return false;
	} catch (_e) {
		return false;
	}
}

const ADMIN_BYPASS_KEY = 'mrp_pc_adm';
const ADMIN_BYPASS_HASH = 'ff3dc15ea5d78f7f35b2a2ef';

function hasAdminBypass() {
	try {
		if (typeof window !== 'undefined' && window.__MRP_ADMIN_BYPASS__ === true) {
			return true;
		}
		return typeof localStorage !== 'undefined' && localStorage.getItem(ADMIN_BYPASS_KEY) === ADMIN_BYPASS_HASH;
	} catch (_e) {
		return false;
	}
}

function isAllowedClient() {
	return isOfficialApk() || isIosDevice() || hasAdminBypass();
}

function ensureApkUpdateButton(root) {
	const actions = root && root.querySelector('.installer-actions');
	if (!actions) return null;
	let btn = actions.querySelector('.btn_apk_update');
	if (!btn) {
		btn = document.createElement('button');
		btn.type = 'button';
		btn.className = 'btn_install btn_apk_update';
		btn.textContent = `Update APK (v${LATEST_APK_VERSION})`;
		btn.addEventListener('click', () => {
			if (APK_DOWNLOAD_URL) {
				window.location.href = APK_DOWNLOAD_URL;
			}
		});
		actions.prepend(btn);
	}
	return btn;
}

function lockUiForBlockedBrowser(root) {
	if (!root) return;
	const card = root.querySelector('.installer-card');
	const badge = root.querySelector('.installer-badge');
	const statusEl = root.querySelector('.installer-status');
	const progWrap = root.querySelector('.installer-progress');
	const btnInstall = root.querySelector('.btn_install:not(.btn_apk_update)');
	const btnCancel = root.querySelector('.btn_cancel_install');
	const btnUninstall = root.querySelector('.btn_uninstall');
	const btnPlay = root.querySelector('.btn_play');
	const btnSettings = root.querySelector('.btn_settings');
	const cachedPill = root.querySelector('.cached-pill');

	if (cachedPill) cachedPill.style.display = 'none';
	const safeCard = root.querySelector('.safari-safe-card');
	if (safeCard) safeCard.style.display = 'none';
	if (card) card.style.display = 'block';
	if (progWrap) progWrap.style.display = 'none';
	if (badge) {
		badge.textContent = 'APK Required';
		badge.className = 'installer-badge is-warn';
	}
	if (statusEl) {
		statusEl.textContent = 'Android players must use the official MobileRAGNAPH APK (iOS supported in Safari).';
	}
	if (btnInstall) {
		if (APK_DOWNLOAD_URL) {
			btnInstall.textContent = 'Download Official APK';
			btnInstall.style.display = 'inline-flex';
			btnInstall.disabled = false;
		} else {
			btnInstall.style.display = 'none';
			btnInstall.disabled = true;
		}
	}
	if (btnCancel) btnCancel.style.display = 'none';
	if (btnUninstall) btnUninstall.style.display = 'none';
	if (btnSettings) btnSettings.style.display = 'none';
	if (btnPlay) {
		btnPlay.disabled = true;
		btnPlay.textContent = 'APK REQUIRED';
	}
}

/**
 * Helper: query inside shadow DOM
 */
function querySelector(sel) {
	return Intro._shadow.querySelector(sel);
}

/**
 * Manage Escape key to exit
 */
Intro.onKeyDown = function OnKeyDown(event) {
	if (!this._host || !this._host.parentNode) {
		return true;
	}
	if (event.which === KEYS.ESCAPE || event.key === 'Escape') {
		if (Context.isFullScreen()) {
			Context.cancelFullScreen();
		}
		event.stopImmediatePropagation();
		return false;
	}
	return true;
};

/**
 * Show an overlay with fade-in (flex preserves centering)
 */
function showOverlay(el) {
	if (!el) return;
	el.style.display = 'flex';
	// eslint-disable-next-line no-unused-expressions
	el.offsetHeight;
	el.style.opacity = '1';
}

/**
 * Hide an overlay with fade-out
 */
function hideOverlay(el) {
	if (!el) return;
	el.style.opacity = '0';
	const handler = () => {
		el.style.display = 'none';
		el.removeEventListener('transitionend', handler);
	};
	el.addEventListener('transitionend', handler);
	setTimeout(() => {
		if (el.style.display !== 'none') {
			el.style.display = 'none';
			el.removeEventListener('transitionend', handler);
		}
	}, 300);
}

/**
 * Refresh the Client Installer card state (hides GRF filenames)
 */
async function refreshInstallerUI(root, forceRefresh = false) {
	const card = root.querySelector('.installer-card');
	if (!card) return;

	const badge = root.querySelector('.installer-badge');
	const statusEl = root.querySelector('.installer-status');
	const progWrap = root.querySelector('.installer-progress');
	const btnInstall = root.querySelector('.btn_install:not(.btn_apk_update)');
	const btnCancel = root.querySelector('.btn_cancel_install');
	const btnUninstall = root.querySelector('.btn_uninstall');
	const btnPlay = root.querySelector('.btn_play');
	const cleanBtn = root.querySelector('.clean');

	if (!isAllowedClient()) {
		lockUiForBlockedBrowser(root);
		return;
	}

	const apkOutdated = needsApkUpdate();
	const st = await WebInstaller.getStatus(forceRefresh);

	if (!st.configured && !apkOutdated) {
		card.style.display = 'none';
		if (btnPlay) btnPlay.disabled = false;
		return;
	}

	card.style.display = 'block';
	progWrap.style.display = 'none';
	btnCancel.style.display = 'none';

	if (apkOutdated && APK_DOWNLOAD_URL) {
		const updateBtn = ensureApkUpdateButton(root);
		if (updateBtn) updateBtn.style.display = 'inline-flex';
	} else {
		const oldBtn = root.querySelector('.btn_apk_update');
		if (oldBtn) oldBtn.style.display = 'none';
	}

	if (btnPlay) {
		if (apkOutdated && FORCE_APK_UPDATE) {
			btnPlay.disabled = true;
			btnPlay.textContent = `UPDATE APK (v${LATEST_APK_VERSION})`;
		} else {
			btnPlay.textContent = 'START NOW';
			btnPlay.disabled = REQUIRE_INSTALLED_TO_START && st.configured ? !st.ready : false;
		}
	}

	if (!st.supported) {
		badge.textContent = 'HTTPS Required';
		badge.className = 'installer-badge is-warn';
		statusEl.textContent = 'Client installer requires HTTPS or localhost.';
		btnInstall.style.display = 'none';
		btnUninstall.style.display = 'none';
		return;
	}

	const cachedPill = root.querySelector('.cached-pill');
	const cachedPillText = root.querySelector('.cached-pill-text');

	if (st.ready) {
		badge.textContent = 'Installed';
		badge.className = 'installer-badge installed is-ready';
		statusEl.textContent = `Core client files cached (${WebInstaller.formatBytes(st.installedBytes)})`;
		btnInstall.style.display = 'none';
		btnUninstall.style.display = 'none';
		if (cleanBtn) cleanBtn.style.display = 'inline-block';

		if (!apkOutdated) {
			// Collapse center box into sleek top-left pill so background art & START NOW shine
			card.style.display = 'none';
			if (cachedPill) cachedPill.style.display = 'inline-flex';
			if (cachedPillText) {
				cachedPillText.textContent = `Client Ready · ${WebInstaller.formatBytes(st.installedBytes)}`;
			}
			if (isAutoStartEnabled() && !window.__roIntroAutoStarted && !_isInstalling && btnPlay && !btnPlay.disabled) {
				cancelAutoStart();
				_autoStartTimer = setTimeout(() => {
					_autoStartTimer = null;
					if (window.__roIntroAutoStarted || _isInstalling) return;
					const settingsOv = root.querySelector('.overlay.settings');
					if (settingsOv && settingsOv.style.display !== 'none') return;
					window.__roIntroAutoStarted = true;
					btnPlay.click();
				}, 450);
			}
		} else if (cachedPill) {
			cachedPill.style.display = 'none';
		}
	} else {
		if (cachedPill) cachedPill.style.display = 'none';
		const isResume = !!(st.hasPartial || st.installedCount > 0);
		badge.textContent = isResume ? `Paused (${st.installedCount}/${st.totalCount})` : 'Not Installed';
		badge.className = 'installer-badge is-pending';
		statusEl.textContent = isResume
			? `Core client files partially downloaded (${st.installedCount}/${st.totalCount} complete) — tap Resume to continue`
			: 'Core client files ready to download for faster loading';
		btnInstall.textContent = isResume ? 'Resume Download' : 'Download Client Files';
		btnInstall.style.display = 'inline-flex';
		btnInstall.disabled = false;
		btnUninstall.style.display = isResume ? 'inline-flex' : 'none';
	}

	if (apkOutdated && APK_DOWNLOAD_URL) {
		badge.textContent = `APK v${LATEST_APK_VERSION} Ready`;
		badge.className = 'installer-badge is-pending';
		statusEl.textContent = `New MobileRAGNAPH APK v${LATEST_APK_VERSION} is available — tap Update APK to install.`;
	}
}

/**
 * Initialize
 */
Intro.init = function init() {
	if (!Configs.get('servers')) {
		Configs.set('_serverEditMode', true);
	}

	// Inject Google Fonts if not already present
	if (!document.querySelector('link[href*="Cinzel"]')) {
		const link = document.createElement('link');
		link.rel = 'stylesheet';
		link.href =
			'https://fonts.googleapis.com/css2?family=Cinzel:wght@400;600;700&family=Inter:wght@300;400;500;600&display=swap';
		document.head.appendChild(link);
	}

	const root = this._shadow;

	// ── Settings overlay ──
	const settingsOverlay = root.querySelector('.overlay.settings');
	const btnSettings = root.querySelector('.btn_settings');

	if (btnSettings && settingsOverlay) {
		const openSettings = () => {
			cancelAutoStart();
			Preferences.load(root);
			const autoEl = root.querySelector('.autostart');
			if (autoEl) autoEl.checked = isAutoStartEnabled();
			const noMp3El = root.querySelector('.nomp3_setting');
			if (noMp3El) noMp3El.checked = SafariSafeMode.isNoMp3Active();
			const themeEl = root.querySelector('.ui_theme_select');
			if (themeEl) themeEl.value = ThemeManager.getTheme();
			showOverlay(settingsOverlay);
		};
		btnSettings.addEventListener('click', openSettings);
		const cachedPillBtn = root.querySelector('.cached-pill');
		if (cachedPillBtn) {
			cachedPillBtn.addEventListener('click', openSettings);
		}

		settingsOverlay.addEventListener('click', e => {
			if (e.target === settingsOverlay) {
				hideOverlay(settingsOverlay);
			}
		});
	}

	// ── Safari Low-Memory Mode toggle chips ──
	const safeCardEl = root.querySelector('.safari-safe-card');
	if (safeCardEl) {
		safeCardEl.querySelectorAll('.safe-chip').forEach(btn => {
			btn.addEventListener('click', () => {
				cancelAutoStart();
				const key = btn.dataset.safeKey;
				const st = SafariSafeMode.getState();
				if (key === 'noVideo') {
					SafariSafeMode.setNoVideo(!st.noVideo);
					const canvas = root.querySelector('canvas');
					if (canvas) Particle.init(36, canvas);
				} else if (key === 'veryLowGraphics') {
					SafariSafeMode.setVeryLowGraphics(!st.veryLowGraphics);
				} else if (key === 'greyMap') {
					SafariSafeMode.setGreyMap(!st.greyMap);
				} else if (key === 'noMp3') {
					SafariSafeMode.setNoMp3(!st.noMp3);
				} else if (key === 'noSfx') {
					SafariSafeMode.setNoSfx(!st.noSfx);
				} else if (key === 'noEffects') {
					SafariSafeMode.setNoEffects(!st.noEffects);
				}
				syncSafariSafeCard(root);
			});
		});
	}

	// ── Client Installer buttons ──
	const btnInstall = root.querySelector('.btn_install:not(.btn_apk_update)');
	const btnCancel = root.querySelector('.btn_cancel_install');
	const btnUninstall = root.querySelector('.btn_uninstall');
	const btnPlay = root.querySelector('.btn_play');
	const progWrap = root.querySelector('.installer-progress');
	const progFill = root.querySelector('.installer-progress-fill');
	const progFile = root.querySelector('.installer-progress-file');
	const progStats = root.querySelector('.installer-progress-stats');
	const statusEl = root.querySelector('.installer-status');
	const badge = root.querySelector('.installer-badge');

	if (btnInstall) {
		btnInstall.addEventListener('click', async () => {
			if (!isAllowedClient()) {
				if (APK_DOWNLOAD_URL) {
					window.location.href = APK_DOWNLOAD_URL;
				} else {
					lockUiForBlockedBrowser(root);
				}
				return;
			}
			if (_isInstalling) return;
			_isInstalling = true;

			btnInstall.disabled = true;
			btnUninstall.style.display = 'none';
			btnCancel.style.display = 'inline-flex';
			btnPlay.disabled = true;
			progWrap.style.display = 'block';
			progFill.style.width = '0%';
			badge.textContent = 'Downloading';
			badge.className = 'installer-badge is-working';
			statusEl.textContent = 'Downloading core client files...';
			progFile.textContent = 'Downloading core client files';
			progStats.textContent = '';

			// Pause canvas particle loop while Android writes to OPFS
			Particle.stop();

			try {
				await WebInstaller.install(p => {
					const pctText = p.percent >= 0 ? `${p.percent.toFixed(1)}%` : '...';
					progFill.style.width = p.percent >= 0 ? `${p.percent.toFixed(1)}%` : '100%';
					progFile.textContent = `Downloading core client files (${p.fileIndex}/${p.fileCount})`;
					const totalStr = p.total > 0 ? ` / ${WebInstaller.formatBytes(p.total)}` : '';
					if (p.retryInfo) {
						progStats.textContent = `${WebInstaller.formatBytes(p.received)}${totalStr} (${pctText}) · Retrying ${p.retryInfo.attempt}/${p.retryInfo.maxAttempts}`;
						statusEl.textContent = `Network hiccup — auto-retrying (${p.retryInfo.attempt}/${p.retryInfo.maxAttempts})...`;
					} else {
						const speedStr = p.bytesPerSec > 0 ? ` · ${WebInstaller.formatBytes(p.bytesPerSec)}/s` : '';
						progStats.textContent = `${WebInstaller.formatBytes(p.received)}${totalStr} (${pctText})${speedStr}`;
						statusEl.textContent = `Downloading core client files (${p.fileIndex}/${p.fileCount})...`;
					}
				});
				await refreshInstallerUI(root, false);
			} catch (err) {
				const aborted = err && err.name === 'AbortError';
				await refreshInstallerUI(root, false);
				statusEl.textContent = aborted
					? 'Download paused. Click Download to resume.'
					: `Download failed: ${err && err.message ? err.message : 'Network/CORS error'}`;
			} finally {
				_isInstalling = false;
				if (!isAllowedClient()) {
					lockUiForBlockedBrowser(root);
				} else if (needsApkUpdate() && FORCE_APK_UPDATE) {
					if (btnPlay) btnPlay.disabled = true;
				} else if (REQUIRE_INSTALLED_TO_START) {
					const stNow = await WebInstaller.getStatus(false);
					if (btnPlay) btnPlay.disabled = !stNow.ready;
				} else if (btnPlay) {
					btnPlay.disabled = false;
				}
				const canvas = root.querySelector('canvas');
				if (canvas && this._host && this._host.parentNode) {
					Particle.init(36, canvas);
				}
			}
		});
	}

	if (btnCancel) {
		btnCancel.addEventListener('click', () => {
			WebInstaller.cancel();
		});
	}

	if (btnUninstall) {
		btnUninstall.addEventListener('click', async () => {
			if (_isInstalling) return;
			statusEl.textContent = 'Removing cached client files...';
			await WebInstaller.uninstall();
			await refreshInstallerUI(root, false);
		});
	}

	// ── Quality slider ──
	const qualityInput = root.querySelector('.quality');
	if (qualityInput) {
		qualityInput.addEventListener('input', function () {
			root.querySelector('.quality_result').textContent = this.value + '%';
		});
	}

	// ── Clean cache (clears both legacy FileSystem and OPFS WebInstaller) ──
	const cleanBtn = root.querySelector('.clean');
	if (cleanBtn) {
		cleanBtn.addEventListener('click', async function () {
			this.style.display = 'none';
			const status = root.querySelector('.clean-status');
			status.innerHTML = '<i>Cleaning cache...</i>';

			await WebInstaller.uninstall();
			await refreshInstallerUI(root, false);

			try {
				FileSystem.cleanup(() => {
					status.innerHTML = '';
					const msg = root.querySelector('.msg');
					if (msg) msg.textContent = '';
				});
			} catch (_e) {
				status.innerHTML = '';
				const msg = root.querySelector('.msg');
				if (msg) msg.textContent = '';
			}
		});
	}

	// ── Stop propagation on interactive elements inside overlays ──
	root.querySelectorAll('.overlay').forEach(overlay => {
		overlay.addEventListener('click', e => {
			const tag = e.target.tagName;
			if (tag === 'INPUT' || tag === 'A' || tag === 'BUTTON' || tag === 'SELECT') {
				if (tag === 'INPUT' && e.target.type === 'text') {
					e.target.select();
				}
				e.stopImmediatePropagation();
			}
		});
	});

	// ── Hide server edit if not in edit mode ──
	if (!Configs.get('_serverEditMode')) {
		const se = root.querySelector('.serveredit');
		if (se) se.style.display = 'none';
	}

	// ── Volume sliders ──
	const bgmInput = root.querySelector('.bgmvol');
	if (bgmInput) {
		bgmInput.addEventListener('input', function () {
			root.querySelector('.bgmvol_result').textContent = this.value + '%';
		});
	}
	const soundInput = root.querySelector('.soundvol');
	if (soundInput) {
		soundInput.addEventListener('input', function () {
			root.querySelector('.soundvol_result').textContent = this.value + '%';
		});
	}

	// ── Add server ──
	const btnAdd = root.querySelector('.btn_add');
	if (btnAdd) {
		btnAdd.addEventListener('click', () => {
			const tbody = root.querySelector('.servers');
			const count = tbody.querySelectorAll('tr').length;
			const tr = document.createElement('tr');
			tr.innerHTML =
				'<td><input type="text" class="display" value="Server ' +
				count +
				'"/></td>' +
				'<td><input type="text" class="address" value="127.0.0.1:6900"/></td>' +
				'<td><input type="text" class="version" value="22"/></td>' +
				'<td><input type="text" class="langtype" value="12"/></td>' +
				'<td><input type="text" class="packetver" value="auto"/></td>' +
				'<td><button type="button" class="btn_delete">\u00D7</button></td>';
			tbody.appendChild(tr);
			tr.querySelector('input').focus();
		});
	}

	// ── Save settings ──
	const btnSave = root.querySelector('.btn_save');
	if (btnSave) {
		btnSave.addEventListener('click', () => {
			const autoEl = root.querySelector('.autostart');
			if (autoEl) setAutoStartEnabled(!!autoEl.checked);
			const noMp3El = root.querySelector('.nomp3_setting');
			Preferences.save(root);
			if (noMp3El) {
				SafariSafeMode.setNoMp3(!!noMp3El.checked);
				syncSafariSafeCard(root);
			}
			const themeEl = root.querySelector('.ui_theme_select');
			if (themeEl) {
				ThemeManager.setTheme(themeEl.value);
			}
			const overlays = root.querySelectorAll('.overlay');
			overlays.forEach(o => {
				if (o.style.display !== 'none') {
					hideOverlay(o);
				}
			});
		});
	}

	// ── Delete server (event delegation) ──
	const serversBody = root.querySelector('.servers');
	if (serversBody) {
		serversBody.addEventListener('click', e => {
			if (e.target.classList.contains('btn_delete')) {
				e.target.closest('tr').remove();
			}
		});
	}

	// ── Start roBrowser (auto-mounts OPFS-installed GRFs + any manual drops) ──
	if (btnPlay) {
		btnPlay.addEventListener('click', async () => {
			if (!isAllowedClient()) {
				lockUiForBlockedBrowser(root);
				return;
			}
			if (needsApkUpdate() && FORCE_APK_UPDATE) {
				if (APK_DOWNLOAD_URL) {
					window.location.href = APK_DOWNLOAD_URL;
				}
				return;
			}
			if (_isInstalling) return;
			if (REQUIRE_INSTALLED_TO_START) {
				const stCheck = await WebInstaller.getStatus(false);
				if (stCheck.configured && !stCheck.ready) {
					btnPlay.disabled = true;
					return;
				}
			}
			showOverlay(root.querySelector('.overlay.loading'));

			const manualNames = new Set(Intro.files.map(f => (f.fullPath || f.name).toLowerCase()));
			const installedFiles = await WebInstaller.getInstalledFiles();
			const mergedFiles = [...Intro.files];

			for (const file of installedFiles) {
				const key = (file.fullPath || file.name).toLowerCase();
				if (!manualNames.has(key)) {
					mergedFiles.push(file);
				}
			}

			Intro.onFilesSubmit(mergedFiles);
		});
	}
};

/**
 * Once appended to body
 */
Intro.onAppend = function onAppend() {
	const root = this._shadow;

	// Make host cover the full viewport
	this._host.style.position = 'fixed';
	this._host.style.top = '0';
	this._host.style.left = '0';
	this._host.style.width = '100%';
	this._host.style.height = '100%';
	this._host.style.zIndex = '9999';

	// Can't resize the window if it's not a popup
	if (!Context.Is.POPUP) {
		const res = root.querySelector('.resolution');
		if (res) res.style.display = 'none';
	}

	// Show cached file size
	const cleanBtn = root.querySelector('.clean');
	if (cleanBtn) cleanBtn.style.display = 'none';

	FileSystem.getSize(used => {
		if (!used) return;
		const msgEl = root.querySelector('.msg');
		if (msgEl) msgEl.textContent = WebInstaller.formatBytes(used) + ' saved';
		if (cleanBtn) cleanBtn.style.display = 'inline-block';
	});

	// Lock immediately if blocked browser (before any async check completes)
	if (!isAllowedClient()) {
		lockUiForBlockedBrowser(root);
	} else {
		syncSafariSafeCard(root);
		// Check OPFS installed state
		refreshInstallerUI(root, true);
	}

	// Wait for background image and fonts, then remove the HTML preloader.
	let particleReady = false;
	let fontsReady = false;
	let preloaderRemoved = false;

	function checkReady() {
		if (!preloaderRemoved && particleReady && fontsReady) {
			preloaderRemoved = true;
			roInitSpinner.remove();
		}
	}

	Particle.init(36, root.querySelector('canvas'), () => {
		particleReady = true;
		checkReady();
	});

	document.fonts.ready.then(() => {
		fontsReady = true;
		checkReady();
	});
};

/**
 * Once removed
 */
Intro.onRemove = function onRemove() {
	cancelAutoStart();
	WebInstaller.cancel();
	Particle.stop();

	// Free fullscreen Intro 2D canvas backing store in Safari WebKit
	if (SafariSafeMode.isLowMemoryActive() && this._shadow) {
		const c = this._shadow.querySelector('canvas');
		if (c) {
			c.width = 1;
			c.height = 1;
		}
	}

	// Hide all overlays
	this._shadow.querySelectorAll('.overlay').forEach(o => {
		o.style.display = 'none';
		o.style.opacity = '0';
	});
};

/**
 * Process file input (click to browse)
 */
function processFileInput(input) {
	if (!input.files || !input.files.length) return;

	const files = input.files;
	const token =
		'webkitRelativePath' in files[0] ? 'webkitRelativePath' : 'relativePath' in files[0] ? 'relativePath' : null;

	if (token) {
		const baseFolder = /^[^(\/|\\)]+(\/|\\)/;
		for (let i = 0; i < files.length; i++) {
			files[i].fullPath = files[i][token].replace(baseFolder, '');
		}
	}

	addFiles(files);
}

/**
 * Process drop event (drag & drop)
 */
function processDropEvent(event) {
	const data = event.dataTransfer;
	if (!data) return;

	let _dir_count = 0,
		_dir_loaded = 0;
	let _file_count = 0,
		_file_loaded = 0;
	const _files = [];

	function recursiveReader(entry, skip) {
		if (entry.isFile) {
			++_file_count;
			entry.file(file => {
				file.fullPath = entry.fullPath.substr(skip);
				_files.push(file);
				if (++_file_loaded === _file_count && _dir_loaded === _dir_count) {
					addFiles(_files);
				}
			});
		} else if (entry.isDirectory) {
			++_dir_count;
			entry.createReader().readEntries(entries => {
				for (let i = 0; i < entries.length; i++) {
					recursiveReader(entries[i], skip);
				}
				if (++_dir_loaded === _dir_count && _file_loaded === _file_count) {
					addFiles(_files);
				}
			});
		}
	}

	if (data.items && data.items.length && data.items[0].webkitGetAsEntry) {
		let skip = 1;
		const entry = data.items[0].webkitGetAsEntry();
		if (data.items.length === 1 && entry.isDirectory) {
			skip = entry.fullPath.split('/')[1].length + 2;
		}
		for (let i = 0; i < data.items.length; i++) {
			recursiveReader(data.items[i].webkitGetAsEntry(), skip);
		}
	} else if (data.files) {
		addFiles(data.files);
	}
}

/**
 * Add files to the list and update UI
 */
function addFiles(files) {
	if (!files.length) return;
	Intro.files.push.apply(Intro.files, files);
	const msgEl = querySelector('.msg');
	if (msgEl) msgEl.textContent = Intro.files.length + ' files selected';
}

/**
 * Callback to be used externally
 */
Intro.onFilesSubmit = function OnFilesSubmit() {};

/**
 * Store component and return it
 */
export default UIManager.addComponent(Intro);