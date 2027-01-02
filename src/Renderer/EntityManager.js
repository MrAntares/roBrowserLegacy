/**
 * @module Renderer/EntityManager
 *
 * Manage Entity
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

// Load dependencies
import Session from 'Engine/SessionStorage.js';
import Entity from './Entity/Entity.js';
import SpriteRenderer from './SpriteRenderer.js';
import Mouse from 'Controls/MouseEventHandler.js';
import KEYS from 'Controls/KeyEventHandler.js';
import PathFinding from 'Utils/PathFinding.js';
import GraphicsSettings from 'Preferences/Graphics.js';
import Altitude from 'Renderer/Map/Altitude.js';
import GR2ModelRenderer from 'Renderer/GR2/GR2ModelRenderer.js';
import EntityComposer from 'Renderer/Entity/EntityComposer.js';
import EntityOverlay from 'Renderer/Entity/EntityOverlay.js';
import StatusState from 'DB/Status/StatusState.js';
import PerfProbe from 'Core/PerfProbe.js';
const _list = [];

/**
 * Release an entity's GR2 model instance (if any) at the true-removal sites, so a
 * removed mob leaves no ghost in the renderer's instance list. Idempotent.
 * @param {Entity} entity
 */
function releaseGr2(entity) {
	if (entity.gr2Model) {
		GR2ModelRenderer.detach(entity.gr2Model);
		entity.gr2Model = null;
	}
}

/** the effect engine's release (RagEffectRenderer releaseActor), set when it binds */
let _releaseEffects = null;

/**
 * An actor's destruction at the true-removal sites: a vanish (AM_OUTOFSIGHT) only hides the actor;
 * the client deletes it when the vanish ends (a corpse when its fade ends), and its destructor sends
 * AM_MASTER_DEAD to the effects it launched, so the ones that loop until their master goes end then
 * @param {Entity} entity
 */
function releaseEffects(entity) {
	if (_releaseEffects && entity._effectActor) {
		_releaseEffects(entity);
	}
}

/**
 * @param {function(Entity)} release
 */
function setEffectRelease(release) {
	_releaseEffects = release;
}

// O(1) GID lookup map
const _gidMap = new Map();

// Stationary actor cell registry (as the client keeps it)
const _actorPosMap = new Map();

function registerPos(gid, x, y) {
	if (gid === undefined || gid === null || gid < 0) {
		return;
	}
	const entry = _actorPosMap.get(gid);
	if (entry) {
		entry[0] = x | 0;
		entry[1] = y | 0;
	} else {
		_actorPosMap.set(gid, [x | 0, y | 0]);
	}
}

function unregisterPos(gid) {
	_actorPosMap.delete(gid);
}

function isRegisterCell(x, y) {
	const cx = x | 0;
	const cy = y | 0;
	for (const [gid, pos] of _actorPosMap.entries()) {
		if (pos[0] === cx && pos[1] === cy) {
			if (Session.Entity && gid === Session.Entity.GID) {
				continue;
			}
			const actor = getEntity(gid);
			if (!actor) {
				return true;
			}
			if (actor.action !== actor.ACTION.DIE && !(actor._effectState & StatusState.EffectState.HIDE)) {
				return true;
			}
		}
	}
	return false;
}

// Sort optimization flags
let _renderSortDirty = true;
let _renderFrameCounter = 0;
let _pickSortDirty = true;
let _pickList = [];
let _lastSupportPriority = false;

/**
 * Find an Entity and return it directly via Map lookup (O(1))
 *
 * @param {number} gid
 * @returns {object|null} Entity
 */
function getEntityByGID(gid) {
	if (gid < 0) {
		return null;
	}
	return _gidMap.get(gid) || null;
}

/**
 * Find an Entity and return its index
 *
 * @param {number} aid
 * @returns {number} position
 */
function getEntityIndexBy(getter, value) {
	if (value < 0) {
		return -1;
	}

	const count = _list.length;
	for (let i = 0; i < count; ++i) {
		if (getter(_list[i]) === value) {
			return i;
		}
	}

	return -1;
}

/**
 * Fetch all entities using a callback
 *
 * @param {function} callback
 */
function forEach(callback) {
	const count = _list.length;
	for (let i = 0; i < count; ++i) {
		if (callback(_list[i]) === false) {
			return;
		}
	}
}

/**
 * Find an Entity and return it
 *
 * @param {number} gid
 * @returns {object} Entity
 */
function getEntity(gid) {
	// Reason for this check:
	// - Most packets your received is for the main character, so
	//   this check speed up the process.
	// - When you load a map, the main character is not in the list yet
	//   so we skip a lot of vital informations
	if (Session.Entity && Session.Entity.GID === gid) {
		return Session.Entity;
	}

	return getEntityByGID(gid);
}

/**
 * Pending transformations that arrived before entity spawned
 * { GID: { monster_transform: value, active_monster_transform: value, job_transform: value } }
 */
const pendingTransformations = {};

/**
 * Helper to safely store a pending transformation before entity spawns
 *
 * @param {number} aid - Actor ID
 * @param {string} key - transformation property name
 * @param {*} value - transformation value (monster ID, JobId, or null to clear)
 */
function storePendingTransform(aid, key, value) {
	if (!pendingTransformations[aid]) {
		pendingTransformations[aid] = {};
	}
	pendingTransformations[aid][key] = value;
}

/**
 * Clear per-session pending transformation and life caches on logout/disconnect/character switch.
 */
function clearSessionCaches() {
	for (const aid of Object.keys(pendingTransformations)) {
		delete pendingTransformations[aid];
	}
	clearLifeCache();
}

/**
 * Find an Entity via AID and return it
 * Note: Currently Character ID (CID) is stored as AID in Entity
 * Note2: Need to review all AID implementation in both packet and entity
 * @param {number} aid
 * @returns {object} Entity
 */
function getEntityByCID(aid) {
	if (Session.Entity && Session.Entity.AID === aid) {
		return Session.Entity;
	}

	const index = getEntityIndexBy(e => e.AID, aid);
	return index < 0 ? null : _list[index];
}

/**
 * Add or replace entity
 *
 * @param {object} entity
 * @return {object}
 */
function addEntity(entity) {
	const existing = getEntityByGID(entity.GID);
	if (!existing) {
		_list.push(entity);
		_gidMap.set(entity.GID, entity);
		if (
			entity.action !== entity.ACTION.WALK &&
			entity.action !== entity.ACTION.DIE &&
			!entity.isFastMoving &&
			(entity.position[0] !== 0 || entity.position[1] !== 0) &&
			typeof entity.registerPos === 'function'
		) {
			entity.registerPos();
		}
		_renderSortDirty = true;
		_pickSortDirty = true;
		return entity;
	} else {
		existing.set(entity);
		return existing;
	}
}

/**
 * Clean up entities from list
 */
function free() {
	// Iterate a snapshot: Entity.clean() may call removeEntity() on companions
	// (cart/falcon/wug), which splices _list. Entities already released that way
	// (no longer in _list) are skipped so each is released exactly once.
	const snapshot = _list.slice();
	const live = new Set(snapshot);
	for (let i = 0; i < snapshot.length; ++i) {
		const entity = snapshot[i];
		if (!live.has(entity) || !_list.includes(entity)) {
			continue;
		}
		releaseGr2(entity);
		releaseEffects(entity);
		EntityComposer.remove(entity);
		entity.clean();
		live.delete(entity);
	}

	_list.length = 0;
	_gidMap.clear();
	_actorPosMap.clear();
	_over = null;
	_pickList.length = 0;
	_renderSortDirty = true;
	_pickSortDirty = true;
}

/**
 * Remove a GID from the lookup map without removing from render list.
 * Used when entity vanishes (OUTOFSIGHT) so the fade-out animation
 * continues but the GID slot is freed for re-use if entity re-appears.
 * @param {number} gid
 */
function removeGID(gid) {
	_gidMap.delete(gid);
	_actorPosMap.delete(gid);
}

/**
 * Remove an entity
 * @param {number} gid
 */
function removeEntity(gid) {
	const entity = _gidMap.get(gid);

	if (entity) {
		if (entity.cart) {
			removeEntity(entity.cart.GID);
			entity.cart = null;
		}
		if (entity.falcon) {
			removeEntity(entity.falcon.GID);
			entity.falcon = null;
		}
		if (entity.wug) {
			removeEntity(entity.wug.GID);
			entity.wug = null;
		}
		releaseGr2(entity);
		releaseEffects(entity);
		EntityComposer.remove(entity);
		entity.clean();
		_gidMap.delete(gid);
		_actorPosMap.delete(gid);
		const index = _list.indexOf(entity);
		if (index > -1) {
			_list.splice(index, 1);
		}
		_renderSortDirty = true;
		_pickSortDirty = true;
	}
}

/**
 * @let {Entity} mouse over
 */
let _over = null;

/**
 * Return the entity the mouse is over
 */
function getOverEntity() {
	return _over;
}

/**
 * Set over entity
 */
let _saveShift = false;

function setOverEntity(target) {
	const current = _over;

	if (target === current && _saveShift === KEYS.SHIFT) {
		return;
	}

	_saveShift = KEYS.SHIFT;

	if (current) {
		current.onMouseOut();
	}

	if (target) {
		_over = target;
		target.onMouseOver();
	} else {
		_over = null;
	}
}

/**
 * @let {Entity} target
 */
let _focus = null;

/**
 * Return the entity selected by the user
 */
function getFocusEntity() {
	return _focus;
}

/**
 * Set over entity
 * @param {Entity} entity
 */
function setFocusEntity(entity) {
	_focus = entity;
}

/**
 * Sort entities by z-Index
 *
 * @param {Entity} a
 * @param {Entity} b
 */
function sort(a, b) {
	const aGID = typeof a.GID === 'number' ? a.GID : parseInt(a.GID, 10) || 0;
	const bGID = typeof b.GID === 'number' ? b.GID : parseInt(b.GID, 10) || 0;
	const aDepth = a.depth + (aGID % 100) / 1000;
	const bDepth = b.depth + (bGID % 100) / 1000;

	return bDepth - aDepth;
}

let _supportPriority = false;

/**
 * Set reverse priority for entity sorting (for supportive skills)
 * @param {boolean} v
 */
function setSupportPicking(v) {
	if (_supportPriority !== v) {
		_supportPriority = v;
		_pickSortDirty = true;
	}
}

/**
 * Sort entities by z-index and priorities
 *
 * @param {Entity} a
 * @param {Entity} b
 */
function sortByPriority(a, b) {
	let aDepth = a.depth + (!isNaN(a.GID) ? a.GID % 100 : 0) / 1000;
	let bDepth = b.depth + (!isNaN(b.GID) ? b.GID % 100 : 0) / 1000;

	if (_supportPriority) {
		aDepth -= Entity.PickingPriority.Support[a.objecttype] * 100;
		bDepth -= Entity.PickingPriority.Support[b.objecttype] * 100;
	} else {
		aDepth -= Entity.PickingPriority.Normal[a.objecttype] * 100;
		bDepth -= Entity.PickingPriority.Normal[b.objecttype] * 100;
	}

	return aDepth - bDepth;
}

/**
 * Player-relative view-area culling parameters (performance mode only)
 *
 * @returns {object|null} { x, y, viewAreaSq } or null when culling is off
 */
function getCulling() {
	if (!GraphicsSettings.performanceMode || !Session.Entity || !Session.Entity.position) {
		return null;
	}

	return {
		x: Session.Entity.position[0],
		y: Session.Entity.position[1],
		viewAreaSq: GraphicsSettings.viewArea * GraphicsSettings.viewArea
	};
}

/**
 * @param {object|null} culling from getCulling()
 * @param {Entity} entity
 * @returns {boolean} true when the entity is outside the view area
 */
function isCulled(culling, entity) {
	if (!culling) {
		return false;
	}

	const dx = entity.position[0] - culling.x;
	const dy = entity.position[1] - culling.y;
	return dx * dx + dy * dy > culling.viewAreaSq;
}

/**
 * Hide the entity overlays while culled, show them back once drawn
 *
 * @param {Entity} entity
 * @param {boolean} culled
 */
function setCulled(entity, culled) {
	if (entity.culled === culled) {
		return;
	}

	entity.culled = culled;

	const display = culled ? 'none' : '';
	if (entity.life._canvas) entity.life._canvas.style.display = display;
	if (entity.emblem._canvas) entity.emblem._canvas.style.display = display;
	if (entity.battleMark._canvas) entity.battleMark._canvas.style.display = display;
	if (entity.display._canvas) entity.display._canvas.style.display = display;
	if (entity.dialog._canvas) entity.dialog._canvas.style.display = display;
	if (entity.cast._canvas) entity.cast._canvas.style.display = display;
	if (entity.room.node) {
		entity.room.node.ui[0].style.display = display;
	}
}

/**
 * Decide, once per frame and before any pass draws, which entities are out of
 * the view area: their overlays are hidden and every pass skips them
 */
function cull() {
	const culling = getCulling();
	let culledToProcess = null;
	let culledCount = 0;

	for (let i = 0, count = _list.length; i < count; ++i) {
		const entity = _list[i];
		setCulled(entity, isCulled(culling, entity));

		if (entity.culled) {
			culledCount++;
			const isPlayerCompanion =
				entity.GID > 0 && (entity.GID === Session.homunId || entity.GID === Session.mercId);
			const hasPendingDamage = entity.willBeDead || (entity.damageQueue && entity.damageQueue.length > 0);
			const isHurt = entity.action === entity.ACTION.HURT;

			if (isPlayerCompanion || hasPendingDamage || isHurt) {
				if (!culledToProcess) {
					culledToProcess = [];
				}
				culledToProcess.push(entity);
			}
		}
	}

	if (PerfProbe.enabled) {
		PerfProbe.set(PerfProbe.COUNTER.ENTITIES_TOTAL, _list.length);
		PerfProbe.set(PerfProbe.COUNTER.ENTITIES_CULLED, culledCount);
		if (EntityOverlay.layer) {
			PerfProbe.set(PerfProbe.COUNTER.DOM_OVERLAY_NODES, EntityOverlay.layer.childElementCount);
		}
	}

	// Advance pending damage queues / deferred deaths (willBeDead), hurt recovery, and
	// player companion movement even while sprites and overlays are culled so offscreen kills
	// finish dying and are removed on schedule.
	if (culledToProcess) {
		for (let i = 0, count = culledToProcess.length; i < count; ++i) {
			const entity = culledToProcess[i];
			if (
				(entity.willBeDead || (entity.damageQueue && entity.damageQueue.length > 0)) &&
				typeof entity.processDamageMessages === 'function'
			) {
				entity.processDamageMessages();
			}
			const isPlayerCompanion =
				entity.GID > 0 && (entity.GID === Session.homunId || entity.GID === Session.mercId);
			if (
				(isPlayerCompanion || entity.action === entity.ACTION.HURT) &&
				typeof entity.walkProcess === 'function'
			) {
				entity.walkProcess();
			}
		}
	}
}

/**
 * Render all entities (picking or not)
 *
 * @param {object} gl webgl context
 * @param {mat4} modelView
 * @param {mat4} projection
 * @param {object} fog structure
 * @param {object} renderEffects effect entities? true/false
 *
 * Infos: RO Game doesn't seems to render ambiant and diffuse on Sprites
 */
function render(gl, modelView, projection, fog, renderEffects) {
	const tick = Session.getReplayNow();
	const perfOn = PerfProbe.enabled;

	// Stop rendering if no units to render (should never happened...)
	if (!_list.length) {
		// Nothing is drawn, but the composites of the entities that just left
		// still have to be released.
		EntityComposer.endFrame(gl);
		return;
	}

	// Sort only when dirty or every 3 frames to stay responsive to depth changes
	_renderFrameCounter++;
	if (_renderSortDirty || (GraphicsSettings.performanceMode ? _renderFrameCounter >= 6 : _renderFrameCounter >= 3)) {
		const sortT0 = perfOn ? performance.now() : 0;
		_list.sort(sort);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.ENT_SORT, sortT0);
		}
		_renderSortDirty = false;
		_renderFrameCounter = 0;
		_pickSortDirty = true;
	}

	// Use program
	const bindT0 = perfOn ? performance.now() : 0;
	SpriteRenderer.bind3DContext(gl, modelView, projection, fog);
	SpriteRenderer.beginBatch(gl);
	if (perfOn) {
		PerfProbe.endPhase(PerfProbe.PHASE.ENT_BIND, bindT0);
	}

	// Rendering
	try {
		renderList(modelView, projection, renderEffects, tick);
	} finally {
		const flushT0 = perfOn ? performance.now() : 0;
		SpriteRenderer.endBatch();
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.ENT_FLUSH, flushT0);
		}

		// The batch has been drawn: the composite textures that are not used
		// anymore can be released safely now.
		const compEndT0 = perfOn ? performance.now() : 0;
		EntityComposer.endFrame(gl);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.ENT_COMPOSER_END, compEndT0);
		}
	}

	// Clean program
	SpriteRenderer.unbind(gl);
}

/**
 * The entity loop of render()
 */
function renderList(modelView, projection, renderEffects, tick) {
	const perfOn = PerfProbe.enabled;
	let i, count;
	let rendered = 0;

	for (i = 0, count = _list.length; i < count; ++i) {
		if (
			(_list[i].objecttype != _list[i].constructor.TYPE_EFFECT && !renderEffects) ||
			(_list[i].objecttype == _list[i].constructor.TYPE_EFFECT && renderEffects)
		) {
			// Remove from list
			if (_list[i].remove_tick && _list[i].remove_tick + _list[i].remove_delay < tick) {
				const cleanT0 = perfOn ? performance.now() : 0;
				// Remove focus
				const entityFocus = getFocusEntity();
				if (entityFocus && entityFocus.GID === _list[i].GID) {
					entityFocus.onFocusEnd();
					setFocusEntity(null);
				}

				_gidMap.delete(_list[i].GID);
				releaseGr2(_list[i]);
				releaseEffects(_list[i]);
				// The batch is still recording here: the composite texture is
				// released after the flush, not now.
				EntityComposer.remove(_list[i]);
				_list[i].clean();
				_list.splice(i, 1);
				i--;
				count--;
				_pickSortDirty = true;
				if (perfOn) {
					PerfProbe.endPhase(PerfProbe.PHASE.ENT_CLEANUP, cleanT0);
				}
				continue;
			}
			if (_list[i].culled) {
				continue;
			}
			_list[i].render(modelView, projection, tick);
			rendered++;
		}
	}

	if (perfOn) {
		PerfProbe.inc(
			renderEffects ? PerfProbe.COUNTER.EFFECT_ENTITIES_RENDERED : PerfProbe.COUNTER.ENTITIES_RENDERED,
			rendered
		);
	}
}

/**
 * Intersect Entities
 */
function intersect() {
	let i, count;
	let entity;

	// Stop rendering if no units to render (should never happened...)
	if (!_list.length) {
		return;
	}

	// Only re-sort pick list when entities or priority changed
	if (_pickSortDirty || _lastSupportPriority !== _supportPriority) {
		const sortT0 = PerfProbe.enabled ? performance.now() : 0;
		_pickList = _list.slice();
		_pickList.sort(sortByPriority);
		if (PerfProbe.enabled) {
			PerfProbe.endPhase(PerfProbe.PHASE.ENT_PICK_SORT, sortT0);
		}
		_pickSortDirty = false;
		_lastSupportPriority = _supportPriority;
	}

	const x = Mouse.screen.x;
	const y = Mouse.screen.y;

	// Culling for picking
	const doCulling = GraphicsSettings.performanceMode;
	let playerX, playerY, viewAreaSq;
	if (doCulling && Session.Entity && Session.Entity.position) {
		playerX = Session.Entity.position[0];
		playerY = Session.Entity.position[1];
		viewAreaSq = GraphicsSettings.viewArea * GraphicsSettings.viewArea;
	}

	for (i = 0, count = _pickList.length; i < count; ++i) {
		entity = _pickList[i];

		// Culling for picking
		if (doCulling) {
			const dx = entity.position[0] - playerX;
			const dy = entity.position[1] - playerY;
			if (dx * dx + dy * dy > viewAreaSq) {
				continue;
			}
		}

		// Non-pickable entities (and the afterimages client effects leave)
		if (
			entity.isAfterimage ||
			entity.objecttype === Entity.TYPE_EFFECT ||
			entity.objecttype === Entity.TYPE_FALCON ||
			entity.objecttype === Entity.TYPE_WUG ||
			entity.objecttype === Entity.TYPE_CART
		) {
			continue;
		}

		// No picking on dead entites
		if ((entity.action !== entity.ACTION.DIE || entity.objecttype === Entity.TYPE_PC) && entity.remove_tick === 0) {
			if (
				x > entity.boundingRect.x1 &&
				x < entity.boundingRect.x2 &&
				y > entity.boundingRect.y1 &&
				y < entity.boundingRect.y2
			) {
				return entity;
			}
		}
	}

	return null;
}

/**
 * Returns the closest entity to the source entity
 *
 * @param {entity} source entity
 * @param {type} entity type to look for
 */
function getClosestEntity(sourceEntity, type) {
	let closestEntity = false;
	let distance = Infinity;

	const srcX = sourceEntity.position[0];
	const srcY = sourceEntity.position[1];
	const view_range = GraphicsSettings.performanceMode ? GraphicsSettings.viewArea : 20;
	const viewRangeSq = view_range * view_range;

	_list.forEach(entity => {
		if (
			entity.GID !== sourceEntity.GID &&
			entity.objecttype === type &&
			entity.action !== entity.ACTION.DIE &&
			entity.remove_tick === 0
		) {
			const dx = entity.position[0] - srcX;
			const dy = entity.position[1] - srcY;
			const distSq = dx * dx + dy * dy;
			if (distSq > viewRangeSq) {
				return;
			}

			let dst = Infinity;
			if (closestEntity) {
				// Only pathfind if potentially closer than current best
				if (distSq < distance * distance) {
					dst = getPathDistance(sourceEntity, entity);
					if (dst && dst < distance) {
						closestEntity = entity;
						distance = dst;
					}
				}
			} else {
				dst = getPathDistance(sourceEntity, entity);
				if (dst) {
					closestEntity = entity;
					distance = dst;
				}
			}
		}
	});

	return closestEntity;
}

/**
 * Returns the lowest HP entity to the source entity
 *
 * @param {entity} source entity
 * @param {type} entity type to look for
 */
function getLowestHpEntity(sourceEntity, type) {
	let lowestHpEntity = null;
	let lowestHp = Infinity;

	const srcX = sourceEntity.position[0];
	const srcY = sourceEntity.position[1];
	const view_range = GraphicsSettings.performanceMode ? GraphicsSettings.viewArea : 20;
	const viewRangeSq = view_range * view_range;

	_list.forEach(entity => {
		if (
			entity.GID !== sourceEntity.GID &&
			entity.objecttype === type &&
			entity.life &&
			entity.life.hp > 0 &&
			entity.action !== entity.ACTION.DIE &&
			entity.remove_tick === 0
		) {
			const dx = entity.position[0] - srcX;
			const dy = entity.position[1] - srcY;
			const distSq = dx * dx + dy * dy;
			if (distSq > viewRangeSq) {
				return;
			}

			if (entity.life.hp < lowestHp) {
				lowestHp = entity.life.hp;
				lowestHpEntity = entity;
			}
		}
	});

	return lowestHpEntity;
}

/**
 * Returns the distance between two entities based on direct walkpath
 *
 * @param {entity} from entity
 * @param {entity} to entity
 */
function getPathDistance(fromEntity, toEntity) {
	const out = [];
	const count = PathFinding.search(
		fromEntity.position[0] | 0,
		fromEntity.position[1] | 0,
		toEntity.position[0] | 0,
		toEntity.position[1] | 0,
		1,
		out,
		Altitude.TYPE.WALKABLE
	);
	return count;
}

const _lifeCache = new Map();

function storeLife(gid, data) {
	const existing = _lifeCache.get(gid) || {};
	// Merge parcial: só atualiza campos que foram passados (não undefined)
	if (data.hp !== undefined) existing.hp = data.hp;
	if (data.hp_max !== undefined) existing.hp_max = data.hp_max;
	if (data.sp !== undefined) existing.sp = data.sp;
	if (data.sp_max !== undefined) existing.sp_max = data.sp_max;
	if (data.hunger !== undefined) existing.hunger = data.hunger;
	if (data.hunger_max !== undefined) existing.hunger_max = data.hunger_max;
	_lifeCache.set(gid, existing);
}

function getLife(gid) {
	return _lifeCache.get(gid) || null;
}

function removeLife(gid) {
	_lifeCache.delete(gid);
}

function clearLifeCache() {
	_lifeCache.clear();
}

const EntityManager = {
	free: free,
	add: addEntity,
	remove: removeEntity,
	removeGID: removeGID,
	get: getEntity,
	getByCID: getEntityByCID,
	forEach: forEach,

	getOverEntity: getOverEntity,
	setOverEntity: setOverEntity,
	getFocusEntity: getFocusEntity,
	setFocusEntity: setFocusEntity,

	getClosestEntity: getClosestEntity,
	getLowestHpEntity: getLowestHpEntity,

	storeLife: storeLife,
	getLife: getLife,
	removeLife: removeLife,
	clearLifeCache: clearLifeCache,

	registerPos: registerPos,
	unregisterPos: unregisterPos,
	isRegisterCell: isRegisterCell,

	cull: cull,
	render: render,
	intersect: intersect,
	setSupportPicking: setSupportPicking,

	pendingTransformations: pendingTransformations,
	storePendingTransform: storePendingTransform,
	clearSessionCaches: clearSessionCaches,
	setEffectRelease: setEffectRelease
};

/**
 * Get access to manager from Entity object
 */
Entity.Manager = EntityManager;

/**
 * Export
 */
export default EntityManager;
