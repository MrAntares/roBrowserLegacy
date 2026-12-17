/**
 * UI/Components/ViewCameraInfo/ViewCameraInfo.js
 *
 * The camera's distance, yaw and pitch (the client's UIViewCameraInfoWnd,
 * WID_VIEWCAMERAINFOWND), shown by /viewpointvalue: the server toggles it
 * with ZC_VIEW_CAMERAINFO.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Renderer from 'Renderer/Renderer.js';
import Camera from 'Renderer/Camera.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import htmlText from './ViewCameraInfo.html?raw';
import cssText from './ViewCameraInfo.css?raw';
import { cameraLines } from './CameraLines.js';

const WIDTH = 150;
const HEIGHT = 100;

const ViewCameraInfo = new GUIComponent('ViewCameraInfo', cssText);

ViewCameraInfo.render = () => htmlText;

// IsTransmitMouseInput: the map gets the mouse through it
ViewCameraInfo.mouseMode = GUIComponent.MouseMode.CROSS;

/** The frame the values are redrawn on (the client paints it every frame) */
let _frame = 0;

/**
 * EnsureWindow: 200px from the screen's right edge, 200 down. (The client puts
 * it 20px under the full-screen map, UIMiniMapWnd, when that one is open; it
 * is not the corner minimap, and roBrowser has no such window.)
 */
function place() {
	Object.assign(this._host.style, {
		left: `${Renderer.width - 200}px`,
		top: '200px',
		width: `${WIDTH}px`,
		height: `${HEIGHT}px`
	});
}

function paint() {
	const root = ViewCameraInfo.getRoot();
	const lines = cameraLines(Camera.getClientView());
	['range', 'rotation', 'latitude'].forEach((name, i) => {
		const element = root.querySelector(`.${name}`);
		if (element.textContent !== lines[i]) {
			element.textContent = lines[i];
		}
	});
	_frame = requestAnimationFrame(paint);
}

ViewCameraInfo.onAppend = function onAppend() {
	place.call(this);
	cancelAnimationFrame(_frame);
	paint();
};

ViewCameraInfo.onRemove = function onRemove() {
	cancelAnimationFrame(_frame);
	_frame = 0;
};

export default UIManager.addComponent(ViewCameraInfo);
