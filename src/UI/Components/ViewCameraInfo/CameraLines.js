/**
 * UI/Components/ViewCameraInfo/CameraLines.js
 *
 * UIViewCameraInfoWnd::Paint's text
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

/**
 * FormatString("%4.3f"): three decimals, at least four characters
 *
 * @param {number} value
 * @return {string}
 */
export function formatValue(value) {
	return value.toFixed(3).padStart(4, ' ');
}

/**
 * Paint's three lines, from the camera's current distance, yaw and pitch
 *
 * @param {{distance: number, yaw: number, pitch: number}} view
 * @return {string[]}
 */
export function cameraLines(view) {
	return [
		`range : ${formatValue(view.distance)}`,
		`rotation : ${formatValue(view.yaw)}`,
		`latitude : ${formatValue(view.pitch)}`
	];
}
