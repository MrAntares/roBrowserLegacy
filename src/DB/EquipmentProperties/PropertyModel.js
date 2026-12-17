/**
 * DB/EquipmentProperties/PropertyModel.js
 *
 * The property model of Ragexe's EquipmentProperties::CEquipmentPropertiesMgr
 * (ClientMessenger.cpp): definitions built from EquipmentPropertiesOrder, the
 * property values an item script adds, how they add up and how each becomes
 * the "number#description" lines of the equipment attributes window.
 *
 * No DOM and no Lua here, so it can be tested on its own.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

/** Accumulation modes (EquipmentPropertiesMgr.h, Lua Operation) */
export const MODE = Object.freeze({ SUM: 0, ONE: 1, MAX: 2, SUM_INDEX_AND_VALUE: 3, NONNEGATIVE_MAX: 4 });

/** valOpt keys (Lua ValueOption) */
const OPT = Object.freeze({ MIN: 0, MAX: 1, DIV: 2, FLOAT: 3 });

/** ApplyProperty's "no value" marker */
export const NO_VALUE = 0x7fffffff;

/** The random option that also counts as a resistance to the Neutral one */
const RANDOM_OPTION_ALL_BUT_NOTHING = 35;
const RANDOM_OPTION_NOTHING = 25;

/**
 * Lua tables come out as objects keyed by strings: the values of an array part
 * in key order
 */
export function luaArray(table) {
	if (!table || typeof table !== 'object') {
		return [];
	}
	return Object.keys(table)
		.map(Number)
		.filter(Number.isFinite)
		.sort((a, b) => a - b)
		.map(key => table[key]);
}

/** The only {key = value} pair of a Lua table, or null */
function onlyPair(table) {
	const keys = table && typeof table === 'object' ? Object.keys(table) : [];
	return keys.length === 1 ? [Number(keys[0]), table[keys[0]]] : null;
}

/** String.replace of every occurrence, without regular expressions */
function replaceAll(text, from, to) {
	return text.split(from).join(to);
}

/**
 * LoadEquipmentPropertiesOrder: one definition per entry, and the text keys
 * ("AddExtParam arg1:0 arg2:103") the property functions are looked up by
 *
 * @param {object} order - EquipmentPropertiesOrder
 * @return {{byName: Map<string, object>, byRandomOption: Map<number, object>, list: object[]}}
 */
export function buildDefinitions(order) {
	const byName = new Map();
	const byRandomOption = new Map();
	const list = [];

	const groups = Object.keys(order || {})
		.map(Number)
		.sort((a, b) => a - b);
	for (const group of groups) {
		const entries = order[group] && order[group].order;
		const ids = Object.keys(entries || {})
			.map(Number)
			.sort((a, b) => a - b);
		for (const id of ids) {
			const entry = entries[id];
			const val = onlyPair(entry.val);
			const functions = luaArray(entry.func).map(String);
			if (!val || !functions.length || typeof entry.name !== 'string') {
				continue;
			}

			// {val} -> {0}, {sep} -> {1}, {sym} -> {2} with a separator, else {1};
			// without {val}, {sym} -> {0}
			let formatText = entry.name;
			if (formatText.includes('{val}')) {
				const hasSeparator = formatText.includes('{sep}');
				formatText = replaceAll(formatText, '{val}', '{0}');
				formatText = replaceAll(formatText, '{sep}', '{1}');
				formatText = replaceAll(formatText, '{sym}', hasSeparator ? '{2}' : '{1}');
			} else {
				formatText = replaceAll(formatText, '{sym}', '{0}');
			}

			const separator = onlyPair(entry.sep);
			const formatOptions = {};
			for (const key of Object.keys(entry.valOpt || {})) {
				formatOptions[Number(key)] = Math.trunc(Number(entry.valOpt[key]));
			}

			const definition = {
				group,
				id,
				formatText,
				functions,
				functionMode: val[0],
				mode: Math.trunc(Number(val[1])),
				signLabels: luaArray(entry.sym).map(String),
				separatorMode: separator ? separator[0] : 0,
				separator: separator ? String(separator[1]) : '',
				formatOptions,
				uniqueGroup: typeof entry.uniq1 === 'string' ? entry.uniq1 : ''
			};
			list.push(definition);

			// the cond pairs in ascending argument order
			const cond = Object.keys(entry.cond || {})
				.map(Number)
				.sort((a, b) => a - b)
				.map(arg => ` arg${arg}:${Math.trunc(Number(entry.cond[arg]))}`)
				.join('');
			for (const name of functions) {
				byName.set(name + cond, definition);
			}
			if (entry.rndOpt !== undefined && entry.rndOpt !== null) {
				byRandomOption.set(Math.trunc(Number(entry.rndOpt)), definition);
			}
		}
	}
	return { byName, byRandomOption, list };
}

/**
 * A store: properties by definition (map<group, map<id, property>> in the
 * client; sorted when described)
 */
export function createStore() {
	return new Map();
}

/** A valueless property, a 1-D value or 2-D {index: value} */
function valueless(definition) {
	return { definition, shape: 0 };
}
function oneDimensional(definition, value, key = -1) {
	return { definition, shape: 1, value, keys: key !== -1 ? [key] : [] };
}
function twoDimensional(definition, index, value) {
	return { definition, shape: 2, values: new Map([[index, value]]) };
}

function clone(property) {
	if (property.shape === 2) {
		return { ...property, values: new Map(property.values) };
	}
	if (property.shape === 1) {
		return { ...property, keys: property.keys.slice() };
	}
	return { ...property };
}

/** Accumulate (CM:154-156, 5657-5693, 200-247) */
function accumulate(target, source) {
	if (target.shape !== source.shape) {
		return; // the dynamic_cast fails: the new one is dropped
	}
	const mode = target.definition.mode;
	if (target.shape === 1) {
		const s = source.value;
		switch (mode) {
			case MODE.SUM:
				target.value += s;
				break;
			case MODE.ONE:
				target.value += 1;
				break;
			case MODE.MAX:
				target.value = Math.max(target.value, s);
				break;
			case MODE.NONNEGATIVE_MAX:
				target.value = s < 0 ? 0 : Math.max(target.value, s);
				break;
		}
		return;
	}
	if (target.shape === 2) {
		for (const [index, s] of source.values) {
			const v = target.values.get(index) || 0;
			switch (mode) {
				case MODE.SUM:
					target.values.set(index, v + s);
					break;
				case MODE.ONE:
					target.values.set(index, v + 1);
					break;
				case MODE.MAX:
					target.values.set(index, Math.max(v, s));
					break;
				case MODE.NONNEGATIVE_MAX:
					target.values.set(index, s < 0 ? 0 : Math.max(v, s));
					break;
				case MODE.SUM_INDEX_AND_VALUE:
					// HP/SP drain: the chance and the percentage both add up
					if (target.values.size === 1) {
						const [[j, w]] = target.values;
						target.values = new Map([[index + j, w + s]]);
					}
					break;
			}
		}
	}
}

/** store += property */
export function addToStore(store, property) {
	const current = store.get(property.definition);
	if (current) {
		accumulate(current, property);
	} else {
		store.set(property.definition, clone(property));
	}
}

/** store += other store */
export function mergeStore(store, other) {
	for (const property of other.values()) {
		addToStore(store, property);
	}
}

/** Properties in (group, id) order */
export function sortedProperties(store) {
	return [...store.values()].sort(
		(a, b) => a.definition.group - b.definition.group || a.definition.id - b.definition.id
	);
}

/**
 * CEquipment::AddProperty: what one call of a property function adds
 *
 * @param {Map} definitions - text key -> definition
 * @param {Map} store
 * @param {string} text - "AddExtParam arg1:0 arg2:103"
 * @param {string} name - the Lua function called
 * @param {number} index - -1 for a 1-D property
 * @param {number} value - NO_VALUE when the function takes none
 * @param {number} key - -1 for none
 */
export function addProperty(definitions, store, text, name, index, value, key) {
	const definition = definitions.get(text);
	if (!definition) {
		return;
	}
	const sign = name === definition.functions[0] ? 1 : -1;

	if (value === NO_VALUE) {
		if (index === -1 && definition.mode === MODE.ONE && definition.functionMode === 0) {
			addToStore(store, valueless(definition));
		}
		return;
	}
	if (index === -1) {
		addToStore(
			store,
			definition.mode === MODE.ONE ? valueless(definition) : oneDimensional(definition, value * sign, key)
		);
		return;
	}
	addToStore(store, twoDimensional(definition, index, value * sign));
}

/**
 * A random option of an equipped item (CEquipmentWearable constructor): its
 * value times the display divisor, so it shows as its raw number
 *
 * @param {Map} randomOptions - option id -> definition
 * @param {Map} store
 * @param {{id: number, value: number, parameter: number}} option
 */
export function addRandomOption(randomOptions, store, option) {
	const definition = randomOptions.get(option.id);
	if (!definition || definition.functions[0] === 'SetWeaponAttr') {
		return;
	}
	const multiplier = definition.formatOptions[OPT.DIV] ?? 1;
	if (definition.separatorMode !== 0) {
		addToStore(store, twoDimensional(definition, option.parameter, option.value * multiplier));
	} else if (definition.mode === MODE.ONE) {
		addToStore(store, valueless(definition));
	} else {
		addToStore(store, oneDimensional(definition, option.value * multiplier));
		if (option.id === RANDOM_OPTION_ALL_BUT_NOTHING) {
			const nothing = randomOptions.get(RANDOM_OPTION_NOTHING);
			if (nothing) {
				addToStore(store, oneDimensional(nothing, -option.value));
			}
		}
	}
}

/**
 * RemoveDuplicateNames: the first property of each unique group in (group, id)
 * order stays, the later ones go
 */
export function removeDuplicateNames(store) {
	const seen = new Set();
	for (const property of sortedProperties(store)) {
		const name = property.definition.uniqueGroup;
		if (!name) {
			continue;
		}
		if (seen.has(name)) {
			store.delete(property.definition);
		} else {
			seen.add(name);
		}
	}
}

/** fmt::format with positional {0} {1} {2} */
export function format(text, ...args) {
	return text.replace(/\{(\d)\}/g, (match, n) => (Number(n) < args.length ? String(args[Number(n)]) : match));
}

/**
 * The number of a value (CM:1036-1064): clamped, divided, floored to the
 * decimals; null when it rounds to 0
 *
 * @return {?{number: string, labelIndex: number}}
 */
export function formatNumber(definition, value, { detailed = false, negative = false } = {}) {
	const options = definition.formatOptions;
	let v = value;
	if (!detailed) {
		if (options[OPT.MIN] !== undefined) {
			v = Math.max(v, options[OPT.MIN]);
		}
		if (options[OPT.MAX] !== undefined) {
			v = Math.min(v, options[OPT.MAX]);
		}
	}
	let r = v;
	if (options[OPT.DIV] !== undefined) {
		r = r / options[OPT.DIV];
	}
	const decimals = options[OPT.FLOAT] ?? 0;
	const sign = r < 0 && definition.signLabels.length === 2 ? -1 : 1;
	const scale = Math.pow(10, decimals);
	const rounded = Math.floor(r * scale) / scale;
	if (rounded === 0) {
		return null;
	}
	const nonPositive = rounded > 0 ? 0 : 1;
	return {
		number: (sign * rounded).toFixed(decimals),
		labelIndex: negative ? 1 - nonPositive : nonPositive
	};
}

/**
 * The text of a property, its lines joined by "\n" (CM:1026-1220)
 *
 * @param {object} property
 * @param {{skillName: function(number): string, skillGroups: Map<number, number[]>, addDamageSkills: Map<number, number>}} names
 * @param {{detailed?: boolean, negative?: boolean}} [options]
 * @return {string}
 */
export function describe(property, names, { detailed = false, negative = false } = {}) {
	const definition = property.definition;
	const labels = definition.signLabels;

	if (property.shape === 0) {
		if (labels.length === 0) {
			return definition.formatText;
		}
		return labels.length === 2 ? format(definition.formatText, labels[negative ? 1 : 0]) : '';
	}

	if (property.shape === 1) {
		if (property.value === 0) {
			return '';
		}
		const result = formatNumber(definition, property.value, { detailed, negative });
		if (!result) {
			return '';
		}
		if (labels.length === 0) {
			return format(definition.formatText, result.number);
		}
		if (labels.length !== 2) {
			return '';
		}
		return (
			(result.labelIndex === 1 ? '{~}' : '') +
			format(definition.formatText, result.number, labels[result.labelIndex])
		);
	}

	const lines = [];
	const indexes = [...property.values.keys()].sort((a, b) => b - a);
	for (const index of indexes) {
		const argument = separatorArgument(definition.separator, index, names);
		if (argument === null) {
			return ''; // an unknown separator or skill group fails the whole text
		}
		if (argument === undefined) {
			continue;
		}
		const result = formatNumber(definition, property.values.get(index), { detailed, negative });
		if (!result) {
			continue;
		}
		if (labels.length === 0) {
			lines.push(format(definition.formatText, result.number, argument));
		} else {
			lines.push(
				(result.labelIndex === 1 ? '{~}' : '') +
					format(definition.formatText, result.number, argument, labels[result.labelIndex])
			);
		}
	}
	return lines.join('\n');
}

/** The {sep} text of one 2-D entry: undefined skips it, null fails the whole text */
function separatorArgument(separator, index, names) {
	switch (separator) {
		case 'GetNumber':
			return String(index);
		case 'GetSkillName':
			return names.skillName(index) || undefined;
		case 'GetSkillGroup': {
			if (index === 0) {
				return '';
			}
			const skills = names.skillGroups.get(index);
			if (!skills) {
				return null;
			}
			return skills.map(id => names.skillName(id)).join(', ') + ' ';
		}
		case 'GetAddDamageSkillName': {
			const skill = names.addDamageSkills.has(index) ? names.addDamageSkills.get(index) : index;
			return (skill !== 0 && names.skillName(skill)) || undefined;
		}
		default:
			return null;
	}
}

/**
 * GetDescriptions: the lines of a tab (0 = all), in (group, id) order
 */
export function describeStore(store, tab, names) {
	const lines = [];
	for (const property of sortedProperties(store)) {
		if (tab !== 0 && property.definition.group !== tab) {
			continue;
		}
		for (const line of describe(property, names).split('\n')) {
			if (line) {
				lines.push(line);
			}
		}
	}
	return lines;
}
