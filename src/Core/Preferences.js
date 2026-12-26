/**
 * Core/Preferences.js
 *
 * Store informations in local storage (window position, noctrl, etc.)
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

const Storage = {
	get: function Get(key, fn) {
		const out = {};
		out[key] = localStorage.getItem(key);
		fn(out);
	},
	set: function Set(obj, fn) {
		const keys = Object.keys(obj);
		let i, count;

		for (i = 0, count = keys.length; i < count; ++i) {
			localStorage.setItem(keys[i], obj[keys[i]]);
		}

		if (fn) {
			fn();
		}
	}
};
const _entries = new Map();
let _replayIsolated = false;
let _replaySnapshots = null;
const REPLAY_OWNED_KEYS = new Set(['ReplayControl']);

function serializePrefs(data) {
	const copy = {};
	for (const k of Object.keys(data)) {
		if (k === '_key' || k === 'save') {
			continue;
		}
		copy[k] = data[k];
	}
	return JSON.stringify(copy);
}

class Preferences {
	/**
	 * Snapshot current live preferences and suppress persisted writes (except ReplayControl)
	 * while a replay session controls shared UI components.
	 */
	static beginReplayIsolation() {
		if (_replayIsolated) {
			return;
		}
		_replaySnapshots = new Map();
		for (const [key, def] of _entries.entries()) {
			if (!REPLAY_OWNED_KEYS.has(key)) {
				_replaySnapshots.set(key, serializePrefs(def));
			}
		}
		_replayIsolated = true;
	}

	/**
	 * Restore pre-replay live preferences after replay UI teardown and re-enable persistence.
	 */
	static endReplayIsolation() {
		_replayIsolated = false;
		if (!_replaySnapshots) {
			return;
		}
		for (const [key, snapshotJson] of _replaySnapshots.entries()) {
			const def = _entries.get(key);
			if (!def) {
				continue;
			}
			const restored = JSON.parse(snapshotJson);
			for (const prop of Object.keys(def)) {
				if (prop !== '_key' && prop !== '_version' && prop !== 'save') {
					delete def[prop];
				}
			}
			Object.assign(def, restored);
		}
		_replaySnapshots = null;
	}

	/**
	 * Get back values
	 *
	 * @param {string} key
	 * @param {mixed} default value
	 * @param {number} optional version
	 */
	static get(key, def, version) {
		Storage.get(key, function (value) {
			version = version || 0.0;

			// Not existing, storing it
			if (!value[key] || JSON.parse(value[key])._version !== version) {
				Preferences.save(def);
				return;
			}

			const data = JSON.parse(value[key]);
			data._key = key;
			data._version = version;
			data.save = selfSave;

			const keys = Object.keys(data);
			const count = keys.length;

			for (let i = 0; i < count; ++i) {
				def[keys[i]] = data[keys[i]];
			}
		});

		def._key = key;
		def._version = version;
		def.save = selfSave;
		_entries.set(key, def);

		if (_replayIsolated && _replaySnapshots && !REPLAY_OWNED_KEYS.has(key) && !_replaySnapshots.has(key)) {
			_replaySnapshots.set(key, serializePrefs(def));
		}

		return def;
	}

	/**
	 * Save value in storage
	 *
	 * @param {string} key
	 * @param {object} value to store
	 */
	static save(data) {
		const key = data._key;
		if (_replayIsolated && key && !REPLAY_OWNED_KEYS.has(key)) {
			return;
		}
		delete data._key;
		delete data.save;

		const store = {};
		store[key] = JSON.stringify(data);

		Storage.set(store);

		data._key = key;
		data.save = selfSave;
	}
}
/**
 * Save from object
 */
function selfSave() {
	Preferences.save(this);
}

/**
 * Export
 */
export default Preferences;
