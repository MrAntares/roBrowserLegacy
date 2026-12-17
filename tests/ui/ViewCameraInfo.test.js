import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('Network/NetworkManager.js', () => ({ default: { hookPacket: vi.fn(), sendPacket: vi.fn() } }));
vi.mock('Network/PacketVerManager.js', () => ({ default: { value: 20260219 } }));
const addText = vi.fn();
vi.mock('UI/Components/ChatBox/ChatBox.js', () => ({
	default: { addText, TYPE: { INFO: 1 }, FILTER: { PUBLIC_LOG: 0 } }
}));
const windowMock = { append: vi.fn(), remove: vi.fn() };
vi.mock('UI/Components/ViewCameraInfo/ViewCameraInfo.js', () => ({ default: windowMock }));
const setClientView = vi.fn();
vi.mock('Renderer/Camera.js', () => ({ default: { setClientView } }));

const Network = (await import('Network/NetworkManager.js')).default;
const PACKETVER = (await import('Network/PacketVerManager.js')).default;
const Session = (await import('Engine/SessionStorage.js')).default;
const PACKET = (await import('Network/PacketStructure.js')).default;
const PacketRegister = (await import('Network/PacketRegister.js')).default;
const BinaryReader = (await import('Utils/BinaryReader.js')).default;
const { onCameraInfo, sendCameraInfo, parseSetCamera, onMapStart } = await import('Engine/MapEngine/CameraInfo.js');
const { cameraLines, formatValue } = await import('UI/Components/ViewCameraInfo/CameraLines.js');

const VIEW = { distance: 312.5, yaw: 0, pitch: -45 };

describe('CZ/ZC_VIEW_CAMERAINFO (0x0a77, 0x0a78)', () => {
	it('sends the action and the view as three floats', () => {
		const pkt = new PACKET.CZ.VIEW_CAMERAINFO();
		Object.assign(pkt, { action: 0, range: 400, rotation: 45.5, latitude: -50 });
		const view = new DataView(pkt.build().buffer);
		expect(view.byteLength).toBe(15);
		expect(view.getUint16(0, true)).toBe(0x0a77);
		expect(view.getUint8(2)).toBe(0);
		expect([3, 7, 11].map(offset => view.getFloat32(offset, true))).toEqual([400, 45.5, -50]);
	});

	it('reads the answer', () => {
		const bytes = new DataView(new ArrayBuffer(15));
		bytes.setUint16(0, 0x0a78, true);
		bytes.setUint8(2, 1);
		bytes.setFloat32(3, 300, true);
		bytes.setFloat32(7, -10, true);
		bytes.setFloat32(11, -40, true);
		const fp = new BinaryReader(bytes.buffer);
		fp.seek(2);
		const pkt = new PACKET.ZC.VIEW_CAMERAINFO(fp, 15);
		expect(pkt).toMatchObject({ action: 1, range: 300, rotation: -10, latitude: -40 });
		expect(PacketRegister[0xa78]).toBe(PACKET.ZC.VIEW_CAMERAINFO);
		expect(PACKET.ZC.VIEW_CAMERAINFO.size).toBe(15);
	});
});

describe('CGameMode::HandleCameraInfo', () => {
	beforeEach(() => {
		Session.showCameraInfo = false;
		addText.mockClear();
		windowMock.append.mockClear();
		windowMock.remove.mockClear();
		setClientView.mockClear();
	});

	it('toggles the window with action 1, saying so in the chat', () => {
		onCameraInfo({ action: 1, range: 0, rotation: 0, latitude: 0 });
		expect(Session.showCameraInfo).toBe(true);
		expect(windowMock.append).toHaveBeenCalledTimes(1);
		expect(addText).toHaveBeenLastCalledWith('Camera Info On', 1, 0, '#FFFF64');

		onCameraInfo({ action: 1, range: 0, rotation: 0, latitude: 0 });
		expect(Session.showCameraInfo).toBe(false);
		expect(windowMock.remove).toHaveBeenCalledTimes(1);
		expect(addText).toHaveBeenLastCalledWith('Camera Info Off', 1, 0, '#FFFF64');
		expect(setClientView).not.toHaveBeenCalled();
	});

	it('moves the camera with action 0', () => {
		onCameraInfo({ action: 0, range: 400, rotation: 45, latitude: -50 });
		expect(setClientView).toHaveBeenCalledWith(400, 45, -50);
		expect(Session.showCameraInfo).toBe(false);
	});

	it('brings the window back on a new map while it is on', () => {
		onMapStart();
		expect(windowMock.append).not.toHaveBeenCalled();
		Session.showCameraInfo = true;
		onMapStart();
		expect(windowMock.append).toHaveBeenCalledTimes(1);
	});
});

describe('/viewpointvalue and /setcamera (TT_VIEW_CAMERAINFO_ON_OFF, TT_SET_CAMERA)', () => {
	it('sends from 20160525 only', () => {
		Network.sendPacket.mockClear();
		expect(sendCameraInfo(1)).toBe(true);
		expect(Network.sendPacket.mock.calls[0][0]).toMatchObject({ action: 1, range: 0, rotation: 0, latitude: 0 });
		PACKETVER.value = 20160518;
		expect(sendCameraInfo(1)).toBe(false);
		expect(Network.sendPacket).toHaveBeenCalledTimes(1);
		PACKETVER.value = 20260219;
	});

	it('reads three values, or one named value', () => {
		expect(parseSetCamera(['400', '45', '-50'], VIEW)).toEqual({ distance: 400, yaw: 45, pitch: -50 });
		// a third value missing is atof("")
		expect(parseSetCamera(['400', '45'], VIEW)).toEqual({ distance: 400, yaw: 45, pitch: 0 });
		expect(parseSetCamera(['range', '280'], VIEW)).toEqual({ ...VIEW, distance: 280 });
		expect(parseSetCamera(['rotation', '-30'], VIEW)).toEqual({ ...VIEW, yaw: -30 });
		expect(parseSetCamera(['latitude', 'x'], VIEW)).toEqual({ ...VIEW, pitch: 0 });
		// TokenCount() > 2: one word is not a /setcamera
		expect(parseSetCamera(['400'], VIEW)).toBe(null);
	});
});

describe('UIViewCameraInfoWnd::Paint', () => {
	it('writes the view with "%4.3f"', () => {
		expect(formatValue(1.5)).toBe('1.500');
		expect(formatValue(-0.25)).toBe('-0.250');
		expect(cameraLines(VIEW)).toEqual(['range : 312.500', 'rotation : 0.000', 'latitude : -45.000']);
	});
});
