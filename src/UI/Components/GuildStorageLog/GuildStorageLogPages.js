/**
 * UI/Components/GuildStorageLog/GuildStorageLogPages.js
 *
 * How the guild storage log window sorts, splits and pages its entries
 * (CGameMode::ReceiveGuildStorageLog, UIGuild_Storage_Log).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

/**
 * Rows on a page
 */
export const ROWS = 10;

/**
 * Tabs: all, put in, taken out
 */
export const CATEGORY = Object.freeze({ ALL: 0, IN: 1, OUT: 2 });

/**
 * Newest first, by the time the server wrote ("YYYY-MM-DD hh:mm:ss"), then
 * the entries put in (action 1) and those taken out (anything else)
 *
 * @param {Array<object>} logs - { action, time, ... }
 * @return {Array<Array<object>>} indexed by CATEGORY
 */
export function splitLogs(logs) {
	const all = logs.slice().sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0));
	return [all, all.filter(log => log.action === 1), all.filter(log => log.action !== 1)];
}

/**
 * @param {number} count - entries in a tab
 * @return {number} its pages, one at least ("01 / 01" for an empty tab)
 */
export function pageCount(count) {
	return Math.max(1, Math.ceil(count / ROWS));
}

/**
 * The client counts its way through the rows as it paints them, so from the
 * second page on it can show a row twice; here a page is just its slice.
 *
 * @param {Array<object>} list
 * @param {number} page - from 1
 * @return {Array<object>}
 */
export function pageRows(list, page) {
	return list.slice((page - 1) * ROWS, page * ROWS);
}

/**
 * @param {number} page
 * @param {number} pages
 * @return {string} "%02d / %02d"
 */
export function pageText(page, pages) {
	const two = n => String(n).padStart(2, '0');
	return two(page) + ' / ' + two(pages);
}
