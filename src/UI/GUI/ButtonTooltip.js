/**
 * UI/GUI/ButtonTooltip.js
 *
 * The text box the client shows above a button under the mouse
 * (UIButton::OnMouseHover -> CMode::ShowTooltip): one box for the whole
 * game, 20px above the button, kept inside the screen.
 */

/**
 * The client's box (UITransBalloonText): 0x88000000 behind, a 0x5C5C5C rim,
 * white text with a black shadow in the default font, drawn at (6, 4) in a
 * box of the text's width + 12 by its height (15 at 12px) + 8
 */
const BOX_STYLE = {
	position: 'fixed',
	zIndex: '2147483000',
	pointerEvents: 'none',
	display: 'none',
	whiteSpace: 'nowrap',
	fontFamily: 'Arial, "Liberation Sans", Arimo, sans-serif',
	fontSize: '12px',
	lineHeight: '15px',
	color: '#ffffff',
	textShadow: '1px 1px 0 #000000',
	background: 'rgba(0, 0, 0, 0.533)',
	border: '1px solid #5c5c5c',
	borderRadius: '3px',
	padding: '4px 5px 2px'
};

/** The client lifts the box 20px above the button */
const LIFT = 20;
/** and lets it go 3px past the screen edge */
const EDGE = 3;

let _box = null;
/** The button the shown tooltip belongs to */
let _owner = null;

function box() {
	if (!_box || !_box.isConnected) {
		_box = document.createElement('div');
		_box.className = 'ro-button-tooltip';
		Object.assign(_box.style, BOX_STYLE);
		document.body.appendChild(_box);
	}
	return _box;
}

/**
 * Show the tooltip with its top-left at x, y (page pixels), kept on screen
 *
 * @param {string} text
 * @param {number} x
 * @param {number} y
 * @return {HTMLElement|null}
 */
export function showButtonTooltip(text, x, y) {
	if (!text) {
		hideButtonTooltip();
		return null;
	}
	const el = box();
	el.textContent = text;
	el.style.display = 'block';
	const maxX = window.innerWidth - el.offsetWidth + EDGE;
	const maxY = window.innerHeight - el.offsetHeight + EDGE;
	el.style.left = `${Math.min(Math.max(x, -EDGE), maxX)}px`;
	el.style.top = `${Math.min(Math.max(y, -EDGE), maxY)}px`;
	return el;
}

export function hideButtonTooltip() {
	_owner = null;
	if (_box) {
		_box.style.display = 'none';
	}
}

/**
 * A window removed or hidden under the mouse sends its button no mouseleave:
 * while a tooltip shows, drop it once its button is gone from the screen
 */
function watchOwner() {
	if (!_owner) {
		return;
	}
	if (!_owner.isConnected || _owner.getClientRects().length === 0) {
		hideButtonTooltip();
		return;
	}
	requestAnimationFrame(watchOwner);
}

/**
 * Show a tooltip over a button while the mouse is on it
 *
 * @param {Element} button
 * @param {string|function():string} text the text, or a function asked on each hover
 */
export function attachButtonTooltip(button, text) {
	if (!button || button.__roTooltip) {
		return;
	}
	button.__roTooltip = true;
	button.addEventListener('mouseenter', () => {
		const value = typeof text === 'function' ? text() : text;
		const rect = button.getBoundingClientRect();
		if (showButtonTooltip(value, rect.left, rect.top - LIFT)) {
			const watching = _owner !== null;
			_owner = button;
			if (!watching) {
				requestAnimationFrame(watchOwner);
			}
		}
	});
	button.addEventListener('mouseleave', hideButtonTooltip);
	button.addEventListener('mousedown', hideButtonTooltip);
}
