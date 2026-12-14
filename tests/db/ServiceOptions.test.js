import { describe, expect, it } from 'vitest';
import fs from 'fs';
import {
	applyMapMinEffect,
	loadServiceOptions,
	parseGameSettings,
	serviceOption,
	setServiceOption
} from 'Renderer/Effects/RagEffect/ServiceOptions.js';
import { TT } from 'Renderer/Effects/RagEffect/gen/TalkType.gen.js';

// ServiceOptions::LoadGameSettings: each OptionTbl entry's Default, flipped for IsServiceOption's ids

const SAMPLE = `OptionTbl = {
	[36] = {
		ID = TT_MIN_EFFECT_ON_OFF,
		Type = ONOFF,
		Default = false,
	},
	[37] = {
		ID = TT_SPRITEMABLE_ON_OFF,
		Type = ONOFF,
		Default = true,
	},
	[38] = {
		ID = TT_HIDE_FOOTPRINT_ON_OFF,
		Type = ONOFF,
		Default = false,
	},
	[39] = {
		ID = TT_NOT_A_REAL_OPTION,
		Default = true,
	},
}`;

describe('Service options', () => {
	it('reads each option default from GameSettings.lub', () => {
		const values = parseGameSettings(SAMPLE);
		expect(values.get(TT.TT_MIN_EFFECT_ON_OFF)).toBe(false);
		expect(values.get(TT.TT_SPRITEMABLE_ON_OFF)).toBe(true);
	});

	it('flips the default of the "hide" options (IsServiceOption)', () => {
		expect(parseGameSettings(SAMPLE).get(TT.TT_HIDE_FOOTPRINT_ON_OFF)).toBe(true);
	});

	it('skips names TalkType.h does not have', () => {
		expect(parseGameSettings(SAMPLE).size).toBe(3);
	});

	it("starts from the client GRF's defaults (compiled GameSettings.lub)", () => {
		expect(serviceOption(TT.TT_EFFECT_ON_OFF)).toBe(1);
		expect(serviceOption(TT.TT_QUAKE_ON_OFF)).toBe(1);
		expect(serviceOption(TT.TT_MIN_EFFECT_ON_OFF)).toBe(0);
		// Default = true, flipped (IsServiceOption)
		expect(serviceOption(TT.TT_HIDE_FOOTPRINT_ON_OFF)).toBe(0);
		// not listed
		expect(serviceOption(TT.TT_EX_SIT)).toBe(0);
	});

	it('takes a toggled value (/quake)', () => {
		setServiceOption(TT.TT_QUAKE_ON_OFF, false);
		expect(serviceOption(TT.TT_QUAKE_ON_OFF)).toBe(0);
		setServiceOption(TT.TT_QUAKE_ON_OFF, true);
		expect(serviceOption(TT.TT_QUAKE_ON_OFF)).toBe(1);
	});
});

describe('a siege map', () => {
	it("forces \"minimise effects\" on, and the next map gives the player's own value back", () => {
		const MIN = TT.TT_MIN_EFFECT_ON_OFF;
		setServiceOption(MIN, false);
		applyMapMinEffect(true);
		expect(serviceOption(MIN)).toBe(1);
		applyMapMinEffect(false);
		expect(serviceOption(MIN)).toBe(0);
		setServiceOption(MIN, true);
		applyMapMinEffect(false);
		expect(serviceOption(MIN)).toBe(1);
		setServiceOption(MIN, false);
	});
});

describe('/mineffect', () => {
	const MIN = TT.TT_MIN_EFFECT_ON_OFF;
	const settings = on => SAMPLE.replace('Default = false', `Default = ${on}`);

	/** loadServiceOptions with a loader that answers when told */
	function load(saved) {
		let answer;
		loadServiceOptions((path, onload) => (answer = () => onload(path.endsWith('gamesettings.lub') ? text : '')), saved);
		let text = '';
		return file => {
			text = file;
			answer();
		};
	}

	it("keeps the player's saved choice over GameSettings.lub's default, before and after the file is read", () => {
		let answer = load(() => [[MIN, true]]);
		expect(serviceOption(MIN)).toBe(1);
		answer(settings(false));
		expect(serviceOption(MIN)).toBe(1);

		answer = load(() => [[MIN, false]]);
		expect(serviceOption(MIN)).toBe(0);
		answer(settings(true));
		expect(serviceOption(MIN)).toBe(0);
		// what a siege map gives back is the saved choice
		applyMapMinEffect(true);
		applyMapMinEffect(false);
		expect(serviceOption(MIN)).toBe(0);
	});

	it("takes the file's default when nothing is saved", () => {
		load()(settings(true));
		expect(serviceOption(MIN)).toBe(1);
		load()(settings(false));
		expect(serviceOption(MIN)).toBe(0);
	});

	it('sets the option the effects read when typed (ProcessCommand)', () => {
		const source = fs.readFileSync('src/Controls/ProcessCommand.js', 'utf8').replace(/\r\n/g, '\n');
		const body = source.match(/\n\tmineffect: \{\n[\s\S]*?\tcallback: function \(\) \{\n([\s\S]*?)\n\t\t\}\n\t\},/)[1];
		const MapPreferences = { mineffect: false, save() {} };
		const said = [];
		const command = new Function('DB', 'MapPreferences', 'setServiceOption', 'TT', body);
		const chat = { addText: text => said.push(text), TYPE: {}, FILTER: {} };
		const DB = { getMessage: id => id };
		setServiceOption(MIN, false);
		command.call(chat, DB, MapPreferences, setServiceOption, TT);
		expect([MapPreferences.mineffect, serviceOption(MIN)]).toEqual([true, 1]);
		command.call(chat, DB, MapPreferences, setServiceOption, TT);
		expect([MapPreferences.mineffect, serviceOption(MIN)]).toEqual([false, 0]);
		// MSI_MINEFFECT_ON / OFF, from the value it had
		expect(said).toEqual([687, 688]);
	});

	it('is read at startup from roBrowser\'s saved preference (RagEffectEngine)', () => {
		const source = fs.readFileSync('src/Renderer/Effects/RagEffect/RagEffectEngine.js', 'utf8');
		expect(source).toContain('() => [[TT.TT_MIN_EFFECT_ON_OFF, !!MapPreferences.mineffect]]');
	});
});
