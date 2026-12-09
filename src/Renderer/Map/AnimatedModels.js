/**
 * Renderer/Map/AnimatedModels.js
 *
 * Render animated RSM models on the map
 * These models have animation keyframes and need per-frame geometry updates
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Client from 'Core/Client.js';
import glMatrix from 'Utils/gl-matrix.js';
import WebGL from 'Utils/WebGL.js';
import GraphicsSettings from 'Preferences/Graphics.js';
import _vertexShader from './AnimatedModels.vs?raw';
import _fragmentShader from './AnimatedModels.fs?raw';
import OccluderFade from 'Renderer/Map/OccluderFade.js';
import { OPAQUE_REF, isAlphaTexture, setAlphaTest, viewDepth, drawSortedAlphaQueue } from 'Renderer/Map/ModelAlpha.js';
import RSM from 'Loaders/Model.js';
import { placementColor } from 'Renderer/Map/ModelLighting.js';
import { getClientRotationAtFrame } from 'Renderer/Effects/RsmEffect.js';

const mat3 = glMatrix.mat3;
const mat4 = glMatrix.mat4;
const vec3 = glMatrix.vec3;
const quat = glMatrix.quat;

/**
 * Scratchpads to evade GC (Garbage Collector)
 */
const _tempVec3 = vec3.create();
const _tempVec3Scale = vec3.create();
const _tempQuat = quat.create();
const _legacyCtx = { quat: new Float32Array(4) };
const _tempMat4 = mat4.create();
const _tempMat4Node = mat4.create();

/**
 * Shader program
 */
let _program = null;

/**
 * List of animated models
 */
let _animatedModels = [];

/**
 * Initialize shader program
 */
function init(gl) {
	_program = WebGL.createShaderProgram(gl, _vertexShader, OccluderFade.injectShader(_fragmentShader));

	_program.uniform = {
		uModelViewMat: gl.getUniformLocation(_program, 'uModelViewMat'),
		uProjectionMat: gl.getUniformLocation(_program, 'uProjectionMat'),
		uNormalMat: gl.getUniformLocation(_program, 'uNormalMat'),
		uLightDirection: gl.getUniformLocation(_program, 'uLightDirection'),
		uLightOpacity: gl.getUniformLocation(_program, 'uLightOpacity'),
		uLightAmbient: gl.getUniformLocation(_program, 'uLightAmbient'),
		uLightDiffuse: gl.getUniformLocation(_program, 'uLightDiffuse'),
		uLightEnv: gl.getUniformLocation(_program, 'uLightEnv'),
		uUnlit: gl.getUniformLocation(_program, 'uUnlit'),
		uFogUse: gl.getUniformLocation(_program, 'uFogUse'),
		uFogNear: gl.getUniformLocation(_program, 'uFogNear'),
		uFogFar: gl.getUniformLocation(_program, 'uFogFar'),
		uFogColor: gl.getUniformLocation(_program, 'uFogColor'),
		uDiffuse: gl.getUniformLocation(_program, 'uDiffuse'),
		uMatrixTexture: gl.getUniformLocation(_program, 'uMatrixTexture'),
		uLitMatrixTexture: gl.getUniformLocation(_program, 'uLitMatrixTexture'),
		uOccluderFadeMode: gl.getUniformLocation(_program, 'uOccluderFadeMode'),
		uOccluderFadeEye: gl.getUniformLocation(_program, 'uOccluderFadeEye'),
		uOccluderFadeFocus: gl.getUniformLocation(_program, 'uOccluderFadeFocus'),
		uOccluderFadeRadius: gl.getUniformLocation(_program, 'uOccluderFadeRadius'),
		uOccluderFadeOpacity: gl.getUniformLocation(_program, 'uOccluderFadeOpacity'),
		uOccluderFadeStrength: gl.getUniformLocation(_program, 'uOccluderFadeStrength')
	};

	_program.attribute = {
		aPosition: gl.getAttribLocation(_program, 'aPosition'),
		aNormal: gl.getAttribLocation(_program, 'aNormal'),
		aTextureCoord: gl.getAttribLocation(_program, 'aTextureCoord'),
		aAlpha: gl.getAttribLocation(_program, 'aAlpha'),
		aMatrixIndex: gl.getAttribLocation(_program, 'aMatrixIndex')
	};
}

/**
 * Free resources
 */
function free(gl) {
	for (let i = 0; i < _animatedModels.length; i++) {
		const model = _animatedModels[i];
		if (model.vao) {
			gl.deleteVertexArray(model.vao);
		}
		if (model.buffer) {
			gl.deleteBuffer(model.buffer);
		}
		if (model.matrixTexture) {
			gl.deleteTexture(model.matrixTexture);
		}
		if (model.litMatrixTexture && model.litMatrixTexture !== model.matrixTexture) {
			gl.deleteTexture(model.litMatrixTexture);
		}
		for (const tex in model.textureObjects) {
			if (model.textureObjects[tex]) {
				gl.deleteTexture(model.textureObjects[tex]);
			}
		}
	}
	_animatedModels = [];
}

/**
 * Precompute face flat normals in node model-space
 */
function precalcFlatNormals(node) {
	const faces = node.faces;
	const vertices = node.vertices;
	const normals = new Float32Array(faces.length * 3);

	for (let f = 0; f < faces.length; f++) {
		const face = faces[f];
		const v0 = vertices[face.vertidx[0]];
		const v1 = vertices[face.vertidx[1]];
		const v2 = vertices[face.vertidx[2]];

		const ax = v1[0] - v0[0];
		const ay = v1[1] - v0[1];
		const az = v1[2] - v0[2];
		const bx = v2[0] - v0[0];
		const by = v2[1] - v0[1];
		const bz = v2[2] - v0[2];

		let nx = ay * bz - az * by;
		let ny = az * bx - ax * bz;
		let nz = ax * by - ay * bx;

		let len = nx * nx + ny * ny + nz * nz;
		if (len > 0) {
			len = 1.0 / Math.sqrt(len);
			nx *= len;
			ny *= len;
			nz *= len;
		}

		const base = f * 3;
		normals[base] = nx;
		normals[base + 1] = ny;
		normals[base + 2] = nz;
	}

	return normals;
}

/**
 * Precompute smooth normals per smoothGroup in node model-space
 */
function precalcSmoothNormals(node, flatNormals) {
	const faces = node.faces;
	const vertices = node.vertices;
	const groupUsed = [];

	for (let f = 0; f < faces.length; f++) {
		const sg = faces[f].smoothGroup;
		if (sg !== undefined && sg >= 0 && sg < 32) {
			groupUsed[sg] = true;
		}
	}

	const groups = [];
	const numVerts = vertices.length;

	for (let j = 0; j < 32; j++) {
		if (!groupUsed[j]) {
			continue;
		}

		const norm = new Float32Array(numVerts * 3);
		groups[j] = norm;

		for (let v = 0; v < numVerts; v++) {
			let x = 0;
			let y = 0;
			let z = 0;

			for (let f = 0; f < faces.length; f++) {
				const face = faces[f];
				if (
					face.smoothGroup === j &&
					(face.vertidx[0] === v || face.vertidx[1] === v || face.vertidx[2] === v)
				) {
					const base = f * 3;
					x += flatNormals[base];
					y += flatNormals[base + 1];
					z += flatNormals[base + 2];
				}
			}

			let len = x * x + y * y + z * z;
			if (len > 0) {
				len = 1.0 / Math.sqrt(len);
				x *= len;
				y *= len;
				z *= len;
			}
			const l = v * 3;
			norm[l] = x;
			norm[l + 1] = y;
			norm[l + 2] = z;
		}
	}

	return groups;
}

function isNodeStatic(node) {
	return (
		(!node.rotKeyframes || node.rotKeyframes.length === 0) &&
		(!node.posKeyframes || node.posKeyframes.length === 0) &&
		(!node.scaleKeyFrames || node.scaleKeyFrames.length === 0)
	);
}

/**
 * Add an animated model
 */
function add(gl, modelData) {
	if (!modelData || !modelData.nodes || modelData.nodes.length === 0) {
		return;
	}

	if (!_program) {
		init(gl);
	}

	// Deserialize instances
	const instances = [];
	for (let i = 0; i < modelData.instances.length; i++) {
		const instArray = modelData.instances[i];
		const matrix = mat4.create();
		for (let j = 0; j < 16; j++) {
			matrix[j] = instArray[j];
		}
		instances.push(matrix);
	}

	// Deserialize nodes - convert arrays to Float32Arrays
	const nodes = [];
	let totalAnimationLength = 0;
	let hasAnyAnimation = false;

	for (let n = 0; n < modelData.nodes.length; n++) {
		const srcNode = modelData.nodes[n];
		if (!isNodeStatic(srcNode)) {
			hasAnyAnimation = true;
		}
		const node = {
			name: srcNode.name,
			parentname: srcNode.parentname,
			is_only: srcNode.is_only,
			textures: srcNode.textures,
			vertices: srcNode.vertices,
			tvertices: new Float32Array(srcNode.tvertices),
			faces: srcNode.faces,
			pos: new Float32Array(srcNode.pos),
			rotangle: srcNode.rotangle,
			rotaxis: new Float32Array(srcNode.rotaxis),
			scale: new Float32Array(srcNode.scale),
			offset: new Float32Array(srcNode.offset),
			mat3: new Float32Array(srcNode.mat3),
			rotKeyframes: srcNode.rotKeyframes || [],
			posKeyframes: srcNode.posKeyframes || [],
			scaleKeyFrames: srcNode.scaleKeyFrames || [],
			textureAnimations: srcNode.textureAnimations || null,
			baseMatrix: srcNode.baseMatrix ? new Float32Array(srcNode.baseMatrix) : null,
			_isStatic: !hasAnyAnimation,
			_index: n,
			_cache: {
				local: mat4.create(),
				final: mat4.create(),
				// Cache for instances final matrices
				instances: new Array(instances.length)
			}
		};
		// Pre-calculate local matrix for static nodes
		if (node._isStatic) {
			const local = mat4.create();
			mat4.identity(local);
			mat4.translate(local, local, node.pos);
			mat4.rotate(local, local, node.rotangle, node.rotaxis);
			mat4.scale(local, local, node.scale);
			node._staticLocalMatrix = local;
		}
		// Initialize instance cache
		for (let k = 0; k < instances.length; k++) {
			node._cache.instances[k] = mat4.create();
		}

		if (node.rotKeyframes) {
			for (let rk = 0; rk < node.rotKeyframes.length; rk++) {
				const kf = node.rotKeyframes[rk];
				totalAnimationLength = Math.max(totalAnimationLength, kf.frame || 0);

				if (kf.q) {
					kf._quat = quat.fromValues(kf.q[0], kf.q[1], kf.q[2], kf.q[3]);
				}
			}
		}

		if (node.posKeyframes) {
			for (let pk = 0; pk < node.posKeyframes.length; pk++) {
				const kf = node.posKeyframes[pk];
				totalAnimationLength = Math.max(totalAnimationLength, kf.frame || 0);
				kf._vec = vec3.fromValues(kf.px, kf.py, kf.pz);
			}
		}

		if (node.scaleKeyFrames) {
			for (let sk = 0; sk < node.scaleKeyFrames.length; sk++) {
				const kf = node.scaleKeyFrames[sk];

				totalAnimationLength = Math.max(totalAnimationLength, kf.Frame || 0);
				kf._vec = vec3.fromValues(kf.Scale[0], kf.Scale[1], kf.Scale[2]);
			}
		}

		const suffixMat = mat4.create();
		mat4.identity(suffixMat);
		if (!node.is_only) {
			mat4.translate(suffixMat, suffixMat, node.offset);
		}
		mat4.multiply(suffixMat, suffixMat, mat3.toMat4(node.mat3, _tempMat4Node));
		node._cachedSuffix = suffixMat;

		nodes.push(node);
	}

	// RSM2 (C3dNodeV2::Initialize): a node's transform within its parent, its whole one with the parent's taken out
	for (const node of nodes) {
		if (!node.baseMatrix) {
			continue;
		}
		const parent = node.parentname && node.parentname !== node.name && nodes.find(n => n.name === node.parentname);
		node._rsm2Local = mat4.create();
		if (parent && parent.baseMatrix) {
			mat4.invert(node._rsm2Local, parent.baseMatrix);
			mat4.multiply(node._rsm2Local, node._rsm2Local, node.baseMatrix);
		} else {
			mat4.copy(node._rsm2Local, node.baseMatrix);
		}
	}

	// the RSM's own animLen: 0 stays on frame 0, as C3dActorV1/V2::Update leave it (playbackFrame)
	const animLen = modelData.animLen || 0;

	// Build Mesh Layout Plan (Group by Texture -> Node -> Instance)
	// This prevents rebuilding the array structure every frame.
	const textureGroups = {};
	let totalFloats = 0;
	const instanceFlags = modelData.instanceFlags || [];

	// Precompute normals for all nodes
	for (let n = 0; n < nodes.length; n++) {
		const node = nodes[n];
		node._flatNormals = precalcFlatNormals(node);
		if (modelData.shadeType === 2) {
			node._smoothGroups = precalcSmoothNormals(node, node._flatNormals);
		}
	}

	// Calculate size per texture
	// Iterate all nodes to find which textures they use and how many faces
	for (let n = 0; n < nodes.length; n++) {
		const node = nodes[n];
		// Count faces per texture for this node
		const facesPerTex = {};
		for (let f = 0; f < node.faces.length; f++) {
			const tid = node.textures[node.faces[f].texid];
			if (!facesPerTex[tid]) {
				facesPerTex[tid] = 0;
			}
			facesPerTex[tid]++;
		}

		// Add to global texture groups, one per texture and placement flag ("texture:flag", ModelAlpha.js)
		for (const tid in facesPerTex) {
			// For every instance of this node
			for (let inst = 0; inst < instances.length; inst++) {
				const vertCount = facesPerTex[tid] * 3; // 3 verts per face
				const floatCount = vertCount * 10; // 10 floats per vert (3 pos, 3 norm, 2 uv, 1 alpha, 1 matrixIndex)
				const flag = instanceFlags[inst] ? 1 : 0;
				const key = tid + ':' + flag;
				if (!textureGroups[key]) {
					textureGroups[key] = { count: 0, flag, writePlan: [] };
				}

				// Create a write instruction
				textureGroups[key].writePlan.push({
					nodeIndex: n,
					instanceIndex: inst,
					faceCount: facesPerTex[tid],
					targetOffset: 0 // Will be calculated below
				});

				textureGroups[key].count += vertCount;
				totalFloats += floatCount;
			}
		}
	}

	let currentOffset = 0;
	const meshInfos = [];

	for (const tid in textureGroups) {
		const group = textureGroups[tid];
		const startOffset = currentOffset;

		// Record where each sub-mesh writes
		for (let wp = 0; wp < group.writePlan.length; wp++) {
			const plan = group.writePlan[wp];
			plan.targetOffset = currentOffset;
			currentOffset += plan.faceCount * 3 * 10;
		}

		meshInfos.push({
			textureIdx: parseInt(tid),
			alphaTexture: isAlphaTexture(modelData.textures[parseInt(tid)]),
			flag: group.flag,
			vertOffset: startOffset / 10,
			vertCount: (currentOffset - startOffset) / 10
		});
	}

	// Build static model-space geometry once into Float32Array
	const staticBuffer = new Float32Array(totalFloats);
	const numInstances = instances.length;
	// the parts whose texture coordinates move (RSM 2.3 texture animation), rewritten each frame
	const uvPlans = [];
	const uvTextures = new Set();
	// the alpha queue's entries, one per node, placement and texture
	const alphaParts = [];

	for (const tid in textureGroups) {
		const group = textureGroups[tid];
		const plans = group.writePlan;
		const textureId = parseInt(tid);

		for (let p = 0; p < plans.length; p++) {
			const plan = plans[p];
			const node = nodes[plan.nodeIndex];
			const matrixIndex = plan.nodeIndex * numInstances + plan.instanceIndex;

			writeNodeGeometry(
				node,
				textureId,
				plan.targetOffset,
				staticBuffer,
				modelData.alpha,
				matrixIndex,
				modelData.shadeType
			);

			if (node.textureAnimations && nodeAnimatesTexture(node, textureId)) {
				uvPlans.push({ node, textureId, instanceIndex: plan.instanceIndex, offset: plan.targetOffset });
				uvTextures.add(textureId);
			}

			// the client sorts its alpha queue node by node and placement by placement, on the first vertex
			if (isAlphaTexture(modelData.textures[textureId])) {
				const o = plan.targetOffset;
				alphaParts.push({
					textureIdx: textureId,
					flag: group.flag,
					vertOffset: o / 10,
					vertCount: plan.faceCount * 3,
					node,
					instanceIndex: plan.instanceIndex,
					sortPos: [staticBuffer[o], staticBuffer[o + 1], staticBuffer[o + 2]],
					alphaEntry: null
				});
			}
		}
	}

	// Matrices wrap over several rows: a single row wider than MAX_TEXTURE_SIZE
	// (8192 on many GPUs) is rejected and the models draw as stray polygons
	const totalMatrices = nodes.length * numInstances;
	const matricesPerRow = Math.min(totalMatrices, Math.floor(gl.getParameter(gl.MAX_TEXTURE_SIZE) / 4));
	const matrixTexWidth = matricesPerRow * 4;
	const matrixTexHeight = Math.ceil(totalMatrices / matricesPerRow);
	const matrixData = new Float32Array(matrixTexWidth * matrixTexHeight * 4);

	// Create float matrix texture
	const matrixTexture = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, matrixTexture);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, matrixTexWidth, matrixTexHeight, 0, gl.RGBA, gl.FLOAT, matrixData);
	gl.bindTexture(gl.TEXTURE_2D, null);

	// Create Model Object
	const animModel = {
		filename: modelData.filename,
		animLen: animLen,
		fps: modelData.frameRatePerSecond || 30,
		shadeType: modelData.shadeType,
		alpha: modelData.alpha,
		textures: modelData.textures,
		instances: instances,
		nodes: nodes,
		box: {
			center: new Float32Array(modelData.box.center),
			max: new Float32Array(modelData.box.max),
			min: new Float32Array(modelData.box.min),
			offset: new Float32Array(modelData.box.offset),
			range: new Float32Array(modelData.box.range)
		},
		textureObjects: {},

		// WebGL & Matrices
		buffer: gl.createBuffer(),
		matrixTexture: matrixTexture,
		matrixData: matrixData,
		matrixTexWidth: matrixTexWidth,
		matrixTexHeight: matrixTexHeight,
		meshInfos: meshInfos,
		alphaParts: alphaParts,

		// Playback (C3dActorV1/V2::Update): each placement's type and speed, and the frame it shows
		major: modelData.major || 1,
		instancePlayback: modelData.instancePlayback || [],
		// each placement's colour (C3dActor::color), carried in the matrices' unused fourth row (AnimatedModels.vs)
		instanceColors: instances.map((_, i) =>
			placementColor(
				modelData.instanceColors && modelData.instanceColors[i] !== undefined ? modelData.instanceColors[i] : -1
			)
		),
		instanceFrames: new Array(instances.length).fill(-1),
		startTick: -1,
		staticBuffer: uvPlans.length ? staticBuffer : null,
		uvPlans: uvPlans,
		uvTextures: uvTextures,

		// State
		lastFrame: -1,
		lastAnimFrame: -1,
		staticModel: !hasAnyAnimation,
		_nodeMap: {},
		_globalMatrices: new Array(nodes.length)
	};

	animModel._boxMat = mat4.create();
	mat4.identity(animModel._boxMat);
	mat4.translate(animModel._boxMat, animModel._boxMat, [
		-animModel.box.center[0],
		-animModel.box.max[1],
		-animModel.box.center[2]
	]);

	// Cache Node Map
	for (let n = 0; n < nodes.length; n++) {
		animModel._nodeMap[nodes[n].name] = nodes[n];
		animModel._globalMatrices[n] = mat4.create();
	}

	// Upload static geometry buffer once with gl.STATIC_DRAW
	gl.bindBuffer(gl.ARRAY_BUFFER, animModel.buffer);
	gl.bufferData(gl.ARRAY_BUFFER, staticBuffer, gl.STATIC_DRAW);

	// Load textures
	for (let t = 0; t < modelData.textures.length; t++) {
		const texturePath = 'data\\texture\\' + modelData.textures[t];
		loadTexture(gl, animModel, texturePath, t);
	}

	animModel.vao = gl.createVertexArray();
	gl.bindVertexArray(animModel.vao);

	gl.bindBuffer(gl.ARRAY_BUFFER, animModel.buffer);

	const attribute = _program.attribute;
	const stride = 40; // 10 floats * 4 bytes

	gl.enableVertexAttribArray(attribute.aPosition);
	gl.vertexAttribPointer(attribute.aPosition, 3, gl.FLOAT, false, stride, 0);

	gl.enableVertexAttribArray(attribute.aNormal);
	gl.vertexAttribPointer(attribute.aNormal, 3, gl.FLOAT, false, stride, 12);

	gl.enableVertexAttribArray(attribute.aTextureCoord);
	gl.vertexAttribPointer(attribute.aTextureCoord, 2, gl.FLOAT, false, stride, 24);

	gl.enableVertexAttribArray(attribute.aAlpha);
	gl.vertexAttribPointer(attribute.aAlpha, 1, gl.FLOAT, false, stride, 32);

	gl.enableVertexAttribArray(attribute.aMatrixIndex);
	gl.vertexAttribPointer(attribute.aMatrixIndex, 1, gl.FLOAT, false, stride, 36);

	gl.bindVertexArray(null);

	_animatedModels.push(animModel);

	// Force first update to calculate and upload initial matrices
	updateModelBuffer(gl, animModel, 0, true);

	// C3dActor::Assign animates to frame 0 and Prepare lights the faces once from that pose (ModelLighting.cpp):
	// keep frame 0's matrices for the lighting while the model moves. A model that never moves shares its texture.
	animModel.litMatrixTexture = matrixTexture;
	if (hasAnyAnimation) {
		animModel.litMatrixTexture = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, animModel.litMatrixTexture);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.RGBA32F,
			matrixTexWidth,
			matrixTexHeight,
			0,
			gl.RGBA,
			gl.FLOAT,
			animModel.matrixData
		);
		gl.bindTexture(gl.TEXTURE_2D, null);
	}
}

/**
 * Load a texture for a model
 */
function loadTexture(gl, model, path, index) {
	Client.loadFile(
		path,
		function (data) {
			// in the client's 16-bit format (TextureCache::Create)
			WebGL.worldTexture(gl, data, isAlphaTexture(path), function (texture) {
				// moving texture coordinates repeat the texture (the client draws them with a wrapping sampler)
				if (model.uvTextures && model.uvTextures.has(index)) {
					gl.bindTexture(gl.TEXTURE_2D, texture);
					gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
					gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
					gl.bindTexture(gl.TEXTURE_2D, null);
				}
				model.textureObjects[index] = texture;
			});
		},
		function () {
			// Texture not found, use a placeholder
			model.textureObjects[index] = null;
		}
	);
}

// Before an RSM2 track's first key the client blends from the node's base pose at frame 0 (ModelPositionTrack,
// ModelRotationTrack, ModelScaleTrack::Sample): `start` is that base value. Without it, the first key holds.
export function getPositionAtFrame(keyframes, frame, out, start) {
	if (!keyframes || keyframes.length === 0) {
		return null;
	}
	if (keyframes.length === 1) {
		return keyframes[0]._vec;
	}
	if (frame < keyframes[0].frame) {
		return start && keyframes[0].frame > 0
			? vec3.lerp(out, start, keyframes[0]._vec, frame / keyframes[0].frame)
			: keyframes[0]._vec;
	}

	let prev = keyframes[0],
		next = null;
	for (let i = 0; i < keyframes.length; i++) {
		if (keyframes[i].frame > frame) {
			next = keyframes[i];
			break;
		}
		prev = keyframes[i];
	}

	if (!next) {
		return prev._vec;
	}
	const t = (frame - prev.frame) / (next.frame - prev.frame);
	return vec3.lerp(out, prev._vec, next._vec, t);
}

export function getRotationAtFrame(keyframes, frame, out, start) {
	if (!keyframes || keyframes.length === 0) {
		return null;
	}
	if (keyframes.length === 1) {
		return keyframes[0]._quat;
	}
	if (frame < keyframes[0].frame) {
		return start && keyframes[0].frame > 0
			? quat.slerp(out, start, keyframes[0]._quat, frame / keyframes[0].frame)
			: keyframes[0]._quat;
	}

	let prev = keyframes[0],
		next = null;
	for (let i = 0; i < keyframes.length; i++) {
		if (keyframes[i].frame > frame) {
			next = keyframes[i];
			break;
		}
		prev = keyframes[i];
	}

	if (!next) {
		return prev._quat;
	}
	const t = (frame - prev.frame) / (next.frame - prev.frame);
	return quat.slerp(out, prev._quat, next._quat, t);
}

export function getScaleAtFrame(keyframes, frame, out, start) {
	if (!keyframes || keyframes.length === 0) {
		return null;
	}
	if (keyframes.length === 1) {
		return keyframes[0]._vec;
	}

	const f0 = typeof keyframes[0].Frame !== 'undefined' ? keyframes[0].Frame : keyframes[0].frame;
	if (frame < f0) {
		return start && f0 > 0 ? vec3.lerp(out, start, keyframes[0]._vec, frame / f0) : keyframes[0]._vec;
	}

	let prev = keyframes[0],
		next = null;
	for (let i = 0; i < keyframes.length; i++) {
		const f = typeof keyframes[i].Frame !== 'undefined' ? keyframes[i].Frame : keyframes[i].frame;
		if (f > frame) {
			next = keyframes[i];
			break;
		}
		prev = keyframes[i];
	}

	if (!next) {
		return prev._vec;
	}

	const fPrev = typeof prev.Frame !== 'undefined' ? prev.Frame : prev.frame;
	const fNext = typeof next.Frame !== 'undefined' ? next.Frame : next.frame;

	const t = (frame - fPrev) / (fNext - fPrev);
	return vec3.lerp(out, prev._vec, next._vec, t);
}

/**
 * The keyframe a placement shows (C3dActorV1/V2::Update and Animate). Type 1 plays once, 2 loops, anything
 * else stays on frame 0. RSM2 runs on the clock: elapsed ms times the speed, in frames at the model's
 * fps, restarting after animLen frames. RSM1 moves on by trunc(speed / 3 * 100) frames at each update
 * (a 16 ms game tick), back to 0 once past animLen.
 *
 * @param {object} model - major, fps, animLen
 * @param {object} playback - type, speed
 * @param {number} elapsed - ms since the model was placed
 * @return {number} frame
 */
function playbackFrame(model, playback, elapsed) {
	if (!playback || (playback.type !== 1 && playback.type !== 2)) {
		return 0;
	}
	const length = model.animLen || 0;

	if (model.major >= 2) {
		const fps = model.fps || 0;
		const duration = fps > 0 ? (1000 * length) / fps : 0;
		let ms = Math.floor(elapsed * playback.speed);
		if (duration <= 0 || ms < 0) {
			return 0;
		}
		ms = playback.type === 1 ? Math.min(ms, Math.floor(duration - 1)) : ms % duration;
		return (fps * Math.floor(ms)) / 1000;
	}

	const step = Math.trunc((playback.speed / 3) * 100);
	if (step <= 0 || length <= 0) {
		return 0;
	}
	// one update a game tick: InitTimer(60) keeps an integer frameFreq of 16 ms (Timer.cpp)
	const updates = Math.floor(elapsed / 16);
	if (playback.type === 1) {
		return Math.min(updates * step, length - 1);
	}
	return (updates % Math.ceil(length / step)) * step;
}

/**
 * Whether a node animates the texture coordinates of the faces drawn with a texture
 */
function nodeAnimatesTexture(node, textureId) {
	for (const slot in node.textureAnimations) {
		if (node.textures[slot] === textureId) {
			return true;
		}
	}
	return false;
}

/**
 * ModelTextureChannels::Sample: each channel (u offset, v offset, u scale, v scale, rotation) between its
 * keys, the last value after the last key
 *
 * @param {object} channels - {channel: [{frame, value}]}
 * @param {number} frame
 * @param {Array<number>} out - [0, 0, 1, 1, 0] when no key moves it
 */
function sampleTextureChannels(channels, frame, out) {
	out[0] = 0;
	out[1] = 0;
	out[2] = 1;
	out[3] = 1;
	out[4] = 0;

	for (let channel = 0; channel < 5; ++channel) {
		const keys = channels[channel];
		if (!keys || keys.length === 0) {
			continue;
		}
		const last = keys[keys.length - 1];
		if (frame >= last.frame || keys.length === 1) {
			out[channel] = keys.length === 1 && frame < last.frame ? keys[0].value : last.value;
			continue;
		}
		let next = 1;
		while (next < keys.length && frame >= keys[next].frame) {
			++next;
		}
		const previous = keys[next - 1];
		const amount = (frame - previous.frame) / (keys[next].frame - previous.frame);
		out[channel] = (1 - amount) * previous.value + amount * keys[next].value;
	}
	return out;
}

/**
 * TransformModelUV: rotate around the texture centre, scale, then offset
 *
 * @param {number} u
 * @param {number} v
 * @param {Array<number>} t - sampled channels
 * @param {Array<number>} out - [u, v]
 */
function transformUV(u, v, t, out) {
	const cos = Math.cos(t[4]);
	const sin = Math.sin(t[4]);
	out[0] = (cos * (u - 0.5) - sin * (v - 0.5)) * t[2] + 0.5 + t[0];
	out[1] = (sin * (u - 0.5) + cos * (v - 0.5)) * t[3] + 0.5 + t[1];
	return out;
}

const _uvChannels = [0, 0, 1, 1, 0];
const _uv = [0, 0];

/**
 * Rewrite the moving texture coordinates of a model for its placements' frames and upload them
 */
function updateTextureAnimation(gl, model) {
	const buffer = model.staticBuffer;

	gl.bindBuffer(gl.ARRAY_BUFFER, model.buffer);
	for (let p = 0; p < model.uvPlans.length; p++) {
		const plan = model.uvPlans[p];
		const node = plan.node;
		const frame = model.instanceFrames[plan.instanceIndex];
		let o = plan.offset;
		const start = o;

		for (let f = 0; f < node.faces.length; f++) {
			const face = node.faces[f];
			if (node.textures[face.texid] !== plan.textureId) {
				continue;
			}
			const channels = node.textureAnimations[face.texid];
			if (channels) {
				sampleTextureChannels(channels, frame, _uvChannels);
			}
			for (let vi = 0; vi < 3; vi++) {
				const tIdx = face.tvertidx[vi];
				const u = node.tvertices[tIdx * 6 + 4];
				const v = node.tvertices[tIdx * 6 + 5];
				if (channels) {
					transformUV(u, v, _uvChannels, _uv);
					buffer[o + 6] = _uv[0];
					buffer[o + 7] = _uv[1];
				}
				o += 10;
			}
		}
		gl.bufferSubData(gl.ARRAY_BUFFER, start * 4, buffer, start, o - start);
	}
	gl.bindBuffer(gl.ARRAY_BUFFER, null);
}

/**
 * Write static geometry (model space positions, precomputed normals, UVs, alpha, matrixIndex)
 */
function writeNodeGeometry(node, textureId, offset, buffer, alpha, matrixIndex, shadeType) {
	const faces = node.faces;
	const vertices = node.vertices;
	const tvertices = node.tvertices;
	const textures = node.textures;
	const flatNormals = node._flatNormals;
	const smoothGroups = node._smoothGroups;
	const isSmooth = shadeType === 2 && smoothGroups;

	let o = offset;

	for (let f = 0; f < faces.length; f++) {
		const face = faces[f];
		if (textures[face.texid] !== textureId) {
			continue;
		}

		let fnx = 0;
		let fny = 0;
		let fnz = 0;
		let smoothNorm = null;

		if (isSmooth && face.smoothGroup !== undefined && smoothGroups[face.smoothGroup]) {
			smoothNorm = smoothGroups[face.smoothGroup];
		} else {
			const fBase = f * 3;
			fnx = flatNormals[fBase];
			fny = flatNormals[fBase + 1];
			fnz = flatNormals[fBase + 2];
		}

		for (let vi = 0; vi < 3; vi++) {
			const vIdx = face.vertidx[vi];
			const tIdx = face.tvertidx[vi];

			// Model-space original position
			buffer[o++] = vertices[vIdx][0];
			buffer[o++] = vertices[vIdx][1];
			buffer[o++] = vertices[vIdx][2];

			// Precomputed model-space normal
			if (smoothNorm) {
				const nBase = vIdx * 3;
				buffer[o++] = smoothNorm[nBase];
				buffer[o++] = smoothNorm[nBase + 1];
				buffer[o++] = smoothNorm[nBase + 2];
			} else {
				buffer[o++] = fnx;
				buffer[o++] = fny;
				buffer[o++] = fnz;
			}

			// UV
			buffer[o++] = tvertices[tIdx * 6 + 4];
			buffer[o++] = tvertices[tIdx * 6 + 5];

			// Alpha, with the half-light flag (RSM.vertexAlpha)
			buffer[o++] = RSM.vertexAlpha(alpha, tvertices, tIdx, shadeType);

			// Matrix index for GPU skinning
			buffer[o++] = matrixIndex;
		}
	}
}

/**
 * C3dNodeV2::Animate: the scale keys', then the rotation keys' (or, without any, the node's own transform),
 * then the position keys' translation (or the node's own); the parent's is chained in after
 *
 * @param {object} node
 * @param {number} frame
 * @param {mat4} out
 * @return {mat4} out
 */
function rsm2NodeTransform(node, frame, out) {
	const local = node._rsm2Local;
	if (!node._rsm2Base) {
		const rot = quat.create();
		quat.fromMat3(rot, mat3.fromMat4(mat3.create(), local));
		quat.normalize(rot, rot);
		node._rsm2Base = {
			rotation: rot,
			position: vec3.fromValues(local[12], local[13], local[14]),
			scale: vec3.fromValues(1, 1, 1)
		};
	}
	const base = node._rsm2Base;
	const rotation = getRotationAtFrame(node.rotKeyframes, frame, _tempQuat, base.rotation);
	if (rotation) {
		mat4.fromQuat(out, rotation);
	} else {
		mat4.copy(out, local);
	}
	const scale = getScaleAtFrame(node.scaleKeyFrames, frame, _tempVec3Scale, base.scale);
	if (scale) {
		mat4.scale(out, out, scale);
	}
	const position = getPositionAtFrame(node.posKeyframes, frame, _tempVec3, base.position);
	out[12] = position ? position[0] : local[12];
	out[13] = position ? position[1] : local[13];
	out[14] = position ? position[2] : local[14];
	return out;
}

/**
 * The node matrices at a frame (model space, box-centred), into finals
 */
function computeNodeFinals(model, frame, finals) {
	const nodeMap = model._nodeMap;
	const globalMatrices = model._globalMatrices;

	for (let n = 0; n < model.nodes.length; n++) {
		const node = model.nodes[n];
		const globalMatrix = globalMatrices[n];

		// Parent Transform
		if (node.parentname && nodeMap[node.parentname] && node.parentname !== node.name) {
			const parentIdx = nodeMap[node.parentname]._index;
			mat4.copy(globalMatrix, globalMatrices[parentIdx]);
		} else {
			mat4.identity(globalMatrix);
		}

		// Local Transform
		if (node._rsm2Local) {
			rsm2NodeTransform(node, frame, _tempMat4);
			mat4.multiply(globalMatrix, globalMatrix, _tempMat4);
		} else if (node._isStatic) {
			// Optimization: Use precalculated local matrix
			mat4.multiply(globalMatrix, globalMatrix, node._staticLocalMatrix);
		} else {
			const animPos = getPositionAtFrame(node.posKeyframes, frame, _tempVec3);
			mat4.translate(globalMatrix, globalMatrix, animPos || node.pos);

			// C3dNodeV1::Animate samples its keys at the integer frame (LegacyRotationTrack::Sample): before the
			// second key it extrapolates from the first two, and past the last key there is no rotation at all
			if (node.rotKeyframes && node.rotKeyframes.length) {
				const animRot = getClientRotationAtFrame(_legacyCtx, node.rotKeyframes, Math.floor(frame));
				if (animRot) {
					mat4.fromQuat(_tempMat4, animRot);
					mat4.multiply(globalMatrix, globalMatrix, _tempMat4);
				}
			} else {
				mat4.rotate(globalMatrix, globalMatrix, node.rotangle, node.rotaxis);
			}

			const animScale = getScaleAtFrame(node.scaleKeyFrames, frame, _tempVec3Scale);
			mat4.scale(globalMatrix, globalMatrix, animScale || node.scale);
		}

		// Final Node Matrix (Center correction + Offset)
		const finalNodeMatrix = finals[n];
		mat4.copy(finalNodeMatrix, model._boxMat);
		mat4.multiply(finalNodeMatrix, finalNodeMatrix, globalMatrix);
		mat4.multiply(finalNodeMatrix, finalNodeMatrix, node._cachedSuffix);
	}
}

/**
 * The time the model has played: its clock starts on the first render (the renderer's tick), not on the set-up
 * call that samples frame 0 when the model is added
 *
 * @param {object} model
 * @param {number} tick - game tick (ms)
 * @param {boolean} setup - the set-up call
 * @returns {number} elapsed ms
 */
export function animationElapsed(model, tick, setup) {
	if (model.startTick < 0) {
		if (setup) {
			return 0;
		}
		model.startTick = tick;
	}
	return tick - model.startTick;
}

/**
 * Update the model's matrices (and moving texture coordinates) for each placement's frame
 *
 * @param {object} gl
 * @param {object} model
 * @param {number} tick - game tick (ms)
 * @param {boolean} force
 */
function updateModelBuffer(gl, model, tick, force) {
	let elapsed = animationElapsed(model, tick, force);
	if (GraphicsSettings.performanceMode) {
		elapsed = Math.floor(elapsed / 66) * 66;
	}

	// The frame of each placement
	let changed = force || model.lastAnimFrame === -1;
	const numInstances = model.instances.length;
	for (let i = 0; i < numInstances; i++) {
		const frame = playbackFrame(model, model.instancePlayback[i], elapsed);
		if (frame !== model.instanceFrames[i]) {
			model.instanceFrames[i] = frame;
			changed = true;
		}
	}
	if (!changed) {
		return;
	}
	model.lastAnimFrame = elapsed;
	model.lastFrame = elapsed;

	// Node matrices once for each frame shown, then each placement's
	if (!model._finalsByFrame) {
		model._finalsByFrame = new Map();
		model._finalsPool = [];
	}
	const byFrame = model._finalsByFrame;
	byFrame.clear();
	let used = 0;
	const matrixData = model.matrixData;

	for (let i = 0; i < numInstances; i++) {
		const frame = model.instanceFrames[i];
		let finals = byFrame.get(frame);
		if (!finals) {
			finals = model._finalsPool[used];
			if (!finals) {
				finals = model.nodes.map(() => mat4.create());
				model._finalsPool[used] = finals;
			}
			used++;
			computeNodeFinals(model, frame, finals);
			byFrame.set(frame, finals);
		}

		for (let n = 0; n < model.nodes.length; n++) {
			const destMat = model.nodes[n]._cache.instances[i];
			// Instance Final = InstanceWorld * NodeFinal
			mat4.multiply(destMat, model.instances[i], finals[n]);
			const at = (n * numInstances + i) * 16;
			matrixData.set(destMat, at);
			const color = model.instanceColors[i];
			matrixData[at + 3] = color[0];
			matrixData[at + 7] = color[1];
			matrixData[at + 11] = color[2];
		}
	}

	// Upload Matrix Texture to GPU
	gl.bindTexture(gl.TEXTURE_2D, model.matrixTexture);
	gl.texSubImage2D(
		gl.TEXTURE_2D,
		0,
		0,
		0,
		model.matrixTexWidth,
		model.matrixTexHeight,
		gl.RGBA,
		gl.FLOAT,
		matrixData
	);
	gl.bindTexture(gl.TEXTURE_2D, null);

	if (model.uvPlans.length) {
		updateTextureAnimation(gl, model);
	}
}

/**
 * Bind program and per-frame uniforms shared by both model passes
 */
function bind(gl, modelView, projection, normalMat, fog, light) {
	const uniform = _program.uniform;

	gl.useProgram(_program);

	// Bind matrices
	gl.uniformMatrix4fv(uniform.uModelViewMat, false, modelView);
	gl.uniformMatrix4fv(uniform.uProjectionMat, false, projection);
	gl.uniformMatrix3fv(uniform.uNormalMat, false, normalMat);

	// Bind light
	gl.uniform3fv(uniform.uLightDirection, light.direction);
	gl.uniform3fv(uniform.uLightAmbient, light.ambient);
	gl.uniform3fv(uniform.uLightDiffuse, light.diffuse);
	gl.uniform3fv(uniform.uLightEnv, light.env);

	// Fog settings
	gl.uniform1i(uniform.uFogUse, fog.use && fog.exist);
	gl.uniform1f(uniform.uFogNear, fog.near);
	gl.uniform1f(uniform.uFogFar, fog.far);
	gl.uniform3fv(uniform.uFogColor, fog.color);

	gl.activeTexture(gl.TEXTURE0);
	gl.uniform1i(uniform.uDiffuse, 0);

	gl.activeTexture(gl.TEXTURE1);
	gl.uniform1i(uniform.uMatrixTexture, 1);
	gl.uniform1i(uniform.uLitMatrixTexture, 2);
}

/**
 * Issue the draw calls for every animated model
 *
 * @param {WebGLRenderingContext} gl
 * @param {function(object): boolean} [filter] which mesh parts to draw, all by default
 */
function drawModels(gl, filter) {
	for (let m = 0; m < _animatedModels.length; m++) {
		const model = _animatedModels[m];

		if (!model.buffer || model.meshInfos.length === 0) {
			continue;
		}

		// MODEL_SHADE_UNLIT: the placement colour alone (ModelLighting.cpp)
		gl.uniform1i(_program.uniform.uUnlit, model.shadeType === 0 ? 1 : 0);

		// Bind model's matrix textures to TEXTURE1 (this frame) and TEXTURE2 (frame 0, the lighting)
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, model.matrixTexture);
		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, model.litMatrixTexture);

		// Model diffuses are sampled from TEXTURE0
		gl.activeTexture(gl.TEXTURE0);

		gl.bindVertexArray(model.vao);

		for (let i = 0; i < model.meshInfos.length; i++) {
			const info = model.meshInfos[i];
			const texture = model.textureObjects[info.textureIdx];

			if (filter && !filter(info)) {
				continue;
			}

			if (texture) {
				gl.bindTexture(gl.TEXTURE_2D, texture);
				gl.drawArrays(gl.TRIANGLES, info.vertOffset, info.vertCount);
			}
		}
	}
}

/**
 * Render animated models (opaque pass)
 */
function render(gl, modelView, projection, normalMat, fog, light, tick) {
	if (_animatedModels.length === 0) {
		return;
	}

	if (!_program) {
		init(gl);
	}

	bind(gl, modelView, projection, normalMat, fog, light);

	for (let m = 0; m < _animatedModels.length; m++) {
		const model = _animatedModels[m];
		updateModelBuffer(gl, model, tick, false);
	}

	// the client's opaque queue: BMP/JPG textures, alpha tested at 207, not blended (ModelAlpha.js)
	setAlphaTest(gl, _program.uniform, OPAQUE_REF, false, true);
	OccluderFade.renderOpaque(gl, _program.uniform, () => drawModels(gl, isOpaque));
	setAlphaTest(gl, _program.uniform, 1, false, false);
	OccluderFade.renderQuery(gl, _program.uniform, () => drawModels(gl), OccluderFade.QUERY.ANIMATED);
	// Disable attributes
	gl.bindVertexArray(null);
}

/**
 * Render the faded (see-through) part of the animated models, translucent.
 * Reuses the vertex data uploaded by render() this frame.
 */
function renderFaded(gl, modelView, projection, normalMat, fog, light) {
	if (_animatedModels.length === 0 || !_program || !OccluderFade.needsBlendPass()) {
		return;
	}

	const uniform = _program.uniform;
	bind(gl, modelView, projection, normalMat, fog, light);
	OccluderFade.renderBlend(gl, uniform, () => {
		setAlphaTest(gl, uniform, OPAQUE_REF, false, true);
		drawModels(gl, isOpaque);
		setAlphaTest(gl, uniform, 1, false, false);
		drawModels(gl, isAlpha);
	});
	gl.bindVertexArray(null);
}

/**
 * Render the animated models' alpha queue (TGA/PNG textures), after the sprites as the client draws it.
 * Reuses the vertex data uploaded by render() this frame.
 *
 * @param {boolean} twoPass the RSW flag
 */
function renderAlpha(gl, modelView, projection, normalMat, fog, light, twoPass) {
	const entries = [];
	collectAlpha(gl, modelView, projection, normalMat, fog, light, entries);
	drawSortedAlphaQueue(gl, twoPass, entries);
}

/**
 * The binding the shared alpha queue switches to for an animated model part (ModelAlpha.drawSortedAlphaQueue)
 */
const _alphaOwner = {
	gl: null,
	uniform: null,
	frame: null,
	begin() {
		const { gl, frame } = this;
		bind(gl, frame.modelView, frame.projection, frame.normalMat, frame.fog, frame.light);
		OccluderFade.setUniforms(gl, this.uniform, OccluderFade.opaqueMode());
	},
	draw({ model, part }) {
		const gl = this.gl;
		gl.uniform1i(this.uniform.uUnlit, model.shadeType === 0 ? 1 : 0);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, model.matrixTexture);
		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, model.litMatrixTexture);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindVertexArray(model.vao);
		gl.bindTexture(gl.TEXTURE_2D, model.textureObjects[part.textureIdx]);
		gl.drawArrays(gl.TRIANGLES, part.vertOffset, part.vertCount);
	},
	end() {
		this.gl.bindVertexArray(null);
	}
};

/**
 * Add the animated models' alpha parts (TGA/PNG textures) to this frame's alpha queue, each keyed on the view
 * depth of its first vertex where this frame's matrices put it
 *
 * @param {Array<object>} out the queue
 */
function collectAlpha(gl, modelView, projection, normalMat, fog, light, out) {
	if (_animatedModels.length === 0 || !_program) {
		return;
	}
	_alphaOwner.gl = gl;
	_alphaOwner.uniform = _program.uniform;
	_alphaOwner.frame = { modelView, projection, normalMat, fog, light };
	for (const model of _animatedModels) {
		if (!model.buffer) {
			continue;
		}
		for (const part of model.alphaParts) {
			if (!model.textureObjects[part.textureIdx]) {
				continue;
			}
			const m = part.node._cache.instances[part.instanceIndex];
			const [x, y, z] = part.sortPos;
			if (!part.alphaEntry) {
				part.alphaEntry = { depth: 0, flag: part.flag, owner: _alphaOwner, part: { model, part } };
			}
			part.alphaEntry.depth = viewDepth(
				modelView,
				m[0] * x + m[4] * y + m[8] * z + m[12],
				m[1] * x + m[5] * y + m[9] * z + m[13],
				m[2] * x + m[6] * y + m[10] * z + m[14]
			);
			out.push(part.alphaEntry);
		}
	}
}

function isOpaque(info) {
	return !info.alphaTexture;
}

function isAlpha(info) {
	return info.alphaTexture;
}

/**
 * Check if there are animated models
 */
function hasAnimatedModels() {
	return _animatedModels.length > 0;
}

/**
 * Export
 */
export default {
	playbackFrame: playbackFrame,
	animationElapsed: animationElapsed,
	sampleTextureChannels: sampleTextureChannels,
	rsm2NodeTransform: rsm2NodeTransform,
	transformUV: transformUV,
	init: init,
	free: free,
	add: add,
	render: render,
	renderAlpha: renderAlpha,
	collectAlpha: collectAlpha,
	renderFaded: renderFaded,
	hasAnimatedModels: hasAnimatedModels
};
