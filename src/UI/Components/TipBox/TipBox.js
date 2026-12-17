/**
 * UI/Components/TipBox/TipBox.js
 *
 * The tip box (UITipboxWnd, WID_TIPBOXWND): the tip's picture on the left,
 * its title and pages on the right, a search over the tip titles, and
 * "show at start-up". It opens with Alt + D, /tip, the menu's tip box
 * button, a <TIPBOX> link, the server's ZC_UI_OPEN (TIPBOX_UI), and on the
 * first map when "show at start-up" is ticked. DB/TipBox/TipBoxManager
 * holds the tips, as the client's CTipBoxMgr.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import Preferences from 'Core/Preferences.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import TipBoxManager, { TIP_IMAGE, DOT_TRAIL, trimTitle } from 'DB/TipBox/TipBoxManager.js';
import { createTipTag, tipTagTitle, TIP_TAG_COLOR } from 'DB/TipBox/TipTag.js';
import { markupToHtml, LINK_CSS } from 'UI/GUI/TextMarkup.js';
import { onLinkClick } from 'UI/GUI/TextLinks.js';
import 'UI/Elements/Elements.js';
import htmlText from './TipBox.html?raw';
import cssText from './TipBox.css?raw';

/**
 * Client message ids (MSGSTRINGID.h)
 */
const MSI = {
	TIPBOX: [3238, 'Tip Box'],
	ENTER_THE_SEARCH_WORD: [3253, 'Please enter a search word.'],
	TIPBOX_START_OPEN: [3939, 'Open the Tip Box at start-up'],
	BOOK_CLOSE: [1299, 'Close'],
	TIPTAG_FOCUS_WARNING: [4194, 'Please select a chat window to insert the tip tag.']
};

function msg([id, defaultText]) {
	return DB.getMessage(id, defaultText);
}

const WIDTH = 480;
const HEIGHT = 365;

/** WrapPlainText's width for the title: 30 characters */
const TITLE_WRAP = 30;

const TipBox = new GUIComponent('TipBox', cssText + LINK_CSS);

TipBox.render = () => htmlText;

/**
 * g_window315Enabled: the client shows the tip box on the first map unless
 * this was unticked (SHOWTIPSATSTARTUP, 1 when never saved)
 */
const _preferences = Preferences.get('TipBox', { showAtStartup: true }, 1.0);

/** The first map has been entered (CGameMode's s_window315Checked) */
let _startupChecked = false;

/** Interface bitmaps already loaded: path -> {uri, width, height} or null */
const _bitmaps = new Map();
/** The client data _bitmaps came from (TipBoxManager.generation) */
let _bitmapsGeneration = 0;

/**
 * A bitmap from the GRF, as a data URI and its size
 *
 * @param {string} path - under data/
 * @return {Promise<{uri: string, width: number, height: number}|null>}
 */
function loadBitmap(path) {
	if (_bitmapsGeneration !== TipBoxManager.generation) {
		_bitmaps.clear();
		_bitmapsGeneration = TipBoxManager.generation;
	}
	if (_bitmaps.has(path)) {
		return Promise.resolve(_bitmaps.get(path));
	}
	return new Promise(resolve => {
		const done = value => {
			_bitmaps.set(path, value);
			resolve(value);
		};
		Client.loadFile(
			path,
			uri => {
				if (typeof uri !== 'string') {
					done(null);
					return;
				}
				const image = new Image();
				image.onload = () => done({ uri, width: image.width, height: image.height });
				image.onerror = () => done(null);
				image.src = uri;
			},
			() => done(null)
		);
	});
}

/** A bitmap under the interface folder */
function loadInterface(path) {
	return loadBitmap(DB.INTERFACE_PATH + path);
}

/** A tip's bitmap: its name is under texture\, from 유저인터페이스\ on */
function textureFile(name) {
	return 'data/texture/' + name.replace(/\\/g, '/');
}

/** An element's picture */
function paint(element, path) {
	loadInterface(path).then(bitmap => {
		element.style.backgroundImage = bitmap ? `url(${bitmap.uri})` : '';
	});
}

/**
 * The page and tip state the window draws
 */
let _root = null;
let _searching = false;
let _previousEnabled = false;
let _nextEnabled = false;
let _tagEnabled = false;
let _tagState = 'normal';
let _selectedResult = -1;
let _frame = 0;

/** m_animations and m_dots */
let _animations = [];
let _dots = [];
let _buildTime = 0;
let _frameTime = 0;

TipBox.init = function init() {
	_root = this.getRoot();
	const q = selector => _root.querySelector(selector);

	this.draggable(q('.titlebar'));
	q('.titlebar .title').textContent = msg(MSI.TIPBOX);
	q('.titlebar .close').addEventListener('click', () => this.close());
	q('.close-button span').textContent = msg(MSI.BOOK_CLOSE);
	q('.close-button').addEventListener('click', () => this.close());

	const search = q('.search');
	search.placeholder = msg(MSI.ENTER_THE_SEARCH_WORD);
	// Enter is the window's default command, ID_FIND
	search.addEventListener('keydown', event => {
		event.stopPropagation();
		// an input method's Enter confirms its word, it does not search
		if (event.isComposing || event.keyCode === 229) {
			return;
		}
		if (event.key === 'Enter') {
			event.preventDefault();
			this.find();
		} else if (event.key === 'Escape') {
			search.blur();
		}
	});
	q('.find').addEventListener('click', () => this.find());

	// The page arrows are native buttons: Enter and Space press them (the chat
	// leaves a focused button its Enter, and stopping propagation keeps them
	// from advancing an open NPC dialog), while other keys, Alt among them, go
	// on to the hotkeys
	for (const [selector, action] of [
		['.arrow.prev', () => this.previousPage()],
		['.arrow.next', () => this.nextPage()]
	]) {
		const arrow = q(selector);
		arrow.addEventListener('click', action);
		arrow.addEventListener('keydown', event => {
			if (event.key === 'Enter' || event.key === ' ') {
				event.stopPropagation();
			}
		});
	}

	const tag = q('.tag');
	tag.addEventListener('mouseenter', () => setTagState('mouseon'));
	tag.addEventListener('mouseleave', () => setTagState('normal'));
	tag.addEventListener('mousedown', event => {
		// a button: the chat line keeps the focus, the window only comes to the front
		event.preventDefault();
		event.stopPropagation();
		this.focus();
		if (_tagEnabled) {
			setTagState('pressed');
		}
	});
	tag.addEventListener('mouseup', () => setTagState('mouseon'));
	tag.addEventListener('click', () => this.catchTipTag());

	q('.startup .label').textContent = msg(MSI.TIPBOX_START_OPEN);
	q('.startup').addEventListener('click', () => {
		_preferences.showAtStartup = !_preferences.showAtStartup;
		_preferences.save();
		drawStartup();
	});

	const results = q('.results');
	results.addEventListener('mousedown', event => {
		const row = event.target.closest('.row');
		_selectedResult = row ? Number(row.dataset.index) : -1;
		drawResultSelection();
	});
	results.addEventListener('dblclick', event => {
		const row = event.target.closest('.row');
		if (row) {
			this.openResult(Number(row.dataset.id));
		}
	});

	q('.viewer').addEventListener('click', onLinkClick);
};

/** A chat line takes three tags at most (UIChatEditCtrl::InsertItemTag) */
const MAX_TAGS = 3;

/**
 * The element that has the focus, inside shadow roots
 *
 * @return {Element|null}
 */
function focusedElement() {
	let element = document.activeElement;
	while (element && element.shadowRoot && element.shadowRoot.activeElement) {
		element = element.shadowRoot.activeElement;
	}
	return element;
}

/**
 * ID_CATCH_TIP_TAG: the tip as a tag at the end of the chat or whisper line
 * being written; with no line being written, a warning in the chat
 */
TipBox.catchTipTag = function catchTipTag() {
	if (!_tagEnabled) {
		return;
	}
	const focused = focusedElement();
	const editing =
		focused && (focused.isContentEditable || focused.tagName === 'INPUT' || focused.tagName === 'TEXTAREA');
	if (!editing) {
		const ChatBox = UIManager.getComponent('ChatBox');
		ChatBox.addText(msg(MSI.TIPTAG_FOCUS_WARNING), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
		return;
	}
	if (!focused.matches('.input-chatbox, .input-whisper')) {
		return;
	}

	const tags = [...focused.querySelectorAll('span.item-link')];
	const id = TipBoxManager.currentTipId;
	const tip = tipTagTitle(id);
	if (tags.length >= MAX_TAGS || !tip) {
		return;
	}
	const link = createTipTag(id);
	const span = document.createElement('span');
	span.className = 'item-link';
	span.dataset.item = link;
	span.style.color = TIP_TAG_COLOR;
	span.textContent = `<${tip.label}>`;
	focused.appendChild(span);
	window.getSelection().collapse(focused, focused.childNodes.length);
	focused.focus();
};

/**
 * The tips, read once per client data, their text in the player's codepage
 *
 * @return {Promise<boolean>}
 */
function loadTips() {
	return TipBoxManager.load(undefined, { charset: DB.userCharpage || null });
}

/**
 * UIWindowMgr::MakeWindow(WID_TIPBOXWND): made centred on a 640 wide
 * screen, 120px across, at 120/480 of the height, with a random tip
 * (OnCreate). Once made, only shown.
 *
 * @return {Promise<boolean>} whether there is a tip box
 */
TipBox.ensure = async function ensure() {
	if (!(await loadTips())) {
		return false;
	}
	if (!this.__active) {
		this.append();
		const width = Renderer.width || window.innerWidth;
		const height = Renderer.height || window.innerHeight;
		this._host.style.left = `${Math.trunc((width - 640) / 2) + 120}px`;
		this._host.style.top = `${Math.trunc((height * 120) / 480)}px`;
		// kept on a screen too small for that place, as append keeps the others
		this._fixPositionOverflow();
		this.create();
	}
	return true;
};

/**
 * UITipboxWnd::OnCreate's state: a random tip, page buttons set for it
 */
TipBox.create = function create() {
	_root.querySelector('.search').value = '';
	TipBoxManager.selectRandomTip();
	this.refreshTip();
	setPageButtons(false, !TipBoxManager.isLastPage());
	drawStartup();
};

/**
 * CloseWindow(WID_TIPBOXWND)
 */
TipBox.close = function close() {
	this.remove();
};

TipBox.onRemove = function onRemove() {
	cancelAnimationFrame(_frame);
	_frame = 0;
};

/**
 * HK_TIPBOX (Alt + D), /tip, the menu button: close it, or open it
 */
TipBox.toggle = function toggle() {
	if (this.__active) {
		this.close();
	} else {
		this.ensure();
	}
};

TipBox.onShortCut = function onShortCut(key) {
	if (key.cmd === 'TOGGLE') {
		this.toggle();
	}
};

/**
 * UITipboxWnd::ShowTip: opened on that tip (a <TIPBOX> link, ZC_UI_OPEN
 * TIPBOX_UI), brought to the front
 *
 * @param {number} id
 */
TipBox.showTip = async function showTip(id) {
	if (!(await this.ensure())) {
		return;
	}
	TipBoxManager.selectTip(id);
	this.refreshPageButtons();
	this.focus();
};

/**
 * CGameMode::OnInit, on each map: the tips read, and on the first map the
 * tip box when "show at start-up" is ticked
 */
TipBox.onFirstMap = function onFirstMap() {
	// The client reads its tips at start-up, and tip tags in the chat need
	// them: read them on every map, as another server's data may have
	// replaced them (loaded once per client data)
	loadTips();
	if (_startupChecked) {
		return;
	}
	_startupChecked = true;
	if (_preferences.showAtStartup) {
		this.ensure();
	}
};

/**
 * ID_REFRESH_TIP: back to page 1, then RefreshTip
 */
TipBox.refreshPageButtons = function refreshPageButtons() {
	setPageButtons(false, !TipBoxManager.isLastPage());
	this.refreshTip();
};

/**
 * ID_NEXT
 */
TipBox.nextPage = function nextPage() {
	if (!_nextEnabled) {
		return;
	}
	TipBoxManager.paragraphIndex = Math.max(0, TipBoxManager.paragraphIndex) + 1;
	setPageButtons(true, !TipBoxManager.isLastPage());
	this.refreshTip();
};

/**
 * ID_PREV
 */
TipBox.previousPage = function previousPage() {
	if (!_previousEnabled) {
		return;
	}
	const page = Math.max(0, TipBoxManager.paragraphIndex);
	TipBoxManager.paragraphIndex = page - 1;
	setPageButtons(page !== 1, true);
	this.refreshTip();
};

/**
 * ID_FIND: the titles that have the search word, in place of the page; the
 * word is cleared
 */
TipBox.find = function find() {
	const search = _root.querySelector('.search');
	const keyword = search.value;
	if (!keyword) {
		return;
	}
	_searching = true;
	search.value = '';
	_root.querySelector('.viewer .text').textContent = '';
	_root.querySelector('.tip-title.first').textContent = '';
	_root.querySelector('.tip-title.second').textContent = '';
	_root.querySelector('.page .current').textContent = '';
	_root.querySelector('.page .total').textContent = '';
	setPageButtons(false, false);
	setTagEnabled(false);
	_animations = [];
	_dots = [];

	const results = _root.querySelector('.results');
	results.textContent = '';
	_selectedResult = -1;
	TipBoxManager.search(keyword).forEach(id => {
		const title = trimTitle(TipBoxManager.getTip(id).title);
		if (title) {
			const row = document.createElement('div');
			row.className = 'row';
			row.dataset.index = String(results.children.length);
			row.dataset.id = String(id);
			row.textContent = title;
			results.appendChild(row);
		}
	});
	results.scrollTop = 0;
	results.style.display = 'block';
	drawPicture();
	drawEffects();
};

/**
 * ID_OK: a search result, double-clicked
 *
 * @param {number} id
 */
TipBox.openResult = function openResult(id) {
	TipBoxManager.selectTip(id);
	this.refreshPageButtons();
};

/**
 * UITipboxWnd::RefreshTip, then OnProcess's refresh: the page number, the
 * title on one or two lines (the page below it), the page's lines, the
 * effects started again
 */
TipBox.refreshTip = function refreshTip() {
	if (!_root) {
		return;
	}
	_searching = false;
	_root.querySelector('.results').style.display = 'none';

	const tip = TipBoxManager.currentEntry;
	const index = Math.max(0, TipBoxManager.paragraphIndex);
	_root.querySelector('.page .current').textContent = String(index + 1);
	_root.querySelector('.page .total').textContent = '/' + tip.paragraphs.length;

	setTagEnabled(tip.searchable);

	const lines = wrapPlainText(trimTitle(tip.title), TITLE_WRAP);
	const first = _root.querySelector('.tip-title.first');
	const second = _root.querySelector('.tip-title.second');
	first.textContent = lines[0] || '';
	second.textContent = lines.length > 1 ? lines[1] : '';

	const viewer = _root.querySelector('.viewer');
	if (lines.length > 1) {
		viewer.style.top = '90px';
		viewer.style.height = '225px';
	} else {
		viewer.style.top = '70px';
		viewer.style.height = '245px';
	}

	if (lines.length) {
		const text = viewer.querySelector('.text');
		text.textContent = '';
		// a line for each line break: the viewer wraps them at its width
		for (const line of String(tip.paragraphs[index] || '').split('\n')) {
			const div = document.createElement('div');
			div.className = 'line';
			div.innerHTML = markupToHtml(line);
			text.appendChild(div);
		}
		viewer.scrollTop = 0;
	}

	buildAnimations();
	loadPicture();
};

/**
 * WrapPlainText, for a title: a line after `width` characters, broken after
 * the last spaces before that when there are some
 *
 * @param {string} text
 * @param {number} width
 * @return {string[]}
 */
export function wrapPlainText(text, width) {
	const lines = [];
	let start = 0;
	let breakAt = 0;
	let limit = width;
	let i = 0;
	while (i < text.length) {
		i++;
		while (text[i] === ' ') {
			i++;
			breakAt = i;
		}
		if (i >= limit) {
			if (breakAt > start) {
				lines.push(text.slice(start, breakAt));
				start = breakAt;
			} else {
				lines.push(text.slice(start, i));
				start = i;
			}
			limit = start + width;
		}
	}
	if (start < i) {
		lines.push(text.slice(start, i));
	}
	return lines;
}

/**
 * Sub7ACF50 needs the picture's size: load it, then lay it out and draw it
 */
function loadPicture() {
	const tip = TipBoxManager.currentEntry;
	if (!tip.bitmapName) {
		TipBoxManager.layoutImage();
		drawPicture();
		return;
	}
	const name = tip.bitmapName;
	const sizes = new Map();
	TipBoxManager.layoutImage((path, kind) => {
		sizes.set(path, kind);
		return null;
	});
	const [[path, kind]] = sizes;
	if (kind !== TIP_IMAGE.BITMAP) {
		// tipbox.lub names no sprites; a sprite is drawn as no picture
		TipBoxManager.image.kind = TIP_IMAGE.NONE;
		drawPicture();
		return;
	}
	loadBitmap(textureFile(path)).then(bitmap => {
		if (TipBoxManager.currentEntry.bitmapName !== name) {
			return;
		}
		TipBoxManager.layoutImage(() => bitmap && { width: bitmap.width, height: bitmap.height });
		drawPicture(bitmap);
	});
}

/**
 * UITipboxWnd::Paint's picture: the search's state while it shows, else the
 * tip's bitmap (as it is at (1, 17) when centred at 100%, else scaled), else
 * img_noImage
 *
 * @param {object} [bitmap]
 */
function drawPicture(bitmap) {
	const picture = _root.querySelector('.picture');
	picture.textContent = '';

	const place = (uri, x, y) => {
		const img = document.createElement('img');
		img.src = uri;
		img.style.left = `${x}px`;
		img.style.top = `${y}px`;
		picture.appendChild(img);
		return img;
	};

	if (_searching) {
		loadInterface(
			TipBoxManager.hasSearchResults() ? 'tipbox/img_loading.bmp' : 'tipbox/img_NoSearchResults.bmp'
		).then(state => state && _searching && place(state.uri, 1, 17));
		return;
	}

	const tip = TipBoxManager.currentEntry;
	const image = TipBoxManager.image;
	if (image.kind === TIP_IMAGE.BITMAP) {
		if (!bitmap) {
			return;
		}
		if (tip.imageCell === 5 && tip.imageScalePercent === 100) {
			place(bitmap.uri, 1, 17);
			return;
		}
		// DrawScaledSurface: the part past clipX, clipY of the scaled bitmap
		const clip = document.createElement('div');
		clip.className = 'clip';
		clip.style.left = `${Math.trunc(image.x)}px`;
		clip.style.top = `${Math.trunc(image.y)}px`;
		clip.style.width = `${Math.trunc(image.width)}px`;
		clip.style.height = `${Math.trunc(image.height)}px`;
		const img = document.createElement('img');
		img.src = bitmap.uri;
		img.style.left = `${-image.clipX}px`;
		img.style.top = `${-image.clipY}px`;
		img.style.width = `${image.width}px`;
		img.style.height = `${image.height}px`;
		clip.appendChild(img);
		picture.appendChild(clip);
		return;
	}
	if (image.kind === TIP_IMAGE.NONE) {
		loadInterface('tipbox/img_noImage.bmp').then(
			none => none && TipBoxManager.image.kind === TIP_IMAGE.NONE && !_searching && place(none.uri, 1, 17)
		);
	}
}

/**
 * BuildAnimations: each effect from its start, a dot trail as its dots
 * (duration of them, 5 by default) along its line
 */
function buildAnimations() {
	_animations = [];
	_dots = [];
	const now = performance.now();
	for (const image of TipBoxManager.currentEntry.images) {
		if (image.kind === DOT_TRAIL) {
			const dx = image.toX - image.fromX;
			const dy = image.toY - image.fromY;
			const count = image.duration !== 0 ? Math.trunc(image.duration) : 5;
			for (let step = 0; step < count; ++step) {
				_dots.push({
					x: (step * dx) / count + image.fromX,
					y: (step * dy) / count + image.fromY,
					visible: false
				});
			}
		} else {
			_animations.push({
				kind: image.kind,
				x: image.fromX,
				y: image.fromY,
				moveStart: now,
				blink: image.blink,
				blinkStart: now,
				fromX: image.fromX,
				fromY: image.fromY,
				toX: image.toX,
				toY: image.toY,
				duration: image.duration,
				visible: true
			});
		}
	}
	_buildTime = now;
	_frameTime = now;
	cancelAnimationFrame(_frame);
	_frame = 0;
	drawEffects();
	if (_animations.length || _dots.length) {
		_frame = requestAnimationFrame(processEffects);
	}
}

/**
 * OnProcess: AdvanceDots, UpdateBlinkingAnimations,
 * UpdateMovingAnimations, each frame
 */
function processEffects() {
	const now = performance.now();

	// a dot more each 300ms; when all are shown, none
	if (_frameTime - _buildTime >= 300) {
		_buildTime = now;
		for (let i = 0; i < _dots.length; ++i) {
			if (!_dots[i].visible) {
				_dots[i].visible = true;
				break;
			}
			if (i === _dots.length - 1) {
				_dots.forEach(dot => (dot.visible = false));
			}
		}
	}

	for (const animation of _animations) {
		// shown from 500ms to 1000ms of each second
		if (animation.blink !== 0 && _frameTime - animation.blinkStart >= 500) {
			animation.visible = true;
			if (_frameTime - animation.blinkStart >= 1000) {
				animation.visible = false;
				animation.blinkStart = _frameTime;
			}
		}
		// from its start to its end in duration seconds, then again
		if (animation.fromX !== animation.toX || animation.fromY !== animation.toY) {
			const step = (now - _frameTime) * 0.001;
			if (_frameTime - animation.moveStart >= animation.duration * 1000) {
				animation.x = animation.fromX;
				animation.y = animation.fromY;
				animation.moveStart = _frameTime;
			} else {
				animation.x += ((animation.toX - animation.fromX) * step) / animation.duration;
				animation.y += ((animation.toY - animation.fromY) * step) / animation.duration;
			}
		}
	}
	_frameTime = now;

	drawEffects();
	_frame = requestAnimationFrame(processEffects);
}

/**
 * PaintAnimations: ico_effect<kind> for each effect shown, ico_effect6 for
 * each dot shown
 */
function drawEffects() {
	const effects = _root.querySelector('.effects');
	const wanted = [];
	for (const animation of _animations) {
		if (animation.visible) {
			wanted.push([`tipbox/ico_effect${animation.kind}.bmp`, animation.x, animation.y]);
		}
	}
	for (const dot of _dots) {
		if (dot.visible) {
			wanted.push(['tipbox/ico_effect6.bmp', dot.x, dot.y]);
		}
	}

	while (effects.children.length > wanted.length) {
		effects.lastChild.remove();
	}
	wanted.forEach(([path, x, y], i) => {
		let img = effects.children[i];
		if (!img) {
			img = document.createElement('img');
			effects.appendChild(img);
		}
		img.style.left = `${Math.trunc(x)}px`;
		img.style.top = `${Math.trunc(y)}px`;
		const bitmap = _bitmaps.get(DB.INTERFACE_PATH + path);
		if (bitmap) {
			if (img.dataset.path !== path) {
				img.dataset.path = path;
				img.src = bitmap.uri;
			}
		} else if (bitmap === undefined) {
			loadInterface(path);
		}
	});
}

/**
 * SetPageButtonEnabled: bt_arrow*_on, or bt_arrow*_off when disabled
 */
function setPageButtons(previous, next) {
	_previousEnabled = previous;
	_nextEnabled = next;
	const prev = _root.querySelector('.arrow.prev');
	const following = _root.querySelector('.arrow.next');
	prev.setAttribute('aria-disabled', String(!previous));
	following.setAttribute('aria-disabled', String(!next));
	paint(prev, `tipbox/bt_arrowL_${previous ? 'on' : 'off'}.bmp`);
	paint(following, `tipbox/bt_arrowR_${next ? 'on' : 'off'}.bmp`);
}

/**
 * The tip tag button: enabled for a tip that can be tagged
 */
function setTagEnabled(enabled) {
	_tagEnabled = !!enabled;
	setTagState('normal');
}

function setTagState(state) {
	_tagState = state;
	paint(_root.querySelector('.tag'), `tipbox/bt_tagcatch_${_tagEnabled ? _tagState : 'disabled'}.bmp`);
}

function drawStartup() {
	paint(
		_root.querySelector('.startup .box'),
		`tipbox/${_preferences.showAtStartup ? 'checkBox_check' : 'checkBox'}.bmp`
	);
}

function drawResultSelection() {
	_root.querySelectorAll('.results .row').forEach(row => {
		row.classList.toggle('selected', Number(row.dataset.index) === _selectedResult);
	});
}

TipBox.WIDTH = WIDTH;
TipBox.HEIGHT = HEIGHT;

export default UIManager.addComponent(TipBox);
