import Client from 'Core/Client.js';
import TextEncoding from 'Utils/CodepageManager.js';
import { lua } from 'DB/Loaders/LuaRuntime.js';
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';

const LUA_TABLE_PARSER_VERSION = 1;
const LUA_VALUE_PARSER_VERSION = 1;

function safeUnmount(instance, path) {
	try {
		instance.unmountFile(path);
	} catch (err) {
		console.warn(`[LuaTableLoader] Failed to unmount "${path}":`, err);
	}
}

export function createLuaTableLoaders(getUserCharpage, grfCharpage) {
	const userStringDecoder = TextEncoding;
	const resolveUserCharpage = typeof getUserCharpage === 'function' ? getUserCharpage : () => getUserCharpage;
	function loadLuaTable(file_list, table_name, callback, onEnd, contextFunc, useCharPage = true) {
		const instance = lua;
		const id_filename = file_list[0];
		const value_table_filename = file_list[1];
		let finished = false;
		let idMounted = false;
		let valueMounted = false;
		function finish(success) {
			if (finished) return;
			finished = true;
			if (valueMounted) {
				valueMounted = false;
				safeUnmount(instance, value_table_filename);
			}
			if (idMounted) {
				idMounted = false;
				safeUnmount(instance, id_filename);
			}
			if (onEnd) onEnd(success);
		}

		try {
			Client.loadFile(
				id_filename,
				function (idFile) {
					if (finished) return;
					const idBuffer = idFile instanceof ArrayBuffer ? new Uint8Array(idFile) : idFile;

					Client.loadFile(
						value_table_filename,
						async function (valFile) {
							if (finished) return;
							try {
								const valBuffer = valFile instanceof ArrayBuffer ? new Uint8Array(valFile) : valFile;
								const charpage = useCharPage ? resolveUserCharpage() : grfCharpage;

								const runLuaParse = async () => {
									console.log('Loading file "' + id_filename + '"...');
									console.log('Loading file "' + value_table_filename + '"...');
									try {
										instance.mountFile(id_filename, idBuffer);
										idMounted = true;
										await instance.doFile(id_filename);

										instance.mountFile(value_table_filename, valBuffer);
										valueMounted = true;
										await instance.doFile(value_table_filename);

										const table = {};
										const ctx = instance.ctx;

										ctx.addKeyAndValueToTable = (key, value) => {
											table[key] = userStringDecoder.decode(value, charpage);
											return 1;
										};

										// used in some specific cases like skilldescript.lub
										ctx.addKeyAndMoreValuesToTable = (key, value) => {
											if (!table[key]) {
												table[key] = '';
											}
											table[key] += userStringDecoder.decode(value, charpage) + '\n';
											return 1;
										};

										instance.doStringSync(`
											function main_table()
												for key, value in pairs(${table_name}) do
													if type(value) == "table" then
														for k, v in pairs(value) do
															result, msg = addKeyAndMoreValuesToTable(key, v)
														end
													else
														result, msg = addKeyAndValueToTable(key, value)
													end
													if not result then
														return false, msg
													end
												end
												return true, "good"
											end
											main_table()
										`);

										if (typeof contextFunc === 'function') {
											contextFunc();
										}

										return table;
									} finally {
										if (valueMounted) {
											valueMounted = false;
											safeUnmount(instance, value_table_filename);
										}
										if (idMounted) {
											idMounted = false;
											safeUnmount(instance, id_filename);
										}
									}
								};

								let table;
								if (typeof contextFunc === 'function') {
									table = await ParsedTableCache.runSerializedForLuaVm(instance, runLuaParse);
								} else {
									const { data, fromCache } = await ParsedTableCache.getOrParseLua({
										lua: instance,
										tableId: 'luaTable:' + table_name,
										sourceKey: [id_filename, value_table_filename],
										buffers: [idBuffer, valBuffer],
										charpage,
										parserVersion: LUA_TABLE_PARSER_VERSION,
										parse: runLuaParse
									});
									if (fromCache) {
										console.log('Loaded "' + value_table_filename + '" from parsed cache.');
									}
									table = data;
								}

								callback.call(null, table);
								finish(true);
							} catch (hException) {
								console.error(`(${value_table_filename}) error: `, hException);
								finish(false);
							}
						},
						() => finish(false)
					);
				},
				() => finish(false)
			);
		} catch (e) {
			console.error('error: ', e);
			finish(false);
		}
	}

	/**
	 * Extracts a variable from a Lua file and converts it to a JavaScript value
	 * @param {String} file_path - Path to the Lua file
	 * @param {String} variable_name - Name of the variable to extract
	 * @param {function} callback - Function to run with the extracted value
	 * @param {function} onEnd - Function to run once the process is complete
	 *
	 * @author guicaulada
	 */
	function loadLuaValue(file_path, variable_name, callback, onEnd, options = null) {
		const instance = lua;
		let settled = false;
		try {
			console.log('Loading file "' + file_path + '"...');
			Client.loadFile(
				file_path,
				async function (file) {
					if (settled) return;
					settled = true;
					let mounted = false;
					let called = false;
					let success = false;
					try {
						// Check if file is ArrayBuffer and convert to Uint8Array if necessary
						const buffer = file instanceof ArrayBuffer ? new Uint8Array(file) : file;
						const buffers = Array.isArray(options?.extraBuffers)
							? [buffer, ...options.extraBuffers]
							: [buffer];

						const { data: result, fromCache } = await ParsedTableCache.getOrParseLua({
							lua: instance,
							tableId: 'luaValue:' + variable_name,
							sourceKey: file_path,
							buffers,
							charpage: 'default',
							parserVersion: LUA_VALUE_PARSER_VERSION,
							parse: async () => {
								let extracted = null;
								try {
									if (typeof options?.beforeParse === 'function') {
										await options.beforeParse(instance);
									}

									// Mount file
									instance.mountFile(file_path, buffer);
									mounted = true;

									// Execute file
									await instance.doFile(file_path);

									// Get context
									const ctx = instance.ctx;

									// Add key-value pairs to objects at any nesting level
									ctx.extractValue = value => {
										extracted = JSON.parse(userStringDecoder.decode(value));
									};

									// Create and execute a wrapper Lua code to extract the variable
									instance.doStringSync(
										String.raw`
											local function escape_str(str)
												-- JSON takes no raw control characters in a string
												-- (navi_npc_krpri.lub has one in an NPC name)
												return str:gsub("\\", "\\\\"):gsub("\"", "\\\""):gsub("%c", function(c)
													return string.format("\\u%04x", c:byte())
												end)
											end

											local function to_json(value)
												if type(value) == "boolean" then
													return tostring(value)
												elseif type(value) == "number" then
													return value
												elseif type(value) == "string" then
													return "\"" .. escape_str(value) .. "\""
												elseif type(value) == "table" then
													-- pairs() visits keys in no set order, so count them rather than
													-- expect 1, 2, 3...: an array is keys 1..n with none missing
													local is_array = true
													local count, highest = 0, 0
													for k, _ in pairs(value) do
														if type(k) ~= "number" or k < 1 or k % 1 ~= 0 then
															is_array = false
															break
														end
														count = count + 1
														highest = math.max(highest, k)
													end
													is_array = is_array and count == highest

													local result = {}
													if is_array then
														for _, v in ipairs(value) do
															table.insert(result, to_json(v))
														end
														return "[" .. table.concat(result, ",") .. "]"
													else
														for k, v in pairs(value) do
															if type(k) == "string" then
																table.insert(result, "\"" .. escape_str(k) .. "\":" .. to_json(v))
															elseif type(k) == "number" then
																table.insert(result, "\"" .. tostring(k) .. "\":" .. to_json(v))
															end
														end
														return "{" .. table.concat(result, ",") .. "}"
													end
												else
													return "null"
												end
											end
										` +
											`
											extractValue(to_json(${variable_name}))
										`
									);
								} finally {
									if (mounted) {
										mounted = false;
										safeUnmount(instance, file_path);
									}
								}
								return extracted;
							}
						});

						if (fromCache) {
							console.log('Loaded "' + file_path + '" from parsed cache.');
						}

						called = true;
						success = result !== null && result !== undefined;
						// Return the extracted value
						callback.call(null, result);
					} catch (hException) {
						console.error(`(${file_path}) error: `, hException);
						if (!called) {
							called = true;
							callback.call(null, null);
						}
					} finally {
						if (mounted) {
							mounted = false;
							safeUnmount(instance, file_path);
						}
						if (onEnd) {
							onEnd.call(null, success);
						}
					}
				},
				function () {
					if (settled) return;
					settled = true;
					callback.call(null, null);
					if (onEnd) onEnd.call(null, false);
				}
			);
		} catch (e) {
			if (settled) return;
			settled = true;
			console.error('error: ', e);
			callback.call(null, null);
			if (onEnd) {
				onEnd.call(null, false);
			}
		}
	}

	return { loadLuaTable, loadLuaValue };
}
