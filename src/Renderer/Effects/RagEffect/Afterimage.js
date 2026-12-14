/**
 * @module Renderer/Effects/RagEffect/Afterimage
 *
 * The objects an effect puts in the world beside its primitives (rodecomp
 * Contents/Sound/SoundMaker.cpp): afterimages of an actor (CBlurPC, CHalluPC,
 * CHalluPC2, CHalluNPC) and the Bio5 plant (CHalluPlant). Here they keep the
 * client's state and timing (OnProcess, SendMsg); the engine draws them
 * (CppRuntime addWorldObject), as a frozen copy of the actor's roBrowser
 * entity tinted with render.colorChannels.
 *
 * render.color and render.colorChannels are one union, as in the client: the
 * fade (color -= step) takes the alpha byte down.
 */

import { makeStruct, registerClass, vset, RenderObjectDefaults } from './CppRuntime.js';

/** BLURACTORMESSAGE */
const BM_RGB = 0;
const BM_ALPHA = 1;
const BM_MOTIONY = 2;
const BM_MOTION_FREEZE = 3;

/** EF_HALLUTIME, launched by a hallucination after 110 ticks */
const EF_HALLUTIME = 793;

/** JT_BLUE_PLANT */
const JT_BLUE_PLANT = 1079;

const WHITE = 0xffffffff;

class WorldObject {
	constructor() {
		this.render = makeStruct('RenderObjectState');
		this.render.color = WHITE;
		this.render.visible = 1;
		/** CppRuntime hands objects with this to the engine (CWorld::objects) */
		this.worldObject = true;
		/** the actor this copies, and the roBrowser entity the engine draws it with */
		this.source = null;
		this.entity = null;
		/** whether the client draws it (CHalluNPC::Render draws nothing) */
		this.drawn = true;
		this.job = -1;
		this.sex = 0;
		this.motionY = 0;
	}

	/** the copy of the source the client constructors make */
	copySource(source) {
		this.source = source || null;
		if (source && source.render) {
			const render = this.render;
			vset(render.position, source.render.position);
			render.distanceScale = source.render.distanceScale;
			render.scale = source.render.scale;
			render.animation = source.render.animation;
			render.previousAnimation = source.render.previousAnimation;
			render.curMotion = source.render.curMotion;
			render.accountId = source.render.accountId;
		}
	}

	SetActorJob(job) {
		this.job = job;
	}

	GetEffectiveJob() {
		return this.job;
	}

	/** the BLURACTORMESSAGE handling the afterimage classes share */
	SendMsg(sender, message, b, c, d) {
		switch (message) {
			case BM_RGB:
				this.SetColor(180, Number(b), Number(c), Number(d));
				this.fadeStep = 0x8000000;
				return 0;
			case BM_ALPHA:
				this.render.color = (this.render.color & (((Number(b) << 24) >>> 0) + 0xffffff)) >>> 0;
				this.fadeStep = (Number(c) << 24) >>> 0;
				return 0;
			case BM_MOTIONY:
				this.motionY = Number(b);
				return 0;
			case BM_MOTION_FREEZE:
				this.render.isMotionFreezed = 1;
				return 0;
		}
		return 0;
	}

	/** render.color as the client's uint32 */
	get colorValue() {
		return this.render.color >>> 0;
	}

	/** color -= step while it is not below it: false once it is (the object goes) */
	fade() {
		if (this.colorValue >= this.fadeStep) {
			this.render.color = this.colorValue - this.fadeStep;
			return true;
		}
		return false;
	}
}

for (const [name, value] of Object.entries(RenderObjectDefaults)) {
	if (!Object.prototype.hasOwnProperty.call(WorldObject.prototype, name)) {
		WorldObject.prototype[name] = value;
	}
}

/** an owner whose render.flags has 0x10 (it went away): the copy shrinks out with it */
function followOwnerVanish(object) {
	const owner = object.source;
	if (owner && owner.render && (owner.render.flags & 0x10) !== 0) {
		object.render.flags = 0x10;
		object.render.shrinkPhase = 45;
	}
}

/** CBlurPC: an afterimage left behind while moving, fading 16 (8 once coloured) a tick */
export class CBlurPC extends WorldObject {
	constructor(source) {
		super();
		this.copySource(source);
		this.fadeStep = 0x10000000;
	}

	OnProcess() {
		followOwnerVanish(this);
		return this.fade();
	}
}

/** CHalluPC: a still copy that stays 105 ticks, then fades every 4th tick */
export class CHalluPC extends WorldObject {
	constructor(source) {
		super();
		this.copySource(source);
		this.preMoveOn = 0;
		this.fadeStep = 0x10000000;
	}

	OnProcess() {
		++this.preMoveOn;
		if (this.colorValue >= this.fadeStep) {
			if (this.preMoveOn === 110) {
				this.LaunchEffect(EF_HALLUTIME, { x: 0, y: 0, z: 0 });
			}
			if (this.preMoveOn > 105 && (this.preMoveOn & 3) === 0) {
				this.render.color = this.colorValue - this.fadeStep;
			}
			return true;
		}
		return false;
	}
}

/** CHalluPC2: CBlurPC's fade, coloured red on BM_RGB */
export class CHalluPC2 extends WorldObject {
	constructor(source) {
		super();
		this.copySource(source);
		this.preMoveOn = 0;
		this.fadeStep = 0x10000000;
	}

	SendMsg(sender, message, b, c, d) {
		if (message === BM_RGB) {
			this.SetColor(180, 255, 55, 55);
			this.fadeStep = 0x8000000;
			return 0;
		}
		return super.SendMsg(sender, message, b, c, d);
	}

	OnProcess() {
		followOwnerVanish(this);
		++this.preMoveOn;
		return this.fade();
	}
}

/** CHalluNPC: CHalluPC's timing; its Render draws nothing */
export class CHalluNPC extends CHalluPC {
	constructor(source) {
		super(source);
		this.drawn = false;
	}
}

/** CHalluPlant: a Bio5 plant shown 60 ticks */
export class CHalluPlant extends WorldObject {
	constructor() {
		super();
		this.job = JT_BLUE_PLANT;
		this.processCount = 0;
		this.render.previousAnimation = 4;
	}

	SetSprAct() {}

	OnProcess() {
		return ++this.processCount <= 60;
	}
}

registerClass('CBlurPC', CBlurPC);
registerClass('CHalluPC', CHalluPC);
registerClass('CHalluPC2', CHalluPC2);
registerClass('CHalluNPC', CHalluNPC);
registerClass('CHalluPlant', CHalluPlant);
