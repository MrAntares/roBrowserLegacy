/**
 * UI/NpcDialogTheme.js (v6.9.1)
 *
 * Restyles rAthena `showscript` NPC floating titles (EntityDialog) into crisp
 * Light-Blue & White pills (or zero-box outlined text in Minimal SVG theme).
 *
 * Uses lazy GUIDeps getters — ZERO static Renderer/* imports so it can never
 * cause circular ES module deadlocks during Intro or Login boot.
 */

import { getEntityManager, getRenderer } from 'UI/GUI/GUIDeps.js';
import ThemeManager from 'UI/ThemeManager.js';

let _initialized = false;
let _scanTimer = null;

function drawRoundedRect(ctx, x, y, w, h, r) {
	const rad = Math.min(r, w / 2, h / 2);
	ctx.beginPath();
	ctx.moveTo(x + rad, y);
	ctx.lineTo(x + w - rad, y);
	ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
	ctx.lineTo(x + w, y + h - rad);
	ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
	ctx.lineTo(x + rad, y + h);
	ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
	ctx.lineTo(x, y + rad);
	ctx.quadraticCurveTo(x, y, x + rad, y);
	ctx.closePath();
}

function wrapLines(ctx, text, maxWidth) {
	const rawLines = String(text || '').split('\n');
	const out = [];
	for (let i = 0; i < rawLines.length; i++) {
		const words = rawLines[i].split(/\s+/);
		let line = '';
		for (let j = 0; j < words.length; j++) {
			const word = words[j];
			if (!word) continue;
			const test = line ? `${line} ${word}` : word;
			if (ctx.measureText(test).width > maxWidth && line) {
				out.push(line);
				line = word;
			} else {
				line = test;
			}
		}
		if (line) out.push(line);
	}
	return out.length ? out : [''];
}

function isNpcEntity(ent) {
	if (!ent) return false;
	const Ctor = ent.constructor;
	if (!Ctor) return false;
	const t = ent.objecttype;
	return (
		(Ctor.TYPE_NPC !== undefined && t === Ctor.TYPE_NPC) ||
		(Ctor.TYPE_NPC_ABR !== undefined && t === Ctor.TYPE_NPC_ABR) ||
		(Ctor.TYPE_NPC_BIONIC !== undefined && t === Ctor.TYPE_NPC_BIONIC) ||
		(Ctor.TYPE_NPC_STATUE !== undefined && t === Ctor.TYPE_NPC_STATUE) ||
		(Ctor.TYPE_NPC2 !== undefined && t === Ctor.TYPE_NPC2)
	);
}

function resolveDialogOwner(dialog) {
	if (!dialog) return null;
	if (dialog._roOwner) return dialog._roOwner;
	if (dialog.entity) return dialog.entity;
	const EntityManager = getEntityManager();
	let found = null;
	if (EntityManager && typeof EntityManager.forEach === 'function') {
		EntityManager.forEach(ent => {
			if (!found && ent && ent.dialog === dialog) {
				found = ent;
			}
		});
	}
	if (found) {
		dialog._roOwner = found;
	}
	return found;
}

function styleDomDialogNode(node, isNpc, isDefaultColor, colorStr, isMinimalTheme) {
	if (!node || !node.style) return;
	const useLight = !isMinimalTheme && isNpc && isDefaultColor;
	node.style.fontFamily = "'Inter', 'Segoe UI', Arial, sans-serif";
	node.style.fontSize = isNpc ? '12px' : '11.5px';
	node.style.fontWeight = isNpc ? '800' : '700';
	if (isMinimalTheme) {
		node.style.padding = '2px 6px';
		node.style.borderRadius = '0';
		node.style.border = 'none';
		node.style.background = 'transparent';
		node.style.color = isDefaultColor ? '#ffffff' : colorStr;
		node.style.boxShadow = 'none';
		node.style.textShadow = '0 1px 2px #000000, 0 0 4px rgba(0, 0, 0, 0.96)';
	} else {
		node.style.padding = isNpc ? '4px 10px' : '3px 9px';
		node.style.borderRadius = '10px';
		node.style.border = useLight ? '1.5px solid #38bdf8' : '1.5px solid rgba(56, 189, 248, 0.85)';
		node.style.background = useLight
			? 'linear-gradient(180deg, rgba(255, 255, 255, 0.96) 0%, rgba(224, 242, 254, 0.94) 100%)'
			: 'linear-gradient(180deg, rgba(8, 47, 73, 0.92) 0%, rgba(12, 74, 110, 0.90) 100%)';
		node.style.color = useLight ? '#082f49' : isDefaultColor ? '#f0f9ff' : colorStr;
		node.style.boxShadow = '0 4px 12px rgba(8, 47, 73, 0.32)';
		node.style.textShadow = useLight ? 'none' : '0 1px 2px rgba(0, 0, 0, 0.75)';
	}
}

function redrawModernBubble(dialog, textArg, colorArg) {
	if (!dialog) return;

	const rawText = textArg !== undefined && textArg !== null ? String(textArg) : String(dialog.text || '');
	const cleanText = rawText.replace(/\^[0-9a-fA-F]{6}/g, '').trim();
	if (!cleanText) return;

	const owner = resolveDialogOwner(dialog);
	const isNpc = isNpcEntity(owner);
	const colorStr = String(colorArg !== undefined && colorArg !== null ? colorArg : dialog.color || '').trim();
	const isDefaultColor =
		!colorStr || /^(white|#fff|#ffffff|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\))$/i.test(colorStr);
	const isMinimalTheme = !!(ThemeManager && typeof ThemeManager.isMinimal === 'function' && ThemeManager.isMinimal());

	// 1. DOM <div> fallback if this fork renders EntityDialog as an HTML node
	const domNode =
		(dialog.node && dialog.node.tagName && dialog.node.tagName.toUpperCase() !== 'CANVAS' && dialog.node) ||
		(dialog.element && dialog.element.tagName && dialog.element.tagName.toUpperCase() !== 'CANVAS' && dialog.element) ||
		null;
	if (domNode) {
		styleDomDialogNode(domNode, isNpc, isDefaultColor, colorStr, isMinimalTheme);
		dialog._roStyledSig = `${cleanText}|${colorStr}|${isMinimalTheme ? 'min' : 'lb'}|dom`;
		return;
	}

	// 2. Standard 2D <canvas> EntityDialog
	const canvas =
		dialog.canvas ||
		(dialog.node && dialog.node.tagName && dialog.node.tagName.toUpperCase() === 'CANVAS' && dialog.node) ||
		null;
	const ctx =
		(dialog.ctx && typeof dialog.ctx.fillText === 'function' ? dialog.ctx : null) ||
		(canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null);
	if (!canvas || !ctx) return;

	const useLightNpcStyle = !isMinimalTheme && isNpc && isDefaultColor;
	const fontSize = isNpc ? 12 : 11.5;
	const lineHeight = isNpc ? 16 : 15;
	const font = `${isNpc ? 800 : 700} ${fontSize}px 'Inter', 'Segoe UI', Arial, sans-serif`;

	ctx.font = font;
	const lines = wrapLines(ctx, cleanText, isNpc ? 220 : 240);
	let maxTextW = 0;
	for (let i = 0; i < lines.length; i++) {
		const w = ctx.measureText(lines[i]).width;
		if (w > maxTextW) maxTextW = w;
	}

	const showDot = (useLightNpcStyle || (isMinimalTheme && isNpc)) && lines.length === 1;
	const dotReserve = showDot ? 12 : 0;
	const padX = isMinimalTheme ? 6 : isNpc ? 11 : 9;
	const padY = isMinimalTheme ? 4 : isNpc ? 6 : 5;
	const shadowPad = isMinimalTheme ? 4 : 5;
	const tailH = isMinimalTheme ? 0 : 5;

	const boxW = Math.ceil(maxTextW + padX * 2 + dotReserve);
	const boxH = Math.ceil(lines.length * lineHeight + padY * 2);
	const totalW = boxW + shadowPad * 2;
	const totalH = boxH + shadowPad * 2 + tailH;

	canvas.width = totalW;
	canvas.height = totalH;
	if (canvas.style) {
		canvas.style.width = `${totalW}px`;
		canvas.style.height = `${totalH}px`;
	}

	const bx = shadowPad;
	const by = shadowPad;
	const radius = lines.length === 1 ? Math.min(11, Math.floor(boxH / 2)) : 9;

	ctx.clearRect(0, 0, totalW, totalH);

	if (!isMinimalTheme) {
		ctx.save();
		ctx.shadowColor = 'rgba(8, 47, 73, 0.36)';
		ctx.shadowBlur = 6;
		ctx.shadowOffsetY = 2;

		const grad = ctx.createLinearGradient(0, by, 0, by + boxH);
		if (useLightNpcStyle) {
			grad.addColorStop(0, 'rgba(255, 255, 255, 0.97)');
			grad.addColorStop(1, 'rgba(224, 242, 254, 0.95)');
		} else {
			grad.addColorStop(0, 'rgba(8, 47, 73, 0.92)');
			grad.addColorStop(1, 'rgba(12, 74, 110, 0.90)');
		}

		drawRoundedRect(ctx, bx, by, boxW, boxH, radius);
		ctx.fillStyle = grad;
		ctx.fill();
		ctx.restore();

		drawRoundedRect(ctx, bx + 0.5, by + 0.5, boxW - 1, boxH - 1, radius);
		ctx.strokeStyle = useLightNpcStyle ? '#38bdf8' : 'rgba(56, 189, 248, 0.85)';
		ctx.lineWidth = 1.5;
		ctx.stroke();

		const cx = Math.floor(totalW / 2);
		ctx.beginPath();
		ctx.moveTo(cx - 5, by + boxH - 1);
		ctx.lineTo(cx, by + boxH + tailH - 1);
		ctx.lineTo(cx + 5, by + boxH - 1);
		ctx.closePath();
		ctx.fillStyle = useLightNpcStyle ? 'rgba(224, 242, 254, 0.96)' : 'rgba(12, 74, 110, 0.90)';
		ctx.fill();
		ctx.strokeStyle = useLightNpcStyle ? '#38bdf8' : 'rgba(56, 189, 248, 0.85)';
		ctx.lineWidth = 1.2;
		ctx.stroke();
	}

	if (showDot) {
		const dotX = bx + padX + 3.5;
		const dotY = by + boxH / 2;
		ctx.beginPath();
		ctx.arc(dotX, dotY, 3.0, 0, Math.PI * 2);
		ctx.fillStyle = isMinimalTheme ? '#38bdf8' : '#0284c7';
		ctx.fill();
		ctx.strokeStyle = isMinimalTheme ? '#000000' : '#bae6fd';
		ctx.lineWidth = 1.2;
		ctx.stroke();
	}

	ctx.save();
	ctx.font = font;
	ctx.textBaseline = 'middle';
	ctx.textAlign = showDot ? 'left' : 'center';
	ctx.fillStyle = isMinimalTheme
		? isDefaultColor
			? '#ffffff'
			: colorStr
		: useLightNpcStyle
			? '#082f49'
			: isDefaultColor
				? '#f0f9ff'
				: colorStr;

	const textX = showDot ? bx + padX + dotReserve : bx + boxW / 2;
	for (let i = 0; i < lines.length; i++) {
		const textY = by + padY + i * lineHeight + lineHeight / 2;
		if (isMinimalTheme) {
			ctx.lineJoin = 'round';
			ctx.lineWidth = 3.2;
			ctx.strokeStyle = 'rgba(0, 0, 0, 0.94)';
			ctx.strokeText(lines[i], textX, textY);
		} else if (!useLightNpcStyle) {
			ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
			ctx.shadowBlur = 2;
			ctx.shadowOffsetY = 1;
		}
		ctx.fillText(lines[i], textX, textY);
	}
	ctx.restore();

	const Renderer = getRenderer();
	if (dialog.texture && Renderer && typeof Renderer.getContext === 'function') {
		try {
			const gl = Renderer.getContext();
			if (gl) {
				gl.bindTexture(gl.TEXTURE_2D, dialog.texture);
				gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
			}
		} catch (_glErr) {}
	}

	dialog._roStyledSig = `${cleanText}|${colorStr}|${isMinimalTheme ? 'min' : 'lb'}|${totalW}x${totalH}`;
}

function wrapMethod(target, methodName, wrapperFactory) {
	if (!target || typeof target[methodName] !== 'function') return false;
	if (target[methodName].__roModernDialogWrapped) return true;
	const orig = target[methodName];
	const wrapped = wrapperFactory(orig);
	wrapped.__roModernDialogWrapped = true;
	target[methodName] = wrapped;
	return true;
}

function patchDialogObject(dialog) {
	if (!dialog || typeof dialog !== 'object') return;

	const proto = Object.getPrototypeOf(dialog);
	const hasProtoSet = !!(proto && proto !== Object.prototype && typeof proto.set === 'function');
	const hasOwnSet = Object.prototype.hasOwnProperty.call(dialog, 'set') && typeof dialog.set === 'function';
	const setTarget = hasOwnSet ? dialog : hasProtoSet ? proto : null;

	if (setTarget) {
		wrapMethod(setTarget, 'set', origSet =>
			function (text, color) {
				this._roLastColor = color;
				const res = origSet.apply(this, arguments);
				try {
					redrawModernBubble(this, text, color);
				} catch (_err) {}
				return res;
			}
		);
	}

	const hasProtoRender = !!(proto && proto !== Object.prototype && typeof proto.render === 'function');
	const hasOwnRender = Object.prototype.hasOwnProperty.call(dialog, 'render') && typeof dialog.render === 'function';
	const renderTarget = hasOwnRender ? dialog : hasProtoRender ? proto : null;

	if (renderTarget) {
		wrapMethod(renderTarget, 'render', origRender =>
			function () {
				const res = origRender.apply(this, arguments);
				if (this.display && this.text) {
					const clean = String(this.text).replace(/\^[0-9a-fA-F]{6}/g, '').trim();
					const cStr = String(this._roLastColor !== undefined ? this._roLastColor : this.color || '').trim();
					const w = this.canvas ? this.canvas.width : 0;
					const h = this.canvas ? this.canvas.height : 0;
					const tKey = ThemeManager && ThemeManager.isMinimal() ? 'min' : 'lb';
					const expectedPrefix = `${clean}|${cStr}|${tKey}|`;
					if (!this._roStyledSig || !this._roStyledSig.startsWith(expectedPrefix) || (w && this._roStyledSig !== `${expectedPrefix}${w}x${h}`)) {
						try {
							redrawModernBubble(this, this.text, this._roLastColor);
						} catch (_err) {}
					}
				}
				return res;
			}
		);
	}

	if (dialog.display && dialog.text && !dialog._roStyledSig) {
		try {
			redrawModernBubble(dialog, dialog.text, dialog._roLastColor);
		} catch (_err) {}
	}
}

function hookEntityDialog(entity) {
	if (!entity || !entity.dialog) return;
	entity.dialog._roOwner = entity;
	patchDialogObject(entity.dialog);
}

function attachAndScan() {
	const EntityManager = getEntityManager();
	if (!EntityManager) return;

	if (typeof EntityManager.add === 'function' && !EntityManager.__roNpcAddHooked) {
		const origAdd = EntityManager.add;
		EntityManager.add = function (entity) {
			try {
				hookEntityDialog(entity);
			} catch (_e) {}
			return origAdd.apply(this, arguments);
		};
		EntityManager.__roNpcAddHooked = true;
	}

	if (typeof EntityManager.forEach === 'function') {
		try {
			EntityManager.forEach(hookEntityDialog);
		} catch (_err) {}
	}
}

function init() {
	if (_initialized) return;
	_initialized = true;

	attachAndScan();

	if (_scanTimer === null && typeof setInterval === 'function') {
		_scanTimer = setInterval(attachAndScan, 1500);
	}

	if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
		window.addEventListener('ro:theme-changed', () => {
			const EntityManager = getEntityManager();
			if (EntityManager && typeof EntityManager.forEach === 'function') {
				EntityManager.forEach(ent => {
					if (ent && ent.dialog && ent.dialog.display && ent.dialog.text) {
						ent.dialog._roStyledSig = '';
						try {
							redrawModernBubble(ent.dialog, ent.dialog.text, ent.dialog._roLastColor);
						} catch (_e) {}
					}
				});
			}
		});
	}
}

export default { init, redrawModernBubble };
