import MapSkyData from 'DB/Effects/MapSkyData.js';
import EffectRegistry from 'DB/Effects/EffectRegistry.js';
import { getHatEffectIds } from 'DB/Effects/HatEffectLoader.js';
import RobeLayer from 'DB/Items/RobeLayer.js';
import DoramItemOffset from 'DB/Items/DoramItemOffset.js';
import ShadowFactor from 'DB/Monsters/ShadowFactor.js';
import MonsterSizeEffect from 'DB/Monsters/MonsterSizeEffect.js';
import ViewPointTable from 'DB/Map/ViewPointTable.js';
import { setSkillDelayList, SKILL_DELAY_LUA_GLOBALS } from 'DB/Skills/SkillDelayList.js';
import SKID from 'DB/Skills/SkillConst.js';
import { encodeSkidFingerprint, bindSkidToLua } from 'DB/Skills/SkillLoaders.js';
import SelectPackageItemTable from 'DB/Items/SelectPackageItemTable.js';
import TranslationManager from 'DB/Translation/TranslationManager.js';

export function createDBLoadPlan(DB, context) {
	const {
		mergeAchievements,
		Configs,
		Ez2streffect,
		mergeAccessoryNames,
		legacyItemRows,
		setJokeRow,
		setLegacyMapMusic,
		setLegacyMapName,
		setMapAlias,
		mergeMonsterNames,
		MsgEmotionCSV,
		MsgStringTable,
		MsgStringNames,
		setMsgStringTable,
		mergeSkillIds,
		NaviLinkDistanceTable,
		NaviLinkTable,
		NaviMapTable,
		NaviMobTable,
		NaviNpcDistanceTable,
		NaviNpcTable,
		Network,
		PACKET,
		PACKETVER,
		PrivateAirship,
		ExternalSettings,
		loadExternalSettings,
		mergeRandomOptions,
		ReputeGroup,
		ReputeInfo,
		mergeRobeNames,
		setScreamRow,
		parseBuyingStoreItem,
		fillNaviTable,
		fillNaviData,
		getEnglishProjectAliases,
		getSystemAliases,
		getSystemFileCandidates,
		loadAttendanceFile,
		loadBSONFile,
		loadCSV,
		loadCashShopBanner,
		loadEnchantListFile,
		loadFontFromClient,
		loadHatEffectInfo,
		loadItemDBTable,
		loadItemInfo,
		loadItemInfoList,
		loadItemReformFile,
		loadLaphineSysFile,
		loadLaphineUpgFile,
		loadLuaTable,
		loadLuaValue,
		loadMapTbl,
		loadMoveInfoTable,
		loadPetEvolution,
		loadPetInfo,
		loadPrivateAirship,
		loadQuestInfo,
		loadSignBoardData,
		loadSignBoardList,
		loadSkillInfoList,
		loadSkillTreeView,
		loadStateIconInfo,
		loadTable,
		loadTitleTable,
		loadTownInfoFile,
		loadWeaponTable,
		loadWorldMapInfo,
		loadXMLFile,
		mergeEz2Effects,
		mergeMapSkyData,
		ownerNames,
		parseFogEntry,
		parseIndoorEntry,
		parseQuestEntry,
		parseLegacySkillDescription,
		setPetTalkTable,
		setSkillDescription,
		tryLoadLuaAliases,
		getUserCharpage,
		userCharpage
	} = context;
	const resolveUserCharpage = getUserCharpage ?? userCharpage;
	function loadLazy(onLoad) {
		const usingEnglishProject = Boolean(Configs.get('usingEnglishProject', false));
		if (Configs.get('enableTranslation', 'auto') === true) {
			const onTranslation = onLoad();
			TranslationManager.load()
				.catch(error => console.warn('[TranslationManager] ', error))
				.finally(() => onTranslation());
		}
		loadFontFromClient('System/Font/');

		// Loading TXT Tables
		loadTable(
			'data/mp3nametable.txt',
			'#',
			2,
			function (_index, key, val) {
				setLegacyMapMusic(_index, key, val);
			},
			onLoad()
		);
		// Per-map camera ranges (the client's map view parameters)
		const onViewPoint = onLoad();
		ViewPointTable.load()
			.catch(error => console.warn('[ViewPointTable] ', error))
			.finally(() => onViewPoint());

		loadTable(
			'data/mapnametable.txt',
			'#',
			2,
			function (_index, key, val) {
				setLegacyMapName(_index, key, val);
			},
			onLoad(),
			true
		);
		if (PACKETVER.value >= 20230302) {
			loadCSV('data/msgstringtable.csv', MsgStringTable, 0, 1, onLoad(), MsgStringNames);
		} else {
			loadTable(
				'data/msgstringtable.txt',
				'#',
				1,
				(_index, val) => {
					setMsgStringTable(_index, val);
				},
				onLoad(),
				true
			);
		}

		loadTable(
			'data/resnametable.txt',
			'#',
			2,
			function (_index, key, val) {
				setMapAlias(_index, key, val);
			},
			onLoad()
		);
		// CSV Tables - Client Date is not sure since when they were added
		if (PACKETVER.value >= 20230302) {
			// by key (EMSG_*) only: the client reads msg_emotion.csv by name, nothing reads it by line
			loadCSV('data/simplemsg/msg_emotion.csv', null, 0, 2, onLoad(), MsgEmotionCSV);
		}
		// the actor tables are the server's own: a server without lua (or without the files) draws with the defaults
		RobeLayer.reset();
		DoramItemOffset.reset();
		ShadowFactor.reset();
		MonsterSizeEffect.reset();
		// so is the delay list: a server without it shows no casting info
		setSkillDelayList(null);
		// TODO: load these load files by PACKETVER
		if (Configs.get('loadLua')) {
			// Item
			let iteminfoNames = [];
			const customII = Configs.get('customItemInfo', []);

			if (Array.isArray(customII) && customII.length > 0) {
				// add custom client info table
				iteminfoNames = iteminfoNames.concat(customII);
				if (typeof loadItemInfoList === 'function') {
					loadItemInfoList(iteminfoNames, null, onLoad());
				} else {
					tryLoadLuaAliases(loadItemInfo, iteminfoNames, null, onLoad(), true);
				}
			} else {
				iteminfoNames = iteminfoNames.concat(getSystemAliases('System/itemInfo.lub', usingEnglishProject));
				tryLoadLuaAliases(loadItemInfo, iteminfoNames, null, onLoad());
			}

			loadLuaTable(
				[DB.LUA_PATH + 'datainfo/accessoryid.lub', DB.LUA_PATH + 'datainfo/accname.lub'],
				'AccNameTable',
				mergeAccessoryNames,
				onLoad(),
				null,
				false
			);
			loadLuaTable(
				[DB.LUA_PATH + 'datainfo/spriterobeid.lub', DB.LUA_PATH + 'datainfo/spriterobename.lub'],
				'RobeNameTable',
				mergeRobeNames,
				onLoad(),
				null,
				false
			);
			// Sky of each map (MapSkyData)
			const onMapSky = onLoad();
			MapSkyData.load(DB.LUA_PATH)
				.catch(error => console.warn('[MapSkyData] ', error))
				.finally(() => onMapSky());
			// Where the robe is drawn among the layers (SprEditInfo, IsTopLayer, TB_Layer_Priority)
			const onRobeLayer = onLoad();
			RobeLayer.load(DB.LUA_PATH)
				.catch(error => console.warn('[RobeLayer] ', error))
				.finally(() => onRobeLayer());
			// A Doram's headgear and robe offsets (OffsetItemPos_GetOffsetForDoram)
			const onDoramOffset = onLoad();
			DoramItemOffset.load(DB.LUA_PATH)
				.catch(error => console.warn('[DoramItemOffset] ', error))
				.finally(() => onDoramOffset());

			// Shadow size of each job (ShadowTable, NpcLocationRadius)
			const onShadow = onLoad();
			ShadowFactor.load(DB.LUA_PATH)
				.catch(error => console.warn('[ShadowFactor] ', error))
				.finally(() => onShadow());

			// Champion monsters' sizes and effects (System\monster_size_effect_new.lub)
			const onMonsterSize = onLoad();
			MonsterSizeEffect.load(undefined, MonsterSizeEffect.getFiles(usingEnglishProject))
				.catch(error => console.warn('[MonsterSizeEffect] ', error))
				.finally(() => onMonsterSize());

			if (PACKETVER.value >= 20141008) {
				const onMonsterEnd = onLoad();
				loadLuaTable(
					[DB.LUA_PATH + 'datainfo/npcidentity.lub', DB.LUA_PATH + 'datainfo/jobname.lub'],
					'JobNameTable',
					mergeMonsterNames,
					function (success) {
						if (!success) {
							onMonsterEnd();
							return;
						}
						loadPetInfo(DB.LUA_PATH + 'datainfo/petinfo.lub', null, function () {
							tryLoadLuaAliases(
								loadPetEvolution,
								getSystemAliases('System/PetEvolutionCln.lub', usingEnglishProject),
								null,
								onMonsterEnd
							);
						});
					},
					null,
					false
				);
			} else {
				loadLuaTable(
					[DB.LUA_PATH + 'datainfo/npcidentity.lub', DB.LUA_PATH + 'datainfo/jobname.lub'],
					'JobNameTable',
					mergeMonsterNames,
					onLoad(),
					null,
					false
				);
			}

			loadLuaTable(
				[DB.LUA_PATH + 'datainfo/enumvar.lub', DB.LUA_PATH + 'datainfo/addrandomoptionnametable.lub'],
				'NameTable_VAR',
				mergeRandomOptions,
				onLoad()
			);
			const onItemDBEnd = onLoad();
			loadItemDBTable(DB.LUA_PATH + 'ItemDBNameTbl.lub', null, () => {
				if (PACKETVER.value >= 20200916) {
					loadItemReformFile(DB.LUA_PATH + 'ItemReform/ItemReformSystem.lub', null, onItemDBEnd);
				} else {
					onItemDBEnd();
				}
			});

			// Weapon tables
			loadWeaponTable(DB.LUA_PATH + 'datainfo/weapontable.lub', null, onLoad());

			// Title tables
			if (PACKETVER.value >= 20170208) {
				loadTitleTable(DB.LUA_PATH + 'datainfo/titletable.lub', null, onLoad());
			}

			// Skill - load skillid.lub to populate SKID, then load description
			const onSkillLuaEnd = onLoad();
			// Last, once SKID and the skill list are in: the skill casting info
			// window's table, which clients ship from their 2025-07-16 build on.
			const onSkillEnd = () => {
				if (PACKETVER.value < 20250716) {
					onSkillLuaEnd();
					return;
				}
				const skidSnapshot = { ...SKID };
				const skidBytes = encodeSkidFingerprint(skidSnapshot);
				loadLuaValue(
					DB.LUA_PATH + 'skillinfoz/skilldelaylist.lub',
					'SKILL_DELAY_LIST',
					setSkillDelayList,
					onSkillLuaEnd,
					{
						extraBuffers: [skidBytes],
						beforeParse: async instance => {
							Object.assign(instance.ctx, SKILL_DELAY_LUA_GLOBALS);
							await bindSkidToLua(instance, skidSnapshot);
						}
					}
				);
			};
			loadLuaValue(DB.LUA_PATH + 'skillinfoz/skillid.lub', 'SKID', json => {
				mergeSkillIds(json);
				// Load description - skillid.lub is re-executed harmlessly (Lua just repopulates globals)
				loadLuaTable(
					[DB.LUA_PATH + 'skillinfoz/skillid.lub', DB.LUA_PATH + 'skillinfoz/skilldescript.lub'],
					'SKILL_DESCRIPT',
					_json => {
						setSkillDescription(_json);
					},
					() => {
						// Calls after skillids and descs been populated
						loadSkillInfoList(DB.LUA_PATH + 'skillinfoz/skillinfolist.lub', null, () => {
							loadSkillTreeView(DB.LUA_PATH + 'skillinfoz/skilltreeview.lub', null, () => {
								// Load ez2streffect, PACKETVER unknown when the while has been added, tied to default PACKETVER of rathena for 4th job
								if (PACKETVER.value >= 20211103) {
									loadBSONFile('data/contentdata/effectdata/ez2streffect.bson', Ez2streffect, () => {
										Promise.all([
											import('DB/Effects/EffectTable.js'),
											import('DB/Skills/SkillEffect.js'),
											import('Renderer/Effects/RagEffect/CppRuntime.js')
										])
											.then(([EffectTable, SkillEffect, { g_ez2strEffectMgr }]) => {
												EffectRegistry.registerEz2Effects(
													EffectTable.default,
													SkillEffect.default,
													Ez2streffect,
													mergeEz2Effects,
													g_ez2strEffectMgr.EffectIds()
												);
											})
											.catch(error => console.error('[DB] Failed to merge effects:', error))
											.finally(onSkillEnd);
									});
									return;
								}
								// Skill Lua finished
								onSkillEnd();
							});
						});
					}
				);
			});

			// Status
			loadStateIconInfo(DB.LUA_PATH + 'stateicon/', null, onLoad(), resolveUserCharpage);

			// Legacy Navigation
			if (PACKETVER.value >= 20111010) {
				loadLuaValue(
					DB.LUA_PATH + 'navigation/navi_map_krpri.lub',
					'Navi_Map',
					function (json) {
						fillNaviTable(NaviMapTable, json);
					},
					onLoad()
				);
				loadLuaValue(
					DB.LUA_PATH + 'navigation/navi_mob_krpri.lub',
					'Navi_Mob',
					function (json) {
						fillNaviTable(NaviMobTable, json);
					},
					onLoad()
				);
				loadLuaValue(
					DB.LUA_PATH + 'navigation/navi_npc_krpri.lub',
					'Navi_Npc',
					function (json) {
						fillNaviTable(NaviNpcTable, json);
					},
					onLoad()
				);
				loadLuaValue(
					DB.LUA_PATH + 'navigation/navi_link_krpri.lub',
					'Navi_Link',
					function (json) {
						fillNaviTable(NaviLinkTable, json);
					},
					onLoad()
				);
				loadLuaValue(
					DB.LUA_PATH + 'navigation/navi_linkdistance_krpri.lub',
					'Navi_Distance',
					function (json) {
						fillNaviTable(NaviLinkDistanceTable, json);
					},
					onLoad()
				);
				loadLuaValue(
					DB.LUA_PATH + 'navigation/navi_npcdistance_krpri.lub',
					'Navi_NpcDistance',
					function (json) {
						fillNaviTable(NaviNpcDistanceTable, json);
					},
					onLoad()
				);

				// Not official: the English names of a translation project (ROenglishRE's
				// Navi_Data.lub, which its navi_f.lub looks the names up in)
				tryLoadLuaAliases(
					(file, _callback, onEnd) =>
						loadLuaValue(
							file,
							'{ npc = Navi_Data_NPC, map = Navi_Data_Map, mob = Navi_Data_Mob, link = Navi_Data_Link }',
							fillNaviData,
							onEnd
						),
					getSystemFileCandidates('System/Navi_Data.lub', usingEnglishProject),
					null,
					onLoad()
				);
			}

			// HatEffect
			if (PACKETVER.value >= 20150507) {
				const onHatEnd = onLoad();
				loadHatEffectInfo(DB.LUA_PATH, () => {
					EffectRegistry.registerHatEffects(2485, getHatEffectIds());
					onHatEnd();
				});
			}

			// LaphineSys
			if (PACKETVER.value >= 20160601) {
				loadLaphineSysFile(DB.LUA_PATH + 'datainfo/lapineddukddakbox.lub', null, onLoad());
			}

			// LaphineUpg
			if (PACKETVER.value >= 20170726) {
				loadLaphineUpgFile(DB.LUA_PATH + 'datainfo/lapineupgradebox.lub', null, onLoad());
			}

			// EnchantList
			if (PACKETVER.value >= 20211103) {
				loadEnchantListFile(DB.LUA_PATH + 'Enchant/EnchantList', onLoad());
			}

			// MapName
			if (Configs.get('enableMapName') /*PACKETVER.value >= 20190605*/) {
				// We allow this feature to be enabled on any version due to popular demand
				tryLoadLuaAliases(
					loadMapTbl,
					getSystemAliases('System/mapInfo.lub', usingEnglishProject),
					null,
					onLoad()
				);
			}

			// EntitySignBoard
			const onSignBoardEnd = onLoad();
			loadSignBoardList(DB.LUA_PATH + 'SignBoardList.lub', null, () => {
				// this is not official, its a translation file
				tryLoadLuaAliases(
					loadSignBoardData,
					getSystemFileCandidates('System/Sign_Data.lub', usingEnglishProject),
					null,
					onSignBoardEnd
				);
			});

			// CheckAttendance
			if (Configs.get('enableCheckAttendance') && PACKETVER.value >= 20180307) {
				tryLoadLuaAliases(
					loadAttendanceFile,
					getSystemFileCandidates('System/CheckAttendance.lub', usingEnglishProject),
					null,
					onLoad()
				);
			}

			// Quest: load standard rows first, then overlay English translations when enabled
			// so server-specific or untranslated quest IDs are preserved under partial packs.
			const onQuestEnd = onLoad();
			const standardQuestAliases = getSystemAliases('System/OngoingQuestInfoList.lub', false);
			if (usingEnglishProject) {
				const englishQuestAliases = getEnglishProjectAliases('System/OngoingQuestInfoList.lub');
				tryLoadLuaAliases(loadQuestInfo, standardQuestAliases, null, () => {
					tryLoadLuaAliases(loadQuestInfo, englishQuestAliases, null, onQuestEnd);
				});
			} else {
				tryLoadLuaAliases(loadQuestInfo, standardQuestAliases, null, onQuestEnd);
			}

			// TODO: System/RecommendedQuests.lub

			// Achievements
			if (Configs.get('enableAchievements') && PACKETVER.value >= 20150513) {
				tryLoadLuaAliases(
					(filename, cb, done) => loadLuaValue(filename, 'achievement_tbl', cb, done),
					getSystemFileCandidates('System/achievement_list.lub', usingEnglishProject),
					mergeAchievements,
					onLoad()
				);
			}

			// Cash Shop Banner - implemented early 2018
			if (Configs.get('enableCashShop') && PACKETVER.value >= 20180000) {
				loadCashShopBanner(DB.LUA_PATH + 'datainfo/tb_cashshop_banner.lub', null, onLoad());
			}
		} else {
			// Item
			loadTable(
				'data/num2itemdisplaynametable.txt',
				'#',
				2,
				legacyItemRows.unidentifiedDisplayName,
				onLoad(),
				true
			);
			loadTable('data/num2itemresnametable.txt', '#', 2, legacyItemRows.unidentifiedResourceName, onLoad());
			loadTable('data/num2itemdesctable.txt', '#', 2, legacyItemRows.unidentifiedDescriptionName, onLoad(), true);
			loadTable(
				'data/idnum2itemdisplaynametable.txt',
				'#',
				2,
				legacyItemRows.identifiedDisplayName,
				onLoad(),
				true
			);
			loadTable('data/idnum2itemresnametable.txt', '#', 2, legacyItemRows.identifiedResourceName, onLoad());
			loadTable('data/idnum2itemdesctable.txt', '#', 2, legacyItemRows.identifiedDescriptionName, onLoad(), true);
			loadTable('data/itemslotcounttable.txt', '#', 2, legacyItemRows.slotCount, onLoad());

			// Skill
			loadTable('data/skilldesctable.txt', '#', 2, parseLegacySkillDescription, onLoad(), true);
			// TODO: data/skillnametable.txt	- ?
			// TODO: data/skilltreeview.txt	- Replaces DB/Skills/SkillTreeView.js
			// TODO: data/leveluseskillspamount.txt	- Replaces DB/Skills/SkillInfo.js -> SkillInfo.SpAmount

			// Quest
			loadTable('data/questid2display.txt', '#', 6, parseQuestEntry, onLoad(), true);
		}

		// Load ItemMoveInfo and attach to ItemTable
		if (PACKETVER.value >= 20150422) {
			loadMoveInfoTable(resolveUserCharpage, onLoad());
		}

		// WoldMap
		loadWorldMapInfo(DB.LUA_PATH + 'worldviewdata/', onLoad());
		// ExternalSettings (max level & aura tables from service_korea/externalsettings_kr.lub)
		ExternalSettings.reset();
		loadExternalSettings(DB.LUA_PATH + 'service_korea/externalsettings_kr.lub', null, onLoad());

		// Selectable package boxes (the client's package item script), sent back with CZ_USE_PACKAGEITEM
		SelectPackageItemTable.fill(null);
		if (PACKETVER.value >= 20220216) {
			loadLuaValue(
				DB.LUA_PATH + 'SelectPackage/SelectPackageItem_Cln.lub',
				'SelectPackageItemData',
				json => SelectPackageItemTable.fill(json),
				onLoad()
			);
		}

		// Private Airship: where a flight may start and land, and what pays for it.
		// Cleared first, so a server without the file never keeps the last one's.
		PrivateAirship.reset();
		if (PACKETVER.value >= 20180321) {
			tryLoadLuaAliases(
				loadPrivateAirship,
				getSystemAliases('System/PrivateAirplane.lub', usingEnglishProject, [
					'System/PrivateAirplane_True.lub'
				]),
				null,
				onLoad()
			);
		}

		// Town Info: load standard rows first, then overlay English translations when enabled
		// so server-specific or untranslated towns keep their service markers under partial packs.
		const onTownInfoEnd = onLoad();
		const standardTownFiles = getSystemFileCandidates('System/Towninfo.lub', false);
		if (usingEnglishProject) {
			const englishTownFiles = getEnglishProjectAliases('System/Towninfo.lub');
			tryLoadLuaAliases(loadTownInfoFile, standardTownFiles, null, () => {
				tryLoadLuaAliases(loadTownInfoFile, englishTownFiles, null, onTownInfoEnd);
			});
		} else {
			tryLoadLuaAliases(loadTownInfoFile, standardTownFiles, null, onTownInfoEnd);
		}

		// Forging/Creation
		loadTable('data/metalprocessitemlist.txt', '#', 2, legacyItemRows.processitemlist, onLoad(), true);

		// Card
		loadTable('data/num2cardillustnametable.txt', '#', 2, legacyItemRows.illustResourcesName, onLoad());
		loadTable('data/cardprefixnametable.txt', '#', 2, legacyItemRows.prefixName, onLoad(), true);
		loadTable('data/cardpostfixnametable.txt', '#', 1, legacyItemRows.isPostfix, onLoad(), true);

		// EtcMapData
		loadTable('data/fogparametertable.txt', '#', 5, parseFogEntry, onLoad());
		loadTable('data/indoorrswtable.txt', '#', 1, parseIndoorEntry, onLoad());
		loadLuaValue(DB.LUA_PATH + 'mapskydata/mapskydata.lub', 'MapSkyData', mergeMapSkyData, onLoad());

		// Frost/Scream
		loadTable('data/ba_frostjoke.txt', '\t', 1, setJokeRow, onLoad(), true);
		loadTable('data/dc_scream.txt', '\t', 1, setScreamRow, onLoad(), true);

		// Tips
		// TODO: /tipoftheday.txt
		// TODO: /GuildTip.txt

		loadXMLFile(
			'data/pettalktable.xml',
			function (json) {
				setPetTalkTable(json['monster_talk_table']);
			},
			onLoad()
		);

		if (PACKETVER.value >= 20100427) {
			loadTable('data/buyingstoreitemlist.txt', '#', 1, parseBuyingStoreItem, onLoad());
		}

		// Reputation
		if (PACKETVER.value >= 20220330) {
			loadBSONFile('data/contentdata/repute/reputegroupdata.bson', ReputeGroup, onLoad());
			loadBSONFile('data/contentdata/repute/reputeinfodata.bson', ReputeInfo, onLoad());
		}

		Network.hookPacket(PACKET.ZC.ACK_REQNAME_BYGID, ownerNames.onUpdateOwnerName);
		Network.hookPacket(PACKET.ZC.ACK_REQNAME_BYGID2, ownerNames.onUpdateOwnerName);

		const onAIDriverLoaded = onLoad();
		import('Core/AIDriver.js')
			.then(async module => {
				await module.default.initAI(onAIDriverLoaded);
			})
			.catch(error => {
				console.error('[DB] Failed to initialize AI:', error);
				onAIDriverLoaded();
			});
	}
	return { loadLazy };
}
