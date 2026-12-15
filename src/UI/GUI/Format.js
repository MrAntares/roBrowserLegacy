/**
 * UI/GUI/Format.js
 *
 * Formatting the client's windows share (Utility/Text/StringUtil).
 */

/**
 * FormatDecimal: round to `precision` decimals and, with trimZeros, drop the
 * trailing zeros and a dangling point (1.500 -> "1.5", 2.000 -> "2").
 *
 * @param {number} value
 * @param {number} precision
 * @param {boolean} [trimZeros=false]
 * @return {string}
 */
export function formatDecimal(value, precision, trimZeros = false) {
	const scale = Math.pow(10, precision);
	let text = (Math.round(value * scale) / scale).toFixed(precision);
	if (trimZeros && text.includes('.')) {
		text = text.replace(/0+$/, '').replace(/\.$/, '');
	}
	return text;
}

/**
 * strftime with the fields the client's msgstringtable formats use
 * (%Y %y %m %d %H %M %S %%), in local time
 *
 * @param {string} format - e.g. MSI_TIME_TYPE2, "%m/%d %H:%M"
 * @param {Date|number} date - a Date, or seconds since the epoch as packets send it
 * @return {string}
 */
export function formatClientTime(format, date) {
	const d = date instanceof Date ? date : new Date(Number(date) * 1000);
	const pad = value => String(value).padStart(2, '0');
	const fields = {
		Y: String(d.getFullYear()),
		y: pad(d.getFullYear() % 100),
		m: pad(d.getMonth() + 1),
		d: pad(d.getDate()),
		H: pad(d.getHours()),
		M: pad(d.getMinutes()),
		S: pad(d.getSeconds()),
		'%': '%'
	};
	return String(format).replace(/%([YymdHMS%])/g, (_, field) => fields[field]);
}
