import { beforeEach, describe, expect, it, vi } from 'vitest';

const handlers = new Map();
const sent = [];

const windowMock = () => ({
	__active: false,
	append: vi.fn(function () {
		this.__active = true;
	}),
	remove: vi.fn(function () {
		this.__active = false;
	}),
	setInfo: vi.fn()
});

vi.mock('DB/DBManager.js', () => ({
	default: { LUA_PATH: 'data/luafiles514/lua files/', getMessage: id => `MSG${id}` }
}));
vi.mock('Network/NetworkManager.js', () => ({
	default: {
		hookPacket: (packet, callback) => handlers.set(packet, callback),
		sendPacket: pkt => sent.push(pkt)
	}
}));
vi.mock('Audio/SoundManager.js', () => ({ default: { play: vi.fn() } }));
vi.mock('UI/UIManager.js', () => ({ default: { showMessageBox: vi.fn() } }));
vi.mock('UI/Components/ChatBox/ChatBox.js', () => ({
	default: { addText: vi.fn(), TYPE: { INFO: 1 }, FILTER: { BATTLEFIELD: 1 } }
}));
vi.mock('UI/Components/EntryQueue/EntryQueue.js', () => ({ default: windowMock() }));
vi.mock('UI/Components/EntryQueue/EntryQueueStandby.js', () => ({ default: windowMock() }));
vi.mock('UI/Components/EntryQueue/EntryQueueRequest.js', () => ({ default: windowMock() }));
vi.mock('UI/Components/EntryQueue/EntryQueueHelp.js', () => ({ default: windowMock() }));
vi.mock('UI/Components/EntryQueue/EntryQueueData.js', async importOriginal => {
	const data = await importOriginal();
	const queues = [
		{ id: 1, name: 'Flavius', displayName: 'Flavius BG', alliance: 10, enemy: 10 },
		{ id: 2, name: 'Tierra', displayName: 'Tierra Gorge', alliance: 5, enemy: 5 }
	];
	return { ...data, loadQueues: () => Promise.resolve(queues), resetQueues: vi.fn() };
});

const { default: PACKET } = await import('Network/PacketStructure.js');
const { default: EntryQueueEngine } = await import('Engine/MapEngine/EntryQueue.js');
const { default: EntryQueue } = await import('UI/Components/EntryQueue/EntryQueue.js');
const { default: Standby } = await import('UI/Components/EntryQueue/EntryQueueStandby.js');
const { default: Request } = await import('UI/Components/EntryQueue/EntryQueueRequest.js');
const { queueState, resetQueues } = await import('UI/Components/EntryQueue/EntryQueueData.js');

EntryQueueEngine.init();
const on = (packet, fields) => handlers.get(packet)(fields);
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('EntryQueueEngine', () => {
	beforeEach(() => {
		EntryQueueEngine.clean();
		sent.length = 0;
	});

	it('waits for the battleground the server names, whatever the list shows', async () => {
		queueState.current = { name: 'Tierra', displayName: 'Tierra Gorge' };
		on(PACKET.ZC.ACK_ENTRY_QUEUE_APPLY, { result: 1, name: 'Flavius' });
		on(PACKET.ZC.NOTIFY_ENTRY_QUEUE_APPLY, { name: 'Flavius', ranking: 3 });
		await flush();
		expect(queueState.applied.displayName).toBe('Flavius BG');
		expect(Standby.setInfo).toHaveBeenLastCalledWith('Flavius', 20, 3);

		Standby.onCancel();
		expect(sent.at(-1).name).toBe('Flavius');

		on(PACKET.ZC.NOTIFY_LOBBY_ADMISSION, { name: 'Flavius', lobbyName: 'lobby' });
		await flush();
		Request.onAnswer(true);
		expect(sent.at(-1)).toMatchObject({ name: 'Flavius', lobbyName: 'lobby', result: 1 });
	});

	it('closes the waiting window and the call when the server ends the queue', async () => {
		on(PACKET.ZC.ACK_ENTRY_QUEUE_APPLY, { result: 1, name: 'Flavius' });
		on(PACKET.ZC.NOTIFY_LOBBY_ADMISSION, { name: 'Flavius', lobbyName: 'lobby' });
		await flush();
		expect(Standby.__active && Request.__active).toBe(true);

		on(PACKET.ZC.ENTRY_QUEUE_INIT, {});
		expect(Standby.__active || Request.__active).toBe(false);
		expect(queueState.queueName).toBe('');
		Standby.onCancel();
		expect(sent).toEqual([]);
	});

	it('shows the closed waiting window again with what it showed', async () => {
		on(PACKET.ZC.ACK_ENTRY_QUEUE_APPLY, { result: 1, name: 'Flavius' });
		on(PACKET.ZC.NOTIFY_ENTRY_QUEUE_APPLY, { name: 'Flavius', ranking: 2 });
		await flush();
		Standby.remove();
		Standby.setInfo.mockClear();

		EntryQueue.onShowStandby();
		expect(Standby.__active).toBe(true);
		expect(Standby.setInfo).toHaveBeenCalledWith('Flavius', 20, 2);
	});

	it('forgets the battlegrounds read on leaving the map server', () => {
		resetQueues.mockClear();
		EntryQueueEngine.clean();
		expect(resetQueues).toHaveBeenCalled();
	});
});
