/**
 * UI/GUI/Scrollbars.js
 *
 * Sets up scrollbars for a GUIComponent.
 *
 * @author AoShinHo
 */

import { getScrollBar } from 'UI/GUI/GUIDeps.js';
import { ensureDeps } from 'UI/GUI/GUIDeps.js';
import PerfProbe from 'Core/PerfProbe.js';

const SKIP_TAGS = new Set([
	'IMG',
	'BR',
	'HR',
	'CANVAS',
	'SVG',
	'STYLE',
	'LINK',
	'INPUT',
	'BUTTON',
	'UI-BUTTON',
	'UI-IMAGE',
	'UI-TEXT',
	'SPAN',
	'B',
	'I',
	'STRONG',
	'EM',
	'LABEL'
]);

export function setupScrollbars(component) {
	const self = component;
	// Search inside the shadow container, not the host (light DOM)
	const root = component._container || component._host;
	// Observe the shadow root to detect changes inside Shadow DOM
	const observeTarget = component._shadow || component._host;

	setTimeout(() => {
		if (!component._host || !component._host.parentNode) return;

		let pendingRaf = 0;
		let observer = null;

		const checkScrollbars = el => {
			if (!component._host || !component._host.parentNode || !component.__active) return;
			if (component._host.style.display === 'none' || el.style.display === 'none') return;
			const perfOn = PerfProbe.enabled;
			const sbT0 = perfOn ? performance.now() : 0;
			// Check the element itself and scrollable candidate descendants
			const candidates = [el, ...el.querySelectorAll('*')];
			for (const node of candidates) {
				if (node.nodeType !== 1) continue;
				if (
					SKIP_TAGS.has(node.tagName) ||
					node.classList.contains('ro-custom-scrollbar') ||
					node.classList.contains('cooldown-overlay') ||
					node.classList.contains('cooldown') ||
					node.closest('.ro-custom-scrollbar')
				) {
					continue;
				}

				if (node._roScrollbarApplied) {
					getScrollBar()?.applyDOMScrollbar(node);
					continue;
				}

				const oy = window.getComputedStyle(node).overflowY;
				if (oy === 'auto' || oy === 'scroll') {
					getScrollBar()?.applyDOMScrollbar(node);
				}
			}
			// Discard mutations triggered by applyDOMScrollbar itself so they do not re-trigger another scan
			if (observer) {
				observer.takeRecords();
			}
			if (perfOn) {
				PerfProbe.endPhase(PerfProbe.PHASE.UI_SCROLLBAR_SCAN, sbT0);
				PerfProbe.inc(PerfProbe.COUNTER.UI_SCROLLBAR_SCANS);
			}
		};

		const scheduleScan = () => {
			if (pendingRaf) return;
			pendingRaf = requestAnimationFrame(() => {
				pendingRaf = 0;
				checkScrollbars(root);
			});
		};

		// Initial check plus one deferred check after stylesheet application
		checkScrollbars(root);
		setTimeout(() => checkScrollbars(root), 150);

		// Deps may land after the staggered checks
		if (!getScrollBar()) {
			ensureDeps().then(() => {
				if (component._host?.parentNode) checkScrollbars(root);
			});
		}

		// Re-apply on visibility or content changes (coalesced to rAF to avoid synchronous forced layout)
		observer = new MutationObserver(mutations => {
			let needsCheck = false;
			for (const mutation of mutations) {
				const target = mutation.target;
				if (
					target &&
					target.nodeType === 1 &&
					(target.classList.contains('ro-custom-scrollbar') ||
						target.classList.contains('cooldown-overlay') ||
						target.classList.contains('cooldown') ||
						target.closest('.ro-custom-scrollbar'))
				) {
					continue;
				}
				if (mutation.type === 'childList') {
					needsCheck = true;
					break;
				} else if (mutation.type === 'attributes') {
					if (mutation.attributeName === 'style') {
						const oldVal = mutation.oldValue || '';
						const wasHidden = /display\s*:\s*none/i.test(oldVal);
						const isHidden = target.style.display === 'none';
						if (wasHidden && !isHidden) {
							needsCheck = true;
							break;
						}
					} else if (mutation.attributeName === 'class') {
						needsCheck = true;
						break;
					}
				}
			}
			if (needsCheck) scheduleScan();
		});

		const origDisconnect = observer.disconnect.bind(observer);
		observer.disconnect = () => {
			if (pendingRaf) {
				cancelAnimationFrame(pendingRaf);
				pendingRaf = 0;
			}
			origDisconnect();
		};

		observer.observe(observeTarget, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeOldValue: true,
			attributeFilter: ['style', 'class']
		});

		// Observe host visibility transitions (e.g. Inventory._host.style.display toggling from 'none')
		if (component._host !== observeTarget) {
			observer.observe(component._host, {
				attributes: true,
				attributeOldValue: true,
				attributeFilter: ['style', 'class']
			});
		}

		self.__scrollbarObserver = observer;
	}, 0);
}
