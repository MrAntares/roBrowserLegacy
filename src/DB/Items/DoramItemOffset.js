/**
 * DB/Items/DoramItemOffset.js
 *
 * Where a Doram's headgear and robe sit, from the client's lua (OffsetItemPos, OffsetItemPos_F).
 *
 * For a Doram job, SpriteLayerRenderer::GetItemOffset (and CharacterRender for the login screen) asks
 * `OffsetItemPos_GetOffsetForDoram(view, direction, sex)` for each layer: the headgear's or robe's view
 * (the other layers have none), the direction the head looks (the action's direction, one more or one less
 * for headDir 1 or 2, wrapped to 0-7) and the client's sex. The pixels it gives are added to the layer's
 * anchor offset, before the cell's scale (CRenderObject::PrepareSprite). A missing x or y is 0.
 *
 * A JS call of a lua function keeps only its first value, so the whole table is read once, in lua.
 */
import Client from 'Core/Client.js';
import { lua } from 'DB/Loaders/LuaRuntime.js';
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';

const FILES = ['offsetitempos/offsetitempos_f.lub', 'offsetitempos/offsetitempos.lub'];

/** @type {Map<string, Array<number>>} "view:direction:sex" to [x, y] */
const offsets = new Map();

function fetchFile(path) {
	return new Promise(resolve => {
		Client.loadFile(
			path,
			file => resolve(file instanceof ArrayBuffer ? new Uint8Array(file) : file),
			() => resolve(null)
		);
	});
}

/**
 * Forget the last server's offsets
 */
export function reset() {
	offsets.clear();
}

/**
 * @param {string} list "view,direction,sex,x,y" records separated by spaces
 */
export function setOffsets(list) {
	offsets.clear();
	for (const record of list.split(' ')) {
		const [view, direction, sex, x, y] = record.split(',').map(Number);
		if (view && (x || y)) {
			offsets.set(`${view}:${direction}:${sex}`, [x | 0, y | 0]);
		}
	}
}

/**
 * Load the lua and read every view it lists, for the eight directions and both sexes
 *
 * @param {string} luaPath - DB.LUA_PATH
 * @return {Promise<number>} the offsets read
 */
export async function load(luaPath) {
	reset();

	const buffers = await Promise.all(FILES.map(file => fetchFile(luaPath + file)));
	if (buffers.some(data => !data)) {
		return 0;
	}

	await ParsedTableCache.runSerializedForLuaVm(lua, async () => {
		for (let i = 0; i < FILES.length; i++) {
			const file = FILES[i];
			lua.mountFile(file, buffers[i]);
			try {
				await lua.doFile(file);
			} finally {
				try {
					lua.unmountFile(file);
				} catch (_err) {
					// Ignore cleanup errors
				}
			}
		}
		await lua.doString(
			'local t, seen = {}, {} ' +
				'for _, e in ipairs(OffsetItemPos.Doram or {}) do local c = e.ClassNum ' +
				'if c and not seen[c] then seen[c] = true for d = 0, 7 do for s = 0, 1 do ' +
				'local x, y = OffsetItemPos_GetOffsetForDoram(c, d, s) ' +
				"t[#t + 1] = c .. ',' .. d .. ',' .. s .. ',' .. (tonumber(x) or 0) .. ',' .. (tonumber(y) or 0) " +
				'end end end end ' +
				"__DORAM_ITEM_OFFSET = table.concat(t, ' ')"
		);
		let list = lua.global.get('__DORAM_ITEM_OFFSET');
		if (list instanceof Uint8Array) {
			list = new TextDecoder().decode(list);
		}
		setOffsets(String(list || ''));
	});
	return offsets.size;
}

/**
 * The lua's direction: the action's direction, turned by the head (headDir 1 one more, 2 one less), wrapped
 *
 * @param {number} direction 0-7, on screen
 * @param {number} headDir 0, 1 or 2
 * @return {number}
 */
export function itemDirection(direction, headDir) {
	const turn = headDir === 2 ? -1 : headDir === 1 ? 1 : 0;
	const value = direction + turn;
	return value < 0 ? 7 : value > 7 ? 0 : value;
}

/**
 * @param {number} view headgear or robe view id
 * @param {number} direction 0-7 (itemDirection)
 * @param {number} sex the client's: 0 female, 1 male
 * @return {Array<number>|null} [x, y] pixels, null for none
 */
export function offset(view, direction, sex) {
	return offsets.get(`${view}:${direction}:${sex}`) || null;
}

export default { load, reset, offset, itemDirection, setOffsets };
