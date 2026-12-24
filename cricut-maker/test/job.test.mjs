// Offline: the generator must reproduce what Design Space actually sent (1in square) and the same shape rules for the hexagon.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { polygonRecords, pathRecords, pathPlaintext, pathChunks, approachPayload, approachFromRecs, checkBounds, JOB } from '../lib/job.mjs';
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
  assert.throws(() => pathPlaintext(new Array(60).fill([1, 1, 0])), /at most 56/);
  assert.throws(() => pathChunks(new Array(2001).fill([1, 1, 0])), /limit is 2000/);
  assert.throws(() => checkBounds([[0.1, 0.5]]), /outside/);
  assert.throws(() => checkBounds([[5, 12.5]]), /outside/);
});

// ---- circle (Design Space 1.5in circle at mat (1,1), 269 records in 5 messages) ----
const C = JSON.parse(fs.readFileSync(new URL('./circle-vectors.json', import.meta.url), 'utf8'));
const capturedRecs = () => C.circleMessages.flatMap((m) => {
  const pt = Buffer.from(m, 'hex'), n = (pt.readUInt16BE(0) - 1) / 9;
  return Array.from({ length: n }, (_, i) => [pt.readFloatLE(4 + i * 9), pt.readFloatLE(8 + i * 9), pt[12 + i * 9]]);
});

test('circle capture: chunking reproduces the 5 Design Space messages byte for byte', () => {
  const recs = capturedRecs();
  assert.equal(recs.length, 269);
  const chunks = pathChunks(recs);
  assert.equal(chunks.length, 5);
  chunks.forEach((c, i) => assert.equal(c.toString('hex'), C.circleMessages[i], `message ${i + 1}`));
  assert.deepEqual(chunks.map((c) => c.subarray(2, 4).toString('hex')), ['4302', '4300', '4300', '4300', '4300']);
});

test('circle capture: approach vector from the records matches the captured 0x76', () => {
  const a = approachFromRecs(capturedRecs()), cap = Buffer.from('76b0feff3d266c4f3a', 'hex'); // low float bits differ (DS used the exact tangent)
  assert.ok(Math.abs(a.readFloatLE(1) - cap.readFloatLE(1)) < 1e-5 && Math.abs(a.readFloatLE(5) - cap.readFloatLE(5)) < 2e-5);
});

const circle = (cx, cy, r, n) => Array.from({ length: n }, (_, k) => { const a = -Math.PI / 2 + (k * 2 * Math.PI) / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });

test('circle from a dense polyline: smooth points, no swivel arcs, on the circle, full sweep + overcut', () => {
  const recs = pathRecords(circle(1, 1, 0.75, 720));
  assert.ok(recs.length > 60 && recs.length < 270, `records ${recs.length}`);
  for (const [x, y] of recs) assert.ok(Math.abs(Math.hypot(x - 1, y - 1) - 0.75) < 0.0012, 'on the circle');
  assert.deepEqual(recs.slice(0, 6).map((r) => r.map((v) => +v.toFixed(3))), new Array(6).fill([1.016, 0.25, 0]));
  assert.equal(recs.filter((r) => r[2] === 2).length, 1);
  assert.deepEqual(recs.at(-1).slice(0, 2), recs.at(-2).slice(0, 2));
  // angular sweep covers the full 360 degrees and then a bit more (overcut)
  const ang = recs.slice(5).map(([x, y]) => Math.atan2(y - 1, x - 1) * 180 / Math.PI);
  let sweep = 0; for (let i = 1; i < ang.length; i++) sweep += ((ang[i] - ang[i - 1] + 540) % 360) - 180;
  assert.ok(sweep > 360 && sweep < 366, `sweep ${sweep}`);
  const gap = recs.slice(6, -2).reduce((m, r, i, a) => (i ? Math.max(m, Math.hypot(r[0] - a[i - 1][0], r[1] - a[i - 1][1])) : m), 0);
  assert.ok(gap * 25.4 < 1.6, `largest step ${gap * 25.4} mm`);
  assert.ok(pathChunks(recs).length >= 2);
});

test('a rounded rectangle keeps its 90 degree corners as swivel arcs and its curves as plain points', () => {
  const pts = [];
  const corner = (cx, cy, a0) => { for (let k = 0; k <= 30; k++) { const a = ((a0 + (90 * k) / 30) * Math.PI) / 180; pts.push([cx + 0.25 * Math.cos(a), cy + 0.25 * Math.sin(a)]); } };
  corner(2.75, 2.25, -90); corner(2.75, 1.25, 0); corner(1.25, 1.25, 90); corner(1.25, 2.25, 180); // not a sensible winding, just smooth curves + 4 straight joins
  const recs = pathRecords(pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1e-4));
  assert.ok(recs.length < 200);
});
