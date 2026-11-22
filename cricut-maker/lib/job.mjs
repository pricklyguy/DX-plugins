// Cut-job building for the Cricut Maker, reverse-engineered from two Design Space captures (2in hexagon, 1in square).
// Offline and pure: nothing here talks to the machine. All coordinates are MAT inches (design position + 0.25in margin).
import { BLOCK, checksum8, frameEncrypted, aesEcbEncrypt } from './protocol.mjs';

const MM = 1 / 25.4;
export const CORNER_R = 0.4 * MM;     // blade swivel arc radius: 0.4 mm (matches both captures)
export const OVERCUT = 0.8 * MM;      // overcut past the start vertex: 0.8 mm
export const ARC_STEP_DEG = 15;       // corner arcs sweep in 15 degree steps
export const MAX_RECORDS = 50;        // one 0x43 message only; multi-message paths are NOT mapped yet

const f32 = (v) => { const b = Buffer.alloc(4); b.writeFloatLE(v, 0); return b; };

/** Closed polygon (array of [x,y] mat-inch vertices, no repeated end vertex) -> path records [x,y,tag]. */
export function polygonRecords(verts) {
  const n = verts.length;
  if (n < 3) throw new Error('need at least 3 vertices');
  const dir = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l < 1e-6) throw new Error('zero-length edge'); return [dx / l, dy / l]; };
  const d = verts.map((v, i) => dir(v, verts[(i + 1) % n]));            // d[i] = direction of edge i -> i+1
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
  const S0 = [verts[0][0] + CORNER_R * d[0][0], verts[0][1] + CORNER_R * d[0][1]];
  const recs = [];
  for (let i = 0; i < 6; i++) recs.push([S0[0], S0[1], 0]);
  for (let i = 1; i < n; i++) for (const p of arc(verts[i], d[i - 1], d[i])) recs.push([p[0], p[1], 0]);
  for (const p of arc(verts[0], d[n - 1], d[0])) recs.push([p[0], p[1], 0]);
  const oc = [verts[0][0] + OVERCUT * d[0][0], verts[0][1] + OVERCUT * d[0][1]];
  recs.push([oc[0], oc[1], 2], [oc[0], oc[1], 0]);
  return recs;
}

/** Bytes of the 0x43 path message body: [len16 BE = 9n+1][43 02][records], zero padded, last byte = sum8. Returns plaintext. */
export function pathPlaintext(recs, opts = {}) {
  if (recs.length > (opts.maxRecords ?? MAX_RECORDS)) throw new Error(`path has ${recs.length} records; one message holds at most ${MAX_RECORDS} (multi-message paths are not mapped yet)`);
  const body = Buffer.alloc(2 + recs.length * 9);
  body[0] = 0x43; body[1] = 0x02;
  recs.forEach(([x, y, tag], i) => { f32(x).copy(body, 2 + i * 9); f32(y).copy(body, 6 + i * 9); body[10 + i * 9] = tag; });
  const n = 2 + body.length;
  const padded = (Math.floor(n / BLOCK) + 1) * BLOCK;
  const pt = Buffer.alloc(padded);
  pt.writeUInt16BE(recs.length * 9 + 1, 0);
  body.copy(pt, 2);
  pt[padded - 1] = checksum8(pt, padded - 1);
  return pt;
}

/** Whole outbound encrypted frame for a path message. */
export const encryptPath = (sessionKey, recs, opts) => frameEncrypted(aesEcbEncrypt(sessionKey, pathPlaintext(recs, opts)));

/** The 0x76 approach vector: two float32 = 0.125in * unit direction of the first edge. */
export function approachPayload(verts) {
  const dx = verts[1][0] - verts[0][0], dy = verts[1][1] - verts[0][1], l = Math.hypot(dx, dy);
  const ux = (0.125 * dx) / l, uy = (0.125 * dy) / l;
  return Buffer.concat([Buffer.from([0x76]), f32(ux), f32(uy === 0 ? -0 : uy)]);
}

/** Vertices must lie inside the cutting area (mat inches). Default is a conservative 12 x 12 in area with 0.25in margin. */
export function checkBounds(verts, { minX = 0.25, minY = 0.25, maxX = 11.75, maxY = 11.75 } = {}) {
  for (const [x, y] of verts) if (!(x >= minX && x <= maxX && y >= minY && y <= maxY)) throw new Error(`vertex (${x.toFixed(3)}, ${y.toFixed(3)}) is outside the allowed ${minX}-${maxX} x ${minY}-${maxY} in area`);
}

// ---- constants replayed verbatim from Design Space (identical in both captures) ----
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
