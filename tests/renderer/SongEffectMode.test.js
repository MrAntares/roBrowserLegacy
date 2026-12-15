import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Configs from 'Core/Configs.js';
import SU from 'DB/Skills/SkillUnitConst.js';
import {
	drawsSkillUnit,
	drawsSongGlow,
	forgetSongGlows,
	isSongUnit,
	noteSkillUnit,
	resetSongEffects,
	songEffectMode,
	songGlowCount
} from 'Renderer/Effects/SongEffectMode.js';
import { launch, deleteOne } from 'Renderer/Effects/Status/ActorEffects.js';
import { StatusChange } from 'Renderer/Effects/Status/StatusChangeEffects.js';
import { EFST } from 'Renderer/Effects/Status/StatusIds.js';
import { EF } from 'Renderer/Effects/RagEffect/RagEffectData.js';

vi.mock('Renderer/Effects/Status/ActorEffects.js', async importOriginal => ({
	...(await importOriginal()),
	launch: vi.fn(),
	deleteOne: vi.fn()
}));

// config songEffects: 'auto' follows the server (song units: the pre-renewal ground marks; none: the renewal
// glow), or always 'new' (the glow), 'old' (the marks) or 'both'
describe('songEffects', () => {
	afterEach(() => {
		Configs.setServer({});
		Configs.set('songEffects', undefined);
		resetSongEffects();
		vi.clearAllMocks();
	});

	// an actor keeps the effects it launched (RagEffectRenderer's effectList: a renderer an effect)
	const newActor = () => ({ effectList: [] });
	const listed = (actor, id) => {
		const effect = { id, SendMsg: vi.fn() };
		actor.effectList.push({ effectId: id, effect });
		return effect;
	};
	beforeEach(() => {
		launch.mockImplementation((actor, id) => listed(actor, id));
	});

	const humming = (actor = newActor(), on = 1) => {
		StatusChange.call(actor, EFST.HUMMING, on, 0, 0, 0, 0);
		return actor;
	};
	const launched = () => launch.mock.calls.map(([, id]) => id);

	it('reads anything but new, old or both as auto', () => {
		expect(songEffectMode()).toBe('auto');
		Configs.set('songEffects', 'classic');
		expect(songEffectMode()).toBe('auto');
	});

	it('takes a server config over the global one', () => {
		Configs.set('songEffects', 'new');
		Configs.setServer({ songEffects: 'old' });
		expect(songEffectMode()).toBe('old');
	});

	it('knows the song units: Lullaby to Service for You, not Graffiti or Hermode', () => {
		expect(isSongUnit(SU.UNT_LULLABY)).toBe(true);
		expect(isSongUnit(SU.UNT_HUMMING)).toBe(true);
		expect(isSongUnit(SU.UNT_SERVICEFORYOU)).toBe(true);
		expect(isSongUnit(SU.UNT_GRAFFITI)).toBe(false);
		expect(isSongUnit(SU.UNT_HERMODE)).toBe(false);
		expect(isSongUnit(SU.UNT_LANDPROTECTOR)).toBe(false);
	});

	it('auto, no song unit (renewal): the song statuses glow', () => {
		noteSkillUnit(SU.UNT_LANDPROTECTOR);
		expect(drawsSongGlow()).toBe(true);
		humming();
		expect(launched()).toEqual([EF.EF_CIRCLEPOWER3]);
	});

	it('auto, a song unit came (pre-renewal): it draws its mark, the song statuses no longer glow', () => {
		noteSkillUnit(SU.UNT_HUMMING);
		expect(drawsSkillUnit(SU.UNT_HUMMING)).toBe(true);
		expect(drawsSkillUnit(SU.UNT_DISSONANCE)).toBe(true);
		humming();
		expect(launched()).toEqual([]);
	});

	it('auto, the status before the unit: the glow drawn ends when the unit comes, that instance only', () => {
		const actor = humming();
		const glow = actor.effectList[0].effect;
		const songOfMana = listed(actor, EF.EF_CIRCLEPOWER3);
		deleteOne.mockClear();
		noteSkillUnit(SU.UNT_HUMMING);
		expect(glow.SendMsg).toHaveBeenCalledWith(actor, 24, 0, 0, 0, 0, 0, 0);
		expect(actor.effectList.map(renderer => renderer.effect)).toEqual([songOfMana]);
		expect(deleteOne).not.toHaveBeenCalled();
	});

	it('auto: a glow that ended is not ended again', () => {
		const actor = humming();
		const glow = actor.effectList[0].effect;
		actor.effectList.length = 0; // the client's delete took it
		humming(actor, 0);
		noteSkillUnit(SU.UNT_HUMMING);
		expect(glow.SendMsg).not.toHaveBeenCalled();
	});

	it('keeps no glow of an actor that was released or of a map left', () => {
		const gone = humming();
		humming();
		expect(songGlowCount()).toBe(2);
		gone.effectList = []; // releaseActor
		expect(songGlowCount()).toBe(1);
		forgetSongGlows(); // EffectManager.free on a map change
		expect(songGlowCount()).toBe(0);
	});

	it('old: a muted song never deletes another glow of the same id (Song of Mana)', () => {
		Configs.set('songEffects', 'old');
		const actor = newActor();
		const songOfMana = listed(actor, EF.EF_CIRCLEPOWER3);
		humming(actor, 1);
		humming(actor, 0);
		expect(deleteOne).not.toHaveBeenCalled();
		expect(actor.effectList.map(renderer => renderer.effect)).toEqual([songOfMana]);
	});

	it('a glow drawn before the mode mutes it ends alone when its song ends', () => {
		const actor = humming();
		const glow = actor.effectList[0].effect;
		const songOfMana = listed(actor, EF.EF_CIRCLEPOWER3);
		deleteOne.mockClear();
		Configs.set('songEffects', 'old');
		humming(actor, 0);
		expect(glow.SendMsg).toHaveBeenCalledWith(actor, 24, 0, 0, 0, 0, 0, 0);
		expect(actor.effectList.map(renderer => renderer.effect)).toEqual([songOfMana]);
		expect(deleteOne).not.toHaveBeenCalled();
	});

	it('auto: another server starts again from the glow', () => {
		Configs.setServer({ name: 'pre-renewal' });
		noteSkillUnit(SU.UNT_HUMMING);
		expect(drawsSongGlow()).toBe(false);
		Configs.setServer({ name: 'renewal' });
		expect(drawsSongGlow()).toBe(true);
	});

	it('new: the song units draw nothing, the song statuses glow, whatever the server sends', () => {
		Configs.set('songEffects', 'new');
		noteSkillUnit(SU.UNT_HUMMING);
		expect(drawsSkillUnit(SU.UNT_HUMMING)).toBe(false);
		expect(drawsSkillUnit(SU.UNT_HERMODE)).toBe(true);
		humming();
		expect(launched()).toEqual([EF.EF_CIRCLEPOWER3]);
	});

	it('old: the song units draw their marks, the song statuses do not glow', () => {
		Configs.set('songEffects', 'old');
		expect(drawsSkillUnit(SU.UNT_HUMMING)).toBe(true);
		humming();
		expect(launched()).toEqual([]);
		expect(deleteOne).not.toHaveBeenCalled();
	});

	it('both: the marks and the glow, whatever the server sends', () => {
		Configs.set('songEffects', 'both');
		noteSkillUnit(SU.UNT_HUMMING);
		expect(drawsSkillUnit(SU.UNT_HUMMING)).toBe(true);
		humming();
		expect(launched()).toEqual([EF.EF_CIRCLEPOWER3]);
	});

	it('keeps the glow of the later songs, which never had a mark', () => {
		noteSkillUnit(SU.UNT_HUMMING);
		StatusChange.call(newActor(), EFST.UNLIMITED_HUMMING_VOICE, 1, 0, 0, 0, 0);
		expect(launched()).toEqual([EF.EF_CIRCLEPOWER3]);
	});
});
