import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import CLua from 'Vendors/wasmoon-lua5.1.js';
import Client from 'Core/Client.js';
import AdventureGuideManager, {
	GUIDE,
	GUIDE_FILES,
	inLevel
} from 'DB/AdventureGuide/AdventureGuideManager.js';
import { isJobAllowed, JOB_CODE_ALL, JOB_CODE_ALL_EXCEPT_NOVICE } from 'DB/AdventureGuide/JobCodeForItem.js';
import {
	questTitleLines,
	dungeonTitleLines,
	itemDescriptionLines,
	parseNavigationTarget,
	navigationSearchText,
	lineToHtml
} from 'UI/Components/AdventureGuide/AdventureGuideText.js';
import { ScrollModel } from 'UI/Components/AdventureGuide/GuideScrollBar.js';
import { mobAttributeLines, MSI as NAVI_MSI } from 'UI/Components/Navigation/NavigationWindowModel.js';

const PACKET = (await import('Network/PacketStructure.js')).default;
const PacketRegister = (await import('Network/PacketRegister.js')).default;
const BinaryReader = (await import('Utils/BinaryReader.js')).default;

const WASM_DATA_URI =
	'data:application/wasm;base64,' +
	fs.readFileSync(path.resolve(process.cwd(), 'src/Vendors/liblua5.1.wasm')).toString('base64');

/**
 * A guide in the shape the client's AdventureGuide_F.lub calls the client
 * with: every Insert* with the arguments main() passes
 */
const MAIN = `
main = function()
	if not InsertIntro(0, "Introduction", "texture\\\\AdventureGuide\\\\banner.bmp", "Content") then return false, "intro" end
	InsertIntroContents(1, "Monster", "Monsters for your level.")
	InsertIntroContents(0, "Episode", "Episode quests.")

	InsertEpisode(1, "Episode", "Episode")
	InsertEpisodeSubMenu(1, 1, 200, 7002, "16.2")
	InsertEpisodeSubMenu(0, 1, 200, 7001, "16.1")
	InsertEpisodeSubMenu(2, 250, 260, 7003, "17.1")
	InsertEpisodeContents(8120, 0, 50, 200, 9002, 0, "prontera,150,180,0,101,0", 0)
	InsertEpisodeContents(8119, 0, 10, 200, 9001, 0, "prontera,-1,-1,0,101,0", 0)
	InsertEpisodeContents(8121, 0, 210, 300, 9003, 0, "geffen,100,100,0,101,0", 0)
	InsertEpisodeReward(8119, "^i[512] ^i[513]")
	InsertEpisodeReward(8119, "<TIPBOX>Tipbox<INFO>8119</INFO></TIPBOX>")

	InsertMonster(2, "Monster", "Monster")
	InsertMonsterContents("TIMBERS", 270, 280)
	InsertMonsterReward("TIMBERS", "^i[7201]")
	InsertMonsterContents("PORING", 1, 10)
	InsertMonsterContents("BURNING_KNIGHT", 260, 280)

	InsertQuest(3, "Quest", "Quest")
	InsertQuestSubMenu(0, 1, 99, "Beginner")
	InsertQuestSubMenu(1, 1, 99, "Field")
	InsertQuestSubMenu(2, 200, 300, "Subjugation")
	InsertQuestContents(5000, 1, 1, 99, 0, "prontera,1,1,0,101,0", 0)
	InsertQuestContents(5001, 2, 200, 300, 0, "ein_fild06,257,351,0,101,0", 0)

	InsertWeapon(5, "Weapon", "Weapon")
	InsertWeaponSubMenu(0, 1, 300, "Weapons")
	InsertWeaponContents(1001, 0, 200, 300, 1, 1, 0, "prontera,155,180,0,101,0")
	InsertWeaponObtainGuide(1001, "» <TIPBOX>Box<INFO>84</INFO></TIPBOX>")

	InsertArmor(6, "Armor", "Armor")
	InsertArmorSubMenu(0, 300, 400, "Upper Headgear")
	InsertArmorContents(2001, 0, 300, 400, 0, 0, 1, "")
	InsertArmorSubMenu(1, 1, 300, "Shield")
	InsertArmorContents(2101, 1, 1, 300, 0, 0, 0, "")
	InsertArmorContents(2102, 1, 1, 300, 0, 0, 0, "")
	return true, "good"
end
-- the guide's own global of that name: the job list must not read it
tbl = { [2101] = 1 }
`;

/** AvailableJobList(_F), shaped as the client's: an item id -> job code table */
const JOB_LIST = {
	'AvailableJobList_F.lub': 'GetEquipJob = function(EquipID) local JobCode = tbl[EquipID] if JobCode == nil then return nill end return JobCode end',
	// 2101 for knights only (0x96, group 22), 2102 for all but novices
	'AvailableJobList.lub': 'tbl = { [1001] = 0xFFFFF, [2101] = 0x96, [2102] = 0xFFFFE }'
};
const KNIGHT = 7;
const NOVICE = 0;
const WIZARD = 9;

function serveFiles(files) {
	Client.loadFile = (filePath, onload, onerror) => {
		const name = filePath.split('/').pop();
		if (name in files) {
			// the GRF's files: a byte a character
			onload(new Uint8Array(Buffer.from(files[name], 'latin1')));
		} else {
			onerror();
		}
	};
}

function guideFiles(main = MAIN) {
	const files = {};
	for (const file of GUIDE_FILES) {
		files[file.split('/').pop()] = '';
	}
	files[GUIDE_FILES[0].split('/').pop()] = main;
	return files;
}

describe('CJobCodeForItem', () => {
	it('allows the jobs of a code, made of job groups and jobs (IsJobAllowed)', () => {
		expect(isJobAllowed(NOVICE, JOB_CODE_ALL)).toBe(true);
		expect(isJobAllowed(NOVICE, JOB_CODE_ALL_EXCEPT_NOVICE)).toBe(false);
		expect(isJobAllowed(4307, JOB_CODE_ALL_EXCEPT_NOVICE)).toBe(false); // hyper novice
		expect(isJobAllowed(KNIGHT, JOB_CODE_ALL_EXCEPT_NOVICE)).toBe(true);
		// 0x96: group 22, the knights
		expect([KNIGHT, 4008, 4054, 4252, 14].map(job => isJobAllowed(job, 0x96))).toEqual([true, true, true, true, false]);
		// 0x40: group 27 and the thieves
		expect([6, 17, 4252].map(job => isJobAllowed(job, 0x40))).toEqual([true, true, false]);
		// 0xB4: group 18 and single jobs
		expect([4252, 4302, 4355, 7].map(job => isJobAllowed(job, 0xb4))).toEqual([true, true, true, false]);
		// an unknown code is for no job
		expect(isJobAllowed(KNIGHT, 0)).toBe(false);
		expect(isJobAllowed(KNIGHT, 0x2c)).toBe(false);
	});
});

describe('AdventureGuideManager (CAdventureGuideMgr)', () => {
	let originalLoadFile;
	let vm;

	beforeEach(async () => {
		originalLoadFile = Client.loadFile;
		AdventureGuideManager.reset();
		vm = await CLua.Lua.create({ customWasmUri: WASM_DATA_URI });
	});

	afterEach(() => {
		Client.loadFile = originalLoadFile;
		AdventureGuideManager.reset();
		try {
			vm.global.close();
		} catch (_error) {
			// already closed
		}
	});

	it('loads the tabs in id order, with their sub tabs and the intro page', async () => {
		serveFiles(guideFiles());
		expect(await AdventureGuideManager.load({ vm })).toBe(true);

		const intros = AdventureGuideManager.getIntros();
		expect(intros.map(intro => [intro.type, intro.title, intro.text])).toEqual([
			[GUIDE.INTRO, 'Introduction', 'Content'],
			[GUIDE.EPISODE, 'Episode', 'Episode'],
			[GUIDE.MONSTER, 'Monster', 'Monster'],
			[GUIDE.QUEST, 'Quest', 'Quest'],
			[GUIDE.ITEM, 'Weapon', 'Weapon'],
			[GUIDE.EQUIPMENT, 'Armor', 'Armor']
		]);
		const episode = intros[1];
		expect(episode.details.get(0)).toMatchObject({ text: '16.1', questId: 7001, minLevel: 1, maxLevel: 200 });
		expect(AdventureGuideManager.tables.introPage.title).toBe('texture\\AdventureGuide\\banner.bmp');
		expect(AdventureGuideManager.getIntroTexts()).toEqual([
			{ first: 'Episode', second: 'Episode quests.' },
			{ first: 'Monster', second: 'Monsters for your level.' }
		]);
	});

	it('lists a sub tab for the level, by the lowest level, with rewards and quest ids', async () => {
		serveFiles(guideFiles());
		await AdventureGuideManager.load({ vm });

		const rows = AdventureGuideManager.getContentsList(GUIDE.EPISODE, 0, 150);
		expect(rows.map(row => row.id)).toEqual([8119, 8120]);
		expect(rows[0].contents).toMatchObject({
			questId: 9001,
			first: 'prontera,-1,-1,0,101,0',
			values: ['^i[512] ^i[513]', '<TIPBOX>Tipbox<INFO>8119</INFO></TIPBOX>']
		});
		expect(AdventureGuideManager.getContentsList(GUIDE.EPISODE, 0, 250).map(row => row.id)).toEqual([8121]);
		expect(AdventureGuideManager.getContentsList(GUIDE.EPISODE, 9, 150)).toEqual([]);
	});

	it('lists the monsters for the level by their lowest level', async () => {
		serveFiles(guideFiles());
		await AdventureGuideManager.load({ vm });

		expect(AdventureGuideManager.getEpisodeList(275).map(mob => mob.name)).toEqual(['BURNING_KNIGHT', 'TIMBERS']);
		expect(AdventureGuideManager.getEpisodeList(275)[1].values).toEqual(['^i[7201]']);
		expect(AdventureGuideManager.getEpisodeList(5).map(mob => mob.name)).toEqual(['PORING']);
	});

	it('lists every item of a sub tab, whatever the level', async () => {
		serveFiles(guideFiles());
		await AdventureGuideManager.load({ vm });

		const [weapon] = AdventureGuideManager.getEntryList(GUIDE.ITEM, 0);
		expect(weapon).toMatchObject({
			id: 1001,
			entry: {
				firstFlag: true,
				secondFlag: true,
				thirdFlag: false,
				text: 'prontera,155,180,0,101,0',
				values: ['» <TIPBOX>Box<INFO>84</INFO></TIPBOX>']
			}
		});
		expect(AdventureGuideManager.getEntryList(GUIDE.EQUIPMENT, 0)[0].entry.thirdFlag).toBe(true);
	});

	it('shows a sub tab when something in it is for the level (IsAvailable)', async () => {
		serveFiles(guideFiles());
		await AdventureGuideManager.load({ vm });

		// a sub menu without rows is shown, one whose rows are for other levels is not
		expect([0, 1, 2].map(id => AdventureGuideManager.isAvailable(GUIDE.QUEST, id, 275))).toEqual([
			true,
			false,
			true
		]);
		expect(AdventureGuideManager.isAvailable(GUIDE.EPISODE, 0, 150)).toBe(true);
		expect(AdventureGuideManager.isAvailable(GUIDE.EPISODE, 0, 5)).toBe(false);
		// without AvailableJobList, items are for every job
		expect(AdventureGuideManager.tables.jobCodes).toBe(null);
		expect(AdventureGuideManager.isAvailable(GUIDE.ITEM, 0, 250, NOVICE)).toBe(true);
		expect(AdventureGuideManager.isAvailable(GUIDE.EQUIPMENT, 0, 250, NOVICE)).toBe(false);
	});

	it('shows an item sub tab when one of its items is for the job (AdventureGuideEntry::IsAvailable)', async () => {
		serveFiles({ ...guideFiles(), ...JOB_LIST });
		const jobVm = await CLua.Lua.create({ customWasmUri: WASM_DATA_URI });
		await AdventureGuideManager.load({ vm, jobVm });

		// GetEquipJob in its own state: the guide's tbl is not the job list's
		expect(Array.from(AdventureGuideManager.tables.jobCodes)).toEqual([
			[1001, 0xfffff],
			[2001, 0],
			[2101, 0x96],
			[2102, 0xffffe]
		]);
		expect([KNIGHT, WIZARD, NOVICE].map(job => AdventureGuideManager.isAvailable(GUIDE.EQUIPMENT, 1, 100, job))).toEqual(
			[true, true, false]
		);
		// 2001, not in the list, is for no job
		expect(AdventureGuideManager.isAvailable(GUIDE.EQUIPMENT, 0, 350, KNIGHT)).toBe(false);
		expect(AdventureGuideManager.isAvailable(GUIDE.ITEM, 0, 250, NOVICE)).toBe(true);
		// the rows of a sub tab are all listed (GetEntryList)
		expect(AdventureGuideManager.getEntryList(GUIDE.EQUIPMENT, 1).map(row => row.id)).toEqual([2101, 2102]);
		jobVm.global.close();
	});

	it('has no guide when a file is missing or main fails', async () => {
		const files = guideFiles();
		delete files[GUIDE_FILES[3].split('/').pop()];
		serveFiles(files);
		expect(await AdventureGuideManager.load({ vm })).toBe(false);

		AdventureGuideManager.reset();
		serveFiles(guideFiles('main = function() return false, "broken" end'));
		const errors = [];
		const originalError = console.error;
		console.error = (...args) => errors.push(args.join(' '));
		try {
			expect(await AdventureGuideManager.load({ vm })).toBe(false);
		} finally {
			console.error = originalError;
		}
		expect(errors.join('\n')).toContain('broken');
		expect(AdventureGuideManager.getIntros()).toEqual([]);
	});

	it('keeps a level range inclusive', () => {
		expect(inLevel({ minLevel: 10, maxLevel: 20 }, 10)).toBe(true);
		expect(inLevel({ minLevel: 10, maxLevel: 20 }, 20)).toBe(true);
		expect(inLevel({ minLevel: 10, maxLevel: 20 }, 21)).toBe(false);
	});
});

describe('AdventureGuideText', () => {
	const tip = {
		title: 'Q Subjugation-Einbroch Field-1 (70)',
		paragraphs: ['A subjugation quest.\nLocation: Einbroch', 'second page']
	};

	it('titles a quest from its tip (SetTitle)', () => {
		expect(questTitleLines(tip, 5001)).toEqual([
			{ text: 'Subjugation-Einbroch Field-1', bold: true },
			{ text: 'A subjugation quest.', bold: false }
		]);
		expect(questTitleLines(null, 5001)).toEqual([{ text: '5001', bold: true }]);
	});

	it('titles a dungeon up to the # (SetTip)', () => {
		expect(dungeonTitleLines({ title: 'Morroc Pyramid #dungeon', paragraphs: ['Ruins.'] }, 1)).toEqual([
			{ text: 'Morroc Pyramid', bold: true },
			{ text: 'Ruins.', bold: false }
		]);
	});

	it("keeps the description's grey lines, cut after each black (SetDescription)", () => {
		const description = [
			'A sword.',
			'Increases ^777777ATK^000000 by 10. Also ^777777MATK^000000',
			'Weight: 100',
			'^777777Holy^000000 property'
		].join('\n');
		expect(itemDescriptionLines(description)).toEqual([
			'Increases ^777777ATK^000000',
			'by 10. Also ^777777MATK^000000',
			'^777777Holy^000000'
		]);
	});

	it('stops reading lines once seven are shown', () => {
		const lines = Array.from({ length: 10 }, (_, i) => `^777777L${i}^000000`);
		expect(itemDescriptionLines(lines)).toHaveLength(7);
	});

	it('reads the navigation target (RequestNavigation, SearchNavigation)', () => {
		expect(parseNavigationTarget('ein_fild06,257,351,0,101,0')).toEqual({
			map: 'ein_fild06',
			x: 257,
			y: 351,
			mapOnly: false
		});
		expect(parseNavigationTarget('prontera,-1,-1,0,101,0')).toMatchObject({ map: 'prontera', mapOnly: true });
		expect(parseNavigationTarget('prontera')).toBeNull();
		expect(parseNavigationTarget('')).toBeNull();
		expect(navigationSearchText('geffen,100,100')).toBe('geffen');
		expect(navigationSearchText('geffen')).toBeNull();
	});

	it('draws ^i pictures without the spaces after them (ParseChar, LayoutItemImage)', () => {
		const html = lineToHtml('^i[512] ^i[513]]  x 2 ^000000', id => `<i data-id="${id}"></i>`);
		expect(html).toContain('<i data-id="512"></i><i data-id="513"></i>x 2');
		expect(html).not.toContain('^i');
	});

	it('keeps links and numbers in a line', () => {
		const html = lineToHtml('» <TIPBOX>Box 84<INFO>84</INFO></TIPBOX> 12', () => 'icon');
		expect(html).toContain('ro-link');
		expect(html).toContain('Box 84');
		expect(html).toContain(' 12');
		expect(html).not.toContain('icon');
	});
});

describe('GuideScrollBar (CUIVScrollBar)', () => {
	it('shows only when the content is taller than the view, and keeps the position in range', () => {
		const model = new ScrollModel(20);
		model.setTotal(300);
		model.setVisible(355);
		expect(model.shown).toBe(false);
		expect(model.maximum).toBe(0);

		model.setTotal(970);
		model.setVisible(355);
		expect(model.shown).toBe(true);
		expect(model.maximum).toBe(615);
		model.setPosition(9999);
		expect(model.position).toBe(615);
		model.setPosition(-5);
		expect(model.position).toBe(0);
	});

	it('moves a step on the wheel, and by whole steps when the thumb is dragged', () => {
		const model = new ScrollModel(20);
		model.setTotal(970);
		model.setVisible(355);
		model.wheel(-1);
		expect(model.position).toBe(20);
		model.wheel(1);
		expect(model.position).toBe(0);
		model.scrollBy(47);
		expect(model.position).toBe(40);
		model.scrollBy(-13);
		expect(model.position).toBe(40);
	});

	it('sizes the thumb to what is seen (UpdateThumb)', () => {
		const model = new ScrollModel(20);
		model.setTotal(970);
		model.setVisible(355);
		model.setPosition(100);
		const track = 355 - 9 - 9;
		expect(model.thumb(track, 9)).toEqual({ length: 123, top: 43 });
	});
});

describe('quest status packets', () => {
	it('asks for the episode quests (CZ_QUEST_STATUS_REQ)', () => {
		const pkt = new PACKET.CZ.QUEST_STATUS_REQ();
		pkt.questIds = [7001, 7002];
		const view = new DataView(pkt.build().buffer);
		expect(view.byteLength).toBe(12);
		expect(view.getUint16(0, true)).toBe(0xbf3);
		expect(view.getUint16(2, true)).toBe(12);
		expect(view.getUint32(4, true)).toBe(7001);
		expect(view.getUint32(8, true)).toBe(7002);
	});

	it('reads their states (ZC_QUEST_STATUS_LIST)', () => {
		const buffer = new ArrayBuffer(10);
		const view = new DataView(buffer);
		view.setUint32(0, 7001, true);
		view.setUint8(4, 1);
		view.setUint32(5, 7002, true);
		view.setUint8(9, 2);
		const pkt = new PACKET.ZC.QUEST_STATUS_LIST(new BinaryReader(buffer), 10);
		expect(pkt.states).toEqual([
			{ questId: 7001, state: 1 },
			{ questId: 7002, state: 2 }
		]);
		expect(PACKET.ZC.QUEST_STATUS_LIST.size).toBe(-1);
		expect(PacketRegister[0xbf4]).toBe(PACKET.ZC.QUEST_STATUS_LIST);
	});
});

describe('mobAttributeLines (GetMobInfo)', () => {
	const message = id => `#${id} %d`;

	it('reads the element and its level, the race and the size', () => {
		const timbers = { y: ((4 * 20) << 16) | 0x200 | 3, type: 0 };
		expect(mobAttributeLines(timbers, message)).toEqual([
			{ text: `#${NAVI_MSI.PROPERTY0} 4` },
			{ text: `#${NAVI_MSI.RACE1 + 2} %d` },
			{ text: `#${NAVI_MSI.SCALE1 + 1} %d` }
		]);
	});

	it('adds the boss line', () => {
		const boss = { y: ((2 * 20 + 8) << 16) | 0x300 | 6, type: 301 };
		const lines = mobAttributeLines(boss, message);
		expect(lines[0].text).toBe(`#${NAVI_MSI.PROPERTY1 + 7} 2`);
		expect(lines[3]).toEqual({ text: `#${NAVI_MSI.BOSS} %d`, boss: true });
	});
});
