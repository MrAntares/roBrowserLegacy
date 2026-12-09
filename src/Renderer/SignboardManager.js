// src/Renderer/SignboardManager.js

import glMatrix from 'Utils/gl-matrix.js';
import Renderer from 'Renderer/Renderer.js';
import Altitude from 'Renderer/Map/Altitude.js';
import DB from 'DB/DBManager.js';
import EntitySignboard from 'UI/Components/EntitySignboard/EntitySignboard.js';
import VerticalFlip from 'Renderer/Effects/Shaders/VerticalFlip.js';

let signboards = [];
const mat4 = glMatrix.mat4;
const vec4 = glMatrix.vec4;
const _matrix = mat4.create();
const _vector = vec4.create();
const _pos = new Float32Array(4);
const _size = new Float32Array(2);

/**
 * @class SignboardManager
 * @description Manages the rendering of signboards in the game.
 */
class SignboardManager {
	/**
	 * Adds a new signboard to the manager.
	 * @param {number} x - The x-coordinate of the signboard.
	 * @param {number} y - The y-coordinate of the signboard.
	 * @param {object} signboardData - The data for the signboard.
	 */
	static add(x, y, signboardData) {
		// Clone the UI component
		const signboardUI = EntitySignboard.clone('EntitySignboard', true);
		const iconLocation = (signboardData.icon_location || '').replace(
			'\xc0\xaf\xc0\xfa\xc0\xce\xc5\xcd\xc6\xe4\xc0\xcc\xbd\xba' + '\\',
			''
		);

		// Prepare the UI component
		signboardUI.prepare();

		// Initialize and append to DOM (hidden until first render positions it)
		signboardUI.append();
		signboardUI.ui[0].style.display = 'none';

		// Set title and icon based on type
		if (signboardData.type === 1) {
			// ICON_ONLY
			signboardUI.setIconOnly(DB.INTERFACE_PATH + iconLocation);
		} else {
			// FULL_SIGNBOARD
			signboardUI.setTitle(
				DB.getTranslatedSignBoard(signboardData.description),
				DB.INTERFACE_PATH + iconLocation
			);
		}

		signboards.push({
			type: signboardData.type,
			x: x,
			y: y,
			data: signboardData,
			icon_location: iconLocation,
			ui: signboardUI,
			posX: signboardData.type === 1 ? 120 : 140,
			posY: signboardData.type === 1 ? 15 : 70
		});
	}

	static render(gl, modelView, projection) {
		if (!signboards.length || !Renderer.width || !Renderer.height) {
			return;
		}

		_size[0] = Renderer.width / 2;
		_size[1] = Renderer.height / 2;

		signboards.forEach(signboard => {
			const ui = signboard.ui.ui[0];

			// Calculate world position (anchored to cell ground altitude, matching EntityRender)
			_vector[0] = signboard.x + 0.5;
			_vector[1] = -Altitude.getCellHeight(signboard.x, signboard.y);
			_vector[2] = signboard.y + 0.5;
			mat4.translate(_matrix, modelView, _vector);

			// Set up billboard
			_matrix[0] = 1.0;
			_matrix[1] = 0.0;
			_matrix[2] = 0.0;
			_matrix[4] = 0.0;
			_matrix[5] = 1.0;
			_matrix[6] = 0.0;
			_matrix[8] = 0.0;
			_matrix[9] = 0.0;
			_matrix[10] = 1.0;

			// Project to screen
			mat4.multiply(_matrix, projection, _matrix);

			// Cast position
			_pos[0] = 0.0;
			_pos[1] = signboard.posX / 35;
			_pos[2] = 0.0;
			_pos[3] = 1.0;

			// Project point to scene
			vec4.transformMat4(_pos, _pos, _matrix);

			// Hide signboards behind the camera plane to prevent inverted wrap-around
			if (_pos[3] <= 0.0) {
				ui.style.display = 'none';
				return;
			}

			// Calculate position
			const z = 1.0 / _pos[3];
			_pos[0] = _size[0] + Math.round(_size[0] * (_pos[0] * z));
			_pos[1] = _size[1] - Math.round(_size[1] * (_pos[1] * z));

			// Check if the Vertical Flip (Illusion effect) is active
			// If true, invert the Y coordinate relative to the renderer height
			if (VerticalFlip.isActive()) {
				_pos[1] = Renderer.height - _pos[1];
			}

			const left = (_pos[0] - signboard.posY) | 0;
			const top = _pos[1] | 0;

			if (left + 200 < 0 || left > Renderer.width + 50 || top + 60 < 0 || top > Renderer.height + 50) {
				ui.style.display = 'none';
				return;
			}

			ui.style.display = '';
			ui.style.top = top + 'px';
			ui.style.left = left + 'px';
		});
	}

	static free() {
		signboards.forEach(signboard => signboard.ui.remove());
		signboards = [];
	}
}
export default SignboardManager;
