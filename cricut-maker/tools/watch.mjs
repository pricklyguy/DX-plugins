// READ-ONLY status watcher. Handshakes, then polls 0x60 and 0x73 and prints every change with a timestamp.
// Use it to learn which status bits mean what: press Load/Unload, Go, open the lid... and see what changes.
//   node tools/watch.mjs [seconds=60]
import { openCutter, CricutSession } from '../lib/session.mjs';

const secs = Number(process.argv[2] || 60);
const sp = await import('serialport');
const { port } = await openCutter(sp);
const s = new CricutSession(port, { timeoutMs: 20000 });
const t0 = Date.now();
const stamp = () => ((Date.now() - t0) / 1000).toFixed(1).padStart(5);
try {
  await s.handshake();
  console.log('connected; watching for', secs, 's. Press buttons on the machine now.');
  let last60 = '', last73 = '';
  while (Date.now() - t0 < secs * 1000) {
    const tq = Date.now(); const a = (await s.secure(Buffer.from([0x60, 0, 0, 0]))).payload.toString('hex');
    const b = (await s.secure(Buffer.from([0x73]))).payload.toString('hex');
    if (Date.now() - tq > 1500) console.log(stamp(), '(device took', Date.now() - tq, 'ms to answer)'); if (a !== last60) { console.log(stamp(), '60 ->', a); last60 = a; }
    if (b !== last73) { console.log(stamp(), '73 ->', b); last73 = b; }
    await new Promise((r) => setTimeout(r, 150));
  }
} catch (e) { console.error(stamp(), 'FAILED:', e.message); process.exitCode = 1; }
finally { await new Promise((r) => port.close(() => r())); }
