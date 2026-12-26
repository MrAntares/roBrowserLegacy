/**
 * UI/Components/Intro/WebInstaller.js
 *
 * Mobile-safe OPFS Web Installer (Auto-Retry & Shared-Hosting Resilient):
 * - Dedicated Worker + createSyncAccessHandle() (no .crswap overhead, off main thread)
 * - 4 MiB HTTP Range chunking with full fetch + body retry (up to 10 attempts + backoff)
 * - Per-chunk stall timeout + shared-hosting pacing to prevent "Failed to fetch" drops
 * - Automatic resume across app restarts or network hiccups
 * - Hides internal GRF filenames from UI progress and error messages
 */

import Configs from 'Core/Configs.js';

const DIR_NAME = 'ro_web_installer';
const META_FILE = '_manifest_meta.json';
const CHUNK_SIZE = 4 * 1024 * 1024; // 4 MiB per Range request (lower drop risk & RAM on mobile)
const MAX_CHUNK_ATTEMPTS = 10;
const CHUNK_TIMEOUT_MS = 45000; // Abort & retry a stalled chunk after 45s
const INTER_CHUNK_DELAY_MS = 80; // Gentle pacing to avoid shared-hosting burst throttling
const INTER_FILE_DELAY_MS = 250;

/**
 * GRF download list (highest-priority patch GRF first, data.grf last).
 */
const DEFAULT_FILES = [
	{ name: 'mobile.grf', url: 'https://mobileragnaph.xyz/mobileragna/mobile.grf', version: '1.0', size: 0 },
	{ name: 'texture.grf', url: 'https://mobileragnaph.xyz/mobileragna/texture.grf', version: '1.0', size: 0 },
	{ name: 'sprite.grf', url: 'https://mobileragnaph.xyz/mobileragna/sprite.grf', version: '1.0', size: 0 },
	{ name: 'data.grf', url: 'https://mobileragnaph.xyz/mobileragna/data.grf', version: '1.0', size: 0 }
];

let _activeWorker = null;
let _resolvedManifest = null;

function isSupported() {
	return !!(
		typeof window !== 'undefined' &&
		window.isSecureContext &&
		navigator.storage &&
		typeof navigator.storage.getDirectory === 'function'
	);
}

async function getInstallDir() {
	const root = await navigator.storage.getDirectory();
	return root.getDirectoryHandle(DIR_NAME, { create: true });
}

async function readMeta(dir) {
	try {
		const handle = await dir.getFileHandle(META_FILE);
		const file = await handle.getFile();
		return JSON.parse(await file.text()) || {};
	} catch (_e) {
		return {};
	}
}

async function writeMeta(dir, meta) {
	const fh = await dir.getFileHandle(META_FILE, { create: true });
	const bytes = new TextEncoder().encode(JSON.stringify(meta, null, 2));
	if (typeof fh.createWritable === 'function') {
		const writable = await fh.createWritable();
		await writable.write(bytes);
		await writable.close();
		return;
	}
	await runWorkerMetaWrite(bytes);
}

function runWorkerMetaWrite(bytes) {
	return new Promise((resolve, reject) => {
		const code = `
			self.onmessage = async (e) => {
				let h = null;
				try {
					const root = await navigator.storage.getDirectory();
					const dir = await root.getDirectoryHandle(${JSON.stringify(DIR_NAME)}, { create: true });
					const fh = await dir.getFileHandle(${JSON.stringify(META_FILE)}, { create: true });
					h = await fh.createSyncAccessHandle();
					h.truncate(0);
					h.write(new Uint8Array(e.data), { at: 0 });
					h.flush();
					h.close();
					self.postMessage({ ok: true });
				} catch (err) {
					if (h) try { h.close(); } catch (_e) {}
					self.postMessage({ ok: false, error: err && err.message ? err.message : String(err) });
				}
			};
		`;
		const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
		const w = new Worker(url);
		URL.revokeObjectURL(url);
		w.onmessage = e => {
			w.terminate();
			if (e.data.ok) resolve();
			else reject(new Error(e.data.error || 'Failed writing installer metadata'));
		};
		const copy = bytes.slice();
		w.postMessage(copy.buffer, [copy.buffer]);
	});
}

async function loadManifest(forceRefresh = false) {
	if (_resolvedManifest && !forceRefresh) {
		return _resolvedManifest;
	}

	const winCfg = typeof window !== 'undefined' && window.ROConfig ? window.ROConfig : {};
	const manifestUrl = Configs.get('webInstallerManifestUrl') || winCfg.webInstallerManifestUrl;
	if (manifestUrl) {
		try {
			const res = await fetch(manifestUrl, { cache: 'no-store' });
			if (res.ok) {
				const json = await res.json();
				const list = Array.isArray(json) ? json : json.files;
				if (Array.isArray(list)) {
					_resolvedManifest = list.filter(f => f && f.name && f.url);
					return _resolvedManifest;
				}
			}
		} catch (err) {
			console.warn('[WebInstaller] Failed to fetch manifest URL:', err);
		}
	}

	const cfgFiles = Configs.get('webInstallerFiles') || winCfg.webInstallerFiles;
	if (Array.isArray(cfgFiles) && cfgFiles.length) {
		_resolvedManifest = cfgFiles.filter(f => f && f.name && f.url);
		return _resolvedManifest;
	}

	_resolvedManifest = DEFAULT_FILES;
	return _resolvedManifest;
}

function formatBytes(bytes) {
	if (!bytes || bytes <= 0) return '0 B';
	if (bytes >= 1024 * 1024 * 1024) return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GiB';
	if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MiB';
	if (bytes >= 1024) return (bytes / 1024).toFixed(1) + ' KiB';
	return bytes + ' B';
}

async function getStatus(forceRefresh = false) {
	const supported = isSupported();
	const manifest = await loadManifest(forceRefresh);

	if (!supported) {
		return {
			supported: false,
			configured: manifest.length > 0,
			installedCount: 0,
			totalCount: manifest.length,
			pending: manifest,
			installedBytes: 0,
			hasPartial: false,
			ready: false
		};
	}

	if (!manifest.length) {
		return {
			supported: true,
			configured: false,
			installedCount: 0,
			totalCount: 0,
			pending: [],
			installedBytes: 0,
			hasPartial: false,
			ready: false
		};
	}

	const dir = await getInstallDir();
	const meta = await readMeta(dir);
	const pending = [];
	let installedCount = 0;
	let installedBytes = 0;
	let hasPartial = false;

	for (const item of manifest) {
		const record = meta[item.name];
		let valid = false;

		if (record && record.complete !== false && String(record.version) === String(item.version)) {
			try {
				const fh = await dir.getFileHandle(item.name);
				const file = await fh.getFile();
				if (file.size > 0 && (!record.size || file.size === record.size)) {
					valid = true;
					installedCount++;
					installedBytes += file.size;
				}
			} catch (_e) {
				valid = false;
			}
		} else if (record && record.complete === false && String(record.version) === String(item.version)) {
			try {
				const fh = await dir.getFileHandle(item.name);
				const file = await fh.getFile();
				if (file.size > 0) {
					hasPartial = true;
				}
			} catch (_e) {}
		}

		if (!valid) {
			pending.push(item);
		}
	}

	return {
		supported: true,
		configured: true,
		installedCount,
		totalCount: manifest.length,
		pending,
		installedBytes,
		hasPartial,
		ready: pending.length === 0 && manifest.length > 0
	};
}

/**
 * Download a single file inside a Dedicated Worker using createSyncAccessHandle() + 4 MiB Range chunks
 * with full fetch + body retry and backoff.
 */
function downloadFileInWorker({ url, name, expectedSize, resume, fileIndex, fileCount, onProgress }) {
	return new Promise((resolve, reject) => {
		const workerCode = `
			const DIR_NAME = ${JSON.stringify(DIR_NAME)};
			const CHUNK_SIZE = ${CHUNK_SIZE};
			const MAX_CHUNK_ATTEMPTS = ${MAX_CHUNK_ATTEMPTS};
			const CHUNK_TIMEOUT_MS = ${CHUNK_TIMEOUT_MS};
			const INTER_CHUNK_DELAY_MS = ${INTER_CHUNK_DELAY_MS};
			const STREAM_FLUSH_SIZE = 4 * 1024 * 1024;
			let abortController = null;
			let userCancelled = false;

			function sleep(ms, signal) {
				return new Promise((res, rej) => {
					if (signal && signal.aborted) {
						const err = new Error('Aborted');
						err.name = 'AbortError';
						rej(err);
						return;
					}
					const tid = setTimeout(() => {
						if (signal) signal.removeEventListener('abort', onAbort);
						res();
					}, ms);
					const onAbort = () => {
						clearTimeout(tid);
						const err = new Error('Aborted');
						err.name = 'AbortError';
						rej(err);
					};
					if (signal) signal.addEventListener('abort', onAbort, { once: true });
				});
			}

			function isRetryableStatus(status) {
				return status === 408 || status === 425 || status === 429 || (status >= 500 && status <= 599);
			}

			function makeChunkSignal(parentSignal, timeoutMs) {
				const ctrl = new AbortController();
				const onParentAbort = () => ctrl.abort('user-cancel');
				if (parentSignal.aborted) {
					ctrl.abort('user-cancel');
				} else {
					parentSignal.addEventListener('abort', onParentAbort, { once: true });
				}
				let timedOut = false;
				const tid = setTimeout(() => {
					timedOut = true;
					ctrl.abort('chunk-timeout');
				}, timeoutMs);
				return {
					signal: ctrl.signal,
					wasTimeout: () => timedOut,
					cleanup: () => {
						clearTimeout(tid);
						parentSignal.removeEventListener('abort', onParentAbort);
					}
				};
			}

			self.onmessage = async (e) => {
				const msg = e.data;
				if (msg.cmd === 'cancel') {
					userCancelled = true;
					if (abortController) abortController.abort();
					return;
				}
				if (msg.cmd !== 'start') return;

				let syncHandle = null;
				let writable = null;
				userCancelled = false;
				abortController = new AbortController();

				const emit = (received, total, bytesPerSec, retryInfo = null) => {
					self.postMessage({
						type: 'progress',
						received,
						total,
						percent: total > 0 ? Math.min(100, (received / total) * 100) : -1,
						bytesPerSec,
						retryInfo
					});
				};

				try {
					const root = await navigator.storage.getDirectory();
					const dir = await root.getDirectoryHandle(DIR_NAME, { create: true });
					const fh = await dir.getFileHandle(msg.name, { create: true });

					let offset = 0;
					const useSync = typeof fh.createSyncAccessHandle === 'function';

					if (useSync) {
						syncHandle = await fh.createSyncAccessHandle();
						offset = msg.resume ? syncHandle.getSize() : 0;
						if (!msg.resume) syncHandle.truncate(0);
					} else {
						const existing = msg.resume ? (await fh.getFile()).size : 0;
						writable = await fh.createWritable({ keepExistingData: msg.resume && existing > 0 });
						offset = msg.resume ? existing : 0;
						if (offset > 0) await writable.seek(offset);
					}

					const writeAt = async (u8, pos) => {
						if (syncHandle) {
							let written = 0;
							while (written < u8.byteLength) {
								written += syncHandle.write(u8.subarray(written), { at: pos + written });
							}
						} else {
							await writable.write(u8);
						}
					};

					// Check total file size first via HEAD (with brief retries; failure still stays in Range Mode!)
					let totalSize = msg.expectedSize || 0;
					for (let hAttempt = 0; hAttempt < 3; hAttempt++) {
						const hc = makeChunkSignal(abortController.signal, 15000);
						try {
							const headOpts = {
								method: 'HEAD',
								mode: 'cors',
								cache: 'no-store',
								signal: hc.signal
							};
							if (msg.adminHeader) {
								headOpts.headers = { 'X-MRP-Admin': msg.adminHeader };
							}
							const headRes = await fetch(msg.url, headOpts);
							hc.cleanup();
							if (headRes.ok) {
								const len = parseInt(headRes.headers.get('content-length') || '0', 10);
								if (len > 0) totalSize = len;
								break;
							}
							if (headRes.status === 403 || headRes.status === 404) {
								throw new Error('HTTP ' + headRes.status + ' downloading core client files');
							}
						} catch (err) {
							hc.cleanup();
							if (userCancelled || (err && /HTTP 40[34]/.test(err.message || ''))) throw err;
							if (hAttempt < 2) {
								await sleep(600 * (hAttempt + 1), abortController.signal);
							}
						}
					}

					// Already complete from a previous interrupted run
					if (totalSize > 0 && offset === totalSize) {
						if (syncHandle) { syncHandle.flush(); syncHandle.close(); syncHandle = null; }
						if (writable) { await writable.close(); writable = null; }
						self.postMessage({ type: 'done', size: offset });
						return;
					}
					if (totalSize > 0 && offset > totalSize) {
						offset = 0;
						if (syncHandle) syncHandle.truncate(0);
						else {
							await writable.truncate(0);
							await writable.seek(0);
						}
					}

					let speedBytes = 0;
					let lastSpeedTick = performance.now();
					let bytesPerSec = 0;
					let lastEmit = 0;
					let chunksSinceFlush = 0;

					async function streamResponseToDisk(res) {
						if (!res.body) throw new Error('ReadableStream unavailable');
						const reader = res.body.getReader();
						const buf = new Uint8Array(STREAM_FLUSH_SIZE);
						let filled = 0;

						while (true) {
							const { done, value } = await reader.read();
							if (done) break;

							let srcPos = 0;
							while (srcPos < value.byteLength) {
								const space = buf.byteLength - filled;
								const take = Math.min(space, value.byteLength - srcPos);
								buf.set(value.subarray(srcPos, srcPos + take), filled);
								filled += take;
								srcPos += take;

								if (filled === buf.byteLength) {
									await writeAt(buf, offset);
									offset += filled;
									filled = 0;
								}
							}

							speedBytes += value.byteLength;
							const now = performance.now();
							const dt = (now - lastSpeedTick) / 1000;
							if (dt >= 0.5) {
								bytesPerSec = speedBytes / dt;
								speedBytes = 0;
								lastSpeedTick = now;
							}
							if (now - lastEmit >= 200) {
								lastEmit = now;
								emit(offset + filled, totalSize, bytesPerSec);
							}
						}

						if (filled > 0) {
							await writeAt(buf.subarray(0, filled), offset);
							offset += filled;
						}
					}

					// Always use Mode A (Range chunks) unless the server explicitly returns 200 OK instead of 206.
					// Both fetch() AND res.arrayBuffer() are inside the retry loop so mid-chunk drops auto-recover.
					while (true) {
						const end = totalSize > 0
							? Math.min(offset + CHUNK_SIZE - 1, totalSize - 1)
							: offset + CHUNK_SIZE - 1;

						let chunkBytes = null;
						let finishedVia200 = false;
						let finishedVia416 = false;
						let resetOffset416 = false;
						let lastErr = null;

						for (let attempt = 1; attempt <= MAX_CHUNK_ATTEMPTS; attempt++) {
							const cs = makeChunkSignal(abortController.signal, CHUNK_TIMEOUT_MS);
							try {
								const reqHeaders = { Range: 'bytes=' + offset + '-' + end };
								if (msg.adminHeader) {
									reqHeaders['X-MRP-Admin'] = msg.adminHeader;
								}
								const res = await fetch(msg.url, {
									method: 'GET',
									mode: 'cors',
									cache: 'no-store',
									headers: reqHeaders,
									signal: cs.signal
								});

								if (res.status === 416) {
									const cr = res.headers.get('content-range') || '';
									const m = cr.match(/\\/(\\d+)$/);
									cs.cleanup();
									if (m && offset === parseInt(m[1], 10)) {
										totalSize = offset;
										finishedVia416 = true;
									} else {
										offset = 0;
										if (syncHandle) syncHandle.truncate(0);
										else { await writable.truncate(0); await writable.seek(0); }
										resetOffset416 = true;
									}
									lastErr = null;
									break;
								}

								if (res.status === 200) {
									// Server ignored Range header; stream full response once (no per-chunk timeout)
									cs.cleanup();
									offset = 0;
									if (syncHandle) syncHandle.truncate(0);
									else { await writable.truncate(0); await writable.seek(0); }
									const len = parseInt(res.headers.get('content-length') || '0', 10);
									if (len > 0) totalSize = len;
									await streamResponseToDisk(res);
									finishedVia200 = true;
									lastErr = null;
									break;
								}

								if (isRetryableStatus(res.status)) {
									cs.cleanup();
									throw new Error('Transient HTTP ' + res.status);
								}

								if (res.status !== 206) {
									cs.cleanup();
									const hardErr = new Error('HTTP ' + res.status + ' downloading core client files');
									hardErr.nonRetryable = true;
									throw hardErr;
								}

								const cr = res.headers.get('content-range') || '';
								const match = cr.match(/\\/(\\d+)$/);
								if (match) totalSize = parseInt(match[1], 10);

								// Read full 4 MiB body INSIDE retry loop so mid-chunk disconnects auto-retry!
								const chunkBuf = await res.arrayBuffer();
								cs.cleanup();

								const u8 = new Uint8Array(chunkBuf);
								const expectedLen = end - offset + 1;
								// Guard against truncated response bodies from dropped connections
								if (u8.byteLength === 0 && totalSize > 0 && offset < totalSize) {
									throw new Error('Empty chunk received');
								}
								if (totalSize > 0 && u8.byteLength < expectedLen && offset + u8.byteLength < totalSize) {
									throw new Error('Truncated chunk (' + u8.byteLength + '/' + expectedLen + ')');
								}

								chunkBytes = u8;
								lastErr = null;
								break;
							} catch (err) {
								cs.cleanup();
								if (userCancelled) {
									const ab = new Error('Aborted');
									ab.name = 'AbortError';
									throw ab;
								}
								if (err && err.nonRetryable) {
									throw err;
								}
								lastErr = cs.wasTimeout() ? new Error('Connection timed out') : err;
								if (attempt < MAX_CHUNK_ATTEMPTS) {
									const backoffMs = Math.min(12000, 1000 * attempt + Math.floor(Math.random() * 400));
									emit(offset, totalSize, 0, { attempt: attempt + 1, maxAttempts: MAX_CHUNK_ATTEMPTS });
									await sleep(backoffMs, abortController.signal);
								}
							}
						}

						if (lastErr) throw lastErr;
						if (finishedVia200 || finishedVia416) break;
						if (resetOffset416) continue;
						if (!chunkBytes || !chunkBytes.byteLength) break;

						await writeAt(chunkBytes, offset);
						offset += chunkBytes.byteLength;
						speedBytes += chunkBytes.byteLength;
						chunksSinceFlush++;

						// Flush every 2 chunks (8 MiB) so progress survives unexpected disconnects
						if (syncHandle && chunksSinceFlush >= 2) {
							syncHandle.flush();
							chunksSinceFlush = 0;
						}

						const now = performance.now();
						const dt = (now - lastSpeedTick) / 1000;
						if (dt >= 0.4) {
							bytesPerSec = speedBytes / dt;
							speedBytes = 0;
							lastSpeedTick = now;
						}
						emit(offset, totalSize, bytesPerSec, null);

						if (totalSize > 0 && offset >= totalSize) {
							break;
						}

						if (INTER_CHUNK_DELAY_MS > 0) {
							await sleep(INTER_CHUNK_DELAY_MS, abortController.signal);
						}
					}

					if (syncHandle) {
						syncHandle.flush();
						syncHandle.close();
						syncHandle = null;
					}
					if (writable) {
						await writable.close();
						writable = null;
					}

					emit(offset, offset, bytesPerSec, null);
					self.postMessage({ type: 'done', size: offset });
				} catch (err) {
					if (syncHandle) {
						try { syncHandle.flush(); syncHandle.close(); } catch (_e) {}
						syncHandle = null;
					}
					if (writable) {
						try { await writable.abort(); } catch (_e) {}
						writable = null;
					}
					const isAbort = userCancelled || (err && err.name === 'AbortError');
					self.postMessage({
						type: 'error',
						aborted: isAbort,
						error: err && err.message ? err.message : String(err)
					});
				}
			};
		`;

		const blobUrl = URL.createObjectURL(new Blob([workerCode], { type: 'application/javascript' }));
		const worker = new Worker(blobUrl);
		URL.revokeObjectURL(blobUrl);
		_activeWorker = worker;

		worker.onmessage = e => {
			const data = e.data;
			if (data.type === 'progress') {
				if (onProgress) {
					onProgress({
						fileIndex,
						fileCount,
						filename: 'core client files',
						received: data.received,
						total: data.total,
						percent: data.percent,
						bytesPerSec: data.bytesPerSec,
						retryInfo: data.retryInfo || null
					});
				}
			} else if (data.type === 'done') {
				_activeWorker = null;
				worker.terminate();
				resolve(data.size);
			} else if (data.type === 'error') {
				_activeWorker = null;
				worker.terminate();
				const err = new Error(data.error || 'Download failed');
				if (data.aborted) err.name = 'AbortError';
				reject(err);
			}
		};

		worker.onerror = err => {
			_activeWorker = null;
			worker.terminate();
			reject(new Error(err && err.message ? err.message : 'Worker crashed'));
		};

		let adminHeader = '';
		try {
			adminHeader = (typeof localStorage !== 'undefined' && localStorage.getItem('mrp_pc_grf')) || '';
		} catch (_e) {}

		const absUrl = new URL(url, window.location.href).href;
		worker.postMessage({
			cmd: 'start',
			url: absUrl,
			name,
			expectedSize: expectedSize || 0,
			resume: !!resume,
			adminHeader
		});
	});
}

async function install(onProgress) {
	if (!isSupported()) {
		throw new Error('Client Installer requires HTTPS (or localhost) in a modern browser.');
	}

	if (navigator.storage.persist) {
		try {
			await navigator.storage.persist();
		} catch (_e) {}
	}

	const status = await getStatus(true);
	if (!status.configured) {
		throw new Error('No core client files configured.');
	}
	if (!status.pending.length) {
		return status;
	}

	// Pre-check available browser storage quota before starting multi-GB downloads
	if (navigator.storage.estimate) {
		try {
			const est = await navigator.storage.estimate();
			const needed = status.pending.reduce((sum, f) => sum + (f.size || 0), 0);
			const free = (est.quota || 0) - (est.usage || 0);
			if (needed > 0 && free > 0 && needed > free) {
				throw new Error(
					`Not enough browser storage: need ${formatBytes(needed)}, only ${formatBytes(free)} available.`
				);
			}
		} catch (err) {
			if (err && /Not enough browser storage/.test(err.message)) throw err;
		}
	}

	const dir = await getInstallDir();
	const meta = await readMeta(dir);

	for (let i = 0; i < status.pending.length; i++) {
		const item = status.pending[i];
		const prev = meta[item.name];
		const canResume = !!(prev && prev.complete === false && String(prev.version) === String(item.version));

		// Mark as in-progress before starting so crashes/reloads resume from the saved offset
		meta[item.name] = {
			version: String(item.version),
			size: item.size || 0,
			complete: false,
			updatedAt: Date.now()
		};
		await writeMeta(dir, meta);

		const finalSize = await downloadFileInWorker({
			url: item.url,
			name: item.name,
			expectedSize: item.size || 0,
			resume: canResume,
			fileIndex: i + 1,
			fileCount: status.pending.length,
			onProgress
		});

		meta[item.name] = {
			version: String(item.version),
			size: finalSize,
			complete: true,
			updatedAt: Date.now()
		};
		await writeMeta(dir, meta);

		if (i < status.pending.length - 1 && INTER_FILE_DELAY_MS > 0) {
			await new Promise(r => setTimeout(r, INTER_FILE_DELAY_MS));
		}
	}

	return await getStatus(false);
}

function cancel() {
	if (_activeWorker) {
		try {
			_activeWorker.postMessage({ cmd: 'cancel' });
		} catch (_e) {}
	}
}

async function uninstall() {
	cancel();
	if (!isSupported()) return;
	try {
		const root = await navigator.storage.getDirectory();
		await root.removeEntry(DIR_NAME, { recursive: true });
	} catch (_e) {}
}

async function getInstalledFiles() {
	if (!isSupported()) return [];
	const manifest = await loadManifest(false);
	if (!manifest.length) return [];

	const dir = await getInstallDir();
	const meta = await readMeta(dir);
	const files = [];
	const grfOrder = [];

	for (const item of manifest) {
		const record = meta[item.name];
		if (!record || record.complete === false || String(record.version) !== String(item.version)) {
			continue;
		}
		try {
			const fh = await dir.getFileHandle(item.name);
			const file = await fh.getFile();
			if (file.size > 0) {
				file.fullPath = item.name;
				files.push(file);
				if (/\.grf$/i.test(item.name)) {
					grfOrder.push(item.name);
				}
			}
		} catch (_e) {}
	}

	if (grfOrder.length && !files.some(f => /^data\.ini$/i.test(f.name))) {
		const iniLines = ['[Data]', ...grfOrder.map((name, idx) => `${idx}=${name}`)];
		const iniFile = new File([iniLines.join('\r\n') + '\r\n'], 'DATA.INI', { type: 'text/plain' });
		iniFile.fullPath = 'DATA.INI';
		files.unshift(iniFile);
	}

	return files;
}

export default {
	isSupported,
	formatBytes,
	getStatus,
	install,
	cancel,
	uninstall,
	getInstalledFiles
};
