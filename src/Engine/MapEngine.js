/**
 * Engine/MapEngine.js
 *
 * Map Engine
 * Manage Map server
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import DB from 'DB/DBManager.js';
import Configs from 'Core/Configs.js';
import Preferences from 'Core/Preferences.js';
import SoundManager from 'Audio/SoundManager.js';
import BGM from 'Audio/BGM.js';
import Events from 'Core/Events.js';
import Session from 'Engine/SessionStorage.js';
import Network from 'Network/NetworkManager.js';
import PACKETVER from 'Network/PacketVerManager.js';
import PACKET from 'Network/PacketStructure.js';
import Renderer from 'Renderer/Renderer.js';
import Camera from 'Renderer/Camera.js';
import MapRenderer from 'Renderer/MapRenderer.js';
import EntityManager from 'Renderer/EntityManager.js';
import Entity from 'Renderer/Entity/Entity.js';
import MapControl from 'Controls/MapControl.js';
import Mouse from 'Controls/MouseEventHandler.js';
import KEYS from 'Controls/KeyEventHandler.js';
import UIManager from 'UI/UIManager.js';
import UIVersionManager from 'UI/UIVersionManager.js';
import Background from 'UI/Background.js';
import EffectManager from 'Renderer/EffectManager.js';
import Escape from 'UI/Components/Escape/Escape.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import ChatBoxSettings from 'UI/Components/ChatBoxSettings/ChatBoxSettings.js';
import StatusConst from 'DB/Status/StatusState.js';
import CheckAttendance from 'UI/Components/CheckAttendance/CheckAttendance.js';
import WinStats from 'UI/Components/WinStats/WinStats.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';
import CartItems from 'UI/Components/CartItems/CartItems.js';
import Vending from 'UI/Components/Vending/Vending.js';
import VendingReport from 'UI/Components/VendingReport/VendingReport.js';
import ChangeCart from 'UI/Components/ChangeCart/ChangeCart.js';
import CartDecoration from 'UI/Components/CartDecoration/CartDecoration.js';
import ShortCut from 'UI/Components/ShortCut/ShortCut.js';
import QuickSlot from 'UI/Components/QuickSlot/QuickSlot.js';
import Equipment from 'UI/Components/Equipment/Equipment.js';
import SwitchEquip from 'UI/Components/SwitchEquip/SwitchEquip.js';
import ShortCuts from 'UI/Components/ShortCuts/ShortCuts.js';
import StatusIcons from 'UI/Components/StatusIcons/StatusIcons.js';
import ChatRoomCreate from 'UI/Components/ChatRoomCreate/ChatRoomCreate.js';
import Emoticons from 'UI/Components/Emoticons/Emoticons.js';
import FPS from 'UI/Components/FPS/FPS.js';
import PartyFriends from 'UI/Components/PartyFriends/PartyFriends.js';
import Guild from 'UI/Components/Guild/Guild.js';
import WorldMap from 'UI/Components/WorldMap/WorldMap.js';
import SkillListMH from 'UI/Components/SkillListMH/SkillListMH.js';
import MobileUI from 'UI/Components/MobileUI/MobileUI.js';
import CashShop from 'UI/Components/CashShop/CashShop.js';
import Bank from 'UI/Components/Bank/Bank.js';
import ItemReform from 'UI/Components/ItemReform/ItemReform.js';
import LaphineSys from 'UI/Components/LaphineSys/LaphineSys.js';
import LaphineUpg from 'UI/Components/LaphineUpg/LaphineUpg.js';
import SelectPackageItemBox from 'UI/Components/SelectPackageItemBox/SelectPackageItemBox.js';
import Rodex from 'UI/Components/Rodex/Rodex.js';
import RodexIcon from 'UI/Components/Rodex/RodexIcon.js';
import Roulette from 'UI/Components/Roulette/Roulette.js';
import PCGoldTimer from 'UI/Components/PCGoldTimer/PCGoldTimer.js';
import Refine from 'UI/Components/Refine/Refine.js';
import Reputation from 'UI/Components/Reputation/Reputation.js';
import PetInformations from 'UI/Components/PetInformations/PetInformations.js';
import HomunInformations from 'UI/Components/HomunInformations/HomunInformations.js';
import MapName from 'UI/Components/MapName/MapName.js';
import Announce from 'UI/Components/Announce/Announce.js';
import Navigation from 'UI/Components/Navigation/Navigation.js';
import CaptchaUpload from 'UI/Components/Captcha/CaptchaUpload.js';
import CaptchaSelector from 'UI/Components/Captcha/CaptchaSelector.js';
import CaptchaAnswer from 'UI/Components/Captcha/CaptchaAnswer.js';
import CaptchaPreview from 'UI/Components/Captcha/CaptchaPreview.js';
import Clan from 'UI/Components/Clan/Clan.js';
import WhisperBox from 'UI/Components/WhisperBox/WhisperBox.js';
import PluginManager from 'Plugins/PluginManager.js';
import SignboardManager from 'Renderer/SignboardManager.js';
import PvPTimer from 'UI/Components/PvPTimer/PvPTimer.js';
import PvPCount from 'UI/Components/PvPCount/PvPCount.js';
import BasicInfo from 'UI/Components/BasicInfo/BasicInfo.js';
import MiniMap from 'UI/Components/MiniMap/MiniMap.js';
import SkillList from 'UI/Components/SkillList/SkillList.js';
import Quest from 'UI/Components/Quest/Quest.js';
import TipBox from 'UI/Components/TipBox/TipBox.js';
import PlayerViewEquip from 'UI/Components/PlayerViewEquip/PlayerViewEquip.js';
import JoystickUI from 'UI/Components/JoystickUI/JoystickUI.js';
import CashShopIcon from 'UI/Components/CashShopIcon/CashShopIcon.js';
import Achievement from 'UI/Components/Achievement/Achievement.js';
import AchievementTracing from 'UI/Components/AchievementTracing/AchievementTracing.js';
import { hasTracked, clearTracked } from 'UI/Components/Achievement/AchievementTracking.js';

import MainEngine from './MapEngine/Main.js';
import MapStateEngine from './MapEngine/MapState.js';
import NPCEngine from './MapEngine/NPC.js';
import EntityEngine, { clearEntitySessionState } from './MapEngine/Entity.js';
import ItemEngine from './MapEngine/Item.js';
import MailEngine from './MapEngine/Mail.js';
import PrivateMessageEngine from './MapEngine/PrivateMessage.js';
import StorageEngine from './MapEngine/Storage.js';
import GroupEngine from './MapEngine/Group.js';
import GuildEngine from './MapEngine/Guild.js';
import SkillEngine from './MapEngine/Skill.js';
import ChatRoomEngine from './MapEngine/ChatRoom.js';
import PetEngine from './MapEngine/Pet.js';
import HomunEngine from './MapEngine/Homun.js';
import MercenaryEngine from './MapEngine/Mercenary.js';
import ElementalEngine from './MapEngine/Elemental.js';
import MemorialDungeonEngine from './MapEngine/MemorialDungeon.js';
import MemorialDungeon from 'UI/Components/MemorialDungeon/MemorialDungeon.js';
import StoreEngine from './MapEngine/Store.js';
import SearchStoreEngine from './MapEngine/SearchStore.js';
import TradeEngine from './MapEngine/Trade.js';
import FriendsEngine from './MapEngine/Friends.js';
import UIOpenEngine from './MapEngine/UIOpen.js';
import QuestEngine from './MapEngine/Quest.js';
import RodexEngine from './MapEngine/Rodex.js';
import RouletteEngine from './MapEngine/Roulette.js';
import PCGoldTimerEngine from './MapEngine/PCGoldTimer.js';
import CaptchaEngine from './MapEngine/Captcha.js';
import BattlegroundEngine from './MapEngine/Battleground.js';
import CameraInfoEngine, { onMapStart as showCameraInfo } from './MapEngine/CameraInfo.js';
import ClanEngine from './MapEngine/Clan.js';
import CashShopEngine from './MapEngine/CashShop.js';
import BankEngine from './MapEngine/Bank.js';
import EntryQueueEngine from './MapEngine/EntryQueue.js';
import AchievementEngine from './MapEngine/Achievement.js';
import CashEmotionEngine, { onEmotionShown as onCashEmotionShown } from './MapEngine/CashEmotion.js';
import CashEmotionList from 'UI/Components/CashEmotionList/CashEmotionList.js';
import RuneSystemEngine, { isSupported as isRuneSystemSupported } from './MapEngine/RuneSystem.js';
import RuneSystemManager from 'DB/RuneSystem/RuneSystemManager.js';
import RuneSystem from 'UI/Components/RuneSystem/RuneSystem.js';
import MovementController from './MapEngine/MovementController.js';
import ChatRoom from 'UI/Components/ChatRoom/ChatRoom.js';
import AgencyJoinRequest from 'UI/Components/AdventurerAgency/AgencyJoinRequest.js';
import { reapplyPlayerStatuses, clearPlayerStatuses } from 'Renderer/Effects/RagEffect/StatusChange.js';

/**
 * @type {string} mapname
 */
let _mapName = '';

/**
 * @type {boolean} is initialized
 */
let _isInitialised = false;

let _exiting = false;
let _exitTimer = null;

let snCounter = 0;
let chatLines = 0;

const packetMap = new Map();
/**
 * @namespace MapEngine
 */
class MapEngine {
	/**
	 * @type {boolean} do we need to update UI versions?
	 */
	static needsUIVerUpdate = false;

	/**
	 * Connect to Map Server
	 *
	 * @param {number|string} ip
	 * @param {number} port
	 * @param {string} mapName
	 */
	static init(ip, port, mapName) {
		_mapName = mapName;
		_exiting = false;
		_exitTimer = null;

		Network.onDisconnect = onMapDisconnect;

		// Connect to map server
		const forceAddress = Configs.get('forceUseAddress');
		const server_info = Configs.getServer();
		const current_ip = forceAddress
			? server_info.address
			: typeof ip === 'string'
				? ip
				: Network.utils.longToIP(ip);
		// what the rune tablet knows is the last character's
		if (isRuneSystemSupported()) {
			RuneSystemManager.load().then(() => RuneSystemManager.resetState());
		}

		Network.connect(
			current_ip,
			port,
			success => {
				// Force reloading map
				MapRenderer.currentMap = '';

				// Fail to connect...
				if (!success) {
					cleanupMapSession({ closeNetwork: false, stopAudio: true, clearBackground: true });
					UIManager.showErrorBox(DB.getMessage(1));
					return;
				}

				// Success, try to login.
				if (Configs.get('sendInitialPing')) {
					Network.sendPacket(new PACKET.CZ.PING_LIVE());
				}

				let pkt;
				if (PACKETVER.value >= 20180307) {
					pkt = new PACKET.CZ.ENTER2();
				} else {
					pkt = new PACKET.CZ.ENTER();
				}
				pkt.AID = Session.AID;
				pkt.GID = Session.GID;
				pkt.AuthCode = Session.AuthCode;
				pkt.clientTime = Date.now();
				if (Configs.get('sendInitialPing')) {
					pkt.unknown = 0xef140019;
					pkt.unknownFirst = true;
				}
				pkt.Sex = Session.Sex;
				Network.sendPacket(pkt);

				// Server send back AID
				Network.read(fp => {
					// PACKETVER < 20070521: the map-server prefixes the stream with a raw
					// 4-byte account id (no packet header) before the first real packet.
					// It must be consumed even when TCP coalesces it with following packets;
					// the previous fp.length === 4 check only worked when the AID arrived in
					// its own segment, otherwise the parser read the AID as an opcode and
					// desynced the whole stream.
					if (PACKETVER.value < 20070521) {
						Session.AID = fp.readLong();
						Session.Entity.GID = Session.AID;
					}
				});

				const hbt = new PACKET.CZ.HBT();
				const is_sec_hbt = Configs.get('sec_HBT', null);

				// Ping
				let ping;
				const SP = Session.ping;
				Session.resetServerTime();

				if (PACKETVER.value >= 20180307) {
					ping = new PACKET.CZ.REQUEST_TIME2();
				} else {
					ping = new PACKET.CZ.REQUEST_TIME();
				}
				const startTick = Date.now();
				Network.setPing(() => {
					if (is_sec_hbt) {
						Network.sendPacket(hbt);
					}

					const now = Date.now();
					ping.clientTime = now - startTick;

					if (!SP.returned && SP.pingTime) {
						console.warn('[Network] The server did not answer the previous PING!');
					}
					SP.pingTime = ping.clientTime;
					SP.syncRequestTick = now;
					SP.returned = false;

					Network.sendPacket(ping);
				});

				Session.Playing = true;
			},
			true
		);

		// Select UI version when needed
		if (MapEngine.needsUIVerUpdate || !_isInitialised) {
			if (PACKETVER.value < 20200520) {
				BasicInfo.selectUIVersion();
			}
			// Batch-select all map-phase versioned UIs (skips BasicInfo — job-based)
			UIVersionManager.selectAll();
		}

		// Do not hook multiple time
		if (!_isInitialised) {
			_isInitialised = true;

			MapControl.init();
			MapControl.onRequestWalk = onRequestWalk;
			MapControl.onRequestStopWalk = onRequestStopWalk;
			MapControl.onRequestDropItem = onDropItem;

			MovementController.setMenuWindowCheck(
				() =>
					(LaphineSys.__loaded && LaphineSys.__active && LaphineSys.ui.is(':visible')) ||
					(LaphineUpg.__loaded && LaphineUpg.__active && LaphineUpg.ui.is(':visible')) ||
					(ItemReform.__loaded && ItemReform.__active && ItemReform.ui.is(':visible')) ||
					RuneSystem.isOpen()
			);

			// Hook packets
			Network.hookPacket(PACKET.ZC.AID, onReceiveAccountID);
			Network.hookPacket(PACKET.ZC.ACCEPT_ENTER, onConnectionAccepted);
			Network.hookPacket(PACKET.ZC.ACCEPT_ENTER2, onConnectionAccepted);
			Network.hookPacket(PACKET.ZC.ACCEPT_ENTER3, onConnectionAccepted);
			Network.hookPacket(PACKET.ZC.NPCACK_MAPMOVE, onMapChange);
			Network.hookPacket(PACKET.ZC.NPCACK_ENABLE, onNpcAckEnable);
			Network.hookPacket(PACKET.ZC.NPCACK_SERVERMOVE, onServerChange);
			Network.hookPacket(PACKET.ZC.NPCACK_SERVERMOVE2, onServerChange);
			Network.hookPacket(PACKET.ZC.ACCEPT_QUIT, onExitSuccess);
			Network.hookPacket(PACKET.ZC.REFUSE_QUIT, onExitFail);
			Network.hookPacket(PACKET.ZC.RESTART_ACK, onRestartAnswer);
			Network.hookPacket(PACKET.ZC.ACK_REQ_DISCONNECT, onDisconnectAnswer);
			Network.hookPacket(PACKET.ZC.NOTIFY_TIME, onPong);
			Network.hookPacket(PACKET.ZC.PING_LIVE, onPingLive);
			Network.hookPacket(PACKET.ZC.CONFIG_NOTIFY, onConfigNotify);
			Network.hookPacket(PACKET.ZC.CONFIG_NOTIFY2, onConfigNotify);
			Network.hookPacket(PACKET.ZC.CONFIG_NOTIFY3, onConfigNotify);
			Network.hookPacket(PACKET.ZC.CONFIG_NOTIFY4, onConfigNotify);
			Network.hookPacket(PACKET.ZC.CONFIG, onConfig);
			Network.hookPacket(PACKET.ZC.CONFIG_INFO_ALL, onConfigInfoAll);
			Network.hookPacket(PACKET.ZC.REFUSE_ENTER, onConnectionRefused);

			// hook reassembly packets and map the responses
			for (let i = 1; i <= 42; i++) {
				const id = String(i).padStart(2, '0');

				const ZC = PACKET.ZC[`REASSEMBLY_AUTH${id}`];
				const CZ = PACKET.CZ[`REASSEMBLY_AUTH${id}`];

				packetMap.set(ZC, CZ);
				Network.hookPacket(ZC, onReassemblyAuth);
			}

			// Extend controller
			MainEngine();
			MapStateEngine();
			NPCEngine();
			EntityEngine();
			ItemEngine();
			MailEngine();
			PrivateMessageEngine();
			StorageEngine();
			GroupEngine.init();
			GuildEngine.init();
			SkillEngine();
			ChatRoomEngine();
			PetEngine();
			HomunEngine();
			MercenaryEngine();
			ElementalEngine();
			MemorialDungeonEngine();
			StoreEngine();
			SearchStoreEngine.init();
			TradeEngine();
			FriendsEngine.init();
			UIOpenEngine();
			QuestEngine();
			RodexEngine();
			RouletteEngine();
			PCGoldTimerEngine();
			CaptchaEngine();
			BattlegroundEngine.init();
			CameraInfoEngine();
			ClanEngine();
			CashEmotionEngine();
			// every version: the handlers check the current server's
			RuneSystemEngine();
			if (Configs.get('enableCashShop')) {
				CashShopEngine();
			}

			if (Configs.get('enableAchievements') && PACKETVER.value >= 20150513) {
				AchievementEngine();
			}

			if (Configs.get('enableBank')) {
				BankEngine.init();
			}

			// Every server: the battle button checks the current one's version
			EntryQueueEngine.init();

			// Prepare UI
			Escape.prepare();
			PvPTimer.prepare();
			PvPCount.prepare();
			Inventory.prepare();
			CartItems.prepare();
			Vending.prepare();
			ChangeCart.prepare();
			Equipment.prepare();
			ShortCuts.prepare();
			ShortCut.prepare();
			ChatRoomCreate.prepare();
			Emoticons.prepare();
			FPS.prepare();
			PartyFriends.prepare();
			StatusIcons.prepare();
			ChatBox.prepare();
			ChatBoxSettings.prepare();
			Guild.prepare();
			WorldMap.prepare();
			SkillListMH.homunculus.prepare();
			SkillListMH.mercenary.prepare();
			Rodex.prepare();
			RodexIcon.prepare();
			Roulette.prepare();
			PCGoldTimer.prepare();
			Navigation.prepare();
			CaptchaUpload.prepare();
			CaptchaSelector.prepare();
			CaptchaAnswer.prepare();
			CaptchaPreview.prepare();
			Clan.prepare();

			if (Configs.get('enableMapName')) {
				MapName.prepare();
			}

			if (Configs.get('enableCashShop')) {
				CashShopIcon.prepare();
				CashShop.prepare();
			}

			if (Configs.get('enableBank')) {
				Bank.prepare();
			}

			if (PACKETVER.value >= 20090617) {
				WhisperBox.prepare();
				WhisperBox.init();
			}

			if (PACKETVER.value >= 20141016) {
				VendingReport.prepare();
			}

			if (PACKETVER.value >= 20160601) {
				LaphineSys.prepare();
			}

			if (PACKETVER.value >= 20170726) {
				LaphineUpg.prepare();
			}

			if (Configs.get('enableRefineUI') && PACKETVER.value >= 20161012) {
				Refine.prepare();
			}

			if (PACKETVER.value >= 20170208) {
				SwitchEquip.prepare();
				SwitchEquip.onAddSwitchEquip = onAddSwitchEquip;
				SwitchEquip.onRemoveSwitchEquip = onRemoveSwitchEquip;
			}

			if (Configs.get('enableCheckAttendance') && PACKETVER.value >= 20180307) {
				CheckAttendance.prepare();
			}

			if (PACKETVER.value >= 20200916) {
				ItemReform.prepare();
			}

			if (PACKETVER.value >= 20220330) {
				Reputation.prepare();
			}

			if (Configs.get('enableAchievements') && PACKETVER.value >= 20150513) {
				Achievement.prepare();
			}

			// Bind UI
			PetInformations.onConfigUpdate = onConfigUpdate;
			HomunInformations.onConfigUpdate = onConfigUpdate;
			Escape.onExitRequest = onExitRequest;
			Escape.onCharSelectionRequest = onRestartRequest;
			Escape.onReturnSavePointRequest = onReturnSavePointRequest;
			Escape.onResurectionRequest = onResurectionRequest;
			ChatBox.onRequestTalk = onRequestTalk;
			WhisperBox.onRequestTalk = onRequestTalk;
		}

		// Init selected UIs when needed
		if (MapEngine.needsUIVerUpdate || !_isInitialised) {
			// Prepare UIs
			MiniMap.prepare();
			SkillList.prepare();
			if (PACKETVER.value < 20200520) {
				BasicInfo.prepare();
			}
			Equipment.prepare();
			Quest.prepare();
			WinStats.prepare();
			PartyFriends.selectUIVersion();

			// Bind UIs
			WinStats.onRequestUpdate = onRequestStatUpdate;
			Equipment.onUnEquip = onUnEquip;
			Equipment.onConfigUpdate = onConfigUpdate;
			Equipment.onEquipItem = onEquipItem;
			Equipment.onRemoveOption = onRemoveOption;
			Inventory.onUseItem = onUseItem;
			Inventory.onEquipItem = onEquipItem;

			// Avoid zone server change init
			MapEngine.needsUIVerUpdate = false;
		}
	}
}

/**
 * Pong from server
 * TODO: check the time ?
 */
function onPong(pkt) {
	const SP = Session.ping;
	const now = Session.getReplayNow();

	SP.returned = true;
	SP.pongTime = now;
	SP.value = SP.syncRequestTick ? Math.max(0, now - SP.syncRequestTick) : 0;

	if (Session.serverTimeSyncCount === 0) {
		Session.setServerTime(pkt.time, now);
	} else {
		Session.syncServerTime(pkt.time, now);
	}
	Session.serverTimeSyncCount++;
	Session.addPingSample(SP.value);
}

/**
 * Re-enable player movement after warp/NPC lock (ID_ZC_NPCACK_ENABLE = 0x93)
 */
function onNpcAckEnable() {
	MovementController.setNoMove(false);
}

/**
 * Ping from server?
 */
function onPingLive(pkt) {
	const pong_pkt = new PACKET.CZ.PING_LIVE();
	Network.sendPacket(pong_pkt);
}

/**
 * Player settings received on map enter (0x0BC9)
 *
 * @param {object} pkt - PACKET_ZC_CONFIG_INFO_ALL
 */
function onConfigInfoAll(pkt) {
	if (Equipment && typeof Equipment.setEquipConfig === 'function') {
		Equipment.setEquipConfig(pkt.open_equip);
	}
	if (Session.Entity) {
		Session.Entity.call_flag = pkt.call_deny;
	}
	if (PetInformations && typeof PetInformations.setFeedConfig === 'function') {
		PetInformations.setFeedConfig(pkt.pet_autofeed);
	}
	if (HomunInformations && typeof HomunInformations.setFeedConfig === 'function') {
		HomunInformations.setFeedConfig(pkt.homun_autofeed);
	}
	if (Equipment && typeof Equipment.setCostumeConfig === 'function') {
		Equipment.setCostumeConfig(pkt.costume);
	}
}

/**
 * Receive user config from server
 *
 * @param {object} pkt - PACKET_ZC_CONFIG
 */
function onConfig(pkt) {
	switch (pkt.Config) {
		case 0:
			Equipment.setEquipConfig(pkt.Value);
			ChatBox.addText(DB.getMessage(1358 + (pkt.Value ? 1 : 0)), ChatBox.TYPE.INFO, ChatBox.FILTER.PUBLIC_LOG);
			break;
		case 1:
			Session.Entity.call_flag = pkt.Value;
			ChatBox.addText(DB.getMessage(2978 + (pkt.Value ? 0 : 1)), ChatBox.TYPE.INFO, ChatBox.FILTER.PUBLIC_LOG);
			break;
		case 2:
			PetInformations.setFeedConfig(pkt.Value);
			ChatBox.addText(DB.getMessage(2579 + (pkt.Value ? 0 : 1)), ChatBox.TYPE.INFO, ChatBox.FILTER.PUBLIC_LOG);
			break;
		case 3:
			HomunInformations.setFeedConfig(pkt.Value);
			ChatBox.addText(DB.getMessage(3282 + (pkt.Value ? 0 : 1)), ChatBox.TYPE.INFO, ChatBox.FILTER.PUBLIC_LOG);
			break;
		case 5:
			Equipment.setCostumeConfig(pkt.Value);
			break;
		default:
			console.error('[PACKET_ZC_CONFIG] Unknown Config Type %d (value:%d)', pkt.Config, pkt.Value);
	}
}

/**
 * Show some system configs
 *
 * @param {object} pkt - PACKET_ZC_CONFIG_NOTIFY
 */
function onConfigNotify(pkt) {
	if (typeof pkt.show_eq_flag !== 'undefined') {
		Equipment.setEquipConfig(pkt.show_eq_flag);
		ChatBox.addText(DB.getMessage(1358 + (pkt.show_eq_flag ? 1 : 0)), ChatBox.TYPE.INFO, ChatBox.FILTER.PUBLIC_LOG);
	}
	if (typeof pkt.pet_autofeeding_flag !== 'undefined') {
		PetInformations.setFeedConfig(pkt.pet_autofeeding_flag);
		ChatBox.addText(
			DB.getMessage(2579 + (pkt.pet_autofeeding_flag ? 0 : 1)),
			ChatBox.TYPE.INFO,
			ChatBox.FILTER.PUBLIC_LOG
		);
	}
	if (typeof pkt.call_flag !== 'undefined') {
		Session.Entity.call_flag = pkt.call_flag;
		ChatBox.addText(DB.getMessage(2978 + (pkt.call_flag ? 0 : 1)), ChatBox.TYPE.INFO, ChatBox.FILTER.PUBLIC_LOG);
	}
	if (typeof pkt.homunculus_autofeeding_flag !== 'undefined') {
		HomunInformations.setFeedConfig(pkt.homunculus_autofeeding_flag);
		ChatBox.addText(
			DB.getMessage(3282 + (pkt.homunculus_autofeeding_flag ? 0 : 1)),
			ChatBox.TYPE.INFO,
			ChatBox.FILTER.PUBLIC_LOG
		);
	}
}

/**
 * Server update our account id
 *
 * @param {object} pkt - PACKET.ZC.AID
 */
function onReceiveAccountID(pkt) {
	Session.AID = pkt.AID;
	Session.Entity.GID = pkt.AID;
}

/**
 * Map accept us to enter the map
 *
 * @param {object} pkt - PACKET.ZC.ACCEPT_ENTER
 */
function onConnectionAccepted(pkt) {
	Session.Entity.onWalkEnd = onWalkEnd;
	Session.Entity.onPreengageMove = (x, y) => MovementController.requestMovePrimitive(x, y);
	Session.Entity.standTick = Date.now() - 1200;
	MovementController.setNoMove(false);
	MovementController.resetMoveState();

	if ('sex' in pkt && pkt.sex < 2) {
		Session.Entity.sex = pkt.sex;
	}

	// Reset
	Session.petId = 0;
	Session.hasParty = false;
	Session.isPartyLeader = false;
	Session.hasGuild = false;
	Session.guildPermission = 0;
	Session.guildOnlineCount = 0;
	GuildEngine.resetForNewCharacter();

	// No reply comes for an /ex or /in sent on the previous connection
	ChatBox.PrivateMessageStorage.blockNicks.length = 0;

	Session.homunId = 0;

	// clevel is already populated by Entity.set() in the Player constructor

	Session.mapState = {
		property: 0,
		type: 0,
		flag: 0,
		isPVPZone: false,
		isAgitZone: false,
		isPVP: false,
		isGVG: false,
		isSiege: false,
		isNoLockOn: false,
		showPVPCounter: false,
		showBFCounter: false,
		isBattleField: false
	};

	if (PACKETVER.value >= 20200520) {
		BasicInfo.selectUIVersionWithJob(DB.getJobClass(Session.Entity._job));
		BasicInfo.prepare();
	}

	BasicInfo.update('blvl', Session.Entity.clevel);
	BasicInfo.update('jlvl', Session.Entity.joblevel);
	BasicInfo.update('zeny', Session.Entity.money);
	BasicInfo.update('name', Session.Entity.display.name);
	// the character's own job, as the client reads it: `job` is the look (a Madogear armour's 4279 has no name)
	BasicInfo.update('job', Session.Entity._job);

	// Fix http://forum.robrowser.com/?topic=32177.0
	onMapChange({
		xPos: pkt.PosDir[0],
		yPos: pkt.PosDir[1],
		mapName: _mapName
	});
}

/**
 * onConnectionRefused
 *
 * @param {object} pkt - PACKET.ZC.REFUSE_ENTER
 */
function onConnectionRefused(pkt) {
	cleanupMapSession({ closeNetwork: true, stopAudio: true, clearBackground: true });
	UIManager.showErrorBox(DB.getMessage(9)); // MSI_ACCESS_DENIED = Rejected from Server.
}

/**
 * Changing map, loading new map
 *
 * @param {object} pkt - PACKET.ZC.NPCACK_MAPMOVE
 */
function onMapChange(pkt) {
	// the vendor search window closes with the map
	SearchStoreEngine.close();
	// so does the emotion list, and an emotion asked for is forgotten
	CashEmotionList.remove();
	onCashEmotionShown();
	// a new world has no score until the server sends one
	BattlegroundEngine.onMapChange();
	// a new world: not party-restricted until ZC_NOTIFY_MAPPROPERTY2 says so
	Session.mapState.partyRestricted = false;
	// nor a PK, siege or event PvP world until the map properties say so
	Session.mapState.isPKZone = false;
	Session.mapState.isSiegeMode = false;
	Session.mapState.isEventPVPMode = false;
	MapRenderer.onLoad = () => {
		Session.Entity.set({
			PosDir: [pkt.xPos, pkt.yPos, 0],
			// Use Session.AID rather than Session.Entity.GID here:
			// EntityManager removes Session.Entity during map transition, which
			// triggers Entity.clean() and sets this.GID = -1. Reading the GID
			// back from the entity at this point would produce -1.
			// Session.AID (account ID) equals the player's entity GID on the
			// map server and is never mutated by entity cleanup.
			GID: Session.AID
		});
		Session.Entity.standTick = Date.now() - 1200;
		Session.Entity.onPreengageMove = (x, y) => MovementController.requestMovePrimitive(x, y);
		MovementController.setNoMove(false);
		MovementController.resetMoveState();
		EntityManager.add(Session.Entity);
		if (Session.Entity.effectState & StatusConst.EffectState.FALCON) {
			if (!Session.Entity.falcon) {
				Session.Entity.falcon = new Entity();
			}

			const angle = (6 - Session.Entity.direction) * (Math.PI / 4);
			const behindX = Session.Entity.position[0] - Math.cos(angle);
			const behindY = Session.Entity.position[1] - Math.sin(angle);
			Session.Entity.falcon.set({
				objecttype: Session.Entity.falcon.constructor.TYPE_FALCON,
				GID: Session.Entity.GID + '_FALCON',
				PosDir: [behindX, behindY, 0],
				job: Session.Entity._job + '_FALCON',
				speed: Math.max(Session.Entity.walk.speed - 50, 1),
				name: '',
				hp: -1,
				maxhp: -1,
				hideShadow: true
			});
			EntityManager.add(Session.Entity.falcon);
		}
		if (Session.Entity.effectState & StatusConst.EffectState.WUG) {
			if (!Session.Entity.wug) {
				Session.Entity.wug = new Entity();
			}

			const angle = (6 - Session.Entity.direction) * (Math.PI / 4);
			const behindX = Session.Entity.position[0] - Math.cos(angle);
			const behindY = Session.Entity.position[1] - Math.sin(angle);
			Session.Entity.wug.set({
				objecttype: Session.Entity.wug.constructor.TYPE_WUG,
				GID: Session.Entity.GID + '_WUG',
				PosDir: [behindX, behindY, 0],
				job: Session.Entity._job + '_WUG',
				speed: Math.max(Session.Entity.walk.speed - 50, 1),
				name: '',
				hp: -1,
				maxhp: -1
			});
			EntityManager.add(Session.Entity.wug);
		}
		if (Session.hasCart || Session.Entity.hasCart) {
			const realCartNum = DB.isSuperNovice(Session.Entity._job)
				? 0
				: Session.CartNum || Session.Entity.CartNum || 1;
			Session.Entity.setCart(true, realCartNum);
		}
		// remove stale aura state and load aura in new map
		Session.Entity.aura.remove(EffectManager);
		Session.Entity.aura.load(EffectManager);
		// CPlayer::Initialize: the effects of the player's statuses, once on each map (ReapplySkillEffects).
		// Only effects: one that fails must not stop the map from finishing its load.
		try {
			reapplyPlayerStatuses(Session.Entity);
		} catch (error) {
			console.error('[MapEngine] reapplying the player status effects failed:', error);
		}

		// Spawn all signboards for the current map
		const mapName = MapRenderer.currentMap.replace('.gat', '').toLowerCase();
		const signboards = DB.getAllSignboardsForMap(mapName);

		if (signboards) {
			for (const x in signboards) {
				for (const y in signboards[x]) {
					const signboardData = signboards[x][y];
					SignboardManager.add(parseInt(x), parseInt(y), signboardData);
				}
			}
		}

		// Initialize camera
		Camera.setTarget(Session.Entity);
		Camera.init();

		// Add Game UI
		MiniMap.append();
		MiniMap.setMap(MapRenderer.currentMap);
		if (Configs.get('enableMapName')) {
			MapName.setMap(MapRenderer.currentMap);
			MapName.append();
		}
		ChatBox.append();
		ChatBoxSettings.append();
		BasicInfo.append();
		Escape.append();
		Inventory.append();
		CartItems.append();
		Vending.append();
		ChangeCart.append();
		CartDecoration.append();
		Equipment.append();
		ShortCuts.append();
		StatusIcons.append();
		ShortCut.append();
		QuickSlot.append();
		ChatRoomCreate.append();
		Emoticons.append();
		SkillList.append();
		FPS.append();
		PartyFriends.append();
		Guild.append();
		WorldMap.append();
		SkillListMH.homunculus.append();
		SkillListMH.mercenary.append();
		MobileUI.append();
		JoystickUI.append();
		Roulette.append();
		Navigation.append();
		showCameraInfo();
		// the tracing window comes back on each map while something is followed
		if (Configs.get('enableAchievements') && PACKETVER.value >= 20150513 && hasTracked()) {
			AchievementTracing.open();
		}

		PCGoldTimer.open();

		WinStats.append();

		Quest.append();

		// the memorial dungeon window comes back if it was open
		MemorialDungeon.onMapLoaded();

		if (Configs.get('enableCashShop')) {
			CashShopIcon.append();
		}

		if (Configs.get('enableCheckAttendance') && PACKETVER.value >= 20180307) {
			CheckAttendance.append();
		}

		// Reload plugins
		PluginManager.init();

		// The tip box, on the first map, when it is shown at start-up
		TipBox.onFirstMap();

		// Map loaded
		Network.sendPacket(new PACKET.CZ.NOTIFY_ACTORINIT());

		// Rates Info
		if (Session.ratesInfo) {
			Announce.append();
			Announce.set(Session.ratesInfo, '#FFFF00', true);
		}

		// Request cash shop items
		if (PACKETVER.value >= 20130320 && Session.requestCashShop) {
			Network.sendPacket(new PACKET.CZ.PC_CASH_POINT_ITEMLIST());
			Session.requestCashShop = false;
		}

		// send request blocking play cancel
		if (PACKETVER.value >= 20130320) {
			Network.sendPacket(new PACKET.CZ.BLOCKING_PLAY_CANCEL());
		}

		// Remount ReplayControl after UIManager.removeComponents() on every map load or same-map teleport
		if (typeof MapEngine.onReplayMapLoad === 'function') {
			MapEngine.onReplayMapLoad();
		}
	};

	MapRenderer.setMap(pkt.mapName);
}

/**
 * Change zone server
 *
 * @param {object} pkt - PACKET.ZC.NPCACK_SERVERMOVE
 */
function onServerChange(pkt) {
	MovementController.setNoMove(true);
	if (Session.Entity) {
		Session.Entity.setState(Session.Entity.ACTION.IDLE, true);
	}
	Network.onDisconnect = null;
	Network.expectClose();
	MapEngine.init(pkt.addr.ip, pkt.addr.port, pkt.mapName);
}

/**
 * Resets the per-character UI state shared by the exit and restart flows.
 * Components that were never prepared have no root element to clean.
 */
/**
 * Clear navigation when leaving the map server.
 *
 * Navigation has persistent floor arrows and a cached world-map overlay. These
 * are not part of the normal canvas/map renderer cleanup, so they must be
 * explicitly reset before going back to character select or login.
 */
function clearNavigationForMapExit() {
	if (!Navigation) {
		return;
	}

	if (typeof Navigation.resetNavigationState === 'function') {
		Navigation.resetNavigationState({
			resetMapData: true,
			terminateWorker: true,
			clearTitles: true
		});
	} else if (typeof Navigation.clear === 'function') {
		Navigation.clear();
	}

	if (Navigation.__loaded && typeof Navigation.remove === 'function') {
		Navigation.remove();
	}
}

function cleanGameUI() {
	clearNavigationForMapExit();
	NPCEngine.clean();
	SearchStoreEngine.close();
	WhisperBox.clearAll();
	// The dungeon belongs to this character's session (the client clears
	// memorialWindowOpen when it connects to a zone server)
	MemorialDungeon.close();
	// an engine, not a UI component: it has no __loaded, so the task list below would skip it
	EntryQueueEngine.clean();
	AgencyJoinRequest.clean();
	Roulette.clean();

	const tasks = [
		[BasicInfo, 'clean'],
		[BasicInfo, 'remove'],
		[PlayerViewEquip, 'remove'],
		[StatusIcons, 'clean'],
		[ChatBox, 'clean'],
		[ShortCut, 'clean'],
		[QuickSlot, 'clean'],
		[Quest, 'clean'],
		[PartyFriends, 'clean'],
		[CashShop, 'clean']
	];

	for (const [target, method] of tasks) {
		if (target && target.__loaded && typeof target[method] === 'function') {
			target[method]();
		}
	}

	// score, team and /battlechat (an engine, so not in the __loaded task list above)
	BattlegroundEngine.clean();
}

/**
 * Ask the server to disconnect
 */
function onExitRequest() {
	const pkt = new PACKET.CZ.REQUEST_QUIT();
	Network.sendPacket(pkt);

	// Wait a second, if no answer from the server, then close it.
	_exitTimer = Events.setTimeout(() => {
		_exitTimer = null;
		onExitSuccess();
	}, 1000);
}

/**
 * Server don't want us to disconnect yet
 *
 * @param {object} pkt - PACKET.ZC.REFUSE_QUIT
 */
function onExitFail(pkt) {
	ChatBox.addText(DB.getMessage(502), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
}

/**
 * Tear down active map session state, UI components, scene timers, and audio.
 *
 * @param {object} [options]
 * @param {boolean} [options.closeNetwork=false] - Close active socket without firing onDisconnect
 * @param {boolean} [options.stopAudio=true] - Stop SoundManager and BGM
 * @param {boolean} [options.clearBackground=false] - Immediately dismiss any loading background
 */
function cleanupMapSession({ closeNetwork = false, stopAudio = true, clearBackground = false } = {}) {
	if (_exitTimer !== null) {
		Events.clearTimeout(_exitTimer);
		_exitTimer = null;
	}

	Network.onDisconnect = null;
	MapRenderer.cancelLoad();
	if (clearBackground) {
		Background.clear();
	}
	Session.Playing = false;

	MapEngine.onReplayMapLoad = null;
	if (typeof MapEngine.onReplayExit === 'function') {
		const onReplayExit = MapEngine.onReplayExit;
		MapEngine.onReplayExit = null;
		onReplayExit();
	}

	GuildEngine.clearReplayEmblems();
	GuildEngine.guild_id = 0;
	clearPlayerStatuses();
	cleanGameUI();
	// nothing is followed after leaving the map
	clearTracked();
	Mouse.intersect = false;
	UIManager.removeComponents();
	Preferences.endReplayIsolation();
	BGM.syncVolumeFromPreferences();
	SoundManager.syncVolumeFromPreferences();
	Events.freeScene();
	Session.resetReplayClock();

	if (closeNetwork) {
		Network.expectClose();
		Network.close();
	}

	Renderer.stop();
	MapRenderer.free();
	clearEntitySessionState();
	Session.resetCharacter();

	if (stopAudio) {
		SoundManager.stop();
		BGM.stop();
	}
}

/**
 * Unexpected disconnect while connected to map server
 */
function onMapDisconnect() {
	if (_exiting) {
		return;
	}
	_exiting = true;
	cleanupMapSession({ closeNetwork: false, stopAudio: true, clearBackground: true });
	UIManager.showErrorBox('Disconnected from Server.');
}

/**
 * Server accept to disconnect us
 *
 * @param {object} pkt - PACKET.ZC.REFUSE_QUIT
 */
function onExitSuccess() {
	if (_exiting) {
		return;
	}
	_exiting = true;

	if (PACKETVER.value >= 20170315 && Session.WebToken) {
		ShortCut.saveToServer();
	}

	cleanupMapSession({ closeNetwork: true, stopAudio: true, clearBackground: true });
	import('Engine/GameEngine.js').then(m => m.default.reload());
}

/**
 * Try to return to char-server
 */
function onRestartRequest() {
	const pkt = new PACKET.CZ.RESTART();
	pkt.type = 1;
	Network.sendPacket(pkt);
}

/**
 * Go back to save point request
 */
function onReturnSavePointRequest() {
	const pkt = new PACKET.CZ.RESTART();
	pkt.type = 0;
	Network.sendPacket(pkt);
}

/**
 * Resurection feature
 */
function onResurectionRequest() {
	const pkt = new PACKET.CZ.STANDING_RESURRECTION();
	Network.sendPacket(pkt);
}

/**
 * Does the server want you to return to char-server ?
 *
 * @param {object} pkt - PACKET.ZC.RESTART_ACK
 */
function onRestartAnswer(pkt) {
	if (!pkt.type) {
		// Have to wait 10sec
		ChatBox.addText(DB.getMessage(502), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
	} else {
		MapEngine.onReplayMapLoad = null;
		if (typeof MapEngine.onReplayExit === 'function') {
			const onReplayExit = MapEngine.onReplayExit;
			MapEngine.onReplayExit = null;
			onReplayExit();
		}
		GuildEngine.clearReplayEmblems();
		GuildEngine.guild_id = 0;
		Session.Achievement = null;
		Session.PCGoldTimer = null;
		clearTracked();
		Mouse.intersect = false;
		onRestart();
	}
}

/**
 * Response from server to disconnect
 * @param pkt - {object}
 */
function onDisconnectAnswer(pkt) {
	switch (pkt.result) {
		// Disconnect
		case 0:
			Renderer.stop();
			onExitSuccess();
			break;

		case 1:
			// Have to wait 10 sec
			ChatBox.addText(DB.getMessage(502), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
			break;

		default:
	}
}

/**
 * ChatBox talk
 *
 * @param {string} user
 * @param {string} text
 * @param {number} target
 */
function onRequestTalk(user, text, target) {
	let pkt;
	const flag_party = text[0] === '%' || KEYS.CTRL;
	const flag_guild =
		text[0] === '$' ||
		(KEYS.ALT &&
			!(
				KEYS[0] ||
				KEYS[1] ||
				KEYS[2] ||
				KEYS[3] ||
				KEYS[4] ||
				KEYS[5] ||
				KEYS[6] ||
				KEYS[7] ||
				KEYS[8] ||
				KEYS[9]
			));

	text = text.replace(/^(\$|%)/, '');

	// Private messages
	if (user && user.length) {
		pkt = new PACKET.CZ.WHISPER();
		pkt.receiver = user;
		pkt.msg = text;
		Network.sendPacket(pkt);
		ChatBox.PrivateMessageStorage.nick = user;
		ChatBox.PrivateMessageStorage.msg = text;
		return;
	}

	// /battlechat: everything typed goes to the battleground team, except in a chat room
	// (MM_CHAT_BATTLEFIELD before any other target; ChatRoom calls without a target)
	if (Session.battleChat && target !== undefined) {
		BattlegroundEngine.sendChat(text);
		return;
	}

	// Set off/on flags
	if (flag_party) {
		target = (target & ~ChatBox.TYPE.PARTY) | (~target & ChatBox.TYPE.PARTY);
	}

	if (flag_guild) {
		target = (target & ~ChatBox.TYPE.GUILD) | (~target & ChatBox.TYPE.GUILD);
	}

	// Get packet
	if (target & ChatBox.TYPE.PARTY) {
		pkt = new PACKET.CZ.REQUEST_CHAT_PARTY();
	} else if (target & ChatBox.TYPE.GUILD) {
		pkt = new PACKET.CZ.GUILD_CHAT();
	} else if (target & ChatBox.TYPE.CLAN) {
		pkt = new PACKET.CZ.CLAN_CHAT();
	} else {
		pkt = new PACKET.CZ.REQUEST_CHAT();
		chatLines++;
	}

	// send packet
	const selfName = Session.Entity.display.rawName || Session.Entity.display.name;
	pkt.msg = selfName + ' : ' + text;
	Network.sendPacket(pkt);

	//Super Novice Chant
	if (chatLines > 7 && DB.isSuperNovice(Session.Entity._job)) {
		if (Math.floor((BasicInfo.base_exp / BasicInfo.base_exp_next) * 1000.0) % 100 == 0) {
			if (text == DB.getMessage(790)) {
				snCounter = 1;
			} else if (
				snCounter == 1 &&
				(text == DB.getMessage(791) + ' ' + Session.Entity.display.name + ' ' + DB.getMessage(792) ||
					text == DB.getMessage(791) + ' ' + selfName + ' ' + DB.getMessage(792))
			) {
				snCounter = 2;
			} else if (snCounter == 2 && text == DB.getMessage(793)) {
				snCounter = 3;
			} else if (snCounter == 3) {
				snCounter = 0;
				pkt = new PACKET.CZ.CHOPOKGI();
				Network.sendPacket(pkt);
			} else {
				snCounter = 0;
			}
		}
	}
}

/**
 * Remove cart/peco/falcon
 */
function onRemoveOption() {
	const pkt = new PACKET.CZ.REQ_CARTOFF();
	Network.sendPacket(pkt);
}

/**
 * @type {number} walk timer
 */
let _walkTimer = null;

/**
 * @type {number} Last ground click tick (matches the client's left button click tick)
 */
let _walkLastTick = 0;

/**
 * Ask to move (initial left-button press on map ground)
 */
function onRequestWalk() {
	Events.clearTimeout(_walkTimer);
	MovementController.checkNoMoveTimeout();

	if (Session.noMove) {
		return;
	}

	// If sitting, in a chat room, or holding Shift: update direction only (as the client does)
	if (Session.Entity.action === Session.Entity.ACTION.SIT || ChatRoom.isOpen || KEYS.SHIFT) {
		if (Session.Entity.lookTo(Mouse.world.x, Mouse.world.y)) {
			let pkt;
			if (PACKETVER.value >= 20180307) {
				pkt = new PACKET.CZ.CHANGE_DIRECTION2();
			} else {
				pkt = new PACKET.CZ.CHANGE_DIRECTION();
			}
			pkt.headDir = Session.Entity.headDir;
			pkt.dir = Session.Entity.direction;
			Network.sendPacket(pkt);
		}
		return;
	}

	walkIntervalProcess(true);
}

/**
 * Stop moving
 */
function onRequestStopWalk() {
	Events.clearTimeout(_walkTimer);
	_walkTimer = null;
}

/**
 * Moving function (matches the client's ground click + 600ms hold repeat)
 *
 * @param {boolean} [isInitialClick=false]
 */
function walkIntervalProcess(isInitialClick = false) {
	const now = Date.now();
	Events.clearTimeout(_walkTimer);
	_walkTimer = null;

	MovementController.checkNoMoveTimeout(now);
	if (Session.noMove) {
		_walkTimer = Events.setTimeout(() => walkIntervalProcess(false), MovementController.HOLD_MOVE_INTERVAL_MS);
		return;
	}

	// Official desktop client repeats held left-button walk every 600ms.
	// Events.setTimeout anchors deadlines to the last processed frame tick, so callbacks can
	// fire slightly early; rearm for the remaining delay and accept exact deadline equality.
	if (!isInitialClick) {
		const remaining = _walkLastTick + MovementController.HOLD_MOVE_INTERVAL_MS - now;
		if (remaining > 0) {
			_walkTimer = Events.setTimeout(() => walkIntervalProcess(false), remaining);
			return;
		}
	}

	if (Session.Entity.action === Session.Entity.ACTION.SIT || ChatRoom.isOpen || KEYS.SHIFT) {
		_walkTimer = Events.setTimeout(() => walkIntervalProcess(false), MovementController.HOLD_MOVE_INTERVAL_MS);
		return;
	}

	const isWalkable = Mouse.world.x > -1 && Mouse.world.y > -1;
	if (isWalkable) {
		const dest = [0, 0];
		if (MovementController.resolveGroundClickCell(Session.Entity, Mouse.world.x, Mouse.world.y, dest)) {
			MovementController.requestMove(dest[0], dest[1], now);
		}
	}

	_walkLastTick = now;
	_walkTimer = Events.setTimeout(() => walkIntervalProcess(false), MovementController.HOLD_MOVE_INTERVAL_MS);
}

/**
 * If the character moved to attack, once it finished to move ask to attack
 */
function onWalkEnd() {
	// Only dispatch queued action if the completed walk matches its target destination
	if (MovementController.isMoveActionReady(Session.Entity)) {
		const action = Session.moveAction;
		// Not sure why, but there is a synchronization error with the
		// server when moving to attack (wrong position).
		// So wait 50ms to be sure we are at the correct position before
		// performing an action
		Events.setTimeout(() => {
			if (Session.moveAction === action) {
				Network.sendPacket(action);
				MovementController.clearMoveAction();
			}
		}, 50);
	}
}

/**
 * Ask server to update status
 *
 * @param {number} id
 * @param {number} amount
 */
function onRequestStatUpdate(id, amount) {
	const pkt = new PACKET.CZ.STATUS_CHANGE();
	pkt.statusID = id;
	pkt.changeAmount = amount;

	Network.sendPacket(pkt);
}

/**
 * Drop item to the floor
 *
 * @param {number} index in inventory
 * @param {number} count to drop
 */
function onDropItem(index, count) {
	if (count) {
		let pkt;
		if (PACKETVER.value >= 20180307) {
			pkt = new PACKET.CZ.ITEM_THROW2();
		} else {
			pkt = new PACKET.CZ.ITEM_THROW();
		}
		pkt.Index = index;
		pkt.count = count;
		Network.sendPacket(pkt);
	}
}

/**
 * Use an item
 *
 * @param {number} item's index
 */
function onUseItem(index) {
	// Items are not usable when Laphine Synthesis, Upgrade, ItemReform UI is open (if they are available at all)
	if (
		(LaphineSys.__loaded && LaphineSys.__active && LaphineSys.ui.is(':visible')) ||
		(LaphineUpg.__loaded && LaphineUpg.__active && LaphineUpg.ui.is(':visible')) ||
		(ItemReform.__loaded && ItemReform.__active && ItemReform.ui.is(':visible'))
	) {
		return false;
	}

	// A selectable package box opens its chooser instead
	if (SelectPackageItemBox.openItem(Inventory.getItemByIndex(index))) {
		return false;
	}

	let pkt;
	if (PACKETVER.value >= 20180307) {
		// not sure - this date is when the shuffle packets stoped
		pkt = new PACKET.CZ.USE_ITEM2();
	} else {
		pkt = new PACKET.CZ.USE_ITEM();
	}
	pkt.index = index;
	pkt.AID = Session.Entity.GID;
	Network.sendPacket(pkt);
}

/**
 * Equip item
 *
 * @param {number} item's index
 * @param {number} where to equip
 */
function onEquipItem(index, location) {
	const pkt = new PACKET.CZ.REQ_WEAR_EQUIP();
	pkt.index = index;
	pkt.wearLocation = location;
	Network.sendPacket(pkt);
}

/**
 * Take off an equip
 *
 * @param {number} index to unequip
 */
function onUnEquip(index) {
	const pkt = new PACKET.CZ.REQ_TAKEOFF_EQUIP();
	pkt.index = index;
	Network.sendPacket(pkt);
}

/**
 * Add Switch Equip
 */
function onAddSwitchEquip(index, location) {
	const pkt = new PACKET.CZ.REQ_WEAR_SWITCHEQUIP_ADD();
	pkt.index = index;
	pkt.wearLocation = location;
	Network.sendPacket(pkt);
}

/**
 * Remove Switch Equip
 */
function onRemoveSwitchEquip(index) {
	const pkt = new PACKET.CZ.REQ_WEAR_SWITCHEQUIP_REMOVE();
	pkt.index = index;
	Network.sendPacket(pkt);
}

/**
 * Update config
 *
 * @param {number} config id (only type:0 is supported - equip)
 * @param {number} val
 */
function onConfigUpdate(type, val) {
	const pkt = new PACKET.CZ.CONFIG();
	pkt.Config = type;
	pkt.Value = val;
	Network.sendPacket(pkt);
}

/**
 * Go back from map-server to char-server
 */
function onRestart() {
	if (_exiting) {
		return;
	}
	_exiting = true;

	if (_exitTimer !== null) {
		Events.clearTimeout(_exitTimer);
		_exitTimer = null;
	}

	// Stop incoming map packets, pending map loads, and disconnect popups immediately
	Network.onDisconnect = null;
	Network.expectClose();
	Network.close();
	MapRenderer.cancelLoad();
	Session.Playing = false;
	Mouse.intersect = false;

	// The map stays drawn under the fade and goes once the screen is black
	import('Engine/CharEngine.js').then(m =>
		m.default.reload(() => {
			cleanupMapSession({ closeNetwork: false, stopAudio: false });
		})
	);
}

/**
 * Reply to reassembly auth packet
 * @param {object} pkt - packet
 */
function onReassemblyAuth(pkt) {
	for (const [ZC, CZ] of packetMap.entries()) {
		if (pkt instanceof ZC) {
			console.warn(`Reassembly Auth ${ZC.id} => ${CZ.id}`);
			Network.sendPacket(new CZ());
			return;
		}
	}
}

/**
 * Export
 */
MapEngine.onReplayExit = null;
MapEngine.onReplayMapLoad = null;
MapEngine.exit = onExitSuccess;
MapEngine.cleanup = cleanupMapSession;
MapEngine.cleanForReplayRestart = function cleanForReplayRestart() {
	cleanupMapSession({ closeNetwork: true, stopAudio: true, clearBackground: true });
};

export { onConfigInfoAll };
export default MapEngine;
