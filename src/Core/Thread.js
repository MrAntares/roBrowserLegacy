/**
 * Core/Thread.js
 *
 * Client Thread
 * Manage the Client Thread to send data to it (let another Thread do the hard job : loading files, ...)
 *
 * This file is part of ROBrowser (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import PerfProbe from 'Core/PerfProbe.js';

/**
 * Memory to get back data
 * @var List
 */
const _memory = {};

/**
 * Deferred asset-callback FIFO queue (drained within a per-frame budget)
 */
const _queue = [];
let _queueHead = 0;
let _budgeted = false;
let _fallbackTimer = 0;

/**
 * List of hook callback
 * @var List
 */
const _hook = {};

/**
 * @var {number} uid
 */
let _uid = 0;

/**
 * @var {mixed} origin for security
 */
let _origin = [];

/**
 * @var {window|Worker} context to send data to
 */
let _source = null;

function scheduleFallback() {
	if (_fallbackTimer) {
		return;
	}
	_fallbackTimer = setTimeout(() => {
		_fallbackTimer = 0;
		Thread.process(4);
	}, 50);
}

class Thread {
	/**
	 * Enable or disable per-frame budgeted draining of asset-loading callbacks.
	 *
	 * @param {boolean} enabled
	 */
	static setBudgeted = enabled => {
		_budgeted = !!enabled;
		if (!_budgeted && _queueHead < _queue.length) {
			Thread.process(Infinity);
		}
	};

	/**
	 * Drain queued asset-loading callbacks up to `budgetMs` (always processes at
	 * least one item when the queue is non-empty).
	 *
	 * @param {number} [budgetMs=4]
	 */
	static process = (budgetMs = 4) => {
		if (_queueHead >= _queue.length) {
			return;
		}
		if (_fallbackTimer) {
			clearTimeout(_fallbackTimer);
			_fallbackTimer = 0;
		}

		const start = performance.now();
		let processed = 0;

		while (_queueHead < _queue.length) {
			const item = _queue[_queueHead++];
			processed++;
			try {
				item.fn.apply(null, item.args);
			} catch (error) {
				console.error('[Thread] Asset callback failed', error);
			}
			if (performance.now() - start >= budgetMs) {
				break;
			}
		}

		if (PerfProbe.enabled) {
			PerfProbe.inc(PerfProbe.COUNTER.THREAD_CALLBACKS, processed);
			PerfProbe.set(PerfProbe.COUNTER.THREAD_QUEUED, Math.max(0, _queue.length - _queueHead));
		}

		if (_queueHead >= _queue.length) {
			_queue.length = 0;
			_queueHead = 0;
		} else {
			if (_queueHead > 64) {
				_queue.splice(0, _queueHead);
				_queueHead = 0;
			}
			scheduleFallback();
		}
	};

	/**
	 * Send data to thread
	 *
	 * @param {string} type
	 * @param {mixed} data
	 * @param {function} callback
	 * @return {number} request id, also carried by the hook events the request sends (0 without callback)
	 */
	static send = (type, data, callback) => {
		let uid = 0;

		if (callback) {
			uid = ++_uid;
			_memory[uid] = {
				fn: callback,
				defer: type === 'LOAD_FILE' || type === 'GET_FILE'
			};
		}

		_source.postMessage({ type, data, uid }, _origin);

		return uid;
	};

	/**
	 * Receive data from Thread
	 * Get back the data, find the caller and execute it
	 *
	 * @param {object} event
	 */
	static receive = event => {
		const perfOn = PerfProbe.enabled;
		const perfT0 = perfOn ? performance.now() : 0;
		const uid = event.data.uid;
		const type = event.data.type;

		// Direct callback
		if (uid in _memory) {
			const entry = _memory[uid];
			delete _memory[uid];

			if (_budgeted && entry.defer) {
				_queue.push({ fn: entry.fn, args: event.data.arguments });
				scheduleFallback();
			} else {
				entry.fn.apply(null, event.data.arguments);
			}
		}

		// Hook Feature
		if (type && _hook[type]) {
			_hook[type].call(null, event.data.data, event.data.request);
		}

		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.THREAD_RECEIVE, perfT0);
			PerfProbe.inc(PerfProbe.COUNTER.THREAD_MESSAGES);
		}
	};

	/**
	 * Hook receive data
	 *
	 * @param {string} type
	 * @param {function} callback
	 */
	static hook = (type, callback) => {
		_hook[type] = callback;
	};

	/**
	 * Modify where to send informations
	 *
	 * @param {Window} source
	 * @param {string} origin
	 */
	static delegate = (source, origin) => {
		_source = source;
		_origin = origin;
	};

	/**
	 * Initialize Thread
	 */
	static init = () => {
		if (!_source) {
			_source = new Worker(new URL('./ThreadEventHandler.js', import.meta.url), { type: 'module' });
		}

		// Worker context
		if (_source instanceof Worker) {
			_source.addEventListener('message', Thread.receive, false);
		}

		// Other frame worker
		else {
			window.addEventListener('message', Thread.receive, false);
			_source.postMessage({ type: 'SYNC' }, _origin);
		}
	};
}
/**
 * Export
 */
export default Thread;
