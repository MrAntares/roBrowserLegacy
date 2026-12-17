import TextEncoding from 'Utils/CodepageManager.js';
import LuaModuleLoader from 'Core/LuaModuleLoader.js';
import { lua } from 'DB/Loaders/LuaRuntime.js';
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';
import JobId from 'DB/Jobs/JobConst.js';
import SKID from 'DB/Skills/SkillConst.js';
import SkillInfo from 'DB/Skills/SkillInfo.js';
import SkillTreeView from 'DB/Skills/SkillTreeView.js';
import { resetSkillTree, keepBuiltInSkills } from 'DB/Skills/SkillTreeMerge.js';
import Client from 'Core/Client.js';

const SKILL_INFO_PARSER_VERSION = 4;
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

							const detachLuaValue = value => {
								if (value === null || value === undefined) {
									return value;
								}
								if (value instanceof Uint8Array) {
									return userStringDecoder.decode(value, userCharpage);
								}
								if (typeof value !== 'object') {
									return value;
								}
								if (typeof value.$detach === 'function') {
									return detachLuaValue(value.$detach());
								}
								if (value instanceof Map) {
									const entries = Array.from(value.entries()).map(([k, v]) => [
										detachLuaValue(k),
										detachLuaValue(v)
									]);
									if (entries.length === 0) {
										return {};
									}
									const allPositiveInts = entries.every(
										([k]) => typeof k === 'number' && Number.isInteger(k) && k >= 1
									);
									if (allPositiveInts) {
										entries.sort((a, b) => a[0] - b[0]);
										if (entries.every(([k], idx) => k === idx + 1)) {
											return entries.map(([, v]) => v);
										}
									}
									const obj = {};
									for (const [k, v] of entries) {
										obj[k] = v;
									}
									return obj;
								}
								if (Array.isArray(value)) {
									return value.map(detachLuaValue);
								}
								const obj = {};
								for (const [k, v] of Object.entries(value)) {
									obj[k] = detachLuaValue(v);
								}
								return obj;
							};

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
									const plain = detachLuaValue(v);
									if (Array.isArray(plain)) {
										return plain;
									}
									if (typeof plain === 'object' && plain !== null) {
										return Object.keys(plain)
											.map(Number)
											.filter(n => !Number.isNaN(n))
											.sort((a, b) => a - b)
											.map(k => plain[k]);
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
									SkillScale: detachLuaValue(skillScale) ?? {},
									NeedSkillList: {},
									_NeedSkillList: []
								};
								return 1;
							};

							ctx.AddSkillSpAmount = (skillId, sp) => {
								if (skills[skillId]) {
									skills[skillId].SpAmount.push(sp);
								}
								return 1;
							};

							ctx.AddSkillAttackRange = (skillId, range) => {
								if (skills[skillId]) {
									skills[skillId].AttackRange.push(range);
								}
								return 1;
							};

							const skillScaleEntries = new Map();
							ctx.AddSkillScale = (skillId, level, x, y, isNamed) => {
								if (!skills[skillId]) {
									return 1;
								}
								let list = skillScaleEntries.get(skillId);
								if (!list) {
									list = [];
									skillScaleEntries.set(skillId, list);
								}
								list.push([level, isNamed ? { x, y } : [x, y]]);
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

							let skillInfoMounted = false;
							try {
								lua.mountFile('skillinfolist.lub', LuaModuleLoader.normalizeBuffer(buffer));
								skillInfoMounted = true;
								await lua.doFile('skillinfolist.lub');
								lua.doStringSync(`
									local function sorted_numeric_keys(tbl)
										local keys = {}
										if type(tbl) ~= "table" then
											return keys
										end
										for k in pairs(tbl) do
											local n = tonumber(k)
											if n ~= nil then
												keys[#keys + 1] = k
											end
										end
										table.sort(keys, function(a, b)
											return tonumber(a) < tonumber(b)
										end)
										return keys
									end

									function main_skillInfoList()
										if not SKILL_INFO_LIST then
											return false, "Error: SKILL_INFO_LIST is nil or not a table"
										end

										for skillId, skillData in pairs(SKILL_INFO_LIST) do
											local resName = skillData[1] or ""
											local skillName = skillData.SkillName or ""
											local maxLv = skillData.MaxLv or 1
											local bSeperateLv = skillData.bSeperateLv or false

											result, msg = AddSkillInfo(skillId, resName, skillName, maxLv, nil, bSeperateLv, nil, nil)
											if not result then
												return false, msg
											end

											if type(skillData.SpAmount) == "table" then
												for _, k in ipairs(sorted_numeric_keys(skillData.SpAmount)) do
													AddSkillSpAmount(skillId, skillData.SpAmount[k])
												end
											end

											if type(skillData.AttackRange) == "table" then
												for _, k in ipairs(sorted_numeric_keys(skillData.AttackRange)) do
													AddSkillAttackRange(skillId, skillData.AttackRange[k])
												end
											end

											if type(skillData.SkillScale) == "table" then
												for _, k in ipairs(sorted_numeric_keys(skillData.SkillScale)) do
													local scale = skillData.SkillScale[k]
													if type(scale) == "table" then
														if scale.x ~= nil or scale.y ~= nil then
															AddSkillScale(skillId, tonumber(k), scale.x, scale.y, true)
														elseif scale[1] ~= nil or scale[2] ~= nil then
															AddSkillScale(skillId, tonumber(k), scale[1], scale[2], false)
														end
													end
												end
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
								if (skillInfoMounted) {
									try {
										lua.unmountFile('skillinfolist.lub');
									} catch (_err) {
										// Ignore cleanup errors so original Lua error is never masked
									}
								}
							}

							for (const [skillId, entries] of skillScaleEntries.entries()) {
								if (!skills[skillId] || entries.length === 0) {
									continue;
								}
								entries.sort((a, b) => a[0] - b[0]);
								const isContiguous = entries.every(([lvl], idx) => lvl === idx + 1);
								if (isContiguous) {
									skills[skillId].SkillScale = entries.map(([, val]) => val);
								} else {
									const scaleObj = {};
									for (const [lvl, val] of entries) {
										scaleObj[lvl] = val;
									}
									skills[skillId].SkillScale = scaleObj;
								}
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

							let inheritMounted = false;
							let treeMounted = false;
							try {
								lua.mountFile('jobinheritlist.lub', inheritBuffer);
								inheritMounted = true;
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
								treeMounted = true;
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
								if (treeMounted) {
									try {
										lua.unmountFile('skilltreeview.lub');
									} catch (_err) {
										// Ignore cleanup errors so original Lua error is never masked
									}
								}
								if (inheritMounted) {
									try {
										lua.unmountFile('jobinheritlist.lub');
									} catch (_err) {
										// Ignore cleanup errors so original Lua error is never masked
									}
								}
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
