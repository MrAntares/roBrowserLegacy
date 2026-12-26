/**
 * UI/Background.js
 *
 * Background Manager
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import Configs from 'Core/Configs.js';
import { animateElement } from 'Utils/HtmlHelper.js';

/**
 * @var {HTMLElement} Background overlay (used for transition)
 */
const _overlay = document.createElement('div');
Object.assign(_overlay.style, {
	position: 'fixed',
	top: '0',
	left: '0',
	zIndex: '1010',
	backgroundColor: '#060810',
	opacity: '0',
	pointerEvents: 'none'
});

const _container = document.createElement('div');
Object.assign(_container.style, {
	position: 'fixed',
	top: '0',
	left: '0',
	zIndex: '1',
	width: '100%',
	height: '100%',
	backgroundColor: '#060810',
	overflow: 'hidden',
	pointerEvents: 'none'
});

const _bgLayer = document.createElement('div');
Object.assign(_bgLayer.style, {
	position: 'absolute',
	inset: '0',
	width: '100%',
	height: '100%',
	backgroundImage: 'url("./login_bg.jpg")',
	backgroundPosition: 'center center',
	backgroundSize: 'cover',
	backgroundRepeat: 'no-repeat'
});

const _scrimLayer = document.createElement('div');
Object.assign(_scrimLayer.style, {
	position: 'absolute',
	inset: '0',
	width: '100%',
	height: '100%',
	background:
		'radial-gradient(circle at center, rgba(15, 23, 42, 0.42) 0%, rgba(15, 23, 42, 0.68) 100%)'
});

_container.appendChild(_bgLayer);
_container.appendChild(_scrimLayer);

/**
 * @var {HTMLCanvasElement} Background canvas element
 */
const _canvas = document.createElement('canvas');
Object.assign(_canvas.style, {
	position: 'fixed',
	top: '0',
	left: '0',
	zIndex: '2',
	pointerEvents: 'none'
});

/**
 * @var {CanvasRenderingContext2D} Background context
 */
const _ctx = _canvas.getContext('2d');

/**
 * Optional logo image for loading screens
 */
const _logoImg = new Image();
_logoImg.decoding = 'async';
_logoImg.src = './logo2.png';
let _logoReady = false;
_logoImg.onload = () => {
	_logoReady = true;
	render();
};

/**
 * Pending fade-in callback so switching tabs mid-transition never freezes map loading
 */
let _pendingCallback = null;

/**
 * Draw rounded rectangle helper on canvas
 */
function roundRectPath(ctx, x, y, w, h, r) {
	const radius = Math.min(r, w / 2, h / 2);
	ctx.beginPath();
	ctx.moveTo(x + radius, y);
	ctx.arcTo(x + w, y, x + w, y + h, radius);
	ctx.arcTo(x + w, y + h, x, y + h, radius);
	ctx.arcTo(x, y + h, x, y, radius);
	ctx.arcTo(x, y, x + w, y, radius);
	ctx.closePath();
}

/**
 * Render background overlay elements (logo + dark-glass gold progress bar)
 */
function render() {
	if (!_canvas.width || !_canvas.height) {
		return;
	}

	_ctx.clearRect(0, 0, _canvas.width, _canvas.height);

	if (Background._progress > -1) {
		const barWidth = Math.min(360, Math.floor(_canvas.width * 0.72));
		const barHeight = 18;
		const x = Math.floor((_canvas.width - barWidth) * 0.5);
		const y = Math.floor(_canvas.height * 0.82);
		const pct = Math.max(0, Math.min(100, Background._progress));

		const isMinimal = !!(typeof window !== 'undefined' && window.ROThemeManager && window.ROThemeManager.isMinimal());

		_ctx.save();
		if (!isMinimal) {
			// Light-blue frosted progress card positioned cleanly below banner artwork
			const padX = 16;
			const padY = 12;
			const cardX = x - padX;
			const cardY = y - padY;
			const cardW = barWidth + padX * 2;
			const cardH = barHeight + padY * 2;

			roundRectPath(_ctx, cardX, cardY, cardW, cardH, 14);
			_ctx.fillStyle = 'rgba(240, 249, 255, 0.88)';
			_ctx.fill();
			_ctx.lineWidth = 1.5;
			_ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
			_ctx.stroke();
		}

		// Track background
		roundRectPath(_ctx, x, y, barWidth, barHeight, 9);
		_ctx.fillStyle = isMinimal ? 'rgba(6, 12, 22, 0.52)' : 'rgba(12, 74, 110, 0.22)';
		_ctx.fill();
		if (isMinimal) {
			_ctx.lineWidth = 1;
			_ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
			_ctx.stroke();
		}

		// Arcane cyan / sky-blue fill
		const fillW = Math.floor((pct / 100) * barWidth);
		if (fillW > 0) {
			const grad = _ctx.createLinearGradient(x, y, x + barWidth, y);
			grad.addColorStop(0, '#0284c7');
			grad.addColorStop(0.55, '#38bdf8');
			grad.addColorStop(1, '#7dd3fc');

			_ctx.save();
			roundRectPath(_ctx, x, y, barWidth, barHeight, 9);
			_ctx.clip();
			_ctx.fillStyle = grad;
			_ctx.fillRect(x, y, fillW, barHeight);
			_ctx.restore();
		}

		// Percentage label
		_ctx.font = '800 11.5px "Inter", "Segoe UI", sans-serif';
		_ctx.textAlign = 'center';
		_ctx.textBaseline = 'middle';
		const label = `Loading ${pct}%`;
		const textX = x + barWidth * 0.5;
		const textY = y + barHeight * 0.5 + 0.5;

		_ctx.fillStyle = isMinimal || pct >= 48 ? '#ffffff' : '#082f49';
		if (isMinimal || pct >= 48) {
			_ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
			_ctx.shadowBlur = 4;
		}
		_ctx.fillText(label, textX, textY);
		_ctx.restore();
	}
}

/**
 * Background Namespace
 */
class Background {
	/**
	 * Background loading progress
	 * @var {number} percent
	 */
	static _progress = -1;

	/**
	 * @var {object|null} current overlay animation handle
	 */
	static _overlayAnim = null;

	/**
	 * @var {Array} loading screen filenames
	 */
	static _loading = [];

	/**
	 * @var {object|null} removal in progress, dropped when a background is set during its fade
	 */
	static _removal = null;

	/**
	 * Initialize Background component
	 *
	 * @param {Array} loading - Array of loading filenames stored in clientinfo.xml
	 */
	static init(loading) {
		Background._progress = 0;
		_canvas.style.zIndex = '1';

		if (loading && Array.isArray(loading)) {
			Background._loading = loading;
		} else {
			Background._loading = ['login_bg.jpg'];
		}

		render();
	}

	/**
	 * Resize the background
	 */
	static resize(width, height) {
		_canvas.width = width;
		_canvas.height = height;
		Object.assign(_overlay.style, { width: width + 'px', height: height + 'px' });
		Object.assign(_container.style, { width: width + 'px', height: height + 'px' });

		render();
	}

	/**
	 * Set background using ./login_bg.jpg
	 *
	 * @param {string|Array<string>} _filename
	 * @param {function} callback once ready (optional)
	 */
	static setImage(_filename, callback) {
		const exist = !!_container.parentNode;
		Background._progress = -1;
		Background._removal = null;
		_container.style.zIndex = '1';
		_canvas.style.zIndex = '1';

		_bgLayer.style.backgroundImage = 'url("./login_bg.jpg")';
		render();

		if (!exist) {
			transition(() => {
				if (!_container.parentNode) {
					document.body.appendChild(_container);
				}
				if (!_canvas.parentNode) {
					document.body.appendChild(_canvas);
				}
				if (callback) {
					callback();
				}
			});
		} else if (callback) {
			callback();
		}
	}

	/**
	 * Helper method for login background filename
	 */
	static getLoginBackgroundName() {
		return 'login_bg.jpg';
	}

	/**
	 * Set login background
	 *
	 * @param {function} callback once displayed (optional)
	 */
	static setLoginBackground(callback) {
		Background.setImage('login_bg.jpg', callback);
	}

	/**
	 * Set map loading screen and initialize progress bar
	 *
	 * @param {function} callback once displayed (optional)
	 */
	static setLoading(callback) {
		const exist = !!_container.parentNode;
		Background._removal = null;
		_bgLayer.style.backgroundImage = 'url("./login_bg.jpg")';

		const finishSetup = () => {
			_container.style.zIndex = '998';
			_canvas.style.zIndex = '999';
			Background.setPercent(0.0);
			if (callback) {
				callback();
			}
		};

		if (!exist) {
			transition(() => {
				if (!_container.parentNode) {
					document.body.appendChild(_container);
				}
				if (!_canvas.parentNode) {
					document.body.appendChild(_canvas);
				}
				finishSetup();
			});
		} else {
			finishSetup();
		}
	}

	/**
	 * Remove background with fade transition
	 *
	 * @param {function} callback once hidden (optional)
	 */
	static remove(callback) {
		const removal = { zIndex: [_container.style.zIndex, _canvas.style.zIndex] };
		Background._removal = removal;

		_container.style.zIndex = '1008';
		_canvas.style.zIndex = '1009';

		transition(() => {
			if (Background._removal !== removal) {
				[_container.style.zIndex, _canvas.style.zIndex] = removal.zIndex;
			} else {
				Background._removal = null;
				_container.style.zIndex = '0';
				_canvas.style.zIndex = '0';
				if (_container.parentNode) {
					_container.parentNode.removeChild(_container);
				}
				if (_canvas.parentNode) {
					_canvas.parentNode.removeChild(_canvas);
				}
			}

			if (callback) {
				callback();
			}
		});
	}

	/**
	 * Update loading progress percentage
	 *
	 * @param {number} percent
	 */
	static setPercent(percent) {
		Background._progress = Math.max(0, Math.min(Math.floor(percent), 100));
		render();
	}
}

/**
 * Flush any in-progress overlay transition immediately when the tab becomes hidden
 */
function flushHiddenTransition() {
	if (!document.hidden) {
		return;
	}

	if (Background._overlayAnim) {
		Background._overlayAnim.stop();
		Background._overlayAnim = null;
	}

	_overlay.style.opacity = '0';
	if (_overlay.parentNode) {
		_overlay.parentNode.removeChild(_overlay);
	}

	if (_pendingCallback) {
		const cb = _pendingCallback;
		_pendingCallback = null;
		cb();
	}
}

if (typeof document !== 'undefined') {
	document.addEventListener('visibilitychange', flushHiddenTransition);
}

/**
 * Play with the overlay
 *
 * @param {function} callback once the overlay completes fade-in
 */
function transition(callback) {
	if (Background._overlayAnim) {
		Background._overlayAnim.stop();
		Background._overlayAnim = null;
	}
	_pendingCallback = null;

	// Skip rAF-driven fade animations when tab is hidden so map reloads never hang
	if (document.hidden) {
		_overlay.style.opacity = '0';
		if (_overlay.parentNode) {
			_overlay.parentNode.removeChild(_overlay);
		}
		if (callback) {
			callback();
		}
		return;
	}

	const transitionDuration = Configs.get('transitionDuration') ? Configs.get('transitionDuration') : 500;

	let duration = transitionDuration;
	if (_overlay.parentNode) {
		if (parseFloat(_overlay.style.opacity) >= 0.99) {
			duration = 1;
		}
	} else {
		_overlay.style.opacity = '0.01';
		document.body.appendChild(_overlay);
	}

	_pendingCallback = callback || null;

	const anim = animateElement(_overlay, { opacity: 1.0 }, duration, () => {
		if (Background._overlayAnim !== anim) {
			return;
		}

		const cb = _pendingCallback;
		_pendingCallback = null;
		if (cb) {
			cb();
		}

		if (Background._overlayAnim !== anim) {
			return;
		}

		if (document.hidden) {
			Background._overlayAnim = null;
			_overlay.style.opacity = '0';
			if (_overlay.parentNode) {
				_overlay.parentNode.removeChild(_overlay);
			}
			return;
		}

		const fadeOutAnim = animateElement(_overlay, { opacity: 0.01 }, transitionDuration, () => {
			if (Background._overlayAnim === fadeOutAnim) {
				Background._overlayAnim = null;
			}
			if (_overlay.parentNode) {
				_overlay.parentNode.removeChild(_overlay);
			}
		});
		Background._overlayAnim = fadeOutAnim;
	});
	Background._overlayAnim = anim;
}

/**
 * Export
 */
export default Background;