/**
 * @module Renderer/ScreenEffectManager
 *
 * Manage ScreenEffects
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author AoShinHo
 */

import EffectConst from 'DB/Effects/EffectConst.js';
import Renderer from 'Renderer/Renderer.js';
import WeatherTable from 'DB/Effects/WeatherEffect.js';
import SnowWeather from 'Renderer/Effects/SnowWeather.js';
import RainWeather from 'Renderer/Effects/RainWeather.js';
import SakuraWeatherEffect from 'Renderer/Effects/SakuraWeatherEffect.js';
import PokJukWeatherEffect from 'Renderer/Effects/PokJukWeatherEffect.js';
import CloudWeatherEffect from 'Renderer/Effects/CloudWeatherEffect.js';
import Poison from 'Renderer/Effects/PoisonEffect.js';
import Blind from 'Renderer/Effects/Shaders/Blind.js';
import VerticalFlip from 'Renderer/Effects/Shaders/VerticalFlip.js';
import EFST from 'DB/Status/StatusConst.js';
import Session from 'Engine/SessionStorage.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import MapRenderer from 'Renderer/MapRenderer.js';

let isMapflagEffect = false;

function beforeRender(gl, modelView, projection, fog, tick) {
	SpriteRenderer.bind3DContext(gl, modelView, projection, fog);
}

function afterRender(gl, modelView, projection, fog, tick) {
	SpriteRenderer.unbind(gl);
}

/**
 * ScreenEffectManager Namespace
 */
/** CWeatherEffect::color (g_weatherEffect is a global: no map resets it) */
const weatherColor = new Float32Array([1, 1, 1]);

class ScreenEffectManager {
	/**
	 * @var {number} _nightInterval
	 */
	static _nightInterval = null;
	/**
	 * @param {object} gl context
	 * @param {string} mapname
	 */
	static init(gl, mapname) {
		// weather effects
		if (WeatherTable.effects && WeatherTable.effects[mapname]) {
			isMapflagEffect = true;
		}
	}

	static hasAnyActiveEffect() {
		// Weather effects
		if (SnowWeather.isActive()) {
			return true;
		}
		if (RainWeather.isActive()) {
			return true;
		}
		if (SakuraWeatherEffect.isActive()) {
			return true;
		}
		if (PokJukWeatherEffect.isActive()) {
			return true;
		}
		if (CloudWeatherEffect.isActive()) {
			return true;
		}

		// Status effects
		if (Session.Entity && Poison.isActive()) {
			return true;
		}
		if (Session.Entity && Blind.isActive()) {
			return true;
		}
		if (Session.Entity && VerticalFlip.isActive()) {
			return true;
		}

		return false;
	}

	static startMapflagEffect(mapname) {
		if (!isMapflagEffect) {
			return;
		}

		isMapflagEffect = false;
		const Params = {
			Inst: {
				startTick: Renderer.tick,
				endTick: -1
			},
			Init: {
				ownerAID: -1,
				position: null
			}
		};

		const weather = WeatherTable.effects[mapname].weather;
		if (weather === 'snow') {
			Params.Inst.effectId = EffectConst.EF_SNOW;
			SnowWeather.startOrRestart(Params);
		} else if (weather === 'rain') {
			Params.Inst.effectId = EffectConst.EF_RAIN;
			RainWeather.startOrRestart(Params);
		} else if (weather === 'fireworks') {
			Params.Inst.effectId = EffectConst.EF_POKJUK;
			PokJukWeatherEffect.startOrRestart(Params);
		} else if (weather === 'leaves') {
			Params.Inst.effectId = EffectConst.EF_MAPLE;
			SakuraWeatherEffect.startOrRestart(Params);
		} else if (weather === 'sakura') {
			Params.Inst.effectId = EffectConst.EF_SAKURA;
			SakuraWeatherEffect.startOrRestart(Params);
		} else if (weather === 'cloud') {
			Params.Inst.effectId = EffectConst.EF_CLOUD;
			CloudWeatherEffect.startOrRestart(Params);
		} else if (weather === 'cloud2') {
			Params.Inst.effectId = EffectConst.EF_CLOUD2;
			CloudWeatherEffect.startOrRestart(Params);
		} else if (weather === 'cloud3') {
			Params.Inst.effectId = EffectConst.EF_CLOUD3;
			CloudWeatherEffect.startOrRestart(Params);
		} else if (weather === 'cloud4') {
			Params.Inst.effectId = EffectConst.EF_CLOUD4;
			CloudWeatherEffect.startOrRestart(Params);
		} else if (weather === 'cloud5') {
			Params.Inst.effectId = EffectConst.EF_CLOUD5;
			CloudWeatherEffect.startOrRestart(Params);
		} else if (weather === 'cloud6') {
			Params.Inst.effectId = EffectConst.EF_CLOUD6;
			CloudWeatherEffect.startOrRestart(Params);
		} else if (weather === 'cloud7') {
			Params.Inst.effectId = EffectConst.EF_CLOUD7;
			CloudWeatherEffect.startOrRestart(Params);
		} else if (weather === 'cloud8') {
			Params.Inst.effectId = EffectConst.EF_CLOUD8;
			CloudWeatherEffect.startOrRestart(Params);
		} else if (weather === 'stars' || weather === 'cloud9') {
			Params.Inst.effectId = EffectConst.EF_CLOUD9;
			CloudWeatherEffect.startOrRestart(Params);
		} else if (weather === 'cloud10') {
			Params.Inst.effectId = EffectConst.EF_CLOUD10;
			CloudWeatherEffect.startOrRestart(Params);
		} else if (weather === 'cn_meteor') {
			Params.Inst.effectId = 1115;
			CloudWeatherEffect.startOrRestart(Params);
		} else if (weather === 'hammer_of_god') {
			Params.Inst.effectId = 1145;
			CloudWeatherEffect.startOrRestart(Params);
		}
	}

	static renderStatusEffects(gl, modelView, projection, fog) {
		if (!Session.Entity) {
			return;
		}

		if (Poison.isActive()) {
			Poison.render(gl, modelView, projection, fog);
		}
	}

	static parseStatus(efstConst) {
		if (!Session.Entity) {
			return;
		}

		if (efstConst == EFST.HEALTHSTATE_POISON) {
			Poison.setActive(true);
		}
		if (efstConst == EFST.HEALTHSTATE_BLIND) {
			Blind.setActive(true);
		}
		if (efstConst == EFST.ILLUSION) {
			VerticalFlip.setActive(true);
		}
	}

	static cleanStatusEffect(efstConst) {
		if (!Session.Entity) {
			return;
		}

		if (efstConst == EFST.HEALTHSTATE_POISON) {
			Poison.setActive(false);
		}
		if (efstConst == EFST.HEALTHSTATE_BLIND) {
			Blind.setActive(false);
		}
		if (efstConst == EFST.ILLUSION) {
			VerticalFlip.setActive(false);
		}
	}

	static clean() {
		Poison.setActive(false);
		Blind.setActive(false);
		VerticalFlip.setActive(false);
	}

	static renderBeforeEntities(gl, modelView, projection, fog, tick) {
		RainWeather.renderPuddles(gl, modelView, projection, fog, tick);
	}

	/**
	 * Rendering self screen effects
	 *
	 * @param {object} gl context
	 * @param {mat4} modelView
	 * @param {mat4} projection
	 * @param {object} fog structure
	 * @param {number} tick - game tick
	 * @param {boolean} beforeEntities - render before entities
	 */
	static render(gl, modelView, projection, fog, tick, beforeEntities = false) {
		if (!ScreenEffectManager.hasAnyActiveEffect()) {
			return;
		}

		if (beforeEntities) {
			ScreenEffectManager.renderBeforeEntities(gl, modelView, projection, fog, tick);
			return;
		}

		beforeRender(gl, modelView, projection, fog, tick);

		// Weather Effects
		SnowWeather.renderAll(gl, modelView, projection, fog, tick);
		RainWeather.renderAll(gl, modelView, projection, fog, tick);
		SakuraWeatherEffect.renderAll(gl, modelView, projection, fog, tick);
		PokJukWeatherEffect.renderAll(gl, modelView, projection, fog, tick);
		CloudWeatherEffect.renderAll(gl, modelView, projection, fog, tick);

		// Screen Efst status based
		ScreenEffectManager.renderStatusEffects(gl, modelView, projection, fog);

		afterRender(gl, modelView, projection, fog, tick);
	}

	/**
	 * CWeatherEffect::StartDarken / StopDarken (soul link, the souls, SKE on the player). Each frame (60 a second)
	 * of darkening takes red and green 0.005 lower, down to 0.5; the light colour the ground and models are lit
	 * by is 1 - (1 - fog) * (1 - color) with fog 0 (CWeatherEffect::Process). Stopping only stops the
	 * darkening: the client climbs back only below its target colour, which it leaves at 0, so the world stays
	 * as dark as it got, on every map, until the game restarts (seen in the client).
	 *
	 * @param {boolean} night - darkening on or off
	 */
	static setNight(night) {
		if (ScreenEffectManager._nightInterval) {
			clearInterval(ScreenEffectManager._nightInterval);
			ScreenEffectManager._nightInterval = null;
		}
		if (!night) {
			return;
		}
		ScreenEffectManager._nightInterval = setInterval(function () {
			const color = weatherColor;
			const step = 0.005;
			if (color[0] > 0.5) {
				color[0] = Math.fround(color[0] - step);
			}
			if (color[1] > 0.5) {
				color[1] = Math.fround(color[1] - step);
			}
			if (MapRenderer.light && MapRenderer.light.env) {
				MapRenderer.light.env.set(color);
			}
		}, 1000 / 60);
	}

	/**
	 * @return {Float32Array} CWeatherEffect::color: kept for the whole session, as the client keeps it
	 */
	static get weatherColor() {
		return weatherColor;
	}
}

/**
 * Export
 */
export default ScreenEffectManager;
