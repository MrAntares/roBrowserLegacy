/**
 * UI/Elements/UIButton.js
 *
 * <ui-button bg="btn_ok.bmp" hover="btn_ok_a.bmp" down="btn_ok_b.bmp">OK</ui-button>
 *
 * Replaces: <button data-background="btn_ok.bmp" data-hover="btn_ok_a.bmp" data-down="btn_ok_b.bmp">
 *
 * @author AoShinHo
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import Targa from 'Loaders/Targa.js';
import whenDrawn from 'UI/WhenDrawn.js';

class UIButton extends HTMLElement {
	connectedCallback() {
		if (this._initialized) return;
		this._initialized = true;

		let bgUri = null,
			hoverUri = null,
			downUri = null;
		const state = { hover: false, down: false };

		const update = () => {
			if (this.disabled) {
				if (bgUri) {
					this.style.backgroundImage = `url(${bgUri})`;
				}
				this.style.opacity = '0.5';
				this.style.cursor = 'default';
				return;
			}
			this.style.opacity = '';
			this.style.cursor = '';
			if (state.down && downUri) {
				this.style.backgroundImage = `url(${downUri})`;
			} else if (state.hover && hoverUri) {
				this.style.backgroundImage = `url(${hoverUri})`;
			} else if (bgUri) {
				this.style.backgroundImage = `url(${bgUri})`;
			} else {
				this.style.backgroundImage = '';
			}
		};
		this._update = update;
		const loadBmp = (path, cb) => {
			if (!path) return;
			Client.loadFile(DB.INTERFACE_PATH + path, dataURI => {
				if (dataURI instanceof ArrayBuffer) {
					try {
						const tga = new Targa();
						tga.load(new Uint8Array(dataURI));
						cb(tga.getDataURL());
					} catch (e) {
						console.error(e.message);
					}
				} else {
					cb(dataURI);
				}
			});
		};

		// A skin set again later (bg, hover or down) replaces the loaded one
		this._reloadSkin = name => {
			const path = this.getAttribute(name);
			loadBmp(path, uri => {
				if (this.getAttribute(name) !== path) {
					return;
				}
				if (name === 'bg') {
					bgUri = uri;
				} else if (name === 'hover') {
					hoverUri = uri;
				} else {
					downUri = uri;
				}
				update();
			});
		};

		// Fetched when the button is first drawn, not when its window is built
		whenDrawn(this, () => {
			loadBmp(this.getAttribute('bg'), uri => {
				bgUri = uri;
				update();
			});
			loadBmp(this.getAttribute('hover'), uri => {
				hoverUri = uri;
			});
			loadBmp(this.getAttribute('down'), uri => {
				downUri = uri;
			});
		});

		this.addEventListener('mouseover', () => {
			if (this.disabled) return;
			state.hover = true;
			update();
		});
		this.addEventListener('mouseout', () => {
			state.hover = false;
			state.down = false;
			update();
		});
		this.addEventListener('mousedown', () => {
			if (this.disabled) return;
			state.down = true;
			update();
		});
		this.addEventListener('mouseup', () => {
			state.down = false;
			update();
		});
		this.addEventListener(
			'click',
			e => {
				if (this.disabled) {
					e.stopImmediatePropagation();
					e.preventDefault();
				}
			},
			true
		);
	}
	get disabled() {
		return this.hasAttribute('disabled');
	}

	set disabled(val) {
		if (val) {
			this.setAttribute('disabled', '');
		} else {
			this.removeAttribute('disabled');
		}
	}
	static get observedAttributes() {
		return ['disabled', 'bg', 'hover', 'down'];
	}

	attributeChangedCallback(name, oldValue, newValue) {
		if (name !== 'disabled') {
			if (this._reloadSkin && oldValue !== newValue) {
				this._reloadSkin(name);
			}
			return;
		}
		if (this._initialized) {
			// Reset hover/down state when becoming disabled
			// The update() closure is inside connectedCallback, so we need a reference
			if (this._update) this._update();
		}
	}
}

customElements.define('ui-button', UIButton);
export default UIButton;
