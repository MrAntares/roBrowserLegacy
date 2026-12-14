/**
 * @module Renderer/Effects/RagEffect/EZeffectResource
 *
 * The official client's CEZeffectRes (rodecomp Resource/Effects/EZeffectResource.cpp):
 * an EZ2 .str animation as CRagEffect::ProcessEZ2STR and RenderAniClip read
 * it. Values stay as the file stores them (angles in 1024ths of a turn,
 * colours 0..255), as in the client's memory.
 *
 * The client loads it synchronously; here ResourceMgr.Load starts the download
 * and returns null until it is in (RagEffectRenderer waits for it).
 */

import BinaryReader from 'Utils/BinaryReader.js';

/** bytes of an EZeffectKeyFrame in the file */
const KEY_FRAME_SIZE = 124;

/**
 * EZeffectTransform (116 bytes)
 *
 * @param {BinaryReader} fp
 * @return {object}
 */
function readTransform(fp, makeStruct) {
	const transform = makeStruct('EZeffectTransform');
	transform.x = fp.readFloat();
	transform.y = fp.readFloat();
	transform.u = fp.readFloat();
	transform.v = fp.readFloat();
	transform.us = fp.readFloat();
	transform.vs = fp.readFloat();
	transform.u2 = fp.readFloat();
	transform.v2 = fp.readFloat();
	transform.us2 = fp.readFloat();
	transform.vs2 = fp.readFloat();
	transform.ax = [fp.readFloat(), fp.readFloat(), fp.readFloat(), fp.readFloat()];
	transform.ay = [fp.readFloat(), fp.readFloat(), fp.readFloat(), fp.readFloat()];
	transform.aniframe = fp.readFloat();
	transform.anitype = fp.readULong();
	transform.anidelta = fp.readFloat();
	transform.rz = fp.readFloat();
	transform.crR = fp.readFloat();
	transform.crG = fp.readFloat();
	transform.crB = fp.readFloat();
	transform.crA = fp.readFloat();
	transform.srcalpha = fp.readULong();
	transform.destalpha = fp.readULong();
	transform.mtpreset = fp.readULong();
	return transform;
}

/** EZeffectClip: one layer, its textures and key frames */
class EZeffectClip {
	constructor(texMgr) {
		this.texMgr = texMgr;
		this.textureCount = 0;
		this.textureState = 0;
		this.frameCount = 0;
		this.frames = [];
		this.names = [];
		this.textures = [];
	}

	/**
	 * EZeffectClip::Texture: "effect\\<name>", .bmp when it has no extension
	 *
	 * @param {number} index
	 * @param {string} [prefix]
	 */
	Texture(index, prefix = '') {
		if (index >= this.textureCount) {
			return this.texMgr.Default();
		}
		if (!this.textures[index]) {
			let path = `effect\\${prefix}${this.names[index]}`;
			if (path.lastIndexOf('.') === -1) {
				path += '.bmp';
			}
			this.textures[index] = this.texMgr.Load(path);
		}
		return this.textures[index];
	}
}

/**
 * A texture's name as the .str holds it: without roBrowser's "data\texture\effect\" and the folder
 * the parse was given (Loaders/Str.js)
 *
 * @param {string} name
 * @param {string} ownPath the parse's texturePath, lower case, with backslashes
 * @return {string}
 */
export function bareTextureName(name, ownPath) {
	let bare = name.replace(/^data[\\/]texture[\\/]effect[\\/]/i, '');
	if (ownPath && bare.replace(/\//g, '\\').toLowerCase().startsWith(ownPath)) {
		bare = bare.slice(ownPath.length);
	}
	return bare;
}

/**
 * EZeffectData from roBrowser's parsed STR (Loaders/Str.js), whose values it
 * scaled: angles back to 1024ths of a turn, colours back to 0..255
 *
 * @param {object} str
 * @param {object} texMgr
 * @param {function} makeStruct
 * @return {object}
 */
function fromParsedStr(str, texMgr, makeStruct) {
	// the parse is shared through the file cache: StrEffect's (EffectManager) put its texturePath, the .str's
	// folder, in front of each name, which the particle's m_texturePrefix adds again
	const ownPath = (str.texturePath || '').replace(/\//g, '\\').toLowerCase();
	const data = { maximumFrame: str.maxKey, fps: str.fps, clipCount: str.layernum, endLayerCount: 0, clips: [] };
	for (const layer of str.layers) {
		const clip = new EZeffectClip(texMgr);
		clip.textureCount = layer.texcnt;
		clip.names = layer.texname.map(name => bareTextureName(name, ownPath));
		clip.frameCount = layer.anikeynum;
		clip.frames = layer.animations.map(key => {
			const transform = makeStruct('EZeffectTransform');
			transform.x = key.pos[0];
			transform.y = key.pos[1];
			[
				transform.u,
				transform.v,
				transform.us,
				transform.vs,
				transform.u2,
				transform.v2,
				transform.us2,
				transform.vs2
			] = key.uv;
			transform.ax = Array.from(key.xy.subarray(0, 4));
			transform.ay = Array.from(key.xy.subarray(4, 8));
			transform.aniframe = key.aniframe;
			transform.anitype = key.anitype;
			transform.anidelta = key.delay;
			transform.rz = Math.fround(key.angle * (1024 / 360));
			// floats in the .str (a delta key's -1.667 a frame): rounded, a fade overshoots 0 and its alpha
			// byte wraps to opaque (Energy Cannonade's hit glow)
			transform.crR = Math.fround(key.color[0] * 255);
			transform.crG = Math.fround(key.color[1] * 255);
			transform.crB = Math.fround(key.color[2] * 255);
			transform.crA = Math.fround(key.color[3] * 255);
			transform.srcalpha = key.srcalpha;
			transform.destalpha = key.destalpha;
			transform.mtpreset = key.mtpreset;
			return { frame: key.frame, type: key.type, transform };
		});
		data.clips.push(clip);
	}
	if (!data.clips.length) {
		data.clips.push(new EZeffectClip(texMgr));
	}
	return data;
}

/**
 * CEZeffectRes::Load
 *
 * @param {ArrayBuffer|object} buffer the .str file, or roBrowser's parse of it (Client.loadFile)
 * @param {object} texMgr g_texMgr, which loads the clips' textures
 * @param {function} makeStruct CppRuntime's, for EZeffectTransform values
 * @return {object|null} EZeffectData { maximumFrame, fps, clipCount, clips }
 */
export function parseEZeffect(buffer, texMgr, makeStruct) {
	if (buffer && buffer.layers) {
		return fromParsedStr(buffer, texMgr, makeStruct);
	}
	const fp = new BinaryReader(buffer);
	fp.readBinaryString(4); // STRM
	const version = fp.readLong();
	const data = { maximumFrame: 0, fps: 0, clipCount: 0, endLayerCount: 0, clips: [] };
	data.fps = fp.readLong();
	data.maximumFrame = fp.readLong();
	data.clipCount = fp.readLong();
	fp.seek(16, 1); // SEEK_CUR
	if (version !== 148) {
		console.error('[RagEffect] LoadAniClip: Version is incorrect');
		return null;
	}
	for (let index = 0; index < data.clipCount; ++index) {
		const clip = new EZeffectClip(texMgr);
		clip.textureCount = fp.readLong();
		for (let texture = 0; texture < clip.textureCount; ++texture) {
			const start = fp.tell();
			clip.names[texture] = fp.readBinaryString(128).replace(/\0.*$/, '');
			fp.seek(start + 128, 2); // SEEK_SET
		}
		clip.frameCount = fp.readLong();
		for (let frame = 0; frame < clip.frameCount; ++frame) {
			const start = fp.tell();
			const key = { frame: fp.readLong(), type: fp.readULong(), transform: readTransform(fp, makeStruct) };
			fp.seek(start + KEY_FRAME_SIZE, 2);
			clip.frames.push(key);
		}
		data.clips.push(clip);
	}
	// CRagEffect reads clips[0] even when the file has none
	if (!data.clips.length) {
		data.clips.push(new EZeffectClip(texMgr));
	}
	return data;
}
