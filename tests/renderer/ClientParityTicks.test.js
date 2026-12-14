import { describe, expect, it, vi } from 'vitest';

vi.mock('Core/Client.js', () => ({ default: { loadFile: () => {} } }));
vi.mock('Utils/WebGL.js', () => ({ default: {} }));
vi.mock('Utils/Texture.js', () => ({ default: {} }));

const { modulateGridCursor } = await import('Renderer/Map/GridSelector.js');
const { createActor, setAction, actorPose } = await import('Renderer/GR2/actorAction.js');

// CGameMode's ground cursor is grid.tga times the vertex colour 0x6600FFAA (GameMode.cpp)
describe('the grid cursor colour', () => {
	it('multiplies grid.tga by 0x6600FFAA', () => {
		const data = new Uint8ClampedArray([255, 255, 255, 255, 200, 100, 51, 128]);
		modulateGridCursor(data);
		expect(Array.from(data)).toEqual([0, 255, 170, 102, 0, 100, 34, 51]);
	});
});

// C3dGrannyGameActor::Render advances its motion by GrannyGetSecondsElapsed * 2 (RenderObject.cpp)
describe("a GR2 actor's clip clock", () => {
	it('runs at twice real time', () => {
		const model = { parsed: { animations: [{ duration: 10 }] } };
		const actor = createActor();
		setAction(actor, 'stand', 1000);
		expect(actorPose(actor, model, 2000, 0, null).t).toBeCloseTo(2, 6);
		expect(actorPose(actor, model, 6000, 0, null).t).toBeCloseTo(0, 6);
	});
});

describe("a GR2 actor's turning (C3dGrannyGameActor::OnProcess)", () => {
	it('starts on its facing, then turns 6 degrees a 16 ms tick the short way until current - target is within 0..12', async () => {
		const { turnTowardFacing } = await import('Renderer/GR2/GR2ModelRenderer.js');
		const inst = {};
		turnTowardFacing(inst, 90, 0);
		expect(inst.yaw).toBe(90);
		turnTowardFacing(inst, 135, 16);
		expect(inst.yaw).toBe(96);
		turnTowardFacing(inst, 135, 1000);
		// the difference is taken as current - target, wrapped to 0..360, and only 12 or less stops it: coming
		// from below, 132 is still 357 away, so it stops at 138
		expect(inst.yaw).toBe(138);
		turnTowardFacing(inst, 0, 2000);
		// the short way down: 138 -> ... -> 12
		expect(inst.yaw).toBe(12);
		// the renderer's first import pulls in the whole GR2 pipeline, slow on a cold transform
	}, 30000);
});
