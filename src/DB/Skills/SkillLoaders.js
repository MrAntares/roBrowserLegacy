import TextEncoding from 'Utils/CodepageManager.js';
import { lua } from 'DB/Loaders/LuaRuntime.js';
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';
import JobId from 'DB/Jobs/JobConst.js';
import SKID from 'DB/Skills/SkillConst.js';
import SkillInfo from 'DB/Skills/SkillInfo.js';
import SkillTreeView from 'DB/Skills/SkillTreeView.js';
import { resetSkillTree, keepBuiltInSkills } from 'DB/Skills/SkillTreeMerge.js';
import Client from 'Core/Client.js';

const SKILL_INFO_PARSER_VERSION = 3;
const SKILL_TREE_PARSER_VERSION = 2;

export function encodeSkidFingerprint(skidMap) {
	const sorted = Object.keys(skidMap)
		.sort()
		.map(key => [key, skidMap[key]]);
	return new TextEncoder().encode(JSON.stringify(sorted));
}

export async function bindSkidToLua(luaInstance, skidSnapshot) {
	luaInstance.ctx.SKID = skidSnapshot;
	await luaInstance.doString(`
		if SKID then
			__SKID_ORIGINAL = SKID
			SKID = setmetatable({}, {
				__index = function(t, k)
					local id = __SKID_ORIGINAL[k]
					return id ~= nil and id or 0
				end
			})
		end
	`);
}

export function createSkillLoaders(DB, getUserCharpage) {
	const userStringDecoder = TextEncoding;
	const resolveUserCharpage = typeof getUserCharpage === 'function' ? getUserCharpage : () => getUserCharpage;

	function loadSkillInfoList(filename, callback, onEnd) {
		Client.loadFile(
			filename,
			async function (file) {
				try {
					const buffer = file instanceof ArrayBuffer ? new Uint8Array(file) : file;
					if (!buffer || !(buffer.byteLength > 0)) {
						return;
					}

					const userCharpage = resolveUserCharpage();
					const skidSnapshot = { ...SKID };
					const skidBytes = encodeSkidFingerprint(skidSnapshot);
					const { data: parsedSkills, fromCache } = await ParsedTableCache.getOrParseLua({
						lua,
						tableId: 'skillInfoList',
						sourceKey: filename,
						buffers: [buffer, skidBytes],
						charpage: userCharpage,
						parserVersion: SKILL_INFO_PARSER_VERSION,
						parse: async () => {
							console.log('Loading file "' + filename + '"...');
							const skills = {};
							const ctx = lua.ctx;

							const jobIdWithJT = { ...JobId };
							for (const [key, value] of Object.entries(JobId)) {
								jobIdWithJT[`JT_${key}`] = value;
							}
							ctx.JOBID = jobIdWithJT;
							await lua.doString(`
								if JOBID then
									__JOBID_ORIGINAL = JOBID
									JOBID = setmetatable({}, {
										__index = function(t, k)
											local id = __JOBID_ORIGINAL[k]
											return id ~= nil and id or 0
										end
									})
								end
							`);

							ctx.AddSkillInfo = (
								skillId,
								resName,
								skillName,
								maxLv,
								spAmount,
								bSeperateLv,
								attackRange,
								skillScale
							) => {
								const toArray = v => {
									if (Array.isArray(v)) {
										return v;
									}
									if (typeof v === 'object' && v !== null) {
										return Object.keys(v)
											.map(Number)
											.sort((a, b) => a - b)
											.map(k => v[k]);
									}
									return [];
								};
								skills[skillId] = {
									Name: userStringDecoder.decode(resName),
									SkillName: userStringDecoder.decode(skillName, userCharpage),
									MaxLv: maxLv,
									SpAmount: toArray(spAmount),
									bSeperateLv: bSeperateLv,
									AttackRange: toArray(attackRange),
									SkillScale: skillScale,
									NeedSkillList: {},
									_NeedSkillList: []
								};
								return 1;
							};

							// IsPassiveSkill: the skill description hides its casting info
							// button for these
							ctx.SetSkillPassive = skillId => {
								if (skills[skillId]) {
									skills[skillId].IsPassive = true;
								}
								return 1;
							};

							ctx.AddSkillRequirement = (skillId, requiredSkillId, requiredLevel) => {
								skills[skillId]._NeedSkillList.push([requiredSkillId, requiredLevel]);
								return 1;
							};

							ctx.AddJobSkillRequirement = (skillId, jobId, requiredSkillId, requiredLevel) => {
								if (!skills[skillId].NeedSkillList[jobId]) {
									skills[skillId].NeedSkillList[jobId] = [];
								}
								skills[skillId].NeedSkillList[jobId].push([requiredSkillId, requiredLevel]);
								return 1;
							};

							await bindSkidToLua(lua, skidSnapshot);

							try {
								lua.mountFile('skillinfolist.lub', buffer);
								await lua.doFile('skillinfolist.lub');
								lua.doStringSync(`
									function main_skillInfoList()
										if not SKILL_INFO_LIST then
											return false, "Error: SKILL_INFO_LIST is nil or not a table"
										end

										for skillId, skillData in pairs(SKILL_INFO_LIST) do
											local resName = skillData[1] or ""
											local skillName = skillData.SkillName or ""
											local maxLv = skillData.MaxLv or 1
											local spAmount = skillData.SpAmount or {}
											local bSeperateLv = skillData.bSeperateLv or false
											local attackRange = skillData.AttackRange or {}
											local skillScale = skillData.SkillScale or {}

											result, msg = AddSkillInfo(skillId, resName, skillName, maxLv, spAmount, bSeperateLv, attackRange, skillScale)
											if not result then
												return false, msg
											end

											if skillData.IsPassive == true then
												SetSkillPassive(skillId)
											end

											if skillData._NeedSkillList then
												for _, req in ipairs(skillData._NeedSkillList) do
													if req[1] and req[2] then
														AddSkillRequirement(skillId, req[1], req[2])
													end
												end
											end

											if skillData.NeedSkillList then
												for jobId, reqList in pairs(skillData.NeedSkillList) do
													if reqList then
														for _, req in ipairs(reqList) do
															if req[1] and req[2] then
																AddJobSkillRequirement(skillId, jobId, req[1], req[2])
															end
														end
													end
												end
											end
										end
										return true, "good"
									end
									main_skillInfoList()
								`);
							} finally {
								lua.unmountFile('skillinfolist.lub');
							}

							return skills;
						}
					});

					if (fromCache) {
						console.log('Loaded "' + filename + '" from parsed cache.');
					}

					if (parsedSkills) {
						Object.assign(SkillInfo, parsedSkills);
					}
				} catch (error) {
					console.error('[loadSkillInfoList] Error: ', error);
				} finally {
					onEnd();
				}
			},
			onEnd
		);
	}

	function loadSkillTreeView(filename, callback, onEnd) {
		const inheritFilename = DB.LUA_PATH + 'skillinfoz/jobinheritlist.lub';
		Client.loadFile(
			inheritFilename,
			function (inheritFile) {
				const inheritBuffer = inheritFile instanceof ArrayBuffer ? new Uint8Array(inheritFile) : inheritFile;
				loadSkillTreeViewData(filename, inheritFilename, inheritBuffer, callback, onEnd);
			},
			onEnd
		);
	}

	function loadSkillTreeViewData(filename, inheritFilename, inheritBuffer, callback, onEnd) {
		// Start from the built-in layout every time, so a second client loaded
		// after a server switch never inherits the first one's placements.
		resetSkillTree(SkillTreeView);
		Client.loadFile(
			filename,
			async function (file) {
				try {
					const buffer = file instanceof ArrayBuffer ? new Uint8Array(file) : file;
					if (!buffer || !(buffer.byteLength > 0)) {
						return;
					}

					const skidSnapshot = { ...SKID };
					const skidBytes = encodeSkidFingerprint(skidSnapshot);
					const { data: parsedTree, fromCache } = await ParsedTableCache.getOrParseLua({
						lua,
						tableId: 'skillTreeView',
						sourceKey: [inheritFilename, filename],
						buffers: [inheritBuffer, buffer, skidBytes],
						charpage: 'default',
						parserVersion: SKILL_TREE_PARSER_VERSION,
						parse: async () => {
							console.log(`Loading file "${inheritFilename}"...`);
							console.log('Loading file "' + filename + '"...');
							const jobs = {};
							const fileJobs = [];
							const ctx = lua.ctx;
							const jobIdWithJT = { ...JobId };
							for (const [key, value] of Object.entries(JobId)) {
								jobIdWithJT[`JT_${key}`] = value;
							}
							ctx.JOBID = jobIdWithJT;

							ctx.AddSkillTreeView = function (jobId, beforeJob) {
								let list = 1;
								// TODO: Find another way to do that
								if (jobId === JobId.NOVICE) {
									list = 1;
								} else if (
									jobId < JobId.KNIGHT ||
									jobId === JobId.TAEKWON ||
									(jobId >= JobId.SUPERNOVICE && jobId <= JobId.NINJA) ||
									jobId == JobId.DO_SUMMONER ||
									jobId == JobId.DRUID
								) {
									list = 1;
								} else if (
									jobId < JobId.NOVICE_H ||
									jobId == JobId.STAR ||
									jobId == JobId.LINKER ||
									(jobId >= JobId.KAGEROU && jobId <= JobId.REBELLION) ||
									jobId == JobId.SUPERNOVICE2 ||
									jobId == JobId.SPIRIT_HANDLER ||
									jobId == JobId.KARNOS
								) {
									list = 2;
								} else if (
									(jobId <= JobId.THIEF_H && jobId >= JobId.NOVICE_H) ||
									(jobId >= JobId.NOVICE_B && jobId <= JobId.THIEF_B) ||
									jobId == JobId.DO_SUMMONER_B ||
									jobId == JobId.NINJA_B ||
									jobId == JobId.TAEKWON_B ||
									jobId == JobId.GUNSLINGER_B
								) {
									list = 1;
								} else if (
									jobId < JobId.RUNE_KNIGHT ||
									(jobId >= JobId.KNIGHT_B && jobId <= JobId.DANCER_B) ||
									(jobId >= JobId.KAGEROU_B && jobId <= JobId.REBELLION_B)
								) {
									list = 2;
								} else if (
									jobId < JobId.DRAGON_KNIGHT ||
									jobId == JobId.STAR_EMPEROR ||
									jobId == JobId.SOUL_REAPER ||
									(jobId >= JobId.RUNE_KNIGHT_B && jobId <= JobId.SHADOW_CHASER_B) ||
									jobId === JobId.EMPEROR_B ||
									jobId === JobId.REAPER_B ||
									jobId == JobId.ALITEA
								) {
									list = 3;
								} else if (
									jobId <= JobId.TROUVERE ||
									(jobId >= JobId.SKY_EMPEROR && jobId <= JobId.HYPER_NOVICE)
								) {
									list = 4;
								} else {
									list = 1;
									console.error(
										`[loadSkillTreeViewData] Failed to find inherith list job: (${jobId})`
									);
								}
								fileJobs.push(jobId);
								jobs[jobId] = { list, beforeJob };
								return 1;
							};

							ctx.AddSkillToJob = function (jobId, pos, skillId) {
								if (jobs[jobId]) {
									jobs[jobId][skillId] = Number(pos);
								}
								return 1;
							};

							try {
								lua.mountFile('jobinheritlist.lub', inheritBuffer);
								await lua.doFile('jobinheritlist.lub');

								lua.doStringSync(`
									JobSkillTab = {}

									function JobSkillTab.ChangeSkillTabName(in_job, in_1sttab, in_2ndtab, in_3rdtab, in_4thtab)
										local tbl = {
											job = in_job,
											TabName1st = in_1sttab,
											TabName2nd = in_2ndtab,
											TabName3rd = in_3rdtab,
											TabName4th = in_4thtab
										}
										JobSkillTab[#JobSkillTab + 1] = tbl
										return true
									end
								`);

								ctx.SKID = skidSnapshot;
								await lua.doString(`
									if SKID then
										__SKID_ORIGINAL = SKID
										SKID = setmetatable({}, {
											__index = function(t, k)
												local id = __SKID_ORIGINAL[k]
												return id ~= nil and id or 0
											end
										})
									end
								`);

								lua.mountFile('skilltreeview.lub', buffer);
								await lua.doFile('skilltreeview.lub');

								lua.doStringSync(`
									function main_skillTreeView()
										if not SKILL_TREEVIEW_FOR_JOB then
											return false, "Error: SKILL_TREEVIEW_FOR_JOB is nil or not a table"
										end

										for jobId, skillData in pairs(SKILL_TREEVIEW_FOR_JOB) do
											local beforeJob = JOB_INHERIT_LIST[jobId] or nil
											result, msg = AddSkillTreeView(jobId, beforeJob)
											if not result then
												return false, msg
											end

											for pos, skillId in pairs(skillData) do
												result, msg = AddSkillToJob(jobId, pos, skillId)
												if not result then
													return false, msg
												end
											end
										end
										return true, "good"
									end
									main_skillTreeView()
								`);
							} finally {
								lua.unmountFile('skilltreeview.lub');
								lua.unmountFile('jobinheritlist.lub');
							}

							return { jobs, fileJobs };
						}
					});

					if (fromCache) {
						console.log('Loaded "' + filename + '" from parsed cache.');
					}

					if (parsedTree) {
						Object.assign(SkillTreeView, parsedTree.jobs);
						keepBuiltInSkills(SkillTreeView, new Set(parsedTree.fileJobs));
					}
				} catch (error) {
					console.error('[loadSkillTreeView] Error: ', error);
				} finally {
					onEnd();
				}
			},
			onEnd
		);
	}

	return { loadSkillInfoList, loadSkillTreeView };
}
