/**
 * Renderer/EntityWalk.js
 *
 * Manage entity walking action
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import SoundManager from 'Audio/SoundManager.js';

/**
 * Sound class — spatial sound playback attached to entity actions
 *
 * @class Sound
 * @property {number} _lastActionId Last played action ID
 * @property {number} _lastAnimationId Last played animation frame ID
 * @property {string|null} _lastFileName Last played WAV sound filename
 * @property {number} _animCounter Sound animation counter
 * @property {string|null} attackFile Custom weapon attack sound filename
 * @property {Entity} entity Target entity reference
 */
class Sound {
	constructor() {
		this._lastActionId = -1;
		this._lastAnimationId = -1;
		this._lastSliceStart = 0;
		this._lastSliceCount = 0;
		this._lastFileName = null;
		this._animCounter = -1;

		this.attackFile = null;
	}

	/**
	 * Play a sound attached to an entity
	 *
	 * @param {string} sound name
	 * @param {number} action id
	 * @param {number} animation id
	 */
	play(fileName, action, animation) {
		// Pet does not produce sound
		if (this.entity.objecttype === this.entity.constructor.TYPE_PET) {
			return;
		}

		// Do not replay the sound if there is no updates
		if (this._lastActionId === action && this._lastAnimationId === animation && this._lastFileName === fileName) {
			return;
		}

		this._lastActionId = action;
		this._lastAnimationId = animation;
		this._lastFileName = fileName;

		// Find Audio filename
		if (fileName === 'atk') {
			if (!this.attackFile) {
				return;
			}

			fileName = this.attackFile;
		}

		SoundManager.playPosition(fileName, this.entity.position);
	}

	/**
	 * Play sounds for all frames traversed between the last rendered frame and curMotion,
	 * constrained to the active playback slice `[startFrame, startFrame + sliceLength)`
	 * including wrap-around on looping actions (matches CRenderObject::PlayFrameSounds in RenderObject.cpp:366-425).
	 * Prevents high-ASPD or low-FPS frame skips from dropping attack/footstep sounds
	 * without emitting cues outside a sliced animation (e.g. Monk combo skills).
	 *
	 * @param {object} act ACT resource ({ sounds })
	 * @param {object} action Action entry ({ animations })
	 * @param {number} actionId Current entity action ID
	 * @param {number} curMotion Current animation frame index
	 * @param {number} [startFrame=0] Slice playback start frame (entity.animation.frame)
	 * @param {number|boolean} [sliceLength=0] Optional slice length (entity.animation.length)
	 */
	playRange(act, action, actionId, curMotion, startFrame = 0, sliceLength = 0) {
		if (!act || !action || !action.animations || !action.animations.length) {
			return;
		}
		if (this.entity.objecttype === this.entity.constructor.TYPE_PET) {
			return;
		}

		const sounds = act.sounds;
		const frames = action.animations;
		const count = frames.length;

		const emitFrameSound = frameIdx => {
			const frame = frames[frameIdx];
			if (!frame || frame.sound <= -1 || !sounds) {
				return;
			}
			let fileName = sounds[frame.sound];
			if (!fileName) {
				return;
			}
			if (fileName === 'atk') {
				if (!this.attackFile) {
					return;
				}
				fileName = this.attackFile;
			}
			SoundManager.playPosition(fileName, this.entity.position);
		};

		const sliceStart = typeof startFrame === 'number' && startFrame > 0 ? startFrame % count : 0;
		const sliceCount = typeof sliceLength === 'number' && sliceLength > 0 ? Math.min(sliceLength, count) : count;
		const curOffset = (((curMotion - sliceStart) % count) + count) % count;

		if (curOffset >= sliceCount) {
			// Current frame falls outside the declared slice: emit only curMotion on change.
			if (this._lastActionId !== actionId || this._lastAnimationId !== curMotion) {
				emitFrameSound(curMotion);
			}
		} else {
			const sameSlice =
				this._lastActionId === actionId &&
				this._lastSliceStart === sliceStart &&
				this._lastSliceCount === sliceCount &&
				this._lastAnimationId >= 0;

			if (!sameSlice) {
				for (let o = 0; o <= curOffset; ++o) {
					emitFrameSound((sliceStart + o) % count);
				}
			} else if (this._lastAnimationId !== curMotion) {
				const lastOffset = (((this._lastAnimationId - sliceStart) % count) + count) % count;
				if (lastOffset >= sliceCount) {
					for (let o = 0; o <= curOffset; ++o) {
						emitFrameSound((sliceStart + o) % count);
					}
				} else if (lastOffset < curOffset) {
					for (let o = lastOffset + 1; o <= curOffset; ++o) {
						emitFrameSound((sliceStart + o) % count);
					}
				} else {
					for (let o = lastOffset + 1; o < sliceCount; ++o) {
						emitFrameSound((sliceStart + o) % count);
					}
					for (let o = 0; o <= curOffset; ++o) {
						emitFrameSound((sliceStart + o) % count);
					}
				}
			}
		}

		this._lastActionId = actionId;
		this._lastAnimationId = curMotion;
		this._lastSliceStart = sliceStart;
		this._lastSliceCount = sliceCount;
	}

	/**
	 * Reset action and animation
	 */
	free() {
		this._lastActionId = -1;
		this._lastAnimationId = -1;
		this._lastSliceStart = 0;
		this._lastSliceCount = 0;
		this._lastFileName = null;
		this._animCounter = -1;
	}

	/**
	 * Reset sound counter to allow repeating sounds
	 *
	 * @param {number} animation index
	 * @param {number} animation size
	 */
	freeOnAnimationEnd(anim, size) {
		if (anim < size) {
			return;
		}

		const count = Math.floor(anim / size);

		if (this._animCounter !== count) {
			this.free();
			this._animCounter = count;
		}
	}
}

/**
 * Initialize and export methods
 */
export default function init() {
	this.sound = new Sound();
	this.sound.entity = this;
}
