import { afterEach, describe, expect, it } from 'vitest';
import { effectLists } from 'Renderer/Effects/RagEffect/ClientEffect.js';
import 'Renderer/Effects/Client/AllClientEffects.js';
import { EFFECT_TOOL_FUNCTIONS } from 'Renderer/Effects/RagEffect/EffectTool.js';

// SetEZ2STRInfo (Script/LuaScript.cpp): a map's EffectTool script gives its EF_NEW_RANGEDATTACK spots
// (CEZ2STRScreenEffect, ba_bath's splashes) their .str, flags, scale and alpha

const NEW_RANGEDATTACK = 1412;
const vec = (x, y, z) => ({ x, y, z });

afterEach(() => {
	for (const effect of [...(effectLists.active.get(0) || [])]) {
		effectLists.Retire(effect);
	}
	effectLists.ClearIndexed();
});

function spawn() {
	const effect = effectLists.Spawn(0, NEW_RANGEDATTACK, vec(10, 0, 20));
	effectLists.ClearIndexed();
	effectLists.Index(effect);
	return effect;
}

describe('SetEZ2STRInfo', () => {
	it('opens the script file in place of the class default', () => {
		const effect = spawn();
		const set = EFFECT_TOOL_FUNCTIONS.SetEZ2STRInfo;
		set(0, 47, 'water_splash\water_splash.str'); // MSG_SET_STR_FILENAME
		set(0, 48, 32); // MSG_SET_RENDER_FLAG
		set(0, 49, 1.5); // MSG_SET_SCALE_RATIO
		expect(effect.name).toBe('water_splash\water_splash.str');
		expect(effect.particle.flags).toBe(32);
		expect(effect.particle.m_scale).toBe(1.5);
	});

	it('clamps the alpha to 0..1', () => {
		const effect = spawn();
		const set = EFFECT_TOOL_FUNCTIONS.SetEZ2STRInfo;
		set(0, 50, 3); // MSG_SET_ALPHA_RATIO
		expect(effect.particle.m_alpha).toBe(1);
		set(0, 50, -2);
		expect(effect.particle.m_alpha).toBe(0);
		set(0, 50, 0.25);
		expect(effect.particle.m_alpha).toBe(0.25);
	});

	it('ignores an index the map has no effect for', () => {
		spawn();
		expect(() => EFFECT_TOOL_FUNCTIONS.SetEZ2STRInfo(5, 47, 'x.str')).not.toThrow();
	});
});
