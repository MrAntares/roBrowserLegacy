import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
// ajusta se o aliases.json não estiver na raiz
const { dirs, packages } = JSON.parse(fs.readFileSync(path.join(root, 'aliases.json'), 'utf8'));
const SUFFIXES = ['', '.js', '.mjs', '.json', '/index.js'];

function tryFile(base) {
	for (const suffix of SUFFIXES) {
		const candidate = base + suffix;
		try {
			if (fs.statSync(candidate).isFile()) {
				return candidate;
			}
		} catch {
			// not there, try the next suffix
		}
	}
	return null;
}

export const aliasResolver = {
	interfaceVersion: 3,
	name: 'robrowser-aliases',
	resolve(source, file) {
		let base = null;
		if (source.startsWith('.')) {
			base = path.resolve(path.dirname(file), source);
		} else if (dirs.includes(source.split('/')[0])) {
			base = path.join(root, 'src', source);
		} else if (packages[source]) {
			base = path.join(root, packages[source]);
		}
		const found = base && tryFile(base);
		return found ? { found: true, path: found } : { found: false };
	}
};
