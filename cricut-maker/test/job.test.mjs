// Offline: the generator must reproduce what Design Space actually sent (1in square) and the same shape rules for the hexagon.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { polygonRecords, pathPlaintext, approachPayload, checkBounds, JOB } from '../lib/job.mjs';
import { checksum8 } from '../lib/protocol.mjs';

const V = JSON.parse(fs.readFileSync(new URL('./square-vectors.json', import.meta.url), 'utf8'));
const square = [[0.25, 0.25], [1.25, 0.25], [1.25, 1.25], [0.25, 1.25]];
const hex = [[1.75, 1.982], [2.25, 1.116], [1.75, 0.25], [0.75, 0.25], [0.25, 1.116], [0.75, 1.982]];

test('square: 36 records, same layout as Design Space', () => {
  const r = polygonRecords(square);
  assert.equal(r.length, 36);
  assert.equal(r.filter((x) => x[2] === 2).length, 1);
});

test('square: generated plaintext matches the captured message to float32 precision', () => {
  const mine = pathPlaintext(polygonRecords(square));
  const cap = Buffer.from(V.squarePathPlaintext, 'hex');
  assert.equal(mine.length, cap.length);
  assert.equal(mine.readUInt16BE(0), cap.readUInt16BE(0)); // length field = 9n+1
  assert.deepEqual(mine.subarray(2, 4), cap.subarray(2, 4)); // 43 02
  for (let i = 0; i < 36; i++) {
    const o = 4 + i * 9;
    assert.ok(Math.abs(mine.readFloatLE(o) - cap.readFloatLE(o)) < 2e-4, `x rec ${i}`);
    assert.ok(Math.abs(mine.readFloatLE(o + 4) - cap.readFloatLE(o + 4)) < 2e-4, `y rec ${i}`);
    assert.equal(mine[o + 8], cap[o + 8], `tag rec ${i}`);
  }
  assert.equal(mine[mine.length - 1], checksum8(mine, mine.length - 1));
});

test('hexagon: 38 records like the first capture', () => assert.equal(polygonRecords(hex).length, 38));

test('approach vector 0x76 matches both captures', () => {
  assert.equal(approachPayload(square).toString('hex'), '760000003e00000080');
  const a = approachPayload(hex.map((p) => p)); // hexagon capture: 76 19 15 80 3d a8 a7 dd bd (first edge direction 0.5,-0.866)
  assert.ok(Math.abs(a.readFloatLE(1) - 0.0625) < 1e-3 && Math.abs(a.readFloatLE(5) + 0.1082) < 2e-3);
});

test('constants: pressure table is 46 bytes, calibration writes unchanged', () => {
  assert.equal(JOB.pressure31.length, 46);
  assert.equal(JOB.calib.map((b) => b.toString('hex')).join(), 'a1005d00002710,a1005f000124f8,a1008200002710,a10084000124f8');
});

test('oversize path and out-of-bounds vertices are refused', () => {
  assert.throws(() => pathPlaintext(new Array(60).fill([1, 1, 0])), /multi-message/);
  assert.throws(() => checkBounds([[0.1, 0.5]]), /outside/);
  assert.throws(() => checkBounds([[5, 12.5]]), /outside/);
});
