/**
 * Core/ThreadTransfer.js
 *
 * Collect exclusively-owned ArrayBuffers from worker results so postMessage
 * transfers them zero-copy instead of structured-cloning megabytes on the main thread.
 *
 * IMPORTANT: Never collect raw file ArrayBuffers returned directly by FileManager.get
 * (e.g. GET_FILE, .tga, .txt, .lua) because FileManager may still share those buffers
 * with async ResourceCache.set(), FileSystem.saveFile(), or concurrent _inFlightRequests
 * waiters. Only collect buffers freshly allocated during compilation (SPR frames/palette,
 * compiled GND meshes/lightmaps, merged RSM mesh buffers).
 */

function pushOwnedBuffer(view, out, seen) {
	if (!view || !ArrayBuffer.isView(view)) {
		return;
	}
	const buf = view.buffer;
	if (buf instanceof ArrayBuffer && buf.byteLength > 0 && !seen.has(buf)) {
		seen.add(buf);
		out.push(buf);
	}
}

/**
 * Collect detachable ArrayBuffers from a FileManager.load() result.
 *
 * @param {*} result
 * @returns {ArrayBuffer[]}
 */
export function collectLoadFileTransferables(result) {
	if (!result || typeof result !== 'object') {
		return [];
	}

	// Compiled SPR object returned by SPR.prototype.compile():
	// every frame.data and the sliced palette are freshly allocated standalone buffers.
	if (Array.isArray(result.frames) && typeof result.rgba_index === 'number') {
		const out = [];
		const seen = new Set();
		const frames = result.frames;
		for (let i = 0; i < frames.length; ++i) {
			if (frames[i]) {
				pushOwnedBuffer(frames[i].data, out, seen);
			}
		}
		pushOwnedBuffer(result.palette, out, seen);
		return out;
	}

	return [];
}

/**
 * Collect detachable ArrayBuffers from a MapLoader.ondata() payload.
 *
 * @param {string} type
 * @param {*} data
 * @returns {ArrayBuffer[]}
 */
export function collectMapDataTransferables(type, data) {
	if (!data || typeof data !== 'object') {
		return [];
	}

	const out = [];
	const seen = new Set();

	if (type === 'MAP_GROUND') {
		pushOwnedBuffer(data.mesh, out, seen);
		pushOwnedBuffer(data.waterMesh, out, seen);
		pushOwnedBuffer(data.lightmap, out, seen);
		pushOwnedBuffer(data.lightmapRaw, out, seen);
		pushOwnedBuffer(data.tileColor, out, seen);
		pushOwnedBuffer(data.shadowMap, out, seen);
		pushOwnedBuffer(data.lighting, out, seen);
	} else if (type === 'MAP_MODELS') {
		pushOwnedBuffer(data.buffer, out, seen);
	}
	// Note: MAP_ALTITUDE (altitude.cells) is intentionally NOT transferred because
	// MapLoader retains loadedAltitude.cells for ground.createLightingData() later.

	return out;
}
