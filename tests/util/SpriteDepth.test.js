import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { spriteDepthSlope, spriteRhwBias } from 'Renderer/SpriteRenderer.js';

// CRenderObject::PrepareSprite: 1 / (pixels below the actor * g_tangent + the actor's depth), with
// g_tangent = 0.16 * tan(-pitch) * 480 / rows (CameraSmoothing). SpriteRenderer.vs takes it per NDC unit.

describe('spriteDepthSlope', () => {
	it("is the client's g_tangent over half a screen, in world units", () => {
		const rows = 768;
		const gTangent = (0.16 * Math.tan(Math.PI / 4)) / (rows / 480); // client units a pixel
		expect(spriteDepthSlope(45)).toBeCloseTo((gTangent * rows) / 2 / 5, 6);
		expect(spriteDepthSlope(45)).toBeCloseTo(7.68, 6);
	});

	it('takes the whole degrees, as the client tables do', () => {
		expect(spriteDepthSlope(45.9)).toBe(spriteDepthSlope(45));
		expect(spriteDepthSlope(60)).toBeCloseTo(7.68 * Math.sqrt(3), 6);
		expect(spriteDepthSlope(0)).toBe(0);
	});
});

describe('spriteRhwBias', () => {
	it("is the client's g_cameraScaleY and g_cameraScaleX terms at the base distance", () => {
		// camera distance 300 at 45 degrees: g_cameraScaleY 0.000009, g_cameraScaleX 0.000036
		const [sprite, layer, actor] = spriteRhwBias(45, 300 / 2.5);
		expect(layer).toBeCloseTo(0.000009, 12);
		expect(sprite).toBeCloseTo(0.000027, 12);
		// viewport.scaleX / 7 / g_heightScale for a 1024x768 window (CRenderer::SetSize)
		const rows = 768;
		const scaleX = (1024 / 2 / Math.tan(0.13089966773986816)) * (rows / 1024);
		const heightScale = (rows * 1.34) / 768;
		expect(actor).toBeCloseTo((scaleX / 7 / heightScale) * 0.000036, 9);
	});

	it('scales with the camera distance and pitch', () => {
		const near = spriteRhwBias(45, 150 / 2.5);
		const far = spriteRhwBias(45, 300 / 2.5);
		expect(near[1]).toBeCloseTo(far[1] * 2, 12);
		expect(near[2]).toBeCloseTo(far[2] * 2, 12);
		expect(spriteRhwBias(60, 120)[1]).toBeCloseTo((0.000009 * Math.sin(Math.PI / 3)) / Math.sin(Math.PI / 4), 12);
	});
});

// The heal column (CHealEffect) washes the lower robe in the client: the sprite lies at the client's depth.
// The shaders' zIndex push (same-entity layering) stays only relative to the body's 150, else it put
// the whole body about two client units nearer than the client does
describe("the sprite shaders' zIndex push", () => {
	for (const file of ['src/Renderer/SpriteRenderer.vs', 'src/Renderer/SpriteBatch.vs']) {
		it(`is relative to the body's zIndex when the client depth is used (${file})`, () => {
			const source = readFileSync(file, 'utf8');
			expect(source).toMatch(/float entityZindexBase\(float zIndex\) \{\s*return zIndex >= 50\.0 \? 150\.0 : 0\.0;/);
			const corrected = source.slice(source.indexOf('if (!uDisableDepthCorrection) {'));
			expect(corrected).toMatch(/clientSpriteDepth[^\n]*\n\s*zIndexPush -= entityZindexBase\(/);
			expect(source).toMatch(/gl_Position\.z -= \(zIndexPush \* 0\.01 \+ /);
		});
	}
});
