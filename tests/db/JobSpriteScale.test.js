import { describe, expect, it } from 'vitest';

import { spriteScale } from 'DB/Jobs/JobClassification.js';

describe('Job sprite scale (CSession::GetSkillFactor)', () => {
	it('is 1 for every job that is not a baby', () => {
		for (const job of [0, 7, 23, 1002, 4008, 4054, 4218, 4252, 4302, 4351, 4353]) {
			expect(spriteScale(job)).toBe(1);
		}
	});

	it('is 0.75 for the first-class babies and the baby super novices', () => {
		for (const job of [4023, 4026, 4029, 4045, 4191]) {
			expect(spriteScale(job)).toBe(0.75);
		}
	});

	it('is 0.8 for the baby Doram', () => {
		expect(spriteScale(4220)).toBe(0.8);
	});

	it('is 0.82 for the other baby jobs, those roBrowser BabyTable missed included', () => {
		for (const job of [4030, 4044, 4096, 4111, 4112, 4158, 4182, 4193, 4194, 4205, 4210, 4222, 4230, 4237, 4238, 4241, 4242, 4244, 4247, 4248, 4352, 4354]) {
			expect(spriteScale(job)).toBe(0.82);
		}
	});
});
