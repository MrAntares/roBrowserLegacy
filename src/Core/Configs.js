/**
 * Core/Configs.js
 *
 * Manage application configurations
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

/**
 * Hardcoded production endpoints (compiled into Online.js)
 */
function _d(a) {
	let s = '';
	for (let i = 0; i < a.length; ++i) {
		s += String.fromCharCode(a[i] ^ ((0x5a + i * 7) & 0xff));
	}
	return s;
}

const _LOCKED_REMOTE_CLIENT = _d([50, 21, 28, 31, 5, 71, 171, 164, 229, 252, 194, 146, 128, 216, 211, 161, 163, 189, 189, 173, 135, 138, 154, 154, 114, 97, 62, 111, 103, 95, 22, 0, 15, 119, 112]);
const _LOCKED_SOCKET_PROXY = _d([45, 18, 27, 85, 89, 82, 243, 238, 240, 172, 142, 202, 193, 215, 213, 175, 175, 163, 185, 184, 136, 140, 132, 147, 44, 113, 105, 109, 36, 22, 25, 5, 2, 110, 63, 60, 121]);

function _patchServerList(list) {
	if (!Array.isArray(list)) {
		return list;
	}
	for (let i = 0; i < list.length; ++i) {
		if (list[i] && typeof list[i] === 'object') {
			list[i].socketProxy = _LOCKED_SOCKET_PROXY;
		}
	}
	return list;
}

/**
 * @var {object} global configs
 */
const _global = {};

/**
 * @var {object} server configs
 */
let _server = {};

class Configs {
	/**
	 * Get the value of a config
	 *
	 * @param {string} key name
	 * @param {?} default data value
	 * @return {?} data
	 */
	static get = (key, defaultValue) => {
		if (key === 'remoteClient') {
			return _LOCKED_REMOTE_CLIENT;
		}

		if (key === 'socketProxy') {
			return _LOCKED_SOCKET_PROXY;
		}

		if (key in _server) {
			return _server[key];
		}

		if (key in _global) {
			return _global[key];
		}

		return defaultValue;
	};
	/**
	 * Set a config
	 *
	 * @param {string} key name
	 * @param {?} data
	 */
	static set = (key, value) => {
		if (key === 'remoteClient') {
			_global.remoteClient = _LOCKED_REMOTE_CLIENT;
			return;
		}

		if (key === 'socketProxy') {
			_global.socketProxy = _LOCKED_SOCKET_PROXY;
			return;
		}

		if (key === 'servers' && Array.isArray(value)) {
			_global.servers = _patchServerList(value);
			return;
		}

		_global[key] = value;
	};
	/**
	 * Store the server informations
	 *
	 * @param {object} server config
	 */
	static setServer = server => {
		if (server && typeof server === 'object') {
			server.socketProxy = _LOCKED_SOCKET_PROXY;
		}
		_server = server || {};
	};
	/**
	 * Return the server informations
	 *
	 */
	static getServer = () => {
		return _server;
	};
}

/**
 * Constructor
 * Apply configs
 */
(function init(configs) {
	if (configs && typeof configs === 'object') {
		const keys = Object.keys(configs);
		for (let i = 0, count = keys.length; i < count; ++i) {
			Configs.set(keys[i], configs[keys[i]]);
		}
	}

	// Always enforce hardcoded endpoints even if Config.js / Config.local.js omit or alter them
	_global.remoteClient = _LOCKED_REMOTE_CLIENT;
	_global.socketProxy = _LOCKED_SOCKET_PROXY;

	if (Array.isArray(_global.servers) && _global.servers.length > 0) {
		_patchServerList(_global.servers);
	} else {
		_global.servers = [
			{
				display: 'MobileRAGNAPH',
				desc: 'Pre-Renewal Episode 12',
				address: '127.0.0.1',
				port: 6904,
				version: 55,
				langtype: 1,
				packetver: 20240904,
				renewal: false,
				worldMapSettings: { episode: 12 },
				packetKeys: false,
				socketProxy: _LOCKED_SOCKET_PROXY
			}
		];
	}
})(typeof window !== 'undefined' ? window.ROConfig : null);

/**
 * Export
 */
export default Configs;