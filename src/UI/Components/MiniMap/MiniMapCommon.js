/**
 * UI/Components/MiniMap/MiniMapCommon.js
 *
 * Shared MiniMap factory (Mobile-optimized collapse, touch isolation,
 * cached DOM updates & tap-to-open Navigation on current map)
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import Preferences from 'Core/Preferences.js';
import Session from 'Engine/SessionStorage.js';
import Renderer from 'Renderer/Renderer.js';
import Altitude from 'Renderer/Map/Altitude.js';
import KEYS from 'Controls/KeyEventHandler.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import SafariSafeMode from 'UI/SafariSafeMode.js';
import Navigation from 'UI/Components/Navigation/Navigation.js';
import 'UI/Elements/Elements.js';

export function createMiniMap({
	name,
	htmlText,
	cssText,
	worldMap = null,
	townInfoToggle = false,
	coordinates = false,
	arrowShadow = false
}) {
	const MiniMap = new GUIComponent(name, cssText);

	MiniMap.mouseMode = GUIComponent.MouseMode.STOP;
	MiniMap.needFocus = false;
	MiniMap.render = () => htmlText;

	const _preferencesDefault = {
		zoom: 0,
		opacity: 2,
		minimized: false,
		x: null,
		y: null
	};
	if (townInfoToggle) {
		_preferencesDefault.townInfoShow = true;
	}
	const _preferences = Preferences.get(name, _preferencesDefault, 1.0);

	const _memberColors = {};
	const _party = [];
	const _guild = [];
	const _markers = [];
	let _towninfo = [];

	function createAsyncImage() {
		const img = new Image();
		img.decoding = 'async';
		return img;
	}

	const _arrow = createAsyncImage();
	const _toolDealer = createAsyncImage();
	const _weaponDealer = createAsyncImage();
	const _armorDealer = createAsyncImage();
	const _blacksmith = createAsyncImage();
	const _guide = createAsyncImage();
	const _inn = createAsyncImage();
	const _kafra = createAsyncImage();
	const _map = createAsyncImage();

	let _ctx = null;
	let _coordXEl = null;
	let _coordYEl = null;
	let _lastCoordX = -1;
	let _lastCoordY = -1;

	const _zoomFactor = [1, 10, 6, 3, 2];

	function bindTap(el, handler) {
		if (!el) {
			return;
		}
		let touchTriggered = false;

		el.addEventListener(
			'touchstart',
			event => {
				touchTriggered = true;
				event.stopImmediatePropagation();
				if (event.cancelable) {
					event.preventDefault();
				}
				handler(event);
				setTimeout(() => {
					touchTriggered = false;
				}, 400);
			},
			{ passive: false }
		);

		el.addEventListener('mousedown', event => {
			if (event.button !== undefined && event.button !== 0) {
				return;
			}
			if (touchTriggered) {
				event.stopImmediatePropagation();
				event.preventDefault();
				return;
			}
			event.stopImmediatePropagation();
			event.preventDefault();
			handler(event);
		});
	}

	function applyMinimizedState(root, minimized) {
		const container = root && root.querySelector('.MiniMapUI');
		if (container) {
			container.classList.toggle('is-minimized', !!minimized);
		}
		const miniBtn = root && root.querySelector('.mini');
		if (miniBtn) {
			miniBtn.title = minimized ? 'Expand Map' : 'Minimize Map';
		}
	}

	function openNavigationOnCurrentMap() {
		if (!Navigation) {
			return;
		}
		if (!Navigation._host) {
			Navigation.append();
		}
		if (typeof Navigation.openCurrentMap === 'function') {
			Navigation.openCurrentMap();
		} else {
			if (typeof Navigation.setResultsViewVisible === 'function') {
				Navigation.setResultsViewVisible(false);
			}
			Navigation.show();
		}
	}

	MiniMap.init = function init() {
		const root = this.getRoot();
		SafariSafeMode.applyShadowClasses(root);
		const container = root.querySelector('.MiniMapUI');
		const canvas = root.querySelector('canvas');

		_ctx = canvas.getContext('2d');
		_coordXEl = root.querySelector('.coordinates .coord.x');
		_coordYEl = root.querySelector('.coordinates .coord.y');
		this.opacity = 2;

		// Keep all touches inside the minimap from walking the character or rotating the camera
		if (container) {
			['touchstart', 'touchmove', 'touchend'].forEach(type => {
				container.addEventListener(type, e => e.stopPropagation(), { passive: true });
			});
		}

		let isMinimized = !!_preferences.minimized;
		applyMinimizedState(root, isMinimized);

		const toggleMinimize = () => {
			isMinimized = !isMinimized;
			_preferences.minimized = isMinimized;
			_preferences.save();
			applyMinimizedState(root, isMinimized);
		};

		// Toggle via the minimize chevron button (Desktop + Mobile)
		bindTap(root.querySelector('.mini'), toggleMinimize);

		// Tapping/clicking the main map square opens Navigation on your current map
		if (canvas) {
			canvas.style.cursor = 'pointer';
			bindTap(canvas, openNavigationOnCurrentMap);
		}

		const applySavedMiniMapPos = () => {
			if (!MiniMap._host || _preferences.x === null || _preferences.y === null) {
				return;
			}
			const viewW = Renderer.width || window.innerWidth;
			const viewH = Renderer.height || window.innerHeight;
			const w = MiniMap._host.offsetWidth || 148;
			const h = MiniMap._host.offsetHeight || 156;
			const padX = SafariSafeMode.isSafari() ? 16 : 4;
			const padY = SafariSafeMode.isSafari() ? 14 : 4;
			const left = Math.max(padX, Math.min(viewW - w - padX, Number(_preferences.x) || 8));
			const top = Math.max(padY, Math.min(viewH - h - padY, Number(_preferences.y) || 14));
			MiniMap._host.style.left = `${Math.round(left)}px`;
			MiniMap._host.style.top = `${Math.round(top)}px`;
			MiniMap._host.style.right = 'auto';
			MiniMap._host.style.bottom = 'auto';
		};
		MiniMap._applySavedPos = applySavedMiniMapPos;

		const topBar = root.querySelector('.map-top-bar');
		if (topBar) {
			let activeId = null;
			let startX = 0;
			let startY = 0;
			let origLeft = 0;
			let origTop = 0;
			let moved = false;

			topBar.addEventListener('pointerdown', e => {
				if (e.button !== undefined && e.button !== 0) return;
				if (e.target && e.target.closest('button')) return;
				activeId = e.pointerId;
				moved = false;
				const rect = MiniMap._host.getBoundingClientRect();
				origLeft = rect.left;
				origTop = rect.top;
				startX = e.clientX;
				startY = e.clientY;
				try { topBar.setPointerCapture(e.pointerId); } catch (_err) {}
				e.stopPropagation();
			});

			topBar.addEventListener('pointermove', e => {
				if (activeId !== e.pointerId) return;
				const dx = e.clientX - startX;
				const dy = e.clientY - startY;
				if (!moved && Math.hypot(dx, dy) < 6) return;
				moved = true;
				const viewW = Renderer.width || window.innerWidth;
				const viewH = Renderer.height || window.innerHeight;
				const w = MiniMap._host.offsetWidth || 148;
				const h = MiniMap._host.offsetHeight || 156;
				const padX = SafariSafeMode.isSafari() ? 16 : 4;
				const padY = SafariSafeMode.isSafari() ? 14 : 4;
				const nextLeft = Math.max(padX, Math.min(viewW - w - padX, origLeft + dx));
				const nextTop = Math.max(padY, Math.min(viewH - h - padY, origTop + dy));
				MiniMap._host.style.left = `${Math.round(nextLeft)}px`;
				MiniMap._host.style.top = `${Math.round(nextTop)}px`;
				MiniMap._host.style.right = 'auto';
				MiniMap._host.style.bottom = 'auto';
				e.stopPropagation();
			});

			const finishMiniDrag = e => {
				if (activeId !== e.pointerId) return;
				activeId = null;
				try { topBar.releasePointerCapture(e.pointerId); } catch (_err) {}
				if (moved) {
					const rect = MiniMap._host.getBoundingClientRect();
					_preferences.x = Math.round(rect.left);
					_preferences.y = Math.round(rect.top);
					_preferences.save();
				} else if (isMinimized) {
					toggleMinimize();
				}
			};
			topBar.addEventListener('pointerup', finishMiniDrag);
			topBar.addEventListener('pointercancel', finishMiniDrag);
		}

		if (!MiniMap._resizePosBound) {
			MiniMap._resizePosBound = true;
			window.addEventListener('resize', () => {
				if (MiniMap._host && MiniMap._host.isConnected) {
					applySavedMiniMapPos();
				}
			});
		}

		Client.loadFile(`${DB.INTERFACE_PATH}map/map_arrow.bmp`, dataURI => {
			_arrow.src = dataURI;
		});
		Client.loadFile(`${DB.INTERFACE_PATH}information/store.bmp`, dataURI => {
			_toolDealer.src = dataURI;
		});
		Client.loadFile(`${DB.INTERFACE_PATH}information/weaponshop.bmp`, dataURI => {
			_weaponDealer.src = dataURI;
		});
		Client.loadFile(`${DB.INTERFACE_PATH}information/armorshops.bmp`, dataURI => {
			_armorDealer.src = dataURI;
		});
		Client.loadFile(`${DB.INTERFACE_PATH}information/smithy.bmp`, dataURI => {
			_blacksmith.src = dataURI;
		});
		Client.loadFile(`${DB.INTERFACE_PATH}information/guide.bmp`, dataURI => {
			_guide.src = dataURI;
		});
		Client.loadFile(`${DB.INTERFACE_PATH}information/inn.bmp`, dataURI => {
			_inn.src = dataURI;
		});
		Client.loadFile(`${DB.INTERFACE_PATH}information/kafra.bmp`, dataURI => {
			_kafra.src = dataURI;
		});

		bindTap(root.querySelector('.plus'), () => {
			MiniMap.updateZoom(+1);
		});
		bindTap(root.querySelector('.minus'), () => {
			MiniMap.updateZoom(-1);
		});

		if (townInfoToggle) {
			const objectBtn = root.querySelector('.object');
			if (objectBtn) {
				objectBtn.classList.toggle('is-active', !!_preferences.townInfoShow);
				bindTap(objectBtn, () => {
					_preferences.townInfoShow = !_preferences.townInfoShow;
					_preferences.save();
					objectBtn.classList.toggle('is-active', !!_preferences.townInfoShow);
				});
			}
		}

		if (worldMap) {
			bindTap(root.querySelector('.viewon'), () => {
				worldMap.toggle();
			});
		}
	};

	MiniMap.onAppend = function onAppend() {
		SafariSafeMode.applyShadowClasses(this.getRoot());
		applyMinimizedState(this.getRoot(), !!_preferences.minimized);
		if (typeof this._applySavedPos === 'function') {
			this._applySavedPos();
		}
		this.updateZoom(_preferences.zoom);
		this.toggleOpacity(_preferences.opacity + 1);
		Renderer.render(render);
	};

	MiniMap.setMap = function setMap(mapname) {
		_map.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==';

		const cleanName = mapname.replace(/\..*/, '');
		const root = this.getRoot();
		const nameEl = root && root.querySelector('.map-name');
		if (nameEl) {
			nameEl.textContent = cleanName.charAt(0).toUpperCase() + cleanName.slice(1);
		}

		_towninfo = DB.getTownInfo(cleanName);

		let path = DB.INTERFACE_PATH.replace('data/texture/', '') + 'map/' + cleanName + '.bmp';
		path = path.replace(/\//g, '\\');
		path = DB.mapalias[path] || path;

		Client.loadFile(`data/texture/${path}`, dataURI => {
			_map.src = dataURI;
		});
	};

	MiniMap.onKeyDown = function onKeyDown(event) {
		if (event.which === KEYS.TAB && KEYS.CTRL) {
			this.toggleOpacity();
			event.stopImmediatePropagation();
			return false;
		}
		return true;
	};

	MiniMap.onRemove = function onRemove() {
		Renderer.stop(render);
		_party.length = 0;
		_guild.length = 0;
		_markers.length = 0;
		_lastCoordX = -1;
		_lastCoordY = -1;
	};

	MiniMap.addPartyMemberMark = function addPartyMemberMark(key, x, y) {
		for (let i = 0; i < _party.length; ++i) {
			if (_party[i].key === key) {
				_party[i].x = x;
				_party[i].y = y;
				_party[i].color = this.getMemberColor(key);
				return;
			}
		}
		_party.push({ key, x, y, color: this.getMemberColor(key) });
	};

	MiniMap.getMemberColor = function getMemberColor(key) {
		if (_memberColors[key]) {
			return _memberColors[key];
		}
		const r = Math.random;
		const color = `rgb(${(r() * 255) | 0},${(r() * 255) | 0},${(r() * 255) | 0})`;
		_memberColors[key] = color;
		return color;
	};

	MiniMap.removePartyMemberMark = function removePartyMemberMark(key) {
		for (let i = 0; i < _party.length; ++i) {
			if (_party[i].key === key) {
				_party.splice(i, 1);
				break;
			}
		}
	};

	MiniMap.addGuildMemberMark = function addGuildMemberMark(key, x, y) {
		for (let i = 0; i < _guild.length; ++i) {
			if (_guild[i].key === key) {
				_guild[i].x = x;
				_guild[i].y = y;
				return;
			}
		}
		_guild.push({ key, x, y });
	};

	MiniMap.removeGuildMemberMark = function removeGuildMemberMark(key) {
		for (let i = 0; i < _guild.length; ++i) {
			if (_guild[i].key === key) {
				_guild.splice(i, 1);
				break;
			}
		}
	};

	MiniMap.addNpcMark = function addNPCMark(key, x, y, lcolor, time) {
		const color = [(lcolor & 0x00ff0000) >> 16, (lcolor & 0x0000ff00) >> 8, lcolor & 0x000000ff];

		for (let i = 0; i < _markers.length; ++i) {
			if (_markers[i].key === key) {
				_markers[i].x = x;
				_markers[i].y = y;
				_markers[i].color = `rgb(${color[0]},${color[1]},${color[2]})`;
				_markers[i].tick = Renderer.tick + time;
				return;
			}
		}

		_markers.push({
			key,
			x,
			y,
			color: `rgb(${color[0]},${color[1]},${color[2]})`,
			tick: Renderer.tick + time
		});
	};

	MiniMap.removeNpcMark = function removeNPCMark(key) {
		for (let i = 0; i < _markers.length; ++i) {
			if (_markers[i].key === key) {
				_markers.splice(i, 1);
				break;
			}
		}
	};

	if (coordinates) {
		MiniMap.updateCoordinates = function updateCoordinates(x, y) {
			const fx = Math.floor(x);
			const fy = Math.floor(y);
			if (fx === _lastCoordX && fy === _lastCoordY) {
				return;
			}
			_lastCoordX = fx;
			_lastCoordY = fy;
			if (_coordXEl) {
				_coordXEl.textContent = fx;
			}
			if (_coordYEl) {
				_coordYEl.textContent = fy;
			}
		};
	}

	MiniMap.updateZoom = function updateZoom(value) {
		_preferences.zoom = Math.max(0, Math.min(_zoomFactor.length - 1, _preferences.zoom + value));
		_preferences.save();
	};

	MiniMap.toggleOpacity = function toggleOpacity(opacity) {
		this.opacity = ((arguments.length ? opacity : this.opacity) + 2) % 3;
		_preferences.opacity = this.opacity;
		_preferences.save();

		switch (this.opacity) {
			case 0:
				this.ui.hide();
				break;
			case 1:
				_ctx.globalAlpha = 0.5;
				this.ui.show();
				break;
			case 2:
				_ctx.globalAlpha = 1.0;
				this.ui.show();
				break;
		}
	};

	const render = (function renderClosure() {
		const ZOOM_SIZE = 20;
		let max, start_x, start_y, zoom, f;
		let pos;

		function projectX(x) {
			if (zoom === 1) {
				return (start_x + x * f) | 0;
			}
			return (64 + ((x - pos[0]) * f * 256) / (zoom * ZOOM_SIZE)) | 0;
		}

		function projectY(y) {
			if (zoom === 1) {
				return (start_y + 128 - y * f) | 0;
			}
			return (64 - ((y - pos[1]) * f * 256) / (zoom * ZOOM_SIZE)) | 0;
		}

		return function _render(tick) {
			const width = Altitude.width;
			const height = Altitude.height;
			let i, count;
			let dot;

			if (!Session.Entity || !Session.Entity.position || !_ctx) {
				return;
			}

			pos = Session.Entity.position;

			if (coordinates) {
				MiniMap.updateCoordinates(pos[0], pos[1]);
			}

			// Skip canvas redraw while collapsed to save mobile GPU/CPU cycles
			if (_preferences.minimized) {
				return;
			}

			zoom = _zoomFactor[_preferences.zoom];
			max = Math.max(width, height);
			f = (1 / max) * 128;
			start_x = ((max - width) / 2) * f;
			start_y = ((height - max) / 2) * f;

			_ctx.clearRect(0, 0, 128, 128);

			if (_map.complete && _map.width) {
				if (zoom === 1) {
					_ctx.drawImage(_map, 0, 0, 128, 128);
				} else {
					_ctx.drawImage(
						_map,
						((start_x + pos[0] * f) * 4 - ZOOM_SIZE * zoom) | 0,
						((start_y + 128 - pos[1] * f) * 4 - ZOOM_SIZE * zoom) | 0,
						ZOOM_SIZE * zoom * 2,
						ZOOM_SIZE * zoom * 2,
						0,
						0,
						128,
						128
					);
				}
			}

			// Render town info icons
			if (_towninfo && (townInfoToggle ? _preferences.townInfoShow : _towninfo.length)) {
				count = _towninfo.length;
				for (i = 0; i < count; ++i) {
					dot = _towninfo[i];

					let img = null;
					switch (dot.Type) {
						case 0:
							img = _toolDealer;
							break;
						case 1:
							img = _weaponDealer;
							break;
						case 2:
							img = _armorDealer;
							break;
						case 3:
							img = _blacksmith;
							break;
						case 4:
							img = _guide;
							break;
						case 5:
							img = _inn;
							break;
						case 6:
							img = _kafra;
							break;
					}

					if (img && img.complete && img.width) {
						_ctx.save();
						_ctx.translate(projectX(dot.X) + img.width / 2, projectY(dot.Y) + img.height / 2);
						_ctx.drawImage(img, -img.width, -img.height);
						_ctx.restore();
					}
				}
			}

			// Render player arrow
			if (_arrow.complete && _arrow.width) {
				_ctx.save();
				_ctx.translate(projectX(pos[0]), projectY(pos[1]));
				_ctx.rotate(((Session.Entity.direction + 4) * 45 * Math.PI) / 180);

				if (arrowShadow) {
					_ctx.shadowColor = 'rgba(0, 0, 0, 1)';
					_ctx.shadowBlur = 5;
					_ctx.shadowOffsetX = 0;
					_ctx.shadowOffsetY = 0;
				}

				_ctx.drawImage(_arrow, -_arrow.width * 0.5, -_arrow.height * 0.5);

				if (arrowShadow) {
					_ctx.shadowColor = 'rgba(0, 0, 0, 0)';
					_ctx.shadowBlur = 0;
					_ctx.shadowOffsetX = 0;
					_ctx.shadowOffsetY = 0;
				}

				_ctx.restore();
			}

			// Render blinking NPC marks
			if (tick % 1000 > 500) {
				count = _markers.length;

				for (i = 0; i < count; ++i) {
					dot = _markers[i];

					if (dot.tick < Renderer.tick) {
						_markers.splice(i, 1);
						i--;
						count--;
						continue;
					}

					_ctx.fillStyle = dot.color;
					_ctx.fillRect(projectX(dot.x) - 1, projectY(dot.y) - 4, 2, 8);
					_ctx.fillRect(projectX(dot.x) - 4, projectY(dot.y) - 1, 8, 2);
				}
			}

			// Render party members
			count = _party.length;
			for (i = 0; i < count; ++i) {
				dot = _party[i];
				_ctx.fillStyle = 'white';
				_ctx.fillRect(projectX(dot.x) - 3, projectY(dot.y) - 3, 6, 6);

				dot.color = MiniMap.getMemberColor(dot.key);

				_ctx.fillStyle = dot.color;
				_ctx.fillRect(projectX(dot.x) - 2, projectY(dot.y) - 2, 4, 4);
			}

			// Render all guild members in one batched path
			count = _guild.length;
			if (count) {
				_ctx.fillStyle = 'rgb(245,175,200)';
				_ctx.strokeStyle = 'white';
				_ctx.lineWidth = 2;
				_ctx.beginPath();
				for (i = 0; i < count; ++i) {
					dot = _guild[i];
					const gx = projectX(dot.x);
					const gy = projectY(dot.y);
					_ctx.moveTo(gx, gy - 4);
					_ctx.lineTo(gx + 4, gy + 4);
					_ctx.lineTo(gx - 4, gy + 4);
					_ctx.closePath();
				}
				_ctx.stroke();
				_ctx.fill();
			}
		};
	})();

	return UIManager.addComponent(MiniMap);
}