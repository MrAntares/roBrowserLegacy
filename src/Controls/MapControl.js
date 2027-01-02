/**
 * Controls/MapControl.js
 *
 * Control for keys and input
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import DB from 'DB/DBManager.js';
import UIManager from 'UI/UIManager.js';
import Cursor from 'UI/CursorManager.js';
import Entity from 'Renderer/Entity/Entity.js';
import InputBox from 'UI/Components/InputBox/InputBox.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import Equipment from 'UI/Components/Equipment/Equipment.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';
import SkillTargetSelection from 'UI/Components/SkillTargetSelection/SkillTargetSelection.js';
import Mouse from 'Controls/MouseEventHandler.js';
import Mobile from 'Core/Mobile.js';
import Renderer from 'Renderer/Renderer.js';
import Camera from 'Renderer/Camera.js';
import EntityManager from 'Renderer/EntityManager.js';
import Session from 'Engine/SessionStorage.js';
import Preferences from 'Preferences/Controls.js';
import KEYS from 'Controls/KeyEventHandler.js';
import AIDriver from 'Core/AIDriver.js';
import PACKETVER from 'Network/PacketVerManager.js';
import PACKET from 'Network/PacketStructure.js';
import Network from 'Network/NetworkManager.js';
import Events from 'Core/Events.js';
import CaptchaSelector from 'UI/Components/Captcha/CaptchaSelector.js';
import MovementController from 'Engine/MapEngine/MovementController.js';
import ChatRoom from 'UI/Components/ChatRoom/ChatRoom.js';
import QuickSlot from 'UI/Components/QuickSlot/QuickSlot.js';
import ShortCut from 'UI/Components/ShortCut/ShortCut.js';
import 'Controls/ScreenShot.js';

/**
 * @var {int16[2]} screen position
 */
const _rightClickPosition = new Int16Array(2);

/**
 * @var {boolean} right-click mousedown cancelled an active skill target selection
 */
let _rightClickCancelledSkill = false;

/**
 * @namespace MapControl
 */
class MapControl {
	/**
	 * Callback used when requesting to move somewhere
	 */
	static onRequestWalk() {}

	/**
	 * Callback used when request to stop move
	 */
	static onRequestStopWalk() {}

	/**
	 * Callback used when dropping an item to the map
	 */
	static onRequestDropItem() {}

	/**
	 * Initializing the controller
	 */
	static init() {
		Mobile.init();
		Mobile.onTouchStart = onMouseDown.bind(this);
		Mobile.onTouchEnd = onMouseUp.bind(this);

		// Attach events
		Renderer.canvas.addEventListener('wheel', onMouseWheel);
		Renderer.canvas.addEventListener('dragover', onDragOver);
		Renderer.canvas.addEventListener('drop', onDrop.bind(this));

		window.addEventListener('mousedown', onMouseDown.bind(this));
		window.addEventListener('mouseup', onMouseUp.bind(this));

		// A mouseup released over a UI element can be swallowed by the element's
		// own handler (e.g. scrollbars call stopPropagation), so the bubbling
		// 'mouseup' above never fires and the camera would keep rotating.
		// Listen in the capture phase to always catch the release.
		window.addEventListener('mouseup', onMouseUpCapture, true);
	}
}

/**
 * Stop the camera rotation when the right button is released, even if the
 * release happens over a UI element that swallows the bubbling mouseup event.
 */
function onMouseUpCapture(event) {
	if (event.which !== 3 || !Camera.action.active) {
		return;
	}

	Cursor.setType(Cursor.ACTION.DEFAULT);
	Camera.rotate(false);
}

/**
 * What to do when clicking on the map ?
 */
function onMouseDown(event) {
	const action = (event && event.which) || 1;

	// Skill target selection handles the click itself (right click just cancels it)
	if (Mouse.state === Mouse.MOUSE_STATE.USESKILL) {
		if (action === 3) {
			_rightClickCancelledSkill = true;
		}
		if (SkillTargetSelection.onMapMouseDown(event)) {
			return;
		}
	} else if (action === 3) {
		_rightClickCancelledSkill = false;
	}

	if (!Mouse.intersect) {
		return;
	}

	const entityFocus = EntityManager.getFocusEntity();
	const entityOver = EntityManager.getOverEntity();

	switch (action) {
		// Left click
		case 1:
			MovementController.checkNoMoveTimeout();
			if (!KEYS.SHIFT && KEYS.ALT && !KEYS.CTRL) {
				if (
					entityOver &&
					entityOver != Session.Entity &&
					entityOver.objecttype != Entity.TYPE_EFFECT &&
					entityOver.objecttype != Entity.TYPE_TRAP
				) {
					AIDriver.setmsg(Session.mercId, '3,' + entityOver.GID);
				} else {
					AIDriver.setmsg(Session.mercId, '1,' + Mouse.world.x + ',' + Mouse.world.y);
				}
			} else {
				Session.autoFollow = false;
				_autoFollowTargetGID = -1;
				_autoFollowLostTick = 0;
				Events.clearTimeout(_autoFollowTimer);
				_autoFollowTimer = null;

				let stop = false;
				if (entityOver != Session.Entity) {
					if (entityFocus && entityFocus != entityOver) {
						if (!(Session.TouchTargeting && !entityOver)) {
							entityFocus.onFocusEnd();
							EntityManager.setFocusEntity(null);
						}
					}

					// Entity picking ?
					if (entityOver) {
						stop = stop || entityOver.onMouseDown();
						stop = stop || entityOver.onFocus({ cancelMoveAction: true });
						EntityManager.setFocusEntity(entityOver);

						// Know if propagate to map mousedown
						if (stop) {
							return;
						}
					}
				}

				// Ground click: clear any previously queued player approach action and start walking
				MovementController.clearPlayerMoveAction();
				if (this.onRequestWalk) {
					this.onRequestWalk();
				}
			}
			break;

		// Right Click
		case 3:
			_rightClickPosition[0] = Mouse.screen.x;
			_rightClickPosition[1] = Mouse.screen.y;

			if (Session.captchaGetIdOnFloorClick) {
				CaptchaSelector.requestPlayersIds(Mouse.world.x, Mouse.world.y);
			}

			if (!KEYS.SHIFT && KEYS.ALT && !KEYS.CTRL) {
				Camera.rotate(false);

				if (
					entityOver &&
					entityOver != Session.Entity &&
					entityOver.objecttype != Entity.TYPE_EFFECT &&
					entityOver.objecttype != Entity.TYPE_TRAP
				) {
					AIDriver.setmsg(Session.homunId, '3,' + entityOver.GID);
				} else {
					AIDriver.setmsg(Session.homunId, '1,' + Mouse.world.x + ',' + Mouse.world.y);
				}
			} else {
				if (
					entityOver &&
					entityOver != Session.Entity &&
					entityOver.objecttype != Entity.TYPE_EFFECT &&
					entityOver.objecttype != Entity.TYPE_TRAP
				) {
					if (KEYS.SHIFT) {
						// Shift + Right click on an entity
						Session.autoFollowTarget = entityOver;
						_autoFollowTargetGID = entityOver.GID;
						_autoFollowLostTick = 0;
						Session.autoFollow = true;
						Events.clearTimeout(_autoFollowTimer);
						onAutoFollow();
					}
				}

				// Right click only rotates the camera here.
				Cursor.setType(Cursor.ACTION.ROTATE);
				Camera.rotate(true);
			}
			break;
	}
}

/**
 * What to do when stop clicking on the map ?
 */
function onMouseUp(event) {
	let entity, ET;
	const action = (event && event.which) || 1;

	// Not rendering yet
	if (!Mouse.intersect) {
		return;
	}

	switch (action) {
		// Left click
		case 1:
			// Remove entity picking ?
			entity = EntityManager.getFocusEntity();

			if (entity) {
				ET = entity.constructor;
				entity.onMouseUp();

				const isMobTarget = [ET.TYPE_MOB, ET.TYPE_NPC_ABR, ET.TYPE_NPC_BIONIC].includes(entity.objecttype);
				const isPlayerAttackTarget =
					[ET.TYPE_PC, ET.TYPE_ELEM, ET.TYPE_HOM, ET.TYPE_MERC].includes(entity.objecttype) &&
					!entity.isOwnEntity() &&
					!Session.mapState.isNoLockOn &&
					(entity.canAttackEntity() || Preferences.noshift || KEYS.SHIFT);

				// Touch Targeting retains any selected entity independently of /nc.
				if (
					!Session.TouchTargeting &&
					(Preferences.noctrl === false || (!isMobTarget && !isPlayerAttackTarget))
				) {
					EntityManager.setFocusEntity(null);
					entity.onFocusEnd();
				}
			}

			// stop walking
			if (this.onRequestStopWalk) {
				this.onRequestStopWalk();
			}
			break;

		// Right Click
		case 3: {
			Cursor.setType(Cursor.ACTION.DEFAULT);
			Camera.rotate(false);

			const cancelledSkill = _rightClickCancelledSkill;
			_rightClickCancelledSkill = false;

			// Seems like it's how the official client handle the contextmenu
			// Just check for the same position on mousedown and mouseup
			if (_rightClickPosition[0] === Mouse.screen.x && _rightClickPosition[1] === Mouse.screen.y) {
				if (
					Preferences.quickspell &&
					ShortCut.__active &&
					!cancelledSkill &&
					!KEYS.SHIFT &&
					!KEYS.ALT &&
					!KEYS.CTRL
				) {
					ShortCut.onShortCut({ cmd: 'EXECUTE8' });
					break;
				}

				if (!KEYS.SHIFT) {
					entity = EntityManager.getOverEntity();

					if (entity && entity !== Session.Entity) {
						entity.onContextMenu();
					}
				}
			}
			break;
		}
	}
}

/**
 * Zoom feature
 */
function onMouseWheel(event) {
	if (Mouse.intersect && Preferences.quickspell2 && ShortCut.__active && event.deltaY !== 0) {
		ShortCut.onShortCut({ cmd: event.deltaY < 0 ? 'EXECUTE7' : 'EXECUTE6' });
		return;
	}

	if (Mouse.state === Mouse.MOUSE_STATE.USESKILL) {
		if (event.deltaY < 0) {
			SkillTargetSelection.setSkillLevelDelta(1);
		} else {
			SkillTargetSelection.setSkillLevelDelta(-1);
		}
		return;
	}
	// Zooming on the scene
	const delta = event.deltaY < 0 ? 1 : event.deltaY > 0 ? -1 : 0;

	Camera.setZoom(delta);
}

/**
 * Allow dropping data
 */
function onDragOver(event) {
	event.stopImmediatePropagation();
	event.preventDefault();
}

/**
 * Drop items to the map
 */
function onDrop(event) {
	let data;

	try {
		data = JSON.parse(event.dataTransfer.getData('Text'));
	} catch (e) {
		console.error(e);
	}

	// Stop default behavior
	event.preventDefault();
	event.stopImmediatePropagation();
	if (!data) {
		return;
	}

	// Hacky way to trigger mouseleave (mouseleave isn't
	// triggered when dragging an object).
	// ondragleave event is not relyable to do it (not working as intended)
	if (data.from) {
		const comp = UIManager.getComponent(data.from);
		if (comp && comp.ui) {
			const el = comp.ui[0] || comp.ui;
			el.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
		}
	}

	// A quick slot dragged onto the map (drag from DRAG_QUICKSLOT)
	if (data.from === 'QuickSlot') {
		QuickSlot.onDropOnMap(data);
		return;
	}

	// Just support items ?
	if (data.type !== 'item' || data.from !== 'Inventory') {
		return;
	}

	// Can't drop an item on map if Equipment window is open
	if (Equipment.ui.is(':visible')) {
		ChatBox.addText(DB.getMessage(189), ChatBox.TYPE.ERROR, ChatBox.FILTER.ITEM);
		return;
	}

	// Item Drop Lock
	const InventoryVersion = UIManager.getComponent('Inventory').name;
	if (InventoryVersion !== 'InventoryV0' && Inventory.itemlock === true) {
		return;
	}

	const item = data.data;

	// Have to specify how much
	if (item.count > 1) {
		InputBox.append();
		InputBox.setType('item', false, item.count, item.ITID);
		InputBox.onSubmitRequest = function onSubmitRequest(count) {
			InputBox.remove();
			MapControl.onRequestDropItem(item.index, parseInt(count, 10));
		};
	}

	// Only one, don't have to specify
	else {
		MapControl.onRequestDropItem(item.index, 1);
	}
}

let _autoFollowLostTick = 0;
let _autoFollowTargetGID = -1;
let _autoFollowTimer = null;

/**
 * Auto follow logic (matches the client: 1000ms interval, 10s lost timeout)
 */
function onAutoFollow() {
	_autoFollowTimer = null;
	if (!Session.autoFollow) {
		_autoFollowLostTick = 0;
		_autoFollowTargetGID = -1;
		return;
	}

	const player = Session.Entity;
	const targetRef = Session.autoFollowTarget;
	const targetGID = _autoFollowTargetGID >= 0 ? _autoFollowTargetGID : targetRef ? targetRef.GID : -1;
	const target = targetGID >= 0 ? EntityManager.get(targetGID) : null;
	const now = Date.now();

	if (!target) {
		if (_autoFollowLostTick === 0) {
			_autoFollowLostTick = now;
		}
		if (now - _autoFollowLostTick > 10000) {
			Session.autoFollow = false;
			Session.autoFollowTarget = null;
			_autoFollowTargetGID = -1;
			_autoFollowLostTick = 0;
			return;
		}
		_autoFollowTimer = Events.setTimeout(onAutoFollow, 1000);
		return;
	}

	Session.autoFollowTarget = target;
	_autoFollowLostTick = 0;
	const targetX = target.walk && target.walk.destCellX >= 0 ? target.walk.destCellX : Math.round(target.position[0]);
	const targetY = target.walk && target.walk.destCellY >= 0 ? target.walk.destCellY : Math.round(target.position[1]);

	if (ChatRoom.isOpen || player.action === player.ACTION.SIT) {
		if (player.lookTo(targetX, targetY)) {
			let pkt;
			if (PACKETVER.value >= 20180307) {
				pkt = new PACKET.CZ.CHANGE_DIRECTION2();
			} else {
				pkt = new PACKET.CZ.CHANGE_DIRECTION();
			}
			pkt.headDir = player.headDir;
			pkt.dir = player.direction;
			Network.sendPacket(pkt);
		}
	} else if (!MovementController.hasPendingMoveAction(player, now)) {
		const dest = [0, 0];
		if (MovementController.resolveGroundClickCell(player, targetX, targetY, dest)) {
			MovementController.requestMove(dest[0], dest[1], now);
		}
	}

	_autoFollowTimer = Events.setTimeout(onAutoFollow, 1000);
}

/**
 * Export
 */
export default MapControl;
