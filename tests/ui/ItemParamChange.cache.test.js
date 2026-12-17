import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
	send: vi.fn(),
	equipped: []
}));

vi.mock('Core/Thread.js', () => ({
	default: {
		send: mocks.send,
		hook: vi.fn()
	}
}));

vi.mock('DB/DBManager.js', () => ({
	default: {
		INTERFACE_PATH: 'data/texture/유저인터페이스/',
		getMessage: id => String(id)
	}
}));

vi.mock('Core/Preferences.js', () => ({
	default: {
		get: (_name, defaults) => ({ ...defaults, save: vi.fn() })
	}
}));

vi.mock('Renderer/Renderer.js', () => ({
	default: {
		width: 1024,
		height: 768
	}
}));

vi.mock('UI/UIManager.js', () => ({
	default: {
		addComponent: component => component
	}
}));

vi.mock('UI/Components/Equipment/Equipment.js', () => ({
	default: {
		getEquippedItems: () => mocks.equipped
	}
}));

vi.mock('UI/GUIComponent.js', () => ({
	default: class MockGUIComponent {
		constructor(name) {
			this.name = name;
			this.__active = false;
			this._host = document.createElement('div');
			this._root = document.createElement('div');
			this._host.appendChild(this._root);
		}
		getRoot() {
			return this._root;
		}
		draggable() {}
		append() {
			if (!this._initialized) {
				this._root.innerHTML = this.render();
				this.init();
				this._initialized = true;
			}
			this.__active = true;
			this.onAppend();
		}
		remove() {
			if (this.__active) {
				this.onRemove();
			}
			this.__active = false;
		}
	}
}));

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('ItemParamChange table cache across servers', () => {
	let Client;
	let ItemParamChange;
	let archive;

	beforeEach(async () => {
		vi.resetModules();
		mocks.send.mockReset();
		mocks.equipped = [{ ITID: 2101, equipped: 32 }];

		archive = {
			'data/itemparamtable.txt': '2101#0#2#\r\n',
			'data/itemslottable.txt': '2101#32#\r\n'
		};

		mocks.send.mockImplementation((type, input, callback) => {
			if (type !== 'LOAD_FILE') {
				return;
			}
			const content = archive[input.filename];
			if (content !== undefined) {
				callback(new TextEncoder().encode(content), null, input);
			} else {
				callback(null, 'not found', input);
			}
		});

		Client = (await import('Core/Client.js')).default;
		ItemParamChange = (await import('UI/Components/ItemParamChange/ItemParamChange.js')).default;
	});

	function tableLoadCalls() {
		return mocks.send.mock.calls.filter(
			([type, input]) =>
				type === 'LOAD_FILE' &&
				(input.filename === 'data/itemparamtable.txt' || input.filename === 'data/itemslottable.txt')
		);
	}

	it('reuses parsed tables when reopening shops on one server and reloads after switching servers', async () => {
		// Server 1: Guard has 2 DEF
		ItemParamChange.open();
		await flush();

		expect(tableLoadCalls()).toHaveLength(2);
		expect(ItemParamChange.getRoot().querySelector('.def-before').textContent).toBe('2');
		expect(ItemParamChange.getRoot().querySelector('.def-after').textContent).toBe('2');

		// Closing and reopening a shop on the same server reuses the cached tables
		ItemParamChange.remove();
		ItemParamChange.open();
		ItemParamChange.setItem(2101);
		await flush();

		expect(tableLoadCalls()).toHaveLength(2);
		expect(ItemParamChange.getRoot().querySelector('.def-before').textContent).toBe('2');
		expect(ItemParamChange.getRoot().querySelector('.def-after').textContent).toBe('2');

		// Exit to server list and switch to Server 2 where Guard has 3 DEF
		ItemParamChange.remove();
		archive['data/itemparamtable.txt'] = '2101#0#3#\r\n';
		Client.invalidateDBFiles();

		ItemParamChange.open();
		ItemParamChange.setItem(2101);
		await flush();

		expect(tableLoadCalls()).toHaveLength(4);
		expect(ItemParamChange.getRoot().querySelector('.def-before').textContent).toBe('3');
		expect(ItemParamChange.getRoot().querySelector('.def-after').textContent).toBe('3');

		// Reopening on Server 2 reuses Server 2's parsed tables
		ItemParamChange.remove();
		ItemParamChange.open();
		await flush();

		expect(tableLoadCalls()).toHaveLength(4);
		expect(ItemParamChange.getRoot().querySelector('.def-before').textContent).toBe('3');
	});

	it('ignores an in-flight table load from a previous server generation', async () => {
		const pending = [];
		mocks.send.mockImplementation((type, input, callback) => {
			if (type !== 'LOAD_FILE') {
				return;
			}
			if (input.filename === 'data/itemparamtable.txt' || input.filename === 'data/itemslottable.txt') {
				pending.push({ input, callback });
			} else {
				callback(null, 'not found', input);
			}
		});

		// Start loading Server 1 tables (still in flight)
		ItemParamChange.open();
		expect(pending).toHaveLength(2);
		const server1Pending = pending.splice(0);

		// Switch servers before Server 1's files arrive
		ItemParamChange.remove();
		Client.invalidateDBFiles();

		// Open shop on Server 2 and resolve Server 2's tables (Guard = 3 DEF)
		ItemParamChange.open();
		expect(pending).toHaveLength(2);
		for (const req of pending) {
			const text = req.input.filename === 'data/itemparamtable.txt' ? '2101#0#3#\r\n' : '2101#32#\r\n';
			req.callback(new TextEncoder().encode(text), null, req.input);
		}
		await flush();
		expect(ItemParamChange.getRoot().querySelector('.def-before').textContent).toBe('3');

		// Late responses from Server 1 must not overwrite Server 2's stats
		for (const req of server1Pending) {
			const text = req.input.filename === 'data/itemparamtable.txt' ? '2101#0#2#\r\n' : '2101#32#\r\n';
			req.callback(new TextEncoder().encode(text), null, req.input);
		}
		await flush();
		expect(ItemParamChange.getRoot().querySelector('.def-before').textContent).toBe('3');
	});
});
