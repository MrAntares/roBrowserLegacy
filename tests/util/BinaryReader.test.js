import { describe, it, expect } from 'vitest';  
import BinaryReader from 'Utils/BinaryReader.js';  
  
describe('BinaryReader', () => {  
    it('should read Int32 little-endian', () => {  
        const buf = new ArrayBuffer(4);  
        new DataView(buf).setInt32(0, 42, true); // LE  
        const br = new BinaryReader(buf);  
        expect(br.readLong()).toBe(42);  
    });  
  
    it('should read Float32', () => {  
        const buf = new ArrayBuffer(4);  
        new DataView(buf).setFloat32(0, 3.14, true);  
        const br = new BinaryReader(buf);  
        expect(br.readFloat()).toBeCloseTo(3.14, 2);  
    });  
  
    it('should seek correctly', () => {  
        const buf = new ArrayBuffer(8);  
        const br = new BinaryReader(buf);  
        br.seek(4);  
        expect(br.tell()).toBe(4);  
    });  
  
    it('should construct from string', () => {  
        let br = new BinaryReader('113e195e6c051bb1cfb12a644bb084c5');  
        expect(br.readBinaryString(32)).toBe('113e195e6c051bb1cfb12a644bb084c5'); //getBinaryString  
        br = new BinaryReader('cb1ea78023d337c38e8ba5124e2338ae');  
        expect(br.readBinaryString(32)).toBe('cb1ea78023d337c38e8ba5124e2338ae'); //getBinaryString 
    });  
  
    it('should read position (getPos)', () => {  
        // Encode known x=100, y=200, dir=5  
        const buf = new ArrayBuffer(3);  
        const x = 100, y = 200, dir = 5;  
        const packed = (x << 14) | (y << 4) | dir;  
        const view = new DataView(buf);  
        view.setUint8(0, (packed >> 16) & 0xff);  
        view.setUint8(1, (packed >> 8) & 0xff);  
        view.setUint8(2, packed & 0xff);  
        const br = new BinaryReader(buf);  
        const [rx, ry, rd] = br.getPos();  
        expect(rx).toBe(100);  
        expect(ry).toBe(200);  
        expect(rd).toBe(5);  
    });  

    it('should construct over an ArrayBuffer sub-range with start and end', () => {
        const buf = new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]).buffer;
        const br = new BinaryReader(buf, 4, 8);
        expect(br.length).toBe(4);
        expect([br.readUByte(), br.readUByte(), br.readUByte(), br.readUByte()]).toEqual([50, 60, 70, 80]);
    });

    it('should construct over an ArrayBuffer sub-range with start only', () => {
        const buf = new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]).buffer;
        const br = new BinaryReader(buf, 6);
        expect(br.length).toBe(4);
        expect([br.readUByte(), br.readUByte(), br.readUByte(), br.readUByte()]).toEqual([70, 80, 90, 100]);
    });

    it('should honor an explicit empty range (0, 0)', () => {
        const buf = new Uint8Array([1, 2, 3, 4]).buffer;
        const br = new BinaryReader(buf, 0, 0);
        expect(br.length).toBe(0);
    });

    it('should respect byteOffset and byteLength for a Uint8Array subarray', () => {
        const backing = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]);
        const sub = backing.subarray(2, 5);
        const br = new BinaryReader(sub);
        expect(br.length).toBe(3);
        expect([br.readUByte(), br.readUByte(), br.readUByte()]).toEqual([2, 3, 4]);
    });

    it('should apply start and end relative to a Uint8Array subarray', () => {
        const backing = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]);
        const sub = backing.subarray(2, 7);
        const br = new BinaryReader(sub, 1, 4);
        expect(br.length).toBe(3);
        expect([br.readUByte(), br.readUByte(), br.readUByte()]).toEqual([3, 4, 5]);
    });

    it('should slice a string input using start and end', () => {
        const br = new BinaryReader('abcdef', 3, 5);
        expect(br.length).toBe(2);
        expect(br.readBinaryString(2)).toBe('de');
    });
});