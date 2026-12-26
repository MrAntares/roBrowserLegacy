/**
 * Engine/Replay/ReplayTypes.js
 *
 * Ragnarok Online Replay Format (.rrf) Types & Constants
 * Specification derived from the decompiled Ragnarok Online client (Replay.h,
 * ReplayEvent.h, ReplayRecordOption.h, ReplayChunkTag.h, GameModeEnums.h,
 * ItemInfo.h, MessengerMember.h, NavigationManager.h, WindowId.h).
 */

import Configs from 'Core/Configs.js';

/**
 * Informational replay logging, only emitted in development builds.
 * Warnings and errors are reported unconditionally.
 *
 * @param {...*} args
 */
export function replayLog(...args) {
	if (Configs.get('development', false)) {
		console.log(...args);
	}
}

export const REPLAY_SIGNATURE_CLEAN = 0x52414705; // 05 'G' 'A' 'R'
export const REPLAY_SIGNATURE_UNCLOSED = 0x51404605; // 05 'F' '@' 'Q' (auto-flush)
export const REPLAY_SECTION_SENTINEL = 111;
export const REPLAY_MAX_SECTIONS = 26;
export const REPLAY_STREAM_START_OFFSET = 0x174; // 112 + 26 * 10

export const ContainerType = {
	None: 0,
	PacketStream: 1,
	ReplayData: 2,
	Session: 3,
	Status: 4,
	Quests: 6,
	GroupAndFriends: 7,
	Items: 8,
	Companions: 9,
	MemorialDungeon: 10,
	Reserved: 11,
	EntryQueue: 12,
	Hotkeys: 13,
	Shops: 14,
	InitialEntities: 15,
	InitialFloorItems: 16,
	SkillGroundUnits: 17,
	EfstList: 18,
	OpenWindows: 19,
	Settings: 20,
	WindowReserved: 21,
	NameCard: 22,
	QuestFlag: 23,
	Navigation: 24
};

export const ReplayRecordOption = {
	BasicInfo: 0,
	Equip: 1,
	Item: 2,
	Skill: 3,
	Guild: 4,
	Party: 5,
	Chatting: 6,
	Shortcut: 7,
	Status: 8
};

/**
 * Sub-opcodes for Synthetic Replay Event Packets (ID_CC_REPLAYPACKET = 2222 / 0x08AE).
 * Handled in CGameMode::ProcessUiMessage (GameModeEnums.h ReplayUiRecordType).
 * Binary header order: [packetType: uint16 (0x08AE), type: uint16 (900..914), length: uint16].
 */
export const ReplayEventSubOpCode = {
	RESPONSE: 900, // REPLAY_UI_RESPONSE
	DROP: 901, // REPLAY_UI_DROP
	EDIT_TEXTS: 902, // REPLAY_UI_EDIT_TEXTS
	EXCHANGE_ITEM_COUNT: 903, // REPLAY_UI_EXCHANGE_ITEM_COUNT
	CHATROOM_SETTINGS: 904, // REPLAY_UI_CHATROOM_SETTINGS
	MODE_MESSAGE: 905, // REPLAY_UI_MODE_MESSAGE
	WHISPER: 906, // REPLAY_UI_WHISPER
	STORE_TITLE: 907, // REPLAY_UI_STORE_TITLE
	NAVIGATION_MESSAGE: 908, // REPLAY_UI_NAVIGATION_MESSAGE
	OPEN_WINDOW: 909, // REPLAY_UI_OPEN_WINDOW
	START_NAVIGATION: 910, // REPLAY_UI_START_NAVIGATION
	NAVIGATION_STATES: 911, // REPLAY_UI_NAVIGATION_STATES
	NAVIGATION_DESTINATION: 912, // REPLAY_UI_NAVIGATION_DESTINATION
	WINDOW_VALUES: 913, // REPLAY_UI_WINDOW_VALUES
	CLOSE_WINDOW: 914 // REPLAY_UI_CLOSE_WINDOW
};

export const ReplaySpeedRate = [0.25, 0.5, 1.0, 2.0, 4.0];

export const ContainerTypeNames = {};

for (const [name, code] of Object.entries(ContainerType)) {
	ContainerTypeNames[code] = name;
}

export const ItemChunkKind = {
	INVENTORY: 4510,
	SHOP: 4511,
	PURCHASE: 4512,
	SELL: 4513,
	STORAGE: 4514,
	CART: 4515,
	MERCHANT_SHOP: 4516,
	MERCHANT_MIRROR: 4517,
	MERCHANT_MY_SHOP: 4518,
	MERCHANT_PURCHASE: 4519,
	MERCHANT_HOPE_TO_SELL: 4520,
	MERCHANT_PURCHASE_SAVED: 4521,
	FILTERED_INVENTORY: 4522,
	EQUIPPED: 4601,
	ALTERNATE_EQUIPPED: 4602,
	EQUIPPED_COSTUME: 4603,
	ALTERNATE_COSTUME: 4604,
	EXCHANGE: 4605,
	SLOTS: 4606,
	EXCHANGE_MONEY: 4701,
	OTHER_EXCHANGE_MONEY: 4702,
	EXCHANGE_END: 4703
};

export const ItemRecordTag = {
	START_CHAIN: 281,
	END_CHAIN: 282,
	ITEM_TYPE: 283,
	LOCATION: 284,
	POS: 285,
	WEAR_STATE: 286,
	QTY: 287,
	PRICE: 288,
	REAL_PRICE: 289,
	CARDS: 290,
	NAMEID: 291,
	DISPLAY_NAME: 292,
	IDENTIFIED: 293,
	DAMAGED: 294,
	REFINE: 295,
	BIND_ON_EQUIP: 296,
	EXPIRE_TIME: 297,
	SPRITE: 298,
	GRADE: 299,
	OPTIONS_COUNT: 300,
	OPTIONS: 301
};

export const MessengerMemberTag = {
	BEGIN: 251,
	END: 252,
	VALID: 253,
	ACCOUNT_ID: 254,
	CHARACTER_ID: 255,
	NAME: 256,
	MAP: 257,
	LEADER: 258,
	OFFLINE: 259,
	COLOR: 260
};

export const ReplayOpCodes = {
	// --- Container 15: Initial Actors (201..218, 401) ---
	ACTORS_CHAT_ROOM: 201,
	ACTORS_STORE: 202,
	ACTORS_PROGRESS: 203,
	ACTORS_BUYING_STORE: 204,
	GROUND_SKILLS_ENTRY: 205,
	GROUND_SKILLS_ENTRY2: 206,
	GROUND_ITEMS_FALL_ENTRY: 207,
	ACTORS_MOVE_ENTRY_NAMED: 208,
	ACTORS_STATE_ENTRY_NAMED_OLD: 210,
	ACTORS_MOVE_ENTRY_LEGACY: 212,
	ACTORS_MOVE_ENTRY: 213,
	ACTORS_MOVE_ENTRY_BODY: 214,
	ACTORS_STATE_ENTRY_LEGACY: 215,
	ACTORS_STATE_ENTRY_NAMED: 216,
	ACTORS_STATE_ENTRY_NAMED_BODY: 217,
	ACTORS_STANDING_PC: 218,
	ACTORS_STATUS_CHANGE: 401,

	// --- Container 2: Replay Metadata (950..973) ---
	Begin_950: 950,
	End_950: 951,
	TailMagic: 960,
	Service: 961,
	ServiceType: 962,
	SessionSyncValue: 963,
	Sex: 963, // SessionSyncValue stores player sex
	Charactername: 964,
	Mapname: 965,
	AccountId: 966, // Stores g_session.mapPropertyId
	PosX: 967,
	PosY: 968,
	Direction: 969,
	TotalTimeMs: 970,
	PacketCount: 971,
	EndFileOffset: 972,
	SaveUiOptions: 973,

	// --- Container 3: Session / Character Data (1000..1101) ---
	Begin_1000: 1000,
	End_1000: 1001,
	Aid: 1010,
	Gid: 1011,
	Value0: 1012,
	Value1: 1013,
	Job: 1014,
	Exp: 1015,
	Level: 1016,
	JobPoint: 1017,
	NextExp: 1018,
	JobLevel: 1019,
	SkillPoint: 1020,
	GuildSkillPoint: 1021,
	HomunSkillPoint: 1022,
	MercenarySkillPoint: 1023,
	Str: 1024,
	Agi: 1025,
	Vit: 1026,
	Int: 1027,
	Dex: 1028,
	Luk: 1029,
	StatusPointCostStr: 1030,
	StatusPointCostAgi: 1031,
	StatusPointCostVit: 1032,
	StatusPointCostInt: 1033,
	StatusPointCostDex: 1034,
	StatusPointCostLuk: 1035,
	ASPD: 1036,
	AttackPower: 1037,
	MDefPower: 1038,
	PlusASPD: 1039,
	ItemDefPower: 1040,
	PlusDefPower: 1041,
	RefiningPower: 1042,
	MaxMattPower: 1043,
	MinMattPower: 1044,
	PlusMDefPower: 1045,
	HitSuccessValue: 1046,
	AvoidSuccessValue: 1047,
	CriticalSuccessValue: 1048,
	PlusAvoidSuccessValue: 1049,
	EquipArrowIndex: 1050,
	Money: 1051,
	Speed: 1052,
	Honor: 1053,
	NextJobExp: 1054,
	JobExp: 1055,
	Virtue: 1056,
	MonsterInfoEnabled: 1057,
	ClientTimeOffset: 1058,
	CharacterFlags: 1059,
	Head: 1060,
	Weapon: 1061,
	Shield: 1062,
	BodyStyle: 1063,
	HeadPalette: 1064,
	Accessory: 1065,
	Accessory2: 1066,
	Accessory3: 1067,
	BodyState: 1068,
	HealthState: 1069,
	JobFlags: 1070,
	RobePalette: 1071,
	EquipViewLook0: 1072,
	EquipViewLook1: 1073,
	EquipViewLook2: 1074,
	EquipViewLook3: 1075,
	EquipViewLook4: 1076,
	EquipViewLook5: 1077,
	EquipViewLook6: 1078,
	EquipViewLook7: 1079,
	EquipViewLook8: 1080,
	EquipViewName: 1081,
	PlayerTeam: 1082,
	Score1: 1083,
	Score2: 1084,
	ChatFont: 1085,
	CartCurCount: 1086,
	CartMaxCount: 1087,
	CartCurWeight: 1088,
	CartMaxWeight: 1089,
	VendingSlotCount: 1090,
	BuyingStoreSlotCount: 1091,
	ChatTarget: 1092,
	ReplayValue: 1093,
	PartyExpShare: 1094,
	PartyItemCollect: 1095,
	PartyItemDistribute: 1096,
	StoreTitle: 1097,
	ShowEmblem: 1098,
	AdoptionSkillAvailable: 1099,
	BodyCostume: 1100,
	ExtraInventorySlots: 1101,

	// --- Container 4: Stats / Status (2000..2052) ---
	Begin_2000: 2000,
	End_2000: 2001,
	BonusStr: 2010,
	BonusAgi: 2011,
	BonusVit: 2012,
	BonusInt: 2013,
	BonusDex: 2014,
	BonusLuk: 2015,
	StoreItemLimit: 2016, // attackRange in CSession
	CurWeight: 2017,
	MaxWeight: 2018,
	RandomStatIndexA: 2019,
	RandomStatIndexB: 2020,
	RandomStatIndexC: 2021,
	RandomStatIndexD: 2022,
	RandomStatIndexE: 2023,
	RandomStatValues: 2024,
	StatsValuesA: 2025,
	StatsValuesB: 2026,
	StatsValuesC: 2027,
	StatsValuesD: 2028,
	Hp: 2029,
	MaxHp: 2030,
	Sp: 2031,
	MaxSp: 2032,
	ProhibitionTarget: 2033,
	QuitBlocked: 2034,
	BattleChat: 2035,
	QuitAllowed: 2036,
	SessionFlag: 2037,
	WorldName: 2038,
	MadogearType: 2052,

	// --- Container 6: Quests (3500..3510) ---
	Begin_3500: 3500,
	End_3500: 3501,
	QuestsParameter: 3502,
	QuestsOngoing: 3510,

	// --- Container 7: Messenger / Group & Friends (4000..4016) ---
	Begin_4000: 4000,
	End_4000: 4001,
	MessengerSessionFlag: 4010,
	MessengerPartyBlocked: 4011,
	MessengerPartyLeader: 4012,
	MessengerPartyRequestName: 4013,
	GroupName: 4014,
	GroupInfo: 4015,
	FriendInfo: 4016,

	// --- Container 8: Items & Inventory (4500..4703) ---
	Begin_4500: 4500,
	End_4500: 4501,
	InventoryItems: 4510,
	ShopItems: 4511,
	PurchaseItems: 4512,
	SellItems: 4513,
	StorageItems: 4514,
	CartItems: 4515,
	MerchantShopItems: 4516,
	MerchantMirrorItems: 4517,
	MerchantMyShopItems: 4518,
	MerchantPurchaseItems: 4519,
	MerchantHopeToSellItems: 4520,
	MerchantPurchaseSavedItems: 4521,
	FilteredInventoryItems: 4522,
	EquippedItems: 4601,
	AlternateEquippedItems: 4602,
	CostumeItems: 4603,
	AlternateCostumeItems: 4604,
	ExchangeItems: 4605,
	ItemSlots: 4606,
	ExchangeMoney: 4701,
	OtherExchangeMoney: 4702,
	ExchangeEnd: 4703,

	// --- Container 9: Companions (5000..5405) ---
	Begin_5000: 5000,
	End_5000: 5001,

	// Homunculus (5101..5134)
	HomunAid: 5101,
	HomunName: 5102,
	HomunStat0: 5103, // atk
	HomunStat1: 5104, // matk
	HomunStat2: 5105, // hit
	HomunStat3: 5106, // critical
	HomunStat4: 5107, // def
	HomunStat5: 5108, // mdef
	HomunStat6: 5109, // flee
	HomunStat7: 5110, // aspd
	HomunJob: 5111,
	HomunLevel: 5112,
	HomunHp: 5113,
	HomunMaxHp: 5114,
	HomunSp: 5115,
	HomunMaxSp: 5116,
	HomunFriendly: 5117,
	HomunAccessory: 5118,
	HomunExp: 5119,
	HomunMaxExp: 5120,
	HomunHunger: 5121,
	HomunMaxHunger: 5122,
	HomunNameModified: 5123,
	HomunEnemyGid: 5124,
	HomunEnemyX: 5125,
	HomunEnemyY: 5126,
	HomunMoveEnemy: 5127,
	HomunSelectEnemy: 5128,
	HomunAttackEnemy: 5129,
	HomunAlive: 5130,
	HomunTraceAi: 5131,
	HomunActionState: 5132,
	HomunHungerNotified: 5133,
	HomunAttackRange: 5134,

	// Mercenary (5201..5229)
	MercenaryAid: 5201,
	MercenaryName: 5202,
	MercenaryStat0: 5203, // atk
	MercenaryStat1: 5204, // matk
	MercenaryStat2: 5205, // hit
	MercenaryStat3: 5206, // critical
	MercenaryStat4: 5207, // def
	MercenaryStat5: 5208, // mdef
	MercenaryStat6: 5209, // flee
	MercenaryStat7: 5210, // aspd
	MercenaryHp: 5211,
	MercenaryMaxHp: 5212,
	MercenaryClass: 5213,
	MercenaryLevel: 5214,
	MercenarySp: 5215,
	MercenaryMaxSp: 5216,
	MercenaryLoyalty: 5217,
	MercenarySummons: 5218,
	MercenaryKills: 5219,
	MercenaryAttackRange: 5220,
	MercenaryExpiration: 5221,
	MercenaryEnemyGid: 5222,
	MercenaryEnemyX: 5223,
	MercenaryEnemyY: 5224,
	MercenaryMoveEnemy: 5225,
	MercenarySelectEnemy: 5226,
	MercenaryAttackEnemy: 5227,
	MercenaryAlive: 5228,
	MercenaryActionState: 5229,

	// Pet (5301..5310)
	PetGid: 5301,
	PetIsNameModified: 5302,
	PetName: 5303,
	PetAccessory: 5304,
	PetJob: 5305,
	PetLevel: 5306,
	PetFullness: 5307,
	PetRelation: 5308,
	PetEggIndex: 5309,
	PetOldFullness: 5310,

	// Elemental (5401..5405)
	ElementalGid: 5401,
	ElementalHp: 5402,
	ElementalSp: 5403,
	ElementalMaxHp: 5404,
	ElementalMaxSp: 5405,

	// --- Container 10: Memorial Dungeon (5500..5518) ---
	Begin_5500: 5500,
	End_5500: 5501,
	MemorialDungeonIsOpen: 5510,
	MemorialDungeonWndX: 5511,
	MemorialDungeonWndY: 5512,
	MemorialDungeonState: 5513,
	MemorialDungeonValue: 5514,
	MemorialDungeonName: 5515,
	MemorialDungeonQueuePosition: 5516,
	MemorialDungeonCreationTime: 5517,
	MemorialDungeonExpirationTime: 5518,

	// --- Container 12: Entry Queue / Battleground (6500..6518) ---
	Begin_6500: 6500,
	End_6500: 6501,
	EntryQueueId: 6511,
	EntryQueueReady: 6512,
	EntryQueueName: 6513,
	EntryQueueCharacterName: 6514,
	EntryQueueSelection: 6515,
	EntryQueueStandByName: 6516,
	EntryQueueWaiting: 6517,
	EntryQueueRanking: 6518,

	// --- Container 13: Shortcuts / Hotkeys (7000..7101) ---
	Begin_7000: 7000,
	End_7000: 7001,
	HotkeyBar1: 7100, // 36 NormalItemSlot entries
	HotkeyQuickSlot: 7101, // 2 NormalItemSlot entries (quickSlot + alternateQuickSlot)

	// --- Container 14: Shops (7500..7505) ---
	Begin_7500: 7500,
	End_7500: 7501,
	ShopName: 7502,
	ShopItem: 7504,
	ShopFlag: 7505,

	// --- Container 24: Navigation System (8000..8023) ---
	Begin_8000: 8000,
	End_8000: 8001,
	NaviAllowGates: 8002,
	NaviIncludeObjects: 8003,
	NaviAllowWarps: 8004,
	NaviRouteSide: 8005,
	NaviStateTarget: 8006,
	NaviCurrentTarget: 8007,
	NaviSavedTarget: 8008,
	NaviSavedCellX: 8009,
	NaviSavedCellY: 8010,
	NaviExpandedMap: 8011,
	NaviViewMode: 8012,
	NaviDisplayMode: 8013,
	NaviSearchType: 8014,
	NaviSearchText: 8015,
	NaviPreviewType: 8016,
	NaviDrawRoute: 8017,
	NaviRouteResult: 8018,
	NaviRouteFlag: 8019,
	NaviSelectedNode: 8020,
	NaviRouteEndpoints: 8021,
	NaviNode: 8022,
	NaviHideWindow: 8023,

	// --- Container 15: Initial Entities (10000..10001) ---
	Begin_10000: 10000,
	End_10000: 10001,

	// --- Container 22: NameCard & Guild Emblems (13000..13005) ---
	Begin_13000: 13000,
	End_13000: 13001,
	NameCardGuildEmblem: 13002,
	NameCardData: 13003,
	NameCardGuildId: 13004,
	NameCardEmblemVersion: 13005,

	// --- Container 23: Quest Flag (14000..14011) ---
	Begin_14000: 14000,
	End_14000: 14001,
	IsOnQuest: 14011,

	// --- Container 16: Floor Items (15000..15001) ---
	Begin_15000: 15000,
	End_15000: 15001,

	// --- Container 17: Skill Ground Units (17000..17001) ---
	Begin_17000: 17000,
	End_17000: 17001,

	// --- Container 18: Active Skill Effects / EFST (19000..19011) ---
	Begin_19000: 19000,
	End_19000: 19001,
	EfstInfo: 19011,

	// --- Container 19: Open Windows (20000..22504) ---
	Begin_20000: 20000,
	End_20000: 20001,
	OpenWindow_Base: 20100,

	// --- Container 20: Replay Settings (25000..25010) ---
	Begin_25000: 25000,
	End_25000: 25001,
	IsDragAll: 25010,

	// --- Container 21: Reserved (26000..26001) ---
	Begin_26000: 26000,
	End_26000: 26001
};

export const ReplayOpCodeName = {};

for (const [name, code] of Object.entries(ReplayOpCodes)) {
	ReplayOpCodeName[code] = name;
}

/**
 * States of the Replay playback state machine.
 */
export const ReplayState = {
	IDLE: 'IDLE',
	LOADING_REPLAY: 'LOADING_REPLAY',
	APPLYING_SESSION: 'APPLYING_SESSION',
	LOADING_MAP: 'LOADING_MAP',
	PLAYING_INITIAL_DATA: 'PLAYING_INITIAL_DATA',
	INITIAL_DATA_COMPLETE: 'INITIAL_DATA_COMPLETE',
	PLAYING_PACKET_STREAM: 'PLAYING_PACKET_STREAM',
	REPLAY_FINISHED: 'REPLAY_FINISHED'
};

/**
 * Mapping from client UIWindow WindowId (WindowId.h) to roBrowser GUIComponent name.
 */
export const WindowIdToComponent = {
	0: 'BasicInfo', // WID_BASICINFOWND
	1: 'ChatBox', // WID_CHATWND
	8: 'Inventory', // WID_ITEMWND
	9: 'ItemInfo', // WID_TOOLTIPWND
	10: 'Equipment', // WID_EQUIPWND
	11: 'WinStats', // WID_STATUSWND
	14: 'MiniMap', // WID_MINIMAPZOOMWND
	16: 'NpcBox', // WID_SAYDIALOGWND
	17: 'NpcMenu', // WID_CHOOSEWND
	22: 'NpcStore', // WID_ITEMSHOPWND
	27: 'ChatRoomCreate', // WID_CHATROOMMAKEWND
	28: 'ChatRoom', // WID_CHATROOMWND
	31: 'Trade', // WID_EXCHANGEWND
	33: 'Storage', // WID_ITEMSTOREWND
	34: 'PartyFriends', // WID_MESSENGERGROUPWND
	36: 'ShortCut', // WID_SHORTCUTWND
	37: 'SkillList', // WID_SKILLLISTWND
	40: 'CartItems', // WID_MERCHANTITEMWND
	45: 'Vending', // WID_MERCHANTITEMMYSHOPWND
	46: 'SkillDescription', // WID_SKILLDESCRIBEWND
	47: 'CardIllustration', // WID_CARDITEMILLUSTWND
	59: 'Guild', // WID_GUILDWND
	67: 'WhisperBox', // WID_WHISPERWND
	73: 'ItemSelection', // WID_ITEMIDENTIFYWND
	74: 'ItemSelection', // WID_ITEMCOMPOSITIONWND
	77: 'Sense', // WID_MONSTERINFOWND
	86: 'Emoticons', // WID_EMOTIONWND
	88: 'PetInformations', // WID_PETINFOWND
	94: 'MakeArrowSelection', // WID_MAKINGARROWLISTWND
	95: 'ChangeCart', // WID_SELECTCARTWND
	106: 'MakeReadBook', // WID_BOOKWND
	107: 'ItemSelection', // WID_ITEMREPAIRWND
	111: 'Refine', // WID_WEAPONREFINEWND
	113: 'HomunInformations', // WID_HOMUNINFOWND
	125: 'MercenaryInformations', // WID_MERINFOWND
	137: 'MemorialDungeon', // WID_MEMORIALDUNWND
	139: 'PlayerViewEquip', // WID_EQUIPWND_VIEWOTHER_1
	140: 'WorldMap', // WID_ROMAPWND
	155: 'Escape', // WID_ESCOPTIONWND
	159: 'QuickSlot', // WID_QUIKSLOTWND
	160: 'NpcStore', // WID_ITEMSHOPWND2
	161: 'NpcStore', // WID_ITEMSELLWND2
	181: 'SearchStoreInfo', // WID_SEARCH_STORE_INFO
	184: 'CashShop', // WID_NCASHWND
	187: 'ReplayControl', // WID_REPLAYCONTROLWND
	189: 'Vending', // WID_MERCHANTSHOPTITLE
	203: 'Navigation', // WID_NAVIGATIONV4WND
	237: 'Clan', // WID_CLANINFOMANAGEWND
	251: 'Bank', // WID_BANKWND
	253: 'GuildStorageLog', // WID_GUILD_STORAGE_LOG
	254: 'NpcStore', // WID_PARAITEMSHOPWND
	261: 'PetEvolution', // WID_PETEVOLUTIONWND
	263: 'Rodex', // WID_RODEXINBOXWND
	269: 'Roulette', // WID_ROULLETTEWND
	270: 'Achievement', // WID_ACHIEVEMENTWND
	271: 'AchievementTracing', // WID_ACHTRACINGWND
	273: 'MiniMap', // WID_MINIMAPWND
	275: 'Bank', // WID_BANK_NEWWND
	281: 'StylingShop', // WID_STYLINGSHOPWND
	290: 'LaphineSys', // WID_LAPINEBOXWND
	295: 'Refine', // WID_REFININGWND
	296: 'SwitchEquip', // WID_SWAPEQUIPMENTWND
	302: 'LaphineUpg', // WID_LAPINEUPGRADEBOXWND
	303: 'HotkeyGuide', // WID_HOTKEYGUIDEWND
	315: 'TipBox', // WID_TIPBOXWND
	318: 'CashShop', // WID_CASHSHOP_WND
	321: 'Quest', // WID_RENEWQUESTWND
	328: 'CheckAttendance', // WID_CHECKATTENDANCEWND
	343: 'EnchantGrade', // WID_GRADEENCHANTWND
	346: 'Reputation', // WID_REPUTEWND
	348: 'ItemReform', // WID_ITEMREFORMWND
	361: 'RuneSystem', // WID_RUNESYSTEMWND
	10001: 'EquipmentProperties', // WID_EQUIPMENTPROPERTIESWND
	10002: 'AdventureGuide', // WID_ADVENTUREGUIDE
	10006: 'Enchant', // WID_ENCHANTUI
	10008: 'Quest', // WID_RENEWQUESTUI
	10011: 'Trade' // WID_EXCHANGEUI
};
