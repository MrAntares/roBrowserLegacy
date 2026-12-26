/**
 * UI/ThemeManager.js (v6.9.13 — 60 FPS Modular Constructable-Stylesheet Edition)
 *
 * Self-contained UI Theme switcher between:
 *  - 'lightblue' : Default Light-Blue & White frosted theme (touches 0 Shadow DOMs)
 *  - 'minimal'   : Simplified Minimal SVG (Zero GPU filter passes, zero blurred halos,
 *                  per-component surgical CSS routing via shared CSSStyleSheet)
 */

import MinimalSvgThemeCSS from 'UI/MinimalSvgTheme.css?raw';

const STORAGE_KEY = 'ro_ui_theme';
const LIGHTDOM_STYLE_ID = 'ro-theme-minimal-lightdom';
const CONTAINER_ID = 'ro-tm-root';

const LIGHTDOM_MINIMAL_CSS = `
body.ro-theme-minimal #error {
	background: rgba(6, 12, 22, 0.88) !important;
	border: 1px solid rgba(255, 255, 255, 0.28) !important;
	color: #ffffff !important;
	box-shadow: none !important;
}
body.ro-theme-minimal #error h1,
body.ro-theme-minimal #error h2 {
	color: #7dd3fc !important;
}
body.ro-theme-minimal #error p,
body.ro-theme-minimal #error .trace {
	background: rgba(255, 255, 255, 0.06) !important;
	border-color: rgba(255, 255, 255, 0.22) !important;
	color: #ffffff !important;
}
body.ro-theme-minimal #lvlup_base,
body.ro-theme-minimal #lvlup_job,
body.ro-theme-minimal .lvl-btn {
	background: transparent !important;
	background-image: none !important;
	border: 1px solid rgba(56, 189, 248, 0.72) !important;
	color: #ffffff !important;
	text-shadow: 1px 1px 0 #000000 !important;
	box-shadow: none !important;
}
body.ro-theme-minimal #lvlup_job::after {
	color: #ffffff !important;
	text-shadow: 1px 1px 0 #000000 !important;
}
body.ro-theme-minimal .shortcut-tooltip {
	background: rgba(6, 12, 22, 0.88) !important;
	border: 1px solid rgba(255, 255, 255, 0.24) !important;
	color: #ffffff !important;
	box-shadow: none !important;
}
`;

const THEMES = {
	LIGHT_BLUE: 'lightblue',
	MINIMAL_SVG: 'minimal'
};

const VALID_THEMES = new Set([THEMES.LIGHT_BLUE, THEMES.MINIMAL_SVG]);

const HUD_TINY_IDS = new Set([
	'CashShopIcon',
	'RodexIcon',
	'PCGoldTimer',
	'FPS',
	'StatusIcons',
	'ItemObtain',
	'QuestWindow',
	'Announce',
	'MapName',
	'EntityRoom',
	'EntitySignboard',
	'SkillTargetSelection'
]);

const TIER3_BMP_IDS = new Set([
	'Refine',
	'Enchant',
	'EnchantGrade',
	'ItemReform',
	'LaphineSys',
	'LaphineUpg',
	'Mail',
	'ReadMail',
	'HomunInformations',
	'MercenaryInformations',
	'CheckAttendance',
	'PrivateAirship',
	'SwitchEquip'
]);

const SUBSHELL_IDS = new Set([
	'WinLogin',
	'WinLoginV2',
	'WinLoginV3',
	'CharSelect',
	'CharSelectV2',
	'CharSelectV3',
	'CharSelectV4',
	'CharCreate',
	'CharCreatev2',
	'CharCreatev3',
	'CharCreatev4',
	'Intro',
	'ContextMenu',
	'NpcStore',
	'Vending',
	'Rodex',
	'ReadRodex',
	'WriteRodex',
	'ItemInfo',
	'ItemCompare'
]);

let _buckets = null;
const _sheetCache = new Map();
const _cssTextCache = new Map();

function ensureBuckets() {
	if (_buckets) return _buckets;
	_buckets = Object.create(null);
	const parts = MinimalSvgThemeCSS.split(/\/\*\s*@BUCKET:([A-Za-z0-9_]+)\s*\*\//);
	for (let i = 1; i < parts.length; i += 2) {
		_buckets[parts[i]] = (parts[i + 1] || '').trim();
	}
	return _buckets;
}

function resolveBucketKeys(hostId) {
	const id = String(hostId || '');
	if (id === 'MobileUI') return ['BASE', 'MobileUI'];
	if (id.startsWith('BasicInfo')) return ['BASE', 'BasicInfo'];
	if (id === 'ChatBox') return ['BASE', 'ChatBox'];
	if (id === 'MiniMap' || id === 'MiniMapV2') return ['BASE', 'MiniMap'];
	if (id === 'ShortCut') return ['BASE', 'ShortCut'];
	if (HUD_TINY_IDS.has(id) || id.startsWith('PartyMemberExternal')) return ['BASE', 'HUD_TINY'];
	if (TIER3_BMP_IDS.has(id)) return ['BASE', 'TIER3_BMP'];

	const keys = ['BASE', 'TIER2_GENERIC'];
	if (SUBSHELL_IDS.has(id)) keys.push('SUBSHELL_OVERRIDES');
	if (id === 'SkillListV2') keys.push('SkillListV2');
	else if (id === 'PincodeWindow') keys.push('PincodeWindow');
	else if (id === 'GuildCompanion') keys.push('GuildCompanion');
	else if (id === 'WorldMap') keys.push('WorldMap');
	else if (id === 'CashShop') keys.push('CashShop');
	return keys;
}

function getCssForKeys(keys) {
	const cacheKey = keys.join('+');
	let txt = _cssTextCache.get(cacheKey);
	if (txt !== undefined) return txt;
	const b = ensureBuckets();
	const chunks = [];
	for (let i = 0; i < keys.length; i++) {
		if (b[keys[i]]) chunks.push(b[keys[i]]);
	}
	txt = chunks.join('\n');
	_cssTextCache.set(cacheKey, txt);
	return txt;
}

const _supportsAdopted =
	typeof CSSStyleSheet !== 'undefined' &&
	typeof CSSStyleSheet.prototype.replaceSync === 'function';

function getSharedSheet(keys) {
	if (!_supportsAdopted) return null;
	const cacheKey = keys.join('+');
	let sheet = _sheetCache.get(cacheKey);
	if (sheet) return sheet;
	try {
		sheet = new CSSStyleSheet();
		sheet.replaceSync(getCssForKeys(keys));
		sheet.__roMinimalTheme = true;
		_sheetCache.set(cacheKey, sheet);
		return sheet;
	} catch (_e) {
		return null;
	}
}

function readInitialTheme() {
	try {
		const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
		if (raw && VALID_THEMES.has(raw)) {
			return raw;
		}
	} catch (_e) {}
	return THEMES.LIGHT_BLUE;
}

let _currentTheme = readInitialTheme();
let _bodyObserver = null;

function syncDocumentClasses() {
	try {
		const isMin = _currentTheme === THEMES.MINIMAL_SVG;
		if (typeof document !== 'undefined') {
			if (document.documentElement) {
				document.documentElement.dataset.roTheme = _currentTheme;
				document.documentElement.classList.toggle('ro-theme-minimal', isMin);
			}
			if (document.body) {
				document.body.classList.toggle('ro-theme-minimal', isMin);
			}
			let lightStyle = document.getElementById(LIGHTDOM_STYLE_ID);
			if (isMin) {
				if (!lightStyle && document.head) {
					lightStyle = document.createElement('style');
					lightStyle.id = LIGHTDOM_STYLE_ID;
					lightStyle.textContent = LIGHTDOM_MINIMAL_CSS;
					document.head.appendChild(lightStyle);
				}
			} else if (lightStyle) {
				lightStyle.remove();
			}
		}
	} catch (_e) {}
}

function applyToHostElement(el) {
	if (!el || !el.shadowRoot) return;
	const shadow = el.shadowRoot;
	const isMin = _currentTheme === THEMES.MINIMAL_SVG;
	const container = shadow.querySelector('.ui-component-root');

	try {
		if (el.classList) {
			el.classList.toggle('ro-theme-minimal', isMin);
		}
		if (container) {
			container.classList.toggle('ro-theme-minimal', isMin);
			if (isMin) {
				if (!container.id) container.id = CONTAINER_ID;
			} else if (container.id === CONTAINER_ID) {
				container.removeAttribute('id');
			}
		}

		const canAdopt = _supportsAdopted && Array.isArray(shadow.adoptedStyleSheets);
		if (isMin) {
			const keys = resolveBucketKeys(el.id);
			const sheet = canAdopt ? getSharedSheet(keys) : null;
			if (sheet) {
				const existing = shadow.adoptedStyleSheets;
				if (!existing.includes(sheet)) {
					const cleaned = existing.filter(s => !s.__roMinimalTheme);
					cleaned.push(sheet);
					shadow.adoptedStyleSheets = cleaned;
				}
				const oldStyle = shadow.querySelector('style[data-ro-theme]');
				if (oldStyle) oldStyle.remove();
			} else {
				let styleEl = shadow.querySelector('style[data-ro-theme]');
				if (!styleEl) {
					styleEl = document.createElement('style');
					styleEl.setAttribute('data-ro-theme', 'override');
					if (container && container.parentNode === shadow) {
						shadow.insertBefore(styleEl, container);
					} else {
						shadow.appendChild(styleEl);
					}
				}
				const css = getCssForKeys(keys);
				if (styleEl.textContent !== css) {
					styleEl.textContent = css;
				}
			}
		} else {
			if (canAdopt && shadow.adoptedStyleSheets.some(s => s.__roMinimalTheme)) {
				shadow.adoptedStyleSheets = shadow.adoptedStyleSheets.filter(s => !s.__roMinimalTheme);
			}
			const styleEl = shadow.querySelector('style[data-ro-theme]');
			if (styleEl) {
				styleEl.textContent = '';
			}
		}

		// Recursively style any nested shadow hosts (e.g. SwitchEquip inside EquipmentV4)
		if (container) {
			const nested = container.querySelectorAll('div');
			for (let i = 0; i < nested.length; i++) {
				if (nested[i].shadowRoot) {
					applyToHostElement(nested[i]);
				}
			}
			if (
				isMin &&
				el.id &&
				el.id.startsWith('Equipment') &&
				!container.__roNestedObserver &&
				typeof MutationObserver !== 'undefined'
			) {
				const obs = new MutationObserver(() => {
					if (_currentTheme !== THEMES.MINIMAL_SVG) return;
					const kids = container.querySelectorAll('div');
					for (let k = 0; k < kids.length; k++) {
						if (kids[k].shadowRoot) applyToHostElement(kids[k]);
					}
				});
				obs.observe(container, { childList: true, subtree: true });
				container.__roNestedObserver = obs;
			}
		}
	} catch (_e) {}
}

function scanBodyHosts() {
	if (typeof document === 'undefined' || !document.body) return;
	const children = document.body.children;
	for (let i = 0; i < children.length; i++) {
		const el = children[i];
		if (el && el.shadowRoot) {
			applyToHostElement(el);
		}
	}
}

function startBodyObserver() {
	if (_bodyObserver || typeof MutationObserver === 'undefined') return;
	const attach = () => {
		if (_bodyObserver || !document.body) return;
		_bodyObserver = new MutationObserver(mutations => {
			if (_currentTheme !== THEMES.MINIMAL_SVG) return;
			for (let i = 0; i < mutations.length; i++) {
				const added = mutations[i].addedNodes;
				for (let j = 0; j < added.length; j++) {
					const node = added[j];
					if (node && node.nodeType === 1 && node.shadowRoot) {
						applyToHostElement(node);
					}
				}
			}
		});
		_bodyObserver.observe(document.body, { childList: true });
		scanBodyHosts();
	};
	if (document.body) {
		attach();
	} else if (typeof document !== 'undefined') {
		document.addEventListener('DOMContentLoaded', attach, { once: true });
	}
}

function stopBodyObserver() {
	if (_bodyObserver) {
		_bodyObserver.disconnect();
		_bodyObserver = null;
	}
}

function applyAll() {
	syncDocumentClasses();
	if (_currentTheme === THEMES.MINIMAL_SVG) {
		startBodyObserver();
		scanBodyHosts();
	} else {
		stopBodyObserver();
		scanBodyHosts();
	}
}

const ThemeManager = {
	THEMES,

	getTheme() {
		return _currentTheme;
	},

	isMinimal() {
		return _currentTheme === THEMES.MINIMAL_SVG;
	},

	isLightBlue() {
		return _currentTheme !== THEMES.MINIMAL_SVG;
	},

	markInGame() {},

	setTheme(themeId) {
		const normalized = VALID_THEMES.has(themeId) ? themeId : THEMES.LIGHT_BLUE;
		if (normalized === _currentTheme) {
			applyAll();
			return _currentTheme;
		}

		_currentTheme = normalized;

		try {
			if (typeof localStorage !== 'undefined') {
				localStorage.setItem(STORAGE_KEY, _currentTheme);
			}
		} catch (_e) {}

		applyAll();

		try {
			if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
				window.dispatchEvent(
					new CustomEvent('ro:theme-changed', {
						detail: { theme: _currentTheme }
					})
				);
			}
		} catch (_e) {}

		return _currentTheme;
	},

	toggleTheme() {
		return this.setTheme(this.isMinimal() ? THEMES.LIGHT_BLUE : THEMES.MINIMAL_SVG);
	},

	registerShadow(host) {
		if (_currentTheme === THEMES.MINIMAL_SVG && host) {
			applyToHostElement(host);
		}
	}
};

syncDocumentClasses();
if (_currentTheme === THEMES.MINIMAL_SVG) {
	startBodyObserver();
}

if (typeof window !== 'undefined') {
	window.ROThemeManager = ThemeManager;
}

export default ThemeManager;
