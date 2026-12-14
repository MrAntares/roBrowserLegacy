/**
 * Renderer/Effects/Status/PlayerStatusLists.js
 *
 * Which of the player's status changes reach the client's AM_STATUS_CHANGE (CGameActor::PlayerStatusChangeSent).
 * CGameMode::ApplyStatusChange (GameModePackets.cpp) and CGameMode::ReceiveStatusChangeNotice (GameModeNotices.cpp,
 * ZC_MSG_STATE_CHANGE) send it to the player only from their last line: a status whose case in their on or off
 * switch returns, or that falls to a default that returns, never gets there.
 *
 * Written for roBrowser to do what the official client does, checked against the reference port
 * (tests/renderer/StatusChangeEffectsDiff.test.js).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import * as rt from '../RagEffect/CppRuntime.js';
import { EFST } from './StatusIds.js';

/** the statuses whose case in ApplyStatusChange's on switch goes on to the last line */
const APPLY_ON = new Set([
	0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30,
	31, 32, 33, 34, 37, 38, 39, 40, 41, 42, 54, 55, 56, 57, 61, 64, 68, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81,
	82, 83, 84, 86, 87, 95, 97, 98, 103, 104, 105, 107, 110, 112, 113, 114, 115, 116, 117, 118, 120, 121, 122, 123, 124,
	125, 130, 132, 133, 134, 135, 137, 139, 141, 143, 145, 147, 149, 150, 151, 152, 153, 156, 157, 158, 159, 160, 161,
	165, 166, 167, 169, 170, 171, 181, 182, 184, 186, 188, 191, 197, 198, 199, 200, 201, 203, 204, 205, 206, 207, 208,
	209, 210, 211, 212, 213, 214, 215, 216, 217, 218, 219, 220, 221, 222, 223, 224, 225, 226, 227, 228, 229, 230, 231,
	232, 233, 234, 235, 236, 238, 239, 240, 241, 242, 243, 244, 245, 246, 247, 248, 249, 250, 251, 252, 253, 254, 255,
	256, 257, 258, 259, 260, 261, 262, 263, 264, 265, 266, 267, 268, 269, 270, 271, 272, 273, 274, 275, 276, 282, 286,
	289, 290, 291, 292, 293, 294, 295, 296, 297, 298, 299, 300, 301, 302, 312, 313, 314, 316, 318, 319, 320, 321, 322,
	323, 328, 330, 333, 334, 336, 337, 339, 341, 342, 343, 344, 345, 346, 347, 348, 349, 350, 351, 352, 353, 354, 355,
	357, 358, 360, 361, 362, 363, 364, 365, 366, 367, 373, 374, 375, 377, 379, 381, 382, 383, 384, 385, 386, 387, 388,
	389, 390, 393, 394, 396, 397, 398, 399, 401, 402, 403, 404, 405, 407, 408, 409, 410, 411, 412, 413, 414, 415, 416,
	417, 418, 419, 421, 422, 423, 425, 426, 427, 429, 430, 432, 433, 434, 435, 436, 437, 438, 439, 440, 441, 442, 443,
	444, 445, 446, 447, 448, 450, 451, 452, 453, 454, 461, 463, 464, 472, 473, 476, 491, 492, 493, 494, 495, 496, 571,
	577, 580, 581, 584, 605, 606, 607, 608, 611, 613, 618, 636, 645, 646, 648, 649, 655, 656, 657, 659, 660, 670, 673,
	674, 676, 710, 716, 717, 718, 719, 720, 721, 728, 730, 734, 735, 736, 737, 755, 760, 779, 822, 823, 825, 826, 849,
	856, 857, 859, 863, 864, 869, 872, 893, 895, 896, 917, 919, 933, 937, 982, 1013, 1016, 1017, 1018, 1019, 1020, 1021,
	1022, 1023, 1024, 1025, 1038, 1039, 1040, 1041, 1043, 1050, 1055, 1056, 1057, 1058, 1059, 1121, 1125, 1126, 1139,
	1141, 1142, 1148, 1149, 1150, 1152, 1160, 1161, 1162, 1165, 1166, 1167, 1176, 1184, 1190, 1194, 1196, 1197, 1198,
	1199, 1200, 1201, 1205, 1206, 1207, 1208, 1209, 1210, 1211, 1212, 1213, 1214, 1215, 1216, 1221, 1227, 1228, 1230,
	1231, 1232, 1233, 1234, 1236, 1237, 1245, 1247, 1248, 1249, 1250, 1258, 1261, 1271, 1318, 1319, 1337, 1338, 1339,
	1688
]);

/** of those, the ones whose case in ApplyStatusChange's off switch returns (or that the off switch has no case for) */
const APPLY_OFF_RETURNS = new Set([
	61, 432, 645, 646, 655, 656, 657, 659, 660, 676, 710, 755, 760, 1148, 1150, 1152, 1160, 1161, 1162, 1190, 1194,
	1196, 1198, 1199, 1200, 1201, 1205, 1206, 1207, 1208, 1209, 1210, 1211, 1212, 1213, 1214, 1215, 1216, 1221, 1228,
	1230, 1231, 1232, 1233, 1234, 1236, 1237, 1245, 1247, 1248, 1249, 1250, 1258, 1261, 1271, 1318, 1319, 1337, 1338,
	1339
]);

/** of APPLY_ON, the ones ReceiveStatusChangeNotice's on switch returns for */
const NOTICE_ON_RETURNS = new Set([
	70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 150, 151, 297, 299, 358, 432, 613, 618, 636, 645, 646,
	655, 656, 657, 659, 660, 673, 674, 676, 710, 716, 717, 718, 719, 720, 721, 728, 730, 734, 735, 736, 737, 755, 760,
	779, 822, 823, 825, 826, 849, 856, 857, 859, 863, 864, 872, 895, 1016, 1017, 1018, 1019, 1020, 1021, 1022, 1023,
	1024, 1025, 1038, 1039, 1040, 1041, 1043, 1050, 1055, 1125, 1126, 1139, 1141, 1142, 1148, 1149, 1150, 1152, 1160,
	1161, 1162, 1165, 1166, 1167, 1176, 1184, 1190, 1194, 1196, 1197, 1198, 1199, 1200, 1201, 1205, 1206, 1207, 1208,
	1209, 1210, 1211, 1212, 1213, 1214, 1215, 1216, 1221, 1227, 1228, 1230, 1231, 1232, 1233, 1234, 1236, 1237, 1245,
	1247, 1248, 1249, 1250, 1258, 1261, 1271, 1318, 1319, 1337, 1338, 1339, 1688
]);

/**
 * ReceiveStatusChangeNotice's off switch has a case that goes on for APPLY_ON but these (Providence, Spell Fist,
 * Ray of Protection, Sound of Destruction)...
 */
const NOTICE_OFF_LEFT_OUT = new Set([
	EFST.PROVIDENCE,
	EFST.SPELLFIST,
	EFST.RAY_OF_PROTECTION,
	EFST.SOUND_OF_DESTRUCTION
]);

/** ...and for these too, which ApplyStatusChange's on switch returns for (the monster forms, Abyss Force Weapon) */
const NOTICE_OFF_ALSO = new Set([
	EFST.MONSTER_TRANSFORM,
	EFST.KYOUGAKU,
	EFST.ACTIVE_MONSTER_TRANSFORM,
	EFST.ABYSSFORCEWEAPON
]);

/** CSkillActionMgr::HasEfstAction: the default case of the switches that go on for a status's CEfstAction */
function hasEfstAction(actor, type) {
	return rt.classMethod('CSkillActionMgr', 'GetInstance').call(actor).HasEfstAction(type);
}

/**
 * CGameActor::PlayerStatusChangeSent: whether the packet handler's last line sends AM_STATUS_CHANGE to the player.
 * For a status with no case of its own, ApplyStatusChange's on switch and ReceiveStatusChangeNotice's off switch go
 * on if it has a CEfstAction; their other two switches return.
 *
 * @param {number} type EFST_* id
 * @param {number} on
 * @param {number} notice ZC_MSG_STATE_CHANGE (ReceiveStatusChangeNotice), else ApplyStatusChange
 * @return {boolean}
 */
export function PlayerStatusChangeSent(type, on, notice) {
	let cased;
	if (notice) {
		if (on) {
			return APPLY_ON.has(type) && !NOTICE_ON_RETURNS.has(type);
		}
		cased = NOTICE_OFF_ALSO.has(type) || (APPLY_ON.has(type) && !NOTICE_OFF_LEFT_OUT.has(type));
	} else {
		if (!on) {
			return APPLY_ON.has(type) && !APPLY_OFF_RETURNS.has(type);
		}
		cased = APPLY_ON.has(type);
	}
	// the default of ApplyStatusChange's on switch and ReceiveStatusChangeNotice's off switch: the status's CEfstAction
	return cased || hasEfstAction(this, type);
}
