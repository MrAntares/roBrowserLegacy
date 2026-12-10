/**
 * Renderer/Effects/EffectTextureCache.js
 *
 * Shared WebGL texture cache for effect instances, scoped per WebGL context.
 * Avoids redundant image decoding, canvas creation, and GPU texImage2D uploads
 * when hundreds of effect particles/cylinders/billboards share the same texture.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Client from 'Core/Client.js';
import WebGL from 'Utils/WebGL.js';

/**
 * WeakMap<WebGLRenderingContext, Map<string, { texture: WebGLTexture|null, waiting: function[] }>>
 */
const _caches = new WeakMap();

function getContextCache(gl) {
	let cache = _caches.get(gl);
	if (!cache) {
		cache = new Map();
		_caches.set(gl, cache);
	}
	return cache;
}

class EffectTextureCache {
	/**
	 * Load (or reuse) a texture for the given GL context and file path.
	 *
	 * @param {WebGLRenderingContext} gl
	 * @param {string} path Full VFS path (e.g. 'data/texture/effect/foo.tga')
	 * @param {function} onload Called with the WebGLTexture once ready
	 * @param {string} [cacheKey] Optional key override (e.g. for distinct wrap modes)
	 */
	static getTexture(gl, path, onload, cacheKey, onError) {
		if (!gl || (gl.isContextLost && gl.isContextLost())) {
			return;
		}
		const key = cacheKey || path;
		const cache = getContextCache(gl);
		let entry = cache.get(key);

		if (!entry) {
			entry = { texture: null, waiting: [] };
			cache.set(key, entry);
			const failEntry = () => {
				const waiting = entry.waiting.splice(0);
				if (cache.get(key) === entry) {
					cache.delete(key);
				}
				for (let i = 0; i < waiting.length; ++i) {
					if (waiting[i].onError) {
						waiting[i].onError();
					}
				}
			};
			const uploadTexture = WebGL.loadTexture || WebGL.texture;

			Client.loadFile(
				path,
				buffer => {
					uploadTexture(
						gl,
						buffer,
						texture => {
							if (cache.get(key) !== entry) {
								// Cache was cleared while loading (e.g. map change).
								if (!gl.isContextLost || !gl.isContextLost()) {
									gl.deleteTexture(texture);
								}
								return;
							}
							entry.texture = texture;
							const waiting = entry.waiting.splice(0);
							for (let i = 0; i < waiting.length; ++i) {
								waiting[i].onload(texture);
							}
						},
						failEntry
					);
				},
				failEntry
			);
		}

		if (entry.texture) {
			onload(entry.texture);
		} else {
			entry.waiting.push({ onload, onError });
		}
	}

	/**
	 * Try loading the first available texture from an ordered list of VFS paths.
	 *
	 * @param {WebGLRenderingContext} gl
	 * @param {string[]} paths Ordered candidate paths
	 * @param {function} onload Called with the first loaded WebGLTexture
	 * @param {function} [isCancelled] Optional predicate checked before trying the next candidate
	 */
	static getTextureWithFallback(gl, paths, onload, isCancelled) {
		if (!Array.isArray(paths) || paths.length === 0) {
			return;
		}
		function tryPath(index) {
			if (index >= paths.length || (isCancelled && isCancelled())) {
				return;
			}
			EffectTextureCache.getTexture(
				gl,
				paths[index],
				tex => {
					if (!isCancelled || !isCancelled()) {
						onload(tex);
					}
				},
				undefined,
				() => tryPath(index + 1)
			);
		}
		tryPath(0);
	}

	/**
	 * Delete all cached textures for the given GL context (e.g. on map change).
	 *
	 * @param {WebGLRenderingContext} gl
	 */
	static clear(gl) {
		if (!gl) {
			return;
		}
		const cache = _caches.get(gl);
		if (!cache) {
			return;
		}
		const lost = gl.isContextLost && gl.isContextLost();
		cache.forEach(entry => {
			if (entry.texture && !lost) {
				gl.deleteTexture(entry.texture);
			}
			entry.waiting.length = 0;
		});
		cache.clear();
	}
}

export default EffectTextureCache;
