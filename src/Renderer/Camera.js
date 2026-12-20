/**
 * Renderer/Camera.js
 *
 * Camera class
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import KEYS from 'Controls/KeyEventHandler.js';
import Mouse from 'Controls/MouseEventHandler.js';
import Events from 'Core/Events.js';
import Preferences from 'Preferences/Camera.js';
import ControlPreferences from 'Preferences/Controls.js';
import Session from 'Engine/SessionStorage.js';
import glMatrix from 'Utils/gl-matrix.js';
import Configs from 'Core/Configs.js';
import DB from 'DB/DBManager.js';
import ViewPointTable from 'DB/Map/ViewPointTable.js';

const { mat4, mat3, vec2, vec3 } = glMatrix;
const _position = vec3.create();

/**
 * @const {number} camera min-max constants
 */
const C_MIN_ZOOM = 1;
const C_MAX_ZOOM = 5;

const C_MIN_V_ANGLE_ISOMETRIC = 190;
const C_MAX_V_ANGLE_ISOMETRIC = 270;

const C_THIRDPERSON_TRESHOLD_ZOOM = 1;
const C_MIN_V_ANGLE_3RDPERSON = 175;
const C_MAX_V_ANGLE_3RDPERSON = 270;

const C_MIN_V_ANGLE_1STPERSON = 90;
const C_MAX_V_ANGLE_1STPERSON = 270;

/**
 * The client's camera (CGameMode's camera set-up on entering a map, ProcessMouse, ProcessMouseWheel), in
 * roBrowser's units: a client distance d is a zoom of d * C_CLIENT_DISTANCE, a pitch p an angle[0] of 180 - p,
 * a yaw y an angle[1] of -y.
 */
// measured: at veins (ViewPointTable distance 400, pitch -50) a zoom of 400 / 2.5 matches the client to 0.4 %
const C_CLIENT_DISTANCE = 1 / 2.5;

/** CView::Apply's shake being applied (CView::Start), and its amplitudes (function statics there) */
let _shake = null;
let _amplitudes = null;

/** CameraShake.cpp's Jitter: (rand() % 5 - 2) / divisor */
function quakeJitter(divisor) {
	return (Math.floor(Math.random() * 5) - 2) / divisor;
}
const C_CLIENT_MIN_DISTANCE = 230; // g_cameraMinDistance
const C_CLIENT_BASE_DISTANCE = 300; // g_cameraBaseDistance: indoor maximum, Ctrl double-click
const C_CLIENT_WHEEL_STEP = 24.3;
const C_CLIENT_INDOOR_YAW = 45; // fixedLongitude, ±20
const C_CLIENT_INDOOR_PITCH_RANGE = 10; // g_projectionDepthOffset
const C_CLIENT_OUTDOOR_PITCH_RANGE = 20;

let _pending = false;

/**
 * Camera Namespace
 */
class Camera {
	/**
	 * Projection matrix
	 * @type {mat4}
	 */
	static projection = mat4.create();

	/**
	 * ModelView matrix
	 * @type {mat4}
	 */
	static modelView = mat4.create();

	/**
	 * Normal matrix
	 * @type {mat3}
	 */
	static normalMat = mat3.create();

	/**
	 * @type {number} zoom
	 */
	static zoom = Preferences.zoom;

	/**
	 * @type {number} zoomFinal
	 */
	static zoomFinal = Preferences.zoom;

	/**
	 * @type {vec2} angle rotation
	 */
	static angle = vec2.create();

	/**
	 * @type {vec2} angle final rotation
	 */
	static angleFinal = vec2.create();

	/**
	 * @type {vec3}
	 */
	static position = vec3.create();

	/**
	 * @type {vec3} point the camera orbits around, in world (mesh) space
	 */
	static focus = vec3.create();

	/**
	 * @type {Entity} Entity currently attached by the camera
	 */
	static target = null;

	/**
	 * @type {number}
	 */
	static lastTick = 0;

	/**
	 * @type {number} camera min-max variables
	 */
	static MIN_ZOOM = C_MIN_ZOOM;
	static MAX_ZOOM = C_MAX_ZOOM;
	static MIN_V_ANGLE = C_MIN_V_ANGLE_ISOMETRIC;
	static MAX_V_ANGLE = C_MAX_V_ANGLE_ISOMETRIC;

	/**
	 * @type {number} Camera direction
	 */
	static direction = 0;
	static altitudeFrom = 0;
	static altitudeTo = -65;
	static altitudeRange = 15;
	static rotationFrom = -360;
	static rotationTo = 360;
	// the default pitch: 180 + 45, the client's -45 (CView's default; EffectCapture records it as "cam")
	static range = 225;
	static zoomStep = 15;
	static zoomStepMult = 1;

	/**
	 * @type {string} current map
	 */
	static currentMap = '';

	// Indoor Params
	static indoorRotationFrom = -60;
	static indoorRotationTo = -25;
	// indoors too the client's default pitch is -45 (g_indoorCameraPitch)
	static indoorRange = 225;

	/**
	 * @type {number} camera zoom indoor
	 */
	static MAX_ZOOM_INDOOR = 2.5;

	/**
	 * @type {number} min camera altitude indoor
	 */
	static MIN_ALTITUDE_INDOOR = 220;

	/**
	 * @type {number} max camera altitude indoor
	 */
	static MAX_ALTITUDE_INDOOR = 240;

	static enable3RDPerson = false;
	static enable1STPerson = false;

	static state = -1;

	static states = {
		isometric: 0,
		third_person: 1,
		first_person: 2
	};

	/**
	 * @type {object} Camera action informations (right click)
	 */
	static action = {
		active: false,
		tick: 0,
		x: 0,
		y: 0
	};

	static quakes = [];

	/**
	 * Save the camera settings
	 */
	static save() {
		// Save camera settings after 3 seconds
		if (!_pending) {
			Events.setTimeout(save, 3000);
			_pending = true;
		}
	}

	/**
	 * Attach player
	 *
	 * @param {object} target - Entity player to attach
	 */
	static setTarget(target) {
		this.target = target;
	}

	/**
	 * The camera as the client has it (CView's distance, yaw and pitch)
	 *
	 * @return {{distance: number, yaw: number, pitch: number}}
	 */
	static getClientView() {
		return {
			distance: this.zoom / C_CLIENT_DISTANCE,
			yaw: -this.angle[1],
			pitch: 180 - this.angle[0]
		};
	}

	/**
	 * The camera's target view as the client has it (CView's desired distance, yaw and pitch)
	 *
	 * @return {{distance: number, yaw: number, pitch: number}}
	 */
	static getClientTargetView() {
		return {
			distance: this.zoomFinal / C_CLIENT_DISTANCE,
			yaw: -this.angleFinal[1],
			pitch: 180 - this.angleFinal[0]
		};
	}

	/**
	 * Move the camera to a client distance, yaw and pitch (CView's desired
	 * ones: it gets there as it does after a wheel or a drag)
	 *
	 * @param {number} distance
	 * @param {number} yaw
	 * @param {number} pitch
	 */
	static setClientView(distance, yaw, pitch) {
		this.zoomFinal = distance * C_CLIENT_DISTANCE;
		this.angleFinal[1] = -yaw;
		this.angleFinal[0] = 180 - pitch;
		this.updateState();
	}

	/**
	 * Get camera latitude
	 *
	 * @return {number} latitude
	 */
	static getLatitude() {
		return this.angle[0] - 180.0;
	}

	/**
	 * Set screen quake: CView::Start (CameraShake.cpp). The client keeps one shake; a later one
	 * replaces it when its start comes.
	 *
	 * @param {number} start tick the shake starts at
	 * @param {number} duration ms (650 by default, CAMERA_SHAKE_DEFAULT)
	 * @param {number} xAmt sideways amplitude (client units, 1.0)
	 * @param {number} yAmt pitch amplitude (degrees, 0.2)
	 * @param {number} zAmt distance amplitude (client units, 0.24)
	 */
	static setQuake(start, duration, xAmt, yAmt, zAmt) {
		// CGameMode::SendMsg(MM_QUAKE): only with the quake option on (TT_QUAKE_ON_OFF, /quake)
		if (Preferences.quake === false) {
			return;
		}
		this.quakes.push({
			start,
			duration: duration || 650,
			horizontal: xAmt ?? 1.0,
			distance: zAmt ?? 0.24,
			pitch: yAmt ?? 0.2
		});
	}

	/**
	 * CView::Apply (CameraShake.cpp), after the smoothing as CView::Update runs it: each drawn frame
	 * the target moves sideways, the distance and the pitch change, by the amplitude (its sign
	 * flipping every frame) plus a jitter of rand() % 5 - 2 tenths (fifteenths for the pitch). At the
	 * end the camera is back on its target, distance and pitch.
	 *
	 * @param {number} tick
	 */
	static processQuake(tick) {
		for (let i = 0; i < this.quakes.length;) {
			if (this.quakes[i].start <= tick) {
				_shake = this.quakes[i];
				this.quakes.splice(i, 1);
			} else {
				i++;
			}
		}
		if (!_shake) {
			return;
		}
		if (tick >= _shake.start + _shake.duration) {
			_shake = null;
			this.position[0] = -this.target.position[0];
			this.position[1] = -this.target.position[1];
			this.position[2] = this.target.position[2];
			this.zoom = this.zoomFinal;
			this.angle[0] = this.angleFinal[0];
			return;
		}
		// the client's amplitudes are function statics: set from the first shake ever applied
		if (_amplitudes === null) {
			_amplitudes = { horizontal: _shake.horizontal, distance: _shake.distance, pitch: _shake.pitch };
		}
		// ClientCosine/ClientSine of the integer yaw (angle[1] = -yaw); a cell is 5 client units, and
		// the client's z runs along the map's y
		const yaw = (((Math.trunc(-this.angle[1]) % 360) + 360) % 360) * (Math.PI / 180);
		const side = (quakeJitter(10) + _amplitudes.horizontal) / 5;
		this.position[0] -= side * Math.cos(yaw);
		this.position[1] += side * Math.sin(yaw);
		_amplitudes.horizontal = -_amplitudes.horizontal;
		this.zoom += (quakeJitter(10) + _amplitudes.distance) * C_CLIENT_DISTANCE;
		_amplitudes.distance = -_amplitudes.distance;
		// angle[0] = 180 - pitch
		this.angle[0] -= quakeJitter(15) + _amplitudes.pitch;
		_amplitudes.pitch = -_amplitudes.pitch;
	}

	/**
	 * Initialize Camera
	 */
	static init() {
		Camera.enable3RDPerson = Configs.get('ThirdPersonCamera', false);
		Camera.enable1STPerson = Configs.get('FirstPersonCamera', false);
		Camera.MAX_ZOOM = Configs.get('CameraMaxZoomOut', C_MAX_ZOOM);

		this.lastTick = Date.now();

		this.angle[0] = this.range % 360.0; //240.0;
		this.angle[1] = this.rotationFrom % 360.0;
		this.angleFinal[0] = this.range % 360.0;
		this.angleFinal[1] = this.rotationFrom % 360.0;

		this.position[0] = -this.target.position[0];
		this.position[1] = -this.target.position[1];
		this.position[2] = this.target.position[2];

		this.altitudeRange = this.altitudeTo - this.altitudeFrom;

		if (this.enable1STPerson) {
			this.MIN_ZOOM = 0;
		} else if (this.enable3RDPerson) {
			this.MIN_ZOOM = 0.2;
		} else {
			this.MIN_ZOOM = C_MIN_ZOOM;
		}

		// This may cause circular dependency if treated synchronously in ESM.
		// But since this is a method, we assume dependencies are ready later.
		import('Renderer/MapRenderer.js').then(MapRenderer => {
			this.currentMap = MapRenderer.default.currentMap;
			if (this.clientRules()) {
				this.enterClientMap();
			} else if (DB.isIndoor(this.currentMap)) {
				this.zoomFinal = Preferences.indoorZoom || 125;
				this.angleFinal[0] = this.indoorRange;
				this.angleFinal[1] = -40;
			} else {
				this.zoomFinal = Preferences.zoom || 125;
			}
		});
	}

	/**
	 * @returns {boolean} whether the client's camera ranges and steps apply (`ClientCamera`, on by default; not
	 * with roBrowser's own first or third person views)
	 */
	static clientRules() {
		return Configs.get('ClientCamera', true) && !this.enable1STPerson && !this.enable3RDPerson;
	}

	/**
	 * @returns {number} the client's farthest outdoor distance: 480 with expand sight, else 400
	 * (g_serviceOptionJitterScale)
	 */
	static clientFarDistance() {
		return Configs.get('ExpandSight', false) ? 480 : 400;
	}

	/**
	 * Hold the zoom to the client's distance range: the map's (ViewPointTable), indoors 230-300, outdoors 230 to
	 * 400 or 480
	 */
	static clampClientZoom() {
		const view = ViewPointTable.get(this.currentMap);
		let min = C_CLIENT_MIN_DISTANCE;
		let max;
		if (view) {
			min = view.minDistance;
			max = view.maxDistance;
		} else {
			max = DB.isIndoor(this.currentMap) ? C_CLIENT_BASE_DISTANCE : this.clientFarDistance();
		}
		const distance = this.zoomFinal / C_CLIENT_DISTANCE;
		this.zoomFinal = Math.min(Math.max(distance, min), max) * C_CLIENT_DISTANCE;
	}

	/**
	 * Hold the pitch to the client's range: the map's, else -45 - r up to r - 70, or r - 45 while Ctrl is held
	 * within the far distance (r: 20 outdoors, 10 indoors, where the clamps leave -60 without Ctrl)
	 */
	static clampClientPitch() {
		const view = ViewPointTable.get(this.currentMap);
		let pitch = 180 - this.angleFinal[0];
		if (view) {
			pitch = Math.max(pitch, view.minPitch);
			pitch = Math.min(pitch, view.maxPitch);
		} else {
			const range = DB.isIndoor(this.currentMap) ? C_CLIENT_INDOOR_PITCH_RANGE : C_CLIENT_OUTDOOR_PITCH_RANGE;
			pitch = Math.max(pitch, -45 - range);
			const near = this.zoomFinal / C_CLIENT_DISTANCE <= this.clientFarDistance();
			pitch = Math.min(pitch, KEYS.CTRL && near ? range - 45 : range - 70);
		}
		this.angleFinal[0] = 180 - pitch;
	}

	/**
	 * Hold the yaw to the client's range: the map's, indoors 45 ± 20, else free
	 */
	static clampClientYaw() {
		const view = ViewPointTable.get(this.currentMap);
		let low;
		let high;
		if (view) {
			low = view.minYaw;
			high = view.maxYaw;
		} else if (DB.isIndoor(this.currentMap)) {
			low = C_CLIENT_INDOOR_YAW - 20;
			high = C_CLIENT_INDOOR_YAW + 20;
		} else {
			return;
		}
		const yaw = -this.angleFinal[1];
		this.angleFinal[1] = -Math.min(Math.max(yaw, low), high);
	}

	/**
	 * The client's camera on entering a map: the map's own distance, yaw and pitch when it has them, else the last
	 * ones held to the indoor or outdoor ranges, indoors facing 45
	 */
	static enterClientMap() {
		const view = ViewPointTable.get(this.currentMap);
		if (view) {
			this.zoomFinal = view.distance * C_CLIENT_DISTANCE;
			this.angleFinal[1] = -view.yaw;
			this.angleFinal[0] = 180 - view.pitch;
		} else {
			const indoor = DB.isIndoor(this.currentMap);
			const saved = indoor ? Preferences.indoorZoom : Preferences.zoom;
			this.zoomFinal = saved || C_CLIENT_BASE_DISTANCE * C_CLIENT_DISTANCE;
			const range = indoor ? C_CLIENT_INDOOR_PITCH_RANGE : C_CLIENT_OUTDOOR_PITCH_RANGE;
			const pitch = Math.min(Math.max(180 - this.angleFinal[0], -45 - range), range - 45);
			this.angleFinal[0] = 180 - pitch;
			if (indoor) {
				this.angleFinal[1] = -C_CLIENT_INDOOR_YAW;
			}
			const distance = Math.max(this.zoomFinal / C_CLIENT_DISTANCE, C_CLIENT_MIN_DISTANCE);
			const max = indoor ? C_CLIENT_BASE_DISTANCE : this.clientFarDistance();
			this.zoomFinal = Math.min(distance, max) * C_CLIENT_DISTANCE;
		}
		// the client sets them at once (CView's distance, pitch and yaw with their targets)
		this.zoom = this.zoomFinal;
		this.angle[0] = this.angleFinal[0];
		this.angle[1] = this.angleFinal[1];
	}

	/**
	 * Rotate the camera
	 *
	 * @param {boolean} active - is mouse down ?
	 */
	static rotate(active) {
		const action = this.action;
		const tick = Date.now();

		if (!active) {
			action.active = false;
			return;
		}

		// Check for double click (reset angle and zoom)
		if (
			action.tick + 500 > tick &&
			Math.abs(action.x - Mouse.screen.x) < 10 && // Check the mouse position to avoid bug while rotating
			Math.abs(action.y - Mouse.screen.y) < 10
		) {
			// to fast the camera...

			if (this.clientRules()) {
				// the client: nothing on a ViewPointTable map; Ctrl back to 300, Shift to -50, else facing north
				// outdoors
				if (!ViewPointTable.get(this.currentMap)) {
					if (KEYS.CTRL) {
						this.zoomFinal = C_CLIENT_BASE_DISTANCE * C_CLIENT_DISTANCE;
					}
					if (KEYS.SHIFT) {
						this.angleFinal[0] = 180 + 50;
					}
					if (!ControlPreferences.quickspell && !KEYS.SHIFT && !KEYS.CTRL && !DB.isIndoor(this.currentMap)) {
						this.angleFinal[1] = 0.0;
					}
				}
			} else {
				if (KEYS.SHIFT) {
					if (DB.isIndoor(this.currentMap)) {
						this.angleFinal[0] = +this.indoorRange;
					} else {
						this.angleFinal[0] = +this.range;
					}
				}
				if (KEYS.CTRL) {
					this.zoomFinal = 125.0;
				} else if (!ControlPreferences.quickspell) {
					if (DB.isIndoor(this.currentMap)) {
						this.angleFinal[1] = this.indoorRotationTo;
					} else {
						this.angleFinal[1] = 0.0;
					}
				}
			}
		}

		// Save position and tick (for double click)
		action.x = Mouse.screen.x;
		action.y = Mouse.screen.y;
		action.tick = tick;
		action.active = true;
	}

	/**
	 * Process action when right click is down
	 */
	static processMouseAction() {
		if (this.clientRules()) {
			this.processClientMouseAction();
			return;
		}

		// Rotate Z
		if (KEYS.SHIFT) {
			this.angleFinal[0] += ((Mouse.screen.y - this.action.y) / Mouse.screen.height) * 300;
			if (DB.isIndoor(this.currentMap)) {
				this.angleFinal[0] = Math.max(this.angleFinal[0], this.MIN_ALTITUDE_INDOOR);
				this.angleFinal[0] = Math.min(this.angleFinal[0], this.MAX_ALTITUDE_INDOOR);
			} else {
				this.angleFinal[0] = Math.max(this.angleFinal[0], this.MIN_V_ANGLE);
				this.angleFinal[0] = Math.min(this.angleFinal[0], this.MAX_V_ANGLE);
			}
		}

		// Zoom
		else if (KEYS.CTRL) {
			this.zoomFinal -= (Mouse.screen.y - this.action.y) * ((this.zoomStep * this.zoomStepMult) / 10);
			if (DB.isIndoor(this.currentMap)) {
				this.zoomFinal = Math.min(this.zoomFinal, Math.abs(this.altitudeRange) * this.MAX_ZOOM_INDOOR);
			} else {
				this.zoomFinal = Math.min(this.zoomFinal, Math.abs(this.altitudeRange) * this.MAX_ZOOM);
			}
			this.zoomFinal = Math.max(this.zoomFinal, Math.abs(this.altitudeRange) * this.MIN_ZOOM);
		}

		// Rotate
		else {
			this.angleFinal[1] -= ((Mouse.screen.x - this.action.x) / Mouse.screen.width) * 720;

			if (this.angle[1] > 180 && this.angleFinal[1] > 180) {
				this.angle[1] -= 360;
				this.angleFinal[1] -= 360;
			} else if (this.angle[1] < -180 && this.angleFinal[1]) {
				this.angle[1] += 360;
				this.angleFinal[1] += 360;
			}

			if (DB.isIndoor(this.currentMap)) {
				this.angleFinal[1] = Math.max(this.angleFinal[1], this.indoorRotationFrom);
				this.angleFinal[1] = Math.min(this.angleFinal[1], this.indoorRotationTo);
			} else {
				this.angleFinal[1] = Math.max(this.angleFinal[1], this.rotationFrom);
				this.angleFinal[1] = Math.min(this.angleFinal[1], this.rotationTo);
			}

			if (this.state == this.states.first_person || this.state == this.states.third_person) {
				this.angleFinal[0] += ((Mouse.screen.y - this.action.y) / Mouse.screen.height) * 300;
				this.angleFinal[0] = Math.max(this.angleFinal[0], this.MIN_V_ANGLE);
				this.angleFinal[0] = Math.min(this.angleFinal[0], this.MAX_V_ANGLE);
			}
		}

		// Update last check
		this.action.x = +Mouse.screen.x;
		this.action.y = +Mouse.screen.y;
		this.updateState();
		this.save();
	}

	/**
	 * The client's right-button drag (CGameMode::ProcessMouse, MOUSE_BUTTON_HELD), by the mouse's move since the
	 * last frame: without Alt or Shift it turns the yaw a degree a pixel; Shift (no Alt) moves the pitch and Ctrl
	 * the distance by half a pixel, in whole steps
	 */
	static processClientMouseAction() {
		const dx = Mouse.screen.x - this.action.x;
		const dy = Mouse.screen.y - this.action.y;

		if (!KEYS.ALT && !KEYS.SHIFT) {
			this.angleFinal[1] -= dx;
			if (this.angle[1] > 180 && this.angleFinal[1] > 180) {
				this.angle[1] -= 360;
				this.angleFinal[1] -= 360;
			} else if (this.angle[1] < -180 && this.angleFinal[1] < -180) {
				this.angle[1] += 360;
				this.angleFinal[1] += 360;
			}
			this.clampClientYaw();
		}

		if (!KEYS.ALT && KEYS.SHIFT) {
			this.angleFinal[0] += Math.trunc(dy / 2);
			this.clampClientPitch();
		}

		if (KEYS.CTRL) {
			this.zoomFinal -= Math.trunc(dy / 2) * C_CLIENT_DISTANCE;
			this.clampClientZoom();
		}

		this.action.x = +Mouse.screen.x;
		this.action.y = +Mouse.screen.y;
		this.updateState();
		this.save();
	}

	/**
	 * Process a MouseWheel, zoom.
	 *
	 * @param {number} delta (zoom)
	 */
	static setZoom(delta) {
		// the client's wheel (CGameMode::ProcessMouseWheel): with Shift 5 degrees of pitch a notch, else 24.3 of
		// distance, up being farther
		if (delta && this.clientRules()) {
			if (KEYS.SHIFT) {
				this.angleFinal[0] -= Math.sign(delta) * 5;
				this.clampClientPitch();
			} else {
				this.zoomFinal += Math.sign(delta) * C_CLIENT_WHEEL_STEP * C_CLIENT_DISTANCE;
				this.clampClientZoom();
			}
			this.updateState();
			this.save();
			return;
		}
		if (delta) {
			this.zoomFinal += delta * this.zoomStep * this.zoomStepMult;
			if (DB.isIndoor(this.currentMap)) {
				this.zoomFinal = Math.min(this.zoomFinal, Math.abs(this.altitudeRange) * this.MAX_ZOOM_INDOOR);
			} else {
				this.zoomFinal = Math.min(this.zoomFinal, Math.abs(this.altitudeRange) * this.MAX_ZOOM);
			}

			this.zoomFinal = Math.max(this.zoomFinal, Math.abs(this.altitudeRange) * this.MIN_ZOOM);
			this.updateState();
			this.save();
		}
	}

	static updateState() {
		if (this.enable1STPerson && this.zoomFinal == 0) {
			if (this.state != this.states.first_person) {
				this.MIN_V_ANGLE = C_MIN_V_ANGLE_1STPERSON;
				this.MAX_V_ANGLE = C_MAX_V_ANGLE_1STPERSON;
				this.zoomStepMult = 0.3;
				this.state = this.states.first_person;
				if (Session.Entity) {
					Session.Entity.hideEntity = true;
				}
				import('Renderer/Renderer.js').then(Renderer => {
					Renderer.default.vFov = 50;
					Renderer.default.resize();
				});
			}
		} else if (
			this.enable3RDPerson &&
			this.zoomFinal < Math.abs(this.altitudeRange) * C_THIRDPERSON_TRESHOLD_ZOOM
		) {
			if (this.state != this.states.third_person) {
				this.MIN_V_ANGLE = C_MIN_V_ANGLE_3RDPERSON;
				this.MAX_V_ANGLE = C_MAX_V_ANGLE_3RDPERSON;
				this.zoomStepMult = 0.3;
				this.state = this.states.third_person;
				if (Session.Entity) {
					Session.Entity.hideEntity = false;
				}
				import('Renderer/Renderer.js').then(Renderer => {
					Renderer.default.vFov = 30;
					Renderer.default.resize();
				});
			}
		} else {
			if (this.state != this.states.isometric) {
				this.MIN_V_ANGLE = C_MIN_V_ANGLE_ISOMETRIC;
				this.MAX_V_ANGLE = C_MAX_V_ANGLE_ISOMETRIC;
				this.zoomStepMult = 1;
				this.state = this.states.isometric;
				if (Session.Entity) {
					Session.Entity.hideEntity = false;
				}
				import('Renderer/Renderer.js').then(Renderer => {
					Renderer.default.vFov = 15;
					Renderer.default.resize();
				});
			}
		}
	}

	/**
	 * Update the camera
	 *
	 * @param {number} tick
	 */
	static update(tick) {
		// CameraSmoothing: a tenth of the way each game tick, for the target, yaw, pitch and distance. InitTimer(60) keeps
		// an integer frameFreq, 1000 / 60 = 16 ms (Timer.cpp)
		const lerp = 1 - Math.pow(0.9, Math.max(tick - this.lastTick, 0) / 16);
		this.lastTick = tick;

		// Update camera from mouse movement
		if (this.action.x !== -1 && this.action.y !== -1 && this.action.active) {
			this.processMouseAction();
		}

		// Move Camera
		if (Preferences.smooth && this.state != this.states.first_person) {
			this.position[0] += (-this.target.position[0] - this.position[0]) * lerp;
			this.position[1] += (-this.target.position[1] - this.position[1]) * lerp;
			this.position[2] += (this.target.position[2] - this.position[2]) * lerp;
		} else {
			this.position[0] = -this.target.position[0];
			this.position[1] = -this.target.position[1];
			this.position[2] = this.target.position[2];
		}

		// Zoom
		this.zoom += (this.zoomFinal - this.zoom) * lerp;

		let zOffset = 0;
		if (this.state == this.states.first_person) {
			zOffset = 2;
		} else if (
			this.state == this.states.third_person &&
			this.zoomFinal < Math.abs(this.altitudeRange) * C_THIRDPERSON_TRESHOLD_ZOOM
		) {
			zOffset = 1.5;
		}

		// Angle
		this.angle[0] += (this.angleFinal[0] - this.angle[0]) * lerp;
		// the yaw turns the short way: the client wraps the difference into [-180, 180)
		this.angle[1] += (((((this.angleFinal[1] - this.angle[1]) % 360) + 540) % 360) - 180) * lerp;
		this.angle[0] %= 360;
		this.angle[1] %= 360;

		// Screen quake
		this.processQuake(tick);

		// Find Camera direction (for NPC direction)
		this.direction = Math.floor((this.angle[1] + 22.5) / 45) % 8;

		// Calculate new modelView mat
		const matrix = this.modelView;
		mat4.identity(matrix);
		mat4.translateZ(matrix, (this.altitudeFrom - this.zoom) / 2);
		mat4.rotateX(matrix, matrix, (this.angle[0] / 180) * Math.PI);
		mat4.rotateY(matrix, matrix, (this.angle[1] / 180) * Math.PI);

		// Center of the cell and inversed Y-Z axis
		_position[0] = this.position[0] - 0.5;
		_position[1] = this.position[2] + zOffset;
		_position[2] = this.position[1] - 0.5;
		mat4.translate(matrix, matrix, _position);
		vec3.negate(this.focus, _position);

		mat4.toInverseMat3(matrix, this.normalMat);
		mat3.transpose(this.normalMat, this.normalMat);
	}
}

function save() {
	_pending = false;
	if (!DB.isIndoor(Camera.currentMap)) {
		Preferences.zoom = Camera.zoomFinal;
	} else {
		Preferences.indoorZoom = Camera.zoomFinal;
	}
	Preferences.save();
}

/**
 * Export
 */
export default Camera;
