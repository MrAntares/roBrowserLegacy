/**
 * UI/Components/AdventureGuide/GuideScrollBar.js
 *
 * The adventure guide's scroll bars (the client's vertical scroll bar with the
 * AdventureGuide bitmaps): arrow buttons as tall as their bitmaps, the track
 * tiled with scroll_bg_mid, a thumb drawn from three bitmaps. The position
 * counts pixels of the content; the arrows, the track and the wheel move it
 * by `step`; dragging the thumb moves it by whole steps (scrollBy).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

/**
 * The scroll bar's numbers, without the DOM
 */
export class ScrollModel {
	constructor(step) {
		this.total = 1;
		this.visible = 0;
		this.maximum = 0;
		this.position = 0;
		this.step = step;
		/** set while a viewer must not scroll (the quest info's status line) */
		this.dragging = false;
	}

	/** The total to scroll through: clamps the visible part and sets the maximum */
	setTotal(value) {
		this.total = Math.max(1, value);
		this.visible = Math.min(this.visible, this.total);
		this.maximum = this.total - this.visible;
	}

	/** The part on view, at most the total: sets the maximum */
	setVisible(value) {
		this.visible = Math.min(value, this.total);
		this.maximum = this.total - this.visible;
	}

	/** SetPosition: kept between 0 and maximum; nothing while dragging */
	setPosition(value) {
		const clamped = value > this.maximum ? this.maximum : value < 0 ? 0 : value;
		if (!this.dragging) {
			this.position = clamped;
		}
	}

	/** Show(total > visible) */
	get shown() {
		return this.total > this.visible;
	}

	/** The wheel: up (positive) a step back, down a step on */
	wheel(value) {
		this.setPosition(value > 0 ? this.position - this.step : this.position + this.step);
	}

	/** The dragged pixels, as whole steps */
	scrollBy(value) {
		const target = this.position - (value % this.step) + value;
		if (target !== this.position) {
			this.setPosition(target);
		}
	}

	/** The thumb (three bitmaps): its length and top in the bar */
	thumb(trackLength, upHeight) {
		const length = Math.trunc(Math.fround(Math.fround(this.visible / this.total) * trackLength));
		const offset = Math.fround(Math.fround(trackLength / this.total) * this.position);
		return { length: length > 1 ? length : 1, top: Math.trunc(offset + upHeight) };
	}
}

const IMAGES = {
	up: 'AdventureGuide/scroll_arrow_up.bmp',
	down: 'AdventureGuide/scroll_arrow_down.bmp',
	track: 'AdventureGuide/scroll_bg_mid.bmp',
	thumbTop: 'AdventureGuide/scroll_thumb_up.bmp',
	thumbMid: 'AdventureGuide/scroll_thumb_mid.bmp',
	thumbBottom: 'AdventureGuide/scroll_thumb_down.bmp'
};

/**
 * A scroll bar in `parent`, at (x, y), `width` x `height`
 *
 * @param {HTMLElement} parent
 * @param {object} options
 * @param {number} options.x
 * @param {number} options.y
 * @param {number} options.width
 * @param {number} options.height
 * @param {number} options.step
 * @param {function(string): Promise<?{uri: string, width: number, height: number}>} options.bitmap
 * @param {function(number)} [options.onChange] - the new position
 * @param {boolean} [options.hidden] - never shown
 * @return {object}
 */
export function createScrollBar(parent, { x, y, width, height, step, bitmap, onChange, hidden = false }) {
	const model = new ScrollModel(step);
	const doc = parent.ownerDocument;
	const bar = doc.createElement('div');
	bar.className = 'guide-scroll';
	Object.assign(bar.style, {
		position: 'absolute',
		left: x + 'px',
		top: y + 'px',
		width: width + 'px',
		height: height + 'px',
		display: 'none',
		zIndex: 2
	});
	const part = name => {
		const element = doc.createElement('div');
		element.className = name;
		Object.assign(element.style, { position: 'absolute', left: '0', width: width + 'px' });
		bar.appendChild(element);
		return element;
	};
	const track = part('track');
	const up = part('up');
	const down = part('down');
	const thumb = part('thumb');

	let upHeight = 0;
	let downHeight = 0;
	let thumbImages = null;

	function layout() {
		const trackLength = height - upHeight - downHeight;
		track.style.top = upHeight + 'px';
		track.style.height = Math.max(0, trackLength) + 'px';
		down.style.top = height - downHeight + 'px';
		const { length, top } = model.thumb(trackLength, upHeight);
		thumb.style.top = top + 'px';
		thumb.style.height = length + 'px';
		bar.style.display = !hidden && model.shown ? '' : 'none';
	}

	function changed() {
		layout();
		if (onChange) {
			onChange(model.position);
		}
	}

	// the buttons take their bitmaps' size
	bitmap(IMAGES.up).then(image => {
		if (image) {
			upHeight = image.height;
			up.style.height = image.height + 'px';
			up.style.backgroundImage = `url(${image.uri})`;
			layout();
		}
	});
	bitmap(IMAGES.down).then(image => {
		if (image) {
			downHeight = image.height;
			down.style.height = image.height + 'px';
			down.style.backgroundImage = `url(${image.uri})`;
			layout();
		}
	});
	// Paint: the track tiled from the top, its last tile against the down button
	bitmap(IMAGES.track).then(image => {
		if (image) {
			track.style.background = `url(${image.uri}) left bottom no-repeat, url(${image.uri}) left top repeat-y`;
		}
	});
	// the thumb: the top, the middle tiled, the bottom at the end
	Promise.all([bitmap(IMAGES.thumbTop), bitmap(IMAGES.thumbMid), bitmap(IMAGES.thumbBottom)]).then(images => {
		thumbImages = images;
		const [top, mid, bottom] = images;
		const layers = [];
		if (top) layers.push(`url(${top.uri}) left top no-repeat`);
		if (bottom) layers.push(`url(${bottom.uri}) left bottom no-repeat`);
		if (mid) layers.push(`url(${mid.uri}) left ${top ? top.height : 0}px repeat-y`);
		thumb.style.background = layers.join(', ');
	});

	const press = event => {
		event.preventDefault();
		event.stopPropagation();
	};
	up.addEventListener('mousedown', event => {
		press(event);
		model.setPosition(model.position - model.step);
		changed();
	});
	down.addEventListener('mousedown', event => {
		press(event);
		model.setPosition(model.position + model.step);
		changed();
	});
	// pressing the track moves a step towards the click
	track.addEventListener('mousedown', event => {
		press(event);
		const pointerY = event.clientY - bar.getBoundingClientRect().top;
		const top = parseInt(thumb.style.top, 10) || 0;
		const length = parseInt(thumb.style.height, 10) || 0;
		if (pointerY < top) {
			model.setPosition(model.position - model.step);
		} else if (pointerY > top + length) {
			model.setPosition(model.position + model.step);
		}
		changed();
	});
	// the thumb: the pointer against the thumb where it was pressed
	thumb.addEventListener('mousedown', event => {
		press(event);
		const origin = event.clientY - thumb.getBoundingClientRect().top;
		const move = moveEvent => {
			const delta = moveEvent.clientY - thumb.getBoundingClientRect().top - origin;
			if (delta) {
				const before = model.position;
				model.scrollBy(Math.trunc(delta));
				if (model.position !== before) {
					changed();
				}
			}
		};
		const release = () => {
			doc.removeEventListener('mousemove', move);
			doc.removeEventListener('mouseup', release);
		};
		doc.addEventListener('mousemove', move);
		doc.addEventListener('mouseup', release);
	});

	parent.appendChild(bar);

	return {
		model,
		element: bar,
		/** The content's height and what is seen of it */
		update(total, visible) {
			model.setTotal(total);
			model.setVisible(visible);
			model.setPosition(model.position);
			changed();
		},
		/** SetPosition */
		setPosition(value) {
			model.setPosition(value);
			changed();
		},
		/** The owner's wheel handler: the bar takes it while it scrolls; false when it does not */
		wheel(value) {
			if (model.dragging || model.total <= model.visible) {
				return false;
			}
			model.wheel(value);
			changed();
			return true;
		},
		get thumbImages() {
			return thumbImages;
		}
	};
}
