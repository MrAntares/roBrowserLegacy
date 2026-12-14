/**
 * @module Renderer/Effects/RagEffect/SpriteResource
 *
 * The sprites an effect object draws (CRenderObject::SetSpriteName /
 * SetActionName), as the client's CSprRes and CActRes (rodecomp
 * Resource/Sprites): built from roBrowser's parsed SPR and ACT files.
 *
 * - sprite.images[imageType][index]: { width, height, doubleWidth, doubleHeight,
 *   surface }, the surface being a texture of the frame (PrimRenderQueue)
 * - action.Frame(animation, frame): { cellCount, Cell(i) } with SpriteFrameCell
 *   values, x and y already relative to the image (CActRes::ReCalcClipXY)
 *
 * The client loads them at once; here they load in the background. While one
 * loads, an effect object gets LOADING_ACTION (no cells, no end), and the
 * engine pauses the effect until the files are in (pendingSprites).
 */

/** the client's 'palette' a sprite quad passes along: only its first entry is read */
const PALETTE = new Uint32Array(256);

/** loaded sprites and actions by name, or null while loading / missing */
const _sprites = new Map();
const _actions = new Map();

let _load = null;
let _texture = null;
let _frameImage = null;

/**
 * @param {function(string, function(object), function())} load Client.loadFile (roBrowser's parsed SPR / ACT)
 * @param {function(string, object): object} texture registers an image, returns a CTexture handle
 * @param {function(object, number): HTMLCanvasElement} frameImage a frame of a parsed SPR as an image
 */
export function bindSpriteLoader(load, texture, frameImage) {
	_load = load;
	_texture = texture;
	_frameImage = frameImage;
}

/**
 * CActRes::ReCalcClipXY's RelativeCoordinate, in the client's single precision: with a scale like
 * 0.2, (-29 - 24 * 0.2) / 0.2 is -168.99999... in double but rounds to -169 in float, and the
 * truncation keeps that pixel
 */
function relativeCoordinate(position, extent, scale) {
	const f = Math.fround;
	const center = Math.trunc(extent / 2) + (extent % 2);
	const factor = f(scale);
	const value = Math.trunc(f(f(f(position) - f(f(center) * factor)) / factor));
	// a scale of 0 divides by 0: x86's float to int (cvttss2si) makes anything out of range INT_MIN
	return value >= -2147483648 && value <= 2147483647 ? value : -2147483648;
}

/** SPR.TYPE_PAL: a frame of palette indexes */
const TYPE_PAL = 0;

/**
 * A frame of the SPR roBrowser's file manager hands back (SPR.compile): its
 * pixels are no longer the file's. Palette frames are indexes (magenta made 0),
 * colour frames RGBA bytes top row first (the file has A, B, G, R from the
 * bottom row), both centred in a power-of-two square. As the client's
 * CSprRes::Load, here the frame's own size, in RGBA, top row first; index 0
 * and magenta clear.
 *
 * @param {object} spr compiled SPR
 * @param {number} index
 * @return {{width: number, height: number, pixels: Uint8Array}}
 */
export function compiledFrameImage(spr, index) {
	const frame = spr.frames[index];
	const width = frame.originalWidth;
	const height = frame.originalHeight;
	const startX = Math.floor((frame.width - width) / 2);
	const startY = Math.floor((frame.height - height) / 2);
	const pixels = new Uint8Array(width * height * 4);
	const data = frame.data;
	for (let y = 0; y < height; ++y) {
		for (let x = 0; x < width; ++x) {
			const source = (y + startY) * frame.width + x + startX;
			const target = (y * width + x) * 4;
			if (frame.type === TYPE_PAL) {
				const entry = data[source];
				if (entry !== 0) {
					pixels[target] = spr.palette[entry * 4];
					pixels[target + 1] = spr.palette[entry * 4 + 1];
					pixels[target + 2] = spr.palette[entry * 4 + 2];
					pixels[target + 3] = 255;
				}
			} else {
				pixels[target] = data[source * 4];
				pixels[target + 1] = data[source * 4 + 1];
				pixels[target + 2] = data[source * 4 + 2];
				pixels[target + 3] = data[source * 4 + 3];
			}
		}
	}
	return { width, height, pixels };
}

/**
 * CSprRes from roBrowser's SPR, as its file manager hands it back (compiled) or
 * as read from the file
 *
 * @param {string} name client path below data/sprite/
 * @param {SPR} spr
 */
function makeSprite(name, spr) {
	const images = [[], []];
	// the file's split: palette frames first (the file manager may have made them colour)
	const paletteCount = spr.old_rgba_index !== undefined ? spr.old_rgba_index : spr.rgba_index;
	spr.frames.forEach((frame, index) => {
		const type = index < paletteCount ? 0 : 1;
		const compiled = frame.originalWidth !== undefined;
		const width = compiled ? frame.originalWidth : frame.width;
		const height = compiled ? frame.originalHeight : frame.height;
		let handle = null;
		if (width > 0 && height > 0) {
			const image = compiled ? compiledFrameImage(spr, index) : _frameImage(spr, index);
			handle = _texture(`${name}#${index}`, image);
		}
		images[type].push({
			width,
			height,
			doubleWidth: 0,
			doubleHeight: 0,
			surface: handle
		});
	});
	return { images, palette: PALETTE };
}

/** an empty animation frame */
const EMPTY_FRAME = {
	cellCount: 0,
	Cell() {
		return null;
	}
};

/**
 * CActRes from roBrowser's ACT, its cells placed against the sprite's images
 *
 * @param {ACT} act
 * @param {object} sprite CSprRes
 */
function makeAction(act, sprite) {
	const animations = act.actions.map(action =>
		action.animations.map(animation => {
			const cells = animation.layers.map(layer => {
				const imageType = layer.spr_type || 0;
				const image = layer.index >= 0 ? sprite.images[imageType][layer.index] : null;
				const scaleX = layer.scale[0];
				const scaleY = layer.scale[1];
				const cell = {
					x: layer.pos[0],
					y: layer.pos[1],
					image: image ? layer.index : -1,
					mirrored: layer.is_mirror,
					colorChannels: {
						red: Math.round(layer.color[0] * 255),
						green: Math.round(layer.color[1] * 255),
						blue: Math.round(layer.color[2] * 255),
						alpha: Math.round(layer.color[3] * 255)
					},
					scaleX,
					scaleY,
					rotation: layer.angle,
					imageType
				};
				// CActRes::Load: from ACT 2.0 a cell's position is moved from the image's
				// centre to its corner, by the size the ACT gives from 2.5 on (else the image's)
				if (image && act.version >= 2) {
					const width = act.version >= 2.5 ? layer.width : image.width;
					const height = act.version >= 2.5 ? layer.height : image.height;
					cell.x = relativeCoordinate(cell.x, width, scaleX);
					cell.y = relativeCoordinate(cell.y, height, scaleY);
				}
				return cell;
			});
			return {
				cellCount: cells.length,
				Cell(index) {
					return cells[index];
				}
			};
		})
	);
	const speeds = act.actions.map(action => action.delay / 25);
	return {
		animations,
		// CActRes::Animation / FrameCount / Frame / Speed: indexes are unsigned, an animation past the
		// end has no frames (still counted as 1), a frame past the end is the animation's first
		FrameCount(animation) {
			const frames = animations[animation >>> 0];
			return Math.max(frames ? frames.length : 0, 1);
		},
		Frame(animation, frame) {
			const frames = animations[animation >>> 0];
			if (!frames || !frames.length) {
				return EMPTY_FRAME;
			}
			return frames[frame >>> 0] || frames[0];
		},
		Speed(animation) {
			const index = animation >>> 0;
			return index < speeds.length ? speeds[index] : 4;
		}
	};
}

/** names still loading, and the loads asked for since pendingSprites() */
const _loading = new Set();
let _pending = [];

function request(map, name) {
	if (map.has(name) || !_load) {
		return map.get(name) || null;
	}
	map.set(name, null);
	_loading.add(name);
	_pending.push(
		new Promise(resolve => {
			const done = data => {
				map.set(name, data || null);
				_loading.delete(name);
				resolve();
			};
			_load('data/sprite/' + name.replace(/\\/g, '/'), done, () => done(null));
		})
	);
	return null;
}

/**
 * @return {Array<Promise>} sprite and action loads asked for since the last call (and clears the list)
 */
export function pendingSprites() {
	const pending = _pending;
	_pending = [];
	return pending;
}

/** What an effect object gets while its sprite or action loads: no cells, and it does not end */
export const LOADING_ACTION = {
	animations: [],
	FrameCount() {
		return 0x7fff;
	},
	Frame() {
		return EMPTY_FRAME;
	},
	Speed() {
		return 4;
	}
};

/**
 * @return {boolean} whether the sprite or the action is still loading
 */
export function spriteLoading(actionName, spriteName) {
	return _loading.has(actionName) || _loading.has(spriteName);
}

/**
 * CRenderObject::GetSprite
 *
 * @param {string} name
 * @return {object|null} CSprRes once loaded
 */
export function getSprite(name) {
	if (!name) {
		return null;
	}
	const key = 'spr:' + name;
	if (_sprites.has(key)) {
		return _sprites.get(key);
	}
	const spr = request(_sprites, name);
	if (spr && spr.frames) {
		const sprite = makeSprite(name, spr);
		_sprites.set(key, sprite);
		return sprite;
	}
	return null;
}

/**
 * CRenderObject::GetActRes: the action once it and its sprite are loaded
 *
 * @param {string} actionName
 * @param {string} spriteName
 * @return {object|null} CActRes
 */
export function getAction(actionName, spriteName) {
	if (!actionName) {
		return null;
	}
	const key = 'act:' + actionName;
	if (_actions.has(key)) {
		return _actions.get(key);
	}
	const act = request(_actions, actionName);
	const sprite = getSprite(spriteName);
	if (act && act.actions && sprite) {
		const action = makeAction(act, sprite);
		_actions.set(key, action);
		return action;
	}
	return null;
}
