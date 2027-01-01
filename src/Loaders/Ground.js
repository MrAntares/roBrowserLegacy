/**
 * Loaders/Ground.js
 *
 * Loaders for Gravity .gnd file (Ground)
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import BinaryReader from 'Utils/BinaryReader.js';
import glMatrix from 'Utils/gl-matrix.js';

/**
 * Import
 */
const { vec3, vec4 } = glMatrix;

/**
 * A lightmap channel as the client draws it: the client uploads the lightmaps as A4R4G4B4
 * (texture format 1, keeping the top four bits), which DX9 samples as n / 15. The
 * common half shadow (alpha 128) then darkens the ground to 136 / 255, not 128 / 255.
 *
 * @param {number} value 0-255
 * @return {number} 0-255
 */
export function lightmapTexel(value) {
	return (value >> 4) * 17;
}

/**
 * Ground class loader
 *
 * @param {ArrayBuffer} data - optional
 */
class GND {
	constructor(data) {
		if (data) {
			this.load(data);
		}
	}

	/**
	 * Load file
	 *
	 * @param {ArrayBuffer} data
	 */
	load(data) {
		this.fp = new BinaryReader(data);
		const header = this.fp.readBinaryString(4);

		if (header !== 'GRGN') {
			throw new Error(`GND::load() - Invalid header "${header}"`);
		}

		this.version = this.fp.readUByte() + this.fp.readUByte() / 10;
		this.width = this.fp.readULong();
		this.height = this.fp.readULong();
		this.zoom = this.fp.readFloat();

		this.parseTextures();
		this.parseLightmaps();

		this.tiles = this.parseTiles();
		this.surfaces = this.parseSurfaces();

		// Read water-related parameters (as the client reads them): a default record and the split of the map into
		// zones, then 1.8 a level per zone (the other values are the default's) and 1.9 a full record per zone
		if (this.version >= 1.8) {
			const readRecord = () => ({
				level: this.fp.readFloat() / 5,
				type: this.fp.readLong(),
				waveHeight: this.fp.readFloat() / 5,
				waveSpeed: this.fp.readFloat(),
				wavePitch: this.fp.readFloat(),
				animSpeed: this.fp.readLong()
			});
			const defaults = readRecord();
			this.water = { ...defaults };
			this.water.splitWidth = this.fp.readLong();
			this.water.splitHeight = this.fp.readLong();
			// The client lights the water with the map's ambient when the default type is 4;
			// 1.9 never sets that default (the client keeps it only for 1.8)
			this.water.ambientLit = this.version < 1.9 && this.water.type === 4;
			this.water.zones = [];
			const count = this.water.splitWidth * this.water.splitHeight;

			for (let i = 0; i < count; i++) {
				if (this.version >= 1.9) {
					this.water.zones.push(readRecord());
				} else {
					this.water.zones.push({ ...defaults, level: this.fp.readFloat() / 5 });
				}
			}
		}
	}

	/**
	 * Loading textures
	 */
	parseTextures() {
		let pos;
		let texture;

		const count = this.fp.readULong();
		const length = this.fp.readULong();
		const indexes = new Array(count);
		const textures = [];

		for (let i = 0, j = 0; i < count; ++i) {
			texture = this.fp.readBinaryString(length);
			pos = textures.indexOf(texture);

			if (pos === -1) {
				textures[j] = texture;
				pos = j;
				j++;
			}

			indexes[i] = pos;
		}

		this.textures = textures;
		this.textureIndexes = indexes;
	}

	/**
	 * Parse Lightmap
	 *
	 * @return lightmap[][]
	 */
	parseLightmaps() {
		// Load info
		const fp = this.fp;
		const count = fp.readLong();
		const per_cell_x = fp.readLong();
		const per_cell_y = fp.readLong();
		const size_cell = fp.readLong();
		const per_cell = per_cell_x * per_cell_y * size_cell;

		this.lightmap = {
			per_cell,
			count,
			data: new Uint8Array(fp.buffer, fp.view.byteOffset + fp.offset, count * per_cell * 4)
		};

		fp.seek(count * per_cell * 4, SEEK_CUR);
	}

	/**
	 * Parse Tiles
	 *
	 * @return Tiles[]
	 */
	parseTiles() {
		const fp = this.fp;

		const count = fp.readULong();
		const tiles = new Array(count);

		// Texture atlas stuff
		const ATLAS_COLS = Math.round(Math.sqrt(this.textures.length));
		const ATLAS_ROWS = Math.ceil(Math.sqrt(this.textures.length));
		const ATLAS_WIDTH = Math.pow(2, Math.ceil(Math.log(ATLAS_COLS * 258) / Math.log(2)));
		const ATLAS_HEIGHT = Math.pow(2, Math.ceil(Math.log(ATLAS_ROWS * 258) / Math.log(2)));
		const ATLAS_FACTOR_U = (ATLAS_COLS * 258) / ATLAS_WIDTH;
		const ATLAS_FACTOR_V = (ATLAS_ROWS * 258) / ATLAS_HEIGHT;
		const ATLAS_PX_U = 1 / 258;
		const ATLAS_PX_V = 1 / 258;

		function ATLAS_GENERATE(tile) {
			const u = tile.texture % ATLAS_COLS;
			const v = Math.floor(tile.texture / ATLAS_COLS);
			tile.u1 = ((u + tile.u1 * (1 - ATLAS_PX_U * 2) + ATLAS_PX_U) * ATLAS_FACTOR_U) / ATLAS_COLS;
			tile.u2 = ((u + tile.u2 * (1 - ATLAS_PX_U * 2) + ATLAS_PX_U) * ATLAS_FACTOR_U) / ATLAS_COLS;
			tile.u3 = ((u + tile.u3 * (1 - ATLAS_PX_U * 2) + ATLAS_PX_U) * ATLAS_FACTOR_U) / ATLAS_COLS;
			tile.u4 = ((u + tile.u4 * (1 - ATLAS_PX_U * 2) + ATLAS_PX_U) * ATLAS_FACTOR_U) / ATLAS_COLS;
			tile.v1 = ((v + tile.v1 * (1 - ATLAS_PX_V * 2) + ATLAS_PX_V) * ATLAS_FACTOR_V) / ATLAS_ROWS;
			tile.v2 = ((v + tile.v2 * (1 - ATLAS_PX_V * 2) + ATLAS_PX_V) * ATLAS_FACTOR_V) / ATLAS_ROWS;
			tile.v3 = ((v + tile.v3 * (1 - ATLAS_PX_V * 2) + ATLAS_PX_V) * ATLAS_FACTOR_V) / ATLAS_ROWS;
			tile.v4 = ((v + tile.v4 * (1 - ATLAS_PX_V * 2) + ATLAS_PX_V) * ATLAS_FACTOR_V) / ATLAS_ROWS;
		}

		// Read Tiles
		for (let i = 0; i < count; ++i) {
			tiles[i] = {
				u1: fp.readFloat(),
				u2: fp.readFloat(),
				u3: fp.readFloat(),
				u4: fp.readFloat(),
				v1: fp.readFloat(),
				v2: fp.readFloat(),
				v3: fp.readFloat(),
				v4: fp.readFloat(),
				texture: fp.readUShort(),
				light: fp.readUShort(),
				color: [fp.readUByte(), fp.readUByte(), fp.readUByte(), fp.readUByte()]
			};

			// Generate texture atlas only if having texture on the cell.
			tiles[i].texture = this.textureIndexes[tiles[i].texture];
			ATLAS_GENERATE(tiles[i]);
		}

		return tiles;
	}

	/**
	 * Parse GND surfaces
	 *
	 * @return Surfaces[]
	 */
	parseSurfaces() {
		const fp = this.fp;

		const count = this.width * this.height;
		const surfaces = new Array(count);

		for (let i = 0; i < count; ++i) {
			surfaces[i] = {
				height: [fp.readFloat() / 5, fp.readFloat() / 5, fp.readFloat() / 5, fp.readFloat() / 5],
				tile_up: fp.readLong(),
				tile_front: fp.readLong(),
				tile_right: fp.readLong()
			};
		}

		return surfaces;
	}

	/**
	 * Create a large image_data array with all lightmaps
	 *
	 * @param {boolean} [smooth=false] - when true, keep full 8-bit channels instead of A4R4G4B4 quantization
	 * @return {Uint8Array} pixels
	 */
	createLightmapImage(smooth = false) {
		let _x, _y, idx;

		const lightmap = this.lightmap;
		const count = lightmap.count;
		const data = lightmap.data;
		const per_cell = lightmap.per_cell;

		const width = Math.round(Math.sqrt(count));
		const height = Math.ceil(Math.sqrt(count));
		const _width = Math.pow(2, Math.ceil(Math.log(width * 8) / Math.log(2)));
		const _height = Math.pow(2, Math.ceil(Math.log(height * 8) / Math.log(2)));

		const out = new Uint8Array(_width * _height * 4);

		for (let i = 0; i < count; ++i) {
			const pos = i * 4 * per_cell;
			const x = (i % width) * 8;
			const y = ((i / width) | 0) * 8;

			for (_x = 0; _x < 8; ++_x) {
				for (_y = 0; _y < 8; ++_y) {
					idx = (x + _x + (y + _y) * _width) * 4;
					const r = data[pos + per_cell + (_x + _y * 8) * 3 + 0];
					const g = data[pos + per_cell + (_x + _y * 8) * 3 + 1];
					const b = data[pos + per_cell + (_x + _y * 8) * 3 + 2];
					const a = data[pos + (_x + _y * 8)];
					out[idx + 0] = smooth ? r : lightmapTexel(r);
					out[idx + 1] = smooth ? g : lightmapTexel(g);
					out[idx + 2] = smooth ? b : lightmapTexel(b);
					out[idx + 3] = smooth ? a : lightmapTexel(a);
				}
			}
		}

		return out;
	}

	/**
	 * Create a large image_data array with all tiles color
	 *
	 * @return {Uint8Array} pixels
	 */
	createTilesColorImage() {
		const width = this.width;
		const height = this.height;
		const surfaces = this.surfaces;
		const tiles = this.tiles;
		const data = new Uint8Array(width * height * 4);

		for (let y = 0; y < height; ++y) {
			for (let x = 0; x < width; ++x) {
				const cell = surfaces[x + y * width];

				// Check tile up
				if (cell.tile_up > -1) {
					// Colors are stored in BGRA format, convert to RGBA for WebGL
					const [b, g, r, a] = tiles[cell.tile_up].color;
					data.set([r, g, b, a], (x + y * width) * 4);
				} else {
					// The client lights a corner whose cell has no top with white
					data.set([255, 255, 255, 255], (x + y * width) * 4);
				}
			}
		}

		return data;
	}

	/**
	 * Light of each walkable cell, as RGB: the colour actors are drawn with
	 * (as the client lights them)
	 *
	 * Each walkable cell (two to a ground tile each way) averages five lightmap samples, its own
	 * and the four next to it; a sample is texel (1,1), (5,1), (1,5) or (5,5) of the tile's
	 * lightmap, after the quarter of the tile it is in. The light is RGB / 128 plus the shadow, scaled
	 * down so no channel goes over 1. A walkable cell above the ground's top by more than 2.5
	 * (0.5 here, heights being / 5), as on a bridge, stays white.
	 *
	 * @param {Float32Array} gatCells - GAT cells, 5 values each (4 heights, type)
	 * @param {number} gatWidth
	 * @param {number} gatHeight
	 * @returns {Float32Array} 3 values for each walkable cell, rows of 2 * width
	 */
	createLightingData(gatCells, gatWidth, gatHeight) {
		const width = this.width;
		const height = this.height;
		const columns = 2 * width;
		const rows = 2 * height;
		const out = new Float32Array(columns * rows * 3).fill(1);
		const data = this.lightmap.data;
		const perLightmap = this.lightmap.per_cell * 4;
		const surfaces = this.surfaces;
		const tiles = this.tiles;
		const SAMPLES = [9, 13, 41, 45];
		const OFFSETS = [
			[0, 0],
			[0, -1],
			[0, 1],
			[1, 0],
			[-1, 0]
		];

		// shadow and colour of one sample, white outside the map or without a lit top
		const sample = (column, row, rgba) => {
			if (column >= 0 && column >> 1 < width && row >= 0 && row >> 1 < height) {
				const surface = surfaces[(column >> 1) + (row >> 1) * width];
				if (surface.tile_up > -1) {
					const tile = tiles[surface.tile_up];
					if (tile && tile.light >= 0 && tile.light < this.lightmap.count) {
						const pixel = SAMPLES[(column & 1) + 2 * (row & 1)];
						const base = tile.light * perLightmap;
						rgba[0] += data[base + pixel];
						rgba[1] += data[base + 64 + pixel * 3];
						rgba[2] += data[base + 65 + pixel * 3];
						rgba[3] += data[base + 66 + pixel * 3];
						return;
					}
				}
			}
			rgba[0] += 255;
			rgba[1] += 255;
			rgba[2] += 255;
			rgba[3] += 255;
		};

		const sum = new Float32Array(4);
		for (let row = 0; row < rows; ++row) {
			for (let column = 0; column < columns; ++column) {
				let average = 0;
				if (gatCells && column < gatWidth && row < gatHeight) {
					const g = (column + row * gatWidth) * 5;
					average = (gatCells[g] + gatCells[g + 1] + gatCells[g + 2] + gatCells[g + 3]) * 0.25;
				}

				// highest corner of the ground tile (the smallest value: heights grow downwards)
				const surface = surfaces[(column >> 1) + (row >> 1) * width];
				const minimum = surface.tile_up > -1 ? Math.min(...surface.height) : Infinity;
				if (!(average >= minimum - 0.5)) {
					continue;
				}

				sum.fill(0);
				for (const [dx, dy] of OFFSETS) {
					sample(column + dx, row + dy, sum);
				}
				const shadow = sum[0] / 5 / 255;
				let red = (sum[1] / 5) * 0.0078125 + shadow;
				let green = (sum[2] / 5) * 0.0078125 + shadow;
				let blue = (sum[3] / 5) * 0.0078125 + shadow;
				const largest = Math.max(red, green, blue);
				if (largest > 1) {
					red /= largest;
					green /= largest;
					blue /= largest;
				}

				const o = (column + row * columns) * 3;
				out[o] = red;
				out[o + 1] = green;
				out[o + 2] = blue;
			}
		}
		return out;
	}

	/**
	 * Create ShadowMap data (only used to render shadow on Entities)
	 */
	createShadowmapData() {
		let i, j, index;

		const width = this.width;
		const height = this.height;
		const out = new Uint8Array(width * 8 * (height * 8));
		const data = this.lightmap.data;
		const per_cell = this.lightmap.per_cell;
		const tiles = this.tiles;
		const surfaces = this.surfaces;

		for (let y = 0; y < height; ++y) {
			for (let x = 0; x < width; ++x) {
				const cell = surfaces[x + y * width];

				if (cell.tile_up > -1) {
					index = tiles[cell.tile_up].light * 4 * per_cell;

					for (i = 0; i < 8; ++i) {
						for (j = 0; j < 8; ++j) {
							out[x * 8 + i + (y * 8 + j) * (width * 8)] = data[index + i + j * 8];
						}
					}
				}

				// If no ground, shadow should be 1.0
				else {
					for (i = 0; i < 8; ++i) {
						for (j = 0; j < 8; ++j) {
							out[x * 8 + i + (y * 8 + j) * (width * 8)] = 255;
						}
					}
				}
			}
		}

		return out;
	}

	/**
	 * Smooth ground normals
	 *
	 * @return normals[]
	 */
	getSmoothNormal() {
		let x, y, n;
		const surfaces = this.surfaces;
		const width = this.width;
		const height = this.height;
		const a = vec3.create();
		const b = vec3.create();
		const c = vec3.create();
		const d = vec3.create();

		const count = width * height;
		const tmp = new Array(count);
		const normals = new Array(count);
		const empty_vec = vec3.create();
		let cell;

		// Calculate normal for each cells
		for (y = 0; y < height; ++y) {
			for (x = 0; x < width; ++x) {
				tmp[x + y * width] = vec3.create();
				cell = surfaces[x + y * width];

				// Tile Up
				if (cell.tile_up > -1) {
					a[0] = (x + 0) * 2;
					a[1] = cell.height[0];
					a[2] = (y + 0) * 2;
					b[0] = (x + 1) * 2;
					b[1] = cell.height[1];
					b[2] = (y + 0) * 2;
					c[0] = (x + 1) * 2;
					c[1] = cell.height[3];
					c[2] = (y + 1) * 2;
					d[0] = (x + 0) * 2;
					d[1] = cell.height[2];
					d[2] = (y + 1) * 2;

					vec4.calcNormal(a, b, c, d, tmp[x + y * width]);
				}
			}
		}

		// Smooth normals
		for (y = 0; y < height; ++y) {
			for (x = 0; x < width; ++x) {
				n = normals[x + y * width] = [
					[0, 0, 0],
					[0, 0, 0],
					[0, 0, 0],
					[0, 0, 0]
				];

				// Up Left
				vec3.add(n[0], n[0], tmp[x + 0 + (y + 0) * width]);
				vec3.add(n[0], n[0], tmp[x - 1 + (y + 0) * width] || empty_vec);
				vec3.add(n[0], n[0], tmp[x - 1 + (y - 1) * width] || empty_vec);
				vec3.add(n[0], n[0], tmp[x + 0 + (y - 1) * width] || empty_vec);
				vec3.normalize(n[0], n[0]);

				// Up Right
				vec3.add(n[1], n[1], tmp[x + 0 + (y + 0) * width]);
				vec3.add(n[1], n[1], tmp[x + 1 + (y + 0) * width] || empty_vec);
				vec3.add(n[1], n[1], tmp[x + 1 + (y - 1) * width] || empty_vec);
				vec3.add(n[1], n[1], tmp[x + 0 + (y - 1) * width] || empty_vec);
				vec3.normalize(n[1], n[1]);

				// Bottom Right
				vec3.add(n[2], n[2], tmp[x + 0 + (y + 0) * width]);
				vec3.add(n[2], n[2], tmp[x + 1 + (y + 0) * width] || empty_vec);
				vec3.add(n[2], n[2], tmp[x + 1 + (y + 1) * width] || empty_vec);
				vec3.add(n[2], n[2], tmp[x + 0 + (y + 1) * width] || empty_vec);
				vec3.normalize(n[2], n[2]);

				// Bottom Left
				vec3.add(n[3], n[3], tmp[x + 0 + (y + 0) * width]);
				vec3.add(n[3], n[3], tmp[x - 1 + (y + 0) * width] || empty_vec);
				vec3.add(n[3], n[3], tmp[x - 1 + (y + 1) * width] || empty_vec);
				vec3.add(n[3], n[3], tmp[x + 0 + (y + 1) * width] || empty_vec);
				vec3.normalize(n[3], n[3]);
			}
		}

		return normals;
	}

	/**
	 * Compile GND file
	 *
	 * @param {object} waterInfo - the map's water: zones (level, waveHeight) split in splitWidth x splitHeight
	 * @return object export
	 */
	compile(waterInfo) {
		// Shortcut access
		const width = this.width,
			height = this.height;
		const surfaces = this.surfaces,
			tiles = this.tiles;

		// Normals
		const normals = this.getSmoothNormal();

		// Pre-defined vars
		let tile, cell_a, cell_b, n, h_a, h_b;
		let x, y;

		// Water, a vertex list per zone
		const zones = waterInfo.zones && waterInfo.zones.length ? waterInfo.zones : [waterInfo];
		const columns = zones.length > 1 ? waterInfo.splitWidth : 1;
		const rows = zones.length > 1 ? waterInfo.splitHeight : 1;
		const zoneWidth = Math.max(1, Math.floor(width / columns)),
			zoneHeight = Math.max(1, Math.floor(height / rows));
		const waterZone = (column, row) =>
			Math.min(Math.floor(column / zoneWidth), columns - 1) +
			Math.min(Math.floor(row / zoneHeight), rows - 1) * columns;
		const water = zones.map(() => []),
			mesh = [];

		// Lightmap Stuff
		const l = {};
		const lightmap = this.createLightmapImage();
		const l_count_w = Math.round(Math.sqrt(this.lightmap.count));
		const l_count_h = Math.ceil(Math.sqrt(this.lightmap.count));
		const l_width = Math.pow(2, Math.ceil(Math.log(l_count_w * 8) / Math.log(2)));
		const l_height = Math.pow(2, Math.ceil(Math.log(l_count_h * 8) / Math.log(2)));
		function lightmap_atlas(i) {
			l.u1 = (((i % l_count_w) + 0.125) / l_count_w) * ((l_count_w * 8) / l_width);
			l.u2 = (((i % l_count_w) + 0.875) / l_count_w) * ((l_count_w * 8) / l_width);
			l.v1 = ((((i / l_count_w) | 0) + 0.125) / l_count_h) * ((l_count_h * 8) / l_height);
			l.v2 = ((((i / l_count_w) | 0) + 0.875) / l_count_h) * ((l_count_h * 8) / l_height);
		}

		// Compiling mesh
		for (y = 0; y < height; ++y) {
			for (x = 0; x < width; ++x) {
				cell_a = surfaces[x + y * width];
				h_a = cell_a.height;

				// Check tile up
				if (cell_a.tile_up > -1) {
					tile = tiles[cell_a.tile_up];

					// Check if has texture
					n = normals[x + y * width];
					lightmap_atlas(tile.light);

					// The client gives a top tile its corners in the order 0 1 2 3 (x, x + 1, then the next row),
					// and draws them as a triangle strip: the cell splits on its 1-2 diagonal, not 0-3.
					// Where the 4 corners are not in one plane (cliff edges) the two splits differ in height.
					mesh.push(
						//      vec3 pos           |        vec3 normals          |     vec2 texcoords     |  vec2 lightcoord  |      vec2 tileCoords
						(x + 0) * 2,
						h_a[0],
						(y + 0) * 2,
						n[0][0],
						n[0][1],
						n[0][2],
						tile.u1,
						tile.v1,
						l.u1,
						l.v1,
						(x + 0.5) / width,
						(y + 0.5) / height,
						(x + 1) * 2,
						h_a[1],
						(y + 0) * 2,
						n[1][0],
						n[1][1],
						n[1][2],
						tile.u2,
						tile.v2,
						l.u2,
						l.v1,
						(x + 1.5) / width,
						(y + 0.5) / height,
						(x + 0) * 2,
						h_a[2],
						(y + 1) * 2,
						n[3][0],
						n[3][1],
						n[3][2],
						tile.u3,
						tile.v3,
						l.u1,
						l.v2,
						(x + 0.5) / width,
						(y + 1.5) / height,
						(x + 1) * 2,
						h_a[1],
						(y + 0) * 2,
						n[1][0],
						n[1][1],
						n[1][2],
						tile.u2,
						tile.v2,
						l.u2,
						l.v1,
						(x + 1.5) / width,
						(y + 0.5) / height,
						(x + 1) * 2,
						h_a[3],
						(y + 1) * 2,
						n[2][0],
						n[2][1],
						n[2][2],
						tile.u4,
						tile.v4,
						l.u2,
						l.v2,
						(x + 1.5) / width,
						(y + 1.5) / height,
						(x + 0) * 2,
						h_a[2],
						(y + 1) * 2,
						n[3][0],
						n[3][1],
						n[3][2],
						tile.u3,
						tile.v3,
						l.u1,
						l.v2,
						(x + 0.5) / width,
						(y + 1.5) / height
					);

					// The cell's zone gives the level, and the client draws the water
					// on a frame where a ground corner is below the wave's middle height. Keep every cell the
					// waves can reach; the shader drops the others each frame from the lowest corner.
					const zone = waterZone(x, y);
					const zoneLevel = zones[zone].level;
					const reach = zoneLevel - Math.abs(zones[zone].waveHeight);
					const lowest = Math.max(h_a[0], h_a[1], h_a[2], h_a[3]);

					if (lowest > reach) {
						// a texture covers 4x4 cells
						const u0 = (x & 3) * 0.25,
							v0 = (y & 3) * 0.25;
						const u1 = u0 + 0.25,
							v1 = v0 + 0.25;
						const diagonal = x + y;
						const x0 = x * 2,
							x1 = (x + 1) * 2,
							z0 = y * 2,
							z1 = (y + 1) * 2;
						water[zone].push(
							//  vec3 pos       | vec2 texcoords | lowest corner, the cell's x + y
							x0,
							zoneLevel,
							z0,
							u0,
							v0,
							lowest,
							diagonal,
							x1,
							zoneLevel,
							z0,
							u1,
							v0,
							lowest,
							diagonal,
							x1,
							zoneLevel,
							z1,
							u1,
							v1,
							lowest,
							diagonal,
							x1,
							zoneLevel,
							z1,
							u1,
							v1,
							lowest,
							diagonal,
							x0,
							zoneLevel,
							z1,
							u0,
							v1,
							lowest,
							diagonal,
							x0,
							zoneLevel,
							z0,
							u0,
							v0,
							lowest,
							diagonal
						);
					}
				}

				// Check tile front
				if (cell_a.tile_front > -1 && y + 1 < height) {
					tile = tiles[cell_a.tile_front];

					cell_b = surfaces[x + (y + 1) * width];
					h_b = cell_b.height;
					lightmap_atlas(tile.light);

					// The normal is +z in the client when below.heights[0] <= heights[2], else -z
					// (roBrowser's normals are the client's negated). The corners take the top colour of the
					// cells south (x) and south-east (x + 1).
					const frontNormal = h_b[0] <= h_a[2] ? -1.0 : 1.0;

					mesh.push(
						//      vec3 pos           |  vec3 normals     |    vec2 texcoords      |   vec2 lightcoord  |   vec2 tileCoords
						(x + 0) * 2,
						h_b[0],
						(y + 1) * 2,
						0.0,
						0.0,
						frontNormal,
						tile.u3,
						tile.v3,
						l.u1,
						l.v2,
						(x + 0.5) / width,
						(y + 1.5) / height,
						(x + 1) * 2,
						h_a[3],
						(y + 1) * 2,
						0.0,
						0.0,
						frontNormal,
						tile.u2,
						tile.v2,
						l.u2,
						l.v1,
						(x + 1.5) / width,
						(y + 1.5) / height,
						(x + 1) * 2,
						h_b[1],
						(y + 1) * 2,
						0.0,
						0.0,
						frontNormal,
						tile.u4,
						tile.v4,
						l.u2,
						l.v2,
						(x + 1.5) / width,
						(y + 1.5) / height,
						(x + 0) * 2,
						h_b[0],
						(y + 1) * 2,
						0.0,
						0.0,
						frontNormal,
						tile.u3,
						tile.v3,
						l.u1,
						l.v2,
						(x + 0.5) / width,
						(y + 1.5) / height,
						(x + 1) * 2,
						h_a[3],
						(y + 1) * 2,
						0.0,
						0.0,
						frontNormal,
						tile.u2,
						tile.v2,
						l.u2,
						l.v1,
						(x + 1.5) / width,
						(y + 1.5) / height,
						(x + 0) * 2,
						h_a[2],
						(y + 1) * 2,
						0.0,
						0.0,
						frontNormal,
						tile.u1,
						tile.v1,
						l.u1,
						l.v1,
						(x + 0.5) / width,
						(y + 1.5) / height
					);
				}

				// Check tile right
				if (cell_a.tile_right > -1 && x + 1 < width) {
					tile = tiles[cell_a.tile_right];

					cell_b = surfaces[x + 1 + y * width];
					h_b = cell_b.height;
					lightmap_atlas(tile.light);

					// +x in the client when right.heights[0] <= heights[2] (the client compares
					// with heights[2]); the corners take the top colour of the cells east (y) and south-east (y + 1)
					const rightNormal = h_b[0] <= h_a[2] ? -1.0 : 1.0;

					mesh.push(
						//      vec3 pos           |  vec3 normals    |    vec2 texcoords      |   vec2 lightcoord   |    vec2 tileCoords
						(x + 1) * 2,
						h_a[1],
						(y + 0) * 2,
						rightNormal,
						0.0,
						0.0,
						tile.u2,
						tile.v2,
						l.u2,
						l.v1,
						(x + 1.5) / width,
						(y + 0.5) / height,
						(x + 1) * 2,
						h_a[3],
						(y + 1) * 2,
						rightNormal,
						0.0,
						0.0,
						tile.u1,
						tile.v1,
						l.u1,
						l.v1,
						(x + 1.5) / width,
						(y + 1.5) / height,
						(x + 1) * 2,
						h_b[0],
						(y + 0) * 2,
						rightNormal,
						0.0,
						0.0,
						tile.u4,
						tile.v4,
						l.u2,
						l.v2,
						(x + 1.5) / width,
						(y + 0.5) / height,
						(x + 1) * 2,
						h_b[0],
						(y + 0) * 2,
						rightNormal,
						0.0,
						0.0,
						tile.u4,
						tile.v4,
						l.u2,
						l.v2,
						(x + 1.5) / width,
						(y + 0.5) / height,
						(x + 1) * 2,
						h_b[2],
						(y + 1) * 2,
						rightNormal,
						0.0,
						0.0,
						tile.u3,
						tile.v3,
						l.u1,
						l.v2,
						(x + 1.5) / width,
						(y + 1.5) / height,
						(x + 1) * 2,
						h_a[3],
						(y + 1) * 2,
						rightNormal,
						0.0,
						0.0,
						tile.u1,
						tile.v1,
						l.u1,
						l.v1,
						(x + 1.5) / width,
						(y + 1.5) / height
					);
				}
			}
		}

		// Return mesh informations
		return {
			width: this.width,
			height: this.height,
			textures: this.textures,

			lightmap: lightmap,
			lightmapRaw: this.createLightmapImage(true),
			lightmapSize: this.lightmap.count,
			tileColor: this.createTilesColorImage(),
			shadowMap: this.createShadowmapData(),

			mesh: new Float32Array(mesh),
			meshVertCount: mesh.length / 12,

			waterMesh: new Float32Array(water.flat()),
			waterVertCount: water.reduce((count, list) => count + list.length, 0) / 7,
			// the vertices of each zone, in order: [first, count]
			waterRanges: water.map((list, i) => [
				water.slice(0, i).reduce((count, other) => count + other.length, 0) / 7,
				list.length / 7
			])
		};
	}
}
/**
 * Export
 */
export default GND;
