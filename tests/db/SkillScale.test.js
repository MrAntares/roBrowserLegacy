import { describe, it, expect } from 'vitest';
import { getSkillScale, skillScaleCells } from 'DB/Skills/SkillScale.js';
import PACKET from 'Network/PacketStructure.js';
import BinaryReader from 'Utils/BinaryReader.js';

describe('GetSkillScale', () => {
	const info = {
		1: { SkillScale: [[11, 11], [15, 15]] }, // SkillInfo.js
		2: { SkillScale: [{ x: 5, y: 3 }] }, // the client's Lua, contiguous levels
		3: { SkillScale: { 2: { x: 7, y: 9 } } }, // the client's Lua, from level 2
		4: { Name: 'NO_SCALE' }
	};

	it('reads the level, from 1', () => {
		expect(getSkillScale(info, 1, 1)).toEqual([11, 11]);
		expect(getSkillScale(info, 1, 2)).toEqual([15, 15]);
		expect(getSkillScale(info, 2, 1)).toEqual([5, 3]);
		expect(getSkillScale(info, 3, 2)).toEqual([7, 9]);
	});

	it('is 0 x 0 without a skill, a scale or the level', () => {
		expect(getSkillScale(info, 1, 3)).toEqual([0, 0]);
		expect(getSkillScale(info, 3, 1)).toEqual([0, 0]);
		expect(getSkillScale(info, 4, 1)).toEqual([0, 0]);
		expect(getSkillScale(info, 99, 1)).toEqual([0, 0]);
	});
});

describe('SpawnSkillWarningPlanes cells', () => {
	it('centres an odd area on the cell', () => {
		const cells = skillScaleCells(100, 50, 3, 3);
		expect(cells).toHaveLength(9);
		expect(cells[0]).toEqual([99, 49]);
		expect(cells[4]).toEqual([100, 50]);
		expect(cells[8]).toEqual([101, 51]);
	});

	it('gives an even area its extra cell before the centre (x - width / 2)', () => {
		const cells = skillScaleCells(10, 10, 2, 4);
		expect(cells[0]).toEqual([9, 8]);
		expect(cells[cells.length - 1]).toEqual([10, 11]);
	});

	it('is empty without a scale', () => {
		expect(skillScaleCells(10, 10, 0, 0)).toEqual([]);
	});
});

describe('ZC_SKILL_SCALE (0xa41)', () => {
	it('reads the caster, skill, level, cell and duration', () => {
		const buf = new ArrayBuffer(16);
		const view = new DataView(buf);
		view.setUint32(0, 110000123, true);
		view.setUint16(4, 653, true); // NPC_EARTHQUAKE
		view.setInt16(6, 5, true);
		view.setUint16(8, 150, true);
		view.setUint16(10, 180, true);
		view.setUint32(12, 2500, true);
		const pkt = new PACKET.ZC.SKILL_SCALE(new BinaryReader(buf), buf.byteLength);
		expect(pkt).toMatchObject({ AID: 110000123, SKID: 653, level: 5, xPos: 150, yPos: 180, duration: 2500 });
	});
});
