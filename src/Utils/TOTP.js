/**
 * Utils/TOTP.js
 *
 * RFC 6238 Time-Based One-Time Password (TOTP) generator using Web Crypto API (HMAC-SHA1).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/**
 * Decode an RFC 4648 Base32 string into a Uint8Array.
 *
 * @param {string} input
 * @return {Uint8Array}
 */
export function base32Decode(input) {
	const cleaned = String(input)
		.toUpperCase()
		.replace(/[\s=-]+/g, '');

	let bits = 0;
	let value = 0;
	const out = [];

	for (let i = 0; i < cleaned.length; i++) {
		const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
		if (idx === -1) {
			throw new Error(`Invalid Base32 character: ${cleaned[i]}`);
		}
		value = (value << 5) | idx;
		bits += 5;

		if (bits >= 8) {
			out.push((value >>> (bits - 8)) & 0xff);
			bits -= 8;
		}
	}

	return new Uint8Array(out);
}

/**
 * Generate an RFC 6238 TOTP code.
 *
 * @param {string|Uint8Array} secret - Base32-encoded secret string or raw key bytes
 * @param {object} [options]
 * @param {number} [options.period=30] - Time step in seconds
 * @param {number} [options.digits=6] - Number of OTP digits
 * @param {number} [options.timestamp=Date.now()] - Unix timestamp in milliseconds
 * @return {Promise<string>} Zero-padded OTP string
 */
export async function generate(secret, options = {}) {
	const period = options.period ?? 30;
	const digits = options.digits ?? 6;
	const timestamp = options.timestamp ?? Date.now();

	const keyBytes = secret instanceof Uint8Array ? secret : base32Decode(secret);
	const counter = Math.floor(timestamp / 1000 / period);

	// 8-byte big-endian counter
	const counterBuf = new ArrayBuffer(8);
	const view = new DataView(counterBuf);
	view.setUint32(0, Math.floor(counter / 0x100000000), false);
	view.setUint32(4, counter >>> 0, false);

	const subtle = globalThis.crypto?.subtle;
	if (!subtle) {
		throw new Error('Web Crypto API (crypto.subtle) is not available');
	}

	const cryptoKey = await subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
	const hmacBuf = await subtle.sign('HMAC', cryptoKey, counterBuf);
	const hmac = new Uint8Array(hmacBuf);

	// Dynamic truncation (RFC 4226)
	const offset = hmac[hmac.length - 1] & 0x0f;
	const binary =
		((hmac[offset] & 0x7f) << 24) |
		((hmac[offset + 1] & 0xff) << 16) |
		((hmac[offset + 2] & 0xff) << 8) |
		(hmac[offset + 3] & 0xff);

	const mod = 10 ** digits;
	return String(binary % mod).padStart(digits, '0');
}

export default {
	base32Decode,
	generate
};
