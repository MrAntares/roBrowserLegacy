import { afterEach, describe, expect, it, vi } from 'vitest';
import { CEZ2STRParticle } from 'Renderer/Effects/RagEffect/ClientEffect.js';
import { bindEngine, ResourceMgrInstance, vec3 } from 'Renderer/Effects/RagEffect/CppRuntime.js';

// CEZ2STRParticle::ResolvePath (Particle.cpp): with the "minimum effects" option (229) a .str plays its min_ copy
// from the same folder when the GRF has one (ResourceMgr::Exists), else itself. roBrowser knows whether the GRF has
// a file once a load of it is back: ResourceMgr.Exists answers null until then, and the particle waits at its start.

/** the GRF: the files it has, and the loads asked for, answered when the test says */
const grf = { files: new Set(), asked: [] };
let minimum = 1;
bindEngine({
	option: id => (id === 229 ? minimum : 0),
	loadFile: (path, onload, onerror) => grf.asked.push({ path, answer: () => (grf.files.has(path) ? onload(null) : onerror()) })
});

/** every load asked for so far answered, and the promises after them run */
async function answerAll() {
	const asked = grf.asked.splice(0);
	for (const { answer } of asked) {
		answer();
	}
	await new Promise(resolve => globalThis.setTimeout(resolve, 0));
}

afterEach(() => vi.restoreAllMocks());

const file = name => 'data/texture/effect/' + name.replace(/\\/g, '/');

describe('ResourceMgr.Exists', () => {
	it('answers null until a load of the file is back, then whether it came', async () => {
		grf.files.add(file('effect\\min_a.str'));
		expect(ResourceMgrInstance().Exists('effect\\min_a.str')).toBe(null);
		expect(ResourceMgrInstance().Exists('effect\\min_b.str')).toBe(null);
		// one load each, however often it is asked
		expect(ResourceMgrInstance().Exists('effect\\min_a.str')).toBe(null);
		expect(grf.asked.map(({ path }) => path)).toEqual([file('effect\\min_a.str'), file('effect\\min_b.str')]);
		// a missing min_ copy is no error: the client only asks whether the GRF has it
		const error = vi.spyOn(globalThis.console, 'error').mockImplementation(() => {});
		await answerAll();
		expect(error.mock.calls.filter(([, message]) => /Cannot find/.test(message))).toEqual([]);
		expect(ResourceMgrInstance().Exists('effect\\min_a.str')).toBe(true);
		expect(ResourceMgrInstance().Exists('effect\\min_b.str')).toBe(false);
		expect(grf.asked).toEqual([]);
	});
});

describe('ResourceMgr.Exists with a loader that answers at once', () => {
	it('answers at the first ask', () => {
		grf.files.add(file('effect\\min_now.str'));
		const asked = grf.asked.length;
		bindEngine({
			loadFile: (path, onload, onerror) => (grf.files.has(path) ? onload(null) : onerror())
		});
		try {
			expect(ResourceMgrInstance().Exists('effect\\min_now.str')).toBe(true);
			expect(ResourceMgrInstance().Exists('effect\\min_never.str')).toBe(false);
		} finally {
			bindEngine({
				loadFile: (path, onload, onerror) =>
					grf.asked.push({ path, answer: () => (grf.files.has(path) ? onload(null) : onerror()) })
			});
		}
		expect(grf.asked.length).toBe(asked);
	});
});

describe('CEZ2STRParticle::ResolvePath', () => {
	const particle = () => new CEZ2STRParticle(vec3(), 0);

	it("takes the min_ copy in the .str's folder when the GRF has it", async () => {
		grf.files.add(file('effect\\deep\\min_c.str'));
		const one = particle();
		expect(one.ResolvePath('effect\\deep\\c.str')).toBe(null);
		await answerAll();
		expect(one.ResolvePath('effect\\deep\\c.str')).toBe('effect\\deep\\min_c.str');
		expect(one.ResolvePath('effect\\d.str')).toBe(null);
		await answerAll();
		expect(one.ResolvePath('effect\\d.str')).toBe('effect\\d.str');
	});

	it('keeps a name with no folder, or not a plain file name, as it is, asking nothing', () => {
		const one = particle();
		for (const name of ['e.str', 'effect\\f g.str', 'effect\\h.STR', 'effect\\i.str.bak', 'effect\\한.str', 'effect\\', '\\l.str']) {
			expect(one.ResolvePath(name)).toBe(name);
		}
		expect(grf.asked).toEqual([]);
	});

	it('Load opens the min_ copy only with the option, once ResolvePath can tell', async () => {
		grf.files.add(file('effect\\min_j.str'));
		minimum = 0;
		const plain = particle();
		plain.Load('effect\\j.str');
		expect(plain.m_name).toBe('effect\\j.str');

		minimum = 1;
		const small = particle();
		small.Load('effect\\j.str');
		expect(small.m_name).toBe('effect\\j.str');
		expect(small.m_res).toBe(null);
		// held at its start while the GRF is asked
		expect(small.Process(0, 0, 0)).toBe(true);
		expect(small._resolving).toBe('effect\\j.str');
		await answerAll();
		small.Process(0, 0, 0);
		expect(small._resolving).toBe(null);
		expect(small.m_name).toBe('effect\\min_j.str');

		const missing = particle();
		missing.Load('effect\\k.str');
		await answerAll();
		missing.Process(0, 0, 0);
		expect(missing.m_name).toBe('effect\\k.str');

		// a particle played again: what it had is gone while it waits
		const reused = particle();
		reused.Open('effect\\m.str');
		reused.m_res = { data: null };
		reused.Load('effect\\n.str');
		expect(reused.m_res).toBe(null);
		expect(reused._resolving).toBe('effect\\n.str');
		await answerAll();

		// no name: opened as it is
		const none = particle();
		none.Load('');
		expect(none._resolving).toBe(null);

		// asked again once known: opened at once
		const again = particle();
		again.Load('effect\\j.str');
		expect(again.m_name).toBe('effect\\min_j.str');
		expect(again._resolving).toBe(null);
		minimum = 1;
	});
});
