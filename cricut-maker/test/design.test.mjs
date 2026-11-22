import test from 'node:test';
import assert from 'node:assert/strict';
import { pickShape, designToMatVerts } from '../lib/design.mjs';
import { planJob } from '../lib/runner.mjs';

const mk = (rings, extra = {}) => ({ units: 'mm', yAxis: 'up', page: { kind: 'canvas', width: 300, height: 200 },
  layers: [{ name: 'Cut', mode: 'cut', output: true, visible: true }], selection: [], ...extra,
  shapes: [{ id: 1, layer: 'Cut', closed: true, rings }] });
// 25.4mm square at the top-left of a 200mm-high page (Y up): y from 174.6 to 200
const sq = [[0, 174.6], [25.4, 174.6], [25.4, 200], [0, 200]];

test('square at the page top-left lands at mat 0.25..1.25 in, like the verified cut', () => {
  const d = mk([sq]);
  const v = designToMatVerts(d, pickShape(d));
  const xs = v.map((p) => p[0]), ys = v.map((p) => p[1]);
  assert.ok(Math.abs(Math.min(...xs) - 0.25) < 1e-6 && Math.abs(Math.max(...xs) - 1.25) < 1e-6);
  assert.ok(Math.abs(Math.min(...ys) - 0.25) < 1e-6 && Math.abs(Math.max(...ys) - 1.25) < 1e-6);
  assert.equal(planJob(v).recs.length, 36);
});

test('repeated end point and collinear points are removed', () => {
  const d = mk([[[0, 174.6], [12.7, 174.6], [25.4, 174.6], [25.4, 200], [0, 200], [0, 174.6]]]);
  assert.equal(designToMatVerts(d, pickShape(d)).length, 4);
});

test('refuses holes, open shapes, several shapes, empty pages', () => {
  assert.throws(() => pickShape(mk([sq, sq])), /holes/);
  const open = mk([sq]); open.shapes[0].closed = false; assert.throws(() => pickShape(open), /not closed/);
  const two = mk([sq]); two.shapes.push({ id: 2, layer: 'Cut', closed: true, rings: [sq] }); assert.throws(() => pickShape(two), /exactly one/);
  two.selection = [2]; assert.equal(pickShape(two).id, 2);
  assert.throws(() => pickShape(mk([sq], { layers: [{ name: 'Cut', mode: 'engrave', output: true, visible: true }] })), /nothing to cut/);
});

test('shapes past the cutting area or too many points are refused by the plan', () => {
  const far = mk([[[0, 0], [20, 0], [20, 20], [0, 20]]]); // bottom-left of a 200mm page => y ~ 7.9in from top: fine
  assert.doesNotThrow(() => planJob(designToMatVerts(far, pickShape(far))));
  const big = mk([[[0, 0], [400, 0], [400, 100], [0, 100]]]);
  assert.throws(() => planJob(designToMatVerts(big, pickShape(big))), /outside/);
  const circle = mk([Array.from({ length: 64 }, (_, i) => [50 + 20 * Math.cos((i * 2 * Math.PI) / 64), 100 + 20 * Math.sin((i * 2 * Math.PI) / 64)])]);
  assert.doesNotThrow(() => planJob(designToMatVerts(circle, pickShape(circle)))); // circles are supported now (chunked path)
  const huge = mk([Array.from({ length: 3000 }, (_, i) => [100 + 90 * Math.cos((i * 2 * Math.PI) / 3000), 100 + 90 * Math.sin((i * 2 * Math.PI) / 3000)])]);
  assert.ok(planJob(designToMatVerts(huge, pickShape(huge))).recs.length < 400); // 3000 polyline points are thinned to a few hundred path records
});
