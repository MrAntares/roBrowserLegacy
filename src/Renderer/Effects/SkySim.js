/**
 * Renderer/Effects/SkySim.js
 *
 * Pure simulation for the official desktop client's sky system:
 *  - MapSkyMgr (ScriptMapName, BG_Color, BG_Fog, Cloud_Effect / CCloud)
 *  - CRagEffect::SkyCloud / PP_CLOUD (Old_Cloud_Effect, Star_Effect, weather clouds)
 *
 * Values follow the desktop client's 60 Hz clock and world units (5 units = 1 cell,
 * +Y pointing down in both client world space and roBrowser WebGL mesh space).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import { WEATHER_EFFECT } from 'DB/Effects/WeatherEffect.js';

export const SKY_TICK_MS = 1000 / 60;
export const UNITS_PER_CELL = 5;

const DEG2RAD = Math.PI / 180;
const SIN_TABLE = new Float32Array(360);
for (let i = 0; i < 360; i++) {
	SIN_TABLE[i] = Math.sin(i * DEG2RAD);
}

const CLOUD_TEXTURES = ['cloud4', 'cloud1', 'cloud2'];
const FOG_TEXTURES = ['fog1', 'fog2', 'fog3'];
const STAR_TEXTURES = ['star01', 'star02', 'star03', 'star04', 'star05', 'star06'];
const MAP_CLOUD_TEXTURES = ['cloud1', 'cloud2', 'cloud3', 'cloud4'];

/**
 * Integer random in [0, range - 1], matching ClampedRandom(int range).
 *
 * @param {number} range
 * @param {function(): number} [rng]
 * @returns {number}
 */
export function clampedRandom(range, rng = Math.random) {
	const n = range | 0;
	if (n <= 0) {
		return 0;
	}
	const val = Math.floor(rng() * n);
	return val >= 0 ? (val < n ? val : n - 1) : 0;
}

/**
 * Normalize a map name the same way as ScriptMapName() in File/MapName.cpp.
 * Converts .gat -> .rsw, lowercases, and strips 3-digit instance prefixes
 * (e.g. "0011@ch1a.rsw" -> "1@ch1a.rsw").
 *
 * @param {string} mapName
 * @returns {string}
 */
export function scriptMapName(mapName) {
	if (!mapName) {
		return '';
	}
	let name = String(mapName)
		.trim()
		.replace(/\.gat$/i, '.rsw')
		.toLowerCase();
	const marker = name.lastIndexOf('@');
	if (marker >= 4) {
		name = name.slice(0, marker - 4) + name.slice(marker - 1);
	}
	return name;
}

/**
 * Blend background clear color with fog color (CRenderer::BlendColor).
 *
 * @param {number[]} baseColor - normalized [r, g, b]
 * @param {Float32Array|number[]} fogColor - normalized [r, g, b]
 * @param {number} fogAlpha - normalized [0..1]
 * @param {Float32Array|number[]} [out]
 * @returns {Float32Array|number[]}
 */
export function blendBackgroundColor(baseColor, fogColor, fogAlpha, out = new Float32Array(4)) {
	const alpha = Math.max(0, Math.min(1, fogAlpha || 0));
	const inverse = 1 - alpha;
	out[0] = baseColor[0] * inverse + fogColor[0] * alpha;
	out[1] = baseColor[1] * inverse + fogColor[1] * alpha;
	out[2] = baseColor[2] * inverse + fogColor[2] * alpha;
	out[3] = 1.0;
	return out;
}

/**
 * Step a drifting angle and target in [0, 359] (CCloud::Drift / PrimFieldFireflies).
 *
 * @param {number} angle
 * @param {number} target
 * @param {function(): number} rng
 * @returns {[number, number]}
 */
function stepDrift(angle, target, rng) {
	let a = angle;
	let t = target;
	if (t > a) {
		a = Math.min(359, a + 1);
		if (t < a) {
			t = clampedRandom(a, rng);
		}
	} else {
		a = Math.max(0, a - 1);
		if (t >= a) {
			t = 359 - clampedRandom(a, rng);
		}
	}
	return [a, t];
}

// ---------------------------------------------------------------------------
// Cloud_Effect (CMapSkyMgr::CreateClouds + CCloud)
// ---------------------------------------------------------------------------

/**
 * Reset a single CCloud particle (CCloud::ResetParticles).
 *
 * @param {object} cloud
 * @param {function(): number} [rng]
 */
export function resetMapCloud(cloud, rng = Math.random) {
	cloud.driftX = clampedRandom(360, rng);
	cloud.driftTargetX = clampedRandom(360, rng);
	cloud.driftZ = clampedRandom(360, rng);
	cloud.driftTargetZ = clampedRandom(360, rng);
	cloud.phase = clampedRandom(360, rng);

	cloud.alpha = 0;
	cloud.baseScale = cloud.scaleBase + clampedRandom(cloud.scaleRange, rng);
	cloud.scale = cloud.baseScale;
	cloud.fadeInEnd = cloud.fadeInBase + clampedRandom(cloud.fadeInRange, rng);
	cloud.fadeOutStart = cloud.fadeOutBase + clampedRandom(cloud.fadeOutRange, rng);

	cloud.elapsedFrames = 0;
	cloud.offsetX = clampedRandom(cloud.offsetRangeX, rng);
	cloud.offsetY = clampedRandom(cloud.offsetRangeY, rng);
	cloud.offsetZ = clampedRandom(cloud.offsetRangeZ, rng);
	cloud.texture = MAP_CLOUD_TEXTURES[clampedRandom(4, rng)];
}

/**
 * Create all CCloud particles for a map's Cloud_Effect layers
 * (CMapSkyMgr::CreateClouds in MapSkyMgr.cpp).
 *
 * @param {Array<object>} layers - Cloud_Effect array from MapSkyData
 * @param {number} mapWidthCells - terrain width in GAT cells
 * @param {number} mapHeightCells - terrain height in GAT cells
 * @param {function(): number} [rng]
 * @returns {Array<object>}
 */
export function createMapClouds(layers, mapWidthCells, mapHeightCells, rng = Math.random) {
	const clouds = [];
	if (!Array.isArray(layers) || !layers.length) {
		return clouds;
	}

	const mapWidth = Math.max(1, mapWidthCells) * UNITS_PER_CELL;
	const mapHeight = Math.max(1, mapHeightCells) * UNITS_PER_CELL;

	for (let l = 0; l < layers.length; l++) {
		const layer = layers[l];
		const count = layer.Num | 0;
		const spanX = mapWidth / (count + 1);
		const spanZ = mapHeight / (count + 1);
		const halfW = Math.trunc(mapWidth * 0.5);
		const halfH = Math.trunc(mapHeight * 0.5);

		for (let i = 0; i < count; i++) {
			const signX = clampedRandom(2, rng);
			const offX = clampedRandom(halfW, rng);
			const baseX = (1 - 2 * signX) * offX;

			const signZ = clampedRandom(2, rng);
			const offZ = clampedRandom(halfH, rng);
			const baseZ = (1 - 2 * signZ) * offZ;

			const cloud = {
				baseX,
				baseY: layer.Height,
				baseZ,
				range: layer.CullDist ?? 0x82,
				r: layer.Color[0] / 255,
				g: layer.Color[1] / 255,
				b: layer.Color[2] / 255,
				scaleBase: layer.Size,
				scaleRange: layer.Size_Extra,
				scaleAmplitude: layer.Expand_Rate,
				fadeInBase: layer.Alpha_Inc_Time,
				// Uses the intended table field Alpha_Inc_Time_Extra rather than replicating
				// the kRO MapSkyData.lub GetCloudInfo copy-paste bug that returned Alpha_Dec_Time_Extra.
				fadeInRange: layer.Alpha_Inc_Time_Extra,
				fadeInStep: layer.Alpha_Inc_Speed,
				fadeOutBase: layer.Alpha_Dec_Time,
				fadeOutRange: layer.Alpha_Dec_Time_Extra,
				fadeOutStep: layer.Alpha_Dec_Speed,
				offsetRangeX: spanX,
				offsetRangeY: layer.Height_Extra,
				offsetRangeZ: spanZ,
				driftX: 0,
				driftTargetX: 0,
				driftZ: 0,
				driftTargetZ: 0,
				phase: 0,
				baseScale: layer.Size,
				scale: layer.Size,
				alpha: 0,
				fadeInEnd: 0,
				fadeOutStart: 0,
				elapsedFrames: 0,
				offsetX: 0,
				offsetY: 0,
				offsetZ: 0,
				texture: 'cloud1'
			};
			resetMapCloud(cloud, rng);
			clouds.push(cloud);
		}
	}

	return clouds;
}

/**
 * Advance one CCloud particle by one 60 Hz tick (CCloud::OnProcess).
 *
 * @param {object} cloud
 * @param {function(): number} [rng]
 */
export function stepMapCloud(cloud, rng = Math.random) {
	// CCloud::UpdateAlpha
	if (cloud.elapsedFrames < cloud.fadeInEnd) {
		cloud.alpha = Math.min(cloud.alpha + cloud.fadeInStep, 255);
	} else if (cloud.elapsedFrames > cloud.fadeOutStart) {
		cloud.alpha -= cloud.fadeOutStep;
		if (cloud.alpha <= 0) {
			resetMapCloud(cloud, rng);
			return;
		}
	}

	// CCloud::Drift
	const [dx, tx] = stepDrift(cloud.driftX, cloud.driftTargetX, rng);
	cloud.driftX = dx;
	cloud.driftTargetX = tx;

	const [dz, tz] = stepDrift(cloud.driftZ, cloud.driftTargetZ, rng);
	cloud.driftZ = dz;
	cloud.driftTargetZ = tz;

	cloud.offsetX += SIN_TABLE[dx] * 0.05;
	cloud.offsetZ += SIN_TABLE[dz] * 0.05;

	// CCloud::UpdateScale
	cloud.phase = (cloud.phase + 1) % 360;
	cloud.scale = cloud.baseScale * cloud.scaleAmplitude * SIN_TABLE[cloud.phase] + cloud.baseScale;

	cloud.elapsedFrames++;
}

/**
 * Distance check matching CEffect::InRange (compared against CullDist in client units).
 *
 * @param {object} cloud
 * @param {number} playerClientX
 * @param {number} playerClientY
 * @param {number} playerClientZ
 * @returns {boolean}
 */
export function isMapCloudInRange(cloud, playerClientX, playerClientY, playerClientZ) {
	const dx = playerClientX - (cloud.baseX + cloud.offsetX);
	const dy = playerClientY - (cloud.baseY + cloud.offsetY);
	const dz = playerClientZ - (cloud.baseZ + cloud.offsetZ);
	return dx * dx + dy * dy + dz * dz < cloud.range * cloud.range;
}

// ---------------------------------------------------------------------------
// Old_Cloud_Effect & Star_Effect (CRagEffect::SkyCloud + PP_CLOUD)
// ---------------------------------------------------------------------------

/**
 * Return the CRagEffect::SkyCloud sub-kind list and prim count for a WeatherEffectKind.
 *
 * @param {number} kind - WEATHER_EFFECT value
 * @returns {Array<{ subKind: number, primCount: number }>}
 */
export function getSkyCloudSpawns(kind) {
	switch (kind) {
		case WEATHER_EFFECT.CLOUD:
			return [{ subKind: 0, primCount: 40 }];
		case WEATHER_EFFECT.CLOUD2:
			return [{ subKind: 1, primCount: 60 }];
		case WEATHER_EFFECT.CLOUD3:
			return [{ subKind: 2, primCount: 40 }];
		case WEATHER_EFFECT.CLOUD4:
			return [{ subKind: 3, primCount: 80 }];
		case WEATHER_EFFECT.CLOUD5:
			return [{ subKind: 4, primCount: 80 }];
		case WEATHER_EFFECT.CLOUD6:
			return [{ subKind: 5, primCount: 80 }];
		case WEATHER_EFFECT.CLOUD7:
			return [{ subKind: 7, primCount: 80 }];
		case WEATHER_EFFECT.CLOUD8:
			return [{ subKind: 8, primCount: 80 }];
		case WEATHER_EFFECT.STARS:
			return [{ subKind: 9, primCount: 65 }];
		case WEATHER_EFFECT.CLOUD10:
			return [{ subKind: 5, primCount: 30 }];
		case WEATHER_EFFECT.CN_METEOR:
			return [
				{ subKind: 11, primCount: 40 },
				{ subKind: 12, primCount: 40 },
				{ subKind: 13, primCount: 40 },
				{ subKind: 14, primCount: 40 }
			];
		case WEATHER_EFFECT.HAMMER_OF_GOD:
			return [{ subKind: 15, primCount: 65 }];
		default:
			return [];
	}
}

/**
 * Visual & behavioral profile for each SkyCloud sub-kind (RagEffect.cpp + EffectPrimitiveRendering.cpp).
 *
 * @param {number} subKind
 * @returns {object}
 */
export function getSkyCloudProfile(subKind) {
	switch (subKind) {
		case 0:
			return {
				color: [1, 1, 1],
				additive: false,
				animated: false,
				textures: CLOUD_TEXTURES,
				alphaInc: 2,
				alphaEnd: 80,
				driftX: 0.05,
				driftZ: 0.05,
				unidirectionalX: false,
				yOffset: 0
			};
		case 2:
			return {
				color: [1, 1, 1],
				additive: false,
				animated: false,
				textures: CLOUD_TEXTURES,
				alphaInc: 2,
				alphaEnd: 80,
				driftX: 0.05,
				driftZ: 0.05,
				unidirectionalX: false,
				yOffset: 0
			};
		case 3:
			return {
				color: [252 / 255, 171 / 255, 143 / 255],
				additive: false,
				animated: false,
				textures: FOG_TEXTURES,
				alphaInc: 1,
				alphaEnd: 170,
				driftX: 0.015,
				driftZ: 0.015,
				unidirectionalX: false,
				yOffset: 0
			};
		case 4:
			return {
				color: [1, 1, 1],
				additive: false,
				animated: false,
				textures: CLOUD_TEXTURES,
				alphaInc: 3,
				alphaEnd: 80,
				driftX: 0.2,
				driftZ: 0.05,
				unidirectionalX: true,
				yOffset: 0
			};
		case 5:
			return {
				color: [94 / 255, 0, 0],
				additive: false,
				animated: false,
				textures: CLOUD_TEXTURES,
				alphaInc: 2,
				alphaEnd: 80,
				driftX: 0.035,
				driftZ: 0.035,
				unidirectionalX: false,
				yOffset: 0
			};
		case 7:
			return {
				color: [0, 0, 0],
				additive: false,
				animated: false,
				textures: CLOUD_TEXTURES,
				alphaInc: 3,
				alphaEnd: 80,
				driftX: 0.05,
				driftZ: 0.05,
				unidirectionalX: false,
				yOffset: 0
			};
		case 8:
			return {
				color: [1, 180 / 255, 180 / 255],
				additive: false,
				animated: false,
				textures: CLOUD_TEXTURES,
				alphaInc: 3,
				alphaEnd: 80,
				driftX: 0.05,
				driftZ: 0.05,
				unidirectionalX: false,
				yOffset: 0
			};
		case 9:
			return {
				color: [1, 1, 1],
				additive: true,
				animated: true,
				textures: STAR_TEXTURES,
				alphaInc: 3,
				alphaEnd: 80,
				driftX: 0.05,
				driftZ: 0.05,
				unidirectionalX: false,
				yOffset: 0
			};
		case 11:
			return {
				color: [94 / 255, 0, 0],
				additive: false,
				animated: false,
				textures: CLOUD_TEXTURES,
				alphaInc: 1,
				alphaEnd: 70,
				driftX: 0.05,
				driftZ: 0.05,
				unidirectionalX: false,
				yOffset: 0
			};
		case 12:
			return {
				color: [0, 0, 0],
				additive: false,
				animated: false,
				textures: CLOUD_TEXTURES,
				alphaInc: 1,
				alphaEnd: 70,
				driftX: 0.05,
				driftZ: 0.05,
				unidirectionalX: false,
				yOffset: 0
			};
		case 13:
			return {
				color: [1, 180 / 255, 180 / 255],
				additive: false,
				animated: false,
				textures: CLOUD_TEXTURES,
				alphaInc: 1,
				alphaEnd: 70,
				driftX: 0.05,
				driftZ: 0.05,
				unidirectionalX: false,
				yOffset: 0
			};
		case 14:
			return {
				color: [63 / 255, 72 / 255, 204 / 255],
				additive: true,
				animated: false,
				textures: CLOUD_TEXTURES,
				alphaInc: 1,
				alphaEnd: 70,
				driftX: 0.05,
				driftZ: 0.05,
				unidirectionalX: false,
				yOffset: 0
			};
		case 15:
			return {
				color: [1, 1, 1],
				additive: true,
				animated: false,
				textures: STAR_TEXTURES,
				alphaInc: 3,
				alphaEnd: 80,
				driftX: 0.05,
				driftZ: 0.05,
				unidirectionalX: false,
				yOffset: -110
			};
		case 1:
		default:
			return {
				color: [1, 1, 1],
				additive: false,
				animated: false,
				textures: CLOUD_TEXTURES,
				alphaInc: 3,
				alphaEnd: 80,
				driftX: 0.05,
				driftZ: 0.05,
				unidirectionalX: false,
				yOffset: 0
			};
	}
}

/**
 * Respawn horizontal offsets of a PP_CLOUD particle around playerClientPos.
 *
 * @param {object} p
 * @param {number} playerClientX
 * @param {number} playerClientZ
 * @param {boolean} isEclFild01
 * @param {function(number, number): number} [getTerrainClientY] - (clientX, clientZ) => clientY
 * @param {function(): number} [rng]
 */
function placeSkyCloudXZ(p, playerClientX, playerClientZ, isEclFild01, getTerrainClientY, rng) {
	const k = p.subKind;
	let offX, offZ;

	if (k === 0 || k === 2 || k === 3 || k === 5) {
		offX = clampedRandom(300, rng) - 150;
		offZ = clampedRandom(300, rng) - 150;
	} else {
		const spread = (k === 9 || k === 15) && isEclFild01 ? 400 : 200;
		offX = clampedRandom(spread, rng) + 25;
		offZ = clampedRandom(spread, rng) + 25;
		if (clampedRandom(2, rng) === 0) {
			offX = -offX;
		}
		if (clampedRandom(2, rng) === 0) {
			offZ = -offZ;
		}
	}

	p.x = playerClientX + offX;
	p.z = playerClientZ + offZ;

	if (k === 3 && getTerrainClientY) {
		p.y = getTerrainClientY(p.x, p.z) - 20 - clampedRandom(5, rng);
	}
}

/**
 * Create PP_CLOUD particles for a list of WeatherEffectKind values (e.g. Old_Cloud_Effect + Star_Effect).
 *
 * @param {number[]} kinds - array of WEATHER_EFFECT values
 * @param {object} opts
 * @param {number} opts.playerClientX
 * @param {number} opts.playerClientY
 * @param {number} opts.playerClientZ
 * @param {string} [opts.mapName]
 * @param {function(number, number): number} [opts.getTerrainClientY]
 * @param {function(): number} [opts.rng]
 * @returns {Array<object>}
 */
export function createSkyCloudParticles(kinds, opts) {
	const particles = [];
	if (!Array.isArray(kinds) || !kinds.length) {
		return particles;
	}

	const rng = opts.rng || Math.random;
	const playerClientX = opts.playerClientX || 0;
	const playerClientY = opts.playerClientY || 0;
	const playerClientZ = opts.playerClientZ || 0;
	const isEclFild01 = scriptMapName(opts.mapName || '') === 'ecl_fild01.rsw';
	const getTerrainClientY = opts.getTerrainClientY;

	for (let ki = 0; ki < kinds.length; ki++) {
		const spawns = getSkyCloudSpawns(kinds[ki]);
		for (let si = 0; si < spawns.length; si++) {
			const { subKind, primCount } = spawns[si];
			const profile = getSkyCloudProfile(subKind);

			for (let pi = 0; pi < primCount; pi++) {
				// Each CEffectPrim chooses one texture (or animates star01..06) and owns 4 slots
				const baseTexIdx = subKind === 9 || subKind === 15 ? 0 : clampedRandom(3, rng);

				for (let slot = 0; slot < 4; slot++) {
					let y;
					if (subKind === 0) {
						y = clampedRandom(10, rng) - 125;
					} else if (subKind === 2) {
						y = clampedRandom(10, rng);
					} else if (subKind === 3) {
						y = 0; // Computed in placeSkyCloudXZ
					} else if (subKind === 5) {
						y = clampedRandom(10, rng) + 20;
					} else if (subKind === 9 || subKind === 15) {
						y = clampedRandom(10, rng) + 80;
					} else {
						y = clampedRandom(10, rng) + 40;
					}

					const distance = subKind === 3 ? clampedRandom(10, rng) + 35 : clampedRandom(20, rng) + 30;
					const p = {
						subKind,
						x: 0,
						y,
						z: 0,
						yOffset: profile.yOffset,
						gateY: -152,
						process: subKind === 0 && playerClientY > -152 ? 300 : 0,
						alpha: 0,
						rotStart: clampedRandom(200, rng) + 300,
						driftX: clampedRandom(360, rng),
						driftTargetX: clampedRandom(360, rng),
						driftZ: clampedRandom(360, rng),
						driftTargetZ: clampedRandom(360, rng),
						distance,
						phase: clampedRandom(360, rng),
						scale: distance,
						texIdx: baseTexIdx,
						textures: profile.textures,
						texture: profile.textures[baseTexIdx],
						r: profile.color[0],
						g: profile.color[1],
						b: profile.color[2],
						additive: profile.additive,
						animated: profile.animated,
						alphaInc: profile.alphaInc,
						alphaEnd: profile.alphaEnd,
						driftSpeedX: profile.driftX,
						driftSpeedZ: profile.driftZ,
						unidirectionalX: profile.unidirectionalX
					};

					placeSkyCloudXZ(p, playerClientX, playerClientZ, isEclFild01, getTerrainClientY, rng);
					particles.push(p);
				}
			}
		}
	}

	return particles;
}

/**
 * Advance one PP_CLOUD particle by one 60 Hz tick (PrimFieldFireflies + RenderFieldPanel size).
 *
 * @param {object} p
 * @param {object} opts
 * @param {number} opts.playerClientX
 * @param {number} opts.playerClientY
 * @param {number} opts.playerClientZ
 * @param {boolean} [opts.isEclFild01]
 * @param {function(number, number): number} [opts.getTerrainClientY]
 * @param {function(): number} [opts.rng]
 */
export function stepSkyCloudParticle(p, opts) {
	const rng = opts.rng || Math.random;
	const playerClientX = opts.playerClientX || 0;
	const playerClientY = opts.playerClientY || 0;
	const playerClientZ = opts.playerClientZ || 0;
	const isEclFild01 = !!opts.isEclFild01;

	p.process++;

	if (p.animated && p.process % 14 === 0) {
		p.texIdx = (p.texIdx + 1) % 6;
		p.texture = p.textures[p.texIdx];
	}

	if (p.subKind === 0) {
		if (p.process < p.alphaEnd && playerClientY < p.gateY) {
			p.alpha += p.alphaInc;
		}
	} else if (p.process < p.alphaEnd) {
		p.alpha += p.alphaInc;
	}

	if (p.process > p.rotStart) {
		p.alpha -= 1;
		if (p.alpha <= 0) {
			p.process = p.subKind === 0 && playerClientY > p.gateY ? 300 : 0;
			p.alpha = 0;
			placeSkyCloudXZ(p, playerClientX, playerClientZ, isEclFild01, opts.getTerrainClientY, rng);
		}
	}

	if (isEclFild01 && p.alpha > 100) {
		p.alpha = 100;
	}

	const [dx, tx] = stepDrift(p.driftX, p.driftTargetX, rng);
	p.driftX = dx;
	p.driftTargetX = tx;

	const [dz, tz] = stepDrift(p.driftZ, p.driftTargetZ, rng);
	p.driftZ = dz;
	p.driftTargetZ = tz;

	const sx = SIN_TABLE[dx];
	if (p.unidirectionalX) {
		p.x += Math.abs(sx) * p.driftSpeedX;
	} else {
		p.x += sx * p.driftSpeedX;
	}
	p.z += SIN_TABLE[dz] * p.driftSpeedZ;

	p.phase = (p.phase + 1) % 360;
	p.scale = p.distance * SIN_TABLE[p.phase] * 0.05 + p.distance;
}
