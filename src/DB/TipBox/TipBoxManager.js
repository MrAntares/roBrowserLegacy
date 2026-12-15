/**
 * DB/TipBox/TipBoxManager.js
 *
 * The tip box's tips (the client's CTipBoxMgr): System/tipbox.lua, or
 * tipbox.lub, run in Lua with AddTip, AddImgcoord, AddPageEx, AddPage and
 * AddIsTag registered, then its main(). The tip box window
 * (UI/Components/TipBox) shows the tip selected here.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Client from 'Core/Client.js';
import TextEncoding from 'Utils/CodepageManager.js';
import { lua as dbLua } from 'DB/Loaders/LuaRuntime.js';

/** Where the tip's image is drawn: the left half of the window, below the title bar */
export const IMAGE_AREA = Object.freeze({ width: 240, height: 320, top: 17 });

/** TipBoxImageKind */
export const TIP_IMAGE = Object.freeze({ BITMAP: 0, SPRITE: 1, NONE: 2 });

/** An animation of this kind is a line of dots (TIP_BOX_ANIMATION_DOT_TRAIL) */
export const DOT_TRAIL = 6;

/**
 * The bitmaps among the tip images are the client's interface textures, in
 * texture\유저인터페이스\. The client looks for the folder's bytes (CP949);
 * the name was decoded in the client's codepage, so the folder is looked for
 * decoded the same way.
 */
const INTERFACE_FOLDER = new Uint8Array([
	0xc0, 0xaf, 0xc0, 0xfa, 0xc0, 0xce, 0xc5, 0xcd, 0xc6, 0xe4, 0xc0, 0xcc, 0xbd, 0xba
]);

/** CLuaScript tries tipbox.lua first */
const TIPBOX_FILES = ['System/tipbox.lua', 'System/tipbox.lub'];

const TIPBOX_FUNCTIONS = ['AddTip', 'AddImgcoord', 'AddPageEx', 'AddPage', 'AddIsTag'];

/**
 * TipBoxEntry
 *
 * @return {object}
 */
function newEntry() {
	return {
		title: '',
		randomEligible: false,
		bitmapName: '',
		paragraphs: [],
		images: [],
		searchable: true,
		imageCell: 0,
		imageScalePercent: 0
	};
}

/**
 * wasmoon gives Lua strings as bytes in the client's codepage. Text (titles,
 * pages) is read in the player's codepage; file names in the GRF's.
 *
 * @param {*} value
 * @param {?string} [charset] - null for the GRF's
 */
function luaString(value, charset = null) {
	if (value === undefined || value === null) {
		return '';
	}
	return typeof value === 'string' ? value : TextEncoding.decode(value, charset);
}

/** The text's codepage, for the tips being loaded */
const textString = value => luaString(value, TipBoxManager.textCharset);

/** lua_tonumber: 0 for what is not a number */
function luaNumber(value) {
	const number = Number(value);
	return Number.isFinite(number) ? number : 0;
}

const TipBoxManager = {
	/** m_entries, by tip id (a std::map: walked in id order) */
	entries: new Map(),

	/** m_randomList: the last random draw's or search's tip ids */
	results: [],

	currentTipId: 0,
	currentEntry: newEntry(),

	/** the highest tip id AddTip was given: chat tip tags past it are not shown */
	maxTipId: 0,
	paragraphIndex: 0,

	/** m_image: where Sub7ACF50 laid out the current tip's image */
	image: { kind: TIP_IMAGE.NONE, path: '', x: 0, y: 0, width: 0, height: 0, scale: 1, clipX: 0, clipY: 0 },

	loaded: false,

	/** The codepage titles and pages are read in (DB.userCharpage) */
	textCharset: null,

	/** Counts the client data the tips were read from: caches keyed to it */
	generation: 0,

	/** @type {Promise<boolean>|null} */
	_loading: null
};

/**
 * The Lua functions tipbox.lub calls. Each reads its arguments from the top
 * of the Lua stack, as the client's do: tipbox.lub calls AddPageEx with nine
 * arguments for a tip without effects, and the client reads the last eight,
 * so the id it reads is -1 and nothing is added.
 */
const luaFunctions = {
	AddTip(...args) {
		const [id, title, flag, bitmapName] = args.slice(-4);
		if (luaNumber(id) === 0) {
			return false;
		}
		const tipId = Math.trunc(luaNumber(id));
		TipBoxManager.maxTipId = Math.max(TipBoxManager.maxTipId, tipId);
		const entry = TipBoxManager.entry(tipId);
		entry.title = textString(title);
		entry.randomEligible = Math.trunc(luaNumber(flag)) === 1;
		entry.bitmapName = luaString(bitmapName);
		return true;
	},

	AddImgcoord(...args) {
		const [id, cell, scalePercent] = args.slice(-3).map(luaNumber);
		const entry = TipBoxManager.entry(Math.trunc(id));
		entry.imageCell = Math.trunc(cell);
		entry.imageScalePercent = Math.trunc(scalePercent);
		return true;
	},

	AddPageEx(...args) {
		const [id, kind, blink, fromX, fromY, toX, toY, duration] = args.slice(-8).map(luaNumber);
		if (Math.trunc(kind) !== -1 && Math.trunc(id) > 0) {
			TipBoxManager.entry(Math.trunc(id)).images.push({
				kind: Math.trunc(kind),
				blink: Math.trunc(blink),
				fromX: Math.trunc(fromX),
				fromY: Math.trunc(fromY),
				toX: Math.trunc(toX),
				toY: Math.trunc(toY),
				duration
			});
		}
		return true;
	},

	AddPage(...args) {
		const [id, text] = args.slice(-2);
		// AddParagraph: the file's "\\n" escapes are line breaks
		TipBoxManager.entry(Math.trunc(luaNumber(id))).paragraphs.push(textString(text).replace(/\\n/g, '\n'));
		return true;
	},

	AddIsTag(...args) {
		const [id, searchable] = args.slice(-2).map(luaNumber);
		TipBoxManager.entry(Math.trunc(id)).searchable = Math.trunc(searchable) !== 0;
		return true;
	}
};

/**
 * The entry for a tip id, made when missing (std::map::operator[])
 *
 * @param {number} id
 * @return {object}
 */
TipBoxManager.entry = function entry(id) {
	let tip = this.entries.get(id);
	if (!tip) {
		tip = newEntry();
		this.entries.set(id, tip);
	}
	return tip;
};

/**
 * GetTip: a missing tip is an empty one
 *
 * @param {number} id
 * @return {object}
 */
TipBoxManager.getTip = function getTip(id) {
	return this.entries.get(id) || newEntry();
};

function loadFile(path) {
	return new Promise((resolve, reject) => Client.loadFile(path, resolve, reject));
}

/**
 * CTipBoxMgr::RegisterLuaFunctions, once per client data: true when the tips
 * are loaded
 *
 * @param {object} [lua] - a wasmoon engine, the DB Lua VM by default
 * @param {{charset?: string}} [options] - the codepage of the tips' text
 * @return {Promise<boolean>}
 */
TipBoxManager.load = function load(lua, { charset = null } = {}) {
	if (!this._loading) {
		this.textCharset = charset;
		this._loading = this._run(lua).then(
			ok => (this.loaded = ok),
			error => {
				console.error('[TipBox] load error', error);
				return false;
			}
		);
	}
	return this._loading;
};

TipBoxManager._run = async function run(lua = dbLua) {
	if (!lua) {
		return false;
	}

	let name = null;
	let buffer = null;
	for (const path of TIPBOX_FILES) {
		buffer = await loadFile(path).catch(() => null);
		if (buffer) {
			name = path.split('/').pop();
			break;
		}
	}
	if (!buffer) {
		return false;
	}

	for (const fn of TIPBOX_FUNCTIONS) {
		lua.ctx[fn] = luaFunctions[fn];
	}
	lua.mountFile(name, buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : buffer);
	try {
		await lua.doFile(name);
		// main() returns true and a message, or false and what went wrong
		const message = lua.doStringSync(`
			local ok, message = main()
			if not ok then
				return tostring(message)
			end
			return nil
		`);
		if (message) {
			console.error('[TipBox] error found :' + luaString(message));
			return false;
		}
	} finally {
		lua.unmountFile(name);
		// the client ran tipbox.lub in a Lua state of its own
		lua.doStringSync(`tbl = nil main = nil iSupport = nil`);
		for (const fn of TIPBOX_FUNCTIONS) {
			lua.ctx[fn] = undefined;
		}
	}
	return this.entries.size > 0;
};

/**
 * Forget the tips, for another server's client data
 */
TipBoxManager.reset = function reset() {
	this.entries = new Map();
	this.results = [];
	this.currentTipId = 0;
	this.currentEntry = newEntry();
	this.maxTipId = 0;
	this.paragraphIndex = 0;
	this.image = { kind: TIP_IMAGE.NONE, path: '', x: 0, y: 0, width: 0, height: 0, scale: 1, clipX: 0, clipY: 0 };
	this.loaded = false;
	this.textCharset = null;
	this._loading = null;
	this.generation++;
};

/**
 * SelectTip: page 1 of that tip, its image laid out; an unknown id keeps the
 * tip shown
 *
 * @param {number} id
 * @param {function} [imageSize] - (path, kind) => {width, height} or null, for the layout
 */
TipBoxManager.selectTip = function selectTip(id, imageSize) {
	this.paragraphIndex = 0;
	const tip = this.entries.get(id);
	if (tip) {
		this.currentTipId = id;
		this.currentEntry = tip;
	}
	this.layoutImage(imageSize);
};

/**
 * SelectRandomTip: one of the tips below 1000 that may be drawn at random
 *
 * @param {function} [imageSize]
 * @param {function} [random] - Math.random
 * @return {object} the tip
 */
TipBoxManager.selectRandomTip = function selectRandomTip(imageSize, random = Math.random) {
	this.results = [];
	for (const [id, tip] of this.sortedEntries()) {
		if (id < 1000 && tip.randomEligible) {
			this.results.push(id);
		}
	}
	if (this.results.length) {
		this.selectTip(this.results[Math.floor(random() * this.results.length)], imageSize);
	}
	return this.currentEntry;
};

/**
 * Search: the tips that may be drawn at random whose title has the keyword,
 * case ignored, in id order. The part of the title after '#' counts.
 *
 * @param {string} keyword
 * @return {number[]}
 */
TipBoxManager.search = function search(keyword) {
	const upper = String(keyword).toUpperCase();
	this.results = [];
	for (const [id, tip] of this.sortedEntries()) {
		if (tip.randomEligible && tip.title.toUpperCase().includes(upper)) {
			this.results.push(id);
		}
	}
	return this.results;
};

/**
 * std::map order
 *
 * @return {Array}
 */
TipBoxManager.sortedEntries = function sortedEntries() {
	return [...this.entries].sort((a, b) => a[0] - b[0]);
};

TipBoxManager.isLastPage = function isLastPage() {
	return this.paragraphIndex === this.currentEntry.paragraphs.length - 1;
};

TipBoxManager.hasImages = function hasImages() {
	return this.currentEntry.images.length > 0;
};

TipBoxManager.hasSearchResults = function hasSearchResults() {
	return this.results.length > 0;
};

/**
 * A title up to its '#' (TrimAt)
 *
 * @param {string} title
 * @return {string}
 */
export function trimTitle(title) {
	const at = title.indexOf('#');
	return at === -1 ? title : title.slice(0, at);
}

/**
 * Sub7ACF50: the image centred in cell 1-9 of a 3x3 grid over the image
 * area, scaled by imageScalePercent. An interface bitmap is clipped at the
 * area's left and top; a sprite is moved back inside its right and bottom.
 *
 * @param {function} [imageSize] - (path, kind) => {width, height} or null
 */
TipBoxManager.layoutImage = function layoutImage(imageSize) {
	const tip = this.currentEntry;
	const image = this.image;
	image.clipX = 0;
	image.clipY = 0;
	if (!tip.bitmapName) {
		image.kind = TIP_IMAGE.NONE;
		return;
	}

	const cell = tip.imageCell - 1;
	const cellWidth = IMAGE_AREA.width / 3;
	const cellHeight = IMAGE_AREA.height / 3;
	const row = Math.trunc(cell / 3);
	const column = cell % 3;
	const scale = tip.imageScalePercent * 0.01;
	let x = column * cellWidth + cellWidth * 0.5;
	let y = IMAGE_AREA.top + cellHeight * 0.5 + row * cellHeight;

	if (tip.bitmapName.includes(TextEncoding.decode(INTERFACE_FOLDER) + '\\')) {
		const path = tip.bitmapName + '.bmp';
		const size = imageSize && imageSize(path, TIP_IMAGE.BITMAP);
		image.path = path;
		if (!size) {
			return;
		}
		x -= size.width * 0.5 * scale;
		y -= size.height * 0.5 * scale;
		if (x < 1) {
			image.clipX = Math.trunc(1 - x);
			x = 1;
		}
		if (y < IMAGE_AREA.top) {
			image.clipY = Math.trunc(IMAGE_AREA.top - y);
			y = IMAGE_AREA.top;
		}
		image.kind = TIP_IMAGE.BITMAP;
		image.width = size.width * scale;
		image.height = size.height * scale;
	} else {
		const path = 'sprite\\' + tip.bitmapName;
		const size = imageSize && imageSize(path, TIP_IMAGE.SPRITE);
		image.path = path;
		if (!size) {
			return;
		}
		x -= size.width * 0.5 * scale;
		y -= size.height * 0.5 * scale;
		const right = size.width * scale + x;
		if (right > IMAGE_AREA.width) {
			x -= right - IMAGE_AREA.width;
		}
		const bottom = size.height * scale + y;
		if (bottom > IMAGE_AREA.height) {
			y -= bottom - IMAGE_AREA.height;
		}
		image.kind = TIP_IMAGE.SPRITE;
		image.width = size.width * scale;
		image.height = size.height * scale;
	}
	image.x = x;
	image.y = y;
	image.scale = scale;
};

export default TipBoxManager;
