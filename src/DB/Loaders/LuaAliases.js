/**
 * Mapping from canonical kRO `System/` base paths (lowercased, without extension
 * or variant suffix) to llchrisll's English Translation Project (`SystemEN/`)
 * paths from WARP's `CustomPath.qjs` (plus `Sign_Data`).
 *
 * Entries ending with `.lua` prefer `.lua` then `.lub`; entries ending with `.lub`
 * or without an extension (prefix) prefer `.lub` then `.lua`.
 */
export const ENGLISH_PROJECT_PATHS = Object.freeze({
	'system/iteminfo': 'SystemEN/iteminfo.lua',
	'system/achievement_list': 'SystemEN/achievements.lub',
	'system/monster_size_effect': 'SystemEN/monster_size_effect.lub',
	'system/towninfo': 'SystemEN/Towninfo.lub',
	'system/petevolutioncln': 'SystemEN/PetEvolution.lub',
	'system/tipbox': 'SystemEN/tipbox.lub',
	'system/checkattendance': 'SystemEN/CheckAttendance.lub',
	'system/privateairplane': 'SystemEN/PrivateAirplane.lub',
	'system/mapinfo': 'SystemEN/mapInfo.lub',
	'system/ongoingquestinfolist': 'SystemEN/OngoingQuests',
	'system/recommendedquestinfolist': 'SystemEN/RecommendedQuests',
	'system/spopup': 'SystemEN/spopup.lub',
	'system/changematerial': 'SystemEN/ChangeMaterial.lub',
	'system/questclassificationinfo': 'SystemEN/QuestClassificationInfo.lub',
	'system/sign_data': 'SystemEN/Sign_Data.lub',
	'system/rune/rune_desc': 'SystemEN/Rune/desc.lub',
	'system/rune/runeset_desc': 'SystemEN/Rune/set_desc.lub',
	'system/rune/itemdecom': 'SystemEN/Rune/itemDecom.lub',
	'system/rune/rune_info': 'SystemEN/Rune/info.lub',
	'system/rune/runeset_info': 'SystemEN/Rune/set_info.lub',
	'system/rune/runesystem_table': 'SystemEN/Rune/System_table.lub',
	'system/rune/runesystemid': 'SystemEN/Rune/systemid.lub',
	'system/rune/runesysteminfo': 'SystemEN/Rune/systemInfo',
	'system/rune/runeset_reward': 'SystemEN/Rune/set_reward.lub'
});

function expandExtensionPair(path) {
	if (/\.lua$/i.test(path)) {
		return [path, path.replace(/\.lua$/i, '.lub')];
	}
	if (/\.lub$/i.test(path)) {
		return [path, path.replace(/\.lub$/i, '.lua')];
	}
	return [path + '.lub', path + '.lua'];
}

function dedupePaths(paths) {
	const seen = new Set();
	const result = [];
	for (let i = 0; i < paths.length; i++) {
		const p = paths[i];
		if (p && !seen.has(p)) {
			seen.add(p);
			result.push(p);
		}
	}
	return result;
}

export function getEnglishProjectAliases(basePath) {
	const normalized = basePath.replace(/\\/g, '/');
	const withoutExt = normalized.replace(/\.(lub|lua)$/i, '');
	const mapped = ENGLISH_PROJECT_PATHS[withoutExt.toLowerCase()];

	if (mapped) {
		return expandExtensionPair(mapped);
	}

	if (/^system\//i.test(normalized)) {
		return expandExtensionPair(normalized.replace(/^system\//i, 'SystemEN/'));
	}

	return [];
}

export function getSystemFileCandidates(basePath, useEnglishProject = false) {
	const normalized = basePath.replace(/\\/g, '/');
	const standard = expandExtensionPair(normalized);

	if (useEnglishProject) {
		return dedupePaths([...getEnglishProjectAliases(normalized), ...standard]);
	}

	return standard;
}

export function getSystemAliases(basePath, useEnglishProject = false, extraFallbacks = []) {
	const normalizedBase = basePath.replace(/\\/g, '/').replace(/\.(lub|lua)$/i, ''); // Prevents extension been passed

	const suffixes = ['', '_true', '_sak', '_Sakray']; // Priority order
	const extensions = ['.lub', '.lua'];
	const fileList = [];

	if (useEnglishProject) {
		fileList.push(...getEnglishProjectAliases(basePath));
	}

	if (Array.isArray(extraFallbacks) && extraFallbacks.length > 0) {
		fileList.push(...extraFallbacks);
	}

	for (let s = 0; s < suffixes.length; s++) {
		for (let e = 0; e < extensions.length; e++) {
			fileList.push(normalizedBase + suffixes[s] + extensions[e]);
		}
	}
	return dedupePaths(fileList);
}

export function tryLoadLuaAliases(rFunc, files, callBack, onEnd, loadAll = false) {
	const totalFiles = files.length;
	if (totalFiles === 0) {
		if (typeof onEnd === 'function') {
			onEnd();
		}
		return;
	}

	const normalizedFiles = files.slice();
	let finishedCount = 0;
	let failedCount = 0;
	const trackedOnEnd = isSuccess => {
		finishedCount++;
		if (!isSuccess) {
			failedCount++;
		}

		if (finishedCount === totalFiles || (isSuccess && !loadAll)) {
			if (failedCount === totalFiles) {
				console.error(
					`[tryLoadLuaAliases] ERROR: All ${totalFiles} tryes to find ${normalizedFiles[0]} failed. Verify your ${normalizedFiles[0]} filename.`
				);
			}
			if (typeof onEnd === 'function') {
				onEnd();
			}
		}
	};

	function tryNext(index) {
		if (index >= totalFiles) {
			return;
		}

		if (
			normalizedFiles[index].indexOf('System/') !== 0 &&
			normalizedFiles[index].indexOf('SystemEN/') !== 0 &&
			normalizedFiles[index].indexOf('System\\') !== 0 &&
			normalizedFiles[index].indexOf('SystemEN\\') !== 0
		) {
			normalizedFiles[index] = 'System/' + normalizedFiles[index];
		}

		rFunc(normalizedFiles[index], callBack, isSuccess => {
			trackedOnEnd(isSuccess); //await last lua parsing
			if ((isSuccess && loadAll) || !isSuccess) {
				tryNext(index + 1);
			}
		});
	}
	tryNext(0);
}
