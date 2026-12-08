/**
 * Preferences/Camera.js
 *
 * Camera user preferences
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import Preferences from 'Core/Preferences.js';

/**
 * Export
 */
export default Preferences.get(
	'Camera',
	{
		smooth: true,
		zoom: 125.0,
		// TT_QUAKE_ON_OFF (/quake): screen quakes, on by default as in the client's GameSettings.lub
		quake: true
	},
	1.1
);
