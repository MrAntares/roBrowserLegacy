/**
 * Renderer/Effects/NavigationFootstep.js
 *
 * The navigation route on the floor, as CNavigationManager::DrawRoute draws it:
 * - on every second route cell, the navi_grid<style>_<direction>.tga image of the step leaving the
 *   cell, over that cell and unrotated (GroundGeometry::DrawCellDecal);
 * - on the last cell, the animated location<1-4>.tga, two cells across (DrawTerrainOverlay);
 * - only what lies less than 10 cells from the player.
 *
 * If the GRF has no navi_grid images, a drawn yellow arrow turned to the step's direction is shown
 * instead, so navigation still works on custom or stripped clients.
 */
import Client from 'Core/Client.js';
import DB from 'DB/DBManager.js';
import WebGL from 'Utils/WebGL.js';
import {
	directionAngle,
	routeCellVisible,
	routeMarkAlpha,
	locationFrame,
	LOCATION_COLOR_FINAL,
	ROUTE_MARK_LIT_ALPHA
} from './NavigationFootstepDirection.js';
import _vertexShader from './NavigationFootstep.vs?raw';
import _fragmentShader from './NavigationFootstep.fs?raw';

let _program;
let _buffer;
let _gl = null;
let _selectedRoadIcon = 1;

// navi_grid images of the chosen style, by direction
const _grid = { textures: null, token: 0, loaded: 0 };
// location1-4.tga, by frame - 1
const _location = { textures: null, token: 0, loaded: 0 };

/**
 * Load a set of images; they replace the set's current ones only once all are on the GPU
 *
 * @param {WebGLRenderingContext} gl
 * @param {object} set _grid or _location
 * @param {Array<string>} paths
 */
function loadTextureSet(gl, set, paths) {
	const token = ++set.token;
	const loaded = new Array(paths.length).fill(null);
	let pending = paths.length;
	let failed = false;

	const finish = () => {
		if (--pending > 0) {
			return;
		}
		if (token !== set.token || failed) {
			loaded.forEach(texture => texture && gl.deleteTexture(texture));
			return;
		}
		freeTextureSet(gl, set);
		set.textures = loaded;
	};

	paths.forEach((path, index) => {
		Client.loadFile(
			path,
			buffer => {
				if (!buffer || token !== set.token) {
					failed = true;
					finish();
					return;
				}
				WebGL.texture(gl, buffer, texture => {
					if (texture) {
						loaded[index] = texture;
					} else {
						failed = true;
					}
					finish();
				});
			},
			() => {
				failed = true;
				finish();
			}
		);
	});
}

function freeTextureSet(gl, set) {
	if (set.textures) {
		set.textures.forEach(texture => texture && gl.deleteTexture(texture));
		set.textures = null;
	}
}

/**
 * The eight images of the chosen style, as CNavigationManager::BuildGridLabels names them
 */
function requestGridTextures(gl) {
	const style = Math.max(1, Math.min(8, Number(_selectedRoadIcon) || 1));
	if (!gl || _grid.loaded === style) {
		return;
	}
	_grid.loaded = style;
	const paths = [];
	for (let direction = 0; direction < 8; direction++) {
		paths.push(DB.INTERFACE_PATH + 'navigation_interface3/navi_grid' + style + '_' + direction + '.tga');
	}
	loadTextureSet(gl, _grid, paths);
}

function requestLocationTextures(gl) {
	if (!gl || _location.loaded) {
		return;
	}
	_location.loaded = 1;
	const paths = [1, 2, 3, 4].map(frame => DB.INTERFACE_PATH + 'navigation_interface3/location' + frame + '.tga');
	loadTextureSet(gl, _location, paths);
}

/**
 * One mark of the floor route: a route cell, or the destination
 */
class NavigationFootstep {
	/**
	 * @param {Float32Array} position cell x, cell y, height
	 * @param {object} mark
	 * @param {number} [mark.direction] 0-7, for a route cell
	 * @param {number} [mark.pathIndex] index of the cell in the route, for the running light
	 * @param {boolean} [mark.destination] the last cell of the route
	 * @param {Array<number>} [mark.color] rgb of the destination marker
	 */
	constructor(position, mark = {}) {
		this.position = position;
		this.destination = !!mark.destination;
		this.direction = mark.direction || 0;
		this.pathIndex = mark.pathIndex || 0;
		this.color = mark.color || LOCATION_COLOR_FINAL;
		this.angle = directionAngle(this.direction);
	}

	init() {
		this.ready = true;
	}

	free() {
		this.ready = false;
	}

	render(gl, tick) {
		if (!_program || !_buffer) {
			return;
		}

		const player = NavigationFootstep.playerCell ? NavigationFootstep.playerCell() : null;
		if (player && !routeCellVisible({ x: this.position[0], y: this.position[1] }, player)) {
			return;
		}

		const now = Date.now();
		let texture;
		if (this.destination) {
			texture = _location.textures ? _location.textures[locationFrame(now) - 1] : null;
			if (!texture) {
				return;
			}
		} else {
			texture = _grid.textures ? _grid.textures[this.direction] : null;
		}

		const uniform = _program.uniform;
		gl.uniform1f(uniform.uUseTexture, texture ? 1.0 : 0.0);
		if (texture) {
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, texture);
			gl.uniform1i(uniform.uDiffuse, 0);
		}
		gl.uniform3fv(uniform.uPosition, this.position);
		gl.uniform3fv(uniform.uTint, this.destination ? this.color : LOCATION_COLOR_FINAL);
		// A route image covers its cell, the destination two cells; only the drawn arrow is turned
		gl.uniform1f(uniform.uSize, this.destination ? 1.0 : texture ? 0.5 : 0.7);
		gl.uniform1f(uniform.uAngle, texture ? 0.0 : this.angle);
		gl.uniform1f(uniform.uAlpha, this.destination ? ROUTE_MARK_LIT_ALPHA : routeMarkAlpha(this.pathIndex, now));
		gl.uniform1f(uniform.uTick, tick || 0);
		gl.uniform1f(uniform.uIndex, this.pathIndex);

		gl.bindBuffer(gl.ARRAY_BUFFER, _buffer);
		gl.drawArrays(gl.TRIANGLES, 0, 6);
	}

	static init(gl) {
		_gl = gl;
		_program = WebGL.createShaderProgram(gl, _vertexShader, _fragmentShader);
		_buffer = gl.createBuffer();

		gl.bindBuffer(gl.ARRAY_BUFFER, _buffer);
		gl.bufferData(
			gl.ARRAY_BUFFER,
			new Float32Array([-1.0, -1.0, 1.0, -1.0, 1.0, 1.0, 1.0, 1.0, -1.0, 1.0, -1.0, -1.0]),
			gl.STATIC_DRAW
		);

		requestGridTextures(gl);
		requestLocationTextures(gl);
		NavigationFootstep.ready = true;
	}

	static free(gl) {
		freeTextureSet(gl, _grid);
		freeTextureSet(gl, _location);
		_grid.token++;
		_grid.loaded = 0;
		_location.token++;
		_location.loaded = 0;
		_gl = null;

		if (_program) {
			gl.deleteProgram(_program);
			_program = null;
		}

		if (_buffer) {
			gl.deleteBuffer(_buffer);
			_buffer = null;
		}

		NavigationFootstep.ready = false;
	}

	static setRoadIcon(index) {
		_selectedRoadIcon = Math.max(1, Math.min(8, Number(index) || 1));

		// The images of the previous style stay until the new ones are loaded
		if (_gl) {
			requestGridTextures(_gl);
		}
	}

	static beforeRender(gl, modelView, projection) {
		const uniform = _program.uniform;
		const attribute = _program.attribute;

		gl.useProgram(_program);
		gl.depthMask(false);
		gl.uniformMatrix4fv(uniform.uModelViewMat, false, modelView);
		gl.uniformMatrix4fv(uniform.uProjectionMat, false, projection);
		gl.uniform4fv(uniform.uColor, NavigationFootstep.color);
		gl.enableVertexAttribArray(attribute.aPosition);
		gl.bindBuffer(gl.ARRAY_BUFFER, _buffer);
		gl.vertexAttribPointer(attribute.aPosition, 2, gl.FLOAT, false, 2 * 4, 0);
	}

	static afterRender(gl) {
		gl.depthMask(true);
		gl.disableVertexAttribArray(_program.attribute.aPosition);
		gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
	}
}

/**
 * @var {function|null} returns the player's cell, set by the navigation window
 */
NavigationFootstep.playerCell = null;

NavigationFootstep.color = new Float32Array([1.0, 0.86, 0.1, 1.0]);
NavigationFootstep.renderBeforeEntities = true;

export default NavigationFootstep;
