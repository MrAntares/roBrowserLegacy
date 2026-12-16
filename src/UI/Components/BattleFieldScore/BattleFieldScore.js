/**
 * UI/Components/BattleFieldScore/BattleFieldScore.js
 *
 * The battleground score, as CRenderer::DrawBattleFieldIcon draws it over the scene:
 * - the lion (effect\사자(A).bmp) in (W-280, 26)-(W-232, 74) and the eagle (effect\독수리(B).bmp) in
 *   (W-280, 84)-(W-232, 132), stretched from 36x36 to 48x48, at alpha 0xCD;
 * - each team's score in RankFont digits, centred on y 50 and 108. With a score over 9 on either side both
 *   are laid out two digits wide (ones at W-175, tens at W-207); otherwise the one digit is at W-207.
 *
 * Drawn only on a battlefield map (CSession::GetBattleFieldMode) once the server has sent a score.
 * Placed from the right edge, so it follows the window's width as the client's does.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Client from 'Core/Client.js';
import Sprite from 'Loaders/Sprite.js';
import Action from 'Loaders/Action.js';
import EntityOverlay from 'Renderer/Entity/EntityOverlay.js';

/** effect\사자(A).bmp, effect\독수리(B).bmp */
const LION = 'data/texture/effect/\xbb\xe7\xc0\xda(a).bmp';
const EAGLE = 'data/texture/effect/\xb5\xb6\xbc\xf6\xb8\xae(b).bmp';
/** 이팩트\RankFont */
const RANK_FONT = 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/rankfont';

/** Icon rectangles, from the right edge: right = W - 232, 48 wide */
const ICON_RIGHT = 232;
const ICON_SIZE = 48;
const ICON_TOP = [26, 84];
/** Digit centres */
const DIGIT_Y = [50, 108];
const ONES_FROM_RIGHT = 175; // W - 150 - 25
const DIGIT_STEP = 32;
const SINGLE_FROM_RIGHT = 207; // W - 150 - 25 - 32

let _root = null;
let _digits = null; // [{ canvas, width, height }] for 0-9
let _scores = null; // [team A, team B], null when not shown

/**
 * CActRes::ReCalcClipXY: a layer at (0, 0) puts the image's top left at minus half its size, rounded up
 *
 * @param {number} extent
 * @return {number}
 */
function half(extent) {
	return Math.trunc(extent / 2) + (extent % 2);
}

/**
 * Digits as canvases, from RankFont's actions 0-9 (one layer each)
 *
 * @param {ArrayBuffer} sprData
 * @param {ArrayBuffer} actData
 */
function buildDigits(sprData, actData) {
	const spr = new Sprite(sprData);
	const act = new Action(actData);
	const out = [];

	for (let i = 0; i < 10; ++i) {
		const layer = act.actions[i]?.animations[0]?.layers[0];
		const canvas = spr.getCanvasFromFrame(layer ? layer.index : i);
		out.push({ canvas, width: canvas.width, height: canvas.height });
	}

	return out;
}

/**
 * Create the elements and load the images, once
 */
function create() {
	if (_root) {
		return;
	}

	_root = document.createElement('div');
	_root.className = 'battlefield-score';
	Object.assign(_root.style, { position: 'absolute', top: '0px', right: '0px', pointerEvents: 'none' });

	[LION, EAGLE].forEach((path, team) => {
		const img = document.createElement('img');
		img.className = 'icon';
		Object.assign(img.style, {
			position: 'absolute',
			top: ICON_TOP[team] + 'px',
			right: ICON_RIGHT + 'px',
			width: ICON_SIZE + 'px',
			height: ICON_SIZE + 'px',
			opacity: String(0xcd / 255),
			imageRendering: 'pixelated'
		});
		Client.loadFile(path, url => {
			img.src = url;
		});
		_root.appendChild(img);
	});

	Client.getFiles([RANK_FONT + '.spr', RANK_FONT + '.act'], (spr, act) => {
		try {
			_digits = buildDigits(spr, act);
		} catch (e) {
			console.error('BattleFieldScore: ' + e.message);
			return;
		}
		draw();
	});
}

/**
 * Lay the digits out for the current scores
 */
function draw() {
	if (!_root) {
		return;
	}

	_root.querySelectorAll('canvas').forEach(canvas => canvas.remove());
	if (!_scores || !_digits) {
		return;
	}

	const wide = _scores[0] > 9 || _scores[1] > 9;

	_scores.forEach((value, team) => {
		let score = Math.max(0, value);
		const count = score > 9 ? 2 : 1;

		for (let i = 0; i < count; ++i) {
			const digit = _digits[score % 10];
			score = Math.trunc(score / 10);

			// The client draws a centre x of W - fromRight; the image's left is that minus half its width
			const fromRight = wide ? ONES_FROM_RIGHT + i * DIGIT_STEP : SINGLE_FROM_RIGHT;
			const canvas = document.createElement('canvas');
			canvas.width = digit.width;
			canvas.height = digit.height;
			canvas.getContext('2d').drawImage(digit.canvas, 0, 0);
			Object.assign(canvas.style, {
				position: 'absolute',
				top: DIGIT_Y[team] - half(digit.height) + 'px',
				right: fromRight + half(digit.width) - digit.width + 'px'
			});
			_root.appendChild(canvas);
		}
	});
}

/**
 * ZC_BATTLEFIELD_NOTIFY_POINT
 *
 * @param {number} scoreA
 * @param {number} scoreB
 * @param {boolean} battleField the map is a battlefield
 */
function set(scoreA, scoreB, battleField) {
	// The client keeps the score whatever the map and draws it only on a battlefield
	_scores = scoreA < 0 || scoreB < 0 ? null : [scoreA, scoreB];
	if (!battleField || !_scores) {
		if (_root) {
			_root.remove();
		}
		return;
	}

	create();
	EntityOverlay.append(_root);
	draw();
}

/**
 * Forget the score (new map, logout)
 */
function clear() {
	_scores = null;
	if (_root) {
		_root.remove();
		draw();
	}
}

/**
 * Export
 */
export default {
	set,
	clear,
	/** For tests */
	_half: half
};
