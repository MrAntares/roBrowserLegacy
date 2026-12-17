import { describe, it, expect, vi } from 'vitest';

// Data read for a newer server earlier in the session still says the box is sold for cash
const lua = vi.hoisted(() => ({ isPaidItem: () => true, isLoaded: () => true, load: async () => true }));
vi.mock('UI/Components/ProbabilityTable/ProbabilityTableLua.js', () => ({ default: lua }));
vi.mock('Core/Client.js', () => ({
	default: {
		loadFile() {
			throw new Error('past updateHelp');
		}
	}
}));

const { default: ItemInfo } = await import('UI/Components/ItemInfo/ItemInfo.js');
const { default: PACKETVER } = await import('Network/PacketVerManager.js');

/** setItem up to the help button: the rest of the window is not built here */
function showHelpFor(itemId) {
	const root = document.createElement('div');
	root.innerHTML = '<button class="help shown"></button>';
	ItemInfo._shadow = root;
	expect(() => ItemInfo.setItem({ ITID: itemId, IsIdentified: true })).toThrow('past updateHelp');
	return root.querySelector('.help').classList.contains('shown');
}

describe('ItemInfo help button (probability table)', () => {
	it('shows for a box sold for cash', () => {
		PACKETVER.value = 20181024;
		expect(showHelpFor(12609)).toBe(true);
	});

	it('is hidden before PACKETVER 20181024, whatever odds are cached', () => {
		PACKETVER.value = 20180620;
		expect(showHelpFor(12609)).toBe(false);
	});
});
