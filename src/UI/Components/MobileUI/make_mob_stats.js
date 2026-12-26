const fs = require('fs');

const files = ['db/pre-re/mob_db.yml', 'db/import/mob_db.yml'];
const out = {};

for (const file of files) {
	if (!fs.existsSync(file)) continue;
	const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
	let cur = null;

	const flush = () => {
		if (!cur || !cur.id) return;
		const ele = cur.ele ? `${cur.ele} ${cur.eleLv || 1}` : '';
		out[cur.id] = {
			name: cur.name || out[cur.id]?.name || '',
			lv: cur.lv ?? out[cur.id]?.lv ?? 1,
			ele: ele || out[cur.id]?.ele || 'Neutral 1',
			hp: cur.hp ?? out[cur.id]?.hp ?? 0
		};
	};

	for (const line of lines) {
		const idMatch = line.match(/^\s*-\s*Id:\s*(\d+)/);
		if (idMatch) {
			flush();
			cur = { id: Number(idMatch[1]) };
			continue;
		}
		if (!cur) continue;

		const kv = line.match(/^\s*(Name|Level|Hp|Element|ElementLevel):\s*(.+?)\s*$/);
		if (!kv) continue;

		const key = kv[1];
		const val = kv[2].replace(/^['"]|['"]$/g, '').split('#')[0].trim();
		if (key === 'Name') cur.name = val;
		else if (key === 'Level') cur.lv = Number(val);
		else if (key === 'Hp') cur.hp = Number(val);
		else if (key === 'Element') cur.ele = val;
		else if (key === 'ElementLevel') cur.eleLv = Number(val);
	}
	flush();
}

fs.writeFileSync('mob_stats.json', JSON.stringify(out));
console.log(`Generated mob_stats.json with ${Object.keys(out).length} monsters.`);