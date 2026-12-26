/**
 * UI/Components/MobileUI/ExpPopup.js
 *
 * Floating overhead Base/Job EXP gain popup with pop-in glow & spark effect
 */

import Session from 'Engine/SessionStorage.js';
import Camera from 'Renderer/Camera.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';

const STYLE_ID = 'ro-exp-popup-style';
const LAYER_ID = 'ro-exp-popup-layer';
const POPUP_DURATION_MS = 1450;
const FLOAT_RISE_PX = 52;
const MAX_ACTIVE_POPUPS = 6;

const CSS_TEXT = `
#${LAYER_ID} {
	position: fixed;
	inset: 0;
	pointer-events: none;
	overflow: hidden;
	z-index: 25;
	user-select: none;
	-webkit-user-select: none;
}

.ro-exp-popup {
	position: fixed;
	left: 0;
	top: 0;
	pointer-events: none;
	will-change: transform, opacity;
	white-space: nowrap;
}

.ro-exp-inner {
	position: relative;
	display: inline-flex;
	align-items: baseline;
	gap: 5px;
	transform: translate(-50%, -100%);
	font-family: 'Verdana', 'Segoe UI', 'Inter', sans-serif;
	font-size: 14.5px;
	font-weight: 900;
	letter-spacing: 0.3px;
	font-variant-numeric: tabular-nums;
	animation: roExpPopAnim ${POPUP_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
}

.ro-exp-glow {
	position: absolute;
	left: 50%;
	top: 50%;
	width: 125%;
	height: 155%;
	transform: translate(-50%, -50%);
	border-radius: 999px;
	pointer-events: none;
	opacity: 0;
	animation: roExpFlash 520ms ease-out forwards;
}

.ro-exp-popup.is-base .ro-exp-glow {
	background: radial-gradient(ellipse at center, rgba(56, 189, 248, 0.55) 0%, rgba(56, 189, 248, 0) 72%);
}

.ro-exp-popup.is-job .ro-exp-glow {
	background: radial-gradient(ellipse at center, rgba(251, 191, 36, 0.52) 0%, rgba(251, 191, 36, 0) 72%);
}

.ro-exp-label {
	position: relative;
	text-shadow:
		-1.5px -1.5px 0 #000,
		1.5px -1.5px 0 #000,
		-1.5px 1.5px 0 #000,
		1.5px 1.5px 0 #000,
		0 -1.5px 0 #000,
		0 1.5px 0 #000,
		-1.5px 0 0 #000,
		1.5px 0 0 #000,
		0 2px 6px rgba(0, 0, 0, 0.95);
}

.ro-exp-popup.is-base .ro-exp-label {
	color: #46b5ff;
	filter: drop-shadow(0 0 6px rgba(56, 189, 248, 0.65));
}

.ro-exp-popup.is-job .ro-exp-label {
	color: #fbbf24;
	filter: drop-shadow(0 0 6px rgba(251, 191, 36, 0.6));
}

.ro-exp-val {
	position: relative;
	color: #ffffff;
	text-shadow:
		-1.5px -1.5px 0 #000,
		1.5px -1.5px 0 #000,
		-1.5px 1.5px 0 #000,
		1.5px 1.5px 0 #000,
		0 -1.5px 0 #000,
		0 1.5px 0 #000,
		-1.5px 0 0 #000,
		1.5px 0 0 #000,
		0 2px 6px rgba(0, 0, 0, 0.95);
}

.ro-exp-spark {
	position: absolute;
	left: 50%;
	top: 50%;
	width: 5px;
	height: 5px;
	border-radius: 50%;
	pointer-events: none;
	animation: roExpSpark 680ms ease-out forwards;
}

.ro-exp-popup.is-base .ro-exp-spark {
	background: #bae6fd;
	box-shadow: 0 0 7px 2px rgba(56, 189, 248, 0.95);
}

.ro-exp-popup.is-job .ro-exp-spark {
	background: #fef08a;
	box-shadow: 0 0 7px 2px rgba(251, 191, 36, 0.95);
}

@keyframes roExpPopAnim {
	0% {
		opacity: 0;
		transform: translate(-50%, -100%) scale(0.62);
	}
	12% {
		opacity: 1;
		transform: translate(-50%, -100%) scale(1.14);
	}
	22% {
		opacity: 1;
		transform: translate(-50%, -100%) scale(1);
	}
	76% {
		opacity: 1;
		transform: translate(-50%, -100%) scale(1);
	}
	100% {
		opacity: 0;
		transform: translate(-50%, -100%) scale(0.95);
	}
}

@keyframes roExpFlash {
	0% {
		opacity: 0.95;
		transform: translate(-50%, -50%) scale(0.65);
	}
	100% {
		opacity: 0;
		transform: translate(-50%, -50%) scale(1.35);
	}
}

@keyframes roExpSpark {
	0% {
		opacity: 1;
		transform: translate(-50%, -50%) translate(0px, 0px) scale(1);
	}
	100% {
		opacity: 0;
		transform: translate(-50%, -50%) translate(var(--sx), var(--sy)) scale(0.15);
	}
}
`;

let _layer = null;
let _rafId = null;
let _hookRetryTimer = null;
let _pendingTimers = [];
const _active = [];

// Automatic BasicInfo tracker state
let _trackedGid = -1;
let _lastBaseExp = -1;
let _lastBaseNext = -1;
let _lastJobExp = -1;
let _lastJobNext = -1;
const _lastPacketShowAt = { base: 0, job: 0 };

function ensureLayer() {
	if (!document.getElementById(STYLE_ID)) {
		const style = document.createElement('style');
		style.id = STYLE_ID;
		style.textContent = CSS_TEXT;
		document.head.appendChild(style);
	}
	if (!_layer || !_layer.isConnected) {
		_layer = document.getElementById(LAYER_ID);
		if (!_layer) {
			_layer = document.createElement('div');
			_layer.id = LAYER_ID;
			document.body.appendChild(_layer);
		}
	}
	return _layer;
}

function projectHeadToScreen(mapX, mapY, mapZ) {
	const mv = Camera.modelView;
	const pr = Camera.projection;
	if (!mv || !pr) {
		return null;
	}

	const wx = mapX + 0.5;
	const wy = -(mapZ + 2.8);
	const wz = mapY + 0.5;

	const vx = mv[0] * wx + mv[4] * wy + mv[8] * wz + mv[12];
	const vy = mv[1] * wx + mv[5] * wy + mv[9] * wz + mv[13];
	const vz = mv[2] * wx + mv[6] * wy + mv[10] * wz + mv[14];
	const vw = mv[3] * wx + mv[7] * wy + mv[11] * wz + mv[15];

	const cx = pr[0] * vx + pr[4] * vy + pr[8] * vz + pr[12] * vw;
	const cy = pr[1] * vx + pr[5] * vy + pr[9] * vz + pr[13] * vw;
	const cw = pr[3] * vx + pr[7] * vy + pr[11] * vz + pr[15] * vw;

	if (cw <= 0.0001) {
		return null;
	}

	const width = Renderer.width || window.innerWidth;
	const height = Renderer.height || window.innerHeight;

	return {
		x: ((cx / cw) * 0.5 + 0.5) * width,
		y: (0.5 - (cy / cw) * 0.5) * height - 22
	};
}

function getAnchorPosition(item) {
	const player = Session.Entity;
	if (player && player.position) {
		item.worldX = player.position[0];
		item.worldY = player.position[1];
		item.worldZ = player.position[2] || 0;
	}
	return projectHeadToScreen(item.worldX, item.worldY, item.worldZ);
}

function stepAnimation() {
	const now = performance.now();

	for (let i = _active.length - 1; i >= 0; i--) {
		const item = _active[i];
		const elapsed = now - item.createdAt;
		if (elapsed >= POPUP_DURATION_MS) {
			item.el.remove();
			_active.splice(i, 1);
			continue;
		}

		const pt = getAnchorPosition(item);
		if (!pt) {
			item.el.style.visibility = 'hidden';
			continue;
		}

		const t = Math.min(1, elapsed / POPUP_DURATION_MS);
		const easeOut = 1 - Math.pow(1 - t, 3);
		const y = pt.y + item.stackOffsetY - easeOut * FLOAT_RISE_PX;

		item.el.style.visibility = 'visible';
		item.el.style.transform = `translate3d(${pt.x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
	}

	if (_active.length > 0) {
		_rafId = requestAnimationFrame(stepAnimation);
	} else {
		_rafId = null;
	}
}

function spawnPopup(amount, isJob, stackOffsetY) {
	if (!Session.Playing || !Session.Entity) {
		return;
	}

	const layer = ensureLayer();

	while (_active.length >= MAX_ACTIVE_POPUPS) {
		const oldest = _active.shift();
		oldest.el.remove();
	}

	const formatted = Math.floor(amount).toLocaleString('en-US');
	const el = document.createElement('div');
	el.className = `ro-exp-popup ${isJob ? 'is-job' : 'is-base'}`;

	const sparks = [
		{ sx: '-34px', sy: '-18px' },
		{ sx: '36px', sy: '-16px' },
		{ sx: '-18px', sy: '-30px' },
		{ sx: '22px', sy: '-28px' }
	];
	const sparksHtml = sparks
		.map(s => `<span class="ro-exp-spark" style="--sx:${s.sx};--sy:${s.sy};"></span>`)
		.join('');

	el.innerHTML =
		`<div class="ro-exp-inner">` +
		`<span class="ro-exp-glow"></span>` +
		sparksHtml +
		`<span class="ro-exp-label">${isJob ? 'Job EXP' : 'Base EXP'}</span>` +
		`<span class="ro-exp-val">+${formatted}</span>` +
		`</div>`;

	const player = Session.Entity;
	const item = {
		el,
		isJob,
		createdAt: performance.now(),
		stackOffsetY,
		worldX: player.position[0],
		worldY: player.position[1],
		worldZ: player.position[2] || 0
	};

	const pt = getAnchorPosition(item);
	if (pt) {
		el.style.transform = `translate3d(${pt.x.toFixed(1)}px, ${(pt.y + stackOffsetY).toFixed(1)}px, 0)`;
	}

	layer.appendChild(el);
	_active.push(item);

	if (_rafId === null) {
		_rafId = requestAnimationFrame(stepAnimation);
	}
}

function handleBasicInfoUpdate(type, val1, val2) {
	if (!Session.Playing || !Session.Entity) {
		return;
	}
	const gid = Session.Entity.GID;
	if (gid !== _trackedGid) {
		_trackedGid = gid;
		_lastBaseExp = -1;
		_lastBaseNext = -1;
		_lastJobExp = -1;
		_lastJobNext = -1;
	}

	if (type === 'bexp' || type === 'base_exp') {
		const cur = Number(val1);
		const max = Number(val2);
		if (!Number.isFinite(cur) || cur < 0) {
			return;
		}
		if (_lastBaseExp >= 0) {
			let delta = 0;
			if (max === _lastBaseNext || _lastBaseNext <= 0) {
				delta = cur - _lastBaseExp;
			} else if (cur < _lastBaseExp && _lastBaseNext > _lastBaseExp) {
				// Level-up carry over
				delta = _lastBaseNext - _lastBaseExp + cur;
			}
			if (delta > 0) {
				ExpPopup.show(delta, false, 'basicinfo');
			}
		}
		_lastBaseExp = cur;
		if (Number.isFinite(max) && max > 0) {
			_lastBaseNext = max;
		}
		return;
	}

	if (type === 'jexp' || type === 'job_exp') {
		const cur = Number(val1);
		const max = Number(val2);
		if (!Number.isFinite(cur) || cur < 0) {
			return;
		}
		if (_lastJobExp >= 0) {
			let delta = 0;
			if (max === _lastJobNext || _lastJobNext <= 0) {
				delta = cur - _lastJobExp;
			} else if (cur < _lastJobExp && _lastJobNext > _lastJobExp) {
				delta = _lastJobNext - _lastJobExp + cur;
			}
			if (delta > 0) {
				ExpPopup.show(delta, true, 'basicinfo');
			}
		}
		_lastJobExp = cur;
		if (Number.isFinite(max) && max > 0) {
			_lastJobNext = max;
		}
	}
}

function tryHookBasicInfo(retriesLeft = 15) {
	const comp = UIManager.getComponent('BasicInfo');
	const ui = comp && typeof comp.getUI === 'function' ? comp.getUI() || comp : comp;

	if (ui && typeof ui.update === 'function') {
		if (!ui.update.__expPopupWrapped) {
			const origUpdate = ui.update;
			const wrapped = function expPopupWrappedUpdate(type, val1, val2) {
				const res = origUpdate.apply(this, arguments);
				try {
					handleBasicInfoUpdate(type, val1, val2);
				} catch (_e) {}
				return res;
			};
			wrapped.__expPopupWrapped = true;
			ui.update = wrapped;
		}
		return;
	}

	if (retriesLeft > 0) {
		_hookRetryTimer = setTimeout(() => tryHookBasicInfo(retriesLeft - 1), 800);
	}
}

const ExpPopup = {
	init() {
		ensureLayer();
		tryHookBasicInfo();
	},

	onAppend() {
		ensureLayer();
		if (!_hookRetryTimer) {
			tryHookBasicInfo();
		}
	},

	/**
	 * Display floating EXP text over the player
	 *
	 * @param {number} amount
	 * @param {boolean} [isJob=false]
	 * @param {'packet'|'basicinfo'} [source='packet']
	 */
	show(amount, isJob = false, source = 'packet') {
		const num = Number(amount);
		if (!Number.isFinite(num) || num <= 0) {
			return;
		}

		const now = Date.now();
		const kind = isJob ? 'job' : 'base';

		// Deduplicate if both ZC_NOTIFY_EXP and BasicInfo.update fire for the same kill
		if (source === 'packet') {
			_lastPacketShowAt[kind] = now;
		} else if (now - _lastPacketShowAt[kind] < 400) {
			return;
		}

		// Cascade Job EXP right underneath Base EXP with a brief stagger
		const recentBase = _active.some(a => !a.isJob && performance.now() - a.createdAt < 260);
		if (isJob && recentBase) {
			const tid = setTimeout(() => spawnPopup(num, true, 22), 110);
			_pendingTimers.push(tid);
			return;
		}

		// Slight vertical cascade for rapid AoE multi-kills
		const recentSameCount = _active.filter(
			a => a.isJob === isJob && performance.now() - a.createdAt < 450
		).length;
		const stackOffsetY = (isJob ? 22 : 0) - recentSameCount * 20;

		spawnPopup(num, isJob, stackOffsetY);
	},

	destroy() {
		if (_hookRetryTimer) {
			clearTimeout(_hookRetryTimer);
			_hookRetryTimer = null;
		}
		while (_pendingTimers.length) {
			clearTimeout(_pendingTimers.pop());
		}
		if (_rafId !== null) {
			cancelAnimationFrame(_rafId);
			_rafId = null;
		}
		while (_active.length) {
			_active.pop().el.remove();
		}
		_trackedGid = -1;
		_lastBaseExp = -1;
		_lastBaseNext = -1;
		_lastJobExp = -1;
		_lastJobNext = -1;
	}
};

export default ExpPopup;