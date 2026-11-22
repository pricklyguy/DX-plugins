// Cut runner: replays Design Space's job sequence with our own path. MOTION. The caller must arm the session first.
// Sequence (from 1in_square.pcapng):  b9, f0 08 (~7 s), ea | 22, 30, 31, 37, 3e, a1 x4, 3f, 21, 22 | 76 approach, 21, 43 path |
// poll 60/73 until idle | 22, 21, 43 footer, 22.   There is NO known abort command: once the path is sent the machine finishes it.
import { JOB, polygonRecords, pathPlaintext, encryptPath, approachPayload, checkBounds } from './job.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hx = (b) => b.toString('hex');

export async function readStatus(session) {
  const s60 = (await session.secure(Buffer.from([0x60, 0, 0, 0]))).payload;
  const s73 = (await session.secure(Buffer.from([0x73]))).payload;
  return { s60, s73, matLoaded: !!(s60[2] & 0x01), busy: !!(s60[1] & 0x02) };
}

/** Validate a job without touching the machine. Returns what would be sent. */
export function planJob(verts, bounds) {
  checkBounds(verts, bounds);
  const recs = polygonRecords(verts);
  pathPlaintext(recs); // throws if too long
  return { recs, approach: approachPayload(verts) };
}

/**
 * @param opts.dry   stop after setup, before the approach move and the path (no blade motion)
 * @param opts.log   (phase, detail) callback
 */
export async function runJob(session, verts, { dry = false, log = () => {}, bounds } = {}) {
  const { recs, approach } = planJob(verts, bounds);
  const st = await readStatus(session);
  log('status', { s60: hx(st.s60), s73: hx(st.s73) });
  if (!st.matLoaded) throw new Error('no mat loaded: press Load/Unload on the machine to load the mat first');
  if (st.busy) throw new Error('machine reports busy');

  const send = async (name, payload, timeoutMs) => { const r = await session.job(payload, { timeoutMs }); log(name, hx(r)); return r; };

  log('phase', 'prelude (machine will make a ~7 s preparation move)');
  await send('b9', Buffer.from([0xb9]));
  await send('f0 08', Buffer.from([0xf0, 0x08]), 30000);
  await send('ea', Buffer.from([0xea]), 15000);

  log('phase', 'setup');
  await send('22', Buffer.from([0x22, 0, 0, 0]));
  await send('30', JOB.config30);
  await send('31', JOB.pressure31);
  await send('37', JOB.cfg37);
  await send('3e', JOB.cfg3e);
  for (const c of JOB.calib) await send('a1', c);
  await send('3f', Buffer.from([0x3f, 0x00]));
  await send('21', Buffer.from([0x21, 0, 0, 0]));
  await send('22', Buffer.from([0x22, 0, 0, 0]));
  if (dry) { log('phase', 'dry run: stopping before approach/path'); return { dry: true, records: recs.length }; }

  log('phase', 'approach (carriage/mat move to the start of the cut)');
  await send('76', approach, 20000);
  await send('21', Buffer.from([0x21, 0, 0, 0]));

  log('phase', `path: ${recs.length} records; machine starts cutting when it receives this`);
  const reply = await session.job(Buffer.from([0x43]), { timeoutMs: 8000, frame: encryptPath(session.sessionKey, recs) });
  log('43 path', hx(reply));

  // follow progress until the machine reports idle again
  let idle = 0, sawBusy = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 240000) {
    await sleep(250);
    const s = await readStatus(session);
    if (s.busy) { sawBusy = true; idle = 0; } else idle++;
    if ((sawBusy && idle >= 3) || (!sawBusy && idle >= 20 && Date.now() - t0 > 8000)) break;
  }
  log('phase', 'cut finished (machine idle)');

  await send('22', Buffer.from([0x22, 0, 0, 0]));
  await send('21', Buffer.from([0x21, 0, 0, 0]));
  await send('43 footer', JOB.footer43);
  await send('22', Buffer.from([0x22, 0, 0, 0]));
  return { dry: false, records: recs.length };
}
