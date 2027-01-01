/**
 * Engine/Replay/ReplayPlayer.js
 *
 * Ragnarok Online Replay System — Orchestrator / State Machine
 *
 * Pipeline:
 *   IDLE → LOADING_REPLAY → APPLYING_SESSION → LOADING_MAP
 *        → PLAYING_INITIAL_DATA → INITIAL_DATA_COMPLETE
 *        → PLAYING_PACKET_STREAM → REPLAY_FINISHED
 */

import DB from 'DB/DBManager.js';
import Events from 'Core/Events.js';
import PerfProbe from 'Core/PerfProbe.js';
import Network from 'Network/NetworkManager.js';
import MapRenderer from 'Renderer/MapRenderer.js';
import Session from 'Engine/SessionStorage.js';
import MapEngine from 'Engine/MapEngine.js';
import GuildEngine from 'Engine/MapEngine/Guild.js';
import Player from 'Renderer/Entity/Player.js';
import Entity from 'Renderer/Entity/Entity.js';
import BasicInfo from 'UI/Components/BasicInfo/BasicInfo.js';
import WinStats from 'UI/Components/WinStats/WinStats.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';
import PlayerViewEquip from 'UI/Components/PlayerViewEquip/PlayerViewEquip.js';
import CartItems from 'UI/Components/CartItems/CartItems.js';
import ShortCut from 'UI/Components/ShortCut/ShortCut.js';
import QuickSlot from 'UI/Components/QuickSlot/QuickSlot.js';
import Storage from 'UI/Components/Storage/Storage.js';
import PartyFriends from 'UI/Components/PartyFriends/PartyFriends.js';
import Quest from 'UI/Components/Quest/Quest.js';
import HomunInformations from 'UI/Components/HomunInformations/HomunInformations.js';
import MercenaryInformations from 'UI/Components/MercenaryInformations/MercenaryInformations.js';
import PetInformations from 'UI/Components/PetInformations/PetInformations.js';
import Navigation from 'UI/Components/Navigation/Navigation.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import ReplayControl from 'UI/Components/ReplayControl/ReplayControl.js';
import EntityManager from 'Renderer/EntityManager.js';
import UIManager from 'UI/UIManager.js';
import SoundManager from 'Audio/SoundManager.js';
import BGM from 'Audio/BGM.js';
import Preferences from 'Core/Preferences.js';
import BinaryReader, { SEEK_SET } from 'Utils/BinaryReader.js';
import {
	ReplayState,
	ReplaySpeedRate,
	replayLog,
	ReplayEventSubOpCode,
	WindowIdToComponent
} from 'Engine/Replay/ReplayTypes.js';
import ReplayParser from './ReplayParser.js';
import ReplaySocket from './ReplaySocket.js';

const _euckrDecoder = new TextDecoder('euc-kr');

/**
 * Persistent game windows whose state is hydrated once for the session.
 * Closing them during a replay must toggle visibility rather than calling remove(),
 * which clears item/equip/skill/quest lists.
 */
const PERSISTENT_WINDOWS = new Set([
	'BasicInfo',
	'ChatBox',
	'Inventory',
	'Equipment',
	'SwitchEquip',
	'CartItems',
	'Storage',
	'WinStats',
	'MiniMap',
	'PartyFriends',
	'ShortCut',
	'QuickSlot',
	'SkillList',
	'Guild',
	'WorldMap',
	'Escape',
	'Navigation',
	'Quest',
	'HomunInformations',
	'MercenaryInformations',
	'PetInformations',
	'Clan',
	'Bank',
	'Achievement',
	'AchievementTracing',
	'Rodex',
	'Roulette',
	'CashShop'
]);

function readFixedEucKr(reader, byteLength) {
	const bytes = new Uint8Array(byteLength);
	for (let i = 0; i < byteLength; i++) {
		bytes[i] = reader.readUByte();
	}
	let len = 0;
	while (len < bytes.length && bytes[len] !== 0) {
		len++;
	}
	return _euckrDecoder.decode(bytes.subarray(0, len));
}

function readRestEucKr(reader, byteLength) {
	if (byteLength <= 0) {
		return '';
	}
	return readFixedEucKr(reader, byteLength);
}

/**
 * Synthesize a 29-byte PACKET.ZC.MSG_STATE_CHANGE4 (0x0983) packet.
 */
function buildStateChange4Packet(statusId, aid, state = 1, totalMs = 0, remainMs = 0, vals = [0, 0, 0]) {
	const pkt = new Uint8Array(29);
	const view = new DataView(pkt.buffer);
	view.setUint16(0, 0x0983, true);
	view.setInt16(2, statusId, true);
	view.setUint32(4, aid >>> 0, true);
	view.setUint8(8, state ? 1 : 0);
	view.setUint32(9, totalMs >>> 0, true);
	view.setUint32(13, remainMs >>> 0, true);
	view.setInt32(17, vals[0] || 0, true);
	view.setInt32(21, vals[1] || 0, true);
	view.setInt32(25, vals[2] || 0, true);
	return pkt;
}

export default class ReplayPlayer {
	constructor() {
		this.parser = null;
		this.socket = null;

		// Playback controls
		this.playing = false;
		this.speed = 1.0;
		this.startTime = 0;
		this.lastTickTime = 0;
		this.durationMs = 0;

		// State machine
		this._state = ReplayState.IDLE;

		// Buffers populated by load()
		this._sessionData = null;
		this._itemsBuffer = null;
		this._petBuffer = null;
		this._homunBuffer = null;
		this._mercenaryBuffer = null;
		this._elementalBuffer = null;
		this._statusBuffer = null;
		this._efstListBuffer = [];
		this._hotkeysBuffer = null;
		this._questsBuffer = null;
		this._groupAndFriendsBuffer = null;
		this._memorialDungeonBuffer = null;
		this._entryQueueBuffer = null;
		this._shopsBuffer = null;
		this._navigationBuffer = null;
		this._nameCardBuffer = null;
		this._openWindowsBuffer = [];
		this._windowDragAll = null;
		this._standingPcs = [];
		this._actorStatusChanges = [];
		this._initialBuffer = [];
		this._packetStreamBuffer = [];

		// Playback cursors
		this._streamChunkIndex = 0;
		this._firstStreamTime = 0;
		this._logicalTime = 0;

		// Bound tick handler
		this._onTick = this.tick.bind(this);
		this._animate = false;
		this._rafId = null;
	}

	async load(file) {
		this._setState(ReplayState.LOADING_REPLAY);
		replayLog('[Replay] Loading RRF...');

		const buffer = await file.arrayBuffer();
		this.parser = new ReplayParser(buffer);
		const result = this.parser.parse();

		this._sessionData = result.sessionBuffer;
		this._itemsBuffer = result.itemsBuffer;
		this._petBuffer = result.petBuffer;
		this._homunBuffer = result.homunBuffer;
		this._mercenaryBuffer = result.mercenaryBuffer;
		this._elementalBuffer = result.elementalBuffer;
		this._statusBuffer = result.statusBuffer;
		this._efstListBuffer = result.efstListBuffer || [];
		this._hotkeysBuffer = result.hotkeysBuffer || null;
		this._questsBuffer = result.questsBuffer || null;
		this._groupAndFriendsBuffer = result.groupAndFriendsBuffer || null;
		this._memorialDungeonBuffer = result.memorialDungeonBuffer || null;
		this._entryQueueBuffer = result.entryQueueBuffer || null;
		this._shopsBuffer = result.shopsBuffer || null;
		this._navigationBuffer = result.navigationBuffer || null;
		this._nameCardBuffer = result.nameCardBuffer || result.actorNamesBuffer || null;
		this._openWindowsBuffer = result.openWindowsBuffer || [];
		this._windowDragAll = result.windowDragAllBuffer;
		this._standingPcs = result.standingPcs || [];
		this._actorStatusChanges = result.actorStatusChanges || [];
		this._initialBuffer = result.initialBuffer;
		this._packetStreamBuffer = result.packetStreamBuffer;
		this.durationMs = result.durationMs || 0;

		this._setState(ReplayState.IDLE);

		if (this._packetStreamBuffer.length === 0) {
			throw new Error('The replay contains no recorded packets, the file is truncated or corrupt.');
		}
	}

	start() {
		if (!this.parser || !this._sessionData) {
			console.error('[ReplayPlayer] No replay loaded');
			throw new Error('No replay loaded');
		}

		// Reset cursors (start paused so user presses Play to begin stream playback)
		this._streamChunkIndex = 0;
		this._firstStreamTime = 0;
		this._logicalTime = 0;
		this.playing = false;
		this.startTime = 0;
		this.lastTickTime = Date.now();

		// Isolate persisted live UI preferences and configure replay scene clock
		Preferences.beginReplayIsolation();
		Session.isReplay = true;
		Session.setReplayPaused(false);

		// Install mock socket and register exit / map-load hooks
		if (typeof GuildEngine?.clearReplayEmblems === 'function') {
			GuildEngine.clearReplayEmblems();
		}
		MapEngine.onReplayExit = () => this.stop({ endPreferencesIsolation: false });
		MapEngine.onReplayMapLoad = () => this._mountControlUI();
		Network.setSocketFactory((host, port) => {
			this.socket = new ReplaySocket(host, port);
			return this.socket;
		});

		Network.close();

		// Apply session data BEFORE loading map
		this._applySession();
	}

	pause() {
		if (!this.playing) {
			return;
		}
		this.playing = false;
		Session.setReplayPaused(true);
		this._updateControlUI();
	}

	resume() {
		if (this._state === ReplayState.REPLAY_FINISHED) {
			this.restart();
			return;
		}
		if (this.playing) {
			return;
		}
		Session.setReplayPaused(false);
		this.playing = true;
		this._syncTimeOrigin();
		this._updateControlUI();
	}

	togglePlay() {
		if (this.playing) {
			this.pause();
		} else {
			this.resume();
		}
	}

	increaseSpeed() {
		const idx = ReplaySpeedRate.indexOf(this.speed);
		const nextIdx = idx === -1 ? ReplaySpeedRate.indexOf(1.0) : Math.min(ReplaySpeedRate.length - 1, idx + 1);
		this.setSpeed(ReplaySpeedRate[nextIdx]);
	}

	decreaseSpeed() {
		const idx = ReplaySpeedRate.indexOf(this.speed);
		const prevIdx = idx === -1 ? ReplaySpeedRate.indexOf(1.0) : Math.max(0, idx - 1);
		this.setSpeed(ReplaySpeedRate[prevIdx]);
	}

	setSpeed(speed) {
		this.speed = speed;
		this._syncTimeOrigin();
		this._updateControlUI();
	}

	restart() {
		this.stop({ endPreferencesIsolation: false });
		if (typeof MapEngine.cleanForReplayRestart === 'function') {
			MapEngine.cleanForReplayRestart();
		}
		this.speed = 1.0;
		this.start();
	}

	exit() {
		this.stop({ endPreferencesIsolation: false });
		if (typeof MapEngine.exit === 'function') {
			MapEngine.exit();
		}
	}

	stop({ endPreferencesIsolation = true } = {}) {
		MapEngine.onReplayExit = null;
		MapEngine.onReplayMapLoad = null;
		this.playing = false;
		Events.freeScene();
		Session.resetReplayClock();
		this._animate = false;
		if (this._rafId !== null) {
			cancelAnimationFrame(this._rafId);
			this._rafId = null;
		}
		if (typeof GuildEngine?.clearReplayEmblems === 'function') {
			GuildEngine.clearReplayEmblems();
		}
		if (typeof Navigation?.setTargetCoordinatesText === 'function') {
			Navigation.setTargetCoordinatesText();
		}
		if (typeof ReplayControl?.resetCallbacks === 'function') {
			ReplayControl.resetCallbacks();
		}
		if (ReplayControl && ReplayControl.__loaded) {
			ReplayControl.remove();
		}
		if (endPreferencesIsolation) {
			Preferences.endReplayIsolation();
			BGM.syncVolumeFromPreferences();
			SoundManager.syncVolumeFromPreferences();
		}
		Network.setSocketFactory(null);

		if (this.socket) {
			// Network.close() detaches the socket first, so no disconnect dialog pops up
			Network.close();
			this.socket = null;
		}

		if (this._state !== ReplayState.REPLAY_FINISHED) {
			this._setState(ReplayState.IDLE);
		}
	}

	/**
	 * Recompute the wall clock origin so playback continues from the logical time
	 * reached so far. Inverse of the formula used in _tickPacketStream().
	 */
	_syncTimeOrigin() {
		const firstStreamTime = this._firstStreamTime || 0;
		const logicalTime = Math.max(this._logicalTime || 0, firstStreamTime);
		this.startTime = Date.now() - (logicalTime - firstStreamTime) / this.speed;
	}

	_setState(newState) {
		this._state = newState;
	}

	_mountControlUI() {
		ReplayControl.onTogglePlay = () => this.togglePlay();
		ReplayControl.onSpeedUp = () => this.increaseSpeed();
		ReplayControl.onSpeedDown = () => this.decreaseSpeed();
		ReplayControl.onRestart = () => this.restart();
		ReplayControl.onExit = () => this.exit();

		if (!ReplayControl.__active || !ReplayControl._host?.parentNode) {
			ReplayControl.append();
		} else if (typeof ReplayControl.focus === 'function') {
			ReplayControl.focus();
		}
		this._updateControlUI();
	}

	_updateControlUI() {
		if (!ReplayControl.__loaded) {
			return;
		}
		const elapsedMs = Math.max(0, (this._logicalTime || 0) - (this._firstStreamTime || 0));
		ReplayControl.update({
			elapsedMs: Math.min(elapsedMs, this.durationMs || elapsedMs),
			durationMs: this.durationMs || 0,
			speed: this.speed,
			playing: this.playing,
			mapName: MapRenderer.currentMap || this._mapName || ''
		});
	}

	/**
	 * Applies session data directly to Session and Session.Entity.
	 * Called BEFORE MapEngine.init so map name and character are available.
	 */
	_applySession() {
		this._setState(ReplayState.APPLYING_SESSION);

		const s = this._sessionData;
		const charName = s.characterName || 'Replay';
		const sex = s.sex === 0 || s.sex === 1 ? s.sex : 0;
		const aid = s.AID || 0;
		const gid = s.GID || aid;

		const playerInitData = {
			name: charName,
			sex,
			job: s.job !== undefined ? s.job : 0,
			clevel: s.level !== undefined ? s.level : s.clevel || 1,
			joblevel: s.joblevel !== undefined ? s.joblevel : 1,
			exp: s.exp || 0,
			exp_next: s.exp_next || 0,
			job_exp: s.job_exp || 0,
			job_exp_next: s.job_exp_next || 0,
			str: s.str || 1,
			agi: s.agi || 1,
			vit: s.vit || 1,
			int: s.int || 1,
			dex: s.dex || 1,
			luk: s.luk || 1,
			str_bonus: s.str_bonus || 0,
			agi_bonus: s.agi_bonus || 0,
			vit_bonus: s.vit_bonus || 0,
			int_bonus: s.int_bonus || 0,
			dex_bonus: s.dex_bonus || 0,
			luk_bonus: s.luk_bonus || 0,
			money: s.money || 0,
			weight: s.weight || 0,
			max_weight: s.max_weight || 0,
			speed: s.speed || 150,
			attack_speed: s.attack_speed || s.aspd || 300,
			head: s.head || 0,
			weapon: s.weapon || 0,
			shield: s.shield || 0,
			bodypalette: s.bodypalette || 0,
			headpalette: s.headpalette || 0,
			accessory: s.accessory || 0,
			accessory2: s.accessory2 || 0,
			accessory3: s.accessory3 || 0,
			robe: s.robe || 0,
			body: s.bodyCostume ?? 0,
			AID: aid,
			GID: gid
		};

		// Session globals
		Session.AID = aid;
		Session.GID = gid;
		Session.Sex = sex;
		Session.zeny = s.money || 0;
		Session.hasCart = s.hasCart || false;
		Session.CartNum = s.CartNum || 0;
		Session.storeTitle = s.storeTitle || '';

		if (s.pet && s.pet.aid) {
			Session.petId = s.pet.aid;
			Session.pet = s.pet;
		} else {
			Session.petId = 0;
			Session.pet = {};
		}

		if (s.homun && s.homun.gid) {
			Session.homunId = s.homun.gid;
			Session.homun = s.homun;
		} else {
			Session.homunId = 0;
			Session.homun = {};
		}

		if (s.mercenary && (s.mercenary.gid || s.mercenary.GID)) {
			const mercId = s.mercenary.gid || s.mercenary.GID;
			Session.mercId = mercId;
			Session.mercenaryId = mercId;
			Session.mercenary = s.mercenary;
		} else {
			Session.mercId = 0;
			Session.mercenaryId = 0;
			Session.mercenary = {};
		}

		if (s.elemental && s.elemental.gid) {
			Session.elementalId = s.elemental.gid;
			Session.elemental = s.elemental;
		} else {
			Session.elementalId = 0;
			Session.elemental = {};
		}

		Session.replayMeta = {
			tailMagic: s.tailMagic,
			service: s.service,
			serviceType: s.serviceType,
			mapPropertyId: s.mapPropertyId,
			packetCount: s.packetCount,
			endFileOffset: s.endFileOffset,
			options: s.options,
			recordRestricted: s.recordRestricted,
			showItemSlots: s.showItemSlots
		};

		Session.Entity = new Player(playerInitData);
		Session.Entity.display.name = charName;
		Session.Entity.sex = sex;
		Session.Entity._sex = sex;
		Session.Entity.job = playerInitData.job;
		Session.Entity._job = playerInitData.job;
		Session.Entity.clevel = playerInitData.clevel;
		Session.Entity.level = playerInitData.clevel;
		Session.Entity.joblevel = playerInitData.joblevel;
		Session.Entity.money = playerInitData.money;
		Session.Entity.weight = playerInitData.weight;
		Session.Entity.max_weight = playerInitData.max_weight;
		Session.Entity.speed = playerInitData.speed;
		Session.Entity.attack_speed = playerInitData.attack_speed;

		// Stats
		Session.Entity.str = playerInitData.str;
		Session.Entity.agi = playerInitData.agi;
		Session.Entity.vit = playerInitData.vit;
		Session.Entity.int = playerInitData.int;
		Session.Entity.dex = playerInitData.dex;
		Session.Entity.luk = playerInitData.luk;
		Session.Entity.str_bonus = playerInitData.str_bonus;
		Session.Entity.agi_bonus = playerInitData.agi_bonus;
		Session.Entity.vit_bonus = playerInitData.vit_bonus;
		Session.Entity.int_bonus = playerInitData.int_bonus;
		Session.Entity.dex_bonus = playerInitData.dex_bonus;
		Session.Entity.luk_bonus = playerInitData.luk_bonus;

		// Appearance
		Session.Entity.head = playerInitData.head;
		Session.Entity._head = playerInitData.head;
		Session.Entity.headpalette = playerInitData.headpalette;
		Session.Entity._headpalette = playerInitData.headpalette;
		Session.Entity.bodypalette = playerInitData.bodypalette;
		Session.Entity._bodypalette = playerInitData.bodypalette;
		Session.Entity.weapon = playerInitData.weapon;
		Session.Entity._weapon = playerInitData.weapon;
		Session.Entity.shield = playerInitData.shield;
		Session.Entity._shield = playerInitData.shield;
		Session.Entity.accessory = playerInitData.accessory;
		Session.Entity._accessory = playerInitData.accessory;
		Session.Entity.accessory2 = playerInitData.accessory2;
		Session.Entity._accessory2 = playerInitData.accessory2;
		Session.Entity.accessory3 = playerInitData.accessory3;
		Session.Entity._accessory3 = playerInitData.accessory3;
		Session.Entity.robe = playerInitData.robe;
		Session.Entity.body = playerInitData.body;

		if (this._nameCardBuffer?.playerGuildId) {
			Session.Entity.GUID = this._nameCardBuffer.playerGuildId;
			Session.Entity.GEmblemVer = this._nameCardBuffer.playerEmblemVersion || 0;
		}

		// Life (HP / SP)
		const hp = s.hp !== undefined ? s.hp : s.maxHp !== undefined ? s.maxHp : 100;
		const maxHp = s.maxHp !== undefined ? s.maxHp : hp;
		const sp = s.sp !== undefined ? s.sp : s.maxSp !== undefined ? s.maxSp : 100;
		const maxSp = s.maxSp !== undefined ? s.maxSp : sp;

		Session.Entity.life.hp = hp;
		Session.Entity.life.hp_max = maxHp;
		Session.Entity.life.sp = sp;
		Session.Entity.life.sp_max = maxSp;

		const option = s.effectState !== undefined ? s.effectState : s.option || 0;
		Session.Entity.effectState = option;
		Session.Entity._effectState = option;
		Session.Entity.option = option;

		Session.Entity.hasCart = Session.hasCart;
		Session.Entity.CartNum = Session.CartNum;

		this._mapName = s.mapName || 'prontera.rsw';
		this._startX = s.startX || 0;
		this._startY = s.startY || 0;
		this._startDir = s.startDir !== undefined ? s.startDir : 4;

		Session.Entity.position[0] = this._startX;
		Session.Entity.position[1] = this._startY;
		Session.Entity.position[2] = 0;
		Session.Entity.direction = this._startDir;

		replayLog(
			`[Replay] Session applied — name: ${charName}, sex: ${Session.Entity.sex}, head: ${Session.Entity.head}, job: ${Session.Entity.job}, map: ${this._mapName}, HP: ${hp}/${maxHp}, SP: ${sp}/${maxSp}`
		);

		this._loadMap();
	}

	_loadMap() {
		this._setState(ReplayState.LOADING_MAP);

		this._acceptEnterSent = false;
		this._mapLoadStarted = false;

		MapEngine.init('127.0.0.1', 6900, this._mapName);
		this._mountControlUI();

		this._animate = true;
		this.lastTickTime = Date.now();
		this._onTick();
	}

	/**
	 * Synthesizes ZC_ACCEPT_ENTER (0x0073) so MapEngine initializes the player entity and map.
	 */
	_sendAcceptEnter() {
		const pkt = new Uint8Array(11);
		const view = new DataView(pkt.buffer);
		view.setUint16(0, 0x0073, true);
		view.setUint32(2, Date.now(), true);

		const x = this._startX;
		const y = this._startY;
		const dir = this._startDir;
		const p = (x << 14) | (y << 4) | (dir & 0x0f);
		view.setUint8(6, (p >> 16) & 0xff);
		view.setUint8(7, (p >> 8) & 0xff);
		view.setUint8(8, p & 0xff);

		this._pushPacket(pkt);
	}

	tick() {
		this._rafId = null;
		const perfOn = PerfProbe.enabled;
		const replayT0 = perfOn ? performance.now() : 0;

		const now = Date.now();
		if (!this.socket || !this.socket.connected) {
			if (this._state === ReplayState.PLAYING_PACKET_STREAM && this.startTime) {
				this.startTime += now - this.lastTickTime;
			}
			this.lastTickTime = now;
			if (this._animate && this._rafId === null) {
				this._rafId = requestAnimationFrame(this._onTick);
			}
			return;
		}

		switch (this._state) {
			case ReplayState.LOADING_MAP:
				if (!this._acceptEnterSent) {
					MapRenderer.currentMap = '';
					this._sendAcceptEnter();
					this._acceptEnterSent = true;
					this._mapLoadStarted = false;
				}
				if (this._acceptEnterSent && MapRenderer.loading) {
					this._mapLoadStarted = true;
				}
				if (this._mapLoadStarted && !MapRenderer.loading) {
					this._mapLoadStarted = false;
					this._setState(ReplayState.PLAYING_INITIAL_DATA);
				}
				this.startTime += now - this.lastTickTime;
				this.lastTickTime = now;
				break;

			case ReplayState.PLAYING_INITIAL_DATA:
				this.lastTickTime = now;
				this._tickInitialData();
				break;

			case ReplayState.INITIAL_DATA_COMPLETE:
				this._setState(ReplayState.PLAYING_PACKET_STREAM);
				this.startTime = Date.now();
				this.lastTickTime = now;
				this._firstStreamTime = this._packetStreamBuffer.length > 0 ? this._packetStreamBuffer[0].time : 0;
				this._logicalTime = this._firstStreamTime;
				if (!this.playing) {
					Session.setReplayPaused(true);
				}
				this._mountControlUI();
				break;

			case ReplayState.PLAYING_PACKET_STREAM:
				// Hold packet stream time while paused or during a map transition load
				if (!this.playing || MapRenderer.loading) {
					if (this.startTime) {
						this.startTime += now - this.lastTickTime;
					}
					this.lastTickTime = now;
					break;
				}
				this.lastTickTime = now;
				this._tickPacketStream(now);
				this._updateControlUI();
				break;

			default:
				this.lastTickTime = now;
				break;
		}

		if (this._animate && this._rafId === null) {
			this._rafId = requestAnimationFrame(this._onTick);
		}
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.REPLAY_TICK, replayT0);
		}
	}

	/**
	 * Drains initial data (Entities, FloorItems, GroundSkills) and hydrates Session/UI state.
	 */
	_tickInitialData() {
		for (const group of this._initialBuffer) {
			for (const chunk of group.chunks) {
				const data = chunk.data || chunk;
				this._pushPacket(data);
			}
		}

		// Spawn standing PCs from Section 15 tag 218 (GameModeStoredRecord00DA)
		this._applyStandingPcs();

		// Apply actor status changes from Section 15 tag 401 (GameModeStoredRecord0191)
		this._applyActorStatusChanges();

		// Inject active player buffs (Section 18: ActiveSkillEffect 28B records)
		this._applyActiveSkillEffects();

		// Apply items, switch equip, cart, and storage (Section 8)
		this._applyItems();

		// Restore companion IDs and UIs (Section 9)
		this._applyCompanions();

		// Apply hotkeys & quick slots (Section 13)
		this._applyHotkeys();

		// Apply party & friends (Section 7)
		this._applyGroupAndFriends();

		// Apply quests & hunts (Section 6)
		this._applyQuests();

		// Apply name cards & guild emblems (Section 22)
		this._applyNameCardsAndEmblems();

		// Apply open windows & ReplayOptions visibility (Sections 2 & 19)
		this._applyOpenWindows();

		// Apply navigation target if active (Section 24)
		this._applyNavigation();

		// Update BasicInfo and WinStats UI components
		this._applySessionUI();

		this._setState(ReplayState.INITIAL_DATA_COMPLETE);
	}

	_applyStandingPcs() {
		if (!this._standingPcs || this._standingPcs.length === 0) {
			return;
		}
		for (const pc of this._standingPcs) {
			if (!pc.aid || EntityManager.get(pc.aid)) {
				continue;
			}
			const entity = new Entity();
			entity.set({
				objecttype: Entity.TYPE_PC,
				GID: pc.aid,
				AID: pc.aid,
				PosDir: [pc.x, pc.y, 0],
				job: pc.job,
				sex: pc.sex,
				head: pc.head,
				weapon: pc.weapon,
				accessory: pc.accessory,
				accessory2: pc.accessory2,
				accessory3: pc.accessory3,
				headpalette: pc.headpalette,
				bodypalette: pc.bodypalette,
				Robe: pc.robe,
				body: pc.bodyCostume || 0,
				name: pc.name || ''
			});
			EntityManager.add(entity);
		}
	}

	_applyActorStatusChanges() {
		if (!this._actorStatusChanges || this._actorStatusChanges.length === 0) {
			return;
		}
		for (const sc of this._actorStatusChanges) {
			if (
				!sc.aid ||
				sc.statusType === undefined ||
				sc.statusType === null ||
				sc.statusType < 0 ||
				sc.statusType === 0xffff
			) {
				continue;
			}
			const pkt = buildStateChange4Packet(sc.statusType, sc.aid, 1, sc.duration, sc.remainingTime, [
				sc.value1,
				sc.value2,
				sc.value3
			]);
			this._pushPacket(pkt);
		}
	}

	_applyActiveSkillEffects() {
		if (!this._efstListBuffer || this._efstListBuffer.length === 0) {
			return;
		}
		for (const efst of this._efstListBuffer) {
			const id = typeof efst === 'number' ? efst : efst?.id;
			if (id === undefined || id === null || id < 0) {
				continue;
			}
			const total = efst.totalDuration || 0;
			const remain =
				efst.remainingDuration || (efst.expiration && efst.expiration !== 999999 ? efst.expiration : 0);
			const vals = [efst.value1 || 0, efst.value2 || 0, efst.value3 || 0];
			this._pushPacket(buildStateChange4Packet(id, Session.AID, 1, total, remain, vals));
		}
	}

	_applyItems() {
		if (!this._itemsBuffer) {
			return;
		}
		const inventoryUI = Inventory?.getUI ? Inventory : null;
		if (inventoryUI && typeof inventoryUI.addItem === 'function') {
			if (inventoryUI.list) {
				inventoryUI.list.length = 0;
			}
			if (inventoryUI.equippedItems) {
				inventoryUI.equippedItems.length = 0;
			}
			if (inventoryUI.equipswitchlist) {
				inventoryUI.equipswitchlist.length = 0;
			}

			for (const list of [
				this._itemsBuffer.inventory,
				this._itemsBuffer.equipped,
				this._itemsBuffer.equippedCostume
			]) {
				if (list?.length > 0) {
					for (const item of list) {
						inventoryUI.addItem(item);
					}
				}
			}
		}

		const cartUI = CartItems?.getUI ? CartItems : null;
		if (cartUI && this._itemsBuffer.cart?.length > 0) {
			const cartItems = this._itemsBuffer.cart.map(item => ({
				...item,
				slot: item.slot ? { ...item.slot } : undefined,
				cards: item.cards ? [...item.cards] : undefined
			}));
			if (typeof cartUI.addItem === 'function') {
				if (cartUI.list) {
					cartUI.list.length = 0;
				}
				for (const item of cartItems) {
					cartUI.addItem(item);
				}
			} else if (typeof cartUI.setItems === 'function') {
				cartUI.setItems(cartItems);
			}
		}

		const storageUI = Storage?.getUI ? Storage.getUI() || Storage : Storage;
		if (storageUI && this._itemsBuffer.storage?.length > 0) {
			const storageItems = this._itemsBuffer.storage.map(item => ({
				...item,
				slot: item.slot ? { ...item.slot } : undefined,
				cards: item.cards ? [...item.cards] : undefined
			}));
			if (typeof storageUI.prepare === 'function' && !storageUI.__loaded) {
				storageUI.prepare();
			}
			if (typeof storageUI.setItems === 'function') {
				storageUI.setItems(storageItems);
			}
		}
	}

	_applyCompanions() {
		if (this._sessionData?.pet) {
			const petId = this._sessionData.pet.aid || this._sessionData.pet.AID;
			if (petId) {
				Session.petId = petId;
				Session.pet = this._sessionData.pet;
			}
		}
		if (this._sessionData?.homun) {
			const homunId = this._sessionData.homun.gid || this._sessionData.homun.GID;
			if (homunId) {
				Session.homunId = homunId;
				Session.homun = this._sessionData.homun;
			}
		}
		if (this._sessionData?.mercenary) {
			const mercId = this._sessionData.mercenary.gid || this._sessionData.mercenary.GID;
			if (mercId) {
				Session.mercId = mercId;
				Session.mercenaryId = mercId;
				Session.mercenary = this._sessionData.mercenary;
			}
		}
		if (this._sessionData?.elemental) {
			const eleId = this._sessionData.elemental.gid || this._sessionData.elemental.GID;
			if (eleId) {
				Session.elementalId = eleId;
				Session.elemental = this._sessionData.elemental;
			}
		}

		if (this._homunBuffer && typeof HomunInformations?.setInformations === 'function') {
			HomunInformations.setInformations(this._homunBuffer);
		}
		if (this._mercenaryBuffer && typeof MercenaryInformations?.setInformations === 'function') {
			MercenaryInformations.setInformations(this._mercenaryBuffer);
		}
		if (this._petBuffer && typeof PetInformations?.setInformations === 'function') {
			PetInformations.setInformations(this._petBuffer);
		}
	}

	_applyHotkeys() {
		const slots = this._hotkeysBuffer?.allSlots || this._hotkeysBuffer?.slots || [];
		if (slots.length === 0) {
			return;
		}
		if (typeof ShortCut?.setList === 'function') {
			// A recording holds one bar: show it on the bar the window shows,
			// and leave the other bar empty rather than the last session's
			const tab = ShortCut.getTab?.() ?? 0;
			const empty = slots.map(() => ({ isSkill: 0, ID: 0, count: 0 }));
			ShortCut.setList(empty, tab ? 0 : 1);
			ShortCut.setList(slots, tab);
		}
		if (slots.length >= 38 && typeof QuickSlot?.setList === 'function') {
			QuickSlot.setList(slots);
		}
	}

	_applyGroupAndFriends() {
		if (!this._groupAndFriendsBuffer) {
			return;
		}
		if (this._groupAndFriendsBuffer.groupInfo?.length > 0 && typeof PartyFriends?.setParty === 'function') {
			PartyFriends.setParty(this._groupAndFriendsBuffer.groupName || '', this._groupAndFriendsBuffer.groupInfo);
		}
		if (this._groupAndFriendsBuffer.friendInfo?.length > 0 && typeof PartyFriends?.setFriends === 'function') {
			PartyFriends.setFriends(this._groupAndFriendsBuffer.friendInfo);
		}
	}

	_applyQuests() {
		const quests = this._questsBuffer?.quests;
		if (!Array.isArray(quests) || quests.length === 0 || typeof Quest?.setQuestList !== 'function') {
			return;
		}

		const questList = {};
		for (const q of quests) {
			const questId = q.questID;
			const questInfo = DB.getQuestInfo(questId) || {};
			const huntList = {};
			if (Array.isArray(q.hunt)) {
				for (const h of q.hunt) {
					const key = h.huntID || h.mobGID;
					if (key !== undefined) {
						huntList[key] = { ...h };
					}
				}
			}
			questList[questId] = {
				questID: questId,
				title: questInfo.Title || '',
				summary: questInfo.Summary || '',
				description: questInfo.Description || '',
				icon: questInfo.IconName || 'ico_nq.bmp',
				npc_spr: questInfo.NpcSpr || null,
				npc_navi: questInfo.NpcNavi || null,
				npc_pos_x: questInfo.NpcPosX || null,
				npc_pos_y: questInfo.NpcPosY || null,
				reward_item_list: questInfo.RewardItemList || [],
				reward_exp_base: questInfo.RewardEXP || 0,
				reward_exp_job: questInfo.RewardJEXP || 0,
				active: q.active !== undefined ? q.active : true,
				start_time: 0,
				end_time: 0,
				count: Array.isArray(q.hunt) ? q.hunt.length : 0,
				hunt_list: huntList
			};
		}
		Quest.setQuestList(questList);
	}

	_applyNameCardsAndEmblems() {
		if (!this._nameCardBuffer) {
			return;
		}

		// Restore recorded guild membership post-accept (onConnectionAccepted resets Session.hasGuild)
		if (this._nameCardBuffer.playerGuildId) {
			const guildId = this._nameCardBuffer.playerGuildId;
			const emblemVer = this._nameCardBuffer.playerEmblemVersion || 0;
			Session.hasGuild = true;
			if (GuildEngine) {
				GuildEngine.guild_id = guildId;
			}
			if (Session.Entity) {
				Session.Entity.GUID = guildId;
				Session.Entity.GEmblemVer = emblemVer;
			}
		}

		const cards = this._nameCardBuffer.cards || [];
		for (const card of cards) {
			const entity = EntityManager.get(card.id);
			if (!entity?.display) {
				continue;
			}
			if (card.name) {
				entity.display.name = card.name;
			}
			if (card.partyName) {
				entity.display.party_name = card.partyName;
			}
			if (card.guildName) {
				entity.display.guild_name = card.guildName;
			}
			if (typeof entity.display.update === 'function') {
				entity.display.update(entity.display.STYLE?.DEFAULT ?? 0);
			}
		}

		// Load recorded guild emblems (.ebm filenames encode `<server>_<guildId>_<ver>.ebm` or `<guildId>_<ver>.ebm`)
		const emblems = this._nameCardBuffer.guildEmblems || [];
		for (const emb of emblems) {
			if (!emb.filename || !emb.data?.byteLength) {
				continue;
			}
			const match = emb.filename.match(/(\d+)_(\d+)\.(?:ebm|bmp|gif)$/i);
			if (match) {
				const guildId = parseInt(match[1], 10);
				const version = parseInt(match[2], 10);
				if (guildId > 0 && typeof GuildEngine?.loadEmblemBuffer === 'function') {
					GuildEngine.loadEmblemBuffer(guildId, version, emb.data);
				}
			}
		}
	}

	_applyOpenWindows() {
		if (this._openWindowsBuffer?.length > 0) {
			for (const win of this._openWindowsBuffer) {
				if (win.windowId === 187) {
					continue;
				}
				const compName = WindowIdToComponent[win.windowId];
				if (!compName) {
					continue;
				}
				try {
					const comp = UIManager.getComponent(compName);
					if (comp) {
						this._setWindowVisible(compName, comp, true);
					}
				} catch (e) {
					replayLog(`[ReplayPlayer] Error opening window ${compName}:`, e);
				}
			}
		}

		// Apply ReplayOptions::recordRestricted (ChatWnd visibility)
		if (this._sessionData?.recordRestricted === false && ChatBox?.ui) {
			ChatBox.ui.hide();
		}
	}

	_applyPlayerViewEquip() {
		const s = this._sessionData;
		const viewItems = [
			...(this._itemsBuffer?.alternateEquipped || []),
			...(this._itemsBuffer?.alternateCostume || [])
		];
		if (!s?.equipViewName && viewItems.length === 0) {
			return;
		}
		if (s?.equipViewName && typeof PlayerViewEquip?.setTitleBar === 'function') {
			PlayerViewEquip.setTitleBar(s.equipViewName);
		}
		const look = s?.equipViewLook;
		if (Array.isArray(look) && typeof PlayerViewEquip?.setChar2Render === 'function') {
			PlayerViewEquip.setChar2Render({
				characterName: s.equipViewName || '',
				job: look[0] || 0,
				sex: look[1] || 0,
				head: look[2] || 0,
				bodypalette: look[6] || 0,
				headpalette: look[7] || 0
			});
		}
		if (viewItems.length > 0 && typeof PlayerViewEquip?.setEquipmentData === 'function') {
			PlayerViewEquip.setEquipmentData(viewItems);
		}
	}

	_applyNavigation() {
		if (!this._navigationBuffer || typeof Navigation?.setTargetCoordinatesText !== 'function') {
			return;
		}
		if (this._navigationBuffer.isPathActive || this._navigationBuffer.drawRoute) {
			const navX = this._navigationBuffer.endX ?? this._navigationBuffer.x;
			const navY = this._navigationBuffer.endY ?? this._navigationBuffer.y;
			if (navX > 0 && navY > 0) {
				Navigation.setTargetCoordinatesText(navX, navY);
			}
		}
	}

	_applySessionUI() {
		if (!Session.Entity) {
			return;
		}
		const s = this._sessionData;

		if (BasicInfo.update) {
			BasicInfo.update('blvl', Session.Entity.clevel);
			BasicInfo.update('jlvl', Session.Entity.joblevel);
			BasicInfo.update('zeny', Session.Entity.money);
			BasicInfo.update('name', Session.Entity.display.name);
			BasicInfo.update('job', Session.Entity._job);
			BasicInfo.update('hp', Session.Entity.life.hp, Session.Entity.life.hp_max);
			BasicInfo.update('sp', Session.Entity.life.sp, Session.Entity.life.sp_max);
			BasicInfo.update('weight', Session.Entity.weight, Session.Entity.max_weight);
			if (s.exp_next > 0) {
				BasicInfo.update('bexp', s.exp || 0, s.exp_next);
			}
			if (s.job_exp_next > 0) {
				BasicInfo.update('jexp', s.job_exp || 0, s.job_exp_next);
			}
		}

		if (WinStats.update) {
			WinStats.update('str', Session.Entity.str);
			WinStats.update('agi', Session.Entity.agi);
			WinStats.update('vit', Session.Entity.vit);
			WinStats.update('int', Session.Entity.int);
			WinStats.update('dex', Session.Entity.dex);
			WinStats.update('luk', Session.Entity.luk);
			WinStats.update('str2', Session.Entity.str_bonus);
			WinStats.update('agi2', Session.Entity.agi_bonus);
			WinStats.update('vit2', Session.Entity.vit_bonus);
			WinStats.update('int2', Session.Entity.int_bonus);
			WinStats.update('dex2', Session.Entity.dex_bonus);
			WinStats.update('luk2', Session.Entity.luk_bonus);

			const optionalUpdates = [
				['str3', s.strCost],
				['agi3', s.agiCost],
				['vit3', s.vitCost],
				['int3', s.intCost],
				['dex3', s.dexCost],
				['luk3', s.lukCost],
				['statuspoint', s.statusPoint],
				['atak', s.atk],
				['atak2', s.refiningPower],
				['matak', s.minMatk],
				['matak2', s.maxMatk],
				['def', s.def],
				['def2', s.plusDef],
				['mdef', s.mdef],
				['mdef2', s.plusMdef],
				['hit', s.hit],
				['flee', s.flee],
				['flee2', s.plusFlee],
				['critical', s.crit],
				['aspd', s.aspd]
			];
			for (const [key, val] of optionalUpdates) {
				if (val !== undefined) {
					WinStats.update(key, val);
				}
			}
		}
	}

	/**
	 * Time-based packet injection from the PacketStream buffer.
	 */
	_tickPacketStream(now) {
		const logicalTime = (now - this.startTime) * this.speed + (this._firstStreamTime || 0);
		this._logicalTime = logicalTime;

		while (this._streamChunkIndex < this._packetStreamBuffer.length) {
			const chunk = this._packetStreamBuffer[this._streamChunkIndex];
			if (chunk.time <= logicalTime) {
				if (chunk.packetId === 2222 || chunk.packetId === 0x08ae) {
					this._handleReplayEvent(chunk.data);
				} else {
					this._pushPacket(chunk.data);
				}
				this._streamChunkIndex++;

				// If the packet triggered a map load, yield until MapRenderer finishes loading
				if (MapRenderer.loading) {
					break;
				}
			} else {
				break;
			}
		}

		if (this._streamChunkIndex >= this._packetStreamBuffer.length) {
			replayLog('[Replay] Replay finished');
			this.playing = false;
			this._setState(ReplayState.REPLAY_FINISHED);
			Network.setSocketFactory(null);
			this._updateControlUI();
		}
	}

	/**
	 * Handles synthetic replay events (ID_CC_REPLAYPACKET = 2222 / 0x08AE).
	 * Binary layout (GameMode.cpp / UIWindow.cpp):
	 *   [0..1] packetType: uint16 (0x08AE)
	 *   [2..3] type:       uint16 (ReplayEventSubOpCode 900..914)
	 *   [4..5] length:     uint16 (total packet bytes)
	 *   [6..]  payload
	 */
	_handleReplayEvent(data) {
		if (!data || data.byteLength < 6) {
			return;
		}
		try {
			const reader = new BinaryReader(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
			reader.seek(2, SEEK_SET); // Skip packetType
			const subOpCode = reader.readUShort();
			const len = reader.readUShort();
			const totalLen = data.byteLength;

			if (len < 6 || len > totalLen) {
				return;
			}

			switch (subOpCode) {
				case ReplayEventSubOpCode.RESPONSE: {
					if (len < 26) {
						return;
					}
					const windowId = reader.readLong();
					const response = reader.readLong();
					replayLog(`[ReplayEvent] RESPONSE: win=${windowId}, response=${response}`);
					break;
				}
				case ReplayEventSubOpCode.DROP: {
					if (len < 30) {
						return;
					}
					const windowId = reader.readLong();
					const x = reader.readLong();
					const y = reader.readLong();
					const source = reader.readLong();
					const id = reader.readULong();
					replayLog(`[ReplayEvent] DROP: win=${windowId}, (${x},${y}), src=${source}, id=${id}`);
					break;
				}
				case ReplayEventSubOpCode.EDIT_TEXTS: {
					if (len < 10) {
						return;
					}
					const windowId = reader.readLong();
					replayLog(`[ReplayEvent] EDIT_TEXTS: win=${windowId}`);
					break;
				}
				case ReplayEventSubOpCode.EXCHANGE_ITEM_COUNT: {
					if (len < 10) {
						return;
					}
					const count = reader.readLong();
					replayLog(`[ReplayEvent] EXCHANGE_ITEM_COUNT: ${count}`);
					break;
				}
				case ReplayEventSubOpCode.CHATROOM_SETTINGS: {
					if (len < 30) {
						return;
					}
					const titleLen = reader.readLong();
					const passLen = reader.readLong();
					const type = reader.readLong();
					const memberCount = reader.readLong();
					const memberLimit = reader.readLong();
					const id = reader.readLong();
					const title = readFixedEucKr(reader, Math.max(0, Math.min(titleLen, len - 30)));
					replayLog(
						`[ReplayEvent] CHATROOM_SETTINGS: id=${id}, type=${type}, ${memberCount}/${memberLimit}, title=${title}, passLen=${passLen}`
					);
					break;
				}
				case ReplayEventSubOpCode.MODE_MESSAGE: {
					if (len < 22) {
						return;
					}
					const msg = reader.readLong();
					const arg1 = reader.readLong();
					const arg2 = reader.readLong();
					const arg3 = reader.readLong();
					replayLog(`[ReplayEvent] MODE_MESSAGE: msg=${msg}, args=[${arg1},${arg2},${arg3}]`);
					break;
				}
				case ReplayEventSubOpCode.WHISPER: {
					if (len < 31) {
						return;
					}
					const target = readFixedEucKr(reader, 25);
					const text = readRestEucKr(reader, len - 31);
					if (target || text) {
						replayLog(`[ReplayEvent] WHISPER to ${target}: ${text}`);
					}
					break;
				}
				case ReplayEventSubOpCode.STORE_TITLE: {
					if (len < 14) {
						return;
					}
					const kind = reader.readLong();
					reader.readLong(); // padding
					const title = readRestEucKr(reader, len - 14);
					Session.storeTitle = title;
					replayLog(`[ReplayEvent] STORE_TITLE (${kind}): ${title}`);
					break;
				}
				case ReplayEventSubOpCode.NAVIGATION_MESSAGE: {
					if (len < 18) {
						return;
					}
					const windowId = reader.readLong();
					const msg = reader.readLong();
					const arg1 = reader.readLong();
					replayLog(`[ReplayEvent] NAVIGATION_MESSAGE: win=${windowId}, msg=${msg}, arg=${arg1}`);
					break;
				}
				case ReplayEventSubOpCode.OPEN_WINDOW: {
					if (len < 10) {
						return;
					}
					const windowId = reader.readLong();
					this._toggleWindowById(windowId, true);
					break;
				}
				case ReplayEventSubOpCode.START_NAVIGATION: {
					if (len < 54) {
						return;
					}
					const name = readFixedEucKr(reader, 30);
					const kind = reader.readLong();
					const mode = reader.readUByte();
					const flag = reader.readUByte();
					const x = reader.readLong();
					const y = reader.readLong();
					const id = reader.readLong();
					replayLog(
						`[ReplayEvent] START_NAVIGATION: name=${name}, kind=${kind}, mode=${mode}, flag=${flag}, (${x},${y}), id=${id}`
					);
					if (typeof Navigation?.setTargetCoordinatesText === 'function' && x > 0 && y > 0) {
						Navigation.setTargetCoordinatesText(x, y);
					}
					break;
				}
				case ReplayEventSubOpCode.NAVIGATION_STATES: {
					replayLog(`[ReplayEvent] NAVIGATION_STATES (${len - 6} bytes)`);
					break;
				}
				case ReplayEventSubOpCode.NAVIGATION_DESTINATION: {
					if (len < 44) {
						return;
					}
					const mapName = readFixedEucKr(reader, 30);
					const x = reader.readLong();
					const y = reader.readLong();
					replayLog(`[ReplayEvent] NAVIGATION_DESTINATION: ${mapName} (${x},${y})`);
					if (typeof Navigation?.setTargetCoordinatesText === 'function') {
						Navigation.setTargetCoordinatesText(x, y);
					}
					break;
				}
				case ReplayEventSubOpCode.WINDOW_VALUES: {
					if (len < 30) {
						return;
					}
					const windowId = reader.readLong();
					const val = reader.readLong();
					replayLog(`[ReplayEvent] WINDOW_VALUES: win=${windowId}, val=${val}`);
					break;
				}
				case ReplayEventSubOpCode.CLOSE_WINDOW: {
					if (len < 10) {
						return;
					}
					const windowId = reader.readLong();
					this._toggleWindowById(windowId, false);
					break;
				}
				default:
					replayLog(`[ReplayEvent] Unhandled subOpCode: ${subOpCode}`);
					break;
			}
		} catch (e) {
			console.warn('[ReplayPlayer] Error handling replay event:', e);
		}
	}

	_setWindowVisible(compName, comp, open) {
		if (PERSISTENT_WINDOWS.has(compName)) {
			if (open) {
				if (!comp.__active || !comp._host?.parentNode) {
					comp.append();
				}
				if (compName === 'SwitchEquip' && typeof comp.setVisible === 'function') {
					comp.setVisible(true);
					comp.focus?.();
				} else if (
					(compName === 'Guild' || compName === 'Clan' || compName === 'Navigation') &&
					typeof comp.show === 'function'
				) {
					comp.show();
				} else if (compName === 'Equipment' && typeof comp.toggle === 'function') {
					if (comp._host?.style.display === 'none') {
						comp.toggle();
					} else {
						comp.focus?.();
					}
				} else if (typeof comp.ui?.show === 'function') {
					comp.ui.show();
					comp.focus?.();
				}
			} else if (comp.__active && comp._host?.parentNode) {
				if (compName === 'SwitchEquip' && typeof comp.setVisible === 'function') {
					comp.setVisible(false);
				} else if (
					(compName === 'Guild' || compName === 'Clan' || compName === 'Navigation') &&
					typeof comp.hide === 'function'
				) {
					comp.hide();
				} else if (compName === 'Equipment' && typeof comp.toggle === 'function') {
					if (comp._host?.style.display !== 'none') {
						comp.toggle();
					}
				} else if (typeof comp.ui?.hide === 'function') {
					comp.ui.hide();
				} else if (comp._host) {
					comp._host.style.display = 'none';
				}
			}
			return;
		}

		if (open) {
			if (!comp.__active || !comp._host?.parentNode) {
				comp.append();
			} else if (typeof comp.ui?.show === 'function') {
				comp.ui.show();
			}
			if (compName === 'PlayerViewEquip') {
				this._applyPlayerViewEquip();
			}
		} else if (comp.__active || comp._host?.parentNode) {
			comp.remove();
		}
	}

	_toggleWindowById(windowId, open) {
		if (windowId === 187) {
			return;
		}
		const compName = WindowIdToComponent[windowId];
		if (!compName) {
			return;
		}
		try {
			const comp = UIManager.getComponent(compName);
			if (!comp) {
				return;
			}
			this._setWindowVisible(compName, comp, open);
		} catch (e) {
			replayLog(`[ReplayEvent] Window toggle error for ${compName} (${windowId}):`, e);
		}
	}

	_getCurrentStreamChunk() {
		return this._packetStreamBuffer[this._streamChunkIndex] || null;
	}

	/**
	 * Injects a raw network packet buffer into the NetworkManager via the mock socket.
	 */
	_pushPacket(data) {
		if (!this.socket || !this.socket.connected) {
			return;
		}
		try {
			this.socket.push(data);
		} catch (e) {
			console.error('[Replay] Packet injection error:', e);
		}
	}
}
