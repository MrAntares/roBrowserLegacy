/**
 * UI/Components/Intro/Particle.js
 *
 * Renders the 16:9 background with cover-fit scaling (no stretching),
 * fires Intro's onReady callback so roInitSpinner clears cleanly,
 * and renders glowing lantern-gold / arcane-cyan orbs and 4-point star sparkles.
 */

import bgSrc from './images/background.jpg';
import SafariSafeMode from 'UI/SafariSafeMode.js';

const MIN_PARTICLES = 70;
const COLORS = [
	{ halo: '255, 210, 90', core: '255, 252, 230' },  // lantern gold
	{ halo: '255, 175, 65', core: '255, 245, 215' },  // warm amber
	{ halo: '80, 225, 255', core: '235, 252, 255' },  // arcane rune cyan
	{ halo: '150, 220, 255', core: '245, 252, 255' }  // starlight blue
];

let _canvas = null;
let _ctx = null;
let _rafId = 0;
let _running = false;
let _width = 1280;
let _height = 720;
let _count = MIN_PARTICLES;
let _particles = [];
let _onResize = null;
let _readyCallbacks = [];

const _bg = new Image();
let _bgSettled = false;
let _bgLoaded = false;

function flushReadyCallbacks() {
	if (!_readyCallbacks.length) return;
	const list = _readyCallbacks.splice(0, _readyCallbacks.length);
	for (const cb of list) {
		try {
			cb();
		} catch (_e) {}
	}
}

_bg.onload = () => {
	_bgSettled = true;
	_bgLoaded = true;
	if (SafariSafeMode.isNoVideoActive()) {
		drawBackgroundCover();
	} else {
		drawFrame(0);
	}
	flushReadyCallbacks();
};

_bg.onerror = () => {
	_bgSettled = true;
	_bgLoaded = false;
	console.warn('[Intro] Failed to load background image:', bgSrc);
	drawFrame(0);
	flushReadyCallbacks();
};

_bg.src = bgSrc;

function parseArgs(args) {
	let canvas = null;
	let count = MIN_PARTICLES;
	let onReady = null;

	for (const arg of args) {
		if (!arg) continue;
		if (typeof arg === 'function') {
			onReady = arg;
		} else if (typeof arg === 'number' && arg > 0 && arg <= 300) {
			count = Math.max(arg, MIN_PARTICLES);
		} else if (typeof arg.getContext === 'function') {
			canvas = arg;
		} else if (arg[0] && typeof arg[0].getContext === 'function') {
			canvas = arg[0];
		}
	}

	return { canvas, count, onReady };
}

function createParticle(randomY) {
	const palette = COLORS[Math.floor(Math.random() * COLORS.length)];
	const isStar = Math.random() < 0.28;
	return {
		x: Math.random() * _width,
		y: randomY ? Math.random() * _height : _height + 10 + Math.random() * 50,
		r: isStar ? 3.2 + Math.random() * 3.8 : 2.0 + Math.random() * 3.2,
		vy: 0.45 + Math.random() * 0.95,
		vx: (Math.random() - 0.5) * 0.45,
		swayAmp: 0.25 + Math.random() * 0.55,
		phase: Math.random() * Math.PI * 2,
		twinkle: 0.03 + Math.random() * 0.045,
		isStar,
		halo: palette.halo,
		core: palette.core
	};
}

function resizeCanvas() {
	if (!_canvas || !_ctx) return;
	const dpr = SafariSafeMode.isNoVideoActive() ? 1 : Math.min(window.devicePixelRatio || 1, 2);
	_width = Math.max(1, _canvas.clientWidth || window.innerWidth || 1280);
	_height = Math.max(1, _canvas.clientHeight || window.innerHeight || 720);
	_canvas.width = Math.round(_width * dpr);
	_canvas.height = Math.round(_height * dpr);
	_ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

	if (!_particles.length) {
		for (let i = 0; i < _count; i++) {
			_particles.push(createParticle(true));
		}
	}
	drawFrame(0);
}

function drawBackgroundCover() {
	if (!_ctx) return;
	_ctx.globalCompositeOperation = 'source-over';
	_ctx.fillStyle = '#0b1126';
	_ctx.fillRect(0, 0, _width, _height);

	if (_bgLoaded && _bg.naturalWidth && _bg.naturalHeight) {
		const imgRatio = _bg.naturalWidth / _bg.naturalHeight;
		const viewRatio = _width / _height;

		let drawW, drawH, offsetX, offsetY;
		if (viewRatio > imgRatio) {
			drawW = _width;
			drawH = _width / imgRatio;
			offsetX = 0;
			offsetY = (_height - drawH) * 0.42;
		} else {
			drawH = _height;
			drawW = _height * imgRatio;
			offsetX = (_width - drawW) * 0.5;
			offsetY = 0;
		}

		_ctx.drawImage(_bg, offsetX, offsetY, drawW, drawH);
	}

	// Draw bottom twilight vignette UNDER particles so rising sparks glow brightly
	const vig = _ctx.createLinearGradient(0, _height, 0, _height * 0.36);
	vig.addColorStop(0, 'rgba(11, 17, 38, 0.72)');
	vig.addColorStop(0.55, 'rgba(16, 24, 54, 0.24)');
	vig.addColorStop(1, 'rgba(16, 24, 54, 0)');
	_ctx.fillStyle = vig;
	_ctx.fillRect(0, _height * 0.36, _width, _height * 0.64);
}

function drawStar(x, y, size, alpha, coreColor) {
	_ctx.save();
	_ctx.translate(x, y);
	_ctx.fillStyle = `rgba(${coreColor}, ${alpha.toFixed(3)})`;
	_ctx.beginPath();
	const inner = size * 0.22;
	for (let i = 0; i < 8; i++) {
		const rad = i % 2 === 0 ? size : inner;
		const angle = (i * Math.PI) / 4;
		const px = Math.cos(angle) * rad;
		const py = Math.sin(angle) * rad;
		if (i === 0) _ctx.moveTo(px, py);
		else _ctx.lineTo(px, py);
	}
	_ctx.closePath();
	_ctx.fill();
	_ctx.restore();
}

function drawFrame(step) {
	if (!_ctx) return;

	drawBackgroundCover();

	_ctx.globalCompositeOperation = 'lighter';

	for (let i = 0; i < _particles.length; i++) {
		const p = _particles[i];
		if (step) {
			p.y -= p.vy;
			p.x += p.vx + Math.sin(p.phase) * p.swayAmp;
			p.phase += p.twinkle;

			if (p.y < -20 || p.x < -25 || p.x > _width + 25) {
				_particles[i] = createParticle(false);
				continue;
			}
		}

		const pulse = 0.5 + 0.5 * Math.sin(p.phase);
		const alpha = 0.5 + 0.5 * pulse;
		const glowRadius = p.r * (3.8 + pulse * 1.4);

		// Outer colored glow
		const grad = _ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, glowRadius);
		grad.addColorStop(0, `rgba(${p.core}, ${(alpha * 0.95).toFixed(3)})`);
		grad.addColorStop(0.3, `rgba(${p.halo}, ${(alpha * 0.7).toFixed(3)})`);
		grad.addColorStop(1, `rgba(${p.halo}, 0)`);

		_ctx.fillStyle = grad;
		_ctx.beginPath();
		_ctx.arc(p.x, p.y, glowRadius, 0, Math.PI * 2);
		_ctx.fill();

		// Crisp bright center or 4-point star sparkle
		if (p.isStar) {
			drawStar(p.x, p.y, p.r * (1.2 + pulse * 0.8), alpha, p.core);
		} else {
			_ctx.fillStyle = `rgba(${p.core}, ${alpha.toFixed(3)})`;
			_ctx.beginPath();
			_ctx.arc(p.x, p.y, p.r * 0.55, 0, Math.PI * 2);
			_ctx.fill();
		}
	}

	_ctx.globalCompositeOperation = 'source-over';
}

function tick() {
	if (!_running) return;
	drawFrame(1);
	_rafId = requestAnimationFrame(tick);
}

const Particle = {
	init(...args) {
		const { canvas, count, onReady } = parseArgs(args);
		if (!canvas) {
			console.warn('[Intro] Particle.init: valid <canvas> not found');
			if (onReady) onReady();
			return;
		}

		this.stop();

		_canvas = canvas;
		_count = count;
		_ctx = canvas.getContext('2d', { alpha: false });
		if (!_ctx) {
			if (onReady) onReady();
			return;
		}

		_particles = [];
		resizeCanvas();

		_onResize = () => {
			resizeCanvas();
			if (SafariSafeMode.isNoVideoActive()) {
				drawBackgroundCover();
			}
		};
		window.addEventListener('resize', _onResize);

		const staticOnly = SafariSafeMode.isNoVideoActive();
		if (staticOnly) {
			// Safari / Low-Memory: render static background image once (no particle animation loop)
			_running = false;
			_particles = [];
			drawBackgroundCover();
		} else {
			_running = true;
			_rafId = requestAnimationFrame(tick);
		}

		if (onReady) {
			if (_bgSettled || (_bg.complete && _bg.naturalWidth > 0)) {
				_bgSettled = true;
				_bgLoaded = _bg.naturalWidth > 0;
				drawFrame(0);
				onReady();
			} else {
				_readyCallbacks.push(onReady);
				setTimeout(flushReadyCallbacks, 3000);
			}
		}
	},

	stop() {
		_running = false;
		if (_rafId) {
			cancelAnimationFrame(_rafId);
			_rafId = 0;
		}
		if (_onResize) {
			window.removeEventListener('resize', _onResize);
			_onResize = null;
		}
		if (_ctx) {
			drawBackgroundCover();
		}
	}
};

export default Particle;