/**
 * Engine/MapEngine/CameraInfo.js
 *
 * ZC_VIEW_CAMERAINFO (CGameMode::HandleCameraInfo): the server's answer to
 * /viewpointvalue and /setcamera, or to @camerainfo.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Session from 'Engine/SessionStorage.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import PACKETVER from 'Network/PacketVerManager.js';
import Camera from 'Renderer/Camera.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import ViewCameraInfo from 'UI/Components/ViewCameraInfo/ViewCameraInfo.js';

/** The first client with CZ/ZC_VIEW_CAMERAINFO */
export const CAMERA_INFO_PACKETVER = 20160525;

/**
 * Action 1 toggles the camera info window, with "Camera Info On" or "Off" in
 * the chat (0x64FFFF); action 0 moves the camera to the view it carries
 *
 * @param {object} pkt - PACKET.ZC.VIEW_CAMERAINFO
 */
export function onCameraInfo(pkt) {
	if (pkt.action === 1) {
		Session.showCameraInfo = !Session.showCameraInfo;
		ChatBox.addText(
			Session.showCameraInfo ? 'Camera Info On' : 'Camera Info Off',
			ChatBox.TYPE.INFO,
			ChatBox.FILTER.PUBLIC_LOG,
			'#FFFF64'
		);
		if (Session.showCameraInfo) {
			ViewCameraInfo.append();
		} else {
			ViewCameraInfo.remove();
		}
		return;
	}
	Camera.setClientView(pkt.range, pkt.rotation, pkt.latitude);
}

/**
 * TT_VIEW_CAMERAINFO_ON_OFF (/viewpointvalue) and TT_SET_CAMERA (/setcamera)
 *
 * @param {number} action - 1 to toggle the window, 0 to set the camera
 * @param {{distance: number, yaw: number, pitch: number}} [view]
 * @return {boolean} whether it was sent (the client has no such packet before 20160525)
 */
export function sendCameraInfo(action, view = { distance: 0, yaw: 0, pitch: 0 }) {
	if (PACKETVER.value < CAMERA_INFO_PACKETVER) {
		return false;
	}
	const pkt = new PACKET.CZ.VIEW_CAMERAINFO();
	pkt.action = action;
	pkt.range = view.distance;
	pkt.rotation = view.yaw;
	pkt.latitude = view.pitch;
	Network.sendPacket(pkt);
	return true;
}

/**
 * /setcamera's arguments (TT_SET_CAMERA): "range", "rotation" or "latitude"
 * and a value change that one; else three values, range rotation latitude.
 * Values are read as atof does.
 *
 * @param {string[]} args - the words after /setcamera
 * @param {{distance: number, yaw: number, pitch: number}} current - the camera's view
 * @return {?{distance: number, yaw: number, pitch: number}} null for fewer than two words
 */
export function parseSetCamera(args, current) {
	if (args.length < 2) {
		return null;
	}
	const atof = text => parseFloat(text) || 0;
	const view = { ...current };
	if (args[0].includes('range')) {
		view.distance = atof(args[1]);
	} else if (args[0].includes('rotation')) {
		view.yaw = atof(args[1]);
	} else if (args[0].includes('latitude')) {
		view.pitch = atof(args[1]);
	} else {
		view.distance = atof(args[0]);
		view.yaw = atof(args[1]);
		view.pitch = atof(args[2] || '');
	}
	return view;
}

/**
 * The window comes back on every map while it is on (CGameMode's map start)
 */
export function onMapStart() {
	if (Session.showCameraInfo) {
		ViewCameraInfo.append();
	}
}

export default function CameraInfoEngine() {
	Network.hookPacket(PACKET.ZC.VIEW_CAMERAINFO, onCameraInfo);
}
