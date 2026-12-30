/**
 * Core/FileManager.js
 *
 * Manage and load files
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import GameFile from 'Loaders/GameFile.js';
import World from 'Loaders/World.js';
import Ground from 'Loaders/Ground.js';
import Altitude from 'Loaders/Altitude.js';
import Model from 'Loaders/Model.js';
import Sprite from 'Loaders/Sprite.js';
import Action from 'Loaders/Action.js';
import Str from 'Loaders/Str.js';
import Imf from 'Loaders/Imf.js';
import FileSystem from 'Core/FileSystem.js';
import ResourceCache from 'Core/ResourceCache.js';

// Load dependencies
/* global process */
let fs = null;

const isElectron = typeof process !== 'undefined' && process.versions?.electron;

if (isElectron) {
	try {
		// eslint-disable-next-line
		const req = Function('return require')();
		fs = req('fs');
	} catch {
		//ignore error
	}
}

/**
 * Batch file loading - groups requests within a frame and sends them as one
 * Falls back to individual requests if batch endpoint is unavailable
 */
const _batchQueue = [];
let _batchTimer = null;

/**
 * In-flight remote resource requests keyed by "<namespace>::<normalizedPath>"
 * Used to deduplicate concurrent requests for the same uncached/revalidating resource.
 */
const _inFlightRequests = new Map();

/**
 * Extract HTTP caching headers from a Fetch Headers object.
 *
 * @param {Headers} headers
 * @returns {object}
 */
function extractFetchHeaders(headers) {
	if (!headers || typeof headers.get !== 'function') {
		return {};
	}
	return {
		etag: headers.get('etag'),
		cacheControl: headers.get('cache-control'),
		expires: headers.get('expires'),
		lastModified: headers.get('last-modified'),
		age: headers.get('age'),
		date: headers.get('date'),
		contentType: headers.get('content-type') || ''
	};
}

/**
 * Determine whether a target URL is cross-origin relative to the current execution context.
 *
 * @param {string} url
 * @returns {boolean}
 */
function isCrossOriginUrl(url) {
	try {
		const base =
			typeof self !== 'undefined' && self.location && self.location.href ? self.location.href : undefined;
		if (!base) {
			return false;
		}
		const current = new URL(base);
		if (current.origin === 'null') {
			return false;
		}
		const resolved = new URL(url, base);
		return resolved.origin !== current.origin;
	} catch (_e) {
		return false;
	}
}

/**
 * Perform an HTTP GET request using Fetch API (with XHR fallback),
 * supporting conditional If-None-Match requests and HTTP 304 responses.
 *
 * @param {string} url
 * @param {string|null} etag
 * @returns {Promise<{status: number, buffer: ArrayBuffer|null, headers: object, isCors: boolean}>}
 */
function fetchRemoteResource(url, etag) {
	if (typeof fetch !== 'undefined') {
		const options = etag ? { headers: { 'If-None-Match': etag } } : undefined;
		return fetch(url, options).then(response => {
			const headers = extractFetchHeaders(response.headers);
			const isCors =
				typeof response.type === 'string' ? response.type === 'cors' : isCrossOriginUrl(response.url || url);

			if (response.status === 304) {
				return { status: 304, buffer: null, headers, isCors };
			}

			if (!response.ok) {
				throw new Error('HTTP ' + response.status);
			}

			// Detect HTML error pages returned with 200 status
			if (headers.contentType.indexOf('text/html') !== -1) {
				throw new Error('Received HTML instead of binary data (likely 404 page)');
			}

			return response.arrayBuffer().then(buffer => ({
				status: response.status,
				buffer,
				headers,
				isCors
			}));
		});
	}

	// Fallback to XMLHttpRequest for older environments
	return new Promise((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		xhr.open('GET', url, true);
		xhr.responseType = 'arraybuffer';
		if (etag) {
			xhr.setRequestHeader('If-None-Match', etag);
		}
		xhr.onload = () => {
			const headers = {
				etag: xhr.getResponseHeader('ETag'),
				cacheControl: xhr.getResponseHeader('Cache-Control'),
				expires: xhr.getResponseHeader('Expires'),
				lastModified: xhr.getResponseHeader('Last-Modified'),
				age: xhr.getResponseHeader('Age'),
				date: xhr.getResponseHeader('Date'),
				contentType: xhr.getResponseHeader('Content-Type') || ''
			};
			const isCors = isCrossOriginUrl(xhr.responseURL || url);

			if (xhr.status === 304) {
				resolve({ status: 304, buffer: null, headers, isCors });
			} else if (xhr.status === 200) {
				if (headers.contentType.indexOf('text/html') !== -1) {
					reject(new Error('Received HTML instead of binary data (likely 404 page)'));
					return;
				}
				resolve({ status: 200, buffer: xhr.response, headers, isCors });
			} else {
				reject(new Error('HTTP ' + xhr.status));
			}
		};
		xhr.onerror = () => {
			reject(new Error('Network error'));
		};

		try {
			xhr.send(null);
		} catch (e) {
			reject(e);
		}
	});
}

/**
 * FileManager namespace
 */
class FileManager {
	/**
	 * Where is the remote client located ?
	 * @var {string} http
	 */
	static remoteClient = '';

	/**
	 * Optional client/data version identifier used to scope persistent cache entries.
	 * @var {string}
	 */
	static cacheVersion = '';

	/**
	 * Whether the persistent IndexedDB resource cache is enabled for remote fetches.
	 * @var {boolean}
	 */
	static enableResourceCache = true;

	/**
	 * Get the active persistent cache namespace for the current remoteClient and cacheVersion.
	 *
	 * @returns {string}
	 */
	static getCacheNamespace() {
		return ResourceCache.buildNamespace(FileManager.remoteClient, FileManager.cacheVersion);
	}

	/**
	 * Clear persistent cached remote resources.
	 *
	 * @param {boolean} [currentNamespaceOnly=false]
	 * @returns {Promise<boolean>}
	 */
	static clearCache(currentNamespaceOnly = false) {
		const namespace = currentNamespaceOnly ? FileManager.getCacheNamespace() : null;
		return ResourceCache.clear(namespace);
	}

	/**
	 * Retrieve persistent cache usage statistics.
	 *
	 * @param {boolean} [currentNamespaceOnly=false]
	 * @returns {Promise<{available: boolean, count: number, totalSize: number, namespace: string|null}>}
	 */
	static getCacheStats(currentNamespaceOnly = false) {
		const namespace = currentNamespaceOnly ? FileManager.getCacheNamespace() : null;
		return ResourceCache.getStats(namespace);
	}

	/**
	 * List of Game Archives loads
	 * @var {array} GameFile[]
	 */
	static gameFiles = [];

	/**
	 * Files alias
	 * @var {object}
	 */
	static filesAlias = {};

	/**
	 * Initialize file manager with a list of files
	 *
	 * @param {mixed} grf list
	 */
	static init(grfList) {
		let content, files, result, regex;
		let i,
			count,
			sortBySize = true;
		let list = [];

		// load GRFs from a file (DATA.INI)
		if (typeof grfList === 'string') {
			if (fs) {
				content = fs.readFileSync(grfList);
			} else if ((files = FileSystem.search(grfList)).length) {
				content = new FileReaderSync().readAsText(files[0]);
			} else {
				grfList = /\.grf$/i;
			}

			if (content) {
				regex = /(\d+)=([^\s]+)/g;

				// Get a list of GRF
				while ((result = regex.exec(content))) {
					list[parseInt(result[1])] = result[2];
				}

				// Remove empty slot from list
				for (i = 0, count = list.length; i < count; ) {
					if (list[i] === undefined) {
						list.splice(i, 1);
						count--;
						continue;
					}
					i++;
				}

				grfList = list;
				sortBySize = false;
			}
		}

		// Load grfs from a list defined by the user
		if (grfList instanceof Array) {
			list = grfList;
			for (i = 0, count = list.length; i < count; ++i) {
				if (fs && fs.existsSync(list[i])) {
					list[i] = {
						name: list[i],
						size: fs.statSync(list[i]).size,
						fd: fs.openSync(list[i], 'r')
					};
					continue;
				}
				list[i] = FileSystem.getFileSync(list[i]);
			}
		}

		// Search GRF from a regex
		if (grfList instanceof RegExp) {
			list = FileSystem.search(grfList);
		}

		if (sortBySize) {
			list.sort(function (a, b) {
				return a.size - b.size;
			});
		}

		// Load Game files
		for (i = 0, count = list.length; i < count; ++i) {
			FileManager.addGameFile(list[i]);
		}
	}

	/**
	 * Add a game archive to the list
	 *
	 * @param {File} file to load
	 */
	static addGameFile(file) {
		try {
			const grf = new GameFile();
			grf.load(file);

			FileManager.gameFiles.push(grf);

			if (FileManager.onGameFileLoaded) {
				FileManager.onGameFileLoaded(file.name);
			}
		} catch (e) {
			if (FileManager.onGameFileError) {
				FileManager.onGameFileError(file.name, e.message);
			}
		}
	}

	/**
	 * Clean up Game files
	 */
	static clean() {
		FileManager.gameFiles.length = 0;
	}

	/**
	 * Search a file in each GameFile
	 *
	 * @param {RegExp} regex
	 * @return {Array} filename list
	 */
	static search(regex) {
		// Use hosted client (only one to be async ?)
		if (!FileManager.gameFiles.length && FileManager.remoteClient) {
			const req = new XMLHttpRequest();
			req.open('POST', FileManager.remoteClient, false);
			req.setRequestHeader('Content-type', 'application/x-www-form-urlencoded');
			req.overrideMimeType('text/plain; charset=ISO-8859-1');
			req.send('filter=' + encodeURIComponent(regex.source));
			return req.responseText.split('\n');
		}

		return Array.from(new Set(FileManager.gameFiles.flatMap(file => file.table.data.match(regex) || [])));
	}

	/**
	 * Get a file
	 *
	 * @param {string} filename
	 * @param {function} callback
	 */
	static get(filename, callback) {
		// Trim the path
		filename = filename.replace(/^\s+|\s+$/g, '');

		if (fs && fs.existsSync(filename)) {
			callback(fs.readFileSync(filename));
			return;
		}

		const searchGameFilesOrRemote = () => {
			const path = filename.replace(/\//g, '\\');
			const fileList = FileManager.gameFiles;
			const count = fileList.length;

			for (let i = 0; i < count; ++i) {
				if (fileList[i].getFile(path, callback)) {
					return;
				}
			}

			// Not in GRFs ? Try to load it from
			// remote client host
			FileManager.getHTTP(filename, callback);
		};

		// Preserve uploaded FullClient files and unmarked legacy loose client files,
		// while bypassing the separate HTTP fallback directory (`http-cache-v1/`) when
		// IndexedDB resource caching is active.
		const usePersistentCache = FileManager.enableResourceCache && ResourceCache.isAvailable();

		// Search in filesystem
		FileSystem.getFile(
			filename,

			// Found in file system, youhou !
			function onFound(file) {
				const reader = new FileReader();
				reader.onloadend = function onLoad(event) {
					callback(event.target.result);
				};
				reader.readAsArrayBuffer(file);
			},

			// Not found, fetching files
			searchGameFilesOrRemote,
			{ skipHttpCache: usePersistentCache }
		);
	}

	/**
	 * Trying to load a file from the remote host
	 *
	 * @param {string} filename
	 * @param {function} callback
	 */
	static getHTTP(filename, callback) {
		filename = filename.replace(/\\/g, '/');
		let url = filename.replace(/[^/]+/g, a => {
			return encodeURIComponent(a);
		});

		// Use http request here
		if (!FileManager.remoteClient) {
			url = '/client/' + url;
		} else {
			url = FileManager.remoteClient + url;
		}

		// Don't load mp3 sounds to avoid blocking the queue
		// They can be load by the HTML5 Audio
		if (filename.match(/\.(mp3|wav)$/)) {
			callback(url);
			return;
		}

		const namespace = FileManager.getCacheNamespace();
		const normalizedPath = ResourceCache.normalizePath(filename);
		const inflightKey = `${namespace}::${normalizedPath}`;

		// Deduplicate concurrent requests for the same resource
		const existingWaiters = _inFlightRequests.get(inflightKey);
		if (existingWaiters) {
			existingWaiters.push(callback);
			return;
		}

		const waiters = [callback];
		_inFlightRequests.set(inflightKey, waiters);

		const finish = (buffer, error) => {
			_inFlightRequests.delete(inflightKey);
			for (let i = 0; i < waiters.length; ++i) {
				try {
					if (error !== undefined) {
						waiters[i](buffer, error);
					} else {
						waiters[i](buffer);
					}
				} catch (cbErr) {
					console.error('[FileManager] Callback error for', filename, cbErr);
				}
			}
		};

		FileManager._resolveRemoteResource(filename, normalizedPath, url, namespace)
			.then(result => {
				finish(result.buffer, result.error);
			})
			.catch(() => {
				finish(null, "Can't get file");
			});
	}

	/**
	 * Resolve a remote resource using the persistent cache and HTTP ETag validation.
	 *
	 * @param {string} filename
	 * @param {string} normalizedPath
	 * @param {string} url
	 * @param {string} namespace
	 * @returns {Promise<{buffer: ArrayBuffer|null, error?: string}>}
	 */
	static async _resolveRemoteResource(filename, normalizedPath, url, namespace) {
		const useCache = FileManager.enableResourceCache && ResourceCache.isAvailable();
		let cachedEntry = null;
		let cacheStatus = 'miss';

		if (useCache) {
			cachedEntry = await ResourceCache.get(normalizedPath, namespace);
			cacheStatus = ResourceCache.evaluateEntry(cachedEntry);

			if (cacheStatus === 'fresh') {
				ResourceCache.touch(cachedEntry);
				return { buffer: cachedEntry.data };
			}
		}

		const conditionalEtag = cacheStatus === 'revalidate' && cachedEntry?.etag ? cachedEntry.etag : null;

		let response;
		try {
			response = await fetchRemoteResource(url, conditionalEtag);
		} catch (err) {
			// If a conditional request failed due to network/CORS (e.g. server does not allow
			// If-None-Match in Access-Control-Allow-Headers), retry once unconditionally
			// without corrupting the existing cached entry.
			if (conditionalEtag && err instanceof TypeError) {
				try {
					response = await fetchRemoteResource(url, null);
				} catch (_retryErr) {
					return { buffer: null, error: "Can't get file" };
				}
			} else {
				return { buffer: null, error: "Can't get file" };
			}
		}

		if (response.status === 304) {
			if (cachedEntry && cachedEntry.data && cachedEntry.data.byteLength > 0) {
				if (useCache) {
					ResourceCache.refreshMetadata(
						normalizedPath,
						{
							expectedEtag: conditionalEtag,
							etag: response.headers.etag,
							cacheControl: response.headers.cacheControl,
							expires: response.headers.expires,
							lastModified: response.headers.lastModified,
							age: response.headers.age,
							date: response.headers.date,
							isCors: response.isCors
						},
						namespace
					);
				}
				return { buffer: cachedEntry.data };
			}

			// Unexpected 304 without cached bytes: fetch unconditionally
			try {
				response = await fetchRemoteResource(url, null);
			} catch (_e) {
				return { buffer: null, error: "Can't get file" };
			}
		}

		if (response.buffer) {
			if (useCache) {
				ResourceCache.set(
					normalizedPath,
					response.buffer,
					{
						etag: response.headers.etag,
						cacheControl: response.headers.cacheControl,
						expires: response.headers.expires,
						lastModified: response.headers.lastModified,
						age: response.headers.age,
						date: response.headers.date,
						isCors: response.isCors,
						source: 'remote'
					},
					namespace
				);
			} else {
				// Preserve legacy FileSystem fallback only when IndexedDB caching is disabled or unavailable
				FileSystem.saveFile(filename, response.buffer);
			}
			return { buffer: response.buffer };
		}

		return { buffer: null, error: "Can't get file" };
	}

	static getBatchHTTP(filename, callback) {
		// Only batch when using remote client
		if (!FileManager.remoteClient) {
			FileManager.getHTTP(filename, callback);
			return;
		}

		_batchQueue.push({ filename: filename, callback: callback });

		if (!_batchTimer) {
			_batchTimer = setTimeout(() => {
				const queue = _batchQueue.splice(0);
				_batchTimer = null;

				// Single file - no need to batch
				if (queue.length === 1) {
					FileManager.getHTTP(queue[0].filename, queue[0].callback);
					return;
				}

				const files = queue.map(q => {
					return q.filename.replace(/\\/g, '/');
				});

				fetch(FileManager.remoteClient + 'batch', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ files: files })
				})
					.then(r => {
						return r.json();
					})
					.then(results => {
						queue.forEach(q => {
							const key = q.filename.replace(/\\/g, '/');
							if (results[key]) {
								const binary = atob(results[key]);
								const buffer = new ArrayBuffer(binary.length);
								const view = new Uint8Array(buffer);
								for (let i = 0; i < binary.length; i++) {
									view[i] = binary.charCodeAt(i);
								}
								q.callback(buffer);
								FileSystem.saveFile(q.filename, buffer);
							} else {
								q.callback(null, "Can't get file");
							}
						});
					})
					.catch(() => {
						// Fallback: load individually
						queue.forEach(q => {
							FileManager.getHTTP(q.filename, q.callback);
						});
					});
			}, 16); // Wait 1 frame (~16ms) to group requests
		}
	}

	/**
	 * Load a file
	 *
	 * @param {string} filename
	 * @param {function} callback
	 * @return {string|object}
	 */
	static load(filename, callback, args) {
		if (!filename) {
			callback(null, 'undefined ?');
			return;
		}

		filename = filename.replace(/^\s+|\s+$/g, '');

		FileManager.get(filename, (buffer, error) => {
			const ext = filename
				.match(/.[^.]+$/)
				.toString()
				.substr(1)
				.toLowerCase();
			let result = null;

			if (!buffer || buffer.byteLength === 0) {
				callback(null, error);
				return;
			}

			error = null;

			try {
				switch (ext) {
					// Regular images files
					case 'jpg':
					case 'jpeg':
					case 'bmp':
					case 'gif':
					case 'png':
						result = URL.createObjectURL(new Blob([buffer], { type: 'image/' + ext }));
						break;

					// Audio
					case 'wav':
					case 'mp3':
					case 'ogg':
						// From GRF : change the data to an URI
						if (buffer instanceof ArrayBuffer) {
							result = URL.createObjectURL(new Blob([buffer], { type: 'audio/' + ext }));
							break;
						}
						result = buffer;
						break;

					case 'tga':
						result = buffer;
						break;

					// Texts
					case 'xml':
					case 'txt':
					case 'lua':
					case 'lub':
					case 'csv':
						result = new Uint8Array(buffer);
						break;

					// Sprite
					case 'spr': {
						const spr = new Sprite(buffer);
						if (args && args.to_rgba) {
							spr.switchToRGBA();
						}

						result = spr.compile();
						break;
					}
					// Binary
					case 'rsw':
						result = new World(buffer);
						break;

					case 'gnd':
						result = new Ground(buffer);
						break;

					case 'gat':
						result = new Altitude(buffer);
						break;

					case 'rsm':
					case 'rsm2':
						result = new Model(buffer);
						break;

					case 'act':
						result = new Action(buffer).compile();
						break;

					case 'str':
						result = new Str(buffer, args?.texturePath ?? '');
						break;

					case 'imf':
						result = new Imf(buffer);
						break;

					default:
						result = buffer;
						break;
				}
			} catch (e) {
				error = e.message;
			}

			callback(result, error);
		});
	}
}
/**
 * Export
 */
export default FileManager;
