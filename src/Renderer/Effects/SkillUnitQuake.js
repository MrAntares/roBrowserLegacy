/**
 * Renderer/Effects/SkillUnitQuake.js
 *
 * CSkill::OnProcess (MsgEffect.cpp) for UNT_EARTHSTRAIN: each frame the unit stands it sends MM_QUAKE
 * (CAMERA_SHAKE_DEFAULT), and CView::Start restarts the 650 ms shake every time, so the screen shakes
 * from the unit's first frame until 650 ms after it goes (EffectManager.remove ends this with the unit).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Camera from 'Renderer/Camera.js';

export default class SkillUnitQuake {
	/**
	 * @param {number} startTick the unit's first frame
	 */
	constructor(startTick) {
		this.startTick = startTick;
		this.ready = true;
	}

	/**
	 * One frame of the unit: MM_QUAKE again
	 *
	 * @param {object} gl
	 * @param {number} tick
	 */
	render(gl, tick) {
		if (tick >= this.startTick) {
			Camera.setQuake(tick);
		}
	}

	static ready = true;
	static beforeRender() {}
	static afterRender() {}
}
