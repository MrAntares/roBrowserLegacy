/**
 * Core/MemoryManager.js
 *
 * Memory Manager
 *
 * Set up a cache context to avoid re-loading/parsing files each time, files are removed automatically if not used
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import MemoryItem from 'Core/MemoryItem.js';
import Configs from 'Core/Configs.js';

/**
 * List of files in memory
 * @var List MemoryItem
 */
const _memory = {};

/**
 * Remove files from memory if not used until a period of time.
 * PHP servers: 30s is safe to avoid high memory usage on shared hosting.
 * Node.js (RemoteClient-JS): 120-300s recommended, heap is usually abundant.
 * @var {number}
 */
function detectSafariMemoryMode() {
	try {
		if (typeof navigator === 'undefined') return false;
		const ua = String(navigator.userAgent || '');
		const platform = String(navigator.platform || '');
		const maxTouch = typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0;
		if (/MobileRAGNAPH-APK|Android/i.test(ua)) return false;
		if (/iPhone|iPad|iPod/i.test(ua)) return true;
		if ((platform === 'MacIntel' || /Macintosh/i.test(ua)) && maxTouch > 1) return true;
		if (/Safari/i.test(ua) && /AppleWebKit/i.test(ua) && !/(Chrome|Chromium|Edg|Firefox|OPR|CriOS|FxiOS)/i.test(ua)) {
			return true;
		}
		return false;
	} catch (_e) {
		return false;
	}
}

const _isSafariLowMem = detectSafariMemoryMode();
const _rememberTime = _isSafariLowMem
	? Math.min(Configs.get('memoryCacheTTL', 300 * 1000), 35 * 1000)
	: Configs.get('memoryCacheTTL', 300 * 1000); // 5 min (35s on Safari)

/**
 * @var {number} last time we clean up variables
 */
let _lastCheckTick = 0;

/**
 * @var {number} perform the clean up every 30 secs (10 secs on Safari)
 */
const _cleanUpInterval = _isSafariLowMem ? 10 * 1000 : 30 * 1000;
const _maxSafariEntries = 180;
const _protectedCacheRegex = /\.(xml|txt|csv)$|basic_interface|login_interface|navigation_interface|renewalparty|cursors\./i;

/**
 * Safe requestIdleCallback wrapper (Safari / SFSafariViewController fallback)
 */
const _scheduleIdle =
	typeof requestIdleCallback === 'function'
		? requestIdleCallback
		: cb => setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 8 }), 16);

/**
 * Async cleanup state tracking.
 * These variables are used to split memory cleanup into small chunks
 * to avoid blocking the main thread during large clean operations.
 */
let _cleaningInProgress = false; // Prevents multiple clean cycles running at the same time
let _cleanIndex = 0; // Tracks the current cleanup position
let _filesToClean = []; // List of memory entries scheduled for removal
class MemoryManager {
	/**
	 * Get back data from memory
	 *
	 * @param {string} filename
	 * @param {function} onload - optional
	 * @param {function} onerror - optional
	 * @return mixed data
	 */
	static get = (filename, onload, onerror) => {
		// Not in memory yet, create slot
		if (!_memory[filename]) {
			_memory[filename] = new MemoryItem();
		}

		const item = _memory[filename];

		if (onload) {
			item.addEventListener('load', onload);
		}

		if (onerror) {
			item.addEventListener('error', onerror);
		}

		return item.data;
	};

	/**
	 * Check if the entry exists
	 *
	 * @param {string} filename
	 * @return boolean isInMemory
	 */
	static exist = filename => {
		return !!_memory[filename];
	};

	/**
	 * Stored data in memory
	 *
	 * @param {string} filename
	 * @param {string|object} data
	 * @param {string} error - optional
	 */
	static set = (filename, data, error) => {
		// Not in memory yet, create slot
		if (!_memory[filename]) {
			_memory[filename] = new MemoryItem();
		}

		if (error || !data) {
			_memory[filename].onerror(error);
		} else {
			_memory[filename].onload(data);
		}
	};

	/**
	 * Clean up not used data from memory
	 *
	 * @param {object} gl - WebGL Context
	 * @param {number} now - game tick
	 */
	static clean = (gl, now) => {
		// Skip cleanup if interval has not elapsed or if an async cleanup is already running
		if (_lastCheckTick + _cleanUpInterval > now || _cleaningInProgress) {
			return;
		}

		const files = [];
		_filesToClean = []; // Reset pending cleanup list

		const keys = Object.keys(_memory);
		const count = keys.length;
		const tick = now - _rememberTime;

		for (let i = 0; i < count; ++i) {
			const item = _memory[keys[i]];
			if (item.complete && item.lastTimeUsed < tick) {
				_filesToClean.push(keys[i]); // Collect unused memory entries instead of removing them immediately
			}
		}
		// If nothing expired yet, still enforce Safari entry cap if cache grew large
		if (_filesToClean.length === 0) {
			_lastCheckTick = now;
			if (_isSafariLowMem && count > _maxSafariEntries) {
				MemoryManager.prune(gl, _rememberTime, _maxSafariEntries);
			}
			return;
		}

		// Mark cleanup as running to avoid re-entry
		_cleaningInProgress = true;
		_cleanIndex = 0;

		const chunkLimit = _isSafariLowMem ? 25 : 5;

		// Perform cleanup incrementally during idle time (safe fallback on Safari)
		_scheduleIdle(function cleanChunk(deadline) {
			let processed = 0;
			const maxProcess = Math.min(chunkLimit, _filesToClean.length - _cleanIndex);

			while (_cleanIndex < _filesToClean.length && processed < maxProcess && deadline.timeRemaining() > 0) {
				MemoryManager.remove(gl, _filesToClean[_cleanIndex]);
				files.push(_filesToClean[_cleanIndex]);
				_cleanIndex++;
				processed++;
			}

			if (_cleanIndex < _filesToClean.length) {
				_scheduleIdle(cleanChunk);
			} else {
				_cleaningInProgress = false;
				_lastCheckTick = now;
				_filesToClean = [];

				if (_isSafariLowMem && Object.keys(_memory).length > _maxSafariEntries) {
					MemoryManager.prune(gl, _rememberTime, _maxSafariEntries);
				}

				if (files.length) {
					console.log(
						'%c[MemoryManager] - Removed ' + files.length + ' unused elements from memory.',
						'color:#d35111',
						{ files }
					);
				}
			}
		});
	};

	/**
	 * Force immediate cleanup of memory entries matching an optional regex.
	 * Useful after bulk loading (e.g., DB.lazyInit) to free parsed file data.
	 *
	 * @param {object} gl - WebGL Context (can be null)
	 * @param {RegExp} [regex] - Optional pattern to match filenames. If omitted, all complete items are removed.
	 */
	/**
	 * Safari / Low-Memory pruner: evicts idle entries older than maxAgeMs and enforces a
	 * hard maxEntries cap (oldest lastTimeUsed first) without disturbing _lastCheckTick.
	 */
	static prune = (gl, maxAgeMs = 30 * 1000, maxEntries = _maxSafariEntries) => {
		const now = Date.now();
		const cutoff = now - maxAgeMs;
		const keys = Object.keys(_memory);
		const evictable = [];
		let removedCount = 0;

		for (let i = 0; i < keys.length; ++i) {
			const key = keys[i];
			const item = _memory[key];
			if (!item || !item.complete) {
				continue;
			}
			if (_protectedCacheRegex.test(key)) {
				continue;
			}
			if (item.lastTimeUsed < cutoff) {
				MemoryManager.remove(gl, key);
				removedCount++;
			} else {
				evictable.push({ key, t: item.lastTimeUsed || 0 });
			}
		}

		if (evictable.length > maxEntries) {
			evictable.sort((a, b) => a.t - b.t);
			const overflow = evictable.length - maxEntries;
			for (let i = 0; i < overflow; ++i) {
				MemoryManager.remove(gl, evictable[i].key);
				removedCount++;
			}
		}

		return removedCount;
	};

	static forceClean = async (gl, regex) => {
		const keys = Object.keys(_memory);
		const removed = [];

		keys.forEach(key => {
			const item = _memory[key];
			if (item.complete && (!regex || key.match(regex))) {
				MemoryManager.remove(gl, key);
				removed.push(key);
			}
		});

		if (removed.length) {
			console.log('%c[MemoryManager] - Removed ' + removed.length + ' elements from memory.', 'color:#d35111', {
				files: removed
			});
		}
	};

	/**
	 * Remove Item from memory
	 *
	 * @param {object} gl - WebGL Context
	 * @param {string} filename
	 */
	static remove = (gl, filename) => {
		// Not found or filename is undefined?
		if (!filename || !_memory[filename]) {
			return;
		}

		const file = MemoryManager.get(filename);
		let ext = '';
		let i, count;

		const matches = filename.match(/\.[^.]+$/);

		if (matches) {
			ext = matches.toString().toLowerCase();
		}

		// Free file
		if (file) {
			switch (ext) {
				// Delete GPU textures from sprites
				case '.spr':
					if (file.frames) {
						for (i = 0, count = file.frames.length; i < count; ++i) {
							if (file.frames[i].texture && gl != null && gl.isTexture(file.frames[i].texture)) {
								gl.deleteTexture(file.frames[i].texture);
							}
						}
					}
					if (file.texture && gl != null && gl.isTexture(file.texture)) {
						gl.deleteTexture(file.texture);
					}
					// Give back the room SpriteAtlas packed the frames into
					if (file._atlasRelease) {
						file._atlasRelease();
					}
					break;

				// Delete palette
				case '.pal':
					if (file.texture && gl != null && gl.isTexture(file.texture)) {
						gl.deleteTexture(file.texture);
					}
					break;

				// Delete GPU textures from STR effects
				case '.str':
					if (file.layers) {
						for (i = 0, count = file.layers.length; i < count; ++i) {
							if (file.layers[i].materials) {
								for (let j = 0, matCount = file.layers[i].materials.length; j < matCount; ++j) {
									if (
										file.layers[i].materials[j] &&
										gl != null &&
										gl.isTexture(file.layers[i].materials[j])
									) {
										gl.deleteTexture(file.layers[i].materials[j]);
									}
								}
							}
						}
					}
					break;

				// If file is a blob, remove it (wav, mp3, lua, lub, txt, ...)
				default:
					if (file.match && file.match(/^blob:/)) {
						URL.revokeObjectURL(file);
					}
					break;
			}
		}

		// Delete from memory
		delete _memory[filename];
	};

	/**
	 * Search files in memory based on a regex
	 *
	 * @param regex
	 * @return string[] filename
	 */
	static search = regex => {
		return Object.keys(_memory).filter(k => k.match(regex));
	};
}
/**
 * Export methods
 */
export default MemoryManager;
