// Supervised cut CLI.   Close Design Space first. Mat must be loaded (Load/Unload button), material on it, blade in clamp B.
//   node tools/cut.mjs --plan  --square 1            offline: print what would be sent, touch nothing
//   node tools/cut.mjs --dry   --square 1            prelude + setup only (a ~7 s preparation move), NO cutting
//   node tools/cut.mjs --go    --square 1            full cut after a 10 s countdown
// Shapes (DESIGN inches from the mat's top-left; the 0.25 in mat margin is added for you):  --square SIZE [--at X,Y]  |  --circle DIAMETER [--at X,Y]  |  --poly "x,y;x,y;..."
// (--at is the top-left of the shape's bounding box; circles start at their top point and cut clockwise as seen on the mat)
// NO abort command is known. Keep a hand on the machine's Pause button / power switch.
import { runJob, planJob } from '../lib/runner.mjs';
import { openCutter, CricutSession } from '../lib/session.mjs';

const a = process.argv.slice(2);
const opt = (n) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : undefined; };
const MARGIN = 0.25;
let verts;
if (opt('--square')) {
  const s = Number(opt('--square')); const [x, y] = (opt('--at') ?? '0,0').split(',').map(Number);
  verts = [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
} else if (opt('--circle')) {
  const dia = Number(opt('--circle')), r = dia / 2; const [x, y] = (opt('--at') ?? '0,0').split(',').map(Number);
  verts = Array.from({ length: 1440 }, (_, k) => { const t = -Math.PI / 2 + (k * 2 * Math.PI) / 1440; return [x + r + r * Math.cos(t), y + r + r * Math.sin(t)]; });
} else if (opt('--poly')) verts = opt('--poly').split(';').map((p) => p.split(',').map(Number));
else { console.error('need --square SIZE, --circle DIAMETER or --poly "x,y;..."'); process.exit(2); }
verts = verts.map(([x, y]) => [x + MARGIN, y + MARGIN]);

const plan = planJob(verts);
console.log('outline points:', verts.length, verts.length <= 12 ? JSON.stringify(verts.map((v) => v.map((n) => +n.toFixed(4)))) : '', '| path records:', plan.recs.length, 'in', plan.messages, 'message(s)', '| approach:', plan.approach.toString('hex'));
if (a.includes('--plan')) process.exit(0);
const dry = a.includes('--dry'); if (!dry && !a.includes('--go')) { console.error('say --dry or --go (or --plan)'); process.exit(2); }

const sp = await import('serialport');
const { port } = await openCutter(sp);
const s = new CricutSession(port, { timeoutMs: 5000 });
try {
  await s.handshake();
  console.log('handshake ok, serial', s.serial);
  if (!dry) { for (let i = 10; i > 0; i--) { console.log(`cutting starts in ${i} s ... (Ctrl+C now to cancel; once cutting starts only the machine's buttons stop it)`); await new Promise((r) => setTimeout(r, 1000)); } }
  s.arm('I-AM-AT-THE-MACHINE');
  const r = await runJob(s, verts, { dry, requireGo: !a.includes('--skip-go'), acceptPressureAck: a.includes('--accept-pressure-ack'), log: (k, v) => console.log(' ', k, typeof v === 'string' ? v : JSON.stringify(v)) });
  console.log('DONE', JSON.stringify(r));
} catch (e) { console.error('FAILED:', e.message); process.exitCode = 1; }
finally { s.disarm(); await new Promise((r) => port.close(() => r())); }
