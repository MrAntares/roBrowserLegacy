import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({ sent: [], tooltip: null }));

vi.mock('Network/NetworkManager.js', () => ({
	default: { sendPacket: pkt => mocks.sent.push(pkt), hookPacket: vi.fn() }
}));
vi.mock('Core/Client.js', () => ({ default: { loadFile: vi.fn() } }));
vi.mock('DB/DBManager.js', () => ({
	default: {
		INTERFACE_PATH: 'data/texture/',
		getMessage: id => String(id),
		getClientMessage: name => (name === 'MSI_MILEAGE_HELP' ? 'Up to %d points.' : 'NO MSG ' + name)
	}
}));
vi.mock('UI/GUI/ButtonTooltip.js', () => ({
	showButtonTooltip: (text, x, y) => (mocks.tooltip = { text, x, y }),
	hideButtonTooltip: () => (mocks.tooltip = null)
}));
vi.mock('Core/Preferences.js', () => ({
	default: { get: (_name, defaults) => ({ ...defaults, save: vi.fn() }) }
}));
vi.mock('UI/UIManager.js', () => ({ default: { addComponent: component => component } }));

const PACKET = (await import('Network/PacketStructure.js')).default;
const BinaryReader = (await import('Utils/BinaryReader.js')).default;
const Session = (await import('Engine/SessionStorage.js')).default;
const MapState = (await import('DB/Map/MapState.js')).default;
const PCGoldTimer = (await import('UI/Components/PCGoldTimer/PCGoldTimer.js')).default;

describe('PCGoldTimer.formatTime', () => {
	it('is the time left in the hour as "%02d : %02d"', () => {
		expect(PCGoldTimer.formatTime(5, 0, 0)).toBe('60 : 00');
		expect(PCGoldTimer.formatTime(5, 600, 0)).toBe('50 : 00');
		expect(PCGoldTimer.formatTime(5, 3475, 0)).toBe('02 : 05');
	});

	it('counts whole seconds since the packet and stops at zero', () => {
		expect(PCGoldTimer.formatTime(5, 0, 999)).toBe('60 : 00');
		expect(PCGoldTimer.formatTime(5, 0, 1000)).toBe('59 : 59');
		expect(PCGoldTimer.formatTime(5, 3599, 5000)).toBe('00 : 00');
		expect(PCGoldTimer.formatTime(5, 3600, 0)).toBe('00 : 00');
	});

	it('is "-- : --" once the points are full', () => {
		expect(PCGoldTimer.formatTime(300, 3600, 0)).toBe('-- : --');
	});
});

describe('PCGoldTimer.setData', () => {
	it('keeps an active cafe in the session and drops an inactive one', () => {
		PCGoldTimer.setData({ isActive: 1, mode: 2, point: 7, playedTime: 60 });
		expect(Session.PCGoldTimer).toMatchObject({ isActive: 1, point: 7, backgroundImage: 'mileage_bg2.bmp' });
		PCGoldTimer.setData({ isActive: 0, mode: 1, point: 7, playedTime: 0 });
		expect(Session.PCGoldTimer).toBe(null);
	});
});

describe('click', () => {
	beforeEach(() => {
		mocks.sent.length = 0;
		PCGoldTimer.render = () => '<div id="PCGoldTimer"><button class="container"></button></div>';
	});

	function click() {
		const host = document.createElement('div');
		const root = host.attachShadow({ mode: 'open' });
		root.innerHTML = PCGoldTimer.render();
		PCGoldTimer.getRoot = () => root;
		PCGoldTimer.init();
		root.querySelector('.container').click();
	}

	it('asks for the Gold PC Cafe NPC', () => {
		Session.mapState = { type: 0 };
		click();
		expect(mocks.sent).toHaveLength(1);
		expect(mocks.sent[0].name).toBe('GOLDPCCAFE');
	});

	it('shows the mileage help by message name on hover', () => {
		Session.mapState = { type: 0 };
		click();
		const container = PCGoldTimer.getRoot().querySelector('.container');
		container.dispatchEvent(new MouseEvent('mouseenter'));
		expect(mocks.tooltip.text).toBe('Up to 300 points.');
		container.dispatchEvent(new MouseEvent('mouseleave'));
		expect(mocks.tooltip).toBe(null);
	});

	it('does nothing on a PvP tournament map', () => {
		Session.mapState = { type: MapState.MapType.PVP_TOURNAMENT };
		click();
		expect(mocks.sent).toHaveLength(0);
	});
});

describe('ZC_GOLDPCCAFE_POINT', () => {
	it('reads the cafe state', () => {
		const buffer = new ArrayBuffer(10);
		const view = new DataView(buffer);
		view.setUint8(0, 1);
		view.setUint8(1, 2);
		view.setUint32(2, 42, true);
		view.setUint32(6, 1800, true);
		const pkt = new PACKET.ZC.GOLDPCCAFE_POINT(new BinaryReader(buffer), 10);
		expect(pkt).toMatchObject({ isActive: 1, mode: 2, point: 42, playedTime: 1800 });
	});
});
