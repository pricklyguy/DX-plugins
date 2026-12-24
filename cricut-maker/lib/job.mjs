// Cut-job building for the Cricut Maker, reverse-engineered from Design Space captures (2in hexagon, 1in square, 1.5in circle).
// Offline and pure: nothing here talks to the machine. All coordinates are MAT inches (design position + 0.25in margin).
import { BLOCK, checksum8, frameEncrypted, aesEcbEncrypt } from './protocol.mjs?v=0.5.2';

const MM = 1 / 25.4;
export const CORNER_R = 0.4 * MM;        // blade swivel arc radius: 0.4 mm (matches all captures)
export const OVERCUT = 0.8 * MM;         // overcut past a CORNER start vertex: 0.8 mm along the first edge
export const SMOOTH_OVERCUT = 1.05 * MM; // overcut past a SMOOTH start vertex (circle capture: 1.05 mm along the curve)
export const ARC_STEP_DEG = 15;          // corner arcs sweep in 15 degree steps
export const CORNER_DEG = 12;            // a turn sharper than this is a corner (swivel arc); gentler turns are plain curve points
export const CURVE_TOL_MM = 0.01;        // max chord error when thinning dense curve points (0.01 mm is 10x finer than the blade; Design Space used ~0.0016 mm)
export const CHUNK_RECORDS = 56;         // records per 0x43 message: 56 fills one 512-byte frame exactly, as Design Space does
export const MAX_RECORDS = 2000;         // whole job; longest verified on the machine: 269 records (1.5in circle, 5 messages). Longer is UNVERIFIED (see HARDWARE-NOTES.md)

const f32 = (v) => { const b = Buffer.alloc(4); b.writeFloatLE(v, 0); return b; };
const turnDeg = (din, dout) => Math.abs(Math.atan2(din[0] * dout[1] - din[1] * dout[0], din[0] * dout[0] + din[1] * dout[1])) * 180 / Math.PI;

/** distance from p to segment a-b */
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 < 1e-18 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Douglas-Peucker over cyclic indices i0..i1 (i1 may exceed n to wrap); returns the kept indices in order, ends included. */
function dp(pts, i0, i1, tol) {
  const n = pts.length, at = (i) => pts[i % n];
  const keep = new Set([i0, i1]); const stack = [[i0, i1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let worst = -1, wd = tol;
    for (let i = a + 1; i < b; i++) { const d = segDist(at(i), at(a), at(b)); if (d > wd) { wd = d; worst = i; } }
    if (worst >= 0) { keep.add(worst); stack.push([a, worst], [worst, b]); }
  }
  return [...keep].sort((x, y) => x - y);
}

/** Closed ring (mat inches) -> { pts, corner[] }: dense curve points thinned to tolMm, corners kept exactly. */
export function simplifyRing(verts, tolMm = CURVE_TOL_MM) {
  const n = verts.length, tol = tolMm * MM;
  const d = verts.map((a, i) => { const b = verts[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l < 1e-6) throw new Error('zero-length edge'); return [dx / l, dy / l]; });
  const isCorner = verts.map((_, i) => turnDeg(d[(i + n - 1) % n], d[i]) > CORNER_DEG);
  const anchors = [0]; for (let i = 1; i < n; i++) if (isCorner[i]) anchors.push(i);
  const pts = [], corner = [];
  anchors.forEach((a, k) => {
    const b = k + 1 < anchors.length ? anchors[k + 1] : n; // run a..b; b === n wraps to vertex 0
    for (const idx of dp(verts, a, b, tol).slice(0, -1)) { pts.push(verts[idx % n]); corner.push(idx === a ? isCorner[a] : false); }
  });
  return { pts, corner };
}

/**
 * Closed outline (array of [x,y] mat-inch vertices, no repeated end vertex) -> path records [x,y,tag].
 * Corners get blade-swivel arcs (radius 0.4 mm, 15 degree steps) as in the hexagon/square captures; smooth curve points are emitted as they
 * are, as in the circle capture. The path starts with 6 copies of S0 = V0 + 0.4mm along the first edge and ends with an overcut (tag 2, then tag 0).
 */
export function pathRecords(verts, opts = {}) {
  if (verts.length < 3) throw new Error('need at least 3 vertices');
  const { pts: sv, corner } = simplifyRing(verts, opts.tolMm);
  const m = sv.length;
  if (m < 3) throw new Error('outline collapsed to fewer than 3 points');
  const d = sv.map((a, i) => { const b = sv[(i + 1) % m], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l < 1e-6) throw new Error('zero-length edge'); return [dx / l, dy / l]; });
  const arc = (V, din, dout) => {
    const a0 = Math.atan2(din[1], din[0]);
    let delta = Math.atan2(dout[1], dout[0]) - a0;
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta <= -Math.PI) delta += 2 * Math.PI;
    const steps = Math.max(1, Math.round(Math.abs(delta) * 180 / Math.PI / ARC_STEP_DEG));
    const pts = [];
    for (let k = 0; k <= steps; k++) { const a = a0 + (delta * k) / steps; pts.push([V[0] + CORNER_R * Math.cos(a), V[1] + CORNER_R * Math.sin(a)]); }
    return pts;
  };
  const S0 = [sv[0][0] + CORNER_R * d[0][0], sv[0][1] + CORNER_R * d[0][1]];
  const recs = [];
  for (let i = 0; i < 6; i++) recs.push([S0[0], S0[1], 0]);
  for (let i = 1; i < m; i++) {
    if (corner[i]) for (const p of arc(sv[i], d[i - 1], d[i])) recs.push([p[0], p[1], 0]);
    else recs.push([sv[i][0], sv[i][1], 0]);
  }
  if (corner[0]) for (const p of arc(sv[0], d[m - 1], d[0])) recs.push([p[0], p[1], 0]);
  else recs.push([S0[0], S0[1], 0]);
  // overcut: walk the outline from V0 for the overcut length, keeping the smooth points passed on the way
  const target = corner[0] ? OVERCUT : SMOOTH_OVERCUT;
  let walked = 0, oc = null;
  for (let i = 0; i < m && !oc; i++) {
    const a = sv[i], b = sv[(i + 1) % m], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (walked + l >= target) { const t = (target - walked) / l; oc = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]; }
    else {
      walked += l;
      if (corner[(i + 1) % m]) throw new Error('first edge is too short for the overcut; rotate the shape or enlarge it');
      if (walked > CORNER_R + 1e-9) recs.push([b[0], b[1], 0]);
    }
  }
  recs.push([oc[0], oc[1], 2], [oc[0], oc[1], 0]);
  return recs;
}
export const polygonRecords = pathRecords; // original name

/** One 0x43 message plaintext: [len16 BE = 9n+1][43 02 (first) | 43 00 (continuation)][n records], zero padded, last byte = sum8. */
export function pathPlaintext(recs, opts = {}) {
  if (recs.length > (opts.maxRecords ?? CHUNK_RECORDS)) throw new Error(`one path message holds at most ${CHUNK_RECORDS} records (${recs.length} given); use pathChunks() for longer paths`);
  const body = Buffer.alloc(2 + recs.length * 9);
  body[0] = 0x43; body[1] = opts.first === false ? 0x00 : 0x02;
  recs.forEach(([x, y, tag], i) => { f32(x).copy(body, 2 + i * 9); f32(y).copy(body, 6 + i * 9); body[10 + i * 9] = tag; });
  const n = 2 + body.length;
  const padded = (Math.floor(n / BLOCK) + 1) * BLOCK;
  const pt = Buffer.alloc(padded);
  pt.writeUInt16BE(recs.length * 9 + 1, 0);
  body.copy(pt, 2);
  pt[padded - 1] = checksum8(pt, padded - 1);
  return pt;
}

/** Split a whole path into message plaintexts of up to CHUNK_RECORDS records each (first has 43 02, the rest 43 00). */
export function pathChunks(recs, opts = {}) {
  const max = opts.maxRecords ?? MAX_RECORDS;
  if (recs.length > max) throw new Error(`path has ${recs.length} records; the limit is ${max} until longer paths are verified on the machine`);
  const out = [];
  for (let i = 0; i < recs.length; i += CHUNK_RECORDS) out.push(pathPlaintext(recs.slice(i, i + CHUNK_RECORDS), { first: i === 0 }));
  return out;
}

/** Outbound encrypted frames, one per path message. */
export const encryptPath = (sessionKey, recs, opts) => pathChunks(recs, opts).map((pt) => frameEncrypted(aesEcbEncrypt(sessionKey, pt)));

/** The 0x76 approach vector: two float32 = 0.125in * unit direction of the first edge (polygon captures). */
export function approachPayload(verts) {
  const dx = verts[1][0] - verts[0][0], dy = verts[1][1] - verts[0][1], l = Math.hypot(dx, dy);
  const ux = (0.125 * dx) / l, uy = (0.125 * dy) / l;
  return Buffer.concat([Buffer.from([0x76]), f32(ux), f32(uy === 0 ? -0 : uy)]);
}

/** 0x76 from the generated path: direction from the start point to the next distinct point (first edge for polygons, tangent for curves; matches the circle capture). */
export function approachFromRecs(recs) {
  const a = recs[0], b = recs.find((r) => Math.hypot(r[0] - a[0], r[1] - a[1]) > 1e-6);
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy), uy = (0.125 * dy) / l;
  return Buffer.concat([Buffer.from([0x76]), f32((0.125 * dx) / l), f32(uy === 0 ? -0 : uy)]);
}

/** Mats: the cutting area is the mat minus a 0.25 in margin. All cuts so far used the 12x24 mat (plugin default); 12x12 only tightens the bound. */
export const MATS = { '12x12': { w: 12, h: 12 }, '12x24': { w: 12, h: 24 } };
export function matBounds(mat = '12x24') {
  const m = MATS[mat]; if (!m) throw new Error(`unknown mat ${mat}; choose one of ${Object.keys(MATS).join(', ')}`);
  return { minX: 0.25, minY: 0.25, maxX: m.w - 0.25, maxY: m.h - 0.25 };
}

/** Vertices must lie inside the cutting area (mat inches). Default is a conservative 12 x 12 in area with 0.25in margin. */
export function checkBounds(verts, { minX = 0.25, minY = 0.25, maxX = 11.75, maxY = 11.75 } = {}) {
  for (const [x, y] of verts) if (!(x >= minX - 1e-6 && x <= maxX && y >= minY - 1e-6 && y <= maxY)) throw new Error(`vertex (${x.toFixed(3)}, ${y.toFixed(3)}) is outside the allowed ${minX}-${maxX} x ${minY}-${maxY} in area`);
}

// ---- constants replayed verbatim from Design Space (identical in all captures) ----
const H = (s) => Buffer.from(s.replaceAll(' ', ''), 'hex');
export const JOB = {
  config30: H('30 08 00 00 0d 18 00 00 00 00 00 0c a8'),
  pressure31: H('31 0f 0f 0f 0f 0f 00d2 00d2 0190 0190 03e8 0190 0190 0190 0190 03e8 0514 0514 07d0 07d0 09c4 0f14 0f14 0f14 0f14 61a8'),
  cfg37: H('37 02 00 00 00 00 00 00 00 00 00 00 00 00'),
  cfg3e: H('3e 00 02 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00'),
  calib: [H('a1 00 5d 00 00 27 10'), H('a1 00 5f 00 01 24 f8'), H('a1 00 82 00 00 27 10'), H('a1 00 84 00 01 24 f8')],
  pressureAck: H('00 31 05 01 ff'),
  footer43: H('43 02 00 00 80 40 00 00 00 00 02 00 00 80 40 00 00 00 00'),
};

/** The exact job opcodes the runner may send. Everything else stays blocked even when armed. */
export const JOB_OPS = new Set([0x22, 0x21, 0x30, 0x31, 0x37, 0x3e, 0xa1, 0x3f, 0x76, 0x43, 0xb9, 0xf0, 0xea, 0x78, 0x68, 0x71]); // 78/68/71 = button-LED and event-ack commands (no motion)

// ---- several outlines in one job (v0.5) ----------------------------------------------------------------------
// Tag meaning, from the Explore captures (donut, text) where the wire tag of record i is the Maker-view tag of record i-1:
// a record's tag says how the head travels to the NEXT record: 0 = cut, 2 = blade up (move). A single outline ends
// [oc,2],[oc,0]. To chain outlines, the last record of every outline but the final one becomes tag 2, so the head
// lifts and travels to the next outline's start. UNVERIFIED on the Maker until a multi-outline cut is checked.
export function pointInRing(p, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const ringArea = (r) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;

/** Cut order like Design Space: inner outlines (holes, pieces inside pieces) before the outline around them, then nearest neighbour. */
export function orderRings(rings, from = [0.25, 0.25]) {
  const info = rings.map((r, i) => ({ r, depth: rings.filter((o, j) => j !== i && ringArea(o) > ringArea(r) && pointInRing(r[0], o)).length }));
  const out = []; let pos = from;
  for (let d = Math.max(0, ...info.map((x) => x.depth)); d >= 0; d--) {
    const left = info.filter((x) => x.depth === d);
    while (left.length) {
      let best = 0, bd = Infinity;
      left.forEach((x, k) => { const dd = Math.hypot(x.r[0][0] - pos[0], x.r[0][1] - pos[1]); if (dd < bd) { bd = dd; best = k; } });
      const [x] = left.splice(best, 1); out.push(x.r); pos = x.r[0];
    }
  }
  return out;
}

/** Ordered rings -> one record list for the whole job. */
export function jobRecords(rings, opts = {}) {
  const recs = [];
  rings.forEach((r, i) => {
    const rr = pathRecords(r, opts);
    if (i < rings.length - 1) rr[rr.length - 1] = [rr[rr.length - 1][0], rr[rr.length - 1][1], 2];
    recs.push(...rr);
  });
  return recs;
}
