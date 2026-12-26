/**
 * UI/Components/SlotMachine/SlotMachine.js
 *
 * SlotMachine window
 * Used to catch pet
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import GUIComponent from 'UI/GUIComponent.js';
import UIManager from 'UI/UIManager.js';
import Client from 'Core/Client.js';
import Renderer from 'Renderer/Renderer.js';
import Entity from 'Renderer/Entity/Entity.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import htmlText from './SlotMachine.html?raw';
import cssText from './SlotMachine.css?raw';
import SlotMachineState, { TICKS_PER_SECOND } from './SlotMachineState.js';

/**
 * Create SlotMachine UI
 */
const SlotMachine = new GUIComponent('SlotMachine', cssText);

SlotMachine.render = () => htmlText;

/**
 * The window: 196 x 256, centred on the screen. Paint draws the sprite from the window's centre;
 * measured against Ragexe, its frames land 18px lower than roBrowser's sprite origin there
 */
const WIDTH = 196;
const HEIGHT = 256;
const ORIGIN_X = WIDTH / 2;
const ORIGIN_Y = HEIGHT / 2 + 18;

/**
 * @var {Sprite,Action} objects
 */
SlotMachine._sprite = null;
SlotMachine._action = null;

/**
 * @var {CanvasRenderingContext2D}
 */
SlotMachine._ctx = null;

/**
 * @var {SlotMachineState} the client's animation state
 */
SlotMachine._state = new SlotMachineState();

/**
 * @var {number} when the window opened, and the client frames stepped since
 */
let _openTime = 0;
let _steps = 0;

/**
 * @var {Entity}
 */
const _entity = new Entity();

/**
 * Initialize UI
 */
SlotMachine.init = function init() {
	const root = this.getRoot();
	const canvas = root.querySelector('canvas');
	SlotMachine._ctx = canvas.getContext('2d');
	this._host.style.zIndex = '500';

	Client.loadFiles(['data/sprite/slotmachine.spr', 'data/sprite/slotmachine.act'], (spr, act) => {
		SlotMachine._sprite = spr;
		SlotMachine._action = act;
		if (this._host.parentNode) {
			Renderer.render(rendering, 'SlotMachine.render');
		}
	});

	// A click anywhere, once, starts the reels and sends the capture request
	canvas.addEventListener('mousedown', event => {
		event.stopImmediatePropagation();
		event.preventDefault();
		if (SlotMachine._state.shoot()) {
			SlotMachine.onTry();
		}
	});
};

/**
 * Once append to body
 */
SlotMachine.onAppend = function onAppend() {
	SlotMachine._state = new SlotMachineState();
	_openTime = Renderer.tick;
	_steps = 0;
	this._host.style.top = `${Math.floor(Renderer.height / 2) - HEIGHT / 2}px`;
	this._host.style.left = `${Math.floor(Renderer.width / 2) - WIDTH / 2}px`;

	if (SlotMachine._sprite && SlotMachine._action) {
		Renderer.render(rendering, 'SlotMachine.render');
	}
};

/**
 * Once removed from body
 */
SlotMachine.onRemove = function onRemove() {
	Renderer.stop(rendering);
};

/**
 * ZC_TRYCAPTURE_MONSTER
 *
 * @param {number} result - 0 failed
 */
SlotMachine.setResult = function setResult(result) {
	SlotMachine._state.setResult(result);
};

/**
 * Rendering: the client frames due since the window opened, at the client's 60 a second, then
 * the last one drawn
 */
const rendering = (() => {
	const position = new Uint16Array([0, 0]);
	const frameCount = action => SlotMachine._action.actions[action].animations.length;
	let shown = [0, 0];
	const draw = (action, frame) => {
		shown = [action, frame];
	};

	return () => {
		const due = Math.floor(((Renderer.tick - _openTime) * TICKS_PER_SECOND) / 1000);
		// a tab in the background doesn't run the reels for minutes on its return
		if (due - _steps > TICKS_PER_SECOND) {
			_steps = due - TICKS_PER_SECOND;
		}
		while (_steps < due) {
			_steps++;
			if (!SlotMachine._state.step(draw, frameCount, _openTime + (_steps * 1000) / TICKS_PER_SECOND)) {
				Renderer.stop(rendering);
				SlotMachine.remove();
				return;
			}
		}

		const action = SlotMachine._action.actions[shown[0]];
		const animation = action.animations[Math.min(shown[1], action.animations.length - 1)];
		SpriteRenderer.bind2DContext(SlotMachine._ctx, ORIGIN_X, ORIGIN_Y);
		SlotMachine._ctx.clearRect(0, 0, WIDTH, HEIGHT);

		for (let i = 0, count = animation.layers.length; i < count; ++i) {
			_entity.renderLayer(animation.layers[i], SlotMachine._sprite, SlotMachine._sprite, 1.0, position, false);
		}
	};
})();

/**
 * Functions defined in Engine/MapEngine/Pet.js
 */
SlotMachine.onTry = function onTry() {};

SlotMachine.mouseMode = GUIComponent.MouseMode.STOP;

/**
 * Export
 */
export default UIManager.addComponent(SlotMachine);
