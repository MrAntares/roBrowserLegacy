/**
 * DB/Effects/WeatherEffect.js
 *
 * Weather and MapSkyData DB (converted from official client MapSkyData.lub / MapSkyMgr.h)
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

/**
 * WeatherEffectKind enum matching MapSkyMgr.h
 */
export const WEATHER_EFFECT = {
	CLOUD: 0,
	CLOUD2: 1,
	CLOUD3: 2,
	CLOUD4: 3,
	CLOUD5: 4,
	CLOUD6: 5,
	CLOUD7: 7,
	CLOUD8: 8,
	STARS: 9,
	CLOUD10: 10,
	CN_METEOR: 11,
	HAMMER_OF_GOD: 15
};

function toRgbArray(color) {
	const arr = Array.isArray(color) ? color : color && typeof color === 'object' ? Object.values(color) : null;
	if (!arr || arr.length < 3) {
		return [255, 255, 255];
	}
	return [Number(arr[0]) || 0, Number(arr[1]) || 0, Number(arr[2]) || 0];
}

function toList(value) {
	if (Array.isArray(value)) {
		return value;
	}
	if (value && typeof value === 'object') {
		return Object.keys(value)
			.sort((a, b) => Number(a) - Number(b))
			.map(k => value[k]);
	}
	return [];
}

/**
 * Build a Cloud_Effect layer object with the shared MapSkyData defaults.
 *
 * @param {object} params
 * @returns {object}
 */
function makeCloudLayer(params) {
	return {
		Num: Number(params.Num) || 0,
		CullDist: params.CullDist !== undefined ? Number(params.CullDist) : 0x82,
		Color: toRgbArray(params.Color),
		Size: Number(params.Size) || 0,
		Size_Extra: Number(params.Size_Extra) || 0,
		Expand_Rate: params.Expand_Rate !== undefined ? Number(params.Expand_Rate) : 0.05,
		Alpha_Inc_Time: params.Alpha_Inc_Time !== undefined ? Number(params.Alpha_Inc_Time) : 80,
		// Note: kRO MapSkyData.lub GetCloudInfo erroneously returns Alpha_Dec_Time_Extra here;
		// SkySim reads Alpha_Inc_Time_Extra directly from this table.
		Alpha_Inc_Time_Extra: params.Alpha_Inc_Time_Extra !== undefined ? Number(params.Alpha_Inc_Time_Extra) : 50,
		Alpha_Inc_Speed: params.Alpha_Inc_Speed !== undefined ? Number(params.Alpha_Inc_Speed) : 1,
		Alpha_Dec_Time: params.Alpha_Dec_Time !== undefined ? Number(params.Alpha_Dec_Time) : 300,
		Alpha_Dec_Time_Extra: params.Alpha_Dec_Time_Extra !== undefined ? Number(params.Alpha_Dec_Time_Extra) : 200,
		Alpha_Dec_Speed: params.Alpha_Dec_Speed !== undefined ? Number(params.Alpha_Dec_Speed) : 0.5,
		Height: Number(params.Height) || 0,
		Height_Extra: params.Height_Extra !== undefined ? Number(params.Height_Extra) : 0
	};
}

/**
 * Build the recurring 2-layer dark-night cloud configuration.
 *
 * @param {number[]} color1
 * @param {number} height1
 * @param {number} height2
 * @returns {Array<object>}
 */
function darkNightClouds(color1 = [24, 16, 43], height1 = 50, height2 = 50) {
	return [
		makeCloudLayer({
			Num: 400,
			CullDist: 400,
			Color: color1,
			Size: 20,
			Size_Extra: 20,
			Height: height1
		}),
		makeCloudLayer({
			Num: 200,
			CullDist: 400,
			Color: [13, 22, 35],
			Size: 25,
			Size_Extra: 20,
			Height: height2
		})
	];
}

/**
 * Build the recurring 1-layer white daytime cloud configuration.
 *
 * @param {number} height
 * @returns {Array<object>}
 */
function whiteSkyClouds(height) {
	return [
		makeCloudLayer({
			Num: 500,
			CullDist: 200,
			Color: [255, 255, 255],
			Size: 20,
			Size_Extra: 20,
			Height: height,
			Height_Extra: 10
		})
	];
}

// Built-in default MapSkyData (converted from official MapSkyData.lub)
const DEFAULT_SKY = {
	'uknw_ruin2.rsw': {
		BG_Color: [140, 60, 50],
		Star_Effect: false,
		BG_Fog: true,
		Cloud_Effect: [
			makeCloudLayer({
				Num: 400,
				CullDist: 400,
				Color: [150, 90, 60],
				Size: 30,
				Size_Extra: 30,
				Height: 80
			}),
			makeCloudLayer({
				Num: 200,
				CullDist: 400,
				Color: [160, 100, 90],
				Size: 30,
				Size_Extra: 30,
				Height: 50
			})
		]
	},
	'ch1_sf02.rsw': {
		BG_Color: [7, 7, 24],
		Star_Effect: true,
		BG_Fog: true,
		Cloud_Effect: darkNightClouds([24, 16, 42])
	},
	'uknw_ruin.rsw': {
		BG_Color: [7, 7, 24],
		Star_Effect: true,
		BG_Fog: true,
		Cloud_Effect: darkNightClouds()
	},
	'1@ch1a.rsw': {
		BG_Color: [7, 7, 24],
		Star_Effect: false,
		BG_Fog: true,
		Cloud_Effect: [
			makeCloudLayer({
				Num: 400,
				CullDist: 400,
				Color: [24, 16, 43],
				Size: 20,
				Size_Extra: 20,
				Height: 80,
				Height_Extra: 10
			})
		]
	},
	'ygg_edge.rsw': {
		BG_Color: [153, 204, 255],
		Star_Effect: false,
		BG_Fog: true,
		Cloud_Effect: whiteSkyClouds(270)
	},
	'moc_akhet.rsw': {
		BG_Color: [7, 7, 24],
		Star_Effect: true,
		BG_Fog: true,
		Cloud_Effect: darkNightClouds()
	},
	'jor_crk_p.rsw': {
		BG_Color: [7, 7, 24],
		Star_Effect: true,
		BG_Fog: true,
		Cloud_Effect: darkNightClouds()
	},
	'jor_crk.rsw': {
		BG_Color: [7, 7, 24],
		Star_Effect: true,
		BG_Fog: true,
		Cloud_Effect: darkNightClouds()
	},
	't_garden.rsw': {
		BG_Color: [7, 7, 24],
		Star_Effect: true,
		BG_Fog: true,
		Cloud_Effect: darkNightClouds()
	},
	'bl_depth1.rsw': {
		BG_Color: [7, 7, 24],
		Star_Effect: false,
		BG_Fog: true,
		Cloud_Effect: darkNightClouds([24, 16, 43], 80, 90)
	},
	'bl_depth2.rsw': {
		BG_Color: [7, 7, 24],
		Star_Effect: false,
		BG_Fog: true,
		Cloud_Effect: darkNightClouds()
	},
	'1@twas.rsw': {
		BG_Color: [7, 7, 24],
		Star_Effect: false,
		BG_Fog: true,
		Cloud_Effect: darkNightClouds()
	},
	'1@twbs.rsw': {
		BG_Color: [7, 7, 24],
		Star_Effect: false,
		BG_Fog: true,
		Cloud_Effect: darkNightClouds()
	},
	'hero_tra.rsw': {
		BG_Color: [153, 204, 255],
		Star_Effect: false,
		BG_Fog: true,
		Cloud_Effect: whiteSkyClouds(40)
	},
	'herosria.rsw': {
		BG_Color: [7, 7, 24],
		Star_Effect: false,
		BG_Fog: true,
		Cloud_Effect: darkNightClouds()
	},
	'hero_ent3.rsw': {
		BG_Color: [7, 7, 24],
		Star_Effect: false,
		BG_Fog: true,
		Cloud_Effect: darkNightClouds()
	},
	'hero_out1.rsw': {
		BG_Color: [153, 204, 255],
		Star_Effect: false,
		BG_Fog: true,
		Cloud_Effect: whiteSkyClouds(40)
	},
	'hero_lb.rsw': {
		BG_Color: [153, 204, 255],
		Star_Effect: false,
		BG_Fog: true,
		Cloud_Effect: whiteSkyClouds(40)
	},
	'1@exhn.rsw': {
		BG_Color: [18, 18, 30],
		Star_Effect: false,
		BG_Fog: true,
		Cloud_Effect: [
			makeCloudLayer({
				Num: 1000,
				CullDist: 400,
				Color: [30, 30, 80],
				Size: 20,
				Size_Extra: 20,
				Height: 100
			})
		]
	},
	'1@exds.rsw': {
		BG_Color: [153, 204, 255],
		Star_Effect: false,
		BG_Fog: true,
		Cloud_Effect: whiteSkyClouds(40)
	},
	'2@exds.rsw': {
		BG_Color: [18, 18, 30],
		Star_Effect: false,
		BG_Fog: true,
		Cloud_Effect: [
			makeCloudLayer({
				Num: 400,
				CullDist: 400,
				Color: [60, 60, 75],
				Size: 20,
				Size_Extra: 20,
				Height: 50
			}),
			makeCloudLayer({
				Num: 200,
				CullDist: 400,
				Color: [80, 80, 95],
				Size: 25,
				Size_Extra: 20,
				Height: 50
			})
		]
	},
	'yuno.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [1] },
	'valkyrie.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [2] },
	'rwc01.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [2] },
	'himinn.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [2] },
	'airplane.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [4] },
	'airplane_01.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [4] },
	'sch_gld.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [1] },
	'bat_fild02.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [1] },
	'gld2_ald.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [1] },
	'que_qsch01.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [2] },
	'que_qsch02.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [2] },
	'que_qsch03.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [2] },
	'que_qsch04.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [2] },
	'que_qsch05.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [2] },
	'que_qaru01.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [2] },
	'que_qaru02.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [2] },
	'que_qaru03.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [2] },
	'que_qaru04.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [2] },
	'que_qaru05.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [2] },
	'bat_b01.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [1] },
	'bat_b02.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [1] },
	'bat_b03.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [1] },
	'bat_b04.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [1] },
	'bat_b05.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [1] },
	'2009rwc_03.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [1] },
	'2009rwc_07.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [1] },
	'air_evt.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [1] },
	'1@pdb.rsw': { BG_Color: [153, 204, 255], Old_Cloud_Effect: [2] },
	'gonryun.rsw': { BG_Color: [102, 153, 204], Old_Cloud_Effect: [1] },
	'gon_dun02.rsw': { BG_Color: [102, 153, 204], Old_Cloud_Effect: [1] },
	'ra_temsky.rsw': { BG_Color: [102, 153, 204], Old_Cloud_Effect: [1] },
	'que_temsky.rsw': { BG_Color: [102, 153, 204], Old_Cloud_Effect: [1] },
	'sky1.rsw': { BG_Color: [102, 153, 204], Old_Cloud_Effect: [1] },
	'defence02.rsw': { BG_Color: [102, 153, 204] },
	'1@def02.rsw': { BG_Color: [102, 153, 204], Old_Cloud_Effect: [1] },
	'1@dth1.rsw': { BG_Color: [102, 153, 204], Old_Cloud_Effect: [1] },
	'1@colo.rsw': { BG_Color: [102, 153, 204], Old_Cloud_Effect: [1] },
	'1@air1.rsw': { BG_Color: [102, 153, 204], Old_Cloud_Effect: [1] },
	'thana_boss.rsw': { BG_Color: [224, 213, 194], Old_Cloud_Effect: [5] },
	'1@tnm2.rsw': { BG_Color: [224, 213, 194], Old_Cloud_Effect: [5] },
	'8@thts.rsw': { BG_Color: [224, 213, 194], Old_Cloud_Effect: [5] },
	'1@mist.rsw': { BG_Color: [41, 0, 134], Star_Effect: true },
	'bif_dun01.rsw': { BG_Color: [41, 0, 134], Star_Effect: true },
	'bif_fild01.rsw': { BG_Color: [15, 58, 147], Star_Effect: true },
	'1@dth3.rsw': { BG_Color: [15, 15, 98], Old_Cloud_Effect: [1], Star_Effect: true },
	'1@air2.rsw': { BG_Color: [15, 15, 98], Old_Cloud_Effect: [1], Star_Effect: true },
	'ecl_fild01.rsw': { BG_Color: [6, 21, 35], Star_Effect: true },
	'dali.rsw': { BG_Color: [6, 21, 35], Star_Effect: true },
	'dali02.rsw': { BG_Color: [6, 21, 35], Star_Effect: true },
	'1@infi.rsw': { BG_Color: [6, 21, 35], Star_Effect: true },
	'bif_fild02.rsw': { BG_Color: [19, 0, 59], Star_Effect: true },
	'1@dth2.rsw': { BG_Color: [255, 170, 70], Old_Cloud_Effect: [1], Star_Effect: true },
	'5@tower.rsw': { BG_Color: [51, 0, 51], Old_Cloud_Effect: [8] },
	't_crack.rsw': { BG_Color: [23, 42, 72], Old_Cloud_Effect: [11], Star_Effect: true },
	'1@eom.rsw': { BG_Color: [25, 10, 8], Old_Cloud_Effect: [10] },
	'1@sthd.rsw': { BG_Color: [25, 10, 8], Old_Cloud_Effect: [10] },
	'gef_fild07.rsw': { Old_Cloud_Effect: [0] },
	'mjolnir_01.rsw': { Old_Cloud_Effect: [0] },
	'einbroch.rsw': { Old_Cloud_Effect: [3] },
	'moc_fild22.rsw': { Old_Cloud_Effect: [5] },
	'moc_fild22b.rsw': { Old_Cloud_Effect: [5] },
	'd_mond03.rsw': { Star_Effect: true },
	'first_sp.rsw': { Old_Cloud_Effect: [15] },
	'6@tower.rsw': { Old_Cloud_Effect: [7] }
};

function normalizeSkyEntry(rawEntry) {
	if (!rawEntry || typeof rawEntry !== 'object') {
		return null;
	}
	const entry = {};
	if (rawEntry.BG_Color !== undefined) {
		entry.BG_Color = toRgbArray(rawEntry.BG_Color);
	}
	if (rawEntry.Star_Effect !== undefined) {
		entry.Star_Effect = Boolean(rawEntry.Star_Effect);
	}
	if (rawEntry.BG_Fog !== undefined) {
		entry.BG_Fog = Boolean(rawEntry.BG_Fog);
	}
	if (rawEntry.Old_Cloud_Effect !== undefined) {
		entry.Old_Cloud_Effect = toList(rawEntry.Old_Cloud_Effect)
			.map(v => Number(v))
			.filter(v => !Number.isNaN(v));
	}
	if (rawEntry.Cloud_Effect !== undefined) {
		entry.Cloud_Effect = toList(rawEntry.Cloud_Effect)
			.filter(layer => layer && typeof layer === 'object')
			.map(layer => makeCloudLayer(layer));
	}
	return entry;
}

const Weather = {
	sky: {},
	effects: {}
};

/**
 * Reset Weather.sky in-place to the built-in defaults (single source of truth).
 */
export function resetMapSkyData() {
	for (const key of Object.keys(Weather.sky)) {
		delete Weather.sky[key];
	}
	for (const [key, entry] of Object.entries(DEFAULT_SKY)) {
		Weather.sky[key] = normalizeSkyEntry(entry);
	}
}

/**
 * Merge parsed Lua MapSkyData entries into Weather.sky in-place (adding or replacing keys),
 * so every module importing WeatherEffect.js shares the same single source of truth.
 *
 * @param {object|null} luaTable
 */
export function mergeMapSkyData(luaTable) {
	if (!luaTable || typeof luaTable !== 'object') {
		return;
	}
	for (const [rawKey, rawEntry] of Object.entries(luaTable)) {
		const mapKey = String(rawKey)
			.trim()
			.replace(/\.gat$/i, '.rsw')
			.toLowerCase();
		if (!mapKey) {
			continue;
		}
		const normalized = normalizeSkyEntry(rawEntry);
		if (normalized) {
			Weather.sky[mapKey] = normalized;
		}
	}
}

resetMapSkyData();

// TODO: add others effect
Weather.effects['xmas.rsw'] = { weather: 'snow' };
Weather.effects['comodo.rsw'] = { weather: 'fireworks' };
//Weather.effects['payon.rsw'] = { weather: 'rain' };

/**
 * Export
 */
export default Weather;
