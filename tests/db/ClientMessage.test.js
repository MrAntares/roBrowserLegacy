import { describe, expect, it } from 'vitest';

const { createSystemDatabase, MsgStringTable, MsgStringNames, resetSystemData } = await import(
	'DB/System/SystemDatabase.js'
);
const { SystemDatabase } = createSystemDatabase({}, () => 0);

describe('getClientMessage', () => {
	it('looks msgstringtable.csv rows up by name, not by their position', () => {
		resetSystemData();
		// the file is in its own client's order: this row is 4332 there, 4335 in the exe
		MsgStringTable[4332] = 'cooldown note';
		MsgStringTable[4335] = '[%s] acquired %s from [%s].';
		MsgStringNames.MSI_SKILL_DELAY_INFO_SO_EL_ACTION = 'cooldown note';
		MsgStringNames.MSI_BROADCASTING_SPECIAL_ITEM_OBTAIN_WITH_ITEM_LINK = '[%s] acquired %s from [%s].';

		expect(SystemDatabase.getClientMessage('MSI_SKILL_DELAY_INFO_SO_EL_ACTION', 4335)).toBe('cooldown note');
		expect(SystemDatabase.getClientMessage('MSI_STAND_BY_CANCEL', 4334, '')).toBe('');
	});

	it('falls back to the id for msgstringtable.txt, which has no names', () => {
		resetSystemData();
		MsgStringTable[1336] = 'Memorial Dungeon';
		expect(SystemDatabase.getClientMessage('MSI_MEMORIAL_DUN', 1336)).toBe('Memorial Dungeon');
	});
});
