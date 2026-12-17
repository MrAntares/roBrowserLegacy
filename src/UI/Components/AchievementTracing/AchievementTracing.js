/**
 * UI/Components/AchievementTracing/AchievementTracing.js
 *
 * The achievement tracing window (UIAchTracingWnd, WID_ACHIEVEMENT_TRACING_WND):
 * the achievements followed from the achievement list (up to three), each a
 * "● [title]" line that shows or hides its objectives and a "▶" that opens it
 * in the achievement window. Transparent, and the mouse goes through it to the
 * game except on its text buttons.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */
import GUIComponent from 'UI/GUIComponent.js';
import UIManager from 'UI/UIManager.js';
import Renderer from 'Renderer/Renderer.js';

import { trackedAchievements, toggleExpanded, hasTracked } from 'UI/Components/Achievement/AchievementTracking.js';

/** UIWindowMgr::EnsureWindow(WID_ACHIEVEMENT_TRACING_WND): 300 x 150 */
const WIDTH = 300;
const HEIGHT = 150;

/** COLORREF 0x0DFF6F: an objective done */
const DONE_COLOR = '#6FFF0D';

const cssText = `
:host { pointer-events: none; }
#AchievementTracing {
	position: relative;
	width: ${WIDTH}px;
	height: ${HEIGHT}px;
	font-family: Arial, 'Liberation Sans', Arimo, sans-serif;
	font-size: 12px;
	pointer-events: none;
	user-select: none;
}
#AchievementTracing .t {
	position: absolute;
	white-space: pre;
	line-height: 14px;
}
#AchievementTracing .bold { font-weight: bold; }
/* UITextButton with an outline: bold black text, white outline, at (1, 1) */
#AchievementTracing .text-button {
	position: absolute;
	white-space: pre;
	line-height: 14px;
	padding: 1px 0 0 1px;
	font-weight: bold;
	color: black;
	cursor: pointer;
	pointer-events: auto;
	text-shadow: -1px 0 white, 1px 0 white, 0 -1px white, 0 1px white;
}
`;

class AchievementTracingComponent extends GUIComponent {
	constructor() {
		super('AchievementTracing', cssText);
	}

	render() {
		return '<div id="AchievementTracing"></div>';
	}

	init() {
		this._host.style.pointerEvents = 'none';
	}

	onAppend() {
		// ACHTRACINGWNDINFO::Reset: beside the right edge, centred down
		this._host.style.left = Renderer.width - 350 + 'px';
		this._host.style.top = Math.trunc((Renderer.height - HEIGHT) / 2) + 'px';
		this.refresh();
	}

	/**
	 * CSession::ToggleTrackedAchievement and ZC_ACH_UPDATE: shown while
	 * something is followed, closed once nothing is
	 */
	open() {
		if (!hasTracked()) {
			this.remove();
			return;
		}
		if (this.__active) {
			this.refresh();
		} else {
			this.append();
		}
	}

	/** UIAchTracingWnd::Paint */
	refresh() {
		if (!this.__active) {
			return;
		}
		const root = this.getRoot().querySelector('#AchievementTracing');
		root.innerHTML = '';
		const tracked = trackedAchievements();
		let y = 10;
		// the ones not completed first, then the completed ones
		[false, true].forEach(completedPass => {
			tracked.forEach(entry => {
				if (!!entry.completed !== completedPass) {
					return;
				}
				const label = `● [${entry.title}]`;
				const toggle = this.textButton(root, 10, y, label);
				toggle.addEventListener('click', () => {
					toggleExpanded(entry.id);
					this.refresh();
				});
				const open = this.textButton(root, WIDTH - 20, y, '▶');
				open.addEventListener('click', () => {
					const Achievement = UIManager.components.Achievement;
					if (Achievement) {
						if (!Achievement.__active) {
							Achievement.append();
						}
						Achievement.selectAchievement(entry.id);
					}
				});

				if (!entry.expanded) {
					// ResizeToText: the bold label's width + 2 (the element has 1px of it as padding)
					const buttonWidth = Math.round(toggle.getBoundingClientRect().width) + 1;
					const count = `(+${entry.objectives.length})`;
					this.text(root, buttonWidth + 16, y + 1, count, 'white', true);
					this.text(root, buttonWidth + 15, y, count, 'black', true);
				}
				y += 15;
				if (entry.expanded) {
					entry.objectives.forEach(objective => {
						this.text(root, 21, y + 1, objective.text, 'black', false);
						this.text(root, 20, y, objective.text, objective.completed ? DONE_COLOR : 'white', false);
						y += 15;
					});
				}
				y += 5;
			});
		});
	}

	text(parent, x, y, str, color, bold) {
		const el = document.createElement('span');
		el.className = bold ? 't bold' : 't';
		el.style.left = x + 'px';
		el.style.top = y + 'px';
		el.style.color = color;
		el.textContent = str;
		parent.appendChild(el);
		return el;
	}

	textButton(parent, x, y, str) {
		const el = document.createElement('span');
		el.className = 'text-button';
		el.style.left = x + 'px';
		el.style.top = y + 'px';
		el.textContent = str;
		el.addEventListener('mousedown', event => event.stopPropagation());
		parent.appendChild(el);
		return el;
	}
}

const AchievementTracing = new AchievementTracingComponent();
export default UIManager.addComponent(AchievementTracing);
