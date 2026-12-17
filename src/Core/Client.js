/**
 * Core/Client.js
 *
 * Client Manager
 * Manage client files, load GRFs, DATA.INI, extract files from GRFs, ...
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

// Load dependencies
import Executable from 'Utils/Executable.js';
import Configs from 'Core/Configs.js';
import Thread from 'Core/Thread.js';
import Memory from 'Core/MemoryManager.js';
import PACKETVER from 'Network/PacketVerManager.js';
import Texture from 'Utils/Texture.js';
import WebGL from 'Utils/WebGL.js';
import GraphicsSettings from 'Preferences/Graphics.js';
import PerfProbe from 'Core/PerfProbe.js';

// Raw tables are tied to a client archive, even when their paths are identical.
const DB_FILE_PATTERN = /\.(?:lua|lub|txt|csv|xml|bson|otf)$/i;
let dbFileGeneration = 0;
const _pendingGpuUploads = [];

async function getActiveGLContext() {
	const Renderer = (await import('Renderer/Renderer.js')).default;
	const gl = Renderer.getContext();
	if (Renderer.contextLost || !gl || (gl.isContextLost && gl.isContextLost())) {
		return null;
	}
	return gl;
}

function cacheResponseFor(filename, callback) {
	const generation = dbFileGeneration;
	return function (data, error, input) {
		if (DB_FILE_PATTERN.test(filename) && generation !== dbFileGeneration) return;
		callback(data, error, input);
	};
}

class Client {
	/**
	 * Initialize Client
	 * Load interesting files (executable, data.ini, GRFs, ...)
	 *
	 * @param {Array} FileList to load
	 */
	static init(files) {
		let i, count;
		const packetver = Configs.get('packetver');
		const remoteClient = Configs.get('remoteClient');

		function OnDate(date) {
			// Avoid errors
			if (date > 20000000) {
				PACKETVER.value = date;
			}
		}

		// Find executable and set the packetver
		if (!packetver || String(packetver).match(/^executable$/i)) {
			for (i = 0, count = files.length; i < count; ++i) {
				if (Executable.isROExec(files[i])) {
					Executable.getDate(files[i], OnDate);
					break;
				}
			}
		} else if (typeof packetver === 'number') {
			PACKETVER.value = packetver;
		}

		// GRF Host config
		if (remoteClient) {
			Thread.send('SET_HOST', remoteClient);
		}

		// Save full client
		savingFiles(files);
	}

	/**
	 * Get a file from Game Data files
	 *
	 * @param {string} filename
	 * @param {function} onload
	 * @param {function} onerror
	 * @param {Array} args - optional
	 */
	static getFile(filename, onload, onerror, args) {
		if (!Memory.exist(filename)) {
			Thread.send('GET_FILE', { filename, args: args || null }, cacheResponseFor(filename, onFileGetted));
		}

		return Memory.get(filename, onload, onerror);
	}

	/**
	 * Get raw file bytes from Game Data files in a separate cache namespace so
	 * raw buffers never collide with Client.loadFile's processed asset entries.
	 *
	 * @param {string} filename
	 * @param {function} onload
	 * @param {function} onerror
	 * @param {object} [args]
	 */
	static getRawFile(filename, onload, onerror, args) {
		const cacheKey = 'raw:' + filename;
		if (!Memory.exist(cacheKey)) {
			Thread.send('GET_FILE', { filename, args: args || null }, (data, error) => {
				Memory.set(cacheKey, data, error);
			});
		}

		return Memory.get(cacheKey, onload, onerror);
	}

	/**
	 * Get files from Game Data files
	 *
	 * @param {string[]} filenames
	 * @param {function} callback once loaded
	 */
	static getFiles(filenames, callback) {
		let index;
		const count = filenames.length;
		const out = new Array(count);

		function onload(data) {
			out[index++] = data;

			if (index === count) {
				if (callback) {
					callback.apply(null, out);
				}
				return;
			}

			Client.getFile(filenames[index], onload);
		}

		index = 0;

		Client.getFile(filenames[index], onload);
	}

	/**
	 * Get and load a file from Game Data files
	 *
	 * @param {string} filename
	 * @param {function} onload
	 * @param {function} onerror
	 * @param {Array} args - optional
	 */
	static loadFile(filename, onload, onerror, args) {
		if (!onload && !onerror) {
			const hit = Memory.getIfLoaded(filename);
			if (hit !== undefined) {
				return hit;
			}
		}

		if (!Memory.exist(filename)) {
			Thread.send('LOAD_FILE', { filename, args: args || {} }, cacheResponseFor(filename, onFileLoaded));
		}

		return Memory.get(filename, onload, onerror);
	}

	/** Discard raw archive tables and prevent older in-flight responses from repopulating the cache. */
	static invalidateDBFiles() {
		dbFileGeneration++;
		for (const filename of Memory.search(DB_FILE_PATTERN)) {
			Memory.remove(null, filename);
		}
	}

	/**
	 * Resume GPU texture uploads that were deferred while WebGL context was lost.
	 */
	static resumePendingGpuUploads() {
		if (!_pendingGpuUploads.length) {
			return;
		}
		const pending = _pendingGpuUploads.splice(0);
		for (let i = 0; i < pending.length; i++) {
			const item = pending[i];
			onFileLoaded(item.data, item.error, item.input);
		}
	}

	/**
	 * Get and load files from Game Data files
	 *
	 * @param {string[]} filenames
	 * @param {function} callback once loaded
	 */
	static loadFiles(filenames, callback) {
		let index;
		const count = filenames.length;
		const out = new Array(count);

		function onload(data) {
			out[index++] = data;

			if (index === count) {
				if (callback) {
					callback.apply(null, out);
				}
				return;
			}

			Client.loadFile(filenames[index], onload);
		}

		index = 0;

		Client.loadFile(filenames[index], onload);
	}

	/**
	 * Apply a regex on fileList to search a file
	 *
	 * @param regex
	 * @param callback
	 */
	static search(regex, callback) {
		Thread.send('SEARCH_FILE', regex, callback);
	}

	/**
	 * Update the persistent resource cache version scope.
	 *
	 * @param {string|number} version
	 */
	static setCacheVersion(version) {
		Thread.send('SET_CACHE_VERSION', version ?? '');
	}

	/**
	 * Clear persistent cached remote resources.
	 *
	 * @param {boolean} [currentNamespaceOnly=false]
	 * @param {function} [callback]
	 */
	static clearResourceCache(currentNamespaceOnly = false, callback) {
		Thread.send('CLEAR_RESOURCE_CACHE', { currentNamespaceOnly: !!currentNamespaceOnly }, callback);
	}

	/**
	 * Retrieve persistent resource cache statistics.
	 *
	 * @param {boolean} [currentNamespaceOnly=false]
	 * @param {function} [callback]
	 */
	static getResourceCacheStats(currentNamespaceOnly = false, callback) {
		Thread.send('GET_RESOURCE_CACHE_STATS', { currentNamespaceOnly: !!currentNamespaceOnly }, callback);
	}

	static onFilesLoaded = () => {};
}

/**
 * Saving fullclient files in filesystem, display a progressbar during the upload
 *
 * @param {Array} FileList
 */
function savingFiles(files) {
	const progressbar = document.createElement('div');
	const info = document.createElement('div');
	let last_tick = Date.now();
	const list = [];
	let i, count;

	if (files.length) {
		// Progressbar
		progressbar.style.position = 'fixed';
		progressbar.style.zIndex = '2147483647';
		progressbar.style.top = '0px';
		progressbar.style.left = '0px';
		progressbar.style.backgroundColor = 'rgb(180,0,0)';
		progressbar.style.transition = 'width 500ms linear';
		progressbar.style.width = '0px';
		progressbar.style.height = '3px';
		progressbar.onmouseover = () => {
			info.style.display = 'block';
		};
		progressbar.onmouseout = () => {
			info.style.display = 'none';
		};

		// Progress text on hover 'Saving fullclient... (x%)'
		info.textContent = 'Saving fullclient... (0.00 %)';
		info.style.position = 'absolute';
		info.style.left = '20px';
		info.style.top = '0px';
		info.style.whiteSpace = 'nowrap';
		info.style.zIndex = '2147483646';
		info.style.height = '12px';
		info.style.padding = '5px';
		info.style.background = 'linear-gradient( rgb(180,0,0), rgb(136,0,0) 30%)';
		info.style.color = 'white';
		info.style.textShadow = '1px 1px black';
		info.style.borderBottomLeftRadius = '5px';
		info.style.borderBottomRightRadius = '5px';
		info.style.textAlign = 'center';
		info.style.width = '160px';
		info.style.display = 'none';

		document.body.appendChild(progressbar);
		document.body.appendChild(info);

		// Get progress on saving the client
		Thread.hook('CLIENT_SAVE_PROGRESS', data => {
			const now = Date.now();
			if (last_tick + 400 < now) {
				progressbar.style.width = data.total.perc + '%';
				info.textContent = 'Saving fullclient... (' + data.total.perc + ' %)';
				last_tick = now;
			}
		});

		Thread.hook('CLIENT_SAVE_COMPLETE', () => {
			if (progressbar.parentNode) {
				document.body.removeChild(progressbar);
			}
			if (info.parentNode) {
				document.body.removeChild(info);
			}
		});

		// Seems like files property are reset when sent to another thread
		for (i = 0, count = files.length; i < count; ++i) {
			list.push({
				file: files[i],
				path: files[i].fullPath || files[i].relativePath || files[i].webkitRelativePath || files[i].name
			});
		}
	}

	// Get temporary storage info at main thread, the worker can't access it.
	// https://github.com/vthibault/roBrowser/issues/110
	const temporaryStorage = navigator.temporaryStorage ||
		navigator.webkitTemporaryStorage || {
			queryUsageAndQuota: function (callback) {
				callback(0, 0);
			}
		};

	temporaryStorage.queryUsageAndQuota((used, remaining) => {
		const quota = {
			used: used,
			remaining: remaining
		};

		// Initialize client files (load GRF, etc).
		Thread.send(
			'CLIENT_INIT',
			{
				files: list,
				grfList: Configs.get('grfList') || 'DATA.INI',
				save: !!Configs.get('saveFiles'),
				quota: quota,
				cacheVersion: Configs.get('cacheVersion') ?? '',
				enableResourceCache: Configs.get('resourceCache', true)
			},
			(...args) => Client.onFilesLoaded(...args)
		);
	});
}

function onFileGetted(data, error, input) {
	Memory.set(input.filename, data, error);
}

function uploadFrameTexture(gl, frame) {
	const tex = gl.createTexture();
	const precision = GraphicsSettings.pixelPerfectSprites ? gl.NEAREST : frame.type ? gl.LINEAR : gl.NEAREST;
	const size = frame.type ? gl.RGBA : gl.LUMINANCE;
	gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
	gl.bindTexture(gl.TEXTURE_2D, tex);
	gl.texImage2D(gl.TEXTURE_2D, 0, size, frame.width, frame.height, 0, size, gl.UNSIGNED_BYTE, frame.data);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, precision);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, precision);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	return tex;
}

function attachLazyFrameTexture(gl, frame) {
	frame._texture = null;
	Object.defineProperty(frame, 'texture', {
		configurable: true,
		enumerable: true,
		get() {
			if (!this._texture && this.data && (!gl.isContextLost || !gl.isContextLost())) {
				this._texture = uploadFrameTexture(gl, this);
			}
			return this._texture;
		},
		set(value) {
			this._texture = value;
		}
	});
}

async function onFileLoaded(data, error, input) {
	let i, count, j;
	let gl, frames, texture, layers, palette;

	if (data && !error) {
		switch (input.filename.substr(-3)) {
			// Remove magenta on textures
			case 'bmp': {
				Texture.load(data, function (success) {
					const t0 = PerfProbe.enabled ? performance.now() : 0;
					if (!success || !this) {
						Memory.set(input.filename, null, error || 'Failed to load BMP');
						if (PerfProbe.enabled) {
							PerfProbe.endPhase(PerfProbe.PHASE.ASSET_UPLOAD_BMP, t0);
						}
						return;
					}
					if (
						typeof this.toBlob === 'function' &&
						typeof URL !== 'undefined' &&
						typeof URL.createObjectURL === 'function'
					) {
						this.toBlob(blob => {
							if (blob) {
								const url = URL.createObjectURL(blob);
								Texture.retainBlob(url);
								Memory.set(input.filename, url, error);
							} else {
								Memory.set(input.filename, this.toDataURL(), error);
							}
						}, 'image/png');
					} else {
						Memory.set(input.filename, this.toDataURL(), error);
					}
					if (PerfProbe.enabled) {
						PerfProbe.endPhase(PerfProbe.PHASE.ASSET_UPLOAD_BMP, t0);
					}
				});
				return;
			}

			// Load str textures
			case 'str': {
				gl = await getActiveGLContext();
				if (!gl) {
					_pendingGpuUploads.push({ data, error, input });
					return;
				}
				const strT0 = PerfProbe.enabled ? performance.now() : 0;
				layers = data.layers;

				for (i = 0; i < data.layernum; ++i) {
					layers[i].materials = new Array(layers[i].texcnt);

					for (j = 0; j < layers[i].texcnt; ++j) {
						(function (url, materials, textureId) {
							Client.loadFile(url, function (loadedUrl) {
								WebGL.texture(gl, loadedUrl, function (loadedTexture) {
									materials[textureId] = loadedTexture;
								});
							});
						})(layers[i].texname[j], layers[i].materials, j);
					}
				}

				Memory.set(input.filename, data, error);
				if (PerfProbe.enabled) {
					PerfProbe.endPhase(PerfProbe.PHASE.ASSET_UPLOAD_STR, strT0);
				}
				return;
			}

			case 'spr': {
				gl = await getActiveGLContext();
				if (!gl) {
					_pendingGpuUploads.push({ data, error, input });
					return;
				}
				const sprT0 = PerfProbe.enabled ? performance.now() : 0;
				frames = data.frames;
				count = frames.length;

				// Defer per-frame standalone WebGLTexture uploads until a frame is actually
				// drawn outside SpriteAtlas (avoids uploading 100-300 redundant textures per .spr)
				for (i = 0; i < count; i++) {
					attachLazyFrameTexture(gl, frames[i]);
				}

				// Send palette to GPU
				if (data.rgba_index !== 0) {
					data.texture = gl.createTexture();
					gl.bindTexture(gl.TEXTURE_2D, data.texture);
					gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data.palette);
					gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
					gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
				}

				Memory.set(input.filename, data, error);
				if (PerfProbe.enabled) {
					PerfProbe.endPhase(PerfProbe.PHASE.ASSET_UPLOAD_SPR, sprT0);
				}
				return;
			}

			// Build palette
			case 'pal': {
				const enableMipmap = Configs.get('enableMipmap');
				gl = await getActiveGLContext();
				if (!gl) {
					_pendingGpuUploads.push({ data, error, input });
					return;
				}
				const palT0 = PerfProbe.enabled ? performance.now() : 0;
				texture = gl.createTexture();
				palette = new Uint8Array(data);

				gl.bindTexture(gl.TEXTURE_2D, texture);
				gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, palette);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
				if (enableMipmap) {
					gl.generateMipmap(gl.TEXTURE_2D);
				}

				Memory.set(input.filename, { palette: palette, texture: texture }, error);
				if (PerfProbe.enabled) {
					PerfProbe.endPhase(PerfProbe.PHASE.ASSET_UPLOAD_PAL, palT0);
				}
				return;
			}
		}
	}

	Memory.set(input.filename, data, error);
}

/**
 * Export
 */
export default Client;
