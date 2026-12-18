/**
 * Renderer/EntityView.js
 *
 * Entity view manager — resolves SPR/ACT asset paths and GR2 3D model paths
 * for body, head, weapon, shield, headgears, garment, palettes, and mounts.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

/**
 * EntityView mixin
 * Adds view property getters/setters (job, sex, head, weapon, shield, headpalette, bodypalette, etc.) to Entity.
 *
 * @mixin EntityView
 * @property {number} job Entity job ID
 * @property {number} sex Entity gender (0: female, 1: male)
 * @property {number} head Entity head style
 * @property {number} weapon Entity weapon ID
 * @property {number} shield Entity shield ID
 * @property {number} accessory Headgear 1 ID
 * @property {number} accessory2 Headgear 2 ID
 * @property {number} accessory3 Headgear 3 ID
 * @property {number} headpalette Head palette index
 * @property {number} bodypalette Body palette index
 * @property {Object} files Asset paths container for sprite/action files
 */

import Client from 'Core/Client.js';
import DB from 'DB/DBManager.js';
import ShadowFactor from 'DB/Monsters/ShadowFactor.js';
import RobeLayer from 'DB/Items/RobeLayer.js';
import { spriteScale } from 'DB/Jobs/JobClassification.js';
import MountTable from 'DB/Jobs/MountTable.js';
import AllMountTable, { getAllRidingJob } from 'DB/Jobs/AllMountTable.js';
import EntityAction from './EntityAction.js';
import PACKETVER from 'Network/PacketVerManager.js';
import JobConst from 'DB/Jobs/JobConst.js';
import GR2ModelRenderer from 'Renderer/GR2/GR2ModelRenderer.js';
import { clientBodyPalette } from 'DB/Jobs/ClientBodyPalette.js';
import MonsterSizeEffect from 'DB/Monsters/MonsterSizeEffect.js';

// Client directory the GR2 3D-mob models resolve against (GR2ModelRenderer fetches from here).
const GR2_MODEL_ROOT = 'data/model/3dmob/';

// Stand-in when a .gr2 model is absent from the GRF: render the Poring sprite instead of nothing
// (job 1002). Consumed only after GR2ModelRenderer.isMissing flags the path (see UpdateBody).
const GR2_FALLBACK_JOB = 1002;
const MOUNTED_SPRITE_JOBS = new Set([...Object.values(MountTable), ...Object.values(AllMountTable)]);

const CLASS_EQUIPMENT_EFFECTS = new Map([
	[JobConst.TAEKWON, 1],
	[JobConst.STAR, 1],
	[JobConst.STAR2, 1],
	[JobConst.TAEKWON_B, 1],
	[JobConst.STAR_B, 1],
	[JobConst.STAR2_B, 1],
	[JobConst.STAR_EMPEROR, 1],
	[JobConst.STAR_EMPEROR_B, 1],
	[JobConst.STAR_EMPEROR2, 1],
	[JobConst.STAR_EMPEROR2_B, 1],
	[JobConst.SKY_EMPEROR, 1],
	[JobConst.SKY_EMPEROR2, 1],
	[JobConst.RANGER2, 0],
	[JobConst.RANGER2_H, 0],
	[JobConst.RANGER2_B, 0],
	[JobConst.WINDHAWK, 0],
	[JobConst.MECHANIC, 0],
	[JobConst.MECHANIC_H, 0],
	[JobConst.MECHANIC_B, 0],
	[JobConst.MEISTER, 0],
	[JobConst.MEISTER_RIDING, 0],
	[JobConst.MEISTER2, 0]
]);

function getClassEquipmentEffectPath(job, sex) {
	if (!CLASS_EQUIPMENT_EFFECTS.has(job)) {
		return null;
	}
	return DB.getWeaponEffectPath(-1, job, sex, CLASS_EQUIPMENT_EFFECTS.get(job));
}

/**
 * Files to display a view
 *
 * @param {optional|string} sprite path
 * @param {optional|string} action path
 * @param {optional|string} palette path
 */
function ViewFiles(spr, act, pal) {
	this.spr = spr || null;
	this.act = act || null;
	this.pal = pal || null;
	this.size = 1.0;
}

/**
 * View structure
 */
function View() {
	this.body = new ViewFiles();
	this.head = new ViewFiles();
	this.weapon = new ViewFiles();
	this.weapon_trail = new ViewFiles();
	this.weapon_effect = new ViewFiles();
	this.shield = new ViewFiles();
	this.accessory = new ViewFiles();
	this.accessory2 = new ViewFiles();
	this.accessory3 = new ViewFiles();
	this.robe = new ViewFiles();
	this.shadow = new ViewFiles('data/sprite/shadow.spr', 'data/sprite/shadow.act');
}

/**
 * If changing sex, all files have to be reload
 * (not used in game but can be used in a next update or in offline mode)
 *
 * @param {number} sex (mal/female)
 */
function UpdateSex(sex) {
	// Not defined yet, no update others
	if (this._sex === -1) {
		this._sex = sex;
		return;
	}

	// Update other elements
	this._sex = sex;
	this.job = this._job; // will update body, body palette, weapon, shield
	this.head = this._head; // will update hair color
	this.accessory = this._accessory;
	this.accessory2 = this._accessory2;
	this.accessory3 = this._accessory3;
	this.robe = this._robe;
}

/**
 * Suppress head and accessory sprites (used for monster/transformation)
 */
function suppressHeadSprites() {
	for (let i = 0, count = HeadParts.length; i < count; ++i) {
		const part = HeadParts[i];
		this.files[part].spr = null;
		this.files[part].act = null;
		if (part === 'head') {
			this.files.head.pal = null;
		}
	}
}

/**
 * Restore head and accessories
 */
function restoreHeadSprites() {
	if (this._head >= 0) {
		UpdateHead.call(this, this._head);
	}
	if (this._headpalette > 0) {
		UpdateHeadPalette.call(this, this._headpalette);
	}
	if (this._accessory > 0) {
		this.accessory = this._accessory;
	}
	if (this._accessory2 > 0) {
		this.accessory2 = this._accessory2;
	}
	if (this._accessory3 > 0) {
		this.accessory3 = this._accessory3;
	}
}

/**
 * Returns true if any transformation (monster or job form) is currently active
 */
function hasTransformation() {
	return !!(this._active_monster_transform || this._monster_transform || this._job_transform);
}

/**
 * Returns the effective display job, considering all active transformations
 */
function getEffectiveJob() {
	return (
		this._active_monster_transform || this._monster_transform || this._job_transform || this.costume || this._job
	);
}

/**
 * List of view parts that should be suppressed when transformed
 */
const HeadParts = ['head', 'accessory', 'accessory2', 'accessory3'];

/**
 * Returns true if head sprites should be suppressed for the current state
 */
function shouldSuppressHead() {
	const job = getEffectiveJob.call(this);
	return hasTransformation.call(this) || DB.isMonster(job) || job === 4356 || job === 4357;
}

/**
 * Refresh head state (suppress or restore based on current conditions)
 */
function refreshHeadState() {
	if (shouldSuppressHead.call(this)) {
		suppressHeadSprites.call(this);
	} else if (!this.costume) {
		restoreHeadSprites.call(this);
	}
}

/**
 * Updating job
 *
 * @param {number} job id
 */
/** CGameActor::madogearType for the Mado armour (EFST_MADOGEAR_TYPE) */
const MADOGEAR_TYPE_ARMOR = 2;

/**
 * CPc::SetSprJob: in the Mado armour the Madogear's shadow is 1.5 (1.12 for the baby's) in place of
 * the lua's ReqshadowFactor
 *
 * @param {number} job the job drawn (the Madogear's)
 * @param {number} madogearType
 * @param {number} size the lua's shadow size
 * @returns {number}
 */
export function madogearShadowSize(job, madogearType, size) {
	if ((madogearType | 0) !== MADOGEAR_TYPE_ARMOR) {
		return size;
	}
	switch (job) {
		case JobConst.MECHANIC2:
		case JobConst.MECHANIC2_H:
		case JobConst.MEISTER2:
			return 1.5;
		case JobConst.MECHANIC2_B:
			return 1.12;
		default:
			return size;
	}
}

/**
 * Replaces the last `from` in a file name (std::string::rfind, as the client renames), case-insensitively.
 *
 * @param {string} name
 * @param {string} from
 * @param {string} to
 * @returns {string}
 */
function replaceLast(name, from, to) {
	const at = name.toLowerCase().lastIndexOf(from.toLowerCase());
	return at === -1 ? name : name.slice(0, at) + to + name.slice(at + from.length);
}

/**
 * CPlayer::LoadEquip and EquipmentResourceMgr::GetBodyPalName: with the Mado armour the Madogear's body and
 * its palette are the armour's, MEISTER_MADOGEAR1 made MEISTER_MADOGEAR2 (the Meister) and 마도기어_ made
 * 마도아머_ (the Mechanic) wherever the name has it (the Mechanic's palette is 미케닉_마도기어_<sex>_<n>)
 *
 * @param {string} path body or body palette path
 * @returns {string} the armour's path, or the same path for any other body
 */
export function madogearArmorPath(path) {
	const cut = path.lastIndexOf('/') + 1;
	let name = path.slice(cut);
	name = replaceLast(name, 'meister_madogear1', 'meister_madogear2');
	name = replaceLast(name, '\xb8\xb6\xb5\xb5\xb1\xe2\xbe\xee_', '\xb8\xb6\xb5\xb5\xbe\xc6\xb8\xd3_');
	return path.slice(0, cut) + name;
}

/**
 * Whether a loaded body is still the one to draw: the effective job's, or the mount's. A Werewolf or
 * Wereraptor on a cash mount draws the Druid's riding body (CPc::LoadEquip swaps in GetRidingJob of the
 * form) while its effective job stays the form.
 *
 * @param {number} job the job the body was loaded for
 * @param {number} effectiveJob getEffectiveJob now
 * @param {number} costume the entity's costume (a mount's look) now
 * @returns {boolean}
 */
export function isBodyToDraw(job, effectiveJob, costume) {
	return job === effectiveJob || (!!costume && job === costume);
}

function UpdateBody(job) {
	let baseJob;
	// Capture sequence number for stale callback detection
	const transformationSeq = this._transformationSeq || 0;

	// job < 0 is a "no body update" sentinel: keep the current body state untouched, including
	// this.gr2. Intentionally not cleared here -- same as the invisible-sprite branch below
	// (job 111/139/45), which also retains this.gr2. Only the "no body at all" path === null
	// branch clears this.gr2, because that path means the entity genuinely has no body sprite.
	if (job < 0) {
		return;
	}

	// The body style (if any) is applied again at the end, for the new job.
	this._bodyStyleJob = null;

	// Check if this is a transformation job (monster or form)
	// If so, don't update _job - it should preserve the original job
	const isTransformation = hasTransformation.call(this);

	// Avoid fuck*ng errors with mounts !
	// Sometimes the server send us the job of the mount sprite instead
	// of the base sprite + effect to have the mount.
	for (baseJob in MountTable) {
		if (MountTable[baseJob] === job) {
			this.costume = job;
			// `for...in` yields string keys; coerce back to Number so
			// downstream `_job` lookups (DB.isX, ===) don't miss.
			job = +baseJob;
			break;
		}
	}

	for (baseJob in AllMountTable) {
		if (AllMountTable[baseJob] === job) {
			this.costume = job;
			job = +baseJob;
			break;
		}
	}

	// Clothes keep the old job in memory
	// and show the costum if used
	// BUT: if this is a transformation, we should NOT update _job
	if (!isTransformation) {
		this._job = job;
	}

	// Update effective job
	this._effectiveJob = getEffectiveJob.call(this);

	if (this.costume) {
		job = this.costume;
	} else if (isTransformation) {
		// a form (Werewolf, Wereraptor, a monster) still on: called with the base job, as getting off a cash mount
		// does (EntityState's all-riding setter), the body is the form's, not the job's
		job = this._effectiveJob;
	}

	// Resize character
	// The client's sprite scale for this job (CSession::GetSkillFactor): 0.75, 0.8 or 0.82 for babies
	this._jobSpriteScale = spriteScale(job);
	// a champion's size multiplies the sprite's distance scale (CRenderObject::DrawSprite: 0 changes nothing)
	this._championSize = MonsterSizeEffect.getSize(job) || 1;
	this.xSize = this.ySize = 5 * this._jobSpriteScale * this._championSize;

	this.files.shadow.size = madogearShadowSize(job, this._madogearType, ShadowFactor.get(job));
	// Don't force the GM/admin sprite when the entity is displaying a monster
	// form (disguise or transformation) - otherwise a GM disguised as a monster
	// shows the headless admin sprite instead of the monster.
	const showAdminSprite = this.isAdmin && !shouldSuppressHead.call(this);
	let path = showAdminSprite ? DB.getAdminPath(this._sex) : DB.getBodyPath(job, this._sex);
	if (path && (this._madogearType | 0) === MADOGEAR_TYPE_ARMOR) {
		path = madogearArmorPath(path);
	}
	const Entity = this.constructor;

	// Define Object type based on its id
	if (this.objecttype === Entity.TYPE_UNKNOWN) {
		let objecttype;
		switch (true) {
			case DB.isPlayer(job):
				objecttype = Entity.TYPE_PC;
				break;

			case DB.isWarp(job):
				objecttype = Entity.TYPE_WARP;
				break;

			case DB.isNPC(job):
				objecttype = Entity.TYPE_NPC;
				break;

			case DB.isMonster(job):
				objecttype = Entity.TYPE_MOB;
				break;

			case DB.isHomunculus(job):
				objecttype = Entity.TYPE_HOM;
				break;

			case DB.isMercenary(job):
				objecttype = Entity.TYPE_MER;
				break;

			case DB.isElem(job):
				objecttype = Entity.TYPE_ELEM;
				break;

			case DB.isAbr(job):
				objecttype = Entity.TYPE_NPC_ABR;
				break;

			case DB.isBionic(job):
				objecttype = Entity.TYPE_NPC_BIONIC;
				break;

			default:
				objecttype = Entity.TYPE_UNKNOWN;
				break;
		}

		// Clean up action frames
		if (objecttype !== this.objecttype) {
			const prevTick = this.animation ? this.animation.tick : 0;
			this.objecttype = objecttype;
			EntityAction.call(this);
			this.animation.tick = prevTick || Date.now();
		}
	}

	// Invisible sprites
	if (job === 111 || job === 139 || job === 45) {
		this.files.body.spr = null;
		this.files.body.act = null;
		return;
	}

	// getBodyPath returned null -> the entity has no body sprite at all (DBManager's
	// "Not visible sprite" list: ANOPHELES 2337, ...). Not a GR2 case -- mirror the
	// invisible branch above and return before the load. Keeps the .gr2 branch below
	// strictly about genuine 3D models (no null.match() fall-through).
	if (path === null) {
		this.gr2 = null;
		this.files.body.spr = null;
		this.files.body.act = null;
		return;
	}

	// GR2 3D body: a supported model is rendered by GR2ModelRenderer through the Entity path
	// (EntityRender attaches an instance on this.gr2) -- record the model path, null the body
	// sprite, return before the load. Unsupported or failed models fall through to a 2D Poring
	// substitute instead (see the inner branch). The supported return also skips the
	// bodypalette/weapon/shield refresh in the load callback below -- intentional: the GR2
	// set is monsters/NPCs with no PC attachments. Revisit if a player-class GR2 model
	// (e.g. a mount) is ever added.
	if (path.match(/\.gr2$/i)) {
		// Re-root the model under GR2_MODEL_ROOT: DB.getBodyPath always returns a directory-qualified
		// path (data/sprite/<...>/name.gr2), so stripping to the basename and re-prefixing is safe.
		const gr2Path = GR2_MODEL_ROOT + path.replace(/^.*\//, '');
		// Enter the 3D path only for the supported roster whose file/decode hasn't failed. Everything
		// else -- an unsupported model (dragon_5, Hugeling90_6, any future .gr2: rejected synchronously
		// by isSupported, no I/O) or a supported model that later 404'd / failed to decode (isMissing) --
		// falls through to the 2D Poring substitute below instead of rendering an invisible actor.
		if (GR2ModelRenderer.isSupported(gr2Path) && !GR2ModelRenderer.isMissing(gr2Path)) {
			// Tripwire: the current GR2 set is monsters/NPCs, so this never fires. If a player-class
			// GR2 (e.g. a mount) is ever added, its weapon/shield/bodypalette refresh would be silently
			// dropped by the early return -- make that loud instead of a hard-to-trace visual gap.
			if (this.objecttype === Entity.TYPE_PC && (this._weapon || this._shield)) {
				console.warn(
					'[GR2] Player-class GR2 body (' +
						path +
						'): weapon/shield/bodypalette refresh is skipped -- see UpdateBody.'
				);
			}
			this.gr2 = gr2Path;
			this.files.body.spr = null;
			this.files.body.act = null;
			return;
		}
		this.gr2 = null;
		path = DB.getBodyPath(GR2_FALLBACK_JOB, this._sex);
	} else {
		this.gr2 = null;
	}

	// Companions (baby carts, baby falcon/warg) pair a sprite with another action file
	const actPath = typeof job === 'string' && path ? DB.getBodyActPath(job, this._sex) || path : path;

	// Loading
	Client.loadFile(actPath + '.act');
	Client.loadFile(
		path + '.spr',
		function () {
			// Check if callback is stale (transformation changed while callback was pending)
			const isStaleCallback = this._transformationSeq && this._transformationSeq > transformationSeq;

			// Get current job considering transformations
			const currentJob = getEffectiveJob.call(this);

			// Only update if callback is valid
			if (!isStaleCallback && isBodyToDraw(job, currentJob, this.costume)) {
				this.files.body.spr = path + '.spr';
				this.files.body.act = actPath + '.act';

				// Apply head suppression/restoration
				// Apply head suppression/restoration
				refreshHeadState.call(this);
			}

			// Update linked attachments (always update these)
			this.bodypalette = this._bodypalette;
			this.weapon = this._weapon;
			this.shield = this._shield;
		}.bind(this),
		null,
		{
			to_rgba: this.objecttype !== Entity.TYPE_PC
		}
	);

	// Refresh costume
	if (PACKETVER.value > 20141022 && this._body > 0) {
		this.body = this._body;
	}
}

/**
 * The job whose body a job's second costume draws (the job itself when it has none)
 *
 * @param {number} baseJob
 * @returns {number}
 */
export function secondCostumeJob(baseJob) {
	let job;
	switch (baseJob) {
		case JobConst.DRAGON_KNIGHT:
		case JobConst.DRAGON_KNIGHT_H:
		case JobConst.DRAGON_KNIGHT_B:
		case JobConst.RUNE_KNIGHT:
		case JobConst.RUNE_KNIGHT_H:
		case JobConst.RUNE_KNIGHT_B:
			job = JobConst.RUNE_KNIGHT_2ND;
			break;
		case JobConst.MEISTER:
		case JobConst.MEISTER_H:
		case JobConst.MEISTER_B:
		case JobConst.MECHANIC:
		case JobConst.MECHANIC_H:
		case JobConst.MECHANIC_B:
			job = JobConst.MECHANIC_2ND;
			break;
		case JobConst.SHADOW_CROSS:
		case JobConst.SHADOW_CROSS_H:
		case JobConst.SHADOW_CROSS_B:
		case JobConst.GUILLOTINE_CROSS:
		case JobConst.GUILLOTINE_CROSS_H:
		case JobConst.GUILLOTINE_CROSS_B:
			job = JobConst.GUILLOTINE_CROSS_2ND;
			break;
		case JobConst.ARCH_MAGE:
		case JobConst.ARCH_MAGE_H:
		case JobConst.ARCH_MAGE_B:
		case JobConst.WARLOCK:
		case JobConst.WARLOCK_H:
		case JobConst.WARLOCK_B:
			job = JobConst.WARLOCK_2ND;
			break;
		case JobConst.CARDINAL:
		case JobConst.CARDINAL_H:
		case JobConst.CARDINAL_B:
		case JobConst.ARCHBISHOP:
		case JobConst.ARCHBISHOP_H:
		case JobConst.ARCHBISHOP_B:
			job = JobConst.ARCH_BISHOP_2ND;
			break;
		case JobConst.WINDHAWK:
		case JobConst.WINDHAWK_H:
		case JobConst.WINDHAWK_B:
		case JobConst.RANGER:
		case JobConst.RANGER_H:
		case JobConst.RANGER_B:
			job = JobConst.RANGER_2ND;
			break;
		case JobConst.IMPERIAL_GUARD:
		case JobConst.IMPERIAL_GUARD_H:
		case JobConst.IMPERIAL_GUARD_B:
		case JobConst.ROYAL_GUARD:
		case JobConst.ROYAL_GUARD_H:
		case JobConst.ROYAL_GUARD_B:
			job = JobConst.ROYAL_GUARD_2ND;
			break;
		case JobConst.BIOLO:
		case JobConst.BIOLO_H:
		case JobConst.BIOLO_B:
		case JobConst.GENETIC:
		case JobConst.GENETIC_H:
		case JobConst.GENETIC_B:
			job = JobConst.GENETIC_2ND;
			break;
		case JobConst.ABYSS_CHASER:
		case JobConst.ABYSS_CHASER_H:
		case JobConst.ABYSS_CHASER_B:
		case JobConst.SHADOW_CHASER:
		case JobConst.SHADOW_CHASER_H:
		case JobConst.SHADOW_CHASER_B:
			job = JobConst.SHADOW_CHASER_2ND;
			break;
		case JobConst.ELEMENTAL_MASTER:
		case JobConst.ELEMENTAL_MASTER_H:
		case JobConst.ELEMENTAL_MASTER_B:
		case JobConst.SORCERER:
		case JobConst.SORCERER_H:
		case JobConst.SORCERER_B:
			job = JobConst.SORCERER_2ND;
			break;
		case JobConst.INQUISITOR:
		case JobConst.INQUISITOR_H:
		case JobConst.INQUISITOR_B:
		case JobConst.SURA:
		case JobConst.SURA_H:
		case JobConst.SURA_B:
			job = JobConst.SURA_2ND;
			break;
		case JobConst.TROUBADOUR:
		case JobConst.TROUBADOUR_H:
		case JobConst.TROUBADOUR_B:
		case JobConst.MINSTREL:
		case JobConst.MINSTREL_H:
		case JobConst.MINSTREL_B:
			job = JobConst.MINSTREL_2ND;
			break;
		case JobConst.TROUVERE:
		case JobConst.TROUVERE_H:
		case JobConst.TROUVERE_B:
		case JobConst.WANDERER:
		case JobConst.WANDERER_H:
		case JobConst.WANDERER_B:
			job = JobConst.WANDERER_2ND;
			break;
	}
	return job || baseJob;
}

/**
 * Get body value
 * @returns {number} body value
 */
function getBodyVal() {
	return secondCostumeJob(this._job);
}

/**
 * Updating BodyStyle
 *
 * @param {number} Body2 id
 */
function UpdateBodyStyle(look) {
	let path;
	let Entity;

	if (look < 0) {
		return;
	}

	setTimeout(
		function () {
			this._body = look;

			// A form or monster transformation draws its own body: the style is for the base job,
			// and UpdateBody applies it again once the transformation ends. Loading it here would
			// put the base body back over the form (UpdateBody ends by setting the style).
			if (hasTransformation.call(this)) {
				return;
			}

			let job = this._job;
			let cashMountCostume = false;
			if (PACKETVER.value <= 20231220) {
				if (look > 0) {
					look = getBodyVal.call(this);
				}
			}

			// a form still on (Werewolf, Wereraptor, a monster) draws no style, as UpdateBody draws it (this runs after
			// it and would put the job's own body back): the form's body, or on a cash mount the form's mount
			if (hasTransformation.call(this)) {
				job = this.costume || this._effectiveJob;
				look = 0;
			} else if (this.costume) {
				const mountValue = this._allRidingState ? AllMountTable[look] : MountTable[look];
				if (
					look > JobConst.COSTUME_SECOND_JOB_START &&
					look < JobConst.COSTUME_SECOND_JOB_END &&
					this._allRidingState
				) {
					// we don't have costume all_riding constants
					job = mountValue;
					cashMountCostume = true;
				} else {
					look = mountValue;
					job = this.costume;
				}
			}

			path = this.isAdmin ? DB.getAdminPath(this._sex) : DB.getBodyPath(job, this._sex, look, cashMountCostume);
			// CPlayer::LoadEquip: the Mado armour's body, as UpdateBody draws it (this runs after it and replaces it)
			if (path && !this.isAdmin && (this._madogearType | 0) === MADOGEAR_TYPE_ARMOR) {
				path = madogearArmorPath(path);
			}

			// The job whose sprite getBodyPath picked, so the palette can be the one made for it: a
			// body style draws the `costume_1` body of `look`, mounted or not, and that body has
			// palettes of its own. Null when the style draws the job's own body, and for an admin,
			// whose body is the admin sprite whatever the style.
			const styled = !this.isAdmin && PACKETVER.value > 20141022 && look > 0 && look !== job && !cashMountCostume;
			this._bodyStyleJob = styled ? look : null;
			Entity = this.constructor;

			// Loading
			Client.loadFile(path + '.act');
			Client.loadFile(
				path + '.spr',
				function () {
					// a transformation that began while the style loaded keeps its own body
					if (hasTransformation.call(this)) {
						return;
					}

					this.files.body.spr = path + '.spr';
					this.files.body.act = path + '.act';

					// Update linked attachments
					this.bodypalette = this._bodypalette;
					this.weapon = this._weapon;
					this.shield = this._shield;
				}.bind(this),
				null,
				{
					to_rgba: this.objecttype !== Entity.TYPE_PC
				}
			);
		}.bind(this),
		50
	);
}

/**
 * The palette of a Werewolf or Wereraptor form (CPc::SetBodyPaletteName, ShapeShiftName): palette/몸/<form>_<n>.pal,
 * without the sex, the form's name numbered for a Karnos (2) or an Alitea (3).
 *
 * @param {number} form the form's job (JobConst.WEREWOLF / WERERAPTOR), if any
 * @param {number} job the rider's own job
 * @param {number} pal the body palette
 * @returns {string|null|undefined} the path, null for the form's own colours, undefined when not in a form
 */
export function shapeShiftPalPath(form, job, pal) {
	const name = form === JobConst.WEREWOLF ? 'WEREWOLF' : form === JobConst.WERERAPTOR ? 'WERERAPTOR' : null;
	if (!name) {
		return undefined;
	}
	if (!(pal > 0)) {
		return null;
	}
	const n = job === JobConst.KARNOS || job === JobConst.KARNOS_B ? '2' : job === JobConst.ALITEA ? '3' : '';
	return 'data/palette/\xb8\xf6/' + name + n + '_' + pal + '.pal';
}

/**
 * Job ids of the halter-lead mounts, the values of AllMountTable.
 */
const AllMountJobs = {};
for (const baseJob in AllMountTable) {
	AllMountJobs[AllMountTable[baseJob]] = true;
}

/**
 * Update body palette
 *
 * @param {number} body palette number
 * @see docs/reference/renderer/body-palette.md
 */
function UpdateBodyPalette(pal) {
	this._bodypalette = pal;
	// CPc::SetBodyPalette: the rider's own job decides first what the value means (GetBodyStyle)
	pal = clientBodyPalette(this._job, pal, this._bodyStyleJob);

	// CPc::SetBodyPaletteName: a Werewolf or Wereraptor, on a cash mount too, is dyed with the form's own
	// palette, before any mount or style is looked at (a monster transformation is not a form)
	if (!this._active_monster_transform && !this._monster_transform) {
		const formPal = shapeShiftPalPath(this._job_transform, this._job, pal);
		if (formPal !== undefined) {
			this.files.body.pal = formPal;
			return;
		}
	}

	// Internal palette
	if (pal <= 0) {
		this.files.body.pal = null;
		return;
	}

	// Wait body to be loaded
	if (this._job === -1) {
		return;
	}

	// The palette has to be the one for the sprite being drawn. A mounted
	// Knight is drawn from the Peco Knight body, and its palettes are its own
	// files, covering the mount's colours too; the Knight's palette on that
	// sprite paints the whole peco magenta. The same holds for every mount and
	// for the wedding, Xmas and summer outfits, which all arrive as `costume`,
	// and for a body style, which draws the `costume_1` body (see UpdateBodyStyle).
	const job = this._bodyStyleJob && !hasTransformation.call(this) ? this._bodyStyleJob : getEffectiveJob.call(this);
	if (!AllMountJobs[job]) {
		const path = DB.getBodyPalPath(job, pal, this._sex);
		// GetBodyPalName: the Mado armour is dyed with the armour's palette, as its body is drawn (UpdateBody)
		this.files.body.pal = path && (this._madogearType | 0) === MADOGEAR_TYPE_ARMOR ? madogearArmorPath(path) : path;
		return;
	}

	// A halter-lead mount has palette files of its own only in the newer
	// archives; the older ones dye it with the rider's palette (the few
	// mount files they ship hold the same colours). The entity may have
	// changed by the time the archive answers: dye it as it is then.
	const own = DB.hasMountPalettes(() => UpdateBodyPalette.call(this, this._bodypalette));
	if (own !== undefined) {
		this.files.body.pal = DB.getBodyPalPath(own ? job : this._job, pal, this._sex);
	}
}

/**
 * Update head
 *
 * @param {number} head index
 */
function UpdateHead(head) {
	if (head < 0) {
		return;
	}

	this._head = head;
	const path = DB.getHeadPath(head, this.job, this._sex, this.isOrcish);

	Client.loadFile(path + '.act');
	Client.loadFile(
		path + '.spr',
		function () {
			// Don't apply the head sprite if it should be suppressed
			if (!shouldSuppressHead.call(this)) {
				this.files.head.spr = path + '.spr';
				this.files.head.act = path + '.act';
				this.files.head.pal = null;
			}
			this.headpalette = this._headpalette;
		}.bind(this)
	);
}

/**
 * Update head palette
 *
 * @param {number} palette id
 */
function UpdateHeadPalette(pal) {
	this._headpalette = pal;

	// Using internal palette stored in sprite
	if (pal <= 0) {
		this.files.head.pal = null;
		return;
	}

	// Wait head to load before
	if (this._head === -1) {
		return;
	}
	this.files.head.pal = DB.getHeadPalPath(this._head, this._headpalette, this.job, this._sex);
}

/**
 * Update Generic function to load hats, weapons and shields
 *
 * @param {string} type - weapon / shield / etc
 * @param {string} method from DB to get path
 * @param {function} callback if fail
 */
function UpdateGeneric(type, func, fallback) {
	return function (val) {
		let path;
		const _this = this;
		let _val = val;
		// A later equipment, job, or sex update must own any asynchronous load callback.
		const requestId = ((this._viewRequestSeq || (this._viewRequestSeq = {}))[type] || 0) + 1;
		this._viewRequestSeq[type] = requestId;
		const requestedJob = this.job;
		const requestedSex = this._sex;
		this['_' + type] = val > 0 ? val : 0;
		const isCurrentRequest = () =>
			_this._viewRequestSeq[type] === requestId && _this.job === requestedJob && _this._sex === requestedSex;
		if (this.files[type]) {
			this.files[type].spr = null;
			this.files[type].act = null;
			this.files[type].pal = null;
		}
		if (type === 'weapon' && this.files.weapon_trail) {
			this.files.weapon_trail.spr = null;
			this.files.weapon_trail.act = null;
		}
		if (type === 'weapon' && this.files.weapon_effect) {
			this.files.weapon_effect.spr = null;
			this.files.weapon_effect.act = null;
		}
		const classEffectPath = type === 'weapon' ? getClassEquipmentEffectPath(requestedJob, requestedSex) : null;
		const loadEquipmentEffect = effectPath => {
			if (!effectPath) {
				return;
			}
			Client.loadFile(effectPath + '.act');
			Client.loadFile(effectPath + '.spr', function () {
				if (isCurrentRequest()) {
					_this.files.weapon_effect.spr = effectPath + '.spr';
					_this.files.weapon_effect.act = effectPath + '.act';
				}
			});
		};
		loadEquipmentEffect(classEffectPath);
		// Set when a weapon look is drawn from its base type's sprite
		let keepLook = false;

		// Nothing to load
		if (!val || val <= 0) {
			this['_' + type] = 0;
			return;
		}

		// Find file path
		switch (type) {
			case 'weapon':
				path = DB[func](val, this.job, this._sex);
				break;
			case 'robe':
				// TB_Layer_Priority.IsHelmRobe: the client loads the robe as an accessory (CPc::SetSprRobe)
				this._robeIsHelm = RobeLayer.isHelmRobe(val);
				path = this._robeIsHelm ? DB.getHatPath(val, this._sex) : DB[func](val, this.job, this._sex);
				break;
			case 'shield':
				path = DB[func](val, this.job, this._sex, MOUNTED_SPRITE_JOBS.has(this.costume));
				break;

			default:
				path = DB[func](val, this._sex);
				break;
		}

		// No path found, remove current files used
		if (!path) {
			// Load weapon sound
			if (type === 'weapon') {
				this.sound.attackFile = DB.getWeaponSound(val);
			}

			return;
		}

		function LoadView(filepath, final) {
			if (type === 'shield') {
				let actReady = false;
				let sprReady = false;
				let settled = false;

				const finishShieldLoad = () => {
					if (settled) {
						return;
					}
					if (actReady && sprReady) {
						settled = true;
						if (isCurrentRequest()) {
							_this._shield = _val;
							_this.files.shield.act = filepath + '.act';
							_this.files.shield.spr = filepath + '.spr';
						}
					}
				};

				const retryGenericShield = () => {
					if (settled) {
						return;
					}
					settled = true;
					if (!final && isCurrentRequest()) {
						const shieldView = DB.getShieldViewID(_val);
						const fallbackPath = DB.getShieldPath(
							shieldView,
							requestedJob,
							requestedSex,
							MOUNTED_SPRITE_JOBS.has(_this.costume)
						);
						if (fallbackPath && fallbackPath !== filepath) {
							LoadView(fallbackPath, true);
						}
					}
				};

				Client.loadFile(
					filepath + '.act',
					() => {
						actReady = true;
						finishShieldLoad();
					},
					retryGenericShield
				);
				Client.loadFile(
					filepath + '.spr',
					() => {
						sprReady = true;
						finishShieldLoad();
					},
					retryGenericShield
				);
				return;
			}

			Client.loadFile(filepath + '.act');
			Client.loadFile(
				filepath + '.spr',
				function () {
					if (!isCurrentRequest()) {
						return;
					}
					// Keep the look itself, so a later job change can draw its sprite
					_this['_' + type] = keepLook ? val : _val;

					// Head accessories should not be applied if they should be suppressed
					const isAccessory = type === 'accessory' || type === 'accessory2' || type === 'accessory3';

					if (!isAccessory || !shouldSuppressHead.call(_this)) {
						_this.files[type].spr = filepath + '.spr';
						_this.files[type].act = filepath + '.act';
					}

					// Load weapon sound
					if (type === 'weapon') {
						_this.attackFile = DB.getWeaponSound(_val);

						// Generic ACT layer 6 weapon glow. Item-specific effect names
						// require the client's ReqWeaponNameByClassNum metadata.
						if (!classEffectPath) {
							loadEquipmentEffect(DB.getWeaponEffectPath(_val, _this.job, _this._sex, 0));
						}

						//Load weapon trail effect
						const trail_file = DB.getWeaponTrail(_val, _this.job, _this._sex);
						if (trail_file) {
							Client.loadFile(trail_file + '.act');
							Client.loadFile(trail_file + '.spr', function () {
								if (!isCurrentRequest()) {
									return;
								}
								_this.files['weapon_trail'].spr = trail_file + '.spr';
								_this.files['weapon_trail'].act = trail_file + '.act';
							});
						}
					}
				},

				// if weapon isn't loaded, try to load the default sprite for the weapon type
				function () {
					if (!isCurrentRequest()) {
						return;
					}
					if (fallback && !final) {
						_val = DB[fallback](val);
						filepath = DB[func](_val, _this.job, _this._sex);
						// An expansion look (Main Gauche 31, Mace 62, ...) is drawn from a sprite
						// named after it, which only some jobs have: the Druid line has just the
						// base-type sprites (kRO data.grf: druid_*_dagger, axe, two-handed axe,
						// club). Draw the base weapon type for them instead of nothing.
						if (type === 'weapon' && filepath === path) {
							_val = DB.getWeaponType(val, true);
							filepath = DB[func](_val, _this.job, _this._sex);
							keepLook = true;
						}
						if (filepath) {
							LoadView(filepath, true);
						}
					} else if (type === 'robe' && !final && !_this._robeIsHelm) {
						const fallbackPath = DB.getRobePathNoSex(val, _this.job, _this._sex);
						if (fallbackPath) {
							Client.loadFile(fallbackPath + '.spr', function () {
								_this['_' + type] = _val;
								if (!shouldSuppressHead.call(_this)) {
									_this.files[type].spr = fallbackPath + '.spr';
									_this.files[type].act = filepath + '.act';
								}
							});
						}
					}
				},
				// The generic just used : weapon, shield, accessory.
				// This sprites don't use external palettes, so compile it now to rgba.
				{ to_rgba: true }
			);
		}

		// Start loading view
		LoadView(path);
	};
}

/**
 * Unified transformation handler - Optimized (Shared across entities)
 */
function onTransformationChange() {
	this._transformationSeq++;

	// A form taken or dropped on a cash mount changes the mount: the forms ride the Druid's
	if (this._allRidingState && AllMountJobs[this.costume]) {
		this.costume = getAllRidingJob(this._job, this._job_transform) || this.costume;
	}

	// Cache effective job
	const oldEffectiveJob = this._effectiveJob;
	this._effectiveJob = getEffectiveJob.call(this);

	// Only trigger UpdateBody if job actually changed
	if (this._effectiveJob && (this._effectiveJob !== oldEffectiveJob || !this.files.body.spr)) {
		UpdateBody.call(this, this._effectiveJob);
	}

	// Immediate suppression/restoration for UI responsiveness
	refreshHeadState.call(this);
}

/**
 * Hooking, export
 */
export default function Init() {
	this.files = new View();

	Object.defineProperty(this, 'sex', {
		get: function () {
			return this._sex;
		},
		set: UpdateSex
	});

	Object.defineProperty(this, 'job', {
		get: function () {
			return this._effectiveJob;
		},
		set: UpdateBody
	});

	this._body = this._job;
	Object.defineProperty(this, 'body', {
		get: function () {
			return this._body;
		},
		set: UpdateBodyStyle
	});

	Object.defineProperty(this, 'bodypalette', {
		get: function () {
			return this._bodypalette;
		},
		set: UpdateBodyPalette
	});

	Object.defineProperty(this, 'head', {
		get: function () {
			return this._head;
		},
		set: UpdateHead
	});

	Object.defineProperty(this, 'headpalette', {
		get: function () {
			return this._headpalette;
		},
		set: UpdateHeadPalette
	});

	Object.defineProperty(this, 'weapon', {
		get: function () {
			return this._weapon;
		},
		set: UpdateGeneric('weapon', 'getWeaponPath', 'getWeaponViewID')
	});

	Object.defineProperty(this, 'shield', {
		get: function () {
			return this._shield;
		},
		set: UpdateGeneric('shield', 'getShieldPath')
	});

	Object.defineProperty(this, 'accessory', {
		get: function () {
			return this._accessory;
		},
		set: UpdateGeneric('accessory', 'getHatPath')
	});

	Object.defineProperty(this, 'accessory2', {
		get: function () {
			return this._accessory2;
		},
		set: UpdateGeneric('accessory2', 'getHatPath')
	});

	Object.defineProperty(this, 'accessory3', {
		get: function () {
			return this._accessory3;
		},
		set: UpdateGeneric('accessory3', 'getHatPath')
	});

	Object.defineProperty(this, 'robe', {
		get: function () {
			return this._robe;
		},
		set: UpdateGeneric('robe', 'getRobePath')
	});

	// Initialize transformation properties
	this._monster_transform = null;
	this._active_monster_transform = null;
	this._job_transform = null;
	this._transformationSeq = 0;
	this._effectiveJob = this._job;

	const _this = this;

	// Transformation properties - consolidated setter logic
	function createTransformationProperty(name) {
		Object.defineProperty(_this, name, {
			get: function () {
				return _this['_' + name] || null;
			},
			set: function (value) {
				const oldValue = _this['_' + name];
				if (value !== oldValue) {
					_this['_' + name] = value;
					onTransformationChange.call(_this);
				}
			}
		});
	}

	createTransformationProperty('monster_transform');
	createTransformationProperty('active_monster_transform');
	createTransformationProperty('job_transform');
}
