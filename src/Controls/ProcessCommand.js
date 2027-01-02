/**
 * Controls/ProcessCommand.js - extended from ChatBox
 *
 * Command in chatbox handler
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import DB from 'DB/DBManager.js';
import Emotions from 'DB/Emotions.js';
import BGM from 'Audio/BGM.js';
import Sound from 'Audio/SoundManager.js';
import Session from 'Engine/SessionStorage.js';
import PACKET from 'Network/PacketStructure.js';
import PACKETVER from 'Network/PacketVerManager.js';
import Network from 'Network/NetworkManager.js';
import ControlPreferences from 'Preferences/Controls.js';
import UIPreferences from 'Preferences/UI.js';
import AudioPreferences from 'Preferences/Audio.js';
import MapPreferences from 'Preferences/Map.js';
import CameraPreferences from 'Preferences/Camera.js';
import Camera from 'Renderer/Camera.js';
import { parseSetCamera, sendCameraInfo } from 'Engine/MapEngine/CameraInfo.js';
import { setServiceOption } from 'Renderer/Effects/RagEffect/ServiceOptions.js';
import { TT } from 'Renderer/Effects/RagEffect/gen/TalkType.gen.js';
import Renderer from 'Renderer/Renderer.js';
import Configs from 'Core/Configs.js';
import PerfProbe from 'Core/PerfProbe.js';
import EffectConst from 'DB/Effects/EffectConst.js';
import StatusState from 'DB/Status/StatusState.js';
import EntityManager from 'Renderer/EntityManager.js';
import EffectManager from 'Renderer/EffectManager.js';
import MapRenderer from 'Renderer/MapRenderer.js';
import ChatRoomCreate from 'UI/Components/ChatRoomCreate/ChatRoomCreate.js';
import ChatRoom from 'UI/Components/ChatRoom/ChatRoom.js';
import Group from 'Engine/MapEngine/Group.js';
import Friends from 'Engine/MapEngine/Friends.js';
import Guild from 'Engine/MapEngine/Guild.js';
import HomunInformations from 'UI/Components/HomunInformations/HomunInformations.js';
import MercenaryInformations from 'UI/Components/MercenaryInformations/MercenaryInformations.js';
import CaptchaUpload from 'UI/Components/Captcha/CaptchaUpload.js';
import CaptchaSelector from 'UI/Components/Captcha/CaptchaSelector.js';
import SnowWeather from 'Renderer/Effects/SnowWeather.js';
import RainWeather from 'Renderer/Effects/RainWeather.js';
import SakuraWeatherEffect from 'Renderer/Effects/SakuraWeatherEffect.js';
import PokJukWeatherEffect from 'Renderer/Effects/PokJukWeatherEffect.js';
import CloudWeatherEffect from 'Renderer/Effects/CloudWeatherEffect.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import { naviCommandTarget } from 'UI/Components/Navigation/NavigationWindowModel.js';
import UIManager from 'UI/UIManager.js';
import PCGoldTimer from 'UI/Components/PCGoldTimer/PCGoldTimer.js';
import TipBox from 'UI/Components/TipBox/TipBox.js';
import AdventurerAgency from 'UI/Components/AdventurerAgency/AdventurerAgency.js';
import RankingTypes from 'DB/Jobs/RankingTypes.js';

let aliases = {};
let _savedAuraMode = 1;

const CommandStore = {
	sound: {
		description: 'Toggles playing of sound effects',
		callback: function () {
			this.addText(DB.getMessage(27 + AudioPreferences.Sound.play), this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
			AudioPreferences.Sound.play = !AudioPreferences.Sound.play;
			AudioPreferences.save();
			if (AudioPreferences.Sound.play) {
				Sound.stop();
			}
		}
	},
	bgm: {
		description: 'Toggles playing of background music',
		callback: function () {
			this.addText(DB.getMessage(31 + AudioPreferences.BGM.play), this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
			AudioPreferences.BGM.play = !AudioPreferences.BGM.play;
			AudioPreferences.save();

			if (AudioPreferences.BGM.play) {
				BGM.play(BGM.filename);
			} else {
				BGM.stop();
			}
			return;
		}
	},
	effect: {
		description: 'Toggles the display of anything but basic graphical effects',
		callback: function () {
			this.addText(DB.getMessage(23 + MapPreferences.effect), this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
			MapPreferences.effect = !MapPreferences.effect;
			MapPreferences.save();

			EntityManager.forEach(function (entity) {
				entity.aura.load(EffectManager);
			});
			return;
		}
	},
	mineffect: {
		description: "Enables less graphically intense effects. This command does not work for Wizard's AoE skills.",
		callback: function () {
			this.addText(DB.getMessage(687 + MapPreferences.mineffect), this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
			MapPreferences.mineffect = !MapPreferences.mineffect;
			MapPreferences.save();
			// the client's toggle (TT_MIN_EFFECT_ON_OFF): the option the effects read for their min_ copies
			setServiceOption(TT.TT_MIN_EFFECT_ON_OFF, MapPreferences.mineffect);
			return;
		}
	},
	miss: {
		description: 'Toggles display of the ‘miss’ animation',
		callback: function () {
			this.addText(DB.getMessage(317 + MapPreferences.miss), this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
			MapPreferences.miss = !MapPreferences.miss;
			MapPreferences.save();
			return;
		}
	},
	li: {
		description: 'Toggles the chat announcements when a friend or a guild member connects or disconnects',
		callback: function () {
			// The client reports the state it is switching *to*, which reading the
			// flag before flipping it gives.
			const line = UIPreferences.li
				? DB.getMessage(1045, 'Do not display online status of friends in Chat Window.  [/li OFF]')
				: DB.getMessage(1044, 'Display online status of friends in Chat Window. [/li ON]');

			this.addText(line, this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
			UIPreferences.li = !UIPreferences.li;
			UIPreferences.save();
			return;
		}
	},
	aura: {
		description: 'Minimizes the aura effect for level 99 and 175 characters',
		callback: function () {
			const isSimplified = MapPreferences.aura > 1;
			this.addText(DB.getMessage(711 + isSimplified), this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
			MapPreferences.aura = isSimplified ? 1 : 2;
			MapPreferences.save();

			EntityManager.forEach(function (entity) {
				entity.aura.load(EffectManager);
			});
			return;
		}
	},
	aura2: {
		description: 'Disables the aura effect for level 99 and max-level characters',
		callback: function () {
			this.addText(
				DB.getMessage(
					2994 + (MapPreferences.aura ? 1 : 0),
					MapPreferences.aura ? 'Aura effect is OFF' : 'Aura effect is ON' // default text if not in DB msgstringtable
				),
				this.TYPE.INFO,
				this.FILTER.PUBLIC_LOG
			);
			if (MapPreferences.aura) {
				_savedAuraMode = MapPreferences.aura;
				MapPreferences.aura = 0;
			} else {
				MapPreferences.aura = _savedAuraMode || 1;
			}
			MapPreferences.save();

			EntityManager.forEach(function (entity) {
				entity.aura.load(EffectManager);
			});
			return;
		}
	},
	showname: {
		description: 'Returns to the original font',
		callback: function () {
			this.addText(DB.getMessage(722 + MapPreferences.showname), this.TYPE.INFO);
			MapPreferences.showname = !MapPreferences.showname;
			MapPreferences.save();

			// update all display names
			EntityManager.forEach(function (entity) {
				entity.display.refresh(entity);
			});
			return;
		}
	},
	camera: {
		description: "Turns camera 'smoothing' off and on.",
		callback: function () {
			this.addText(DB.getMessage(319 + CameraPreferences.smooth), this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
			CameraPreferences.smooth = !CameraPreferences.smooth;
			CameraPreferences.save();
			return;
		}
	},

	battlechat: {
		description: 'Sends what you type to your battleground team',
		callback: function () {
			// TT_BATTLECHAT_ON_OFF: MSI_BATTLECHAT_ON / MSI_BATTLECHAT_OFF
			Session.battleChat = !Session.battleChat;
			this.addText(
				DB.getMessage(Session.battleChat ? 1365 : 1366),
				this.TYPE.INFO,
				this.FILTER.PUBLIC_LOG,
				'#FFFF64'
			);
			return;
		}
	},

	viewpointvalue: {
		description: 'Shows or hides the camera distance, rotation and latitude',
		callback: function () {
			// TT_VIEW_CAMERAINFO_ON_OFF: the server answers with ZC_VIEW_CAMERAINFO
			sendCameraInfo(1);
		}
	},

	setcamera: {
		description:
			'Sets the camera: /setcamera <range> <rotation> <latitude>, or /setcamera range|rotation|latitude <value>',
		callback: function (text) {
			// TT_SET_CAMERA: the view goes to the server, which sends it back
			const view = parseSetCamera(text.split(' ').filter(Boolean).slice(1), Camera.getClientTargetView());
			if (view) {
				sendCameraInfo(0, view);
			}
		}
	},

	quake: {
		description: 'Turns screen quakes on and off',
		callback: function () {
			// the client's toggle (TT_QUAKE_ON_OFF): MSI_QUAKE_EFFECT_ON / MSI_QUAKE_EFFECT_OFF
			CameraPreferences.quake = CameraPreferences.quake === false;
			this.addText(DB.getMessage(CameraPreferences.quake ? 2805 : 2806), this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
			CameraPreferences.save();
			setServiceOption(TT.TT_QUAKE_ON_OFF, CameraPreferences.quake);
			return;
		}
	},

	goldpc: {
		description: 'Shows or hides the Gold PC Cafe mileage window',
		callback: function () {
			// TT_SHOW_GOLDPCCAFE_ON_OFF: no message in the client
			PCGoldTimer.toggle();
			return;
		}
	},

	fog: {
		description: 'Turns fog on and off',
		callback: function () {
			MapPreferences.fog = !MapPreferences.fog;
			this.addText('fog ' + (MapPreferences.fog ? 'on' : 'off'), this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
			MapPreferences.save();
			return;
		}
	},

	lightmap: {
		description: 'Removes shade effects and a majority of lighting effects',
		callback: function () {
			MapPreferences.lightmap = !MapPreferences.lightmap;
			MapPreferences.save();
			return;
		}
	},

	smoothlight: {
		description: 'Cycles the posterization effect of the lightmap: on, off, off with gamma correction',
		callback: function () {
			MapPreferences.smoothlight = (MapPreferences.smoothlight + 1) % 3;
			const messages = ['Posterization On', 'Smoothlight On', 'Smoothlight On with Gamma Correction'];
			this.addText(messages[MapPreferences.smoothlight], this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
			MapPreferences.save();
			return;
		}
	},

	noctrl: {
		description: 'Allows attacking monsters continuously with only one left-click',
		callback: function () {
			this.addText(DB.getMessage(717 + ControlPreferences.noctrl), this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
			ControlPreferences.noctrl = !ControlPreferences.noctrl;
			ControlPreferences.save();
			return;
		},
		aliases: ['nc']
	},

	noshift: {
		description:
			' Allows targeting monsters or other players in PvP arenas with support skills without having to press the Shift key',
		callback: function () {
			this.addText(DB.getMessage(701 + ControlPreferences.noshift), this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
			ControlPreferences.noshift = !ControlPreferences.noshift;
			ControlPreferences.save();
			return;
		},
		aliases: ['ns']
	},

	snap: {
		description: 'The mouse cursor semi-automatically moves to the target',
		callback: function () {
			this.addText(DB.getMessage(271 + ControlPreferences.snap), this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
			ControlPreferences.snap = !ControlPreferences.snap;
			ControlPreferences.save();
			return;
		}
	},

	itemsnap: {
		description: 'The mouse cursor semi-automatically moves to the loot',
		callback: function () {
			this.addText(DB.getMessage(276 + ControlPreferences.itemsnap), this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
			ControlPreferences.itemsnap = !ControlPreferences.itemsnap;
			ControlPreferences.save();
			return;
		}
	},

	quickspell: {
		description: 'Enables the skill on the F9 hotkey by right clicking',
		callback: function () {
			ControlPreferences.quickspell = !ControlPreferences.quickspell;
			this.addText(
				ControlPreferences.quickspell
					? DB.getClientMessage('MSI_QUICKSPELL_ON', 765, 'Quick Spell ON')
					: DB.getClientMessage('MSI_QUICKSPELL_OFF', 766, 'Quick Spell OFF'),
				this.TYPE.INFO,
				this.FILTER.PUBLIC_LOG
			);
			ControlPreferences.save();
			setServiceOption(TT.TT_QUICKSPELL_ON_OFF, ControlPreferences.quickspell);
			return;
		},
		aliases: ['quickspell1', 'q1']
	},

	quickspell2: {
		description: 'Enables the skills on the F7 and F8 hotkeys by mouse-scrolling down (F7) and up (F8)',
		callback: function () {
			ControlPreferences.quickspell2 = !ControlPreferences.quickspell2;
			this.addText(
				ControlPreferences.quickspell2
					? DB.getClientMessage('MSI_QUICKSPELL2_ON', 768, 'Quick Spell 2 ON')
					: DB.getClientMessage('MSI_QUICKSPELL2_OFF', 769, 'Quick Spell 2 OFF'),
				this.TYPE.INFO,
				this.FILTER.PUBLIC_LOG
			);
			ControlPreferences.save();
			setServiceOption(TT.TT_QUICKSPELL2_ON_OFF, ControlPreferences.quickspell2);
			return;
		},
		aliases: ['q2']
	},

	quickspell3: {
		description: 'Toggles both /quickspell (/q1) and /quickspell2 (/q2)',
		callback: function () {
			CommandStore.quickspell.callback.call(this);
			CommandStore.quickspell2.callback.call(this);
			return;
		},
		aliases: ['q3']
	},
	window: {
		description: 'Toggles snapping/magnetism between windows',
		callback: function () {
			UIPreferences.windowmagnet = !UIPreferences.windowmagnet;
			this.addText(
				'Window magnet ' + (UIPreferences.windowmagnet ? 'ON' : 'OFF'),
				this.TYPE.INFO,
				this.FILTER.PUBLIC_LOG
			);
			UIPreferences.save();
			return;
		},
		aliases: ['wi']
	},

	stand: {
		description: 'Makes your character sit or stand',
		callback: function () {
			let pkt;
			if (PACKETVER.value >= 20180307) {
				pkt = new PACKET.CZ.REQUEST_ACT2();
			} else {
				pkt = new PACKET.CZ.REQUEST_ACT();
			}
			if (Session.Entity.action === Session.Entity.ACTION.SIT) {
				pkt.action = 3; // stand up
			} else {
				pkt.action = 2; // sit down
			}
			Network.sendPacket(pkt);
			return;
		},
		aliases: ['sit']
	},

	doridori: {
		description: "Moves your character's head from side to side",
		callback: function () {
			let pkt;
			Session.Entity.headDir = Session.Entity.headDir === 1 ? 2 : 1;
			if (PACKETVER.value >= 20180307) {
				pkt = new PACKET.CZ.CHANGE_DIRECTION2();
			} else {
				pkt = new PACKET.CZ.CHANGE_DIRECTION();
			}
			pkt.headDir = Session.Entity.headDir;
			pkt.dir = Session.Entity.direction;
			Network.sendPacket(pkt);

			// Doridori recovery bonus
			if (Session.Entity.action === Session.Entity.ACTION.SIT) {
				if (!Session.Entity.doriTime) {
					Session.Entity.doriTime = [0, 0, 0, 0, 0];
				}

				Session.Entity.doriTime.shift();
				Session.Entity.doriTime.push(Renderer.tick);

				const doriStart = Session.Entity.doriTime[0];
				const doriEnd = Session.Entity.doriTime[4];

				if (doriEnd - doriStart > 1500 && doriEnd - doriStart < 3000) {
					const doripkt = new PACKET.CZ.DORIDORI();
					Network.sendPacket(doripkt);
					Session.Entity.doriTime = [0, 0, 0, 0, 0];
				}
			}
			return;
		}
	},

	bangbang: {
		description: 'Rotates your character clockwise',
		callback: function () {
			let pkt;
			Session.Entity.direction = (Session.Entity.direction + 1) % 8;
			if (PACKETVER.value >= 20180307) {
				pkt = new PACKET.CZ.CHANGE_DIRECTION2();
			} else {
				pkt = new PACKET.CZ.CHANGE_DIRECTION();
			}
			pkt.headDir = Session.Entity.headDir;
			pkt.dir = Session.Entity.direction;
			Network.sendPacket(pkt);
			return;
		}
	},

	bingbing: {
		description: 'Rotates your character counterclockwise',
		callback: function () {
			let pkt;
			Session.Entity.direction = (Session.Entity.direction + 7) % 8;
			if (PACKETVER.value >= 20180307) {
				pkt = new PACKET.CZ.CHANGE_DIRECTION2();
			} else {
				pkt = new PACKET.CZ.CHANGE_DIRECTION();
			}
			pkt.headDir = Session.Entity.headDir;
			pkt.dir = Session.Entity.direction;
			Network.sendPacket(pkt);
			return;
		}
	},

	where: {
		description: "Shows your character's location as a map name and set of coordinates",
		callback: function () {
			const currentMap = MapRenderer.currentMap;
			this.addText(
				DB.getMapName(currentMap) +
					'(' +
					currentMap.replace('.gat', '') +
					') : ' +
					Math.floor(Session.Entity.position[0]) +
					', ' +
					Math.floor(Session.Entity.position[1]),
				this.TYPE.INFO,
				this.FILTER.PUBLIC_LOG
			);
			return;
		}
	},

	who: {
		description: 'Shows the current number of players on the server',
		callback: function () {
			const pkt = new PACKET.CZ.REQ_USER_COUNT();
			Network.sendPacket(pkt);
			return;
		},
		aliases: ['w']
	},

	memo: {
		description: 'Memorizes a location for use with the Warp Portal skill',
		callback: function () {
			const pkt = new PACKET.CZ.REMEMBER_WARPPOINT();
			Network.sendPacket(pkt);
			return;
		}
	},

	chat: {
		description: 'Creates a chat room',
		callback: function () {
			ChatRoomCreate.show();
			return;
		}
	},

	q: {
		description: 'Leaves a chat room',
		callback: function () {
			ChatRoom.remove();
			return;
		}
	},

	leave: {
		description: 'Allows one to leave a party',
		callback: function () {
			Group.onRequestLeave();
			return;
		}
	},

	invite: {
		description: '"<name>" Invite a person to your party. Works across different maps',
		callback: function (text) {
			const matches = text.match(/^invite\s+(")?([^"]+)(")?/);
			if (matches && matches[2]) {
				Group.onRequestInvitation(0, matches[2]);
				return;
			}
		}
	},

	organize: {
		description: 'Creates a party named <Party Name>',
		callback: function (text) {
			const matches = text.match(/^organize\s+(")?([^"]+)(")?/);
			if (matches && matches[2]) {
				Group.onRequestCreationEasy(matches[2]);
				return;
			}
		}
	},

	hi: {
		description: 'Sends the specified message to everyone on your friend list',
		callback: function () {
			Friends.sayHi();
			return;
		}
	},

	ex: {
		description: 'Blocks whispers from <Character Name>, or lists the blocked characters',
		callback: function (text) {
			const matches = text.match(/^ex\s+(.*\S)/);
			if (matches) {
				requestWhisperSetting(matches[1], 0);
				return;
			}

			const pkt = new PACKET.CZ.REQ_WHISPER_LIST();
			Network.sendPacket(pkt);
		}
	},

	in: {
		description: 'Allows whispers from <Character Name>',
		callback: function (text) {
			const matches = text.match(/^in\s+(.*\S)/);
			if (matches) {
				requestWhisperSetting(matches[1], 1);
				return;
			}

			this.addText(DB.getMessage(44), this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
		}
	},

	exall: {
		description: 'Blocks whispers from everyone',
		callback: function () {
			const pkt = new PACKET.CZ.SETTING_WHISPER_STATE();
			pkt.type = 0;
			Network.sendPacket(pkt);
		}
	},

	inall: {
		description: 'Allows whispers from everyone',
		callback: function () {
			const pkt = new PACKET.CZ.SETTING_WHISPER_STATE();
			pkt.type = 1;
			Network.sendPacket(pkt);
		}
	},

	guild: {
		description: "Creates a guild named <Guild Name>. This requires an Emperium to be in the creator's inventory",
		callback: function (text) {
			const matches = text.match(/^guild\s+(")?([^"]+)(")?/);
			if (matches && matches[2]) {
				Guild.createGuild(matches[2]);
				return;
			}
		}
	},

	guildinvite: {
		description: 'Invites the specified player to your guild',
		callback: function (text) {
			const matches = text.match(/^guildinvite\s+(.+)/);
			if (matches && matches[1]) {
				Guild.requestPlayerInvitationByName(matches[1]);
				return;
			}

			this.addText('Usage: /guildinvite <Character Name>', this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
		}
	},

	breakguild: {
		description: 'Disbands a guild. Can only be used by the guild leader. All members must be expelled first',
		callback: function (text) {
			const matches = text.match(/^breakguild\s+(")?([^"]+)(")?/);
			if (matches && matches[2]) {
				Guild.breakGuild(matches[2]);
				return;
			}
		}
	},

	alchemist: {
		description: 'Shows the top 10 brewing Alchemists in the server.',
		callback: function () {
			if (PACKETVER.value >= 20130605) {
				const pkt = new PACKET.CZ.RANKING();
				pkt.rankType = RankingTypes.ALCHEMIST;
				Network.sendPacket(pkt);
			} else {
				const pkt = new PACKET.CZ.ALCHEMIST_RANK();
				Network.sendPacket(pkt);
			}
			return;
		}
	},

	blacksmith: {
		description: 'Shows the top 10 forging/upgrading Blacksmiths in the server',
		callback: function () {
			if (PACKETVER.value >= 20130605) {
				const pkt = new PACKET.CZ.RANKING();
				pkt.rankType = RankingTypes.BLACKSMITH;
				Network.sendPacket(pkt);
			} else {
				const pkt = new PACKET.CZ.BLACKSMITH_RANK();
				Network.sendPacket(pkt);
			}
			return;
		}
	},

	taekwon: {
		description: 'Shows the top 10 TaeKwon Kids based on completion of TaeKwon Missions in the server',
		callback: function () {
			if (PACKETVER.value >= 20130605) {
				const pkt = new PACKET.CZ.RANKING();
				pkt.rankType = RankingTypes.TAEKWON;
				Network.sendPacket(pkt);
			} else {
				const pkt = new PACKET.CZ.TAEKWON_RANK();
				Network.sendPacket(pkt);
			}
			return;
		}
	},

	hoai: {
		description: 'Switches Homunculus AI between default and custom mode',
		callback: function () {
			Session.homCustomAI = !Session.homCustomAI;
			if (Session.homCustomAI) {
				HomunInformations.resetAI();
				this.addText(DB.getMessage(1024), this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
			} else {
				HomunInformations.resetAI();
				this.addText(DB.getMessage(1023), this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
			}
			return;
		}
	},

	merai: {
		description: 'Switches Mercenary AI between default and custom mode',
		callback: function () {
			Session.merCustomAI = !Session.merCustomAI;
			if (Session.merCustomAI) {
				this.addText(DB.getMessage(1274), this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
				MercenaryInformations.resetAI();
			} else {
				MercenaryInformations.resetAI();
				this.addText(DB.getMessage(1273), this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
			}
			return;
		}
	},
	call: {
		description: 'Toggles the ability to be Urgent Called.',
		callback: function () {
			const pkt = new PACKET.CZ.CONFIG();
			pkt.Config = 1;
			pkt.Value = !Session.Entity.call_flag ? 1 : 0;
			Network.sendPacket(pkt);
			return;
		}
	},

	cl: {
		description: 'Sends a message to the player clan.',
		callback: function (text) {
			const pkt = new PACKET.CZ.CLAN_CHAT();
			const matches = text.match(/(^cl)\s+(.*)/);
			if (matches && matches[2]) {
				pkt.msg = (Session.Entity.display.rawName || Session.Entity.display.name) + ' : ' + matches[2];
				Network.sendPacket(pkt);
				return;
			}
		}
	},

	/*
	 *  GM COMMANDS
	 */
	broadcast: {
		description: 'Sends a broadcast message with your name (yellow).',
		callback: function (text) {
			const matches = text.match(/(^broadcast|^b)\s+(.*)/);
			if (matches && matches[2]) {
				const pkt = new PACKET.CZ.BROADCAST();
				pkt.msg = (Session.Entity.display.rawName || Session.Entity.display.name) + ' : ' + matches[2];
				Network.sendPacket(pkt);
				return;
			}
		},
		aliases: ['b']
	},
	nb: {
		description: 'Sends a broadcast message without your name (yellow).',
		callback: function (text) {
			const matches = text.match(/(^nb)\s+(.*)/);
			if (matches && matches[2]) {
				const pkt = new PACKET.CZ.BROADCAST();
				pkt.msg = matches[2];
				Network.sendPacket(pkt);
				return;
			}
		}
	},
	localbroadcast: {
		description: 'Sends a local broadcast message with your name. (yellow)',
		callback: function (text) {
			const matches = text.match(/(^localbroadcast|^lb)\s+(.*)/);
			if (matches && matches[2]) {
				const pkt = new PACKET.CZ.LOCALBROADCAST();
				pkt.msg = (Session.Entity.display.rawName || Session.Entity.display.name) + ' : ' + matches[2];
				Network.sendPacket(pkt);
				return;
			}
		},
		aliases: ['lb']
	},
	nlb: {
		description: 'Sends a local broadcast message without your name. (yellow)',
		callback: function (text) {
			const matches = text.match(/(^nlb)\s+(.*)/);
			if (matches && matches[2]) {
				const pkt = new PACKET.CZ.LOCALBROADCAST();
				pkt.msg = matches[2];
				Network.sendPacket(pkt);
				return;
			}
		}
	},
	mapmove: {
		description: 'Move to map x y.',
		callback: function (text) {
			const matches = text.match(/(^mapmove|^mm)\s+([\w.]+)\s+(\d+)\s+(\d+)/);
			if (matches) {
				const pkt = new PACKET.CZ.MOVETO_MAP();
				pkt.mapName = matches[2];
				pkt.xPos = parseInt(matches[3], 10);
				pkt.yPos = parseInt(matches[4], 10);
				Network.sendPacket(pkt);
				return;
			}
		},
		aliases: ['mm']
	},
	shift: {
		description: 'Warp to a character.',
		callback: function (text) {
			const matches = text.match(/^shift\s+(")?([^"]+)(")?/);
			if (matches && matches[2]) {
				const pkt = new PACKET.CZ.SHIFT();
				pkt.CharacterName = matches[2].trim();
				Network.sendPacket(pkt);
				return;
			}
		}
	},
	summon: {
		description: 'Recall a player to your position.',
		callback: function (text) {
			const matches = text.match(/^summon\s+(")?([^"]+)(")?/);
			if (matches && matches[2]) {
				const pkt = new PACKET.CZ.RECALL_GID();
				pkt.CharacterName = matches[2].trim();
				Network.sendPacket(pkt);
				return;
			}
		}
	},
	recall: {
		description: 'Recall a player by account name.',
		callback: function (text) {
			const matches = text.match(/^recall\s+(.*)/);
			if (matches && matches[1]) {
				const pkt = new PACKET.CZ.RECALL();
				pkt.AccountName = matches[1].trim();
				Network.sendPacket(pkt);
				return;
			}
		}
	},
	hide: {
		description: 'Toggle Perfect Hide.',
		callback: function () {
			// Server handles toggle state
			const pkt = new PACKET.CZ.CHANGE_EFFECTSTATE();
			pkt.EffectState = StatusState.EffectState.INVISIBLE;
			Network.sendPacket(pkt);
			return;
		}
	},
	kill: {
		description: 'Disconnect a player (needs account id).',
		callback: function (text) {
			const matches = text.match(/(^kill)\s+(\d+)/);
			if (matches) {
				const pkt = new PACKET.CZ.DISCONNECT_CHARACTER();
				pkt.AID = matches[2];
				Network.sendPacket(pkt);
				return;
			}
		}
	},
	killall: {
		description: 'Disconnect all players.',
		callback: function () {
			const pkt = new PACKET.CZ.DISCONNECT_ALL_CHARACTER();
			Network.sendPacket(pkt);
			return;
		}
	},
	item: {
		description: 'Create Item or Monster (uses AEGIS name).',
		callback: function (text) {
			const matches = text.match(/(^item|^monster)\s+(")?([^"]+)(")?/);
			if (matches && matches[3]) {
				const pkt = new PACKET.CZ.ITEM_CREATE();
				pkt.itemName = matches[3];
				Network.sendPacket(pkt);
				return;
			}
		},
		aliases: ['monster']
	},
	resetstate: {
		description: 'Reset Stats.',
		callback: function () {
			const pkt = new PACKET.CZ.RESET();
			pkt.type = 0;
			Network.sendPacket(pkt);
			return;
		}
	},
	resetskill: {
		description: 'Reset Skills.',
		callback: function () {
			const pkt = new PACKET.CZ.RESET();
			pkt.type = 1;
			Network.sendPacket(pkt);
			return;
		}
	},
	remove: {
		description: 'Remove a player (need account name)',
		callback: function (text) {
			const matches = text.match(/(^remove)\s+(.*)/);
			if (matches) {
				const pkt = new PACKET.CZ.REMOVE_AID();
				pkt.AccountName = matches[2];
				Network.sendPacket(pkt);
				return;
			}
		}
	},
	changemaptype: {
		description: 'Change a cell type (x,y,type).',
		callback: function (text) {
			const matches = text.match(/(^changemaptype|cmt)\s+(\d+)\s+(\d+)\s+(\d+)/);
			if (matches) {
				const pkt = new PACKET.CZ.MOVETO_MAP();
				pkt.xPos = matches[2];
				pkt.yPos = matches[3];
				pkt.type = matches[4];
				Network.sendPacket(pkt);
				return;
			}
		},
		aliases: ['cmt']
	},
	check: {
		description: 'Check stats of a player (GM command).',
		callback: function (text) {
			const matches = text.match(/^check\s+(")?([^"]+)(")?/);
			if (matches && matches[2]) {
				const pkt = new PACKET.CZ.REQ_STATUS_GM();
				pkt.CharName = matches[2].trim();
				Session.gmCheckTarget = pkt.CharName;
				Network.sendPacket(pkt);
				return;
			}
		}
	},
	macro_register: {
		description: 'Open the interface to upload image to captcha system',
		callback: function () {
			CaptchaUpload.prepare();
			CaptchaUpload.append();
		},
		aliases: ['mr']
	},
	macro_detector: {
		description: 'Open the macro detector interface',
		callback: function () {
			CaptchaSelector.prepare();
			CaptchaSelector.append();
		},
		aliases: ['md']
	},
	macro_preview: {
		description: 'Request to preview a captcha image',
		callback: function (text) {
			const matches = text.match(/^macro_preview\s+(\d+)/);
			if (matches && matches[1]) {
				const pkt = new PACKET.CZ.REQ_PREVIEW_MACRO_DETECTOR();
				pkt.captchaID = matches[1];
				Network.sendPacket(pkt);
			}
			return;
		}
	},
	navi: {
		description:
			'Navigate to a map location. Usage: /navi mapname x y (use -1 -1 for map center, 1000 1000 for the map only)',
		callback: function (text) {
			const matches = text.match(/^navi\s+(\S+)\s+(-?\d+)\s+(-?\d+)/);
			if (matches) {
				const target = naviCommandTarget(parseInt(matches[2], 10), parseInt(matches[3], 10));
				if (!target) return;
				const Navigation = UIManager.getComponent('Navigation');
				Navigation.append();
				// the map only: as Find on a map, to its point and ending on it
				if (target.mapOnly) {
					Navigation.navigateToMap(matches[1]);
					return;
				}
				Navigation.navigateTo({
					startMap: MapRenderer.currentMap,
					startX: Session.Entity.position[0] | 0,
					startY: Session.Entity.position[1] | 0,
					endMap: matches[1],
					endX: target.x,
					endY: target.y,
					displayName: matches[1] + ' (' + matches[2] + ', ' + matches[3] + ')'
				});
				return;
			}
		}
	},
	tip: {
		description: 'Open or close the tip box.',
		callback: function () {
			TipBox.toggle();
		}
	},
	agency: {
		description: "Toggles the Adventurer's Agency.",
		callback: function () {
			if (PACKETVER.value >= 20191204) {
				AdventurerAgency.toggle();
			}
			return;
		},
		aliases: ['모험가중개소', '중개소']
	},
	commands: {
		description: 'Show available commands.',
		callback: function () {
			function addTextCommand(cmd, commands) {
				let textAliases = '';

				if (commands[cmd].aliases && commands[cmd].aliases.length > 0) {
					textAliases = ` (${commands[cmd].aliases.join(', ')})`;
				}

				return `/${cmd}` + textAliases + ` : ${commands[cmd].description || 'Unknown description.'}\n`;
			}
			// we list custom in a separate section
			let customsEnabled = false;

			const separator = '=======================\n';

			let messages = `${separator}Available Commands:\n${separator}`;
			let customMessages = `${separator}Custom Commands:\n${separator}`;

			const sortedCommands = {};

			// sort a-z commands by their name
			Object.keys(CommandStore)
				.sort()
				.forEach(function (key) {
					sortedCommands[key] = CommandStore[key];
				});

			for (const cmd in sortedCommands) {
				if (sortedCommands[cmd].custom) {
					customMessages += addTextCommand(cmd, sortedCommands);
					customsEnabled = true;
				} else {
					messages += addTextCommand(cmd, sortedCommands);
				}
			}

			this.addText(messages, this.TYPE.BLUE, this.FILTER.PUBLIC_LOG);

			if (customsEnabled) {
				this.addText(customMessages, this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
			}

			return;
		},
		aliases: ['cmd', 'h', 'help']
	}
};

// Dev-only weather helper to trigger weather effects locally.
if (Configs.get('development')) {
	CommandStore.weather = {
		description: 'Dev-only weather toggle. Usage: /weather snow|rain|leaves|sakura|fireworks|cloud|cloud2|off',
		callback: function (text) {
			const args = text.trim().split(/\s+/).slice(1);
			const mode = (args[0] || '').toLowerCase();

			if (!mode || mode === 'help') {
				this.addText(
					'Usage: /weather snow|rain|leaves|sakura|fireworks|cloud|cloud2|off',
					this.TYPE.INFO,
					this.FILTER.PUBLIC_LOG
				);
				return;
			}

			if (!Session.Entity) {
				return;
			}

			const ownerAID = Session.Entity.GID || Session.GID || Session.AID;

			if (mode === 'snow' || mode === 'on') {
				EffectManager.spam({
					effectId: EffectConst.EF_SNOW,
					ownerAID: ownerAID
				});
				this.addText('Snow started.', this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
				return;
			}

			if (mode === 'rain') {
				EffectManager.spam({
					effectId: EffectConst.EF_RAIN,
					ownerAID: ownerAID
				});
				this.addText('Rain started.', this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
				return;
			}

			if (mode === 'sakura') {
				EffectManager.spam({
					effectId: EffectConst.EF_SAKURA,
					ownerAID: ownerAID
				});
				this.addText('Cherry tree leaves have begun to fall.', this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
				return;
			}

			if (mode === 'leaves') {
				EffectManager.spam({
					effectId: EffectConst.EF_MAPLE,
					ownerAID: ownerAID
				});
				this.addText('Fallen leaves fall.', this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
				return;
			}

			if (mode === 'fireworks') {
				EffectManager.spam({
					effectId: EffectConst.EF_POKJUK,
					ownerAID: ownerAID
				});
				this.addText('Fireworks are launched.', this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
				return;
			}

			if (mode === 'cloud') {
				EffectManager.spam({
					effectId: EffectConst.EF_CLOUD,
					ownerAID: ownerAID
				});
				this.addText('Clouds appear.', this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
				return;
			}

			if (mode === 'cloud2') {
				EffectManager.spam({
					effectId: EffectConst.EF_CLOUD2,
					ownerAID: ownerAID
				});
				this.addText('Alternative clouds appear.', this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
				return;
			}

			if (mode === 'off' || mode === 'stop' || mode === 'clear') {
				SnowWeather.stop(ownerAID, Renderer.tick);
				RainWeather.stop(ownerAID, Renderer.tick);
				SakuraWeatherEffect.stop(ownerAID, Renderer.tick);
				PokJukWeatherEffect.stop(ownerAID, Renderer.tick);
				CloudWeatherEffect.stop(ownerAID, Renderer.tick);
				// the clouds, stars and weather effects the client draws as rag effects
				EffectManager.remove(null, ownerAID, [
					EffectConst.EF_SNOW,
					EffectConst.EF_RAIN,
					EffectConst.EF_POKJUK,
					EffectConst.EF_MAPLE,
					EffectConst.EF_SAKURA,
					229,
					230,
					233,
					515,
					516,
					592,
					697,
					698,
					945,
					1045
				]);

				this.addText('Weather stopping.', this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
				return;
			}

			this.addText(
				'Unknown weather. Usage: /weather snow|rain|leaves|sakura|fireworks|cloud|cloud2|off',
				this.TYPE.INFO,
				this.FILTER.PUBLIC_LOG
			);
		}
	};
}

// Performance probe readout, when the configuration switches the probe on (Core/PerfProbe.js)
if (Configs.get('perfProbe')) {
	CommandStore.perf = {
		description:
			'Performance probe. Usage: /perf [stats|breakdown|counters|effects|packets|callbacks|slow|loaf|live [ms|off]|report|download [name]|reset|overlay [full|compact|on|off]]',
		callback: function (text) {
			const args = text.trim().split(/\s+/).slice(1);
			const mode = (args[0] || '').toLowerCase();

			if (!PerfProbe.enabled) {
				this.addText('The performance probe is not running.', this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
				return;
			}

			if (!mode || mode === 'stats') {
				const stats = PerfProbe.stats();
				console.log('[PerfProbe] stats', stats);
				const top3 = stats.topPhases
					.slice(0, 3)
					.map(p => `${p.phase} ${p.avgMs}ms`)
					.join(', ');
				this.addText(
					`${stats.fps} fps over ${stats.drawingSeconds} s: frame p50 ${stats.frameMs.p50} / p99 ${stats.frameMs.p99} ms, ` +
						`work ${stats.workMs.avg} ms, outside ${stats.outsideMs.avg} ms, ${stats.drawCalls.avg} draws, ${stats.hitches} hitches` +
						(top3 ? ` | top: ${top3}` : ''),
					this.TYPE.INFO,
					this.FILTER.PUBLIC_LOG
				);
				return;
			}

			if (mode === 'breakdown' || mode === 'phases') {
				const rows = PerfProbe.breakdown(args[1] === 'all');
				console.table(rows);
				const top5 = rows
					.slice(0, 5)
					.map(r => `${r.phase} ${r.avgMs}ms (max ${r.maxMs})`)
					.join(', ');
				this.addText(
					top5 ? `Top phases: ${top5} (full table in console)` : 'No phase data recorded yet.',
					this.TYPE.INFO,
					this.FILTER.PUBLIC_LOG
				);
				return;
			}

			if (mode === 'counters') {
				const rows = PerfProbe.counters(args[1] === 'all');
				console.table(rows);
				this.addText(
					`Logged ${rows.length} frame counters to console.`,
					this.TYPE.INFO,
					this.FILTER.PUBLIC_LOG
				);
				return;
			}

			if (mode === 'effects') {
				const rows = PerfProbe.effects();
				console.table(rows);
				this.addText(
					`Logged ${rows.length} effect classes to console.`,
					this.TYPE.INFO,
					this.FILTER.PUBLIC_LOG
				);
				return;
			}

			if (mode === 'packets') {
				const rows = PerfProbe.packets();
				console.table(rows);
				this.addText(`Logged ${rows.length} packet types to console.`, this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
				return;
			}

			if (mode === 'callbacks') {
				const rows = PerfProbe.callbacks();
				console.table(rows);
				this.addText(
					`Logged ${rows.length} render callbacks to console.`,
					this.TYPE.INFO,
					this.FILTER.PUBLIC_LOG
				);
				return;
			}

			if (mode === 'loaf') {
				const loaf = PerfProbe.loaf();
				console.log('[PerfProbe] Long Animation Frames', loaf);
				if (loaf.recent.length) {
					console.table(loaf.recent);
				}
				this.addText(
					`${loaf.total} long animation frames (avg blocking ${loaf.avgBlockingMs} ms, style/layout ${loaf.avgStyleLayoutMs} ms).`,
					this.TYPE.INFO,
					this.FILTER.PUBLIC_LOG
				);
				return;
			}

			if (mode === 'report') {
				PerfProbe.report(true);
				this.addText('Full diagnostic report logged to console.', this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
				return;
			}

			if (mode === 'download' || mode === 'save' || mode === 'export') {
				const res = PerfProbe.download(args[1]);
				this.addText(
					`Downloaded performance report: ${res.filename} (${(res.bytes / 1024).toFixed(1)} KB)`,
					this.TYPE.INFO,
					this.FILTER.PUBLIC_LOG
				);
				return;
			}

			if (mode === 'live') {
				const arg = (args[1] || '').toLowerCase();
				if (arg === 'off' || arg === '0') {
					PerfProbe.live(0);
					this.addText('Performance live logging OFF.', this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
				} else {
					const ms = parseInt(arg, 10) || 2000;
					PerfProbe.live(ms);
					this.addText(
						`Performance live logging ON (every ${Math.max(500, ms)} ms in console).`,
						this.TYPE.INFO,
						this.FILTER.PUBLIC_LOG
					);
				}
				return;
			}

			if (mode === 'reset') {
				PerfProbe.reset();
				this.addText('Performance probe reset.', this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
				return;
			}

			if (mode === 'slow') {
				const slow = PerfProbe.slowFrames();
				const total = PerfProbe.stats().slowFrames;
				console.table(slow);
				this.addText(
					total > slow.length
						? `${total} frames over 33 ms since the last reset; the first ${slow.length} are listed.`
						: `${slow.length} frames over 33 ms since the last reset.`,
					this.TYPE.INFO,
					this.FILTER.PUBLIC_LOG
				);
				return;
			}

			if (mode === 'overlay') {
				PerfProbe.overlay((args[1] || 'full').toLowerCase());
				return;
			}

			this.addText(
				'Usage: /perf [stats|breakdown|counters|effects|packets|callbacks|slow|loaf|live [ms|off]|report|download [name]|reset|overlay [full|compact|on|off]]',
				this.TYPE.INFO,
				this.FILTER.PUBLIC_LOG
			);
		}
	};
}

/**
 * Load aliases
 */
function loadAliases() {
	for (const cmd in CommandStore) {
		if (CommandStore[cmd].aliases) {
			for (let i = 0; i < CommandStore[cmd].aliases.length; i++) {
				aliases[CommandStore[cmd].aliases[i]] = cmd;
			}
		}
	}
}

loadAliases();

/**
 * Block or allow whispers from a character
 *
 * @param {string} name
 * @param {number} type - 0 block, 1 allow
 */
function requestWhisperSetting(name, type) {
	const pkt = new PACKET.CZ.SETTING_WHISPER_PC();
	pkt.name = name;
	pkt.type = type;
	Network.sendPacket(pkt);

	// The reply does not carry the name, and replies come back in request order
	ChatBox.PrivateMessageStorage.blockNicks.push(name);
}

/**
 * Process command
 */
/** The emotion shortcut handler, once the emotion packs are in (Engine/MapEngine/CashEmotion.js) */
let _emotionShortcut = null;

/**
 * @param {?function(string): boolean} handler - gets the text with its slash, true when it played an emotion
 */
export function setEmotionShortcut(handler) {
	_emotionShortcut = handler;
}

function processCommand(text) {
	// as the client's chat and macros: an emotion's name (/ok, /ok_<pack>) plays it before any command
	if (_emotionShortcut && _emotionShortcut('/' + text)) {
		return;
	}
	const cmd = text.split(' ')[0];
	let pkt, matches;

	// Check if the command exists in the store
	if (CommandStore[cmd]) {
		CommandStore[cmd].callback.call(this, text);
	} else if (aliases[cmd]) {
		const parentCommand = aliases[cmd];
		CommandStore[parentCommand].callback.call(this, text);
	} else {
		// /str+
		// TODO: do we have to spam the server with "1" unit or do we have to fix the servers code ?
		matches = text.match(/^(\w{3})\+ (\d+)$/);
		if (matches) {
			const pos = ['str', 'agi', 'vit', 'int', 'dex', 'luk'].indexOf(matches[1]);
			if (pos > -1 && matches[2] !== 0) {
				pkt = new PACKET.CZ.STATUS_CHANGE();
				pkt.statusID = pos + 13;
				pkt.changeAmount = parseInt(matches[2], 10);
				Network.sendPacket(pkt);
				return;
			}
		}

		if (matches) {
			const pos = ['pow', 'sta', 'wis', 'spl', 'con', 'crt'].indexOf(matches[1]);
			if (pos > -1 && matches[2] !== 0) {
				pkt = new PACKET.CZ.STATUS_CHANGE();
				pkt.statusID = pos + 219;
				pkt.changeAmount = parseInt(matches[2], 10);
				Network.sendPacket(pkt);
				return;
			}
		}

		// Show emotion
		if (cmd in Emotions.commands) {
			pkt = new PACKET.CZ.REQ_EMOTION();
			pkt.type = Emotions.commands[cmd];
			Network.sendPacket(pkt);
			return;
		}

		// Command not found
		this.addText(DB.getMessage(95), this.TYPE.INFO, this.FILTER.PUBLIC_LOG);
	}
}

/**
 * Add a command to the store
 */
function addCommand(name, description = '', callback = () => {}, alias = [], custom = true) {
	callback = callback.bind(ChatBox);

	CommandStore[name] = {
		description: description,
		callback: callback,
		aliases: alias,
		custom
	};
	reloadAliases();
}

/**
 * Remove a command from the store
 */
function removeCommand(name) {
	delete CommandStore[name];
	reloadAliases();
}

/**
 * Reload aliases (we dont reload aliases on each ProcessCommand because it's not a common operation)
 */
function reloadAliases() {
	aliases = {};
	loadAliases();
}

/**
 * Export Methods
 */
export default {
	processCommand: processCommand,
	add: addCommand,
	remove: removeCommand,
	isEnabled: name => name in CommandStore,
	reloadAliases: reloadAliases
};
