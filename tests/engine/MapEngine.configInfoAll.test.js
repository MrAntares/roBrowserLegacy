import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('Core/Client.js', () => ({
	default: {
		loadFile: vi.fn((path, onLoad) => {
			if (typeof onLoad === 'function') {
				onLoad(path);
			}
		}),
		getFile: vi.fn((path, onLoad) => {
			if (typeof onLoad === 'function') {
				onLoad(path);
			}
		}),
		loadFiles: vi.fn((paths, onLoad) => {
			if (typeof onLoad === 'function') {
				onLoad(...paths);
			}
		})
	}
}));

import PACKET from 'Network/PacketStructure.js';
import PACKETVER from 'Network/PacketVerManager.js';
import BinaryReader from 'Utils/BinaryReader.js';
import Session from 'Engine/SessionStorage.js';
import Equipment from 'UI/Components/Equipment/Equipment.js';
import PetInformations from 'UI/Components/PetInformations/PetInformations.js';
import HomunInformations from 'UI/Components/HomunInformations/HomunInformations.js';
import { onConfigInfoAll } from 'Engine/MapEngine.js';

function readConfigInfoAll({ open_equip, call_deny, pet_autofeed, homun_autofeed, costume }) {
	const buf = new ArrayBuffer(8);
	const view = new DataView(buf);
	view.setUint8(0, open_equip);
	view.setUint8(1, call_deny);
	view.setUint8(2, pet_autofeed);
	view.setUint8(3, homun_autofeed);
	view.setUint32(4, costume, true);
	const fp = new BinaryReader(buf);
	return new PACKET.ZC.CONFIG_INFO_ALL(fp, buf.byteLength);
}

describe('MapEngine onConfigInfoAll (0x0BC9)', () => {
	let origPacketVer;
	let origEntity;
	let origHomunOnConfigUpdate;
	let origEquipOnConfigUpdate;

	beforeEach(() => {
		origPacketVer = PACKETVER.value;
		origEntity = Session.Entity;

		PACKETVER.value = 20250101;
		Session.Entity = { call_flag: 0, life: { hp: 100 } };

		Equipment.selectUIVersion();
		if (!Equipment.getRoot()) {
			Equipment.prepare();
		}
		if (!HomunInformations.getRoot()) {
			HomunInformations.prepare();
		}

		origHomunOnConfigUpdate = HomunInformations.onConfigUpdate;
		origEquipOnConfigUpdate = Equipment.onConfigUpdate;
	});

	afterEach(async () => {
		await new Promise(resolve => setTimeout(resolve, 0));
		PACKETVER.value = origPacketVer;
		Session.Entity = origEntity;
		HomunInformations.onConfigUpdate = origHomunOnConfigUpdate;
		Equipment.onConfigUpdate = origEquipOnConfigUpdate;
		vi.restoreAllMocks();
	});

	it('applies all server map-entry settings including homun_autofeed and costume and syncs both toggles', () => {
		const petFeedSpy = vi.spyOn(PetInformations, 'setFeedConfig').mockImplementation(() => {});
		const homunUpdates = [];
		const equipUpdates = [];

		HomunInformations.onConfigUpdate = (type, value) => homunUpdates.push([type, value]);
		Equipment.onConfigUpdate = (type, value) => equipUpdates.push([type, value]);

		// Start with client defaults: homun autoFeed = 0 (off), costume hidden = 0 (showing costumes)
		HomunInformations.setFeedConfig(0);
		Equipment.setCostumeConfig(0);

		// Server reports opposite values on map entry: homun_autofeed = 1 (on), costume = 1 (hidden)
		const pktOn = readConfigInfoAll({
			open_equip: 1,
			call_deny: 1,
			pet_autofeed: 1,
			homun_autofeed: 1,
			costume: 1
		});
		onConfigInfoAll(pktOn);

		expect(Session.Entity.call_flag).toBe(1);
		expect(petFeedSpy).toHaveBeenCalledWith(1);

		const homunBtn = HomunInformations.getRoot().querySelector('.homun_auto_feed');
		const costumeBtn = Equipment.getRoot().querySelector('.show_costume');
		expect(homunBtn).toBeTruthy();
		expect(costumeBtn).toBeTruthy();
		expect(homunBtn.style.backgroundImage).toContain('checkbox_1.bmp');
		expect(costumeBtn.style.backgroundImage).toContain('checkbox_0.bmp');

		// First click must invert server state (send 0, not resend 1)
		homunBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		costumeBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

		expect(homunUpdates).toEqual([[3, 0]]);
		expect(equipUpdates).toEqual([[5, 0]]);

		// Verify opposite server values: homun_autofeed = 0, costume = 0 -> first click sends 1
		homunUpdates.length = 0;
		equipUpdates.length = 0;

		const pktOff = readConfigInfoAll({
			open_equip: 0,
			call_deny: 0,
			pet_autofeed: 0,
			homun_autofeed: 0,
			costume: 0
		});
		onConfigInfoAll(pktOff);

		expect(Session.Entity.call_flag).toBe(0);
		expect(petFeedSpy).toHaveBeenLastCalledWith(0);
		expect(homunBtn.style.backgroundImage).toContain('checkbox_0.bmp');
		expect(costumeBtn.style.backgroundImage).toContain('checkbox_1.bmp');

		homunBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		costumeBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

		expect(homunUpdates).toEqual([[3, 1]]);
		expect(equipUpdates).toEqual([[5, 1]]);
	});
});
