import * as Tiles from 'Renderer/Effects/Tiles.js';
import FlatColorTile from 'Renderer/Effects/FlatColorTile.js';
import SongEffect from 'Renderer/Effects/SongEffect.js';

function createSongEffect(spec) {
	return class extends SongEffect {
		constructor(position, startTick) {
			super(spec, position, startTick);
		}
	};
}

// 277: EF_BOTTOM_DISSONANCE -> TexturedMagicRing("effect\\ring_blue.tga", 0)
export const DissonanceEffects = [
	createSongEffect({
		mode: 'color_plane',
		kind: 0,
		texture: 'data/texture/effect/ring_blue.tga',
		color: [255, 255, 255],
		blendMode: 'additive'
	})
];

// 278: EF_BOTTOM_LULLABY -> Bottom_Music("effect\\zz.bmp", 1)
export const LullabyEffects = [
	createSongEffect({
		mode: 'bottom',
		distance: 5.0,
		texture: 'data/texture/effect/zz.bmp',
		color: [130, 130, 250],
		blendMode: 'additive'
	})
];

// 279: EF_BOTTOM_RICHMANKIM -> Bottom_Music("effect\\pocket.bmp", 3)
export const MrKimEffects = [
	createSongEffect({
		mode: 'bottom',
		distance: 3.0,
		texture: 'data/texture/effect/pocket.bmp',
		color: [200, 200, 100],
		blendMode: 'additive'
	})
];

// 280: EF_BOTTOM_ETERNALCHAOS -> TexturedGlow("effect\\twirl.bmp", 8)
export const EtChaosEffects = [
	createSongEffect({
		mode: 'textured_glow',
		texture: 'data/texture/effect/twirl.bmp',
		color: [255, 255, 170],
		blendMode: 'additive'
	})
];

// 281: EF_BOTTOM_DRUMBATTLEFIELD -> Bottom_Music("", 2) (random melody_a / melody_b)
export const DrumEffects = [
	createSongEffect({
		mode: 'bottom',
		distance: 3.0,
		texture: () =>
			Math.random() < 0.5 ? 'data/texture/effect/melody_a.bmp' : 'data/texture/effect/melody_b.bmp',
		color: [130, 130, 250],
		blendMode: 'additive'
	})
];

// 282: EF_BOTTOM_RINGNIBELUNGEN -> Bottom_Music("effect\\twirl.bmp", 7)
export const NibelungEffects = [
	createSongEffect({
		mode: 'bottom',
		distance: 3.0,
		spin: true,
		texture: 'data/texture/effect/twirl.bmp',
		color: [255, 255, 255],
		blendMode: 'additive'
	})
];

// 283: EF_BOTTOM_ROKISWEIL -> Bottom_Out("effect\\safeline.bmp", 0)
export const LokiEffects = [
	createSongEffect({
		mode: 'bottom_out',
		count: 2,
		texture: 'data/texture/effect/safeline.bmp',
		color: [130, 130, 250],
		blendMode: 'additive'
	})
];

// 284: EF_BOTTOM_INTOABYSS -> Bottom_Music("", 5) (random red/blue/yellow gemstone)
const _abyssGems = [
	'\xb7\xb9\xb5\xe5\xc1\xaa\xbd\xba\xc5\xe6', // 레드젬스톤
	'\xba\xed\xb7\xe7\xc1\xaa\xbd\xba\xc5\xe6', // 블루젬스톤
	'\xbf\xbb\xb7\xce\xbf\xec\xc1\xaa\xbd\xba\xc5\xe6' // 옐로우젬스톤
];

export const AbyssEffects = [
	createSongEffect({
		mode: 'bottom',
		distance: 3.0,
		texture: () => 'data/texture/effect/' + _abyssGems[Math.floor(Math.random() * _abyssGems.length)] + '.bmp',
		color: [255, 255, 255],
		blendMode: 'alpha'
	})
];

// 285: EF_BOTTOM_SIEGFRIED -> TexturedGlow("effect\\twirl.bmp", 4)
export const SiegfiedEffects = [
	createSongEffect({
		mode: 'textured_glow',
		texture: 'data/texture/effect/twirl.bmp',
		color: [100, 100, 255],
		blendMode: 'additive'
	})
];

// 286: EF_BOTTOM_WHISTLE -> Bottom_Music("effect\\melody_b.bmp", 0)
export const WhistleEffects = [
	createSongEffect({
		mode: 'bottom',
		distance: 3.0,
		texture: 'data/texture/effect/melody_b.bmp',
		color: [130, 130, 250],
		blendMode: 'additive'
	})
];

// 287: EF_BOTTOM_ASSASSINCROSS -> TexturedMagicRing("effect\\ring_red.tga", 1)
export const SinEffects = [
	createSongEffect({
		mode: 'color_plane',
		kind: 1,
		texture: 'data/texture/effect/ring_red.tga',
		color: [255, 155, 155],
		blendMode: 'alpha'
	})
];

// 288: EF_BOTTOM_POEMBRAGI -> Bottom_Music("", 8) (random spell_01..spell_08)
const BragiRandNumbers = new Array(8 * 3); // 24 slots

for (let i = 0; i < BragiRandNumbers.length; ++i) {
	BragiRandNumbers[i] = Math.floor(Math.random() * 8) + 1;
}

export function BragiSpellEffect(i) {
	return createSongEffect({
		mode: 'bottom',
		distance: 3.0,
		texture: 'data/texture/effect/spell_0' + BragiRandNumbers[i] + '.bmp',
		color: [130, 130, 250],
		blendMode: 'additive'
	});
}

const BragiEffects = Array.from({ length: 24 }, (v, i) => BragiSpellEffect(i));

export const getBragiSpellNote = (function () {
	let i = 0;
	return function spellNote() {
		if (i >= BragiEffects.length) {
			i = 0;
		}
		return BragiEffects[i++];
	};
})();

// 289: EF_BOTTOM_APPLEIDUN -> Bottom_Music("effect\\idun_apple.bmp", 6)
export const AppleEffects = [
	createSongEffect({
		mode: 'bottom',
		distance: 8.0,
		texture: 'data/texture/effect/idun_apple.bmp',
		color: [255, 255, 255],
		blendMode: 'alpha'
	})
];

// 290: EF_BOTTOM_UGLYDANCE -> TexturedMagicRing("effect\\ring_red.tga", 0)
export const UglyEffects = [
	createSongEffect({
		mode: 'color_plane',
		kind: 0,
		texture: 'data/texture/effect/ring_red.tga',
		color: [255, 255, 255],
		blendMode: 'additive'
	})
];

// 291: EF_BOTTOM_HUMMING -> Bottom_Music("effect\\melody_a.bmp", 0)
export const HummingEffects = [
	createSongEffect({
		mode: 'bottom',
		distance: 3.0,
		texture: 'data/texture/effect/melody_a.bmp',
		color: [130, 130, 250],
		blendMode: 'additive'
	})
];

// 292: EF_BOTTOM_DONTFORGETME -> TexturedMagicRing("effect\\magic_green.tga", 2)
export const ForgetEffects = [
	createSongEffect({
		mode: 'color_plane',
		kind: 2,
		texture: 'data/texture/effect/magic_green.tga',
		color: [155, 255, 155],
		blendMode: 'alpha'
	})
];

// 293: EF_BOTTOM_FORTUNEKISS -> Bottom_Music("effect\\kiss.bmp", 4)
export const FortuneEffects = [
	createSongEffect({
		mode: 'bottom',
		distance: 15.0,
		texture: 'data/texture/effect/kiss.bmp',
		color: [130, 130, 250],
		blendMode: 'additive'
	})
];

// 294: EF_BOTTOM_SERVICEFORYOU -> TexturedMagicRing("effect\\safeline.bmp", 4)
export const ServiceEffects = [
	createSongEffect({
		mode: 'color_plane',
		kind: 4,
		texture: 'data/texture/effect/safeline.bmp',
		color: [255, 150, 150],
		blendMode: 'additive'
	})
];

export const GospelEffects = [
	FlatColorTile('gospel', {
		r: 0xff / 255,
		g: 0xff / 255,
		b: 0xff / 255,
		a: 0.05
	}),
	Tiles.HoveringTexture('data/texture/effect/cross_old.bmp', 0.5, 0.7)
];

export const FogEffects = [
	FlatColorTile('fog', {
		r: 0xaa / 255,
		g: 0xaa / 255,
		b: 0xaa / 255,
		a: 0.6
	}),
	Tiles.HoveringTexture('data/texture/effect/lens_w.bmp', 0.5, 0.7)
];

export const GravityEffects = [
	FlatColorTile('gravity', {
		r: 0xff / 255,
		g: 0xff / 255,
		b: 0xff / 255,
		a: 0.2
	}),
	Tiles.HoveringTexture('data/texture/effect/lens_w.bmp', 0.5, 0.7)
];

export const EvillandEffects = [
	FlatColorTile('gray', {
		r: 0xa0 / 255,
		g: 0xa0 / 255,
		b: 0xa0 / 255,
		a: 0.2
	}),
	Tiles.HoveringTexture('data/texture/effect/curse.bmp', 1, 0.7)
];

export default {
	DissonanceEffects,
	LullabyEffects,
	MrKimEffects,
	EtChaosEffects,
	DrumEffects,
	NibelungEffects,
	LokiEffects,
	AbyssEffects,
	SiegfiedEffects,
	WhistleEffects,
	SinEffects,
	BragiSpellEffect,
	getBragiSpellNote,
	AppleEffects,
	UglyEffects,
	HummingEffects,
	ForgetEffects,
	FortuneEffects,
	ServiceEffects,
	GospelEffects,
	FogEffects,
	GravityEffects,
	EvillandEffects
};
