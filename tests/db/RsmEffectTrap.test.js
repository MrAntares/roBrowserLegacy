import { describe, expect, it, vi } from 'vitest';

vi.mock('Core/Client.js', () => ({ default: { getFile: () => {}, loadFile: () => {} } }));

const { default: RsmEffect, getClientRotationAtFrame, updateNodeMatrices } = await import('Renderer/Effects/RsmEffect.js');

// Skid Trap's model (data\model\외부소품\트랩02.rsm, RSM 1.4): the plank (Mesh02, the root, at its position) and the sign
// (Mesh01, its child) that lies on it and swings on its rotation keys
const SIGN_KEYS = [
	{ frame: 160, q: [-0, 0, -0, 1] },
	{ frame: 480, q: [-0, 0, -0.1865241378545761, 0.9824503660202026] },
	{ frame: 800, q: [0, -0, 0.021814769133925438, 0.9997620582580566] },
	{ frame: 1120, q: [-0, 0, -0.021814769133925438, 0.9997620582580566] }
];
const ROOT_POS = [-4.759797096252441, -0.8274469971656799, -9.45693302154541];

function skidTrap() {
	const main = { version: 1.4, animLen: 4800, box: { center: [0, 0, 0], max: [0, 0, 0] }, shadeType: 2 };
	const node = (name, parentname, pos, rotKeyframes) => ({
		main,
		name,
		parentname,
		pos,
		rotKeyframes,
		posKeyframes: [],
		scaleKeyFrames: [],
		rotangle: 0,
		rotaxis: [0, 0, 0],
		scale: [1, 1, 1],
		offset: [0, 0, 0],
		mat3: [1, 0, 0, 0, 0, 1, 0, -1, 0],
		is_only: false
	});
	main.nodes = [node('Mesh02', '', ROOT_POS, []), node('Mesh01', 'Mesh02', [0, 0, 0], SIGN_KEYS)];
	main.instances = [new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])];
	const effect = new RsmEffect({ Inst: { position: [0, 0, 0], startTick: 0 }, effect: { file: 'trap', modelFrame: 3 } });
	effect.model = main;
	effect.animLen = main.animLen;
	effect.objects = main.nodes.map((n, nodeIndex) => ({
		nodeIndex,
		instIndex: 0,
		modelMat: new Float32Array(16),
		normalMat: new Float32Array(9)
	}));
	return effect;
}

describe("a trap's model (CSkill::ShowModel)", () => {
	it('samples C3dNodeV1 rotation keys as the client does (LegacyRotationTrack::Sample)', () => {
		const ctx = { quat: new Float32Array(4) };
		// frame 3 is before the second key: the first two keys' interpolation, extrapolated by (3 - 160) / 320
		const q = Array.from(getClientRotationAtFrame(ctx, SIGN_KEYS, 3));
		expect(q[0]).toBeCloseTo(0, 5);
		expect(q[1]).toBeCloseTo(0, 5);
		expect(q[2]).toBeCloseTo(0.0919, 3);
		expect(q[3]).toBeCloseTo(0.9957, 3);
		// past the last key: no rotation
		expect(getClientRotationAtFrame(ctx, SIGN_KEYS, 2000)).toBeNull();
		// two unrotated keys: no rotation
		expect(getClientRotationAtFrame(ctx, [SIGN_KEYS[0], SIGN_KEYS[0]], 100)).toBeNull();
	});

	it("draws a child node after its parent's transform (C3dNodeV1::Draw): the sign stays on the plank", () => {
		const effect = skidTrap();
		updateNodeMatrices(effect, 3, true);
		// the sign turns about its own origin, which is the plank's position
		const sign = effect._nodeTransforms[1];
		expect(sign[12]).toBeCloseTo(ROOT_POS[0], 4);
		expect(sign[13]).toBeCloseTo(ROOT_POS[1], 4);
		expect(sign[14]).toBeCloseTo(ROOT_POS[2], 4);
	});

	it('holds frame 3 until the trap goes off, then plays once and holds the last frame', () => {
		const effect = skidTrap();
		expect(effect.clientModelFrame(5000)).toBe(3);
		effect.playOnce(1000);
		// C3dActorV1::Update: 33 frames an update (speed 1 / 3 × 100), an update a GetTickCount step
		expect(effect.clientModelFrame(1000)).toBe(0);
		expect(effect.clientModelFrame(1000 + 15.625 * 10)).toBe(330);
		expect(effect.clientModelFrame(100000)).toBe(4799);
		// a second AM_SKILL does not restart it
		effect.playOnce(50000);
		expect(effect.playTick).toBe(1000);
	});
});
