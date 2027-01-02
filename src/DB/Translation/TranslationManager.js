/**
 * DB/Translation/TranslationManager.js
 *
 * Server-string token translation manager (RO LATAM / \x1C...\x1C protocol).
 *
 * Supports:
 * - Simple tokens: \x1C<id>\x1C
 * - Composite tokens: \x1C<id>\x1D<arg0>\x1D<arg1>...\x1C (or \u2194 fallback separator)
 * - Nested \x1C...\x1C tokens inside composite arguments
 * - Bare token lookup for quest hunt mob names
 * - Colon-safe NPC menu splitting so ":" inside translations does not split options
 */

import Configs from 'Core/Configs.js';
import Client from 'Core/Client.js';
import TextEncoding from 'Utils/CodepageManager.js';
import defaultStringsUrl from './defaultStrings.js';

const TOKEN_CHAR = '\x1C';
const PLACEHOLDER_REGEX = /\{(\d+)\}/g;
const MENU_MARKER_REGEX = /\uE000(\d+)\uE001/g;

let _dictionary = null;
let _loadedUrl = null;
let _loadPromise = null;
let _autoLoadFailed = false;

function getMode() {
	return Configs.get('enableTranslation', 'auto');
}

function isEnabled() {
	return getMode() !== false;
}

function getTargetUrl(customUrl) {
	return customUrl || Configs.get('translationFile', null) || defaultStringsUrl;
}

function isDebugMissing() {
	return Boolean(Configs.get('translationDebug', false));
}

function isGrfPath(targetUrl) {
	return typeof targetUrl === 'string' && /^(data|System)\//i.test(targetUrl);
}

function isCompositeSep(ch) {
	return ch === '\x1D' || ch === '\u2194';
}

function lookupToken(id, missingMode) {
	if (!id) {
		return '';
	}
	if (_dictionary && Object.hasOwn(_dictionary, id)) {
		return _dictionary[id];
	}
	if (isDebugMissing()) {
		console.warn(`[TranslationManager] Missing token: ${id}`);
	}
	if (missingMode === 'missing-tag' || (missingMode === 'auto' && isDebugMissing())) {
		return `[MISSING:${id}]`;
	}
	return id;
}

function parseTokenAt(str, start, options, depth = 0) {
	if (depth > 8 || str[start] !== TOKEN_CHAR) {
		return null;
	}

	let pos = start + 1;
	while (pos < str.length && str[pos] !== TOKEN_CHAR && !isCompositeSep(str[pos])) {
		pos++;
	}
	if (pos >= str.length) {
		return null;
	}

	const id = str.slice(start + 1, pos);

	// Simple token: \x1C<id>\x1C
	if (str[pos] === TOKEN_CHAR) {
		const end = pos + 1;
		if (options.preserveOnMissing && id && (!_dictionary || !Object.hasOwn(_dictionary, id))) {
			return { value: str.slice(start, end), end };
		}
		return { value: lookupToken(id, options.missingMode), end };
	}

	// Composite token: \x1C<id>\x1D<arg0>\x1D<arg1>...\x1C
	const args = [];
	let currentArg = '';
	pos++; // skip first separator

	while (pos < str.length) {
		const ch = str[pos];
		if (isCompositeSep(ch)) {
			args.push(currentArg);
			currentArg = '';
			pos++;
			continue;
		}
		if (ch === TOKEN_CHAR) {
			if (
				currentArg.length === 0 &&
				pos + 1 < str.length &&
				str[pos + 1] !== TOKEN_CHAR &&
				!isCompositeSep(str[pos + 1])
			) {
				const inner = parseTokenAt(str, pos, options, depth + 1);
				if (
					inner &&
					inner.end < str.length &&
					(str[inner.end] === TOKEN_CHAR || isCompositeSep(str[inner.end]))
				) {
					currentArg = inner.value;
					pos = inner.end;
					continue;
				}
			}
			args.push(currentArg);
			const end = pos + 1;
			if (!_dictionary || !Object.hasOwn(_dictionary, id)) {
				if (options.preserveOnMissing) {
					return { value: str.slice(start, end), end };
				}
				return { value: lookupToken(id, options.missingMode), end };
			}
			const template = _dictionary[id];
			const value = template.replace(PLACEHOLDER_REGEX, (match, indexStr) => {
				const idx = Number(indexStr);
				return idx < args.length ? args[idx] : match;
			});
			return { value, end };
		}
		currentArg += ch;
		pos++;
	}

	return null;
}

function translateTokens(str, options) {
	let out = '';
	let i = 0;
	while (i < str.length) {
		const nextToken = str.indexOf(TOKEN_CHAR, i);
		if (nextToken === -1) {
			out += str.slice(i);
			break;
		}
		if (nextToken > i) {
			out += str.slice(i, nextToken);
		}
		const parsed = parseTokenAt(str, nextToken, options, 0);
		if (parsed) {
			out += parsed.value;
			i = parsed.end;
		} else {
			out += TOKEN_CHAR;
			i = nextToken + 1;
		}
	}
	return out;
}

function ensureAutoLoad() {
	if (getMode() !== 'auto' || _dictionary !== null || _loadPromise || _autoLoadFailed) {
		return;
	}
	TranslationManager.load().then(ok => {
		if (!ok) {
			_autoLoadFailed = true;
		}
	});
}

function fetchDictionaryFromUrl(url) {
	if (isGrfPath(url)) {
		return new Promise((resolve, reject) => {
			Client.loadFile(
				url,
				data => {
					try {
						let text;
						if (typeof data === 'string') {
							text = data;
						} else {
							const bytes =
								data instanceof Uint8Array
									? data
									: ArrayBuffer.isView(data)
										? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
										: new Uint8Array(data);
							text = TextEncoding.decode(bytes, 'utf-8');
						}
						resolve(JSON.parse(text));
					} catch (err) {
						reject(err);
					}
				},
				() => reject(new Error(`Failed to load translation file from client: ${url}`))
			);
		});
	}

	return fetch(url).then(response => {
		if (!response.ok) {
			throw new Error(`HTTP ${response.status} loading translation file: ${url}`);
		}
		return response.json();
	});
}

class TranslationManager {
	/**
	 * Load the translation dictionary asynchronously.
	 * Deduplicates concurrent calls and caches by resolved URL.
	 *
	 * @param {string} [customUrl]
	 * @returns {Promise<boolean>}
	 */
	static load(customUrl) {
		if (!isEnabled()) {
			return Promise.resolve(false);
		}

		const targetUrl = getTargetUrl(customUrl);
		if (!targetUrl) {
			return Promise.resolve(false);
		}

		if (_dictionary !== null && _loadedUrl === targetUrl) {
			return Promise.resolve(true);
		}

		if (_loadPromise && _loadPromise.url === targetUrl) {
			return _loadPromise.promise;
		}

		_autoLoadFailed = false;
		const promise = fetchDictionaryFromUrl(targetUrl)
			.then(data => {
				if (!data || typeof data !== 'object' || Array.isArray(data)) {
					throw new Error('Translation dictionary JSON must be an object');
				}
				_dictionary = data;
				_loadedUrl = targetUrl;
				return true;
			})
			.catch(error => {
				console.warn('[TranslationManager] Failed to load translation dictionary:', error);
				return false;
			})
			.finally(() => {
				if (_loadPromise && _loadPromise.promise === promise) {
					_loadPromise = null;
				}
			});

		_loadPromise = { url: targetUrl, promise };
		return promise;
	}

	/**
	 * Whether a translation dictionary is currently loaded.
	 *
	 * @returns {boolean}
	 */
	static isLoaded() {
		return _dictionary !== null;
	}

	/**
	 * Inject an in-memory dictionary (primarily for tests).
	 *
	 * @param {Object<string, string>|null} dict
	 * @param {string} [url='memory']
	 */
	static setDictionary(dict, url = 'memory') {
		_dictionary = dict;
		_loadedUrl = dict ? url : null;
		_loadPromise = null;
		_autoLoadFailed = false;
	}

	/**
	 * Reset loaded dictionary state.
	 */
	static reset() {
		_dictionary = null;
		_loadedUrl = null;
		_loadPromise = null;
		_autoLoadFailed = false;
	}

	/**
	 * Translate all \x1C...\x1C tokens inside a string.
	 * Returns immediately without allocation when no \x1C token is present.
	 *
	 * @param {string} text
	 * @param {object} [options]
	 * @param {'auto'|'missing-tag'|'id'} [options.missingMode='auto']
	 * @param {boolean} [options.preserveOnMissing=false]
	 * @returns {string}
	 */
	static translate(text, options = {}) {
		if (typeof text !== 'string' || text.length === 0 || !isEnabled()) {
			return text;
		}
		if (text.indexOf(TOKEN_CHAR) === -1) {
			return text;
		}
		if (_dictionary === null) {
			ensureAutoLoad();
			return text;
		}

		const missingMode = options.missingMode || 'auto';
		const preserveOnMissing = Boolean(options.preserveOnMissing);
		return translateTokens(text, { missingMode, preserveOnMissing });
	}

	/**
	 * Translate a string containing \x1C tokens OR a bare dictionary key (e.g. quest mobName).
	 *
	 * @param {string} text
	 * @returns {string}
	 */
	static translateTokenOrText(text) {
		if (typeof text !== 'string' || text.length === 0 || !isEnabled()) {
			return text;
		}
		if (text.indexOf(TOKEN_CHAR) !== -1) {
			return TranslationManager.translate(text);
		}
		if (_dictionary === null) {
			ensureAutoLoad();
			return text;
		}
		if (Object.hasOwn(_dictionary, text)) {
			return _dictionary[text];
		}
		return text;
	}

	/**
	 * Split a colon-separated NPC menu string into translated choices without
	 * splitting on ":" characters inside token arguments or translated strings.
	 *
	 * @param {string} menu
	 * @returns {string[]}
	 */
	static splitMenuChoices(menu) {
		if (typeof menu !== 'string' || menu.length === 0) {
			return [];
		}
		if (menu.indexOf(TOKEN_CHAR) === -1) {
			return menu.split(':');
		}

		const enabled = isEnabled();
		if (enabled && _dictionary === null) {
			ensureAutoLoad();
		}

		const translateValues = enabled && _dictionary !== null;
		const resolvedTokens = [];
		let masked = '';
		let i = 0;

		while (i < menu.length) {
			const nextToken = menu.indexOf(TOKEN_CHAR, i);
			if (nextToken === -1) {
				masked += menu.slice(i);
				break;
			}
			if (nextToken > i) {
				masked += menu.slice(i, nextToken);
			}
			const parsed = parseTokenAt(
				menu,
				nextToken,
				translateValues
					? { missingMode: 'auto', preserveOnMissing: false }
					: { missingMode: 'auto', preserveOnMissing: true },
				0
			);
			if (parsed) {
				const idx = resolvedTokens.length;
				resolvedTokens.push(translateValues ? parsed.value : menu.slice(nextToken, parsed.end));
				masked += `\uE000${idx}\uE001`;
				i = parsed.end;
			} else {
				masked += TOKEN_CHAR;
				i = nextToken + 1;
			}
		}

		return masked
			.split(':')
			.map(choice => choice.replace(MENU_MARKER_REGEX, (m, idx) => resolvedTokens[Number(idx)] ?? m));
	}
}

export default TranslationManager;
