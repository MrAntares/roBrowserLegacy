import { describe, it, expect, vi } from 'vitest';

import DB from 'DB/DBManager.js';
import JobId from 'DB/Jobs/JobConst.js';
import PalNameTable from 'DB/Jobs/PalNameTable.js';

// The client's own files name a costume_1 body's palettes with the body's `_1`
// after the palette number, e.g. costume_1/<rune dragon>_<sex>_3_1.pal.
describe('DB.getBodyPalPath', () => {
	it('names a costume_1 palette with the trailing _1', () => {
		for (const job of [JobId.RUNE_KNIGHT_2ND, JobId.RUNE_KNIGHT2_2ND]) {
			const path = DB.getBodyPalPath(job, 3, 1);
			expect(path).toContain('/' + PalNameTable[job] + '_');
			expect(path).toMatch(/_3_1\.pal$/);
		}
	});

	it('names any other palette without it', () => {
		const path = DB.getBodyPalPath(JobId.RUNE_KNIGHT2, 3, 1);
		expect(path).toContain('/' + PalNameTable[JobId.RUNE_KNIGHT2] + '_');
		expect(path).toMatch(/[^_]_3\.pal$/);
		expect(path).not.toContain('costume_1');
	});
});

// EquipmentResourceMgr::GetBodyPalName / GetHeadPalName: a Doram's palettes are under palette/도람족 (cp949)
describe("a Doram's palettes", () => {
	const DORAM = '\xb5\xb5\xb6\xf7\xc1\xb7';

	it('takes the body palette from the race folder', () => {
		expect(DB.getBodyPalPath(JobId.DO_SUMMONER, 2, 0).startsWith(`data/palette/${DORAM}/body/${PalNameTable[JobId.DO_SUMMONER]}_`)).toBe(true);
		expect(DB.getBodyPalPath(JobId.SPIRIT_HANDLER, 1, 1)).toContain(`data/palette/${DORAM}/body/`);
		expect(DB.getBodyPalPath(JobId.SWORDMAN, 1, 1)).not.toContain(DORAM);
	});

	it('takes the head palette from the race folder for every Doram job, heads outside 1..10 as 10', () => {
		expect(DB.getHeadPalPath(3, 1, JobId.SPIRIT_HANDLER, 1)).toContain(`data/palette/${DORAM}/`);
		expect(DB.getHeadPalPath(0, 1, JobId.DO_SUMMONER, 1)).toBe(DB.getHeadPalPath(10, 1, JobId.DO_SUMMONER, 1));
		expect(DB.getHeadPalPath(3, 1, JobId.NOVICE, 1)).not.toContain(DORAM);
	});
});

// CSession::NormalizeHead and EquipmentResourceMgr::GetHeadName (HeadResources.cpp)
describe("a human's head 0 and out-of-range heads", () => {
	it('reads head 0\'s palette from the job\'s default head', () => {
		// Acolyte (4) -> head 5, Swordman (1) -> head 2, a Knight (7) -> head 1
		expect(DB.getHeadPalPath(0, 3, JobId.ACOLYTE, 1)).toBe(DB.getHeadPalPath(5, 3, JobId.ACOLYTE, 1));
		expect(DB.getHeadPalPath(0, 3, JobId.SWORDMAN, 1)).toBe(DB.getHeadPalPath(2, 3, JobId.SWORDMAN, 1));
		expect(DB.getHeadPalPath(0, 3, JobId.KNIGHT, 0)).toBe(DB.getHeadPalPath(1, 3, JobId.KNIGHT, 0));
	});

	it('draws a human head outside 0..45 as 13 and a Doram head outside 1..10 as 10', () => {
		expect(DB.getHeadPath(60, JobId.KNIGHT, 1, false)).toBe(DB.getHeadPath(13, JobId.KNIGHT, 1, false));
		expect(DB.getHeadPath(0, JobId.DO_SUMMONER, 1, false)).toBe(DB.getHeadPath(10, JobId.DO_SUMMONER, 1, false));
	});
});
