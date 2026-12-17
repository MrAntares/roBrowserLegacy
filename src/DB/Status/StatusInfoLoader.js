import TextEncoding from 'Utils/CodepageManager.js';
import LuaModuleLoader from 'Core/LuaModuleLoader.js';
import { lua } from 'DB/Loaders/LuaRuntime.js';
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';
import SC from 'DB/Status/StatusConst.js';
import StatusInfo from 'DB/Status/StatusInfo.js';
import Client from 'Core/Client.js';

const STATE_ICON_PARSER_VERSION = 3;

const userStringDecoder = TextEncoding;

export function loadStateIconInfo(basePath, callback, onEnd, getUserCharpage) {
	const resolveUserCharpage = typeof getUserCharpage === 'function' ? getUserCharpage : () => getUserCharpage;

	const files = ['efstids.lub', 'stateiconimginfo.lub', 'stateiconinfo.lub'];

	const loadedBuffers = [];

	const dirPath = basePath.endsWith('/') ? basePath : basePath + '/';

	function loadNext(index) {
		if (index >= files.length) {
			processLuaData();
			return;
		}

		const fullPath = dirPath + files[index];
		console.log('Loading file "' + fullPath + '"...');

		Client.loadFile(
			fullPath,
			function (data) {
				loadedBuffers.push({ name: files[index], data: data });
				loadNext(index + 1);
			},
			function () {
				console.error('[loadStateIconInfo] - Failed to load ' + fullPath);
				if (onEnd) {
					onEnd();
				}
			}
		);
	}

	async function processLuaData() {
		try {
			const userCharpage = resolveUserCharpage();
			const sourceKeys = loadedBuffers.map(f => dirPath + f.name);
			const rawBuffers = loadedBuffers.map(f =>
				f.data instanceof ArrayBuffer ? new Uint8Array(f.data) : f.data
			);

			const { data: parsed, fromCache } = await ParsedTableCache.getOrParseLua({
				lua,
				tableId: 'stateIconInfo',
				sourceKey: sourceKeys,
				buffers: rawBuffers,
				charpage: userCharpage,
				parserVersion: STATE_ICON_PARSER_VERSION,
				parse: async () => {
					const scUpdates = {};
					const statusUpdates = {};
					const ctx = lua.ctx;

					ctx.mergeSC = (key, value) => {
						const safeKey =
							typeof key === 'string'
								? key
								: key instanceof Uint8Array
									? userStringDecoder.decode(key)
									: key;

						if (
							typeof safeKey === 'string' &&
							typeof value === 'number' &&
							value >= 0 &&
							safeKey.startsWith('EFST_')
						) {
							const jsKey = safeKey.replace('EFST_', '');
							scUpdates[jsKey] = value;
						}
						return 1;
					};

					ctx.SetStatusInfo = (id, haveTimeLimit, posTimeLimitStr) => {
						if (!statusUpdates[id]) {
							statusUpdates[id] = {};
						}
						statusUpdates[id].haveTimeLimit = haveTimeLimit;
						statusUpdates[id].posTimeLimitStr = posTimeLimitStr;
						statusUpdates[id].descript = [];
						return 1;
					};

					ctx.AddStatusDesc = (id, desc, r, g, b) => {
						if (!statusUpdates[id]) {
							return 0;
						}
						const text = userStringDecoder.decode(desc, userCharpage);
						let color = null;
						if (r >= 0 && g >= 0 && b >= 0) {
							color = `rgb(${r}, ${g}, ${b})`;
						}
						statusUpdates[id].descript.push([text, color]);
						return 1;
					};

					ctx.SetStatusIcon = (id, iconName, priority) => {
						const icon = userStringDecoder.decode(iconName);
						if (!statusUpdates[id]) {
							statusUpdates[id] = {};
						}
						statusUpdates[id].icon = icon;
						if (typeof priority === 'number') {
							statusUpdates[id].iconPriority = priority;
						}
						return 1;
					};

					const mountedFiles = [];
					try {
						for (let i = 0; i < loadedBuffers.length; i++) {
							const f = loadedBuffers[i];
							const normalizedBuffer = LuaModuleLoader.normalizeBuffer(rawBuffers[i]);
							lua.mountFile(f.name, normalizedBuffer);
							mountedFiles.push(f.name);
							await lua.doFile(f.name);

							if (f.name === 'efstids.lub' || f.name === 'stateiconimginfo.lub') {
								await lua.doString(`
									local mt = EFST_IDs and getmetatable(EFST_IDs)
									if EFST_IDs and not (mt and mt.__ro_efst_wrapped) then
										__EFST_IDS_ORIGINAL = EFST_IDs

										EFST_IDs = setmetatable({}, {
											__ro_efst_wrapped = true,
											__index = function(t, k)
												local id = __EFST_IDS_ORIGINAL[k]
												return id ~= nil and id or -1
											end
										})
									end
								`);
							}
						}

						lua.doStringSync(`
							function extract_status_info()
								if type(__EFST_IDS_ORIGINAL) == "table" then
									for k, v in pairs(__EFST_IDS_ORIGINAL) do
										if type(k) == "string" and type(v) == "number" then
											mergeSC(k, v)
										end
									end

									local mt = getmetatable(__EFST_IDS_ORIGINAL)
									if mt and type(mt.__index) == "table" then
										for k, v in pairs(mt.__index) do
											if type(k) == "string" and type(v) == "number" then
												mergeSC(k, v)
											end
										end
									end
								end

								if StateIconList ~= nil then
									for id, info in pairs(StateIconList) do
										SetStatusInfo(id, info.haveTimeLimit, info.posTimeLimitStr)

										if info.descript ~= nil then
											for _, descLine in ipairs(info.descript) do
												local text = descLine[1]
												local colorData = descLine[2]
												local r, g, b = -1, -1, -1

												if type(colorData) == "table" and #colorData >= 3 then
													r = colorData[1]
													g = colorData[2]
													b = colorData[3]
												end

												AddStatusDesc(id, text, r, g, b)
											end
										end
									end
								end

								if StateIconImgList ~= nil then
									for priorityId, list in pairs(StateIconImgList) do
										if type(list) == "table" then
											for id, iconName in pairs(list) do
												SetStatusIcon(id, iconName, priorityId)
											end
										end
									end
								end
							end

							extract_status_info()
						`);
					} finally {
						for (let i = mountedFiles.length - 1; i >= 0; i--) {
							try {
								lua.unmountFile(mountedFiles[i]);
							} catch (_err) {
								// Ignore cleanup errors so original Lua error is never masked
							}
						}
					}

					return { scUpdates, statusUpdates };
				}
			});

			if (fromCache) {
				console.log('Loaded "' + dirPath + 'stateiconinfo.lub" from parsed cache.');
			}

			if (parsed) {
				Object.assign(SC, parsed.scUpdates);
				if (!SC.BLANK) {
					SC.BLANK = -1;
				}
				for (const [id, info] of Object.entries(parsed.statusUpdates)) {
					const existing = StatusInfo[id];
					const merged = {
						...(existing || {}),
						...info
					};
					if (!merged.descript) {
						merged.descript = [];
					}
					StatusInfo[id] = merged;
				}
			}
		} catch (e) {
			console.error('[loadStateIconInfo] Lua Error:', e);
		} finally {
			if (onEnd) {
				onEnd();
			}
		}
	}

	loadNext(0);
}
