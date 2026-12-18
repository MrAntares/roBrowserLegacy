/**
 * UI/Components/SlotMachine/SlotMachineState.js
 *
 * The pet taming lure's animation, as UIPetTamingDeceiveWnd (WID_PETTAMINGDECEIVEWND) runs it:
 * one step per frame the client draws (60 a second), Paint advancing SlotMachine.act and
 * OnProcess closing the window two seconds after the reels stop.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

/** The client draws at 60 frames a second, and its Paint moves the animation once a frame */
export const TICKS_PER_SECOND = 60;

/** OnProcess: the window closes this long after the reels stopped */
export const CLOSE_DELAY = 2000;

/** ZC_TRYCAPTURE_MONSTER: the frame of action 1 the reels stop on */
export const FRAME_SUCCESS = 7;
export const FRAME_FAILURE = 3;

export default class SlotMachineState {
	constructor() {
		// UIPetTamingDeceiveWnd::UIPetTamingDeceiveWnd
		this.delay = 1;
		this.state = 0;
		this.tick = 0;
		this.frame = -1;
		this.maxDelay = 10000;
		this.finishTime = -1;
		this.started = false;
	}

	/** The action frame shown now (m_tick / m_delay) */
	get current() {
		return Math.floor(this.tick / this.delay);
	}

	/**
	 * OnLBtnDown: the first click starts the reels (action 1, heading for frame 7)
	 *
	 * @return {boolean} true when the click starts them, so the capture request goes out
	 */
	shoot() {
		if (this.started) {
			return false;
		}
		this.state = 1;
		this.frame = FRAME_SUCCESS;
		this.started = true;
		return true;
	}

	/**
	 * SendMsg(UM_SET_TARGET, 1, frame): the server's answer; the reels slow to delay 7 and stop on
	 * frame 7 (caught) or 3 (failed)
	 *
	 * @param {number} result - ZC_TRYCAPTURE_MONSTER result, 0 failed
	 */
	setResult(result) {
		this.frame = result ? FRAME_SUCCESS : FRAME_FAILURE;
		this.delay = 7;
		this.maxDelay = 7;
	}

	/** The reels stopped on the frame asked for */
	get stopped() {
		return this.frame === this.current && this.delay <= this.maxDelay;
	}

	/**
	 * One client frame: Paint's draw and advance, then OnProcess
	 *
	 * @param {function(number, number)} draw - (action, frame) to draw
	 * @param {function(number): number} frameCount - frames in an action
	 * @param {number} now - ms
	 * @return {boolean} false once the window closes
	 */
	step(draw, frameCount, now) {
		// Paint
		const frame = this.current;
		draw(this.state, frame);
		if (this.frame !== frame || this.delay > this.maxDelay) {
			++this.tick;
		}
		if (frame >= frameCount(this.state)) {
			this.tick = 0;
			if (this.frame !== -1) {
				++this.delay;
			}
		}

		// OnProcess
		if (this.finishTime === -1) {
			if (this.stopped) {
				this.finishTime = now;
			}
			return true;
		}
		return !(this.stopped && now - this.finishTime >= CLOSE_DELAY);
	}
}
