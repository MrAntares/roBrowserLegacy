import { describe, expect, it, vi } from 'vitest';

const { hooks, showTip } = vi.hoisted(() => ({ hooks: new Map(), showTip: vi.fn() }));

vi.mock('Core/Configs.js', () => ({ default: { get: () => false } }));
vi.mock('Network/NetworkManager.js', () => ({ default: { hookPacket: (packet, fn) => hooks.set(packet, fn) } }));
vi.mock('Network/PacketStructure.js', () => ({ default: { ZC: { UI_OPEN: 'UI_OPEN', UI_OPEN_V3: 'UI_OPEN_V3' } } }));
vi.mock('Network/PacketVerManager.js', () => ({ default: { value: 20220406 } }));
vi.mock('UI/Components/CheckAttendance/CheckAttendance.js', () => ({ default: {} }));
vi.mock('UI/Components/EnchantGrade/EnchantGrade.js', () => ({ default: {} }));
vi.mock('UI/Components/Enchant/Enchant.js', () => ({ default: {} }));
vi.mock('UI/Components/TipBox/TipBox.js', () => ({ default: { showTip } }));

import UIOpen from 'Engine/MapEngine/UIOpen.js';

describe('ZC_UI_OPEN', () => {
	it('opens the tip box on the given tip for TIPBOX_UI (type 5)', () => {
		UIOpen();
		for (const packet of ['UI_OPEN', 'UI_OPEN_V3']) {
			showTip.mockClear();
			hooks.get(packet)({ ui_type: 5, data: 90 });
			expect(showTip).toHaveBeenCalledWith(90);
		}
	});
});
