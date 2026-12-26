/**
 * Plugins/PluginManager.js
 *
 * Plugin Manager - Load and execute plugins
 * Plugins have to be globals, can not be server specific (multiple server in one clientinfo)
 * You alter memory, so you can't restore it if you change server.
 *
 * It's a work in progress, and subject to changes.
 *
 * To add plugins use the "plugins" param to list plugins in the ROBrowser Config. Plugins must be located in the /Plugin/ folder.
 *
 * Usage:
 * 		plugins: {
 *					<plugin_1_name>: '<plugin_1_path>',
 *					<plugin_2_name>: '<plugin_2_path>',
 *					<plugin_3_name>: '<plugin_3_path>',
 *					...
 *					<plugin_n_name>: '<plugin_n_path>'
 *				},
 *
 * Example:
 * 		plugins:		{ KeyboardControl: 'KeyToMove_v1/KeyToMove' },
 *
 *
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import Configs from 'Core/Configs.js';

const _pluginModules = import.meta.glob(['./**/*.js', './**/*.mjs', '!./PluginManager.js']);

function loadPluginModule(pluginPath) {
	const cleaned = String(pluginPath).replace(/^\.?\//, '');
	const candidates =
		cleaned.endsWith('.js') || cleaned.endsWith('.mjs')
			? [`./${cleaned}`]
			: [`./${cleaned}.js`, `./${cleaned}.mjs`];

	for (const key of candidates) {
		if (_pluginModules[key]) {
			return _pluginModules[key]();
		}
	}

	console.warn(
		'[PluginManager] Plugin not found in bundle:',
		candidates[0],
		'| Bundled plugins:',
		Object.keys(_pluginModules)
	);
	return import(/* @vite-ignore */ candidates[0]);
}

/**
 * Plugin namespace
 */
const Plugins = {};

/**
 * @var {Array} plugin list
 */
Plugins.list = [];

/**
 * @var {boolean} track if plugins have been initialized
 */
let _initialized = false;

/**
 * Initialize plugins
 */
Plugins.init = function init(context) {
	if (_initialized) {
		return;
	}
	_initialized = true;

	const paths = [];
	const params = [];

	this.list = Configs.get('plugins', {});

	for (const [_pluginName, value] of Object.entries(this.list)) {
		if (typeof value === 'string' || value instanceof String) {
			// Only Path is provided as string
			paths.push('./' + value);
			params.push(null);
		} else if (typeof value === 'object' && value !== null) {
			// Path and parameters are provided as well
			if (value.path) {
				paths.push('./' + value.path);

				if (value.pars) {
					params.push(value.pars);
				} else {
					params.push(null);
				}
			}
		}
	}

	// Dynamic plugin loading in ESM (bundled via Vite glob)
	paths.forEach((pluginPath, i) => {
		loadPluginModule(pluginPath)
			.then(module => {
				const plugin = module.default || module;
				if (typeof plugin === 'function') {
					if (plugin(params[i])) {
						console.log('[PluginManager] Initialized plugin: ' + pluginPath);
					} else {
						console.error('[PluginManager] Failed to initialize plugin: ' + pluginPath);
					}
				}
			})
			.catch(err => {
				console.error('[PluginManager] Error loading plugin: ' + pluginPath, err);
			});
	});
};

/**
 * Export
 */
export default Plugins;