import { describe, expect, it, vi } from 'vitest';

vi.mock('Core/Client.js', () => ({ default: { loadFile: () => {} } }));

import ShadowFactor from 'DB/Monsters/ShadowFactor.js';

describe('Shadow size (CSession::GetNpcLocationRadius)', () => {
	it('uses roBrowser own table before the lua is loaded', () => {
		expect(ShadowFactor.get(1002)).toBe(1.0);
		expect(ShadowFactor.get(1008)).toBe(0.3);
	});

	it('reads the dump of the client lua', () => {
		const dump = ShadowFactor.parseDump('13=1.5,45=0,1090=1.2,2608=0.84|2075=2,2251=1');
		expect(dump.factors).toEqual({ 13: 1.5, 45: 0, 1090: 1.2, 2608: 0.84 });
		expect(dump.radii).toEqual({ 2075: 2, 2251: 1 });
	});

	it('takes the radius first (× 2 + 1), then the lua factor, then 1', () => {
		ShadowFactor.apply(ShadowFactor.parseDump('13=1.5,45=0,1090=1.2,2075=0.5|2075=2,2251=1'));
		expect(ShadowFactor.get(2075)).toBe(5);
		expect(ShadowFactor.get(2251)).toBe(3);
		expect(ShadowFactor.get(13)).toBe(1.5);
		expect(ShadowFactor.get(45)).toBe(0);
		expect(ShadowFactor.get(1090)).toBe(1.2);
		// a job the lua does not list: 1, even where roBrowser's table had one
		expect(ShadowFactor.get(1008)).toBe(1.0);
		expect(ShadowFactor.get(0)).toBe(1.0);
	});

	it('goes back to roBrowser own table on reset (a server without the lua)', () => {
		ShadowFactor.apply(ShadowFactor.parseDump('1008=2|'));
		expect(ShadowFactor.get(1008)).toBe(2);
		ShadowFactor.reset();
		expect(ShadowFactor.get(1008)).toBe(0.3);
	});
});
