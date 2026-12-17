/**
 * Renderer/Entity/EntityLayerOrder.js
 *
 * The order the client draws the layers of a character in (SpriteLayerRenderer::Render with
 * GetSpriteLayerOrder): the job's .imf says, frame by frame, whether the head is drawn over the
 * body or under it.
 */
import ImfNameTable, { IMF_DEFAULT_NAME, JOB_SPRITE_INDEX_OFFSET } from 'DB/Jobs/ImfNameTable.js';
import { getLayer } from 'Loaders/Imf.js';

// Client layer slots (SpriteLayerId); the hats as the client loads them (CPc::SetSprAccessory*)
export const LAYER = {
	BODY: 0,
	HEAD: 1,
	ACCESSORY: 2, // bottom
	ACCESSORY2: 3, // top
	ACCESSORY3: 4, // middle
	WEAPON: 5,
	WEAPON_EFFECT: 6,
	SHIELD: 7,
	ROBE: 8 // a robe drawn as a headgear
};

const SEX_NAMES = ['\xbf\xa9', '\xb3\xb2'];
const _imfPathCache = new Map();

/**
 * @param {number} job - the job whose body is drawn
 * @param {number} sex - 0 female, 1 male
 * @returns {string} path of the job's .imf (EquipmentResourceMgr::GetBodyImfName)
 */
export function imfPath(job, sex) {
	const sexIdx = SEX_NAMES[sex] ? sex : 1;
	if (typeof job === 'number') {
		const key = job * 4 + sexIdx;
		let path = _imfPathCache.get(key);
		if (path === undefined) {
			const index = job > JOB_SPRITE_INDEX_OFFSET ? job - JOB_SPRITE_INDEX_OFFSET : job;
			const name = ImfNameTable[index] || IMF_DEFAULT_NAME;
			path = 'data/imf/' + name + '_' + SEX_NAMES[sexIdx] + '.imf';
			_imfPathCache.set(key, path);
		}
		return path;
	}
	const index = job > JOB_SPRITE_INDEX_OFFSET ? job - JOB_SPRITE_INDEX_OFFSET : job;
	const name = ImfNameTable[index] || IMF_DEFAULT_NAME;
	return 'data/imf/' + name + '_' + SEX_NAMES[sexIdx] + '.imf';
}

/**
 * Layers in the order they are drawn
 *
 * The client walks 9 places: the first two hold the layers with priority 1 then 0 from the .imf,
 * the shield comes first looking back and last looking front. Then it renames layers, so that
 * when the head comes before the body the middle hat takes the body's place and the body the
 * place after it.
 *
 * @param {boolean} back - looking left or up (directions 2 to 5)
 * @param {number} under - layer with priority 1 (body by default)
 * @param {number} over - layer with priority 0 (head by default)
 * @returns {Array<number>} LAYER values
 */
export function layerOrder(back, under, over) {
	const places = back
		? [LAYER.SHIELD, under, over, 2, 3, 4, LAYER.ROBE, LAYER.WEAPON, LAYER.WEAPON_EFFECT]
		: [under, over, 2, 3, 4, LAYER.ROBE, LAYER.WEAPON, LAYER.WEAPON_EFFECT, LAYER.SHIELD];

	const order = [];
	let headDrawn = false;
	let swapped = false;

	for (let layer of places) {
		if (!headDrawn) {
			headDrawn = layer === LAYER.HEAD;
		}

		if (layer === LAYER.BODY) {
			if (headDrawn) {
				swapped = true;
				layer = LAYER.ACCESSORY3;
			}
		} else if (layer === 2 && swapped) {
			layer = LAYER.BODY;
		} else if (layer === 2) {
			layer = LAYER.ACCESSORY3;
		} else if (layer === 4) {
			layer = LAYER.ACCESSORY;
		} else if (layer < 0 || layer > 8) {
			continue;
		}
		order.push(layer);
	}
	return order;
}

const cache = new Map();

/**
 * Layer order of a frame from the job's .imf, or the usual order (body under the head) without
 * one. The client skips a layer the .imf has no priority for; here the frame falls back to the
 * usual order, since roBrowser can ask for frames the client never draws.
 *
 * @param {object|null} imf - loaded .imf
 * @param {boolean} back
 * @param {number} action - action * 8 + direction
 * @param {number} motion - frame
 * @returns {Array<number>}
 */
export function frameLayerOrder(imf, back, action, motion) {
	let under = LAYER.BODY;
	let over = LAYER.HEAD;

	if (imf && imf.layers) {
		const u = getLayer(imf, 1, action, motion);
		const o = getLayer(imf, 0, action, motion);
		if (u >= 0 && o >= 0) {
			under = u;
			over = o;
		}
	}

	const key = (back ? 100 : 0) + under * 10 + over;
	let order = cache.get(key);
	if (!order) {
		order = layerOrder(back, under, over);
		cache.set(key, order);
	}
	return order;
}

export default { LAYER, imfPath, layerOrder, frameLayerOrder };
