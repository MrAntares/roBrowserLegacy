/**
 * Renderer/EntityRender.js
 *
 * Entity rendering pipeline — WebGL sprite rendering, action animation frame
 * calculation, picking, shadow rendering, palette binding, and 3D GR2 model attachments.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

/**
 * EntityRender mixin
 * Adds rendering methods (render, renderEntityGUI, renderShadow, isVisible, depth) to Entity.
 *
 * @mixin EntityRender
 * @property {function(mat4, mat4): void} render Render WebGL entity sprite / 3D model
 * @property {function(mat4, mat4): void} renderEntityGUI Render entity health bar, speech bubble, and nameplate
 * @property {function(mat4, mat4): void} renderShadow Render entity ground shadow
 * @property {function(): boolean} isVisible Check if entity is currently visible
 */

import glMatrix from 'Utils/gl-matrix.js';
import Camera from 'Renderer/Camera.js';
import Client from 'Core/Client.js';
import StatusConst from 'DB/Status/StatusState.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import SpriteBatch from 'Renderer/SpriteBatch.js';
import Mouse from 'Controls/MouseEventHandler.js';
import Ground from 'Renderer/Map/Ground.js';
import Altitude from 'Renderer/Map/Altitude.js';
import Session from 'Engine/SessionStorage.js';
import DB from 'DB/DBManager.js';
import GraphicsSettings from 'Preferences/Graphics.js';
import MapPreferences from 'Preferences/Map.js';
import GR2ModelRenderer from 'Renderer/GR2/GR2ModelRenderer.js';
import EntityComposer from './EntityComposer.js';
import RobeLayer from 'DB/Items/RobeLayer.js';
import DoramItemOffset from 'DB/Items/DoramItemOffset.js';
import { LAYER, frameLayerOrder, imfPath } from './EntityLayerOrder.js';
import PerfProbe from 'Core/PerfProbe.js';

/**
 * Load dependencies
 */
// Official client CGameActor::ProcessMotionWithDist (GameActor.cpp:742):
// curMotion = int(dist * 0.37f * 4.0f / render.speed) % frames
// where dist is in world units (TerrainResource.cpp:14 -> cellSize = 5)
// and render.speed is the raw ACT speed in 24ms ticks (clamped >= 1.0).
const WALK_CELL_SIZE = 5.0;
const WALK_DIST_TO_MOTION = WALK_CELL_SIZE * 0.37 * 4.0; // = 7.4
// Desktop MET_CART uses 0.23f stride factor (MsgEffect.cpp:1519)
const CART_DIST_TO_MOTION = WALK_CELL_SIZE * 0.23 * 4.0; // = 4.6
// Desktop CRenderObject::ProcessMotion runs on 24ms ACT ticks (RenderObject.cpp:168)
const ACT_TICK_MS = 24.0;

// Jobs CNpc::Render draws without a shadow: warp, effect launcher, hidden NPC, hidden warp NPC
const NO_SHADOW_JOBS = new Set([45, 104, 111, 139]);
// Desktop CMsgEffect runs on 16ms ticks (InitTimer(60) -> 1000/60 = 16ms)
const MSGEFFECT_TICK_MS = 16.0;

// ---------------------------------------------------------------------------
// Trail snapshot buffer pool
//
// Trail snapshots persist across frames but are recycled FIFO as they age out.
// Recycling their numeric buffers avoids allocating a vec3 / Int32Array /
// Float32Array every time a snapshot is captured — which can happen at up to
// ~30ms intervals per entity under fast-movement conditions.
// ---------------------------------------------------------------------------
const _snapshotPool = [];

function acquireSnapshotBuffers() {
	const buf = _snapshotPool.pop();
	if (buf) return buf;
	return {
		position: new Float32Array(3),
		_position: new Int32Array(2),
		color: new Float32Array(4)
	};
}

function releaseSnapshotBuffers(snapshot) {
	// Soft cap: avoids unbounded growth if many distinct trails run concurrently.
	if (_snapshotPool.length < 64) {
		_snapshotPool.push({
			position: snapshot.position,
			_position: snapshot._position,
			color: snapshot.color
		});
	}
}

// Scratch buffers reused for the duration of a single renderSecondBody() call.
const _scratchPosition = new Float32Array(3);
const _scratchColor = new Float32Array(4);

/**
 * Render an Entity
 *
 * @param {mat4} modelView
 * @param {mat4} projection
 */
/** CPc::Render's footprints (RagEffect Footprints.js), set when the effect engine binds */
let _footprints = null;

/** Cached frame timestamp hoisted across render/renderEntity/renderElement/renderLayer */
let _frameTick = 0;

/**
 * @param {function(Entity)} hook
 */
export function setFootprintHook(hook) {
	_footprints = hook;
}

function render(modelView, projection, tick) {
	const prevTick = _frameTick;
	_frameTick = tick || Date.now();
	try {
		const perfOn = PerfProbe.enabled;
		const logicT0 = perfOn ? performance.now() : 0;

		// CPc::Render: UpdateFootprints before anything is drawn, the player hidden (Chase Walk) included
		if (_footprints) {
			_footprints(this);
		}

		// GR2 3D body: attach (or re-attach on a body change) an instance the renderer draws in
		// the map pass. The billboard body + shadow are suppressed below while this.gr2 is set.
		// `path` and `this.gr2` are both path strings; JS `!==` on strings is value equality
		// (string interning is irrelevant), so this correctly fires only when the model file
		// actually changed -- detach the old instance and let the block below attach the new one.
		if (this.gr2Model && this.gr2Model.path !== this.gr2) {
			GR2ModelRenderer.detach(this.gr2Model);
			this.gr2Model = null;
		}
		if (this.gr2 && !this.gr2Model) {
			this.gr2Model = GR2ModelRenderer.attach(this);
		}
		// A supported model whose file 404'd or decode threw is now flagged missing: drop the (invisible)
		// 3D path and re-resolve the body, which falls back to the Poring sprite via isMissing in
		// UpdateBody. Runs once -- UpdateBody clears this.gr2, so the guard is false next frame.
		if (this.gr2 && GR2ModelRenderer.isMissing(this.gr2)) {
			if (this.gr2Model) {
				GR2ModelRenderer.detach(this.gr2Model);
				this.gr2Model = null;
			}
			this.job = this._job;
		}

		// Process action
		this.animations.process();

		// Process queued damage impacts before movement/state step (matches CPlayer::OnProcess order)
		if (typeof this.processDamageMessages === 'function') {
			this.processDamageMessages();
		}

		// Always process walk. It will decide it for itself if it is walking or not and handles it accordingly.
		this.walkProcess();
		this.entitiesWalkProcess(); // falcon/wug/cart

		this.boundingRect.x1 = Infinity;
		this.boundingRect.y1 = -Infinity;
		this.boundingRect.x2 = -Infinity;
		this.boundingRect.y2 = Infinity;

		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.ENT_LOGIC, logicT0);
		}

		// Render it only if visible
		if (this.effectColor[3]) {
			const sprT0 = perfOn ? performance.now() : 0;
			this.renderEntity();
			if (perfOn) {
				PerfProbe.endPhase(PerfProbe.PHASE.ENT_SPRITE, sprT0);
			}
			const attT0 = perfOn ? performance.now() : 0;
			this.attachments.render(_frameTick);
			if (perfOn) {
				PerfProbe.endPhase(PerfProbe.PHASE.ENT_ATTACHMENTS, attT0);
			}
		}

		// Update character UI (life, dialog, etc.)
		const guiT0 = perfOn ? performance.now() : 0;
		renderGUI(this, modelView, projection);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.ENT_GUI, guiT0);
		}
	} finally {
		_frameTick = prevTick;
	}
}

/**
 * Calculate zIndex and render UI elements
 *
 * @param {Entity}
 * @param {mat4} modelView
 * @param {mat4} projection
 */
const renderGUI = (function renderGUIClosure() {
	const mat4 = glMatrix.mat4;
	const vec4 = glMatrix.vec4;
	const _matrix = mat4.create();
	const _vector = vec4.create();
	const _pickMatrix = mat4.create();

	return function _renderGUI(entity, modelView, projection) {
		const perfOn = PerfProbe.enabled;
		let t0 = perfOn ? performance.now() : 0;

		// Move to camera
		_vector[0] = entity.position[0] + 0.5;
		_vector[1] = -entity.position[2];
		_vector[2] = entity.position[1] + 0.5;
		mat4.translate(_matrix, modelView, _vector);

		// Set-up Spherical billboard
		_matrix[0] = 1.0;
		_matrix[1] = 0.0;
		_matrix[2] = 0.0;
		_matrix[4] = 0.0;
		_matrix[5] = 1.0;
		_matrix[6] = 0.0;
		_matrix[8] = 0.0;
		_matrix[9] = 0.0;
		_matrix[10] = 1.0;

		// Project to screen
		mat4.multiply(_matrix, projection, _matrix);

		if (entity.effectColor[3] && entity._job !== 139) {
			// Same billboard as above, lifted the way the sprite itself is.
			_vector[0] = entity.position[0] + 0.5;
			_vector[1] = -(entity.position[2] + SPRITE_LIFT);
			_vector[2] = entity.position[1] + 0.5;
			mat4.translate(_pickMatrix, modelView, _vector);
			_pickMatrix[0] = 1.0;
			_pickMatrix[1] = 0.0;
			_pickMatrix[2] = 0.0;
			_pickMatrix[4] = 0.0;
			_pickMatrix[5] = 1.0;
			_pickMatrix[6] = 0.0;
			_pickMatrix[8] = 0.0;
			_pickMatrix[9] = 0.0;
			_pickMatrix[10] = 1.0;
			mat4.multiply(_pickMatrix, projection, _pickMatrix);
			calculateBoundingRect(entity, _pickMatrix);
		}

		// Get depth for rendering order
		_vector[0] = 0.0;
		_vector[1] = 0.0;
		_vector[2] = 0.0;
		_vector[3] = 1.0;

		vec4.transformMat4(_vector, _vector, _matrix);
		entity.depth = _vector[3];

		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.GUI_MATRIX_PICK, t0);
		}

		// Display UI
		if (entity.life.display) {
			if (perfOn) {
				t0 = performance.now();
			}
			entity.life.render(_matrix);
			if (perfOn) {
				PerfProbe.endPhase(PerfProbe.PHASE.GUI_LIFE, t0);
				PerfProbe.inc(PerfProbe.COUNTER.GUI_LIFES);
			}
		}
		if (entity.emblem.display) {
			if (perfOn) {
				t0 = performance.now();
			}
			entity.emblem.render(_matrix);
			if (perfOn) {
				PerfProbe.endPhase(PerfProbe.PHASE.GUI_EMBLEM, t0);
				PerfProbe.inc(PerfProbe.COUNTER.GUI_EMBLEMS);
			}
		}
		if (entity.battleMark.display) {
			if (perfOn) {
				t0 = performance.now();
			}
			entity.battleMark.render(_matrix);
			if (perfOn) {
				PerfProbe.endPhase(PerfProbe.PHASE.GUI_BATTLE_MARK, t0);
				PerfProbe.inc(PerfProbe.COUNTER.GUI_BATTLE_MARKS);
			}
		}
		if (entity.display.display) {
			if (perfOn) {
				t0 = performance.now();
			}
			entity.display.render(_matrix);
			if (perfOn) {
				PerfProbe.endPhase(PerfProbe.PHASE.GUI_DISPLAY, t0);
				PerfProbe.inc(PerfProbe.COUNTER.GUI_DISPLAYS);
			}
		}
		if (entity.dialog.display) {
			if (perfOn) {
				t0 = performance.now();
			}
			entity.dialog.render(_matrix);
			if (perfOn) {
				PerfProbe.endPhase(PerfProbe.PHASE.GUI_DIALOG, t0);
				PerfProbe.inc(PerfProbe.COUNTER.GUI_DIALOGS);
			}
		}
		if (entity.cast.display) {
			if (perfOn) {
				t0 = performance.now();
			}
			entity.cast.render(_matrix);
			if (perfOn) {
				PerfProbe.endPhase(PerfProbe.PHASE.GUI_CAST, t0);
				PerfProbe.inc(PerfProbe.COUNTER.GUI_CASTS);
			}
		}
		if (entity.room.display) {
			if (perfOn) {
				t0 = performance.now();
			}
			entity.room.render(_matrix);
			if (perfOn) {
				PerfProbe.endPhase(PerfProbe.PHASE.GUI_ROOM, t0);
				PerfProbe.inc(PerfProbe.COUNTER.GUI_ROOMS);
			}
		}
	};
})();

/**
 * Calculate Bounding Rectangle
 *
 * @param {Entity}
 * @param {mat4}
 */
/**
 * Vertical lift renderEntity applies to every sprite before drawing it.
 * The picking rectangle has to use it too, or it lands below the sprite.
 *
 * 0, as in the client: CCharacterRender::BuildDrawList projects the actor's own position (the terrain height at
 * the cell centre, CGameActor) and draws its cells from there. roBrowser lifted every sprite 0.2 (one client
 * unit), which stood them about 6 pixels above their place at the usual camera.
 */
const SPRITE_LIFT = 0;

const calculateBoundingRect = (function calculateBoundingRectClosure() {
	const vec4 = glMatrix.vec4;
	const size = glMatrix.vec2.create();
	const vector = vec4.create();
	const out = vec4.create();

	function projectPoint(x, y, matrix) {
		vector[0] = x;
		vector[1] = y;
		vector[2] = 0.0;
		vector[3] = 1.0;

		vec4.transformMat4(out, vector, matrix);

		out[3] = out[3] === 0.0 ? 1.0 : 1.0 / out[3];
		out[0] *= out[3];
		out[1] *= out[3];
	}

	return function _calculateBoundingRect(entity, matrix) {
		let tmp;

		const fx = entity.xSize / 175;
		const fy = entity.ySize / 175;

		size[0] = (Mouse.screen.width || window.innerWidth) * 0.5;
		size[1] = (Mouse.screen.height || window.innerHeight) * 0.5;

		const rect = entity.boundingRect;
		const minSize = entity.objecttype === entity.constructor.TYPE_ITEM ? 30 : 60;

		// GR2 3D body: renderEntity early-returns for GR2, so no sprite body accumulates a rect.
		// Use the screen-space box the GR2 renderer projected from the model AABB this frame so the
		// hover/click test matches the visible model instead of the tiny default sprite box.
		const gr2Model = entity.gr2Model;
		if (gr2Model && gr2Model.screenRect) {
			const sr = gr2Model.screenRect;
			rect.x1 = sr.x1;
			rect.y1 = sr.y1;
			rect.x2 = sr.x2;
			rect.y2 = sr.y2;
			if (rect.x2 - rect.x1 < minSize) {
				rect.x1 = (rect.x1 + rect.x2) * 0.5 - minSize * 0.5;
				rect.x2 = rect.x1 + minSize;
			}
			if (rect.y2 - rect.y1 < minSize) {
				rect.y1 = (rect.y1 + rect.y2) * 0.5 - minSize * 0.5;
				rect.y2 = rect.y1 + minSize;
			}
			return;
		}

		// No body ? Default picking (sprite 110 for example)
		if (rect.x1 === Infinity || rect.x2 === -Infinity || rect.y1 === -Infinity || rect.y2 === Infinity) {
			rect.x1 = -25;
			rect.x2 = +25;
			rect.y1 = +45;
			rect.y2 = 0;
		}

		// Swap x1 and x2 if needed
		if (rect.x1 > rect.x2) {
			tmp = rect.x1;
			rect.x1 = rect.x2;
			rect.x2 = tmp;
		}

		// Top left
		projectPoint(rect.x1 * fx, rect.y1 * fy, matrix);
		rect.x1 = size[0] + size[0] * out[0];
		rect.y1 = size[1] - size[1] * out[1];

		// Bottom right
		projectPoint(rect.x2 * fx, rect.y2 * fy, matrix);
		rect.x2 = size[0] + size[0] * out[0];
		rect.y2 = size[1] - size[1] * out[1];

		// Cap it to minSize
		if (rect.x2 - rect.x1 < minSize) {
			rect.x1 = (rect.x1 + rect.x2) * 0.5 - minSize * 0.5;
			rect.x2 = rect.x1 + minSize;
		}

		if (rect.y2 - rect.y1 < minSize) {
			rect.y1 = (rect.y1 + rect.y2) * 0.5 - minSize * 0.5;
			rect.y2 = rect.y1 + minSize;
		}
	};
})();

function isLookingBack(direction) {
	return direction > 2 && direction < 6;
}

/**
 * The job whose .imf orders the layers: the body style's, else the mount's or the job's
 * (CPc::SetImfFileName)
 */
function imfJob(entity) {
	return entity._bodyStyleJob || entity.job;
}

// CPc sex 0 (female) on a madogear draws no robe
const MADOGEAR_JOBS = new Set([4086, 4087, 4112]);

/**
 * Where the robe goes among the layers of a character this frame
 *
 * The client asks its lua with the body's action and frame (SpriteLayerRenderer::DrawRobe); the
 * body records them as it draws, so this reads the last frame's.
 *
 * @returns {string} 'none', 'first', 'afterBody', 'afterHats', 'last' or 'helm'
 */
export function robePlacement(entity, direction) {
	if (!(entity.robe > 0)) {
		return 'none';
	}
	// TB_Layer_Priority.IsHelmRobe: loaded as a headgear (CPc::SetSprRobe), drawn in the robe's headgear slot
	if (entity._robeIsHelm) {
		return entity.action === entity.ACTION.DIE ? 'none' : 'helm';
	}

	const job = entity.job;
	if (entity._sex === 0 && MADOGEAR_JOBS.has(job)) {
		return 'none';
	}

	const motion = entity._bodyMotion;
	const action = motion ? motion[0] : entity.action * 8 + direction;
	const frame = motion ? motion[1] : 0;
	const placement = RobeLayer.placement(
		entity.robe,
		entity._sex,
		job,
		action,
		frame,
		entity.action === entity.ACTION.DIE
	);

	if (placement) {
		return placement;
	}
	return isLookingBack(direction) ? 'afterHats' : 'first';
}

/**
 * Render Entity
 */
const renderEntity = (function renderEntityClosure() {
	const _position = new Int32Array(2);

	return function _renderEntity() {
		if (this.hideEntity) {
			return;
		}

		// Update shadow
		// Lit with the ground's RGB light under the actor (CRenderObject::PrepareSprite)
		Ground.getLighting(this.position[0], this.position[1], SpriteRenderer.light);
		SpriteRenderer.zIndex = 1;

		const animation = this.animation;
		const Entity = this.constructor;
		_position[0] = 0;
		_position[1] = 0;

		const now = _frameTick || Date.now();
		// Animation change ! Get it now
		if (animation.save && animation.delay < now) {
			this.setAction(animation.save);
		}

		// GR2 3D body: the model is drawn by GR2ModelRenderer in the map pass. Suppress the 2D
		// billboard body AND the shadow blob (Phase 0: no blob under a GR2). Name / lifebar /
		// emblem overlays render in renderGUI (called separately) and are kept.
		// Returning here also skips attachments.renderBefore() below -- intentional: the current
		// GR2 set (guardians/emperium/flag/treasure) carries no sprite attachments. attachments.render()
		// (the always-behind pass, called from the map-pass entry above) still runs on the parent.
		if (this.gr2) {
			return;
		}

		// Avoid look up, render as IDLE all not supported frames
		const action = this.action < 0 ? this.ACTION.IDLE : this.action;
		const direction = (Camera.direction + this.direction + 8) % 8;
		const behind = direction > 1 && direction < 6;
		const self = this;

		// Render shadow. A hidden, cloaked or invisible actor drops it (CGameActor::SetState clears
		// render.shadowVisible, RenderObject.cpp). A player has none sitting or dead (CPc::Render); a monster or NPC
		// keeps it while dying and as a corpse (CCorpse::Render) but has none while its sprite is not fully opaque
		// (CNpc::Render checks render.color's alpha), so a fading NPC loses it at once. CNpc::Render draws no shadow for
		// the invisible NPCs: JT_HIDDEN_NPC (111), JT_EFFECTLAUNCHER (104) and JT_HIDDEN_WARP_NPC (139), the markers
		// scripts place on maps (the KvM steps on bat_c01); a warp (45) has one only with /effect off.
		const isPc = this.objecttype === this.constructor.TYPE_PC;
		const shadowShown = isPc
			? action !== this.ACTION.DIE && action !== this.ACTION.SIT
			: action === this.ACTION.DIE || (!this.remove_tick && this.effectColor[3] >= 1);
		if (shadowShown && !NO_SHADOW_JOBS.has(this.job) && !this.hideShadow && this._effectStateColor[3] !== 0) {
			const shadowT0 = PerfProbe.enabled ? performance.now() : 0;
			SpriteRenderer.zIndex = -1;
			// Shadow is base on gat height
			SpriteRenderer.position[0] = this.position[0];
			SpriteRenderer.position[1] = this.position[1];
			SpriteRenderer.position[2] = Altitude.getCellHeight(this.position[0], this.position[1]) + 0.05;

			// Keep shadow on ground: depth test on, depth write off, disabledepthcorrection
			SpriteRenderer.shadowQueue = true;
			SpriteRenderer.runWithDepth(true, false, false, function () {
				renderElement(self, self.files.shadow, 'shadow', _position, false);
			});
			SpriteRenderer.shadowQueue = false;
			if (PerfProbe.enabled) {
				PerfProbe.endPhase(PerfProbe.PHASE.ENT_SHADOW, shadowT0);
			}
		}

		SpriteRenderer.position.set(self.position);
		// CGameActor::positionDelta (an effect lifting the actor, CGravityControlEffect): cells, up
		if (self._effectLift) {
			SpriteRenderer.position[2] += self._effectLift;
		}
		// Render attachments that should appear behind the entity first
		const attBeforeT0 = PerfProbe.enabled ? performance.now() : 0;
		this.attachments.renderBefore(now);
		if (PerfProbe.enabled) {
			PerfProbe.endPhase(PerfProbe.PHASE.ENT_ATTACHMENTS, attBeforeT0);
		}
		SpriteRenderer.zIndex = 1;

		// Defer one-shot completion/transitions until all layers of this entity finish drawing
		// so head/hats/weapon/shield stay in sync with body on the completion frame.
		this._deferNextAction = true;
		this._pendingFinish = null;
		this._bodyActionRawSpeed = null;

		if (self.objecttype === Entity.TYPE_PC || self.objecttype === Entity.TYPE_MERC) {
			const bodyFiles = self.files && self.files.body;
			const bodyAct = bodyFiles && bodyFiles.act ? Client.loadFile(bodyFiles.act) : null;
			if (bodyAct && bodyAct.actions && bodyAct.actions.length) {
				const safeDir = Number.isFinite(self.direction) ? self.direction : 0;
				const bodyActionIdx =
					(action * 8 + ((((Camera.direction + safeDir) % 8) + 8) % 8)) % bodyAct.actions.length;
				const bodyActionEntry = bodyAct.actions[bodyActionIdx];
				if (bodyActionEntry) {
					this._bodyActionRawSpeed = getRawActionSpeed(bodyActionEntry);
				}
			}
		}

		// ------------------------------------------------------------------
		// ENTITY RENDER PIPELINE
		//
		// - Write depth (3D world occluders)
		// - Use depth correction (isometric projection)
		// - Use zIndex only for same-entity layering
		//
		// ------------------------------------------------------------------
		switch (self.objecttype) {
			case Entity.TYPE_PC:
			case Entity.TYPE_MERC:
				SpriteRenderer.position[2] = SpriteRenderer.position[2] + SPRITE_LIFT;

				// Main sprite pass:
				// depthTest  = resolve world occlusion
				// depthWrite = allow entity to occlude others
				// depthCorrection ENABLED (required for isometric depth)
				SpriteRenderer.runWithDepth(true, true, false, function () {
					SpriteRenderer.zIndex = 150;
					EntityComposer.begin(self);

					// Layers in the client's order: the .imf puts the head over or under the body frame
					// by frame, the shield is first looking back and last looking front
					// (SpriteLayerRenderer::Render)
					const motion = self._bodyMotion;
					const order = frameLayerOrder(
						self.objecttype === Entity.TYPE_PC ? Client.loadFile(imfPath(imfJob(self), self._sex)) : null,
						behind,
						motion ? motion[0] : 0,
						motion ? motion[1] : 0
					);

					// The head and hats hang from the body's anchor, the last one when the head comes first
					if (self._bodyAnchor) {
						_position[0] = self._bodyAnchor[0];
						_position[1] = self._bodyAnchor[1];
					}

					// Robe: before every layer, right after the body, or after every layer (client lua),
					// else looking front before the body and looking back after the hats
					const robeAt = robePlacement(self, direction);
					if (robeAt === 'first') {
						renderElement(self, self.files.robe, 'robe', _position, true);
					}

					for (let i = 0; i < order.length; ++i) {
						switch (order[i]) {
							case LAYER.BODY:
								renderElement(self, self.files.body, 'body', _position, true);
								if (robeAt === 'afterBody') {
									renderElement(self, self.files.robe, 'robe', _position, true);
								}
								break;

							case LAYER.HEAD:
								renderElement(self, self.files.head, 'head', _position, false);
								break;

							case LAYER.ACCESSORY3:
								if (self.accessory3 > 0 && self.accessory3 !== self.accessory) {
									renderElement(self, self.files.accessory3, 'head', _position, false);
								}
								break;

							case LAYER.ACCESSORY2:
								// accessory and accessory3 already rendered, avoid render same item again
								if (
									self.accessory2 > 0 &&
									self.accessory2 !== self.accessory &&
									self.accessory2 !== self.accessory3
								) {
									renderElement(self, self.files.accessory2, 'head', _position, false);
								}
								break;

							case LAYER.ACCESSORY:
								if (self.accessory > 0) {
									renderElement(self, self.files.accessory, 'head', _position, false);
								}
								if (robeAt === 'afterHats') {
									renderElement(self, self.files.robe, 'robe', _position, true);
								}
								break;

							case LAYER.WEAPON:
								if (self.weapon > 0) {
									renderElement(self, self.files.weapon, 'weapon', _position, true);
								}
								break;

							case LAYER.WEAPON_EFFECT:
								renderElement(self, self.files.weapon_effect, 'weapon_effect', _position, true);
								if (self.weapon > 0) {
									renderElement(self, self.files.weapon_trail, 'weapon_trail', _position, true);
								}
								break;

							case LAYER.SHIELD:
								if (self.shield > 0) {
									renderElement(self, self.files.shield, 'shield', _position, true);
								}
								break;

							case LAYER.ROBE:
								// a helm robe: after the headgear, hanging from the head as they do (GetSpriteLayerOrder)
								if (robeAt === 'helm') {
									renderElement(self, self.files.robe, 'head', _position, false);
								}
								break;
						}
					}

					if (robeAt === 'last') {
						renderElement(self, self.files.robe, 'robe', _position, true);
					}
					EntityComposer.end();
				});
				break;
			case Entity.TYPE_WUG:
			case Entity.TYPE_HOM:
				SpriteRenderer.position[2] = SpriteRenderer.position[2] + SPRITE_LIFT;
				SpriteRenderer.zIndex = 150;
				SpriteRenderer.runWithDepth(true, true, false, function () {
					renderElement(self, self.files.body, 'body', _position, true);
				});
				break;
			case Entity.TYPE_FALCON:
				SpriteRenderer.position[2] = SpriteRenderer.position[2] + SPRITE_LIFT;
				SpriteRenderer.zIndex = 1000;
				SpriteRenderer.runWithDepth(true, true, false, function () {
					renderElement(self, self.files.body, 'body', _position, true);
				});
				break;
			case Entity.TYPE_CART:
			case Entity.TYPE_MOB:
			case Entity.TYPE_NPC:
			case Entity.TYPE_NPC2:
				SpriteRenderer.position[2] = SpriteRenderer.position[2] + SPRITE_LIFT;
				SpriteRenderer.zIndex = 150;
				SpriteRenderer.runWithDepth(true, true, false, function () {
					renderElement(self, self.files.body, 'body', _position, true);
				});
				break;
			default:
				SpriteRenderer.position[2] = SpriteRenderer.position[2] + SPRITE_LIFT;
				SpriteRenderer.zIndex = 150;
				// Non-player entities:
				// - Do not write depth to avoid breaking PC occlusion and internal layer issues
				// - Still use depth test for correct ordering
				SpriteRenderer.runWithDepth(true, false, false, function () {
					renderElement(self, self.files.body, 'body', _position, true);
				});
				break;
		}
		SpriteRenderer.zIndex = 1;
		this._bodyActionRawSpeed = null;
		this._deferNextAction = false;
		if (this._pendingFinish) {
			const pending = this._pendingFinish;
			this._pendingFinish = null;
			this.animation.frame = pending.frame;
			this.animation.play = false;
			if (pending.next) {
				this.setAction(pending.next);
			}
		}
		// drawn: the effects' render.flags go at the actor's next tick (CGameActor::Render's flagsResetPending,
		// which CRagEffect::OnProcess acts on), so a flag shows only on the ticks an effect sets it
		if (self._effectActor) {
			const actorRender = self._effectActor.render;
			if (actorRender.flagsResetPending !== 1) {
				actorRender.flagsPendingSince = now;
			}
			actorRender.flagsResetPending = 1;
		}
	};
})();

/**
 * Split images, as the official client draws them for the marks of cast effect
 * 2373 (Renderer/Effects/CasterMarks.js): four white copies
 * (entity._splitImageAge, the effect's age in ticks), shifted right, left, down
 * and up by age x 5% of the body's height, alpha (30 - age) x 5 out of 255.
 *
 * @param {Entity} entity
 * @param {Array} layers
 * @param {string} spr
 * @param {string} pal
 * @param {object} files
 * @param {number[]} _position
 */
function renderCasterMarks(entity, layers, spr, pal, files, _position) {
	const color = entity.effectColor;
	const r = color[0];
	const g = color[1];
	const b = color[2];
	const a = color[3];

	const age = entity._splitImageAge;
	const alpha = age >= 0 ? Math.max(0, (30 - age) * 5) / 255 : 0;
	if (alpha > 0) {
		const shift = age * 0.05 * (entity.bodyHeight ? Math.abs(entity.bodyHeight) : 100);
		const x = _position[0];
		const y = _position[1];
		color[0] = 1;
		color[1] = 1;
		color[2] = 1;
		color[3] = alpha;
		for (let k = 0; k < 4; k++) {
			_position[0] = x + (k === 0 ? shift : k === 1 ? -shift : 0);
			_position[1] = y + (k === 2 ? shift : k === 3 ? -shift : 0);
			for (let i = 0; i < layers.length; ++i) {
				entity.renderLayer(layers[i], spr, pal, files.size, _position, 'split', false);
			}
		}
		_position[0] = x;
		_position[1] = y;
		color[0] = r;
		color[1] = g;
		color[2] = b;
		color[3] = a;
	}
}

/**
 * The glow copies of render flag 8, added (DrawQuad blend 5: source alpha, one) and larger by `spread` on every
 * side, w a sine of the actor's wavePhase (one step a layer drawn, back to 0 after 180):
 *  - a player (CPc::ApplyLayerEffects): two white copies, w = sin + 3 (g_masterReachDistance) at alpha 0x64 and
 *    w = 2 sin + 5 (g_fireflyModeFive) at alpha 0x78, in the sprite's own colours;
 *  - any other actor (CRenderObject::DrawPulseOutline): one copy in the sprite's colour, w = 1.5 sin + 5.
 * The client's spread is 400 / camera distance x w screen pixels, and a sprite pixel is
 * viewport.scaleX / (7 x distance) of them (ScaleDistance at the actor's depth; scaleX = rows / 2 / tan 7.5°):
 * 2800 w / scaleX = 737 w / rows sprite pixels, rows the window's height.
 *
 * @param {Entity} entity
 * @param {Array} layers copies of the frame's layers
 * @param {object} spr
 * @param {object} pal
 * @param {object} files
 * @param {number[]} _position
 * @param {boolean} isPc
 */
function renderPulseGlow(entity, layers, spr, pal, files, _position, isPc) {
	const canvas = SpriteRenderer.gl && SpriteRenderer.gl.canvas;
	const rows = (canvas && (canvas.clientHeight || canvas.height)) || 768;
	const pixels = (2 * Math.tan((7.5 * Math.PI) / 180) * 2800) / rows;
	const color = entity.effectColor;
	const saved = [color[0], color[1], color[2], color[3]];
	const copy = (layer, frame, spread) => {
		const oldX = layer.scale[0];
		const oldY = layer.scale[1];
		layer.scale[0] = oldX * (1 + (2 * spread) / Math.abs(frame.width * oldX * files.size || 1));
		layer.scale[1] = oldY * (1 + (2 * spread) / Math.abs(frame.height * oldY * files.size || 1));
		entity.renderLayer(layer, spr, pal, files.size, _position, 'glow', true);
		layer.scale[0] = oldX;
		layer.scale[1] = oldY;
	};
	for (let i = 0; i < layers.length; ++i) {
		const layer = layers[i];
		const frame = layer.index >= 0 ? spr.frames[layer.index] : null;
		if (!frame || !frame.width || !frame.height) {
			continue;
		}
		entity._wavePhase = (entity._wavePhase | 0) + 1 > 180 ? 0 : (entity._wavePhase | 0) + 1;
		const wave = Math.sin((entity._wavePhase * Math.PI) / 180);
		if (isPc) {
			color[0] = 1;
			color[1] = 1;
			color[2] = 1;
			color[3] = 0x64 / 255;
			copy(layer, frame, (wave + 3) * pixels);
			color[3] = 0x78 / 255;
			copy(layer, frame, (2 * wave + 5) * pixels);
		} else {
			copy(layer, frame, (1.5 * wave + 5) * pixels);
		}
	}
	color[0] = saved[0];
	color[1] = saved[1];
	color[2] = saved[2];
	color[3] = saved[3];
}

/**
 * The outline of an actor's outline colour (CPc::outlineColor, the Insane statuses of Pulse of Madness:
 * yellow, orange, red), drawn before its layers as the client does (SpriteLayerDrawing.cpp):
 *  - in a form (HasAppearanceOverride, DrawBodyOutline): the body's cells seven times, shifted left, up-left,
 *    up-right, down-left, down-right, right and left again, at half the alpha with the minimal effects option;
 *  - else (DrawLayerOutlines): the body and the head, shifted up, up-left, down-left, up-right, down-right, down
 *    and up again.
 * Each copy is the sprite in that colour added to what is under it (DrawQuad blend 5: source alpha, one), behind
 * the sprite (the client draws it a little farther), so the sprite covers it and a rim shows around it.
 * The shift is rhw x 1000 + 2 screen pixels, rhw the reciprocal of the actor's depth (the camera distance), and
 * a sprite pixel is scaleX / (7 x distance) of them (ScaleDistance; scaleX = rows / 2 / tan 7.5°): 7 x (1000 +
 * 2 x distance) / scaleX sprite pixels, about 4.3 at the outdoor distance 400 in a 768 rows window.
 *
 * @param {Entity} entity
 * @param {Array} layers
 * @param {object} spr
 * @param {object} pal
 * @param {object} files
 * @param {number[]} _position
 * @param {number} outline the colour, 0xAARRGGBB
 * @param {boolean} form drawn as a form's body
 */
function renderOutline(entity, layers, spr, pal, files, _position, outline, form) {
	const canvas = SpriteRenderer.gl && SpriteRenderer.gl.canvas;
	const rows = (canvas && (canvas.clientHeight || canvas.height)) || 768;
	const scaleX = rows / 2 / Math.tan((7.5 * Math.PI) / 180);
	// Camera.zoom is the client's distance / 2.5
	const distance = Camera.zoom * 2.5;
	const shift = (7 * (1000 + 2 * distance)) / scaleX;
	const shifts = form ? OUTLINE_FORM_SHIFTS : OUTLINE_LAYER_SHIFTS;
	const color = entity.effectColor;
	const saved = [color[0], color[1], color[2], color[3]];
	color[0] = ((outline >>> 16) & 0xff) / 255;
	color[1] = ((outline >>> 8) & 0xff) / 255;
	color[2] = (outline & 0xff) / 255;
	color[3] = (form && MapPreferences.mineffect ? 0x46 : outline >>> 24) / 255;
	const x = _position[0];
	const y = _position[1];
	SpriteRenderer.runWithDepth(true, false, false, () => {
		for (let k = 0; k < shifts.length; k += 2) {
			_position[0] = x + shifts[k] * shift;
			_position[1] = y + shifts[k + 1] * shift;
			for (let i = 0; i < layers.length; ++i) {
				entity.renderLayer(layers[i], spr, pal, files.size, _position, 'outline', true);
			}
		}
	});
	_position[0] = x;
	_position[1] = y;
	color[0] = saved[0];
	color[1] = saved[1];
	color[2] = saved[2];
	color[3] = saved[3];
}

/** DrawBodyOutline's shifts (x, y; y down): left, up-left, up-right, down-left, down-right, right, left */
const OUTLINE_FORM_SHIFTS = [-1, 0, -1, -1, 1, -1, -1, 1, 1, 1, 1, 0, -1, 0];

/** DrawLayerOutlines' shifts (x, y; y down): up, up-left, down-left, up-right, down-right, down, up */
const OUTLINE_LAYER_SHIFTS = [0, -1, -1, -1, -1, 1, 1, -1, 1, 1, 0, 1, 0, -1];

/**
 * EF_ASURABODY's outline (CPlayer's sprite drawing, render flag 0x800): each layer drawn twice more, 1% and 2%
 * larger about the actor's point, in colour 0x3737FF with the effect's age in frames as alpha (up to 200),
 * added to what is under it (DrawQuad blend 5: source alpha, one)
 *
 * @param {Entity} entity
 * @param {Array} layers
 * @param {object} spr
 * @param {object} pal
 * @param {object} files
 * @param {number[]} _position
 */
function renderAsuraOutline(entity, layers, spr, pal, files, _position) {
	const color = entity.effectColor;
	const saved = [color[0], color[1], color[2], color[3]];
	const age = Math.floor(((_frameTick || Date.now()) - entity._asuraStart) / (1000 / 60));
	color[0] = 0x37 / 255;
	color[1] = 0x37 / 255;
	color[2] = 1;
	color[3] = Math.min(Math.max(age, 0), 200) / 255;
	const x = _position[0];
	const y = _position[1];
	for (let step = 1; step <= 2; ++step) {
		const scale = 1 + step * 0.01;
		_position[0] = x * scale;
		_position[1] = y * scale;
		for (let i = 0; i < layers.length; ++i) {
			const layer = layers[i];
			const sx = layer.scale[0];
			const sy = layer.scale[1];
			const px = layer.pos[0];
			const py = layer.pos[1];
			layer.scale[0] = sx * scale;
			layer.scale[1] = sy * scale;
			layer.pos[0] = px * scale;
			layer.pos[1] = py * scale;
			entity.renderLayer(layer, spr, pal, files.size, _position, 'outline', true);
			layer.scale[0] = sx;
			layer.scale[1] = sy;
			layer.pos[0] = px;
			layer.pos[1] = py;
		}
	}
	_position[0] = x;
	_position[1] = y;
	color[0] = saved[0];
	color[1] = saved[1];
	color[2] = saved[2];
	color[3] = saved[3];
}

/**
 * Render second body (BL_DOUBLE_BODY + EF_MAKEBLUR)
 * @param {Entity} entity
 * @param {Array} layers
 * @param {string} spr
 * @param {string} pal
 * @param {object} files
 * @param {string} type
 * @param {number[]} _position
 * @param {object} options
 */
function renderSecondBody(entity, layers, spr, pal, files, type, _position, options = {}) {
	// options:
	// - options.enableHalo: boolean  -> halo type Assumptio (BL_DOUBLE_BODY)
	// - options.enableTrail: boolean -> trail behind the character (EF_MAKEBLUR)
	// - options.trailLength: number  -> number of ghosts to keep
	// - options.blurType: number     -> 1 (standard) EF_MAKEBLUR , 3 (spaced) - EF_MAKEBLUR3, 4 (once), 5 (attack only) - EF_MAKEBLUR5
	const { enableHalo = false, enableTrail = false, trailLength = 5, blurType = 1 } = options;

	if (!enableHalo && !enableTrail) {
		return;
	}

	if (type === 'shadow') {
		return;
	}

	// -------------------------
	// 1) Halo (second body) - Assumptio
	// -------------------------
	if (enableHalo) {
		const originalR = entity.effectColor[0];
		const originalG = entity.effectColor[1];
		const originalB = entity.effectColor[2];
		const originalA = entity.effectColor[3];

		entity.effectColor[0] = 1.0;
		entity.effectColor[1] = 1.0;
		entity.effectColor[2] = 1.0;
		entity.effectColor[3] = 0.6;

		// Bigger, visible contour
		const haloScale = 1.15;
		const zIndex = SpriteRenderer.zIndex;
		SpriteRenderer.zIndex = zIndex - 100;

		SpriteRenderer.runWithDepth(true, false, false, function () {
			for (let i = 0; i < layers.length; ++i) {
				const oldX = layers[i].scale[0];
				const oldY = layers[i].scale[1];
				layers[i].scale[0] = oldX * haloScale;
				layers[i].scale[1] = oldY * haloScale;
				entity.renderLayer(layers[i], spr, pal, files.size, _position, type, true);
				layers[i].scale[0] = oldX;
				layers[i].scale[1] = oldY;
			}
		});

		SpriteRenderer.zIndex = zIndex;

		// restore
		entity.effectColor[0] = originalR;
		entity.effectColor[1] = originalG;
		entity.effectColor[2] = originalB;
		entity.effectColor[3] = originalA;
	}

	// -------------------------
	// 2) Trail - After-images (MakeBlur variants)
	// -------------------------
	if (enableTrail) {
		// Initialize trail storage for each element type
		if (!entity._trailData) {
			entity._trailData = {};
		}
		if (!entity._trailData[type]) {
			entity._trailData[type] = {
				snapshots: [],
				lastTick: 0
			};
		}

		const trail = entity._trailData[type];
		const now = _frameTick || Date.now();

		// Determine blur type: 1 (standard), 3 (10f), 4 (once), 5 (10f, attack only)
		const interval = entity.isFastMoving ? 30 : blurType === 3 || blurType === 5 ? 560 : 80; // Fast moves capture at 30ms interval
		const maxLen =
			blurType === 4 ? 1 : GraphicsSettings.performanceMode ? Math.floor(trailLength / 2) : trailLength;

		let shouldCapture = false;

		// Snapshot logic
		if (blurType === 1 || blurType === 3) {
			shouldCapture =
				(entity.action === entity.ACTION.WALK || entity.isFastMoving) && now - trail.lastTick > interval;
		} else if (blurType === 4) {
			shouldCapture = trail.snapshots.length === 0;
		} else if (blurType === 5) {
			const isCombat = [
				entity.ACTION.ATTACK,
				entity.ACTION.ATTACK1,
				entity.ACTION.ATTACK2,
				entity.ACTION.ATTACK3,
				entity.ACTION.SKILL
			].includes(entity.action);
			shouldCapture = (isCombat || entity.isFastMoving) && now - trail.lastTick > interval;
		}

		if (shouldCapture) {
			const buffers = acquireSnapshotBuffers();
			buffers.position.set(entity.position);
			buffers._position.set(_position);
			buffers.color.set(entity.effectColor);

			trail.snapshots.unshift({
				position: buffers.position,
				_position: buffers._position,
				color: buffers.color,
				tick: now,
				layers: layers,
				spr: spr,
				pal: pal
			});
			trail.lastTick = now;

			if (trail.snapshots.length > maxLen) {
				const dropped = trail.snapshots.pop();
				releaseSnapshotBuffers(dropped);
			}
		}

		if (trail.snapshots.length) {
			_scratchPosition.set(SpriteRenderer.position);
			const originalZ = SpriteRenderer.zIndex;
			_scratchColor.set(entity.effectColor);

			SpriteRenderer.runWithDepth(true, false, false, function () {
				const duration = blurType === 4 || blurType === 3 ? 800 : 400; // Static image lasts longer
				for (let idx = 0; idx < trail.snapshots.length; idx++) {
					const snp = trail.snapshots[idx];
					const age = now - snp.tick;

					if (age > duration && blurType !== 4) {
						continue;
					}

					let alpha = Math.max(0, 0.4 * (1.0 - age / duration));
					if (alpha <= 0.05 && blurType !== 4) {
						continue;
					}
					if (blurType === 3) alpha *= 2;

					// Set Colors based on mode
					if (blurType !== 1) {
						// MakeBlur3/4/5: White (255, 255, 255)
						entity.effectColor[0] = 1.0;
						entity.effectColor[1] = 1.0;
						entity.effectColor[2] = 1.0;
					}
					entity.effectColor[3] = alpha;

					// Move SpriteRenderer base to ghost world position
					SpriteRenderer.position.set(snp.position);
					SpriteRenderer.zIndex = originalZ - 10 - idx;

					// Render captured layers
					for (let i = 0; i < snp.layers.length; ++i) {
						entity.renderLayer(snp.layers[i], snp.spr, snp.pal, files.size, snp._position, type, false);
					}
				}
			});

			// Restore global/entity state
			SpriteRenderer.position.set(_scratchPosition);
			SpriteRenderer.zIndex = originalZ;
			entity.effectColor.set(_scratchColor);
		}
	}
}

/**
 * Render each Entity elements (body, head, hats, ...)
 *
 * @param {Entity}
 * @param {object} files {spr, act, pal}
 * @param {string} type
 * @param {vec2}   position (reference)
 * @param {boolean} is_main - true if it's the main element (body)
 */
/**
 * The view SpriteLayerRenderer gives OffsetItemPos_GetOffsetForDoram for a Doram player's layer: its three
 * headgears' and its robe's (layerViews 2, 3, 4 and 8), none for the other layers
 *
 * @return {number} the view, 0 for none
 */
export function doramItemView(entity, files, type) {
	if (entity.objecttype !== entity.constructor.TYPE_PC || !DB.isDoram(entity._job)) {
		return 0;
	}
	if (type === 'robe') {
		return entity.robe | 0;
	}
	if (type !== 'head' || !entity.files) {
		return 0;
	}
	if (files === entity.files.accessory) {
		return entity.accessory | 0;
	}
	if (files === entity.files.accessory2) {
		return entity.accessory2 | 0;
	}
	if (files === entity.files.accessory3) {
		return entity.accessory3 | 0;
	}
	return 0;
}

const renderElement = (function renderElementClosure() {
	const _position = new Int32Array(2);

	return function _renderElement(entity, files, type, position, is_main) {
		let isBlendModeOne = false;

		// Nothing to render
		if (typeof files === 'undefined' || !files.spr || !files.act) {
			return;
		}

		// Get back sprite and act
		const spr = Client.loadFile(files.spr);
		const act = Client.loadFile(files.act);

		// Not loaded yet
		if (!spr || !act) {
			return;
		}

		// If palette, load palette, else get back sprite palette
		const pal = (files.pal && Client.loadFile(files.pal)) || spr;

		// Obtain animations from the action and direction.
		const safeAction = entity.action < 0 ? entity.ACTION.IDLE : entity.action;
		const safeDir = Number.isFinite(entity.direction) ? entity.direction : 0;
		const actionIdx = (safeAction * 8 + ((((Camera.direction + safeDir) % 8) + 8) % 8)) % act.actions.length;
		const action = act.actions[actionIdx];
		if (!action || !action.animations || !action.animations.length) {
			return;
		}

		// Find animation
		const animActionId = entity.action;
		const sliceStart =
			typeof entity.animation.startFrame === 'number' ? entity.animation.startFrame : entity.animation.frame;
		const sliceLength = entity.animation.length;
		const baseSpeed = act.actions[0] ? getRawActionSpeed(act.actions[0]) : 0;
		const now = _frameTick || Date.now();
		let animation_id = calcAnimation(entity, action, type, Math.max(0, now - entity.animation.tick), baseSpeed);
		// Standing or sitting, every layer shows the body's frame, the head direction (CPc curMotion = headDir), and
		// a layer with fewer frames than that is not drawn (SpriteLayerDrawing.cpp): a one-frame headgear hides
		// while the head is turned
		if (
			entity.headDir > 0 &&
			type !== 'body' &&
			type !== 'shadow' &&
			entity.objecttype === entity.constructor.TYPE_PC &&
			(entity.action === entity.ACTION.IDLE || entity.action === entity.ACTION.SIT) &&
			!entity.animation.sequence &&
			entity.headDir >= action.animations.length
		) {
			return;
		}
		// a headgear or robe with N times the head's frames plays its own N frames for each of the head's
		if ((type === 'head' && files !== entity.files.head) || type === 'robe') {
			const synced = syncedFrame(entity, act, action, type === 'robe', now);
			if (synced >= 0) {
				animation_id = synced;
			}
		}
		const animation = action.animations[animation_id];
		if (!animation) {
			return;
		}

		// The robe asks the client lua with the body's action and frame
		if (type === 'body') {
			const motion = entity._bodyMotion || (entity._bodyMotion = [0, 0]);
			motion[0] = (entity.action * 8 + ((Camera.direction + entity.direction + 8) % 8)) % act.actions.length;
			motion[1] = animation_id;
		}
		const layers = animation.layers;

		// Play sound (sweep skipped frames within the active playback slice on body to match CRenderObject::PlayFrameSounds)
		if (type === 'body' && typeof entity.sound.playRange === 'function') {
			entity.sound.playRange(act, action, animActionId, animation_id, sliceStart, sliceLength);
		} else if (animation.sound > -1) {
			entity.sound.play(act.sounds[animation.sound], animActionId, animation_id);
		}

		_position[0] = 0;
		_position[1] = 0;

		if (animation.pos.length && !is_main) {
			_position[0] = position[0] - animation.pos[0].x;
			_position[1] = position[1] - animation.pos[0].y;
		}

		// A Doram's headgear and robe sit where the client's lua puts them (SpriteLayerRenderer::GetItemOffset)
		const itemView = doramItemView(entity, files, type);
		if (itemView > 0) {
			const direction = DoramItemOffset.itemDirection(
				(Camera.direction + entity.direction + 8) % 8,
				entity.headDir | 0
			);
			const shift = DoramItemOffset.offset(itemView, direction, entity._sex);
			if (shift) {
				_position[0] += shift[0];
				_position[1] += shift[1];
			}
		}

		// Check if special body effect and enable the correct blend mode
		const hasBerserkOrMarionette =
			(type !== 'shadow' && entity.getOpt3(StatusConst.Status.BERSERK)) ||
			entity.getOpt3(StatusConst.Status.MARIONETTE);

		if (hasBerserkOrMarionette) {
			isBlendModeOne = true;
		}

		// Trail / Blur variations
		const isBUNSIN = entity.getOpt3(StatusConst.Status.NJ_BUNSINJYUTSU);
		const isENERGYCOAT = entity.getOpt3(StatusConst.Status.ENERGYCOAT);
		const isQUICKEN = entity.virtue & StatusConst.OPT3.QUICKEN;
		const isOVERTHRUST = entity.getOpt3(StatusConst.Status.OVERTHRUST);
		const isEXPLOSIONSPIRITS = entity.getOpt3(StatusConst.Status.EXPLOSIONSPIRITS);
		const isBERSERK = entity.getOpt3(StatusConst.Status.BERSERK);

		const enableHalo = entity.getOpt3(StatusConst.Status.ASSUMPTIO) || !!entity._enableHalo;
		const enableTrail =
			isENERGYCOAT ||
			isBUNSIN ||
			isQUICKEN ||
			isOVERTHRUST ||
			isEXPLOSIONSPIRITS ||
			isBERSERK ||
			!!entity._fastMoveTrail ||
			!!entity._enableTrail;

		if (enableHalo || enableTrail) {
			const blurType = isBUNSIN ? 5 : entity._blurType || 1;
			if (EntityComposer.active) {
				EntityComposer.suspend(() =>
					renderSecondBody(entity, layers, spr, pal, files, type, _position, {
						enableHalo,
						enableTrail,
						blurType
					})
				);
			} else {
				renderSecondBody(entity, layers, spr, pal, files, type, _position, {
					enableHalo,
					enableTrail,
					blurType
				});
			}
		}

		// Split images some cast effects put on the caster (CasterMarks.js)
		if (type !== 'shadow' && type !== 'cartshadow' && entity._splitImageAge >= 0) {
			if (EntityComposer.active) {
				EntityComposer.suspend(() => renderCasterMarks(entity, layers, spr, pal, files, _position));
			} else {
				renderCasterMarks(entity, layers, spr, pal, files, _position);
			}
		}

		// render.flags an effect sets on the actor (or CasterMarks' marks): bit 1 draws the sprite adding light
		// (DrawQuad blend 5), bit 8 adds the glow copies (renderPulseGlow). A player's are its body, head and
		// headgear (layers 0-4, CPc::ApplyLayerEffects); any other actor's are all its layers (DrawSpriteEffects)
		const isPc = entity.objecttype === entity.constructor.TYPE_PC;
		const flagged = type !== 'shadow' && type !== 'cartshadow' && (!isPc || type === 'body' || type === 'head');
		// CGameActor::UpdateStateEffects clears them on every tick of the actor's own, effect or not: here an
		// effect's tick does it, so once two client ticks (24 ms) pass with no effect on the actor ticking, none
		// sets them any more (Berserk's EF_REDBODY over, its added light stayed on the body)
		const effectRender = entity._effectActor && entity._effectActor.render;
		if (effectRender && effectRender.flagsResetPending === 1 && now - effectRender.flagsPendingSince > 48) {
			effectRender.flags = 0;
			effectRender.flagsResetPending = 0;
		}
		const actorFlags = flagged && entity._effectActor ? entity._effectActor.render.flags | 0 : 0;
		const addedBody = flagged && ((actorFlags & 1) !== 0 || entity._additiveBody > 0);
		const pulseGlow =
			flagged && ((actorFlags & 8) !== 0 || entity._castGlow > 0) && (!isPc || (actorFlags & 0x30000) === 0);

		// the outline colour (Pulse of Madness), before the layers: a player's body and head, a form's body only
		const outline = isPc && entity._effectActor ? entity._effectActor.outlineColor | 0 : 0;
		if (outline && (type === 'body' || type === 'head')) {
			const form = !!(entity._active_monster_transform || entity._monster_transform || entity._job_transform);
			// a layer's outline is skipped while an effect hides the sprite (render.flags 0x30000)
			if ((form && type === 'body') || (!form && (actorFlags & 0x30000) === 0)) {
				if (EntityComposer.active) {
					EntityComposer.suspend(() =>
						renderOutline(entity, layers, spr, pal, files, _position, outline, form)
					);
				} else {
					renderOutline(entity, layers, spr, pal, files, _position, outline, form);
				}
			}
		}

		// Render all frames
		const blendOne = isBlendModeOne || addedBody;
		if (addedBody && EntityComposer.active) {
			// the composite is drawn blending normally: an added layer is drawn on its own
			EntityComposer.suspend(() => {
				for (let i = 0, count = layers.length; i < count; ++i) {
					entity.renderLayer(layers[i], spr, pal, files.size, _position, type, blendOne);
				}
			});
		} else {
			for (let i = 0, count = layers.length; i < count; ++i) {
				entity.renderLayer(layers[i], spr, pal, files.size, _position, type, blendOne);
			}
		}

		if (pulseGlow) {
			const copies = layers.map(layer => ({
				...layer,
				scale: [layer.scale[0], layer.scale[1]],
				pos: [layer.pos[0], layer.pos[1]]
			}));
			const at = [_position[0], _position[1]];
			EntityComposer.defer(() =>
				SpriteRenderer.runWithDepth(true, false, false, () => {
					const zIndex = SpriteRenderer.zIndex;
					SpriteRenderer.zIndex = zIndex + 100;
					renderPulseGlow(entity, copies, spr, pal, files, at, isPc);
					SpriteRenderer.zIndex = zIndex;
				})
			);
		}

		// EF_ASURABODY (soul link): the client's blue additive outline, after the layer
		if (entity._asuraStart != null && type !== 'shadow' && type !== 'cartshadow') {
			// drawn over the composed character, as the client's additive pass is; the layers are copied, as the
			// frame's own may change before then
			const copies = layers.map(layer => ({
				...layer,
				scale: [layer.scale[0], layer.scale[1]],
				pos: [layer.pos[0], layer.pos[1]]
			}));
			const at = [_position[0], _position[1]];
			// the client's additive queue tests depth but never writes it; the copies lie in the composite's plane,
			// so they are moved clearly in front of it (the usual zIndex step is under the depth buffer's precision
			// there and the head's copies failed the test)
			EntityComposer.defer(() =>
				SpriteRenderer.runWithDepth(true, false, false, () => {
					const zIndex = SpriteRenderer.zIndex;
					SpriteRenderer.zIndex = zIndex + 100;
					renderAsuraOutline(entity, copies, spr, pal, files, at);
					SpriteRenderer.zIndex = zIndex;
				})
			);
		}

		// Save reference: the body's anchor, which the head and hats hang from
		if (is_main && type === 'body' && animation.pos.length) {
			position[0] = animation.pos[0].x;
			position[1] = animation.pos[0].y;
			const anchor = entity._bodyAnchor || (entity._bodyAnchor = [0, 0]);
			anchor[0] = position[0];
			anchor[1] = position[1];
		}
	};
})();

/**
 * Resolve raw ACT speed in 24ms ticks (clamped >= 1.0, fallback 4.0)
 * matching CActRes::Speed (ActionResource.cpp:292-298) & CRenderObject::SetAction (RenderObject.cpp:500-516).
 *
 * @param {object} act
 * @returns {number}
 */
function getRawActionSpeed(act) {
	if (act && typeof act.speed === 'number' && act.speed > 0) {
		return Math.max(act.speed, 1.0);
	}
	if (act && typeof act.delay === 'number' && act.delay > 0) {
		return Math.max(act.delay / ACT_TICK_MS, 1.0);
	}
	return 4.0;
}

/**
 * Get animation frame delay in milliseconds
 * TODO: search how works the delay on walk and aspd.
 *
 * @param {string} type
 * @param {object} entity
 * @param {object} act
 * @param {number} [baseSpeed]
 * @returns {number} delay in ms
 */
function getAnimationDelay(type, entity, act, baseSpeed) {
	// Desktop MET_WARG / MET_BABY_WARG (MsgEffect.cpp:295, 1818):
	// Uses actRes->Speed(0) directly on 16ms CMsgEffect ticks for all actions (IDLE, WALK, ATTACK, HURT, DIE).
	if (entity.objecttype === entity.constructor.TYPE_WUG) {
		const rawSpeed = baseSpeed || getRawActionSpeed(act);
		return Math.max(rawSpeed * MSGEFFECT_TICK_MS, MSGEFFECT_TICK_MS);
	}

	const anim = entity.animation;
	if (anim && typeof anim.overrideSpeed === 'number' && anim.overrideSpeed > 0) {
		return anim.overrideSpeed * ACT_TICK_MS;
	}

	const rawSpeed =
		typeof entity._bodyActionRawSpeed === 'number' && entity._bodyActionRawSpeed > 0
			? entity._bodyActionRawSpeed
			: getRawActionSpeed(act);
	const scale = anim && typeof anim.speedScale === 'number' && anim.speedScale > 0 ? anim.speedScale : 1.0;

	return rawSpeed * scale * ACT_TICK_MS;
}

/**
 * Calculate animations
 */
function calcAnimation(entity, act, type, tick, baseDelay) {
	// Fix for shadow
	if (type === 'shadow') {
		return 0;
	}

	// To avoid look up
	const ACTION = entity.ACTION;
	const action = entity.action;
	const animation = entity.animation;
	let animCount = act.animations.length;
	const animSize = animCount;
	const animLastIndex = animSize - 1;
	const isIdle = action === ACTION.IDLE || action === ACTION.SIT;
	let delay = getAnimationDelay(type, entity, act, baseDelay);
	// CRenderObject::SetAction: render.speed is the body action's CActRes::Speed (roBrowser keeps it × 25
	// as `delay`), at least 1. ReceiveNotifySkill holds some hits by it (Ray of Genesis, Metallic Sound).
	if (type === 'body' && act.delay > 0) {
		entity._renderSpeed = Math.max(Math.fround(act.delay / 25), 1);
	}
	let headDir = 0;
	let anim = 0;

	// CRenderObject::SetFrameSequence / SetAnimationSequence: one frame per interval, the last held when the
	// schedule ends (or looped); the client sets curMotion for every layer, the stand's frames included
	if (animation.sequence) {
		const sequence = animation.sequence;
		const step = Math.floor(tick / sequence.interval);
		const index = sequence.loop ? step % sequence.frames.length : Math.min(step, sequence.frames.length - 1);
		return Math.min(sequence.frames[index], animLastIndex);
	}

	//overrides
	if (animation.length) {
		animCount = animation.length;
	}
	if (animation.speed) {
		delay = animation.speed;
	}

	// Get rid of doridori

	if (
		(type === 'body' || type === 'robe') &&
		(entity.objecttype === entity.constructor.TYPE_PC || entity.objecttype === entity.constructor.TYPE_MERC) &&
		isIdle
	) {
		if (entity.headDir <= animLastIndex) {
			return entity.headDir;
		}
		return animLastIndex;
	}

	// If hat/hair, divide to 3 since there is doridori include
	// TODO: fixed, just on IDLE and SIT ?
	if (
		type === 'head' &&
		(entity.objecttype === entity.constructor.TYPE_PC || entity.objecttype === entity.constructor.TYPE_MERC) &&
		isIdle
	) {
		animCount = Math.floor(animCount / 3);
		headDir = entity.headDir <= animLastIndex ? entity.headDir : animLastIndex;
	}

	// Don't play (or motion frozen by FASTMOVE / STOPMOVE / status), so stop at the current frame.
	if (animation.play === false || entity.isMotionFreezed) {
		if (entity.objecttype === entity.constructor.TYPE_FALCON && animation.frame >= animSize) {
			// Matches CActRes::Frame (ActionResource.cpp:310-315): out-of-range curMotion (e.g. glide frame 8) falls back to frame 0
			return 0;
		}
		anim += animCount * headDir; // get rid of doridori
		anim += animation.frame; // set frame
		anim %= animSize; // avoid overflow

		return anim;
	}

	// Distance-driven walk animation to keep motion synced to ground distance.
	// Matches official client CGameActor::ProcessMotionWithDist (GameActor.cpp:742):
	// floor(dist * cellSize(5.0) * 0.37 * 4.0 / render.speed) % motionCount
	// Desktop MET_BIRD (TYPE_FALCON) and MET_WARG (TYPE_WUG) animate by tick/speed instead of distance;
	// MET_CART (TYPE_CART) uses 0.23 stride factor (MsgEffect.cpp:1519).
	if (
		action === ACTION.WALK &&
		entity.walk &&
		entity.objecttype !== entity.constructor.TYPE_FALCON &&
		entity.objecttype !== entity.constructor.TYPE_WUG
	) {
		let motionCount = animCount || 1;
		if (animation.length) {
			motionCount = animation.length;
		}
		motionCount = Math.max(motionCount, 1);

		// Raw ACT speed (clamped >= 1.0) in 24ms ticks (prefer body speed for PC/Merc layers).
		// Cache a shared walk phase per render tick so all parts stay in step.
		const motionSpeed =
			typeof entity._bodyActionRawSpeed === 'number' && entity._bodyActionRawSpeed > 0
				? entity._bodyActionRawSpeed
				: getRawActionSpeed(act);
		const distFactor =
			entity.objecttype === entity.constructor.TYPE_CART ? CART_DIST_TO_MOTION : WALK_DIST_TO_MOTION;
		let phase;
		const nowTick = _frameTick || Date.now();
		const havePhaseThisTick =
			entity.walk._motionPhaseTick === nowTick && typeof entity.walk._motionPhase === 'number';
		const isBodyPart = type === 'body';

		// Body is authoritative for motionSpeed; recompute when we render it.
		if (!havePhaseThisTick || isBodyPart) {
			phase = (entity.walk.dist * distFactor) / motionSpeed;
			entity.walk._motionPhase = phase;
			entity.walk._motionPhaseTick = nowTick;
		} else {
			phase = entity.walk._motionPhase;
		}

		let motion = Math.floor(phase);
		motion %= motionCount;
		motion += motionCount * headDir; // keep head dir offset handling consistent
		motion += animation.frame;
		motion %= animSize;

		return motion;
	}

	// Repeatable
	if (animation.repeat) {
		anim = Math.floor(tick / delay);

		entity.sound.freeOnAnimationEnd(anim, animCount);

		anim %= animCount;
		anim += animCount * headDir; // get rid of doridori
		anim += animation.frame; // don't forget the previous frame
		anim %= animSize; // avoid overflow

		return anim;
	}

	// No repeat (MT_ONETIME — matches CRenderObject::ProcessMotion in RenderObject.cpp:331-361)
	const safeCount = Math.max(animCount, 1);
	const safeTick = Math.max(0, tick);
	const progress = safeTick / delay;
	const step = Math.floor(progress);
	const normProgress = progress / safeCount;
	const finishThreshold =
		typeof animation.motionFinishThreshold === 'number' && animation.motionFinishThreshold > 0
			? animation.motionFinishThreshold
			: 1.0;

	let frameOffset = step % safeCount;
	if (normProgress >= 1.0) {
		frameOffset = safeCount - 1;
	}

	anim = frameOffset;
	anim += safeCount * headDir; // get rid of doridori
	anim += animation.frame; // previous frame
	anim %= animSize; // avoid overflow

	const lastFrame = animation.frame + safeCount - 1;

	if (type === 'body' && normProgress >= finishThreshold) {
		const finalFrame = Math.min(lastFrame, animSize - 1);
		anim = finalFrame;
		if (entity._deferNextAction) {
			entity._pendingFinish = {
				frame: finalFrame,
				next: animation.next || null
			};
		} else {
			animation.frame = finalFrame;
			animation.play = false;
			if (animation.next) {
				entity.setAction(animation.next);
			}
		}
	}

	return Math.max(0, Math.min(anim, animSize - 1));
}

/**
 * CSession::GetSyncedFrame: a layer whose action has N times the head's frames (N > 1) shows, for the body's
 * frame f, frame f * N plus the time since the motion started in steps of its own speed, modulo N
 * (SpriteLayerRenderer for the headgears, DrawRobe for the robe, which counts f as 0 in actions 0-7 and 16-22)
 *
 * @param {Entity} entity
 * @param {object} act the layer's act
 * @param {object} action the layer's action
 * @param {boolean} robe
 * @param {number} now ms
 * @returns {number} the frame, -1 when the layer is not synced
 */
export function syncedFrame(entity, act, action, robe, now) {
	const head = entity.files && entity.files.head;
	const headAct = head && head.act && Client.loadFile(head.act);
	if (!headAct || !headAct.actions || !headAct.actions.length) {
		return -1;
	}
	const index = act.actions.indexOf(action);
	const headAction = headAct.actions[index % headAct.actions.length];
	const baseCount = headAction ? headAction.animations.length : 0;
	const count = action.animations.length;
	if (baseCount <= 0 || count <= 0 || baseCount >= count || count % baseCount !== 0) {
		return -1;
	}
	const ratio = count / baseCount;
	// CActRes::Speed is the file's factor (roBrowser keeps it × 25 as `delay`), taken as an int
	let speed = Math.trunc(Math.fround(action.delay / 25));
	if (speed === 0) {
		speed = 4;
	}
	const elapsed = Math.fround((now - entity.animation.tick) / 24);
	let baseFrame = entity._bodyMotion ? entity._bodyMotion[1] : 0;
	// DrawRobe: actions 0-7 and 16-22 (the client's own range)
	if (robe && ((index >= 0 && index < 8) || (index >= 16 && index <= 22))) {
		baseFrame = 0;
	}
	const frame = (Math.trunc(elapsed / speed) % ratio) + ratio * baseFrame;
	return Math.min(frame, count - 1);
}

/**
 * Render ROSprite Render
 *
 * @param {object} layer structure
 * @param {object} spr sprite structure
 * @param {object} pal palette structure
 * @param {float}  sprite size
 * @param {Array} pos [x,y] where to render the sprite
 * @param {string} type
 * @param {boolean} isBlendModeOne
 */
function renderLayer(layer, spr, pal, size, pos, type, isBlendModeOne) {
	// If there is nothing to render
	if (layer.index < 0) {
		return;
	}

	SpriteRenderer.image.palette = null;
	SpriteRenderer.sprite = spr.frames[layer.index];
	SpriteRenderer.palette = pal.palette;

	let index = layer.index + 0;
	const is_rgba = layer.spr_type === 1 || spr.rgba_index === 0;

	if (!is_rgba) {
		SpriteRenderer.image.palette = pal.texture;
		SpriteRenderer.image.size[0] = 2 * spr.frames[index].width;
		SpriteRenderer.image.size[1] = 2 * spr.frames[index].height;
	}

	// RGBA is at the end of the spr.
	else if (layer.spr_type === 1) {
		index += spr.old_rgba_index;
	}

	if (!spr.frames[index]) {
		console.warn('[renderLayer] - Frame index ' + index + ' not found in sprite');
		return;
	}

	const frame = spr.frames[index];
	let width = frame.width;
	let height = frame.height;

	// Apply the scale
	width *= layer.scale[0] * size;
	height *= layer.scale[1] * size;

	// Get the entity bounding rect
	if (type === 'body') {
		const w = (frame.originalWidth * layer.scale[0] * size) / 2;
		const h = (frame.originalHeight * layer.scale[1] * size) / 2;

		this.boundingRect.x1 = Math.min(this.boundingRect.x1, layer.pos[0] + pos[0] - w);
		this.boundingRect.y1 = Math.max(this.boundingRect.y1, -(layer.pos[1] + pos[1]) + h);
		this.boundingRect.x2 = Math.max(this.boundingRect.x2, layer.pos[0] + pos[0] + w);
		this.boundingRect.y2 = Math.min(this.boundingRect.y2, -(layer.pos[1] + pos[1]) - h);
		this.bodyHeight = height;
	}

	if (type === 'robe') {
		this.robeHeight = height + layer.pos[1];
	}

	// Image inverted
	if (layer.is_mirror) {
		width = -width;
	}

	// copy color
	if (type !== 'shadow') {
		SpriteRenderer.color[0] = layer.color[0] * this.effectColor[0];
		SpriteRenderer.color[1] = layer.color[1] * this.effectColor[1];
		SpriteRenderer.color[2] = layer.color[2] * this.effectColor[2];
		SpriteRenderer.color[3] = layer.color[3] * this.effectColor[3];
		// the robe's alpha from transparentItem replaces its cells' own (SpriteLayerRenderer::DrawRobe)
		if (type === 'robe') {
			const robeAlpha = RobeLayer.robeAlpha(this.robe, _frameTick || Date.now());
			if (robeAlpha !== null) {
				SpriteRenderer.color[3] = (robeAlpha / 255) * this.effectColor[3];
			}
		}
	} else {
		SpriteRenderer.color[0] = layer.color[0];
		SpriteRenderer.color[1] = layer.color[1];
		SpriteRenderer.color[2] = layer.color[2];
		SpriteRenderer.color[3] = layer.color[3];
	}

	// apply disappear (not to the shadow: DrawShadow colours it with the cell alone, GameObject.cpp)
	if (this.remove_tick && type !== 'shadow') {
		SpriteRenderer.color[3] *= 1 - ((_frameTick || Date.now()) - this.remove_tick) / this.remove_delay;
	}

	// Store shader info
	SpriteRenderer.angle = layer.angle;
	SpriteRenderer.size[0] = width;
	SpriteRenderer.size[1] = height;
	SpriteRenderer.offset[0] = layer.pos[0] + pos[0];
	SpriteRenderer.offset[1] = layer.pos[1] + pos[1];
	SpriteRenderer.xSize = this.xSize;
	SpriteRenderer.ySize = this.ySize;
	// DrawShadow scales by the distance alone: a baby's shadow is not made smaller with its sprite, nor a
	// champion's larger
	if (type === 'shadow' && this._jobSpriteScale) {
		const spriteScale = this._jobSpriteScale * (this._championSize || 1);
		SpriteRenderer.xSize /= spriteScale;
		SpriteRenderer.ySize /= spriteScale;
	}
	// Avoid triggering lazy per-frame WebGLTexture upload when SpriteBatch + SpriteAtlas handles the frame
	SpriteRenderer.image.texture = SpriteBatch.active ? frame._texture || null : frame.texture;
	SpriteRenderer.image.spr = spr;
	SpriteRenderer.image.frame = frame;

	// Collect player layers so the composed character is submitted once.
	if (EntityComposer.capture(this, frame, pal.palette, SpriteRenderer.offset)) return;

	// Draw Sprite
	SpriteRenderer.render(isBlendModeOne);
}

/**
 * Export
 */
export default function Init() {
	this.render = render;
	this.renderLayer = renderLayer;
	this.renderEntity = renderEntity;
}

export { calcAnimation, getAnimationDelay, getRawActionSpeed };
