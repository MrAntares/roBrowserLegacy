import TextEncoding from 'Utils/CodepageManager.js';
import { lua } from 'DB/Loaders/LuaRuntime.js';
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';
import WeaponTable from 'DB/Items/WeaponTable.js';
import WeaponHitSoundTable from 'DB/Items/WeaponHitSoundTable.js';
import WeaponTypeExpansion from 'DB/Items/WeaponTypeExpansion.js';
import Client from 'Core/Client.js';

const WEAPON_TABLE_PARSER_VERSION = 1;

const userStringDecoder = TextEncoding;

export function loadWeaponTable(filename, callback, onEnd) {
	Client.loadFile(
		filename,
		async function (file) {
			try {
				// check if file is ArrayBuffer and convert to Uint8Array if necessary
				const buffer = file instanceof ArrayBuffer ? new Uint8Array(file) : file;
				if (!buffer || !(buffer.byteLength > 0)) {
					return;
				}

				const { data: parsed, fromCache } = await ParsedTableCache.getOrParseLua({
					lua,
					tableId: 'weaponTable',
					sourceKey: filename,
					buffers: [buffer],
					charpage: 'default',
					parserVersion: WEAPON_TABLE_PARSER_VERSION,
					parse: async () => {
						console.log('Loading file "' + filename + '"...');
						const weapons = {};
						const hitSounds = {};
						const expansions = {};
						const ctx = lua.ctx;

						ctx.AddWeaponName = (weaponID, weaponName) => {
							weapons[weaponID] =
								weaponName && weaponName.length > 0 ? userStringDecoder.decode(weaponName) : '';
							return 1;
						};

						ctx.AddWeaponHitSound = (weaponID, soundFile) => {
							hitSounds[weaponID] =
								soundFile && soundFile.length > 0 ? userStringDecoder.decode(soundFile) : '';
							return 1;
						};

						ctx.AddExpansionWeapon = (weaponID, expansionWeaponID) => {
							expansions[weaponID] = expansionWeaponID;
							return 1;
						};

						try {
							lua.mountFile('weapontable.lub', buffer);
							await lua.doFile('weapontable.lub');
							lua.doStringSync(`
								function main_weapontable()
									if type(WeaponNameTable) == "table" then
										for weaponID, weaponName in pairs(WeaponNameTable) do
											result, msg = AddWeaponName(weaponID, weaponName)
											if not result then
												return false, msg
											end
										end
									end

									if type(Expansion_Weapon_IDs) == "table" then
										for weaponID, expansionWeaponID in pairs(Expansion_Weapon_IDs) do
											result, msg = AddExpansionWeapon(weaponID, expansionWeaponID)
											if not result then
												return false, msg
											end
										end
									end

									return true, "success"
								end
								main_weapontable()
							`);
						} finally {
							lua.unmountFile('weapontable.lub');
						}

						return { weapons, hitSounds, expansions };
					}
				});

				if (fromCache) {
					console.log('Loaded "' + filename + '" from parsed cache.');
				}

				if (parsed) {
					Object.assign(WeaponTable, parsed.weapons);
					Object.assign(WeaponHitSoundTable, parsed.hitSounds);
					Object.assign(WeaponTypeExpansion, parsed.expansions);
				}
			} catch (error) {
				console.error('[loadWeaponTable] Error: ', error);
			} finally {
				onEnd();
			}
		},
		onEnd
	);
}
