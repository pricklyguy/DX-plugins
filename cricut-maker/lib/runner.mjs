// Cut runner: replays Design Space's job sequence with our own path. MOTION. The caller must arm the session first.
// Sequence (from 1in_square.pcapng):  b9, f0 08 (~7 s), ea | 22, 30, 31, 37, 3e, a1 x4, 3f, 21, 22 | 76 approach, 21, 43 path |
// poll 60/73 until idle | 22, 21, 43 footer, 22.   There is NO known abort command: once the path is sent the machine finishes it.
import { JOB, pathChunks, encryptPath, approachFromRecs, checkBounds, orderRings, jobRecords } from './job.mjs?v=0.5.2';
import { materialFor } from './materials.mjs?v=0.5.2';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hx = (b) => b.toString('hex');

export async function readStatus(session) {
  const s60 = (await session.secure(Buffer.from([0x60, 0, 0, 0]))).payload;
  const s73 = (await session.secure(Buffer.from([0x73]))).payload;
  return { s60, s73, matLoaded: !!(s60[2] & 0x01), busy: !!(s60[1] & 0x02) };
}

/** Validate a job without touching the machine. Returns what would be sent. */
export function planJob(rings, bounds) {
  if (rings.length && typeof rings[0][0] === 'number') rings = [rings]; // one outline given as a vertex list
  if (!rings.length) throw new Error('nothing to cut');
  for (const r of rings) checkBounds(r, bounds);
  const ordered = orderRings(rings);
  const recs = jobRecords(ordered);
  const messages = pathChunks(recs).length; // throws if too long
  return { recs, messages, ordered, approach: approachFromRecs(recs) };
}

/**
 * @param opts.dry   stop after setup, before the approach move and the path (no blade motion)
 * @param opts.log   (phase, detail) callback
 */
/**
 * Mirrors Design Space's button handshake (from 1in_square.pcapng): light the buttons (78 ...), wait for a physical button
 * event in the 60 status (byte2 bit 0x10), ack it (71 0f), then 78 02 04 00 / 68 ff / 78 01 01 00. NO motion.
 * Returns the status seen when the button was pressed. Throws on timeout.
 */
export async function awaitGo(session, { log = () => {}, timeoutMs = 120000, abort = () => false } = {}) {
  const H = (s) => Buffer.from(s.replaceAll(' ', ''), 'hex');
  for (const c of ['78 00 00 00', '78 02 08 00'])  // Go flashing only: the mat is already loaded, so no Load prompt
    log(c, hx(await session.job(H(c))));
  log('phase', 'WAITING: press the flashing Go button on the machine');
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (abort()) throw new Error('cancelled before the cut started');
    const s = await readStatus(session);
    if (s.s60[2] & 0x10) {
      log('button event', { s60: hx(s.s60), s73: hx(s.s73) });
      log('71 0f', hx(await session.job(H('71 0f'))));
      for (const c of ['78 02 04 00', '68 ff', '78 01 01 00']) log(c, hx(await session.job(H(c))));
      return s;
    }
    await sleep(120);
  }
  throw new Error('timed out waiting for the Go button');
}

/** Restore the button lights the way Design Space leaves them at the end of a job (78 02 00 00 clears Pause/Go, 68 ff, 78 46 00 f0). No motion. */
export async function restoreLights(session, log = () => {}) {
  for (const c of ['78 02 00 00', '68 ff', '78 46 00 f0']) { try { log(c, hx(await session.job(Buffer.from(c.replaceAll(' ', ''), 'hex')))); } catch (e) { log('lights', e.message); } }
}

/** Wait until the 60 status reports not-busy (Design Space sends 30 only once status returns to idle). */
export async function settle(session, { log = () => {}, timeoutMs = 30000, label = '' } = {}) {
  const t0 = Date.now();
  for (;;) {
    const s = await readStatus(session);
    if (!s.busy) { log('settled' + label, hx(s.s60)); return s; }
    if (Date.now() - t0 > timeoutMs) throw new Error('machine stayed busy' + label);
    await sleep(100);
  }
}

export async function runJob(session, verts, opts = {}) {
  try { return await runJobInner(session, verts, opts); }
  catch (e) {
    try { const s = await readStatus(session); (opts.log ?? (() => {}))('status at failure', { s60: hx(s.s60), s73: hx(s.s73) }); } catch (e2) { (opts.log ?? (() => {}))('status at failure', 'unreadable: ' + e2.message); }
    throw e;
  }
  finally { if (session.armed) await restoreLights(session, opts.log); }
}

async function runJobInner(session, verts, { material = 'vinyl', dry = false, log = () => {}, bounds, requireGo = true, acceptPressureAck = false, abort = () => false, unloadWaitMs = 120000 } = {}) {
  const { recs, approach } = planJob(verts, bounds);
  const mat = materialFor(material);
  log('material', mat.label);
  let st = await readStatus(session);
  for (let i = 0; i < 80 && st.busy; i++) { if (i === 0) log('phase', 'machine busy, waiting up to 20 s for idle'); await sleep(250); st = await readStatus(session); }
  log('status', { s60: hx(st.s60), s73: hx(st.s73) });
  if (!st.matLoaded) throw new Error('no mat loaded: press Load/Unload on the machine to load the mat first');
  if (st.busy) throw new Error('machine reports busy');

  const send = async (name, payload, timeoutMs) => { const r = await session.job(payload, { timeoutMs }); log(name, hx(r)); return r; };

  if (requireGo) await awaitGo(session, { log, abort });

  log('phase', 'prelude (machine will make a ~7 s preparation move)');
  await send('b9', Buffer.from([0xb9]));
  await send('f0 08', Buffer.from([0xf0, 0x08]), 30000);
  await send('ea', Buffer.from([0xea]), 15000);

  log('phase', 'setup');
  await send('22', Buffer.from([0x22, 0, 0, 0]));
  await settle(session, { log, label: ' (after prelude)' });
  await send('30', mat.config30);
  const ack31 = await send('31', mat.pressure31);
  if (!ack31.equals(JOB.pressureAck)) {
    log('WARNING', `pressure table ack ${hx(ack31)} differs from Design Space's ${hx(JOB.pressureAck)}`);
    if (!dry && !acceptPressureAck) throw new Error('pressure table was not acknowledged like Design Space; refusing to cut (use --accept-pressure-ack if you have checked the Smart Set dial and blade)');
  }
  await send('37', JOB.cfg37);
  await send('3e', JOB.cfg3e);
  for (const c of JOB.calib) await send('a1', c);
  await send('3f', Buffer.from([0x3f, 0x00]));
  await send('21', Buffer.from([0x21, 0, 0, 0]));
  await send('22', Buffer.from([0x22, 0, 0, 0]));
  if (dry) { log('phase', 'dry run: stopping before approach/path'); return { dry: true, records: recs.length }; }

  await settle(session, { log, label: ' (before approach)' });
  log('phase', 'approach (carriage/mat move to the start of the cut)');
  await send('76', approach, 20000);
  await send('21', Buffer.from([0x21, 0, 0, 0]));

  const frames = encryptPath(session.sessionKey, recs);
  log('phase', `path: ${recs.length} records in ${frames.length} message(s); machine starts cutting when it receives this`);
  for (let i = 0; i < frames.length; i++) {  // Design Space sends the chunks back to back, each acknowledged with 00 43 ..
    const reply = await session.job(Buffer.from([0x43]), { timeoutMs: 8000, frame: frames[i] });
    log(`43 path ${i + 1}/${frames.length}`, hx(reply));
    if (reply[0] !== 0x00 || reply[1] !== 0x43) throw new Error(`path message ${i + 1}/${frames.length} was not acknowledged (${hx(reply)}); stopping before sending the rest`);
  }

  // Follow progress until the machine reports idle again, however long the cut takes: the end-of-job commands must never be sent mid-cut.
  // If the machine is switched off or unplugged, readStatus throws and the job ends with an error.
  let idle = 0, sawBusy = false;
  const t0 = Date.now();
  for (;;) {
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
  // Design Space stays connected while the head returns to the top middle (status busy ~1 s), then flashes Load/Unload (78 46 24 f0)
  log('phase', 'head returning home');
  await sleep(400);
  await settle(session, { log, label: ' (head home)', timeoutMs: 30000 });
  await send('78 46 24 f0', Buffer.from([0x78, 0x46, 0x24, 0xf0]));
  log('phase', 'unload: press the flashing Load/Unload button to release the mat');
  const t1 = Date.now();
  while (Date.now() - t1 < unloadWaitMs) {  // wait for the button press (or the mat leaving), acknowledge it, then the lights are restored by runJob
    await sleep(150);
    const s = await readStatus(session);
    if (s.s60[2] & 0x10) { log('button event', { s60: hx(s.s60) }); log('71 0f', hx(await session.job(Buffer.from([0x71, 0x0f])))); break; }
    if (!s.matLoaded) break;
  }
  return { dry: false, records: recs.length };
}
