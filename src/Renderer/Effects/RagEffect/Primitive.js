/**
 * Renderer/Effects/RagEffect/Primitive.js
 *
 * What every hand-written effect primitive (the classes in Rag/ and Emitter/) starts from: the client's CEffectPrim,
 * one moving, drawn part of an effect, launched by its master (Effect.js). Each subclass moves itself (onProcess) and
 * draws itself (draw); this gives it the client's starting state (CEffectPrim's constructor), its place when it is
 * launched (Initialize), losing its master (HandleMasterMessage), its trail records (InitSegment), whether it may be
 * seen (IsPartyVisible), and CRenderObject's sprite quad, facing and distance (ObjectGeometry.js).
 *
 * Written for roBrowser from the client's EffectPrim.cpp, EffectPrimitiveState.cpp, EffectPrimitiveRecords.cpp and
 * EffectPrimitiveSlots.cpp. The generated port of CEffectPrim (tests/reference/EffectPrimitive.js, tests/reference/gen/EffectPrim.gen.js) stays the
 * reference the tests compare against.
 */

import * as rt from './CppRuntime.js';
import { makeStruct, RenderObjectDefaults, toInt, toUint32, toUint8, vsetxyz } from './CppRuntime.js';
import { PP } from './RagEffectData.js';
import { ObjectGeometry } from './ObjectGeometry.js';

const f = Math.fround;

/** the client's float for its smallest change speeds */
const TINY = 9.999999747378752e-5;

export default class Primitive {
	constructor() {
		/** @var {object} EffectPrimitiveState */
		this.state = makeStruct('EffectPrimitiveState');
		/** @var {object} RenderObjectState (CRenderObject) */
		this.render = makeStruct('RenderObjectState');
		this.Construct();
	}

	/** CEffectPrim's constructor: the state every primitive starts from */
	Construct() {
		const state = this.state;
		Object.assign(state, {
			playWaveType: 0,
			playWaveName: 0,
			type: 0,
			count: PP.PP_2DTEXTURE,
			pattern: 0,
			renderFlag: 1,
			masterReached: 0,
			alphaSpeedCycle: 0,
			alphaCycle: 0,
			chRadiSpeed: 0,
			isDisappear: 0,
			changePointReached: 0,
			master: null,
			chCnt: 0,
			colorCycleIndex: 0,
			stateCnt: 0,
			radius: 0,
			minRadius: 0,
			arcAngle: 36,
			validAngle: 180,
			size: 1,
			innerSize: 0,
			outerSize: 0,
			widthSize: 0,
			heightSize: 0,
			maxHeightSize: 100,
			speed: 0,
			sizeSpeed: 0,
			radiusSpeed: 0,
			outerSpeed: 0,
			innerSpeed: 0,
			longSpeed: 0,
			latiSpeed: 0,
			rollSpeed: 0,
			widthSpeed: 0,
			heightSpeed: 0,
			alphaSpeed: 0,
			gravSpeed: 0,
			accel: 0,
			sizeAccel: 0,
			radiusAccel: 0,
			gravAccel: 0,
			longAccel: 0,
			latiAccel: 0,
			rollAccel: 0,
			outerAccel: 0,
			innerAccel: 0,
			widthAccel: 0,
			heightAccel: 0,
			red: 255,
			green: 255,
			blue: 255,
			redSpeed: 0,
			greenSpeed: 0,
			blueSpeed: 0,
			changePoint: -1,
			changeWidthSpeed: TINY,
			changeHeightSpeed: TINY,
			changeSpeed: TINY,
			changeWidthAccel: TINY,
			changeHeightAccel: TINY,
			changeAccel: TINY,
			RGBCycleCnt: 0,
			RGBCycleDelay: 0,
			commonPattern: 0,
			longitude: 0,
			latitude: 0,
			roll: 0,
			duration: 100,
			fadeInCnt: -1,
			fadeOutCnt: -1,
			argb: toUint32(-1),
			alpha: 254,
			alphaDelta: 1,
			maxAlpha: 254,
			minAlpha: 0,
			repeatAnim: 1,
			numSegment: 1,
			animSpeed: 4,
			totalTexture: 1,
			v1: 0,
			u1Bits: 0,
			v2: 1,
			u2: 1,
			spriteLift: 0
		});
		this.render.angle = 0;
		this.render.previousAnimation = 0;
		this.render.curMotion = 0;
		for (const vector of [state.changeSpeed3d, state.changeAccel3d]) {
			vsetxyz(vector, 0, 0, 0);
		}
		for (const vector of [state.speed3d, state.deltaPos, state.deltaPos2, state.deltaPos3, state.deltaPosAccel]) {
			vsetxyz(vector, 0, 0, 0);
		}
		rt.memcpy(state.transform, rt.g_identityMatrix);
		rt.memcpy(state.rotTransform, rt.g_identityMatrix);
		state.useRenderFlag[0] = 0;
		rt.memset(state.slots, 0);
	}

	/**
	 * CEffectPrim::Initialize: its master, its kind, and its place (the master's, and its offset)
	 *
	 * @param {Effect} master
	 * @param {number} type PP_*
	 * @param {object} deltaPos vec3
	 */
	Initialize(master, type, deltaPos) {
		const state = this.state;
		state.master = master;
		state.count = type;
		state.deltaPos.x = f(deltaPos.x + state.deltaPos.x);
		state.deltaPos.y = f(deltaPos.y + state.deltaPos.y);
		state.deltaPos.z = f(deltaPos.z + state.deltaPos.z);
		const at = master.render.position;
		Object.assign(state.orgPos, { x: at.x, y: at.y, z: at.z });
		Object.assign(this.render.position, { x: at.x, y: at.y, z: at.z });
		state.isChangeProcessed = 0;
	}

	/** CEffectPrim::HandleMasterMessage: its master is gone (0x18) */
	HandleMasterMessage(sender, message, a) {
		if (message === 0x18 && a === 0) {
			this.state.master = null;
		}
	}

	/** CEffectPrim::InitSegment: every trail record where it is now, as it is now */
	InitSegment() {
		const state = this.state;
		const alpha = toInt(state.alpha);
		const color =
			(toUint8(state.blue) +
				((((toUint8(state.green) +
					((((toUint8(state.red) + ((toUint32(alpha) << 8) >>> 0)) >>> 0) << 8) >>> 0)) >>>
					0) <<
					8) >>>
					0)) >>>
			0;
		for (let index = 0; index < state.numSegment; ++index) {
			const record = state.records[index];
			Object.assign(record.position, {
				x: this.render.position.x,
				y: this.render.position.y,
				z: this.render.position.z
			});
			for (let corner = 0; corner < 4; ++corner) {
				Object.assign(record.corners[corner], {
					x: state.segPos[corner].x,
					y: state.segPos[corner].y,
					z: state.segPos[corner].z
				});
			}
			record.radius = state.radius;
			record.scale = state.size;
			record.angle = state.longitude;
			rt.memcpy(record.matrix, state.transform.values);
			record.alpha = state.alpha;
			record.red = state.red;
			record.green = state.green;
			record.blue = state.blue;
			record.color = color;
		}
	}

	/** whether it may be seen: its master's (Effect.PartyEffectVisible), none without one */
	IsPartyVisible() {
		return this.state.master ? this.state.master.PartyEffectVisible() : false;
	}
}

// CEffectPrim : CRenderObject: its defaults, under what the class itself defines (RenderObjectDefaults has stubs
// such as SendMsg)
for (const [key, value] of Object.entries({ ...RenderObjectDefaults, ...ObjectGeometry })) {
	if (!Object.prototype.hasOwnProperty.call(Primitive.prototype, key)) {
		Primitive.prototype[key] = value;
	}
}
