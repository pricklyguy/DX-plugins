// Runs a whole cut against a simulated machine on a fake clock, so long cuts take no real time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runJob } from '../lib/runner.mjs';
import { JOB } from '../lib/job.mjs';

const square = [[1, 1], [2, 1], [2, 2], [1, 2]];

/** A machine that stays busy for cutMs once it has the path. offAtMs: it is switched off that long into the cut. */
function fakeMachine(clock, { cutMs, offAtMs = Infinity }) {
  const m = { sessionKey: Buffer.alloc(32, 7), armed: true, sent: [], cutStart: null };
  const cutting = () => m.cutStart !== null && clock.now - m.cutStart < cutMs;
  const checkPower = () => { if (m.cutStart !== null && clock.now - m.cutStart >= offAtMs) throw new Error('no reply from the machine'); };
  m.secure = async (p) => { checkPower(); return { payload: p[0] === 0x60 ? Buffer.from([0, cutting() ? 2 : 0, m.cutStart !== null && !cutting() ? 0x11 : 0x01, 0]) : Buffer.from([0x73, 0]) }; };
  m.job = async (p, { frame } = {}) => {
    checkPower();
    if (frame) m.cutStart = clock.now;
    m.sent.push({ hex: p.toString('hex'), path: !!frame, duringCut: !frame && cutting() });
    return p[0] === 0x31 ? JOB.pressureAck : Buffer.from([0x00, p[0]]);
  };
  return m;
}

async function withFakeClock(fn) {
  const real = { setTimeout: globalThis.setTimeout, now: Date.now };
  const clock = { now: 1_000_000 };
  Date.now = () => clock.now;
  globalThis.setTimeout = (cb, ms = 0) => setImmediate(() => { clock.now += ms; cb(); });
  try { return await fn(clock); } finally { globalThis.setTimeout = real.setTimeout; Date.now = real.now; }
}

const footer = (m) => m.sent.filter((s) => s.hex === JOB.footer43.toString('hex'));

for (const minutes of [1, 5, 45]) test(`a ${minutes} minute cut is followed to its end before the end-of-job commands`, () => withFakeClock(async (clock) => {
  const m = fakeMachine(clock, { cutMs: minutes * 60000 });
  await runJob(m, square, { requireGo: false });
  assert.deepEqual(m.sent.filter((s) => s.duringCut), []);
  assert.equal(footer(m).length, 1);
  assert.ok(clock.now - m.cutStart >= minutes * 60000);
}));

test('a machine switched off mid-cut is reported as an error, not as a finished cut', () => withFakeClock(async (clock) => {
  const m = fakeMachine(clock, { cutMs: 20 * 60000, offAtMs: 6 * 60000 });
  await assert.rejects(runJob(m, square, { requireGo: false }), /no reply/);
  assert.equal(footer(m).length, 0);
}));
