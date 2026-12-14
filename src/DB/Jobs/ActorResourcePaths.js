import JobId from 'DB/Jobs/JobConst.js';
import ClassTable from 'DB/Jobs/JobNameTable.js';
import PaletteTable from 'DB/Jobs/PalNameTable.js';
import HairIndexTable from 'DB/Jobs/HairIndexTable.js';
import MonsterTable from 'DB/Monsters/MonsterTable.js';
import PetAction from 'DB/Pets/PetAction.js';
import PetIllustration from 'DB/Pets/PetIllustration.js';
import HatTable from 'DB/Items/HatTable.js';
import RobeTable from 'DB/Items/RobeTable.js';
import PACKETVER from 'Network/PacketVerManager.js';

// CSession::NormalizeHead (HeadResources.cpp): the head a palette is read for when the head is 0. Novices and Super
// Novices (normal, high, baby) 1, Swordman 2, Magician 3, Archer 4, Acolyte 5, Merchant 6, Thief 7, anyone else 1.
const NORMALIZED_HEAD = { 0: 1, 23: 1, 4001: 1, 4023: 1, 4045: 1, 1: 2, 2: 3, 3: 4, 4: 5, 5: 6, 6: 7 };

export function createActorResourcePaths(DB, SexTable) {
	return class ActorResourcePaths {
		/**
		 * The .act base path for a body when the client pairs a sprite with another action
		 * (SpawnMsgEffect): baby carts (rows 0-5), the baby falcon (이팩트\매.spr + 베이비매.act)
		 * and the baby warg (몬스터\워그.spr + 베이비워그.act). Otherwise the body path itself.
		 */
		static getBodyActPath(id, sex, alternative = -1, cashMountCostume = false) {
			if (typeof id === 'string') {
				if (id === '4034_FALCON') {
					return 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/\xba\xa3\xc0\xcc\xba\xf1\xb8\xc5';
				}
				if (id === '4098_WUG') {
					return 'data/sprite/\xb8\xf3\xbd\xba\xc5\xcd/\xba\xa3\xc0\xcc\xba\xf1\xbf\xf6\xb1\xd7';
				}
				if (id.startsWith('CART_') && id.endsWith('_BABY')) {
					return DB.getCartActPath(parseInt(id.slice(5), 10) || 0, true);
				}
			}
			return ActorResourcePaths.getBodyPath(id, sex, alternative, cashMountCostume);
		}

		static getBodyPath(id, sex, alternative = -1, cashMountCostume = false) {
			// TODO: Warp STR file
			if (id === 45) {
				return null;
			}

			// Not visible sprite
			if (id === 111 || id === 139 || id == 2337) {
				return null;
			}

			// PC
			if (DB.isPlayer(id)) {
				// DORAM
				let result = DB.isDoram(id)
					? 'data/sprite/\xb5\xb5\xb6\xf7\xc1\xb7/\xb8\xf6\xc5\xeb/'
					: 'data/sprite/\xc0\xce\xb0\xa3\xc1\xb7/\xb8\xf6\xc5\xeb/';
				result += SexTable[sex] + '/';

				if (PACKETVER.value > 20141022 && alternative > 0 && id !== alternative) {
					const use_costume =
						alternative > JobId.COSTUME_SECOND_JOB_START && alternative < JobId.COSTUME_SECOND_JOB_END;

					if (use_costume) {
						result += 'costume_1/';
					}

					result += (cashMountCostume ? ClassTable[id] : ClassTable[alternative]) || ClassTable[0];

					result += '_' + SexTable[sex];

					if (use_costume) {
						result += '_1';
					}
					return result;
				}

				result += ClassTable[id] || ClassTable[0];
				result += '_' + SexTable[sex];

				return result;
			}

			// NPC
			if (DB.isNPC(id)) {
				return 'data/sprite/npc/' + (MonsterTable[id] || MonsterTable[46]).toLowerCase();
			}

			// MERC
			if (DB.isMercenary(id)) {
				// archer - female path | lancer and swordman - male path
				// mercenary entry on monster table have sex path included
				return 'data/sprite/\xc0\xce\xb0\xa3\xc1\xb7/\xb8\xf6\xc5\xeb/' + MonsterTable[id];
			}

			// HOMUN
			if (DB.isHomunculus(id)) {
				return 'data/sprite/homun/' + (MonsterTable[id] || MonsterTable[1002]).toLowerCase();
			}

			//
			// OTHER ACTORS
			//
			switch (id) {
				case '11_FALCON':
				case '4034_FALCON':
					// 2nd
					return 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/\xb8\xc5';
				case '4012_FALCON':
					// rebirth
					return 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/\xb8\xc5\x32';
				// Client AM_MAKE_BIRD: MAKETYPE_BIRD_EFFECT4..6
				case '4050_FALCON':
					return 'data/sprite/\xb8\xf3\xbd\xba\xc5\xcd/demon_pungus';
				case '4051_FALCON':
					return 'data/sprite/\xb8\xf3\xbd\xba\xc5\xcd/explosion';
				case '4052_FALCON':
					return 'data/sprite/\xb8\xf3\xbd\xba\xc5\xcd/lude';
				case '4056_FALCON':
				case '4060_FALCON':
				case '4062_FALCON':
				case '4063_FALCON':
				case '4098_FALCON':
				case '4104_FALCON':
					// 3rd (Owl — MAKETYPE_OWL_EFFECT)
					return 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/owl';
				case '4257_FALCON':
				case '4270_FALCON':
				case '4278_FALCON':
					// 4th (Windhawk Hawk — MAKETYPE_WINDHAWK_HAWK_EFFECT)
					return 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/windhawk_hawk';
				case '4056_WUG':
				case '4060_WUG':
				case '4062_WUG':
				case '4063_WUG':
				case '4098_WUG':
				case '4104_WUG':
					// 3rd (Warg / Baby Warg)
					return 'data/sprite/\xb8\xf3\xbd\xba\xc5\xcd/\xbf\xf6\xb1\xd7';
				case '4257_WUG':
				case '4270_WUG':
				case '4278_WUG':
					// 4th (Windhawk Wolf — MAKETYPE_WINDHAWK_WOLF_EFFECT)
					return 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/windhawk_wolf';
				default:
					if (typeof id === 'string') {
						// default for gm or customs
						if (id.includes('_FALCON')) {
							return 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/\xb8\xc5';
						} else if (id.includes('_WUG')) {
							return 'data/sprite/\xb8\xf3\xbd\xba\xc5\xcd/\xbf\xf6\xb1\xd7';
						} else if (id.startsWith('CART_')) {
							const cartNum = parseInt(id.slice(5), 10) || 0;
							return DB.getCartPath(cartNum, id.endsWith('_BABY'));
						}
					}
					break;
			}

			// MONSTER
			return 'data/sprite/\xb8\xf3\xbd\xba\xc5\xcd/' + (MonsterTable[id] || MonsterTable[1001]).toLowerCase();
		}

		static getAdminPath(sex) {
			return (
				'data/sprite/\xc0\xce\xb0\xa3\xc1\xb7/\xb8\xf6\xc5\xeb/' +
				SexTable[sex] +
				'/\xbf\xee\xbf\xb5\xc0\xda_' +
				SexTable[sex]
			);
		}

		static getBodyPalPath(id, pal, sex) {
			if (id === 0 || !(id in PaletteTable)) {
				return null;
			}

			// A `costume_1` body's palettes carry the body's own `_1` after the
			// palette number: costume_1/<job>_<sex>_<pal>_1.pal.
			const costume = String(PaletteTable[id]).startsWith('costume_1/') ? '_1' : '';

			// EquipmentResourceMgr::GetBodyPalName: a Doram's body palettes are in its race's own folder
			// (palette/도람족/body), a human's in palette/몸
			const folder = DB.isDoram(id) ? 'data/palette/\xb5\xb5\xb6\xf7\xc1\xb7/body/' : 'data/palette/\xb8\xf6/';
			return folder + PaletteTable[id] + '_' + SexTable[sex] + '_' + pal + costume + '.pal';
		}

		static getHeadPath(id, job, sex, orcish) {
			// ORC HEAD
			// a Doram's orc face is its own (SpriteLayerDrawing.cpp)
			if (orcish) {
				return 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/orcface' + (DB.isDoram(job) ? '_doram' : '');
			}

			// DORAM: EquipmentResourceMgr::GetHeadName draws a head outside 1..10 as 10, a human's outside 0..45 as 13
			if (DB.isDoram(job)) {
				if (!(id >= 1 && id < 11)) {
					id = 10;
				}
				return (
					'data/sprite/\xb5\xb5\xb6\xf7\xc1\xb7/\xb8\xd3\xb8\xae\xc5\xeb/' +
					SexTable[sex] +
					'/' +
					(HairIndexTable[sex + 2][id] || id) +
					'_' +
					SexTable[sex]
				);
			}

			if (!(id >= 0 && id < 46)) {
				id = 13;
			}
			return (
				'data/sprite/\xc0\xce\xb0\xa3\xc1\xb7/\xb8\xd3\xb8\xae\xc5\xeb/' +
				SexTable[sex] +
				'/' +
				(HairIndexTable[sex][id] || id) +
				'_' +
				SexTable[sex]
			);
		}

		static getHeadPalPath(id, pal, job, sex) {
			// EquipmentResourceMgr::GetHeadPalName: every Doram job, a head outside 1..10 drawn as 10
			if (DB.isDoram(job)) {
				if (!(id >= 1 && id < 11)) {
					id = 10;
				}
				return (
					'data/palette/\xb5\xb5\xb6\xf7\xc1\xb7/\xb8\xd3\xb8\xae/\xb8\xd3\xb8\xae' +
					(HairIndexTable[sex + 2][id] || id) +
					'_' +
					SexTable[sex] +
					'_' +
					pal +
					'.pal'
				);
			}

			// CSession::NormalizeHead: a human's head 0 takes its palette from a per-job default head
			if (id === 0) {
				id = NORMALIZED_HEAD[job] || 1;
			}
			return (
				'data/palette/\xb8\xd3\xb8\xae/\xb8\xd3\xb8\xae' +
				(HairIndexTable[sex][id] || id) +
				'_' +
				SexTable[sex] +
				'_' +
				pal +
				'.pal'
			);
		}

		static getHatPath(id, sex) {
			if (id === 0 || !(id in HatTable)) {
				return null;
			}

			return 'data/sprite/\xbe\xc7\xbc\xbc\xbb\xe7\xb8\xae/' + SexTable[sex] + '/' + SexTable[sex] + HatTable[id];
		}

		static getRobePath(id, job, sex) {
			if (id === 0 || !(id in RobeTable)) {
				return null;
			}

			return (
				'data/sprite/\xb7\xce\xba\xea/' +
				RobeTable[id] +
				'/' +
				SexTable[sex] +
				'/' +
				(ClassTable[job] || ClassTable[0]) +
				'_' +
				SexTable[sex]
			);
		}

		static getRobePathNoSex(id, job, sex) {
			if (id === 0 || !(id in RobeTable)) {
				return null;
			}
			return `data/sprite/\xb7\xce\xba\xea/${RobeTable[id]}/${RobeTable[id]}${DB.isDoram(job) ? '_doram' : ''}`;
		}

		static getPetEquipPath(id) {
			if (id === 0 || !(id in PetAction)) {
				return null;
			}

			return 'data/sprite/' + PetAction[id];
		}

		static getPetIllustPath(id) {
			return 'data/texture/' + (PetIllustration[id] || PetIllustration[1002]);
		}
	};
}
