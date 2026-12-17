import { describe, it, expect } from 'vitest';

const { ROW_COLORS, buildPackages, resolvePackageId, paidItems, packageRows, formatProbability, findRow, highlightHtml } =
	await import('UI/Components/ProbabilityTable/ProbabilityTableData.js');

// Old Ore Box (12609) as PackageItem.lub gives it
const ORE_BOX = [
	[0, 984, 'Oridecon 2x', 1],
	[0, 985, 'Elunium 2x', 1],
	[1, 6223, 'Carnium', 1],
	[1, 6224, 'Bradium', 1],
	[1, 969, 'Gold', 1],
	[1, 730, '3carat Diamond 2x', 2],
	[1, 756, 'Rough Oridecon 3x', 3],
	[1, 757, 'Rough Elunium 3x', 3],
	[1, 7300, 'Gemstone 5x', 4],
	[1, 7049, 'Stone 4x', 4]
].map(([group, itemId, name, probability]) => ({ packageId: 12609, group, itemId, name, probability }));

describe('ProbabilityTable data', () => {
	it('groups the calls by package and group, totalling each group', () => {
		const packages = buildPackages(ORE_BOX);
		const groups = packages.get(12609);
		expect([...groups.keys()]).toEqual([0, 1]);
		expect(groups.get(0).total).toBe(2);
		expect(groups.get(1).total).toBe(19);
		expect(groups.get(1).items).toHaveLength(8);
	});

	it('lists the rows as the client does: groups in order, lightest first, group 0 always given', () => {
		const rows = packageRows(buildPackages(ORE_BOX).get(12609));
		expect(rows.map(row => `${row.name} ${formatProbability(row.value)}`)).toEqual([
			'Oridecon 2x 100.0000%',
			'Elunium 2x 100.0000%',
			'Carnium 5.2632%',
			'Bradium 5.2632%',
			'Gold 5.2632%',
			'3carat Diamond 2x 10.5263%',
			'Rough Oridecon 3x 15.7895%',
			'Rough Elunium 3x 15.7895%',
			'Gemstone 5x 21.0526%',
			'Stone 4x 21.0526%'
		]);
		expect(rows.slice(0, 2).every(row => row.color === ROW_COLORS[0])).toBe(true);
		expect(rows.slice(2).every(row => row.color === ROW_COLORS[1])).toBe(true);
	});

	it('alternates the colour by group, whatever the group ids', () => {
		const calls = [3, 7, 9].map(group => ({ packageId: 1, group, itemId: group, name: `g${group}`, probability: 1 }));
		const rows = packageRows(buildPackages(calls).get(1));
		expect(rows.map(row => row.color)).toEqual([ROW_COLORS[0], ROW_COLORS[1], ROW_COLORS[0]]);
	});

	it('rounds the odds to four decimals, half up', () => {
		const calls = [1, 2].map(probability => ({ packageId: 1, group: 1, itemId: probability, name: '', probability }));
		expect(packageRows(buildPackages(calls).get(1)).map(row => formatProbability(row.value))).toEqual([
			'33.3333%',
			'66.6667%'
		]);
		expect(formatProbability(5)).toBe('0.0005%');
		expect(packageRows(null)).toEqual([]);
	});

	it('takes the package from the item info PackageID, else the item itself', () => {
		expect(resolvePackageId(100, id => (id === 100 ? 12609 : 0))).toBe(12609);
		expect(resolvePackageId(12609, () => 0)).toBe(12609);
	});

	it('marks the sold boxes, what their packages hold and the select boxes in them', () => {
		const packages = buildPackages([
			...ORE_BOX,
			{ packageId: 500, group: 1, itemId: 12609, name: 'box', probability: 1 },
			{ packageId: 500, group: 1, itemId: 600, name: 'select', probability: 1 }
		]);
		const find = id => packages.get(id) || null;
		const select = id => (id === 600 ? [[700], [701]] : null);
		const paid = paidItems([500, 999], find, select);
		expect([...paid].sort((a, b) => a - b)).toEqual([500, 600, 12609]);
	});

	it('finds the next row with the word, going round on the same word', () => {
		const names = ['Oridecon 2x', 'Elunium 2x', 'Rough Oridecon 3x', 'Gold'];
		expect(findRow(names, 'ORI', -1, '')).toBe(0);
		expect(findRow(names, 'ori', 0, 'ori')).toBe(2);
		expect(findRow(names, 'ori', 2, 'ori')).toBe(0);
		// a new word starts from the top
		expect(findRow(names, 'oride', 2, 'ori')).toBe(0);
		expect(findRow(names, 'zzz', -1, '')).toBe(-1);
		expect(findRow(names, '', -1, '')).toBe(-1);
	});

	it('shows every place of the word in red, escaping the name', () => {
		expect(highlightHtml('Rough Oridecon <3x>', 'o')).toBe(
			'R<b class="found">o</b>ugh <b class="found">O</b>ridec<b class="found">o</b>n &lt;3x&gt;'
		);
		expect(highlightHtml('a&b', '')).toBe('a&amp;b');
	});
});
