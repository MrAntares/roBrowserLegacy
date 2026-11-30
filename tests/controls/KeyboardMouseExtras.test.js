import { describe, it, expect, vi, beforeEach } from 'vitest';

const move = vi.fn();
const session = { Entity: null, moveAction: 'pending', autoFollow: true };
const settings = { wasdWalk: false, wheelTarget: false };
const shortCutOption = { isCapturing: false };
let entities = [];
let focus = null;
let clock = 1000000;

vi.mock('UI/Components/JoystickUI/JoystickCharacterControl.js', () => ({ default: { move } }));
vi.mock('UI/Components/ShortCutOption/ShortCutOption.js', () => ({ default: shortCutOption }));
vi.mock('Preferences/Controls.js', () => ({ default: settings }));
vi.mock('Engine/SessionStorage.js', () => ({ default: session }));
vi.mock('Core/Events.js', () => ({ default: { setTimeout: vi.fn(() => 1), clearTimeout: vi.fn() } }));
vi.mock('Controls/KeyEventHandler.js', () => ({ default: { ALT: false, CTRL: false, SHIFT: false } }));
vi.mock('Renderer/EntityManager.js', () => ({
	default: {
		forEach: cb => entities.forEach(cb),
		get: gid => entities.find(e => e.GID === gid) || null,
		getFocusEntity: () => focus,
		setFocusEntity: e => {
			focus = e;
		}
	}
}));

const { default: KeyboardWalk } = await import('Controls/KeyboardWalk.js');
const { default: WheelTarget } = await import('Controls/WheelTarget.js');

const ACTION = { SIT: 2, DIE: 8, IDLE: 0 };
function Player() {}
Player.TYPE_MOB = 5;
Player.prototype.ACTION = ACTION;

function makePlayer() {
	const p = new Player();
	p.position = [100, 100, 0];
	p.action = ACTION.IDLE;
	return p;
}

function mob(gid, x, y, extra = {}) {
	return {
		GID: gid,
		objecttype: Player.TYPE_MOB,
		position: [x, y, 0],
		action: ACTION.IDLE,
		ACTION,
		remove_tick: 0,
		onFocus: vi.fn(),
		onFocusEnd: vi.fn(),
		...extra
	};
}

const key = (which, mods = {}) => ({ which, altKey: false, ctrlKey: false, shiftKey: false, metaKey: false, ...mods });
const wheel = (deltaY, mods = {}) => ({ deltaY, ctrlKey: false, shiftKey: false, altKey: false, preventDefault: vi.fn(), ...mods });

beforeEach(() => {
	KeyboardWalk.release(false);
	move.mockClear();
	settings.wasdWalk = false;
	settings.wheelTarget = false;
	shortCutOption.isCapturing = false;
	session.Entity = makePlayer();
	session.moveAction = 'pending';
	session.autoFollow = true;
	entities = [];
	focus = null;
	// One wheel turn per test, well apart from the previous one
	clock += 1000;
	vi.spyOn(Date, 'now').mockReturnValue(clock);
});

describe('KeyboardWalk', () => {
	it('does nothing while the switch is off (default)', () => {
		expect(KeyboardWalk.onKeyDown(key(87))).toBe(false);
		expect(move).not.toHaveBeenCalled();
	});

	it('walks with W and drops the pending action', () => {
		settings.wasdWalk = true;
		const target = mob(1, 101, 101);
		focus = target;
		expect(KeyboardWalk.onKeyDown(key(87))).toBe(true);
		expect(move).toHaveBeenCalledWith(0, 1);
		expect(session.moveAction).toBeNull();
		expect(session.autoFollow).toBe(false);
		expect(target.onFocusEnd).toHaveBeenCalled();
		expect(focus).toBeNull();
	});

	it('swallows auto-repeat without sending another step', () => {
		settings.wasdWalk = true;
		KeyboardWalk.onKeyDown(key(68));
		KeyboardWalk.onKeyDown(key(68));
		expect(move).toHaveBeenCalledTimes(1);
	});

	it('stops on the current cell when the last key is released', () => {
		settings.wasdWalk = true;
		KeyboardWalk.onKeyDown(key(83));
		window.dispatchEvent(Object.assign(new Event('keyup'), { which: 83 }));
		expect(move).toHaveBeenLastCalledWith(0, 0);
	});

	it('leaves other keys and modifier combos alone', () => {
		settings.wasdWalk = true;
		expect(KeyboardWalk.onKeyDown(key(81))).toBe(false);
		expect(KeyboardWalk.onKeyDown(key(87, { ctrlKey: true }))).toBe(false);
		expect(KeyboardWalk.onKeyDown(key(87, { altKey: true }))).toBe(false);
		expect(move).not.toHaveBeenCalled();
	});

	it('lets Shortcut Settings capture the key', () => {
		settings.wasdWalk = true;
		shortCutOption.isCapturing = true;
		expect(KeyboardWalk.onKeyDown(key(87))).toBe(false);
	});

	it('does not walk while sitting', () => {
		settings.wasdWalk = true;
		session.Entity.action = ACTION.SIT;
		expect(KeyboardWalk.onKeyDown(key(87))).toBe(true);
		expect(move).not.toHaveBeenCalled();
	});
});

describe('WheelTarget', () => {
	it('does nothing while the switch is off (default)', () => {
		const event = wheel(100);
		expect(WheelTarget.onWheel(event)).toBe(false);
		expect(event.preventDefault).not.toHaveBeenCalled();
	});

	it('keeps Ctrl + wheel for the camera zoom and blocks the page zoom', () => {
		settings.wheelTarget = true;
		const event = wheel(100, { ctrlKey: true });
		expect(WheelTarget.onWheel(event)).toBe(false);
		expect(event.preventDefault).toHaveBeenCalled();
	});

	it('keeps Shift + wheel for the camera', () => {
		settings.wheelTarget = true;
		expect(WheelTarget.onWheel(wheel(100, { shiftKey: true }))).toBe(false);
	});

	it('attacks the nearest living monster in range through onFocus', () => {
		settings.wheelTarget = true;
		const far = mob(1, 110, 100);
		const near = mob(2, 102, 100);
		const dead = mob(3, 100, 101, { action: ACTION.DIE });
		const outOfRange = mob(4, 130, 100);
		entities = [far, near, dead, outOfRange];

		expect(WheelTarget.onWheel(wheel(100))).toBe(true);
		expect(near.onFocus).toHaveBeenCalled();
		expect(focus).toBe(near);
		expect(dead.onFocus).not.toHaveBeenCalled();
		expect(outOfRange.onFocus).not.toHaveBeenCalled();
	});

	it('moves to the next monster and ends the previous focus', () => {
		settings.wheelTarget = true;
		const near = mob(2, 102, 100);
		const far = mob(1, 110, 100);
		entities = [far, near];
		focus = near;

		WheelTarget.cycle(1);
		expect(near.onFocusEnd).toHaveBeenCalled();
		expect(far.onFocus).toHaveBeenCalled();
		expect(focus).toBe(far);
	});
});
