/**
 * UI/GUI/PlaceBeside.js
 *
 * UIWindow::PlaceBeside: put a window right of another one, or left of it
 * when the right side has no room, level with its top and kept on screen.
 */

/**
 * @param {number} width - the window's size
 * @param {number} height
 * @param {{x: number, y: number, width: number, height: number}} anchor - page pixels
 * @param {number} screenWidth
 * @param {number} screenHeight
 * @return {{x: number, y: number}}
 */
export function besidePosition(width, height, anchor, screenWidth, screenHeight) {
	let x = anchor.x;
	let y = anchor.y;

	if (width + anchor.width + x <= screenWidth) {
		x += anchor.width;
	} else {
		const rightSpace = screenWidth - anchor.width - x;
		if (x >= width) {
			x -= width;
		} else if (rightSpace >= x) {
			x = screenWidth - width;
		} else {
			x = 0;
		}
	}

	if (height + y > screenHeight) {
		y = screenHeight - height;
	}

	// a window bigger than the screen keeps its title bar reachable
	return { x: Math.max(0, x), y: Math.max(0, y) };
}

/**
 * The box a window covers on screen. A window whose body is absolutely
 * positioned leaves its host element (and any wrapper) 0x0, so go down to
 * the first element that has a size.
 *
 * @param {HTMLElement} host
 * @return {{x: number, y: number, width: number, height: number}}
 */
export function windowRect(host) {
	let rect = host.getBoundingClientRect();
	let node = host.shadowRoot || host;
	while (!rect.width || !rect.height) {
		node = [...node.children].find(el => el.tagName !== 'STYLE' && el.tagName !== 'LINK');
		if (!node) {
			break;
		}
		const inner = node.getBoundingClientRect();
		if (inner.width && inner.height) {
			rect = inner;
		}
	}
	return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
}

/**
 * Move a window's host element beside another element
 *
 * @param {HTMLElement} host - positioned absolutely (style.left / style.top)
 * @param {HTMLElement} anchorElement
 * @param {number} screenWidth
 * @param {number} screenHeight
 */
export function placeBeside(host, anchorElement, screenWidth, screenHeight) {
	if (!host || !anchorElement) {
		return;
	}
	const h = windowRect(host);
	const { x, y } = besidePosition(h.width, h.height, windowRect(anchorElement), screenWidth, screenHeight);
	host.style.left = `${Math.round(x)}px`;
	host.style.top = `${Math.round(y)}px`;
}
