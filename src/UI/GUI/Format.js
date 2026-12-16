/**
 * UI/GUI/Format.js
 *
 * Number formatting the client's windows share (Utility/Text/StringUtil).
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
