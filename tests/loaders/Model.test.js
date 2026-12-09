import { describe, it, expect } from 'vitest';
import RSM from 'Loaders/Model.js';

/**
 * Helper: write a null-terminated string of fixed length.
 */
function writeFixedStr(view, offset, str, len) {
    for (let i = 0; i < len; i++) {
        view.setUint8(offset + i, i < str.length ? str.charCodeAt(i) : 0);
    }
}

/**
 * Build a synthetic RSM v1.4 binary (based on coin_j_01 structure).
 *
 * Layout (v < 2.2 path):
 *   "GRSM"(4) + major(1) + minor(1) + animLen(4) + shadeType(4) + alpha(1, v>=1.4)
 *   reserved(16) + textureCount(4) + textures(40 each)
 *   mainNodeName(40)
 *   nodeCount(4)
 *   Per node (v < 2.2):
 *     name(40) + parentname(40) + nodeTexCount(4) + nodeTextures(long each, v<2.3)
 *     mat3[9](36) + offset[3](12) + pos[3](12) + rotangle(4) + rotaxis[3](12) + scale[3](12)
 *     vertexCount(4) + vertices(12 each)
 *     tvertexCount(4) + tvertices(12 each, v>=1.2: 4 ubytes + 2 floats)
 *     faceCount(4) + faces(per face: 6 ushorts + 1 ushort + 1 ushort + 1 long + 1 long(v>=1.2) = 28)
 *     scaleKeyFrameCount(4, v>=1.6) + scaleKeyFrames — SKIPPED for v1.4
 *     rotKeyframeCount(4) + rotKeyframes(20 each) — always read
 *   posKeyframeCount(4, v<1.6) + posKeyframes(20 each) — read by RSM.load() for v1.4
 *   volumeboxCount(4) + volumeboxes
 */
function buildMinimalRSM() {
    const nodeName = 'test_node';
    const textureName = 'test\\texture.bmp';
    const vertCount = 4;
    const tvertCount = 4;
    const faceCount = 2;

    // Calculate size
    let size = 4 + 1 + 1 + 4 + 4 + 1; // header + animLen + shadeType + alpha
    size += 16;                          // reserved
    size += 4 + 40;                      // textureCount(1) + texture name
    size += 40;                          // mainNodeName
    size += 4;                           // nodeCount

    // Node
    size += 40 + 40;                     // name + parentname
    size += 4;                           // nodeTexCount
    size += 1 * 4;                       // 1 texture index (long)
    size += 9 * 4;                       // mat3
    size += 3 * 4;                       // offset
    size += 3 * 4;                       // pos
    size += 4;                           // rotangle
    size += 3 * 4;                       // rotaxis
    size += 3 * 4;                       // scale
    size += 4 + vertCount * 12;          // vertices
    size += 4 + tvertCount * (4 + 8);    // tvertices (v>=1.2: 4 ubytes + 2 floats)
    size += 4 + faceCount * (6 * 2 + 2 + 2 + 4 + 4); // faces (v>=1.2 adds smoothGroup)
    // scaleKeyFrames: SKIPPED for v1.4 (only read when v>=1.6)
    size += 4;                           // rotKeyframeCount (always read in Node constructor)
    size += 4;                           // posKeyframeCount (read by RSM.load() when v<1.6)
    size += 4;                           // volumeboxCount

    const buf = new ArrayBuffer(size);
    const view = new DataView(buf);
    let off = 0;

    // "GRSM"
    [0x47, 0x52, 0x53, 0x4D].forEach(b => view.setUint8(off++, b));
    view.setInt8(off++, 1);   // major: version = 1 + 4/10 = 1.4
    view.setInt8(off++, 4);   // minor
    view.setInt32(off, 32000, true); off += 4; // animLen
    view.setInt32(off, 2, true); off += 4;     // shadeType = SMOOTH
    view.setUint8(off++, 255);                 // alpha raw=255 → 255/255=1.0

    off += 16; // reserved

    // Textures
    view.setInt32(off, 1, true); off += 4;
    writeFixedStr(view, off, textureName, 40); off += 40;

    // Main node name
    writeFixedStr(view, off, nodeName, 40); off += 40;

    // Node count
    view.setInt32(off, 1, true); off += 4;

    // --- Node ---
    writeFixedStr(view, off, nodeName, 40); off += 40;     // name
    writeFixedStr(view, off, '', 40); off += 40;            // parentname (empty = root)

    // Node texture count + indices
    view.setInt32(off, 1, true); off += 4;
    view.setInt32(off, 0, true); off += 4; // texture index 0

    // mat3 (identity)
    const identity3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    for (const v of identity3) { view.setFloat32(off, v, true); off += 4; }

    // offset
    for (let i = 0; i < 3; i++) { view.setFloat32(off, 0, true); off += 4; }
    // pos
    for (let i = 0; i < 3; i++) { view.setFloat32(off, 0, true); off += 4; }
    // rotangle
    view.setFloat32(off, 0, true); off += 4;
    // rotaxis
    for (let i = 0; i < 3; i++) { view.setFloat32(off, 0, true); off += 4; }
    // scale
    for (let i = 0; i < 3; i++) { view.setFloat32(off, 1.0, true); off += 4; }

    // Vertices (simple quad)
    view.setInt32(off, vertCount, true); off += 4;
    const verts = [[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1]];
    for (const v of verts) {
        for (const c of v) { view.setFloat32(off, c, true); off += 4; }
    }

    // Texture vertices (v>=1.2: 4 ubytes color + 2 floats UV)
    view.setInt32(off, tvertCount, true); off += 4;
    const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const uv of uvs) {
        // 4 color bytes
        view.setUint8(off++, 255);
        view.setUint8(off++, 255);
        view.setUint8(off++, 255);
        view.setUint8(off++, 255);
        // u, v
        view.setFloat32(off, uv[0], true); off += 4;
        view.setFloat32(off, uv[1], true); off += 4;
    }

    // Faces (v>=1.2: adds smoothGroup long)
    view.setInt32(off, faceCount, true); off += 4;
    const faceData = [
        { vi: [0, 1, 2], ti: [0, 1, 2] },
        { vi: [0, 2, 3], ti: [0, 2, 3] }
    ];
    for (const f of faceData) {
        for (const v of f.vi) { view.setUint16(off, v, true); off += 2; } // vertidx[3]
        for (const t of f.ti) { view.setUint16(off, t, true); off += 2; } // tvertidx[3]
        view.setUint16(off, 0, true); off += 2;  // texid
        view.setUint16(off, 0, true); off += 2;  // padding
        view.setInt32(off, 0, true); off += 4;    // twoSide
        view.setInt32(off, 0, true); off += 4;    // smoothGroup (v>=1.2)
    }

    // scaleKeyFrames: NOT written (v1.4 < 1.6, parser skips this field)

    // Rotation keyframes: count=0 (always read in Node constructor)
    view.setInt32(off, 0, true); off += 4;

    // posKeyframes: count=0 (read by RSM.load() because v1.4 < 1.6)
    // NOTE: v<1.6 posKeyframes use { data: readFloat() } while v>=2.2 use { Data: readLong() }
    // — this casing/type inconsistency is a pre-existing issue in src/Loaders/Model.js:822 vs :184
    view.setInt32(off, 0, true); off += 4;

    // Volumebox count
    view.setInt32(off, 0, true); off += 4;

    return buf;
}

describe('RSM Loader', () => {
    it('rejects invalid header', () => {
        const buf = new ArrayBuffer(20);
        expect(() => new RSM(buf)).toThrow('Incorrect header');
    });

    it('parses synthetic RSM v1.4 correctly', () => {
        const data = buildMinimalRSM();
        const rsm = new RSM(data);
        expect(rsm.version).toBeCloseTo(1.4);
        expect(rsm.animLen).toBe(32000);
        expect(rsm.shadeType).toBe(2);
        expect(rsm.alpha).toBeCloseTo(1.0); // 255/255
    });

    it('has 1 node with correct name', () => {
        const data = buildMinimalRSM();
        const rsm = new RSM(data);
        expect(rsm.nodes.length).toBe(1);
        expect(rsm.main_node).toBeDefined();
        expect(rsm.main_node.name).toBe('test_node');
    });

    it('has 1 texture', () => {
        const data = buildMinimalRSM();
        const rsm = new RSM(data);
        expect(rsm.textures.length).toBe(1);
    });

    it('main_node has vertices and faces', () => {
        const data = buildMinimalRSM();
        const rsm = new RSM(data);
        expect(rsm.main_node.vertices.length).toBe(4);
        expect(rsm.main_node.faces.length).toBe(2);
    });

    describe('half light at coloured texture vertices (C3dNode::Prepare)', () => {
        /** every vertex alpha of the model's compiled mesh */
        function compiledAlphas(data) {
            const rsm = new RSM(data);
            rsm.createInstance({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }, 0, 0);
            const alphas = [];
            for (const mesh of rsm.compile().meshes) {
                for (const array of Object.values(mesh)) {
                    for (let o = 8; o < array.length; o += 9) {
                        alphas.push(array[o]);
                    }
                }
            }
            return alphas;
        }

        it('flags the vertices of a lit model whose colour is not 0', () => {
            const alphas = compiledAlphas(buildMinimalRSM()); // smooth, colour 0xFFFFFFFF
            expect(alphas.length).toBe(6);
            expect(alphas.every(alpha => alpha === 3)).toBe(true);
        });

        it('leaves an unlit model alone', () => {
            const data = buildMinimalRSM();
            new DataView(data).setInt32(10, 0, true); // shadeType = NONE
            expect(compiledAlphas(data).every(alpha => alpha === 1)).toBe(true);
        });

        it('reads colour 0 as full light, any other colour as half', () => {
            const tvertices = new Float32Array([0, 0, 0, 0, 0.5, 0.5, 0, 0, 1 / 255, 0, 0.5, 0.5]);
            expect(RSM.vertexAlpha(0.5, tvertices, 0, RSM.SHADING.FLAT)).toBe(0.5);
            expect(RSM.vertexAlpha(0.5, tvertices, 1, RSM.SHADING.FLAT)).toBe(2.5);
            expect(RSM.vertexAlpha(0.5, tvertices, 1, RSM.SHADING.NONE)).toBe(0.5);
        });
    });

    describe('RSM 2.1 (C3dModelResV2::ReadVersion1)', () => {
        /** a one-node RSM 2.1: RSM2 header and strings, shared texture indices, fixed 24-byte faces */
        function buildRsm21(childOffset = null) {
            const bytes = [];
            const u8 = v => bytes.push(v & 255);
            const i32 = v => { const b = new ArrayBuffer(4); new DataView(b).setInt32(0, v, true); bytes.push(...new Uint8Array(b)); };
            const f32 = v => { const b = new ArrayBuffer(4); new DataView(b).setFloat32(0, v, true); bytes.push(...new Uint8Array(b)); };
            const u16 = v => { u8(v); u8(v >> 8); };
            const str = s => { i32(s.length); for (const c of s) u8(c.charCodeAt(0)); };
            'GRSM'.split('').forEach(c => u8(c.charCodeAt(0)));
            u8(2); u8(1);
            i32(300); i32(2); u8(255); f32(30); // frames, shade SMOOTH, alpha, fps
            i32(1); str('engine\tex.bmp'); // shared textures
            i32(1); str('root'); // root names
            const node = (name, parent, offset) => {
            str(name); str(parent);
            i32(1); i32(0); // node textures: index into the shared list
            [1, 0, 0, 0, 1, 0, 0, 0, 1, ...offset].forEach(f32); // 3x4 transform, whole within the model
            i32(3); [[0, 0, 0], [1, 0, 0], [0, 0, 1]].forEach(v => v.forEach(f32));
            i32(3); [[0, 0], [1, 0], [0, 1]].forEach(([u, v]) => { i32(0); f32(u); f32(v); });
            i32(1); [0, 1, 2, 0, 1, 2, 0, 0].forEach(u16); i32(0); i32(1); // one 24-byte face
            i32(0); i32(0); i32(0); // scale, rotation, position keys
            };
            i32(childOffset ? 2 : 1); // nodes
            node('root', '', [0, 0, 0]);
            if (childOffset) {
                node('child', 'root', childOffset);
            }
            i32(0); // volume boxes
            return new Uint8Array(bytes).buffer;
        }

        it('reads 2.1 with the RSM2 layout', () => {
            const rsm = new RSM(buildRsm21());
            expect(rsm.version).toBeCloseTo(2.1);
            expect(rsm.frameRatePerSecond).toBe(30);
            expect(rsm.textures).toEqual(['engine\tex.bmp']);
            expect(rsm.nodes.length).toBe(1);
            expect(rsm.main_node.name).toBe('root');
            expect(rsm.main_node.faces.length).toBe(1);
            expect(rsm.main_node.faces[0]).toMatchObject({ vertidx: [0, 1, 2], tvertidx: [0, 1, 2], texid: 0, smoothGroup: 1 });
        });

        it('places a child node at its own matrix (C3dNodeV2::Initialize)', () => {
            const rsm = new RSM(buildRsm21([0, 5, 0]));
            rsm.createInstance({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }, 0, 0);
            const [root, child] = rsm.compile().meshes.map(mesh => Object.values(mesh)[0]);
            const heights = mesh => [mesh[1], mesh[10], mesh[19]];
            // the flip makes up negative: the child sits 5 above the root
            heights(child).forEach((y, i) => expect(y).toBeCloseTo(heights(root)[i] - 5));
            expect(rsm.box.max[1] - rsm.box.min[1]).toBeCloseTo(5);
        });
    });

    describe('RSM 2.3 texture animation (ModelTextureChannels::Read)', () => {
        /** a one-node RSM 2.3 whose texture slot 0 scrolls on u (channel 0) from 0 to 1 over 30 frames */
        function buildRsm23() {
            const bytes = [];
            const u8 = v => bytes.push(v & 255);
            const i32 = v => { const b = new ArrayBuffer(4); new DataView(b).setInt32(0, v, true); bytes.push(...new Uint8Array(b)); };
            const f32 = v => { const b = new ArrayBuffer(4); new DataView(b).setFloat32(0, v, true); bytes.push(...new Uint8Array(b)); };
            const u16 = v => { u8(v); u8(v >> 8); };
            const str = s => { i32(s.length); for (const c of s) u8(c.charCodeAt(0)); };
            'GRSM'.split('').forEach(c => u8(c.charCodeAt(0)));
            u8(2); u8(3);
            i32(30); i32(1); u8(255); f32(30); // frames, shade FLAT, alpha, fps
            i32(1); str('root'); // root names
            i32(1); // nodes
            str('root'); str('');
            i32(1); str('water.bmp'); // node textures by name
            [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0].forEach(f32);
            i32(3); [[0, 0, 0], [1, 0, 0], [0, 0, 1]].forEach(v => v.forEach(f32));
            i32(3); [[0, 0], [1, 0], [0, 1]].forEach(([u, v]) => { i32(0); f32(u); f32(v); });
            i32(1); i32(24); [0, 1, 2, 0, 1, 2, 0, 0].forEach(u16); i32(0); i32(0); // one length-prefixed face
            i32(0); i32(0); i32(0); // scale, rotation, position keys
            i32(1); i32(0); // one animated texture: slot 0
            i32(1); i32(0); // one channel: u offset
            i32(2); i32(0); f32(0); i32(30); f32(1); // keys
            i32(0); // volume boxes
            return new Uint8Array(bytes).buffer;
        }

        it('keeps the keys of each texture slot and channel', () => {
            const rsm = new RSM(buildRsm23());
            expect(rsm.textures).toEqual(['water.bmp']);
            expect(rsm.main_node.textureAnimations).toEqual({ 0: { 0: [{ frame: 0, value: 0 }, { frame: 30, value: 1 }] } });
            expect(rsm.hasAnimation()).toBe(true);
        });

        it('keeps the playback of each placement', () => {
            const rsm = new RSM(buildRsm23());
            rsm.createInstance({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], animType: 2, animSpeed: 0.5 }, 0, 0);
            rsm.createInstance({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], animType: 0, animSpeed: 1 }, 0, 0);
            expect(rsm.instancePlayback).toEqual([{ type: 2, speed: 0.5 }, { type: 0, speed: 1 }]);
            // CWorld::LoadRsw: a speed of 0, below 0 or above 100 plays at 1
            rsm.createInstance({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], animType: 1, animSpeed: 0 }, 0, 0);
            rsm.createInstance({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], animType: 1, animSpeed: 150 }, 0, 0);
            expect(rsm.instancePlayback.slice(2)).toEqual([{ type: 1, speed: 1 }, { type: 1, speed: 1 }]);
        });
    });
});
