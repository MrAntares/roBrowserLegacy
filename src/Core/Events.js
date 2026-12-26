/**
 * Core/Events.js
 *
 * Client Manager
 * Manage client files, load GRFs, DATA.INI, extract files from GRFs, ...
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import PerfProbe from 'Core/PerfProbe.js';

/**
 * @var {Array} events list
 */
const _events = [];
const _sceneEvents = [];

/**
 * @var {number} game tick (get from rendering loop)
 */
let _tick = 0;

/**
 * @var {number} scene tick (freezes while replay is paused)
 */
let _sceneTick = 0;

/**
 * @var {number} unique id
 */
let _uid = 0;

function scheduleEvent(queue, callback, baseTick, delay) {
	const tick = baseTick + delay;
	const event = { callback: callback, tick: tick, uid: _uid++ };

	for (let i = 0, count = queue.length; i < count; ++i) {
		if (tick < queue[i].tick) {
			queue.splice(i, 0, event);
			return event.uid;
		}
	}

	queue.push(event);
	return event.uid;
}

function removeEvent(queue, uid) {
	for (let i = 0, count = queue.length; i < count; ++i) {
		if (queue[i].uid === uid) {
			queue.splice(i, 1);
			return true;
		}
	}
	return false;
}

function drainDueEvents(queue, tick) {
	let count = queue.length;
	let ran = 0;

	while (count > 0) {
		if (queue[0].tick > tick) {
			break;
		}

		queue.shift().callback();
		count--;
		ran++;
	}

	return ran;
}

/**
 * @Constructor
 */
class Events {
	/**
	 * Alias for setTimeout using the rendering loop getting
	 * bad performances.
	 *
	 * @param {function} callback
	 * @param {number} delay
	 * @return {?} event unique id
	 */
	static setTimeout(callback, delay) {
		return scheduleEvent(_events, callback, _tick, delay);
	}

	/**
	 * Schedule a callback against the replay-aware scene clock.
	 *
	 * @param {function} callback
	 * @param {number} delay
	 * @return {number} event unique id
	 */
	static setSceneTimeout(callback, delay) {
		return scheduleEvent(_sceneEvents, callback, _sceneTick, delay);
	}

	/**
	 * Alias for clearTimeout
	 * Remove an event pre-registered
	 *
	 * @param {?} event unique id
	 */
	static clearTimeout(uid) {
		if (!removeEvent(_events, uid)) {
			removeEvent(_sceneEvents, uid);
		}
	}

	/**
	 * Process at each rendering loop
	 *
	 * @param {number} game tick
	 */
	static process(tick) {
		const ran = drainDueEvents(_events, tick);

		if (PerfProbe.enabled) {
			if (ran) {
				PerfProbe.inc(PerfProbe.COUNTER.EVENTS_RUN, ran);
			}
			PerfProbe.set(PerfProbe.COUNTER.EVENTS_PENDING, _events.length);
		}

		_tick = tick;
	}

	/**
	 * Process scene-clock events at each rendering loop
	 *
	 * @param {number} scene tick
	 */
	static processScene(tick) {
		const ran = drainDueEvents(_sceneEvents, tick);

		if (PerfProbe.enabled) {
			if (ran) {
				PerfProbe.inc(PerfProbe.COUNTER.EVENTS_RUN, ran);
			}
			PerfProbe.inc(PerfProbe.COUNTER.EVENTS_PENDING, _sceneEvents.length);
		}

		_sceneTick = tick;
	}

	/**
	 * Delete scene-clock events from memory while keeping wall-clock timers intact
	 */
	static freeScene() {
		_sceneEvents.length = 0;
		_sceneTick = 0;
	}

	/**
	 * Delete events from memory
	 */
	static free() {
		_events.length = 0;
		Events.freeScene();
	}
}
/**
 * Export
 */
export default Events;
