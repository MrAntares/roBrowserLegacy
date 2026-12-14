/**
 * Renderer/Effects/Skill/SkillActionClasses.js
 *
 * The client's CSkillAction classes, written by hand one module per client source (SkillAction<Family>.js), and
 * SkillActionRegistrar's map of skill id -> class, in the shape the converted port (tests/reference/gen/SkillActionHandlers.gen.js)
 * gives SkillActions.js:
 * - SKILL_ACTION_REGISTRY: skill id -> class name;
 * - SkillActionMethods: class name -> the methods the class itself overrides (its prototype's own, a plain object);
 * - SKILL_ACTION_BASES: class name -> its bases (SkillActionCommon's class tree), first base first.
 * Composed as SkillActions.js's classMethods does (or SkillActionCommon's resolveActionMethods), a class has a
 * method only if it or one of its bases (other than CSkillAction, whose defaults do nothing) overrides it, as with
 * the converted port. SKILL_ACTION_CLASSES has the classes themselves (each extends CSkillAction).
 * CSkillAction_Direction, CSkillAction_DamageWereRaptorForm's second base (C++ multiple inheritance), has no entry:
 * its two methods are the wereraptor class's own (SkillActionAlitea.js).
 */

import { baseClassesOf } from './SkillActionCommon.js';
import * as Alitea from './SkillActionAlitea.js';
import * as Druid from './SkillActionDruid.js';
import * as FourthJobs from './SkillActionFourthJobs.js';
import * as Heroes from './SkillActionHeroes.js';
import * as ImperialGuard from './SkillActionImperialGuard.js';
import * as Karnos from './SkillActionKarnos.js';
import * as Meister from './SkillActionMeister.js';
import * as Monsters from './SkillActionMonsters.js';
import * as NightWatch from './SkillActionNightWatch.js';
import * as ShinkiroShiranui from './SkillActionShinkiroShiranui.js';
import * as SkyEmperor from './SkillActionSkyEmperor.js';
import * as SoulAscetic from './SkillActionSoulAscetic.js';
import * as SpiritHandler from './SkillActionSpiritHandler.js';
import * as Troubadour from './SkillActionTroubadour.js';
import * as WindHawk from './SkillActionWindHawk.js';

/**
 * the modules: one per client source (SkillAction<Family>.cpp), SkillInfo.cpp's classes in three (FourthJobs,
 * Heroes, Monsters); Alitea's has the bases the Druid's and Karnos' classes extend
 */
const FAMILIES = [
	Alitea,
	Druid,
	FourthJobs,
	Heroes,
	ImperialGuard,
	Karnos,
	Meister,
	Monsters,
	NightWatch,
	ShinkiroShiranui,
	SkyEmperor,
	SoulAscetic,
	SpiritHandler,
	Troubadour,
	WindHawk
];

/** class name -> class */
export const SKILL_ACTION_CLASSES = Object.assign({}, ...FAMILIES.map(family => family.classes));

/** SkillActionRegistrar: skill id -> class name */
export const SKILL_ACTION_REGISTRY = Object.assign({}, ...FAMILIES.map(family => family.registry));

/** the methods a class's own prototype defines (its overrides), as a plain object */
export function ownMethodsOf(cls) {
	const prototype = cls.prototype;
	const methods = {};
	for (const name of Object.getOwnPropertyNames(prototype)) {
		if (name !== 'constructor' && typeof prototype[name] === 'function') {
			methods[name] = prototype[name];
		}
	}
	return methods;
}

/** class name -> its own methods */
export const SkillActionMethods = Object.fromEntries(
	Object.entries(SKILL_ACTION_CLASSES).map(([name, cls]) => [name, ownMethodsOf(cls)])
);

/** class name -> its bases */
export const SKILL_ACTION_BASES = Object.fromEntries(
	Object.keys(SKILL_ACTION_CLASSES).map(name => [name, baseClassesOf(name)])
);
