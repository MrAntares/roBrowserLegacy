import fs from 'node:fs';
import path from 'node:path';

const TARGET_SUFFIX = '/src/DB/Translation/defaultStrings.js';

/**
 * Resolve `src/DB/Translation/defaultStrings.js` to `./strings.json?url` only
 * when a translation dictionary file exists on disk; otherwise export `null`
 * so distributions without `strings.json` skip optional startup fetches.
 *
 * @param {string} projectRoot
 * @returns {import('vite').Plugin}
 */
export default function translationStringsPlugin(projectRoot) {
	const srcStringsPath = path.resolve(projectRoot, 'src/DB/Translation/strings.json');
	const customStringsPath = path.resolve(projectRoot, 'custom/DB/Translation/strings.json');
	const defaultStringsPath = path.resolve(projectRoot, 'src/DB/Translation/defaultStrings.js').replace(/\\/g, '/');

	return {
		name: 'translation-strings-url',
		load(id) {
			const normalized = id.split('?')[0].replace(/\\/g, '/');
			if (normalized !== defaultStringsPath && !normalized.endsWith(TARGET_SUFFIX)) {
				return null;
			}
			if (fs.existsSync(customStringsPath)) {
				return `export { default } from ${JSON.stringify(customStringsPath.replace(/\\/g, '/') + '?url')};\n`;
			}
			if (fs.existsSync(srcStringsPath)) {
				return `export { default } from './strings.json?url';\n`;
			}
			return 'export default null;\n';
		}
	};
}
