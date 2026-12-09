import { describe, it, expect, vi } from 'vitest';

const { loadFile } = vi.hoisted(() => ({ loadFile: vi.fn() }));
vi.mock('Core/Client.js', () => ({ default: { loadFile } }));

import { parse, key, get, load } from 'DB/Map/ViewPointTable.js';

describe('ViewPointTable (CSession::LoadMapViewParameters)', () => {
	const text = [
		'// range 230 scope 170',
		'//ex_map02.rsw#\t250#\t250#\t500#\t\t0#\t\t90#\t\t45#\t\t-40#\t\t-65#\t\t-65#',
		'ecl_hub01.rsw#\t210#\t50#\t250#\t\t45#\t\t65#\t\t50#\t\t-35#\t\t-45#\t\t-40#',
		'job_star.rsw#\t400#\t0#\t400#\t\t0#\t\t0#\t/\t0#\t\t-20#\t\t-20#\t\t-20#',
		'que_moon.rsw#\t400.9#\t0#\t400#\t0#\t0#\t0#\t-20#\t-20#\t-20#'
	].join('\r\n');

	it('reads a name and nine values a record, comments included as the client does', () => {
		const table = parse(text);
		expect(table.get('ecl_hub01.rsw')).toEqual([210, 50, 250, 45, 65, 50, -35, -45, -40]);
		// a commented record is read too, under a name no map has
		expect(table.has('//ex_map02.rsw')).toBe(true);
	});

	it('takes each value as atof then a 16-bit integer', () => {
		const table = parse(text);
		// "\t/\t0": atof stops at the slash
		expect(table.get('job_star.rsw')[5]).toBe(0);
		expect(table.get('que_moon.rsw')[0]).toBe(400);
	});

	it('looks instance copies up without the three characters four before the @', () => {
		expect(key('prontera.gat')).toBe('prontera.rsw');
		expect(key('1@infi.rsw')).toBe('1@infi.rsw');
		expect(key('0001@tower.rsw')).toBe('1@tower.rsw');
	});

	it('empties the table before loading, so a server without the file keeps no maps', async () => {
		loadFile.mockImplementationOnce((path, onload) => onload(text));
		expect(await load()).toBe(true);
		expect(get('ecl_hub01.rsw')).not.toBeNull();

		loadFile.mockImplementationOnce((path, onload, onerror) => onerror());
		expect(await load()).toBe(false);
		expect(get('ecl_hub01.rsw') ?? null).toBeNull();
	});
});
