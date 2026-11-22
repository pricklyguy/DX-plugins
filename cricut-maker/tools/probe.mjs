// Standalone read-only probe (no DemonX needed):  node tools/probe.mjs [--list] [--port COM5] [--k <64hex>]
// Close Cricut Design Space (and its CricutDevice.exe helper) first: only one program can own the serial port.
import { openCutter, CricutSession } from '../lib/session.mjs';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const sp = await import('serialport');
if (args.includes('--list')) {
  for (const p of await sp.SerialPort.list()) console.log(p.path, p.vendorId, p.productId, p.serialNumber, p.manufacturer);
  process.exit(0);
}

const { port, path } = await openCutter(sp, opt('--port'));
console.log('opened', path);
const session = new CricutSession(port, { log: (k, v) => console.log(' ', k, JSON.stringify(v)) });
try {
  const r = await session.handshake({ wrappingKeyHex: opt('--k') });
  console.log('\nHANDSHAKE OK. serial =', r.serial, ' encrypted 0x60 status =', r.status60.toString('hex'));
  for (const q of [[0x73], [0xa0, 0x00, 0xd0], [0xa0, 0x00, 0xd4]]) {
    const x = await session.secure(Buffer.from(q));
    console.log('secure', Buffer.from(q).toString('hex'), '->', x.payload.toString('hex'));
  }
} catch (e) { console.error('FAILED:', e.message); process.exitCode = 1; }
finally { await new Promise((res) => port.close(() => res())); }
