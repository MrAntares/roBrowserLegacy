/**
 * Loaders/Imf.js
 *
 * Loader for Gravity .imf files: for each layer (0: body, 1: head) of each action and frame of a
 * job, its priority and its anchor point (CImfRes::Load).
 *
 * The renderer asks which layer has a priority (CImfRes::GetLayer): the head and body swap places
 * in the frames where the body comes over the head (sitting, picking up, some attacks).
 */
import BinaryReader from 'Utils/BinaryReader.js';

class IMF {
	/**
	 * @param {ArrayBuffer} data
	 */
	constructor(data) {
		const fp = new BinaryReader(data);

		this.version = fp.readFloat();
		if (this.version < Math.fround(1.01)) {
			throw new Error('IMF::load() - Version ' + this.version + ' is not supported');
		}

		this.checksum = fp.readLong();
		const maxLayer = fp.readLong();

		// layers[layer][action][motion] = priority, points as [cx, cy]
		this.layers = new Array(maxLayer + 1);
		this.points = new Array(maxLayer + 1);

		for (let layer = 0; layer <= maxLayer; ++layer) {
			const actionCount = fp.readLong();
			const actions = new Array(actionCount);
			const points = new Array(actionCount);

			for (let action = 0; action < actionCount; ++action) {
				const motionCount = fp.readLong();
				const priority = new Int32Array(motionCount);
				const point = new Int32Array(motionCount * 2);

				for (let motion = 0; motion < motionCount; ++motion) {
					priority[motion] = fp.readLong();
					point[motion * 2] = fp.readLong();
					point[motion * 2 + 1] = fp.readLong();
				}
				actions[action] = priority;
				points[action] = point;
			}

			this.layers[layer] = actions;
			this.points[layer] = points;
		}
	}
}

/**
 * The layer with a priority in a frame (CImfRes::GetLayer)
 *
 * The client checks the action and frame against the counts of the layer numbered like the
 * priority, and gives -1 out of them. A plain function: a file read in the worker comes back
 * without its methods.
 *
 * @param {object} imf - IMF, or the plain copy of one
 * @param {number} priority
 * @param {number} action
 * @param {number} motion
 * @returns {number} layer, or -1
 */
export function getLayer(imf, priority, action, motion) {
	const layers = imf.layers;
	const bounds = layers[priority];
	if (priority >= 15 || !bounds || action >= bounds.length || motion >= bounds[action].length) {
		return -1;
	}

	for (let layer = 0; layer < layers.length; ++layer) {
		const frames = layers[layer][action];
		if (frames && motion < frames.length && frames[motion] === priority) {
			return layer;
		}
	}
	return -1;
}

export default IMF;
