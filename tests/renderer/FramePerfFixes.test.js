import { describe, expect, it, vi, beforeEach } from 'vitest';

let _composerConfig = false;
let _batchActive = true;

vi.mock('Core/Configs.js', () => ({
	default: {
		get(key, fallback) {
			if (key === 'entityComposer') {
				return _composerConfig;
			}
			if (key === 'ClientFonts') {
				return false;
			}
			return fallback;
		}
	}
}));

vi.mock('Core/Client.js', () => ({
	default: {
		loadFile: vi.fn()
	}
}));

vi.mock('DB/DBManager.js', () => ({
	default: {
		INTERFACE_PATH: 'data/texture/유저인터페이스/'
	}
}));

vi.mock('UI/Components/EntityRoom/EntityRoom.js', () => ({
	default: {
		clone: vi.fn()
	}
}));

vi.mock('Renderer/SpriteBatch.js', () => ({
	default: {
		get active() {
			return _batchActive;
		}
	}
}));

vi.mock('Renderer/SpriteRenderer.js', () => ({
	default: {
		gl: {
			TEXTURE_2D: 0x0de1,
			TEXTURE_MIN_FILTER: 0x2801,
			TEXTURE_MAG_FILTER: 0x2800,
			TEXTURE_WRAP_S: 0x2802,
			TEXTURE_WRAP_T: 0x2803,
			CLAMP_TO_EDGE: 0x812f,
			NEAREST: 0x2600,
			LINEAR: 0x2601,
			RGBA: 0x1908,
			UNSIGNED_BYTE: 0x1401,
			UNPACK_PREMULTIPLY_ALPHA_WEBGL: 0x9240,
			createTexture: vi.fn(() => ({})),
			bindTexture: vi.fn(),
			texParameteri: vi.fn(),
			pixelStorei: vi.fn(),
			texImage2D: vi.fn(),
			deleteTexture: vi.fn()
		},
		is2D: false,
		size: new Float32Array([32, 32]),
		offset: new Float32Array([0, 0]),
		color: new Float32Array([1, 1, 1, 1]),
		angle: 0,
		image: { size: new Float32Array([0, 0]), texture: null, palette: null, frame: null, spr: null },
		renderCanvas: vi.fn(() => false),
		render: vi.fn()
	},
	getFrameCanvas: vi.fn(() => {
		const c = document.createElement('canvas');
		c.width = 16;
		c.height = 16;
		return c;
	})
}));

describe('EntityRoom zero-reflow positioning', () => {
	it('positions via translate3d without reading clientWidth and skips unchanged frames', async () => {
		const { Room } = await import('Renderer/Entity/EntityRoom.js');
		const Mouse = (await import('Controls/MouseEventHandler.js')).default;
		Mouse.screen.width = 1920;
		Mouse.screen.height = 1080;

		const room = new Room({ culled: false });
		let clientWidthReads = 0;
		let transformWrites = 0;
		const style = {};
		Object.defineProperty(style, 'transform', {
			get: () => style._transform || '',
			set: v => {
				transformWrites++;
				style._transform = v;
			}
		});
		const fakeEl = { style };
		Object.defineProperty(fakeEl, 'clientWidth', {
			get: () => {
				clientWidthReads++;
				return 140;
			}
		});
		room.node = { ui: [fakeEl] };

		const identity = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
		room.render(identity);
		expect(clientWidthReads).toBe(0);
		expect(transformWrites).toBe(1);
		expect(style._transform).toMatch(/^translate3d\(-?\d+px,-?\d+px,0\)$/);

		// Second render with identical projection skips DOM write
		room.render(identity);
		expect(clientWidthReads).toBe(0);
		expect(transformWrites).toBe(1);
	});
});

describe('EntityDisplay lazy canvas and deferred update', () => {
	it('defers canvas creation and drawing while hidden and draws when add() is called', async () => {
		const InitDisplay = (await import('Renderer/Entity/EntityDisplay.js')).default;
		const holder = {};
		InitDisplay.call(holder);

		expect(holder.display._canvas).toBeNull();

		holder.display.name = 'MerchantTest';
		holder.display.update(holder.display.STYLE.DEFAULT);

		// Still hidden: no canvas created yet, marked dirty
		expect(holder.display._canvas).toBeNull();
		expect(holder.display._dirty).toBe(true);

		// Showing it triggers canvas creation and clears dirty flag
		holder.display.add();
		expect(holder.display._canvas).not.toBeNull();
		expect(holder.display._dirty).toBe(false);
	});
});

describe('EntityComposer WebGL2 SpriteBatch bypass', () => {
	let EntityComposer;

	beforeEach(async () => {
		vi.resetModules();
		_composerConfig = false;
		_batchActive = true;
		EntityComposer = (await import('Renderer/Entity/EntityComposer.js')).default;
	});

	it('bypasses CPU compositing when SpriteBatch is active by default and still runs defer() in end()', () => {
		const entity = { effectColor: [1, 1, 1, 1], remove_tick: 0 };
		const deferred = vi.fn();

		EntityComposer.begin(entity);
		expect(EntityComposer.active).toBe(false);
		expect(EntityComposer.capture(entity, { width: 16, height: 16 }, null, [0, 0])).toBe(false);

		EntityComposer.defer(deferred);
		expect(deferred).not.toHaveBeenCalled();

		EntityComposer.end();
		expect(deferred).toHaveBeenCalledTimes(1);
	});

	it('engages CPU compositing when entityComposer config is true or translucent entity matches translucent mode', () => {
		const opaque = { effectColor: [1, 1, 1, 1], remove_tick: 0 };
		const cloaked = { effectColor: [1, 1, 1, 0.5], remove_tick: 0 };

		_composerConfig = 'translucent';
		EntityComposer.begin(opaque);
		expect(EntityComposer.active).toBe(false);
		EntityComposer.end();

		EntityComposer.begin(cloaked);
		expect(EntityComposer.active).toBe(true);
		EntityComposer.end();

		_composerConfig = true;
		EntityComposer.begin(opaque);
		expect(EntityComposer.active).toBe(true);
		EntityComposer.end();
	});

	it('engages CPU compositing automatically when SpriteBatch is inactive (WebGL1 fallback)', () => {
		_batchActive = false;
		const entity = { effectColor: [1, 1, 1, 1], remove_tick: 0 };

		EntityComposer.begin(entity);
		expect(EntityComposer.active).toBe(true);
		EntityComposer.end();
	});
});

describe('Texture retained blob ownership', () => {
	it('tracks and releases retained blob URLs without revoking unknown URLs', async () => {
		const Texture = (await import('Utils/Texture.js')).default;
		const revokeSpy = vi.fn();
		const origRevoke = URL.revokeObjectURL;
		URL.revokeObjectURL = revokeSpy;
		try {
			Texture.retainBlob('blob:cached-bmp');
			expect(Texture.releaseBlob('blob:other')).toBe(false);
			expect(revokeSpy).not.toHaveBeenCalled();

			expect(Texture.releaseBlob('blob:cached-bmp')).toBe(true);
			expect(revokeSpy).toHaveBeenCalledWith('blob:cached-bmp');
			expect(Texture.releaseBlob('blob:cached-bmp')).toBe(false);
		} finally {
			URL.revokeObjectURL = origRevoke;
		}
	});
});
