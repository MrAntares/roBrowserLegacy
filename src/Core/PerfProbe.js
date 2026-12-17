/**
 * Core/PerfProbe.js
 *
 * Opt-in performance probe: frame time, work vs outside-rAF breakdown,
 * per-phase timings across the render/entity/overlay/effect/asset/network
 * pipelines, WebGL call & upload counters, Long Animation Frame (LoAF)
 * style/layout telemetry, map load time, and startup-to-login time, with an
 * on-screen overlay and `/perf` console diagnostics.
 *
 * Off unless the configuration asks for it with `perfProbe: true` (ROConfig).
 * Off, every hook below is one boolean test and nothing else: the WebGL
 * context is not wrapped, no PerformanceObserver is registered, and no overlay
 * is made.
 *
 * On, the `/perf` chat command (Controls/ProcessCommand.js) and
 * `window.PerfProbe` read it:
 *   /perf                   summary in chat + full stats in console
 *   /perf breakdown         per-phase timing table (avg/p50/p95/p99/max/%work)
 *   /perf counters          per-frame scene/DOM/WebGL/network/asset counters
 *   /perf effects           per-effect-class timing & instance counts
 *   /perf packets           per-packet-type handler timing & counts
 *   /perf callbacks         per Renderer.renderCallbacks timing
 *   /perf slow              frames over 33 ms with top offending phases
 *   /perf loaf              recent Long Animation Frames (style/layout/scripts)
 *   /perf live [ms|off]     toggle periodic console breakdown logging
 *   /perf report            print full diagnostic report to console
 *   /perf download [name]   download full diagnostic report as a .txt file
 *   /perf reset             start a new measurement window
 *   /perf overlay [full|compact|on|off]
 *
 * The first 1000 slow frames of a window are also performance.measure entries
 * named 'roPerf slow frame', so a Chrome trace or
 * performance.getEntriesByName() finds them.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Configs from 'Core/Configs.js';

/**
 * Frames kept per window, as a ring: the statistics cover the last this many
 * (ten minutes at 60 fps, about twenty seconds uncapped)
 */
const MAX_FRAMES = 36000;

/**
 * Per-phase / per-counter history ring length for percentiles (~68s at 60fps,
 * ~3.4min at 20fps). Keeps total probe memory under ~2 MB.
 */
const DETAIL_RING = 4096;

/**
 * A frame slower than this (ms, frame to frame) counts as a hitch
 */
const HITCH_MS = 50;

/**
 * A frame slower than this (ms) goes in the slow frame log, and into a
 * performance.measure that Chrome traces show ('roPerf slow frame')
 */
const SLOW_MS = 33;
const MAX_SLOW = 1000;
const MAX_LOAF = 200;

const DRAW_CALLS = ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements'];
const TEX_UPLOAD_CALLS = ['texImage2D', 'texSubImage2D', 'texSubImage3D', 'copyTexSubImage2D', 'copyTexSubImage3D'];
const BUFFER_UPLOAD_CALLS = ['bufferData', 'bufferSubData'];
const GL_SYNC_CALLS = ['getError', 'finish', 'flush', 'readPixels', 'checkFramebufferStatus'];
const SHADER_COMPILE_CALLS = ['compileShader', 'linkProgram'];

/**
 * Static phase registry: integer IDs for zero-allocation hot-path timing.
 * Each entry: [key, group, label]
 */
const PHASE_DEFS = [
	// Top-level Renderer._render phases
	['EVENTS', 'loop', 'loop.events'],
	['THREAD_PROCESS', 'loop', 'loop.threadProcess'],
	['MAP_RENDER', 'loop', 'loop.mapRender'],
	['UI_CALLBACKS', 'loop', 'loop.uiCallbacks'],
	['CURSOR', 'loop', 'loop.cursor'],

	// MapRenderer.onRender phases
	['MAP_CLEAR_PREPARE', 'map', 'map.clearPrepare'],
	['MAP_CAMERA', 'map', 'map.camera'],
	['MAP_GROUND', 'map', 'map.ground'],
	['MAP_EFFECTS_SPAM', 'map', 'map.mapEffectsSpam'],
	['MAP_PICK_GROUND', 'map', 'map.pickGround'],
	['MAP_OCCLUDER', 'map', 'map.occluder'],
	['MAP_MODELS', 'map', 'map.models'],
	['MAP_ANIM_MODELS', 'map', 'map.animModels'],
	['MAP_ENTITY_CULL', 'map', 'map.entityCull'],
	['MAP_GR2', 'map', 'map.gr2'],
	['MAP_SCREEN_FX_BEFORE', 'map', 'map.screenFxBefore'],
	['MAP_EFFECTS_BEFORE', 'map', 'map.effectsBefore'],
	['MAP_ENTITIES', 'map', 'map.entities'],
	['MAP_MODELS_ALPHA', 'map', 'map.modelsAlpha'],
	['MAP_WATER', 'map', 'map.water'],
	['MAP_MODELS_FADED', 'map', 'map.modelsFaded'],
	['MAP_EFFECTS_AFTER', 'map', 'map.effectsAfter'],
	['MAP_RAG_FLUSH_LATE', 'map', 'map.ragFlushLate'],
	['MAP_EFFECT_ENTITIES', 'map', 'map.effectEntities'],
	['MAP_DAMAGE', 'map', 'map.damage'],
	['MAP_SIGNBOARDS', 'map', 'map.signboards'],
	['MAP_SKY', 'map', 'map.sky'],
	['MAP_SCREEN_FX_AFTER', 'map', 'map.screenFxAfter'],
	['MAP_SOUNDS', 'map', 'map.sounds'],
	['MAP_ENTITY_PICK', 'map', 'map.entityPick'],
	['MAP_MEMORY_CLEAN', 'map', 'map.memoryClean'],
	['MAP_POST_PROCESS', 'map', 'map.postProcess'],

	// EntityManager / EntityRender sub-phases
	['ENT_SORT', 'entity', 'ent.sort'],
	['ENT_BIND', 'entity', 'ent.bind'],
	['ENT_LOGIC', 'entity', 'ent.logic'],
	['ENT_SHADOW', 'entity', 'ent.shadow'],
	['ENT_ATTACHMENTS', 'entity', 'ent.attachments'],
	['ENT_SPRITE', 'entity', 'ent.sprite'],
	['ENT_COMPOSE_HIT', 'entity', 'ent.composeHit'],
	['ENT_COMPOSE_REBUILD', 'entity', 'ent.composeRebuild'],
	['ENT_COMPOSE_UPLOAD', 'entity', 'ent.composeUpload'],
	['ENT_GUI', 'entity', 'ent.gui'],
	['ENT_FLUSH', 'entity', 'ent.flush'],
	['ENT_COMPOSER_END', 'entity', 'ent.composerEnd'],
	['ENT_PICK_SORT', 'entity', 'ent.pickSort'],

	// Entity GUI overlay sub-phases (inside ent.gui)
	['GUI_MATRIX_PICK', 'gui', 'gui.matrixPick'],
	['GUI_LIFE', 'gui', 'gui.life'],
	['GUI_EMBLEM', 'gui', 'gui.emblem'],
	['GUI_BATTLE_MARK', 'gui', 'gui.battleMark'],
	['GUI_DISPLAY', 'gui', 'gui.display'],
	['GUI_DIALOG', 'gui', 'gui.dialog'],
	['GUI_CAST', 'gui', 'gui.cast'],
	['GUI_ROOM', 'gui', 'gui.room'],

	// SpriteBatch & SpriteAtlas internals
	['BATCH_UPLOAD', 'gpu', 'batch.upload'],
	['BATCH_DRAW', 'gpu', 'batch.draw'],
	['ATLAS_PACK', 'gpu', 'atlas.pack'],
	['ATLAS_GROW', 'gpu', 'atlas.grow'],
	['ATLAS_PALETTE', 'gpu', 'atlas.palette'],

	// WebGL wrapped hot calls
	['GL_TEX_UPLOAD', 'gpu', 'gl.texUpload'],
	['GL_BUFFER_UPLOAD', 'gpu', 'gl.bufferUpload'],
	['GL_SYNC', 'gpu', 'gl.sync'],
	['GL_SHADER_COMPILE', 'gpu', 'gl.shaderCompile'],

	// Outside-rAF / Async work (accumulated between frameEnd and next frameEnd)
	['NET_RECEIVE', 'async', 'net.receive'],
	['NET_LOG_DRAIN', 'async', 'net.logDrain'],
	['THREAD_RECEIVE', 'async', 'thread.receive'],
	['ASSET_UPLOAD_SPR', 'async', 'asset.uploadSpr'],
	['ASSET_UPLOAD_PAL', 'async', 'asset.uploadPal'],
	['ASSET_UPLOAD_BMP', 'async', 'asset.uploadBmp'],
	['ASSET_UPLOAD_STR', 'async', 'asset.uploadStr'],
	['MEM_CLEAN_IDLE', 'async', 'mem.cleanIdle']
];

const PHASE = {};
const PHASE_COUNT = PHASE_DEFS.length;
const PHASE_LABELS = new Array(PHASE_COUNT);
const PHASE_GROUPS = new Array(PHASE_COUNT);

for (let i = 0; i < PHASE_COUNT; ++i) {
	PHASE[PHASE_DEFS[i][0]] = i;
	PHASE_GROUPS[i] = PHASE_DEFS[i][1];
	PHASE_LABELS[i] = PHASE_DEFS[i][2];
}

/**
 * Static per-frame counter registry.
 * Each entry: [key, label]
 */
const COUNTER_DEFS = [
	['ENTITIES_TOTAL', 'entities.total'],
	['ENTITIES_RENDERED', 'entities.rendered'],
	['ENTITIES_CULLED', 'entities.culled'],
	['EFFECT_ENTITIES_RENDERED', 'entities.effectRendered'],

	['GUI_ROOMS', 'gui.rooms'],
	['GUI_DISPLAYS', 'gui.displays'],
	['GUI_LIFES', 'gui.lifes'],
	['GUI_EMBLEMS', 'gui.emblems'],
	['GUI_DIALOGS', 'gui.dialogs'],
	['GUI_CASTS', 'gui.casts'],
	['GUI_BATTLE_MARKS', 'gui.battleMarks'],
	['DOM_OVERLAY_NODES', 'dom.overlayNodes'],

	['COMPOSER_HITS', 'composer.hits'],
	['COMPOSER_MISSES', 'composer.misses'],
	['COMPOSER_CREATES', 'composer.creates'],
	['COMPOSER_CACHE_SIZE', 'composer.cacheSize'],
	['COMPOSER_EVICTIONS', 'composer.evictions'],

	['BATCH_SPRITES', 'batch.sprites'],
	['BATCH_SHADOW_SPRITES', 'batch.shadowSprites'],
	['BATCH_RUNS', 'batch.runs'],
	['BATCH_DRAWS', 'batch.draws'],
	['ATLAS_PACKS', 'atlas.packs'],
	['ATLAS_GROWS', 'atlas.grows'],

	['EFFECTS_TOTAL', 'effects.total'],
	['EFFECTS_RENDERED', 'effects.rendered'],
	['EFFECTS_CULLED', 'effects.culled'],
	['POST_PROCESS_PASSES', 'postProcess.passes'],

	['GL_DRAWS', 'gl.draws'],
	['GL_VERTICES', 'gl.vertices'],
	['GL_TEX_UPLOADS', 'gl.texUploads'],
	['GL_BUFFER_UPLOADS', 'gl.bufferUploads'],
	['GL_PROGRAM_SWITCHES', 'gl.programSwitches'],
	['GL_TEXTURE_BINDS', 'gl.textureBinds'],
	['GL_FBO_BINDS', 'gl.fboBinds'],
	['GL_SYNCS', 'gl.syncs'],
	['GL_SHADER_COMPILES', 'gl.shaderCompiles'],

	['EVENTS_RUN', 'events.run'],
	['EVENTS_PENDING', 'events.pending'],
	['THREAD_CALLBACKS', 'thread.callbacks'],
	['THREAD_QUEUED', 'thread.queued'],
	['THREAD_MESSAGES', 'thread.messages'],
	['PACER_SKIPS', 'pacer.skips'],

	['NET_PACKETS', 'net.packets'],
	['NET_BYTES', 'net.bytes'],
	['NET_LOGS_DRAINED', 'net.logsDrained'],
	['MEM_REMOVED', 'mem.removed']
];

const COUNTER = {};
const COUNTER_COUNT = COUNTER_DEFS.length;
const COUNTER_LABELS = new Array(COUNTER_COUNT);

for (let i = 0; i < COUNTER_COUNT; ++i) {
	COUNTER[COUNTER_DEFS[i][0]] = i;
	COUNTER_LABELS[i] = COUNTER_DEFS[i][1];
}

// Primary frame ring buffers
const _interval = new Float32Array(MAX_FRAMES); // frame start to frame start (rAF delta)
const _work = new Float32Array(MAX_FRAMES); // time spent inside Renderer._render
const _outside = new Float32Array(MAX_FRAMES); // time between previous frameEnd and current frameStart
const _rafDelay = new Float32Array(MAX_FRAMES); // performance.now() - rAF timestamp
const _draws = new Uint32Array(MAX_FRAMES);

let _total = 0; // frames since the reset; the newest is at (_total - 1) % MAX_FRAMES
let _pending = 0; // this frame's interval, 0 for the first frame of a window
let _pendingOutside = 0; // ms between previous frameEnd and current frameStart
let _pendingRafDelay = 0; // ms between rAF timestamp and frameStart execution
let _windowStart = 0;

let _frameStart = 0;
let _lastFrameEnd = 0;
let _frameTime = 0;
let _lastFrameStart = 0;
let _frameDraws = 0;
let _frameVertices = 0;
let _totalVertices = 0;

// Per-phase current-frame accumulators and history
const _framePhaseMs = new Float64Array(PHASE_COUNT);
const _framePhaseCalls = new Uint32Array(PHASE_COUNT);
const _phaseTotalMs = new Float64Array(PHASE_COUNT);
const _phaseTotalCalls = new Float64Array(PHASE_COUNT);
const _phaseMaxMs = new Float64Array(PHASE_COUNT);
const _phaseLastMs = new Float32Array(PHASE_COUNT);
const _phaseRing = Array.from({ length: PHASE_COUNT }, () => new Float32Array(DETAIL_RING));

// Per-counter current-frame accumulators and history
const _frameCounter = new Float64Array(COUNTER_COUNT);
const _counterTotal = new Float64Array(COUNTER_COUNT);
const _counterMax = new Float64Array(COUNTER_COUNT);
const _counterLast = new Float64Array(COUNTER_COUNT);
const _counterRing = Array.from({ length: COUNTER_COUNT }, () => new Float32Array(DETAIL_RING));

// Dynamic buckets (small cardinality: effect classes, packet names, render callbacks, post-process passes)
const _effectStats = new Map();
const _packetStats = new Map();
const _callbackStats = new Map();
const _postProcessStats = new Map();

// Long Animation Frames / Long Tasks captured by PerformanceObserver
const _loafEntries = [];
let _loafTotal = 0;
let _loafBlockingSum = 0;
let _loafStyleLayoutSum = 0;
let _loafObserver = null;
let _longTaskObserver = null;

let _gl = null;
let _overlay = null;
let _overlayTimer = 0;
let _overlayMode = 'full'; // 'full' | 'compact' | 'off'
let _liveTimer = 0;
let _liveIntervalMs = 0;

let _mapStart = 0;
let _mapName = '';
let _mapReady = 0;

const _slow = [];
let _slowTotal = 0; // slow frames since the reset, including those past MAX_SLOW

const _marks = {
	login: null,
	maps: []
};

/**
 * Percentile of a sorted array
 *
 * @param {Float32Array|Float64Array|Array} sorted ascending
 * @param {number} p 0..100
 * @return {number}
 */
function percentile(sorted, p) {
	if (!sorted.length) {
		return 0;
	}
	const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
	return sorted[Math.max(0, index)];
}

function round2(v) {
	return Math.round(v * 100) / 100;
}

function round1(v) {
	return Math.round(v * 10) / 10;
}

/**
 * avg / p50 / p95 / p99 / max of the first `count` values
 *
 * @param {Float32Array|Uint32Array} values
 * @param {number} count
 * @return {object}
 */
function summarize(values, count) {
	const sorted = Float64Array.from(values.subarray(0, count)).sort();
	let sum = 0;
	for (let i = 0; i < count; ++i) {
		sum += sorted[i];
	}
	return {
		avg: round2(count ? sum / count : 0),
		p50: round2(percentile(sorted, 50)),
		p95: round2(percentile(sorted, 95)),
		p99: round2(percentile(sorted, 99)),
		max: round2(count ? sorted[count - 1] : 0)
	};
}

/**
 * Return the top N phases in the current frame (for slow-frame attribution).
 *
 * @param {number} limit
 * @returns {string}
 */
function formatTopFramePhases(limit) {
	// Exclude umbrella phases that wrap sub-phases so attribution points to root causes
	// Keep leaf-most significant phases; include map.* / loop.* when no sub-phase explains them
	const picks = [];
	for (let p = 0; p < PHASE_COUNT; ++p) {
		const ms = _framePhaseMs[p];
		if (ms < 0.2) {
			continue;
		}
		if (p === PHASE.MAP_RENDER || p === PHASE.MAP_ENTITIES || p === PHASE.ENT_GUI) {
			continue;
		}
		picks.push([p, ms]);
	}
	picks.sort((a, b) => b[1] - a[1]);
	const parts = [];
	const n = Math.min(limit, picks.length);
	for (let i = 0; i < n; ++i) {
		parts.push(PHASE_LABELS[picks[i][0]] + ':' + round1(picks[i][1]) + 'ms');
	}
	return parts.join(', ');
}

/**
 * Record a slow frame: the gap since the previous frame started, up to the
 * end of this frame's work, plus top offending phases and key counters.
 *
 * @param {number} interval ms since the previous frame started
 * @param {number} work ms spent in this frame
 * @param {number} outside ms spent outside Renderer._render before this frame
 * @param {number} rafDelay ms late entering rAF
 * @param {number} draws draw calls in this frame
 */
function logSlow(interval, work, outside, rafDelay, draws) {
	_slowTotal++;
	// Past the cap, neither the log nor the browser's User Timing buffer grows
	if (_slow.length >= MAX_SLOW) {
		return;
	}
	const start = _frameTime - interval;
	_slow.push({
		at: Math.round(start),
		frameMs: round1(interval),
		workMs: round1(work),
		outsideMs: round1(outside),
		rafDelayMs: round1(rafDelay),
		netMs: round1(_framePhaseMs[PHASE.NET_RECEIVE]),
		draws,
		texUploads: _frameCounter[COUNTER.GL_TEX_UPLOADS] | 0,
		entities: _frameCounter[COUNTER.ENTITIES_RENDERED] | 0,
		rooms: _frameCounter[COUNTER.GUI_ROOMS] | 0,
		topPhases: formatTopFramePhases(4)
	});
	try {
		performance.measure('roPerf slow frame', { start, end: performance.now() });
	} catch (_e) {
		// no User Timing Level 3
	}
}

/**
 * Install PerformanceObserver for Long Animation Frames (LoAF) or Long Tasks.
 * LoAF directly exposes browser style + layout + paint + script blocking time
 * that JS timers inside rAF cannot see.
 */
function attachObservers() {
	if (typeof PerformanceObserver === 'undefined') {
		return;
	}
	const supported = PerformanceObserver.supportedEntryTypes || [];
	if (supported.includes('long-animation-frame') && !_loafObserver) {
		try {
			_loafObserver = new PerformanceObserver(list => {
				const entries = list.getEntries();
				for (let i = 0; i < entries.length; ++i) {
					const e = entries[i];
					_loafTotal++;
					const blocking = e.blockingDuration || 0;
					const styleLayout =
						e.styleAndLayoutStart && e.startTime + e.duration > e.styleAndLayoutStart
							? e.startTime + e.duration - e.styleAndLayoutStart
							: 0;
					const renderDur =
						e.renderStart && e.startTime + e.duration > e.renderStart
							? e.startTime + e.duration - e.renderStart
							: 0;
					_loafBlockingSum += blocking;
					_loafStyleLayoutSum += styleLayout;

					let topScript = '';
					if (e.scripts && e.scripts.length) {
						let best = e.scripts[0];
						for (let s = 1; s < e.scripts.length; ++s) {
							if (e.scripts[s].duration > best.duration) {
								best = e.scripts[s];
							}
						}
						const src = best.sourceFunctionName || best.invoker || best.sourceURL || '';
						const forced = best.forcedStyleAndLayoutDuration
							? ` (forcedLayout:${round1(best.forcedStyleAndLayoutDuration)}ms)`
							: '';
						topScript = `${src}:${round1(best.duration)}ms${forced}`;
					}

					if (_loafEntries.length >= MAX_LOAF) {
						_loafEntries.shift();
					}
					_loafEntries.push({
						at: Math.round(e.startTime),
						durationMs: round1(e.duration),
						blockingMs: round1(blocking),
						renderMs: round1(renderDur),
						styleLayoutMs: round1(styleLayout),
						topScript
					});
				}
			});
			_loafObserver.observe({ type: 'long-animation-frame', buffered: false });
		} catch (_e) {
			_loafObserver = null;
		}
	} else if (supported.includes('longtask') && !_longTaskObserver) {
		try {
			_longTaskObserver = new PerformanceObserver(list => {
				const entries = list.getEntries();
				for (let i = 0; i < entries.length; ++i) {
					const e = entries[i];
					_loafTotal++;
					_loafBlockingSum += Math.max(0, e.duration - 50);
					if (_loafEntries.length >= MAX_LOAF) {
						_loafEntries.shift();
					}
					_loafEntries.push({
						at: Math.round(e.startTime),
						durationMs: round1(e.duration),
						blockingMs: round1(Math.max(0, e.duration - 50)),
						renderMs: 0,
						styleLayoutMs: 0,
						topScript: e.name || 'longtask'
					});
				}
			});
			_longTaskObserver.observe({ type: 'longtask', buffered: false });
		} catch (_e) {
			_longTaskObserver = null;
		}
	}
}

/**
 * Wrap the WebGL context's draw, upload, bind, sync, and compile calls.
 *
 * @param {WebGLRenderingContext} gl
 */
function wrapContext(gl) {
	for (const name of DRAW_CALLS) {
		const original = gl[name];
		if (typeof original !== 'function') {
			continue;
		}
		// drawArrays(mode, first, count); drawElements(mode, count, ...);
		// drawRangeElements(mode, start, end, count, ...);
		// drawArraysInstanced(mode, first, count, instances);
		// drawElementsInstanced(mode, count, type, offset, instances)
		const countArg =
			name === 'drawArrays' || name === 'drawArraysInstanced' ? 2 : name === 'drawRangeElements' ? 3 : 1;
		const instanceArg = name === 'drawArraysInstanced' ? 3 : name === 'drawElementsInstanced' ? 4 : -1;
		gl[name] = function () {
			_frameDraws++;
			const instances = instanceArg < 0 ? 1 : arguments[instanceArg] | 0;
			const verts = (arguments[countArg] | 0) * instances;
			_frameVertices += verts;
			_frameCounter[COUNTER.GL_DRAWS]++;
			_frameCounter[COUNTER.GL_VERTICES] += verts;
			return original.apply(gl, arguments);
		};
	}

	for (const name of TEX_UPLOAD_CALLS) {
		const original = gl[name];
		if (typeof original !== 'function') {
			continue;
		}
		gl[name] = function () {
			const t0 = performance.now();
			const res = original.apply(gl, arguments);
			_framePhaseMs[PHASE.GL_TEX_UPLOAD] += performance.now() - t0;
			_framePhaseCalls[PHASE.GL_TEX_UPLOAD]++;
			_frameCounter[COUNTER.GL_TEX_UPLOADS]++;
			return res;
		};
	}

	for (const name of BUFFER_UPLOAD_CALLS) {
		const original = gl[name];
		if (typeof original !== 'function') {
			continue;
		}
		gl[name] = function () {
			const t0 = performance.now();
			const res = original.apply(gl, arguments);
			_framePhaseMs[PHASE.GL_BUFFER_UPLOAD] += performance.now() - t0;
			_framePhaseCalls[PHASE.GL_BUFFER_UPLOAD]++;
			_frameCounter[COUNTER.GL_BUFFER_UPLOADS]++;
			return res;
		};
	}

	for (const name of GL_SYNC_CALLS) {
		const original = gl[name];
		if (typeof original !== 'function') {
			continue;
		}
		gl[name] = function () {
			const t0 = performance.now();
			const res = original.apply(gl, arguments);
			_framePhaseMs[PHASE.GL_SYNC] += performance.now() - t0;
			_framePhaseCalls[PHASE.GL_SYNC]++;
			_frameCounter[COUNTER.GL_SYNCS]++;
			return res;
		};
	}

	for (const name of SHADER_COMPILE_CALLS) {
		const original = gl[name];
		if (typeof original !== 'function') {
			continue;
		}
		gl[name] = function () {
			const t0 = performance.now();
			const res = original.apply(gl, arguments);
			_framePhaseMs[PHASE.GL_SHADER_COMPILE] += performance.now() - t0;
			_framePhaseCalls[PHASE.GL_SHADER_COMPILE]++;
			_frameCounter[COUNTER.GL_SHADER_COMPILES]++;
			return res;
		};
	}

	const origUseProgram = gl.useProgram;
	if (typeof origUseProgram === 'function') {
		gl.useProgram = function () {
			_frameCounter[COUNTER.GL_PROGRAM_SWITCHES]++;
			return origUseProgram.apply(gl, arguments);
		};
	}

	const origBindTexture = gl.bindTexture;
	if (typeof origBindTexture === 'function') {
		gl.bindTexture = function () {
			_frameCounter[COUNTER.GL_TEXTURE_BINDS]++;
			return origBindTexture.apply(gl, arguments);
		};
	}

	const origBindFbo = gl.bindFramebuffer;
	if (typeof origBindFbo === 'function') {
		gl.bindFramebuffer = function () {
			_frameCounter[COUNTER.GL_FBO_BINDS]++;
			return origBindFbo.apply(gl, arguments);
		};
	}
}

/**
 * Build the overlay element
 */
function makeOverlay() {
	if (typeof document === 'undefined' || !document.body) {
		return;
	}
	_overlay = document.createElement('div');
	_overlay.id = 'roPerfOverlay';
	_overlay.style.cssText =
		'position:fixed;top:4px;right:4px;z-index:100000;pointer-events:none;' +
		'font:11px/1.35 monospace;color:#cfc;background:rgba(0,0,0,0.72);padding:4px 7px;white-space:pre;' +
		'border:1px solid rgba(150,255,150,0.25);border-radius:3px;';
	document.body.appendChild(_overlay);
	_overlayTimer = setInterval(updateOverlay, 500);
}

/**
 * Compute top phases over the last `frames` frames (from the detail ring)
 *
 * @param {number} frameCount
 * @param {number} limit
 * @returns {Array<{label: string, avgMs: number, maxMs: number}>}
 */
function recentTopPhases(frameCount, limit) {
	const kept = Math.min(_total, DETAIL_RING);
	const n = Math.min(frameCount, kept);
	if (!n) {
		return [];
	}
	const results = [];
	for (let p = 0; p < PHASE_COUNT; ++p) {
		if (p === PHASE.MAP_RENDER || p === PHASE.MAP_ENTITIES || p === PHASE.ENT_GUI) {
			continue;
		}
		const ring = _phaseRing[p];
		let sum = 0;
		let max = 0;
		for (let k = _total - 1; k >= _total - n; --k) {
			const v = ring[k % DETAIL_RING];
			sum += v;
			if (v > max) {
				max = v;
			}
		}
		const avg = sum / n;
		if (avg >= 0.05 || max >= 1.0) {
			results.push({ label: PHASE_LABELS[p], avgMs: avg, maxMs: max });
		}
	}
	results.sort((a, b) => b.avgMs - a.avgMs);
	return results.slice(0, limit);
}

/**
 * Average a counter over the last `frameCount` frames.
 *
 * @param {number} id
 * @param {number} frameCount
 * @returns {number}
 */
function recentCounterAvg(id, frameCount) {
	const kept = Math.min(_total, DETAIL_RING);
	const n = Math.min(frameCount, kept);
	if (!n) {
		return 0;
	}
	const ring = _counterRing[id];
	let sum = 0;
	for (let k = _total - 1; k >= _total - n; --k) {
		sum += ring[k % DETAIL_RING];
	}
	return sum / n;
}

/**
 * Refresh the overlay from the last second of frames
 */
function updateOverlay() {
	if (!_overlay) {
		return;
	}
	const now = performance.now();
	let frames = 0;
	let work = 0;
	let outside = 0;
	let rafDelay = 0;
	let worst = 0;
	let draws = 0;
	let elapsed = 0;
	for (let k = _total - 1; k >= Math.max(0, _total - MAX_FRAMES) && elapsed < 1000; --k) {
		const i = k % MAX_FRAMES;
		frames++;
		elapsed += _interval[i];
		work += _work[i];
		outside += _outside[i];
		rafDelay += _rafDelay[i];
		draws += _draws[i];
		worst = Math.max(worst, _interval[i]);
	}
	const last = _marks.maps[_marks.maps.length - 1];
	const fps = frames ? Math.round((frames * 1000) / Math.max(elapsed, 1)) : 0;
	const avgFrame = frames ? (elapsed / frames).toFixed(1) : '-';
	const avgWork = frames ? (work / frames).toFixed(1) : '-';
	const avgOutside = frames ? (outside / frames).toFixed(1) : '-';
	const avgRaf = frames ? (rafDelay / frames).toFixed(1) : '-';
	const avgDraws = frames ? Math.round(draws / frames) : 0;

	let text =
		fps +
		' fps  ' +
		avgFrame +
		' ms (max ' +
		worst.toFixed(0) +
		')\n' +
		'work ' +
		avgWork +
		' ms | outside ' +
		avgOutside +
		' ms | raf+' +
		avgRaf +
		' ms\n' +
		'draws ' +
		avgDraws +
		' | texUp ' +
		Math.round(recentCounterAvg(COUNTER.GL_TEX_UPLOADS, frames)) +
		' | bind ' +
		Math.round(recentCounterAvg(COUNTER.GL_TEXTURE_BINDS, frames)) +
		' | sync ' +
		Math.round(recentCounterAvg(COUNTER.GL_SYNCS, frames));

	if (_overlayMode === 'full' && frames > 0) {
		const ent = Math.round(recentCounterAvg(COUNTER.ENTITIES_RENDERED, frames));
		const entTot = Math.round(recentCounterAvg(COUNTER.ENTITIES_TOTAL, frames));
		const rooms = Math.round(recentCounterAvg(COUNTER.GUI_ROOMS, frames));
		const fx = Math.round(recentCounterAvg(COUNTER.EFFECTS_RENDERED, frames));
		const compMiss = recentCounterAvg(COUNTER.COMPOSER_MISSES, frames).toFixed(1);
		const netPkt = recentCounterAvg(COUNTER.NET_PACKETS, frames).toFixed(1);
		text +=
			'\nent ' +
			ent +
			'/' +
			entTot +
			' | rooms ' +
			rooms +
			' | fx ' +
			fx +
			' | compMiss ' +
			compMiss +
			' | pkt ' +
			netPkt;

		const top = recentTopPhases(frames, 6);
		if (top.length) {
			text += '\n--- top phases (avg / max ms) ---';
			for (let i = 0; i < top.length; ++i) {
				text +=
					'\n' +
					top[i].label.padEnd(20) +
					top[i].avgMs.toFixed(2).padStart(6) +
					' / ' +
					top[i].maxMs.toFixed(1);
			}
		}

		if (_loafTotal > 0) {
			const lastLoaf = _loafEntries[_loafEntries.length - 1];
			text +=
				'\nLoAF:' +
				_loafTotal +
				' last ' +
				lastLoaf.durationMs +
				'ms (layout ' +
				lastLoaf.styleLayoutMs +
				'ms)';
		}
	}

	if (last || _marks.login !== null) {
		text +=
			'\n' +
			(last ? last.map + ' load ' + Math.round(last.loadMs) + ' ms' : '') +
			(_marks.login !== null ? '  login ' + Math.round(_marks.login) + ' ms' : '');
	}

	if (now - _lastFrameStart > 1000) {
		text += '\n(no frames)';
	}

	_overlay.textContent = text;
}

class PerfProbe {
	/**
	 * @type {boolean} set by the first attach() when the configuration has
	 * `perfProbe: true`
	 */
	static enabled = false;

	/**
	 * Integer phase IDs for zero-allocation hot-path instrumentation
	 */
	static PHASE = PHASE;

	/**
	 * Integer counter IDs for zero-allocation hot-path instrumentation
	 */
	static COUNTER = COUNTER;

	/**
	 * Called by Renderer.init: switch the probe on if the configuration asks
	 * for it, and count/time GL calls on this context (once per context)
	 *
	 * @param {WebGLRenderingContext} gl
	 */
	static attach(gl) {
		if (!PerfProbe.enabled) {
			if (!Configs.get('perfProbe', false)) {
				return;
			}
			PerfProbe.enabled = true;
			PerfProbe.reset();
			attachObservers();
			if (typeof window !== 'undefined') {
				window.PerfProbe = PerfProbe;
			}
		}
		if (!gl || _gl === gl) {
			return;
		}
		_gl = gl;
		wrapContext(gl);
		if (!_overlay && _overlayMode !== 'off') {
			makeOverlay();
		}
	}

	/**
	 * Start a timestamped measurement (returns performance.now() when enabled)
	 *
	 * @returns {number}
	 */
	static now() {
		return performance.now();
	}

	/**
	 * Add elapsed duration (ms) to a phase accumulator for the current frame.
	 * Safe to call both inside and outside Renderer._render (async/network work
	 * accumulates into the upcoming frame's bucket).
	 *
	 * @param {number} phaseId PerfProbe.PHASE.*
	 * @param {number} ms elapsed milliseconds
	 */
	static addPhase(phaseId, ms) {
		_framePhaseMs[phaseId] += ms;
		_framePhaseCalls[phaseId]++;
	}

	/**
	 * Convenience: record duration since `startTime` (from performance.now()).
	 *
	 * @param {number} phaseId PerfProbe.PHASE.*
	 * @param {number} startTime performance.now() timestamp
	 */
	static endPhase(phaseId, startTime) {
		_framePhaseMs[phaseId] += performance.now() - startTime;
		_framePhaseCalls[phaseId]++;
	}

	/**
	 * Increment a per-frame counter by `delta` (default 1).
	 *
	 * @param {number} counterId PerfProbe.COUNTER.*
	 * @param {number} [delta=1]
	 */
	static inc(counterId, delta = 1) {
		_frameCounter[counterId] += delta;
	}

	/**
	 * Set a per-frame gauge counter (e.g., cache size, total entities).
	 *
	 * @param {number} counterId PerfProbe.COUNTER.*
	 * @param {number} value
	 */
	static set(counterId, value) {
		_frameCounter[counterId] = value;
	}

	/**
	 * Record timing for a named Renderer.renderCallbacks entry.
	 *
	 * @param {string} name
	 * @param {number} ms
	 */
	static addCallbackTime(name, ms) {
		let entry = _callbackStats.get(name);
		if (!entry) {
			entry = { name, calls: 0, totalMs: 0, maxMs: 0, lastMs: 0 };
			_callbackStats.set(name, entry);
		}
		entry.calls++;
		entry.totalMs += ms;
		if (ms > entry.maxMs) {
			entry.maxMs = ms;
		}
		entry.lastMs = ms;
	}

	/**
	 * Record timing & instance counts for an EffectManager effect class.
	 *
	 * @param {string} name
	 * @param {number} ms
	 * @param {number} totalInstances
	 * @param {number} renderedInstances
	 */
	static addEffectTime(name, ms, totalInstances, renderedInstances) {
		let entry = _effectStats.get(name);
		if (!entry) {
			entry = {
				name,
				calls: 0,
				totalMs: 0,
				maxMs: 0,
				lastMs: 0,
				instancesSum: 0,
				renderedSum: 0,
				maxInstances: 0
			};
			_effectStats.set(name, entry);
		}
		entry.calls++;
		entry.totalMs += ms;
		if (ms > entry.maxMs) {
			entry.maxMs = ms;
		}
		entry.lastMs = ms;
		entry.instancesSum += totalInstances;
		entry.renderedSum += renderedInstances;
		if (totalInstances > entry.maxInstances) {
			entry.maxInstances = totalInstances;
		}
	}

	/**
	 * Record timing & bytes for a network packet handler.
	 *
	 * @param {string} name
	 * @param {number} ms
	 * @param {number} bytes
	 */
	static addPacketTime(name, ms, bytes) {
		let entry = _packetStats.get(name);
		if (!entry) {
			entry = { name, count: 0, totalMs: 0, maxMs: 0, bytes: 0 };
			_packetStats.set(name, entry);
		}
		entry.count++;
		entry.totalMs += ms;
		if (ms > entry.maxMs) {
			entry.maxMs = ms;
		}
		entry.bytes += bytes;
	}

	/**
	 * Record timing for a PostProcess shader pass.
	 *
	 * @param {string} name
	 * @param {number} ms
	 */
	static addPostProcessTime(name, ms) {
		let entry = _postProcessStats.get(name);
		if (!entry) {
			entry = { name, calls: 0, totalMs: 0, maxMs: 0, lastMs: 0 };
			_postProcessStats.set(name, entry);
		}
		entry.calls++;
		entry.totalMs += ms;
		if (ms > entry.maxMs) {
			entry.maxMs = ms;
		}
		entry.lastMs = ms;
	}

	/**
	 * Called by the render loop before a frame's work
	 *
	 * @param {number} now rAF timestamp
	 */
	static frameStart(now) {
		const perfNow = performance.now();
		_frameStart = perfNow;
		_frameTime = now;
		_pending = _lastFrameStart ? now - _lastFrameStart : 0;
		_pendingOutside = _lastFrameEnd ? Math.max(0, perfNow - _lastFrameEnd) : 0;
		// rAF timestamp is in performance.now() timebase on modern browsers; guard fallback Date.now()
		_pendingRafDelay = now > 0 && Math.abs(perfNow - now) < 60000 ? Math.max(0, perfNow - now) : 0;
		_lastFrameStart = now;
		_frameDraws = 0;
		_frameVertices = 0;
	}

	/**
	 * Called by the render loop after a frame's work
	 */
	static frameEnd() {
		if (!_frameStart) {
			return;
		}
		const endNow = performance.now();
		const workMs = endNow - _frameStart;
		_lastFrameEnd = endNow;

		// The first frame of a window has no interval: it is not stored
		if (_pending > 0) {
			const i = _total % MAX_FRAMES;
			const d = _total % DETAIL_RING;
			_interval[i] = _pending;
			_work[i] = workMs;
			_outside[i] = _pendingOutside;
			_rafDelay[i] = _pendingRafDelay;
			_draws[i] = _frameDraws;
			_totalVertices += _frameVertices;

			for (let p = 0; p < PHASE_COUNT; ++p) {
				const ms = _framePhaseMs[p];
				const calls = _framePhaseCalls[p];
				_phaseRing[p][d] = ms;
				_phaseTotalMs[p] += ms;
				_phaseTotalCalls[p] += calls;
				if (ms > _phaseMaxMs[p]) {
					_phaseMaxMs[p] = ms;
				}
				_phaseLastMs[p] = ms;
			}

			for (let c = 0; c < COUNTER_COUNT; ++c) {
				const v = _frameCounter[c];
				_counterRing[c][d] = v;
				_counterTotal[c] += v;
				if (v > _counterMax[c]) {
					_counterMax[c] = v;
				}
				_counterLast[c] = v;
			}

			if (_pending > SLOW_MS) {
				logSlow(_pending, workMs, _pendingOutside, _pendingRafDelay, _frameDraws);
			}
			_total++;
			_pending = 0;
		}

		// Reset per-frame accumulators (including after first frame)
		_framePhaseMs.fill(0);
		_framePhaseCalls.fill(0);
		_frameCounter.fill(0);

		if (_mapReady) {
			const map = _marks.maps[_marks.maps.length - 1];
			map.firstFrameMs = round1(performance.now() - _mapStart);
			_mapReady = 0;
		}
	}

	/**
	 * A map started loading
	 *
	 * @param {string} name
	 */
	static mapStart(name) {
		_mapStart = performance.now();
		_mapName = name;
		// The render loop stops while a map loads: that gap is not a frame
		_lastFrameStart = 0;
		_lastFrameEnd = 0;
	}

	/**
	 * Called by Renderer.stop: the pause until the loop starts again is not a
	 * frame, so the first frame after it only sets the clock
	 */
	static stop() {
		_lastFrameStart = 0;
		_lastFrameEnd = 0;
		_pending = 0;
		_pendingOutside = 0;
	}

	/**
	 * A map finished loading and is about to be drawn
	 */
	static mapReady() {
		if (!_mapStart) {
			return;
		}
		_marks.maps.push({
			map: _mapName,
			loadMs: round1(performance.now() - _mapStart),
			firstFrameMs: null
		});
		_mapReady = 1;
	}

	/**
	 * The login window was shown; the first time is the startup time
	 */
	static loginShown() {
		if (_marks.login === null) {
			_marks.login = Math.round(performance.now());
		}
	}

	/**
	 * Start a new measurement window: frames, phases, counters, slow frames and
	 * map marks. The login mark is kept, since it is the startup time and
	 * happens once.
	 */
	static reset() {
		_total = 0;
		_pending = 0;
		_pendingOutside = 0;
		_pendingRafDelay = 0;
		_lastFrameStart = 0;
		_lastFrameEnd = 0;
		_totalVertices = 0;
		_slow.length = 0;
		_slowTotal = 0;
		_marks.maps.length = 0;
		_mapReady = 0;
		_windowStart = performance.now();

		_framePhaseMs.fill(0);
		_framePhaseCalls.fill(0);
		_phaseTotalMs.fill(0);
		_phaseTotalCalls.fill(0);
		_phaseMaxMs.fill(0);
		_phaseLastMs.fill(0);
		for (let p = 0; p < PHASE_COUNT; ++p) {
			_phaseRing[p].fill(0);
		}

		_frameCounter.fill(0);
		_counterTotal.fill(0);
		_counterMax.fill(0);
		_counterLast.fill(0);
		for (let c = 0; c < COUNTER_COUNT; ++c) {
			_counterRing[c].fill(0);
		}

		_effectStats.clear();
		_packetStats.clear();
		_callbackStats.clear();
		_postProcessStats.clear();

		_loafEntries.length = 0;
		_loafTotal = 0;
		_loafBlockingSum = 0;
		_loafStyleLayoutSum = 0;

		try {
			performance.clearMeasures('roPerf slow frame');
		} catch (_e) {
			// no User Timing
		}
	}

	/**
	 * Per-phase breakdown sorted by average ms per frame descending.
	 *
	 * @param {boolean} [includeZero=false]
	 * @return {Array<object>}
	 */
	static breakdown(includeZero = false) {
		const frames = _total;
		const kept = Math.min(frames, DETAIL_RING);
		let totalWork = 0;
		const workKept = Math.min(frames, MAX_FRAMES);
		for (let i = 0; i < workKept; ++i) {
			totalWork += _work[i];
		}
		const avgWork = workKept ? totalWork / workKept : 0;

		const rows = [];
		for (let p = 0; p < PHASE_COUNT; ++p) {
			if (!includeZero && _phaseTotalCalls[p] === 0 && _phaseTotalMs[p] === 0) {
				continue;
			}
			const s = summarize(_phaseRing[p], kept);
			const avgMs = frames ? _phaseTotalMs[p] / frames : 0;
			rows.push({
				phase: PHASE_LABELS[p],
				group: PHASE_GROUPS[p],
				avgMs: round2(avgMs),
				p50Ms: s.p50,
				p95Ms: s.p95,
				p99Ms: s.p99,
				maxMs: round2(_phaseMaxMs[p]),
				lastMs: round2(_phaseLastMs[p]),
				pctOfWork: avgWork > 0 ? round1((avgMs / avgWork) * 100) : 0,
				callsPerFrame: frames ? round2(_phaseTotalCalls[p] / frames) : 0
			});
		}
		rows.sort((a, b) => b.avgMs - a.avgMs || b.maxMs - a.maxMs);
		return rows;
	}

	/**
	 * Per-frame counters (entities, DOM overlays, composer, batch, GL, network, thread).
	 *
	 * @param {boolean} [includeZero=false]
	 * @return {Array<object>}
	 */
	static counters(includeZero = false) {
		const frames = _total;
		const kept = Math.min(frames, DETAIL_RING);
		const rows = [];
		for (let c = 0; c < COUNTER_COUNT; ++c) {
			if (!includeZero && _counterTotal[c] === 0 && _counterMax[c] === 0) {
				continue;
			}
			const s = summarize(_counterRing[c], kept);
			rows.push({
				counter: COUNTER_LABELS[c],
				avg: frames ? round2(_counterTotal[c] / frames) : 0,
				p50: s.p50,
				p95: s.p95,
				max: round2(_counterMax[c]),
				last: round2(_counterLast[c])
			});
		}
		return rows;
	}

	/**
	 * Per-effect-class timing & instance counts.
	 *
	 * @return {Array<object>}
	 */
	static effects() {
		const frames = Math.max(1, _total);
		const rows = [];
		for (const e of _effectStats.values()) {
			rows.push({
				effect: e.name,
				avgMsPerFrame: round2(e.totalMs / frames),
				avgMsPerCall: round2(e.calls ? e.totalMs / e.calls : 0),
				maxMs: round2(e.maxMs),
				totalMs: round1(e.totalMs),
				avgInstances: round1(e.calls ? e.instancesSum / e.calls : 0),
				avgRendered: round1(e.calls ? e.renderedSum / e.calls : 0),
				maxInstances: e.maxInstances
			});
		}
		rows.sort((a, b) => b.totalMs - a.totalMs);
		return rows;
	}

	/**
	 * Per-packet-type handler timing & counts.
	 *
	 * @return {Array<object>}
	 */
	static packets() {
		const rows = [];
		for (const p of _packetStats.values()) {
			rows.push({
				packet: p.name,
				count: p.count,
				totalMs: round2(p.totalMs),
				avgMs: round2(p.count ? p.totalMs / p.count : 0),
				maxMs: round2(p.maxMs),
				bytes: p.bytes
			});
		}
		rows.sort((a, b) => b.totalMs - a.totalMs);
		return rows;
	}

	/**
	 * Per-render-callback timing (Renderer.renderCallbacks).
	 *
	 * @return {Array<object>}
	 */
	static callbacks() {
		const frames = Math.max(1, _total);
		const rows = [];
		for (const c of _callbackStats.values()) {
			rows.push({
				callback: c.name,
				avgMsPerFrame: round2(c.totalMs / frames),
				maxMs: round2(c.maxMs),
				totalMs: round1(c.totalMs),
				calls: c.calls
			});
		}
		rows.sort((a, b) => b.totalMs - a.totalMs);
		return rows;
	}

	/**
	 * Per-PostProcess shader pass timing.
	 *
	 * @return {Array<object>}
	 */
	static postProcess() {
		const frames = Math.max(1, _total);
		const rows = [];
		for (const p of _postProcessStats.values()) {
			rows.push({
				pass: p.name,
				avgMsPerFrame: round2(p.totalMs / frames),
				maxMs: round2(p.maxMs),
				totalMs: round1(p.totalMs),
				calls: p.calls
			});
		}
		rows.sort((a, b) => b.totalMs - a.totalMs);
		return rows;
	}

	/**
	 * Recent Long Animation Frames (Chrome LoAF) or Long Tasks.
	 *
	 * @return {object}
	 */
	static loaf() {
		return {
			total: _loafTotal,
			avgBlockingMs: _loafTotal ? round1(_loafBlockingSum / _loafTotal) : 0,
			avgStyleLayoutMs: _loafTotal ? round1(_loafStyleLayoutSum / _loafTotal) : 0,
			recent: _loafEntries.slice()
		};
	}

	/**
	 * Frame statistics since the last reset
	 *
	 * @return {object}
	 */
	static stats() {
		const seconds = (performance.now() - _windowStart) / 1000;
		const kept = Math.min(_total, MAX_FRAMES);
		const draws = summarize(_draws, kept);
		let hitches = 0;
		let drawing = 0; // ms between frames, without map loads and other pauses
		for (let i = 0; i < kept; ++i) {
			drawing += _interval[i];
			if (_interval[i] > HITCH_MS) {
				hitches++;
			}
		}
		const memory = performance.memory;
		const phases = PerfProbe.breakdown(false);
		const topPhases = phases
			.filter(p => p.phase !== 'loop.mapRender' && p.phase !== 'map.entities' && p.phase !== 'ent.gui')
			.slice(0, 10);

		return {
			frames: _total,
			kept,
			seconds: round1(seconds),
			drawingSeconds: round1(drawing / 1000),
			// From the kept frames' intervals, so map loads and pauses do not lower it
			fps: kept ? round1((kept * 1000) / Math.max(drawing, 0.001)) : 0,
			frameMs: summarize(_interval, kept),
			workMs: summarize(_work, kept),
			outsideMs: summarize(_outside, kept),
			rafDelayMs: summarize(_rafDelay, kept),
			drawCalls: draws,
			verticesPerFrame: _total ? Math.round(_totalVertices / _total) : 0,
			hitches,
			slowFrames: _slowTotal,
			heapMB: memory ? Math.round(memory.usedJSHeapSize / 1048576) : null,
			loaf: {
				total: _loafTotal,
				avgBlockingMs: _loafTotal ? round1(_loafBlockingSum / _loafTotal) : 0,
				avgStyleLayoutMs: _loafTotal ? round1(_loafStyleLayoutSum / _loafTotal) : 0
			},
			topPhases,
			marks: JSON.parse(JSON.stringify(_marks))
		};
	}

	/**
	 * Full diagnostic report snapshot (also logs formatted tables when `log=true`).
	 *
	 * @param {boolean} [log=true]
	 * @return {object}
	 */
	static report(log = true) {
		const data = {
			stats: PerfProbe.stats(),
			breakdown: PerfProbe.breakdown(false),
			counters: PerfProbe.counters(false),
			callbacks: PerfProbe.callbacks(),
			effects: PerfProbe.effects().slice(0, 25),
			packets: PerfProbe.packets().slice(0, 25),
			postProcess: PerfProbe.postProcess(),
			loaf: PerfProbe.loaf(),
			slowFramesSample: _slow.slice(-20)
		};

		if (log && typeof console !== 'undefined') {
			console.group('[PerfProbe] Diagnostic Report');
			console.log('Summary:', data.stats);
			if (data.breakdown.length) {
				console.log('Phase Breakdown (sorted by avgMs):');
				console.table(data.breakdown);
			}
			if (data.counters.length) {
				console.log('Frame Counters:');
				console.table(data.counters);
			}
			if (data.callbacks.length) {
				console.log('Render Callbacks:');
				console.table(data.callbacks);
			}
			if (data.effects.length) {
				console.log('Top Effects:');
				console.table(data.effects);
			}
			if (data.packets.length) {
				console.log('Top Network Packets:');
				console.table(data.packets);
			}
			if (data.postProcess.length) {
				console.log('Post-Process Passes:');
				console.table(data.postProcess);
			}
			if (data.loaf.recent.length) {
				console.log('Recent Long Animation Frames (LoAF):');
				console.table(data.loaf.recent.slice(-20));
			}
			if (data.slowFramesSample.length) {
				console.log('Recent Slow Frames (>33ms):');
				console.table(data.slowFramesSample);
			}
			console.groupEnd();
		}

		return data;
	}

	/**
	 * Format an array of objects as an aligned plain-text table.
	 *
	 * @param {Array<object>} rows
	 * @param {Array<string>} [columns]
	 * @return {string}
	 */
	static _formatTable(rows, columns) {
		if (!rows || !rows.length) {
			return '(none)';
		}
		const cols = columns || Object.keys(rows[0]);
		const widths = cols.map(c => c.length);
		const grid = rows.map(row =>
			cols.map((c, i) => {
				const raw = row[c];
				const str = raw === null || raw === undefined ? '' : String(raw);
				if (str.length > widths[i]) {
					widths[i] = str.length;
				}
				return str;
			})
		);
		const header = cols.map((c, i) => c.padEnd(widths[i])).join('  ');
		const sep = widths.map(w => '-'.repeat(w)).join('  ');
		const body = grid.map(r => r.map((v, i) => v.padEnd(widths[i])).join('  ')).join('\n');
		return header + '\n' + sep + '\n' + body;
	}

	/**
	 * Build a complete plain-text diagnostic report suitable for saving to .txt
	 * and sharing in bug reports.
	 *
	 * @return {string}
	 */
	static formatReport() {
		const stats = PerfProbe.stats();
		const breakdown = PerfProbe.breakdown(false);
		const counters = PerfProbe.counters(false);
		const callbacks = PerfProbe.callbacks();
		const effects = PerfProbe.effects();
		const packets = PerfProbe.packets().slice(0, 50);
		const postProcess = PerfProbe.postProcess();
		const loaf = PerfProbe.loaf();
		const slow = _slow.slice(-100);

		const lines = [];
		lines.push('=== roBrowserLegacy PerfProbe Diagnostic Report ===');
		lines.push('Generated: ' + new Date().toISOString());

		if (typeof navigator !== 'undefined' && navigator.userAgent) {
			lines.push('UserAgent: ' + navigator.userAgent);
		}
		if (typeof window !== 'undefined') {
			lines.push(
				'Viewport: ' +
					window.innerWidth +
					'x' +
					window.innerHeight +
					' (dpr ' +
					(window.devicePixelRatio || 1) +
					')'
			);
		}
		if (_gl) {
			try {
				const canvas = _gl.canvas;
				if (canvas) {
					lines.push('Canvas: ' + canvas.width + 'x' + canvas.height);
				}
				const dbg =
					typeof _gl.getExtension === 'function' ? _gl.getExtension('WEBGL_debug_renderer_info') : null;
				const renderer =
					dbg && typeof _gl.getParameter === 'function'
						? _gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)
						: typeof _gl.getParameter === 'function' && _gl.RENDERER !== undefined
							? _gl.getParameter(_gl.RENDERER)
							: null;
				const vendor =
					dbg && typeof _gl.getParameter === 'function'
						? _gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL)
						: typeof _gl.getParameter === 'function' && _gl.VENDOR !== undefined
							? _gl.getParameter(_gl.VENDOR)
							: null;
				if (renderer || vendor) {
					lines.push('GPU: ' + (vendor ? vendor + ' / ' : '') + (renderer || ''));
				}
			} catch (_e) {
				// ignore mock or restricted GL context
			}
		}

		const lastMap = stats.marks.maps[stats.marks.maps.length - 1];
		if (lastMap) {
			lines.push(
				'Current Map: ' +
					lastMap.map +
					' (load ' +
					lastMap.loadMs +
					' ms, firstFrame ' +
					(lastMap.firstFrameMs !== null ? lastMap.firstFrameMs + ' ms' : 'n/a') +
					')'
			);
		}
		if (stats.marks.login !== null) {
			lines.push('Startup to Login: ' + stats.marks.login + ' ms');
		}

		const fmtSummary = (label, s) =>
			label.padEnd(14) + `avg=${s.avg}  p50=${s.p50}  p95=${s.p95}  p99=${s.p99}  max=${s.max}`;

		lines.push('');
		lines.push('--- SUMMARY ---');
		lines.push(
			`FPS: ${stats.fps}  |  Frames: ${stats.frames} (kept ${stats.kept})  |  Drawing: ${stats.drawingSeconds}s / Window: ${stats.seconds}s`
		);
		lines.push(
			`Hitches (>50ms): ${stats.hitches}  |  Slow (>33ms): ${stats.slowFrames}  |  Vertices/frame: ${stats.verticesPerFrame}  |  Heap: ${stats.heapMB !== null ? stats.heapMB + ' MB' : 'n/a'}`
		);
		lines.push(fmtSummary('frameMs:', stats.frameMs));
		lines.push(fmtSummary('workMs:', stats.workMs));
		lines.push(fmtSummary('outsideMs:', stats.outsideMs));
		lines.push(fmtSummary('rafDelayMs:', stats.rafDelayMs));
		lines.push(fmtSummary('drawCalls:', stats.drawCalls));
		lines.push(
			`LoAF: total=${loaf.total}  avgBlockingMs=${loaf.avgBlockingMs}  avgStyleLayoutMs=${loaf.avgStyleLayoutMs}`
		);

		lines.push('');
		lines.push('--- PHASE BREAKDOWN (sorted by avgMs) ---');
		lines.push(PerfProbe._formatTable(breakdown));

		lines.push('');
		lines.push('--- FRAME COUNTERS ---');
		lines.push(PerfProbe._formatTable(counters));

		lines.push('');
		lines.push('--- RENDER CALLBACKS ---');
		lines.push(PerfProbe._formatTable(callbacks));

		lines.push('');
		lines.push('--- EFFECTS ---');
		lines.push(PerfProbe._formatTable(effects));

		lines.push('');
		lines.push('--- NETWORK PACKETS (top 50 by totalMs) ---');
		lines.push(PerfProbe._formatTable(packets));

		lines.push('');
		lines.push('--- POST-PROCESS PASSES ---');
		lines.push(PerfProbe._formatTable(postProcess));

		lines.push('');
		lines.push(`--- LONG ANIMATION FRAMES (last ${Math.min(50, loaf.recent.length)} of ${loaf.total}) ---`);
		lines.push(PerfProbe._formatTable(loaf.recent.slice(-50)));

		lines.push('');
		lines.push(`--- SLOW FRAMES > 33ms (last ${slow.length} of ${stats.slowFrames}) ---`);
		lines.push(PerfProbe._formatTable(slow));

		lines.push('');
		return lines.join('\n');
	}

	/**
	 * Download the full plain-text diagnostic report as a `.txt` file.
	 *
	 * @param {string} [filename]
	 * @return {{filename: string, bytes: number, text: string}}
	 */
	static download(filename) {
		const text = PerfProbe.formatReport();
		const pad = n => String(n).padStart(2, '0');
		const d = new Date();
		const stamp =
			d.getFullYear() +
			pad(d.getMonth() + 1) +
			pad(d.getDate()) +
			'-' +
			pad(d.getHours()) +
			pad(d.getMinutes()) +
			pad(d.getSeconds());
		const mapSlug = _mapName ? '-' + _mapName.replace(/[^a-z0-9_-]/gi, '_') : '';
		let name = filename ? String(filename).trim() : `roPerf${mapSlug}-${stamp}.txt`;
		if (!name.toLowerCase().endsWith('.txt')) {
			name += '.txt';
		}

		if (typeof document !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
			const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
			const url = URL.createObjectURL(blob);
			const link = document.createElement('a');
			link.href = url;
			link.download = name;
			link.style.display = 'none';
			document.body.appendChild(link);
			link.click();
			link.remove();
			setTimeout(() => URL.revokeObjectURL(url), 5000);
		}

		return { filename: name, bytes: text.length, text };
	}

	/**
	 * Format an array of objects as an aligned plain-text table.
	 *
	 * @param {Array<object>} rows
	 * @param {Array<string>} [columns]
	 * @return {string}
	 */
	static _formatTable(rows, columns) {
		if (!rows || !rows.length) {
			return '(none)';
		}
		const cols = columns || Object.keys(rows[0]);
		const widths = cols.map(c => c.length);
		const grid = rows.map(row =>
			cols.map((c, i) => {
				const raw = row[c];
				const str = raw === null || raw === undefined ? '' : String(raw);
				if (str.length > widths[i]) {
					widths[i] = str.length;
				}
				return str;
			})
		);
		const header = cols.map((c, i) => c.padEnd(widths[i])).join('  ');
		const sep = widths.map(w => '-'.repeat(w)).join('  ');
		const body = grid.map(r => r.map((v, i) => v.padEnd(widths[i])).join('  ')).join('\n');
		return header + '\n' + sep + '\n' + body;
	}

	/**
	 * Build a complete plain-text diagnostic report suitable for saving to .txt
	 * and sharing in bug reports.
	 *
	 * @return {string}
	 */
	static formatReport() {
		const stats = PerfProbe.stats();
		const breakdown = PerfProbe.breakdown(false);
		const counters = PerfProbe.counters(false);
		const callbacks = PerfProbe.callbacks();
		const effects = PerfProbe.effects();
		const packets = PerfProbe.packets().slice(0, 50);
		const postProcess = PerfProbe.postProcess();
		const loaf = PerfProbe.loaf();
		const slow = _slow.slice(-100);

		const lines = [];
		lines.push('=== roBrowserLegacy PerfProbe Diagnostic Report ===');
		lines.push('Generated: ' + new Date().toISOString());

		if (typeof navigator !== 'undefined' && navigator.userAgent) {
			lines.push('UserAgent: ' + navigator.userAgent);
		}
		if (typeof window !== 'undefined') {
			lines.push(
				'Viewport: ' +
					window.innerWidth +
					'x' +
					window.innerHeight +
					' (dpr ' +
					(window.devicePixelRatio || 1) +
					')'
			);
		}
		if (_gl) {
			try {
				const canvas = _gl.canvas;
				if (canvas) {
					lines.push('Canvas: ' + canvas.width + 'x' + canvas.height);
				}
				const dbg = typeof _gl.getExtension === 'function' ? _gl.getExtension('WEBGL_debug_renderer_info') : null;
				const renderer =
					dbg && typeof _gl.getParameter === 'function'
						? _gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)
						: typeof _gl.getParameter === 'function' && _gl.RENDERER !== undefined
							? _gl.getParameter(_gl.RENDERER)
							: null;
				const vendor =
					dbg && typeof _gl.getParameter === 'function'
						? _gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL)
						: typeof _gl.getParameter === 'function' && _gl.VENDOR !== undefined
							? _gl.getParameter(_gl.VENDOR)
							: null;
				if (renderer || vendor) {
					lines.push('GPU: ' + (vendor ? vendor + ' / ' : '') + (renderer || ''));
				}
			} catch (_e) {
				// ignore mock or restricted GL context
			}
		}

		const lastMap = stats.marks.maps[stats.marks.maps.length - 1];
		if (lastMap) {
			lines.push(
				'Current Map: ' +
					lastMap.map +
					' (load ' +
					lastMap.loadMs +
					' ms, firstFrame ' +
					(lastMap.firstFrameMs !== null ? lastMap.firstFrameMs + ' ms' : 'n/a') +
					')'
			);
		}
		if (stats.marks.login !== null) {
			lines.push('Startup to Login: ' + stats.marks.login + ' ms');
		}

		const fmtSummary = (label, s) =>
			label.padEnd(14) +
			`avg=${s.avg}  p50=${s.p50}  p95=${s.p95}  p99=${s.p99}  max=${s.max}`;

		lines.push('');
		lines.push('--- SUMMARY ---');
		lines.push(
			`FPS: ${stats.fps}  |  Frames: ${stats.frames} (kept ${stats.kept})  |  Drawing: ${stats.drawingSeconds}s / Window: ${stats.seconds}s`
		);
		lines.push(
			`Hitches (>50ms): ${stats.hitches}  |  Slow (>33ms): ${stats.slowFrames}  |  Vertices/frame: ${stats.verticesPerFrame}  |  Heap: ${stats.heapMB !== null ? stats.heapMB + ' MB' : 'n/a'}`
		);
		lines.push(fmtSummary('frameMs:', stats.frameMs));
		lines.push(fmtSummary('workMs:', stats.workMs));
		lines.push(fmtSummary('outsideMs:', stats.outsideMs));
		lines.push(fmtSummary('rafDelayMs:', stats.rafDelayMs));
		lines.push(fmtSummary('drawCalls:', stats.drawCalls));
		lines.push(
			`LoAF: total=${loaf.total}  avgBlockingMs=${loaf.avgBlockingMs}  avgStyleLayoutMs=${loaf.avgStyleLayoutMs}`
		);

		lines.push('');
		lines.push('--- PHASE BREAKDOWN (sorted by avgMs) ---');
		lines.push(PerfProbe._formatTable(breakdown));

		lines.push('');
		lines.push('--- FRAME COUNTERS ---');
		lines.push(PerfProbe._formatTable(counters));

		lines.push('');
		lines.push('--- RENDER CALLBACKS ---');
		lines.push(PerfProbe._formatTable(callbacks));

		lines.push('');
		lines.push('--- EFFECTS ---');
		lines.push(PerfProbe._formatTable(effects));

		lines.push('');
		lines.push('--- NETWORK PACKETS (top 50 by totalMs) ---');
		lines.push(PerfProbe._formatTable(packets));

		lines.push('');
		lines.push('--- POST-PROCESS PASSES ---');
		lines.push(PerfProbe._formatTable(postProcess));

		lines.push('');
		lines.push(`--- LONG ANIMATION FRAMES (last ${Math.min(50, loaf.recent.length)} of ${loaf.total}) ---`);
		lines.push(PerfProbe._formatTable(loaf.recent.slice(-50)));

		lines.push('');
		lines.push(`--- SLOW FRAMES > 33ms (last ${slow.length} of ${stats.slowFrames}) ---`);
		lines.push(PerfProbe._formatTable(slow));

		lines.push('');
		return lines.join('\n');
	}

	/**
	 * Download the full plain-text diagnostic report as a `.txt` file.
	 *
	 * @param {string} [filename]
	 * @return {{filename: string, bytes: number, text: string}}
	 */
	static download(filename) {
		const text = PerfProbe.formatReport();
		const pad = n => String(n).padStart(2, '0');
		const d = new Date();
		const stamp =
			d.getFullYear() +
			pad(d.getMonth() + 1) +
			pad(d.getDate()) +
			'-' +
			pad(d.getHours()) +
			pad(d.getMinutes()) +
			pad(d.getSeconds());
		const mapSlug = _mapName ? '-' + _mapName.replace(/[^a-z0-9_-]/gi, '_') : '';
		let name = filename ? String(filename).trim() : `roPerf${mapSlug}-${stamp}.txt`;
		if (!name.toLowerCase().endsWith('.txt')) {
			name += '.txt';
		}

		if (typeof document !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
			const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
			const url = URL.createObjectURL(blob);
			const link = document.createElement('a');
			link.href = url;
			link.download = name;
			link.style.display = 'none';
			document.body.appendChild(link);
			link.click();
			link.remove();
			setTimeout(() => URL.revokeObjectURL(url), 5000);
		}

		return { filename: name, bytes: text.length, text };
	}

	/**
	 * Toggle periodic console snapshots (intervalMs <= 0 disables).
	 *
	 * @param {number} [intervalMs=2000]
	 * @return {boolean} true if live logging is now active
	 */
	static live(intervalMs = 2000) {
		if (_liveTimer) {
			clearInterval(_liveTimer);
			_liveTimer = 0;
			_liveIntervalMs = 0;
		}
		if (!intervalMs || intervalMs <= 0) {
			return false;
		}
		_liveIntervalMs = Math.max(500, intervalMs | 0);
		_liveTimer = setInterval(() => {
			if (!PerfProbe.enabled || _total === 0) {
				return;
			}
			const s = PerfProbe.stats();
			const top = s.topPhases
				.slice(0, 6)
				.map(p => `${p.phase}=${p.avgMs}ms(max ${p.maxMs})`)
				.join(' | ');
			console.log(
				`[PerfProbe Live] ${s.fps}fps frame=${s.frameMs.avg}ms(p99:${s.frameMs.p99}) work=${s.workMs.avg}ms outside=${s.outsideMs.avg}ms raf+${s.rafDelayMs.avg}ms draws=${s.drawCalls.avg} | ${top}`
			);
		}, _liveIntervalMs);
		return true;
	}

	/**
	 * The first 1000 frames slower than 33 ms since the last reset: when the
	 * gap started (performance.now() time), its length, work/outside/rafDelay,
	 * draws/uploads/entities/rooms, and top phases. stats().slowFrames counts all.
	 *
	 * @return {Array}
	 */
	static slowFrames() {
		return _slow.slice();
	}

	/**
	 * Show, hide, or change mode of the overlay.
	 * Accepts boolean (`true` = full, `false` = off) or `'full' | 'compact' | 'on' | 'off'`.
	 *
	 * @param {boolean|string} mode
	 */
	static overlay(mode) {
		let next = 'full';
		if (mode === false || mode === 'off') {
			next = 'off';
		} else if (mode === 'compact') {
			next = 'compact';
		} else {
			next = 'full';
		}
		_overlayMode = next;
		if (next !== 'off' && !_overlay && _gl) {
			makeOverlay();
		} else if (next === 'off' && _overlay) {
			clearInterval(_overlayTimer);
			_overlayTimer = 0;
			_overlay.remove();
			_overlay = null;
		}
	}
}

/**
 * Export
 */
export default PerfProbe;
