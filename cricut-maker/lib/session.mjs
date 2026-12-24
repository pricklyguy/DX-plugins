// Request/response session over any byte transport (a serialport instance, or a fake in tests).
// Strictly one command in flight at a time, as Design Space does. READ-ONLY by construction: see isReadOnly().
import { FrameParser, framePlain, encryptCommand, decryptFrameBody, buildCf, buildC7, deriveSessionKey, serialChunk } from './protocol.mjs?v=0.5.1';
import { wrappingKeyFor } from './keys.mjs?v=0.5.1';
import { JOB_OPS } from './job.mjs?v=0.5.1';

export const VID = 0x20d3, PID = 0x0015;

/** Opcodes this plugin is willing to send. Anything that could move hardware or write config is NOT here. */
const READ_ONLY_OPS = new Set([0x60, 0x73, 0x03, 0x0a, 0xa4, 0x77, 0x12, 0xb9, 0x65, 0x66, 0xcf]);
export function isReadOnly(payload) {
  if (!payload.length) return false;
  const op = payload[0];
  if (op === 0xa0) return payload.length === 3 && payload[1] === 0x00; // register READ (a1 is the write; never allowed)
  return READ_ONLY_OPS.has(op);
}

export class CricutSession {
  /** @param transport {write(buf, cb), on('data'), on('error'), on('close')} */
  constructor(transport, { log = () => {}, timeoutMs = 2000 } = {}) {
    this.t = transport; this.log = log; this.timeoutMs = timeoutMs;
    this.parser = new FrameParser();
    this.queue = []; this.waiter = null;
    this.sessionKey = null; this.serial = null; this.closed = false;
    transport.on('data', (chunk) => { for (const f of this.parser.push(chunk)) this._deliver(f); });
    transport.on('close', () => { this.closed = true; this._fail(new Error('port closed')); });
    transport.on('error', (e) => this._fail(e));
  }
  _deliver(f) { if (this.waiter) { const w = this.waiter; this.waiter = null; clearTimeout(w.timer); w.resolve(f); } else this.queue.push(f); }
  _fail(err) { if (this.waiter) { const w = this.waiter; this.waiter = null; clearTimeout(w.timer); w.reject(err); } }
  _next(timeoutMs = this.timeoutMs) {
    if (this.queue.length) return Promise.resolve(this.queue.shift());
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiter = null; reject(new Error('timeout waiting for device reply')); }, timeoutMs);
      this.waiter = { resolve, reject, timer };
    });
  }
  _write(buf) { return new Promise((res, rej) => this.t.write(buf, (e) => (e ? rej(e) : res()))); }

  async _rawExchange(frameBytes, timeoutMs) {
    this.queue.length = 0; // drop stale unsolicited frames
    await this._write(frameBytes);
    return this._next(timeoutMs);
  }

  /** Plaintext command (pre-handshake). Returns the reply payload Buffer. */
  async plain(payload) {
    if (!isReadOnly(payload) && payload[0] !== 0xc7) throw new Error(`refusing non-read-only opcode 0x${payload[0]?.toString(16)}`);
    const f = await this._rawExchange(framePlain(payload));
    if (f.encrypted) throw new Error('unexpected encrypted reply to plaintext command');
    return f.body;
  }

  /** Authenticated encrypted command. Returns { payload, plaintext }. Throws on checksum failure. */
  async secure(payload) {
    if (!this.sessionKey) throw new Error('no session key: run handshake() first');
    if (!isReadOnly(payload)) throw new Error(`refusing non-read-only opcode 0x${payload[0]?.toString(16)}`);
    const f = await this._rawExchange(encryptCommand(this.sessionKey, payload));
    if (!f.encrypted) throw new Error(`device replied in plaintext: ${f.body.toString('hex')}`);
    const r = decryptFrameBody(this.sessionKey, f.body);
    if (!r.ok) throw new Error('reply failed checksum (wrong session key?)');
    return r;
  }

  /**
   * MOTION-CAPABLE commands (job setup, approach, path, footer). Locked unless armed, and limited to JOB_OPS.
   * `frame` may be a prebuilt encrypted frame (path message) instead of a payload.
   */
  arm(phrase) { if (phrase !== 'I-AM-AT-THE-MACHINE') throw new Error('not armed'); this.armed = true; }
  disarm() { this.armed = false; }
  async job(payload, { timeoutMs = 5000, frame } = {}) {
    if (!this.armed) throw new Error('motion commands are locked: session not armed');
    if (!this.sessionKey) throw new Error('no session key');
    if (!JOB_OPS.has(payload[0])) throw new Error(`opcode 0x${payload[0].toString(16)} is not an allowed job command`);
    const f = await this._rawExchange(frame ?? encryptCommand(this.sessionKey, payload), timeoutMs);
    if (!f.encrypted) throw new Error(`device replied in PLAINTEXT (len ${f.body.length}, ${f.body.toString('hex') || 'empty'}) to opcode 0x${payload[0].toString(16)} - the secure session may have been reset`);
    const r = decryptFrameBody(this.sessionKey, f.body);
    if (!r.ok) throw new Error('reply failed checksum');
    return r.payload;
  }

  async readSerial() {
    let s = '';
    for (const reg of [0x51, 0x52, 0x53, 0x54]) s += serialChunk(await this.plain(Buffer.from([0xa0, 0x00, reg])));
    return (this.serial = s);
  }

  /**
   * Handshake in Design Space's order (read-only commands only), then c7 -> derive key -> one encrypted 0x60 poll.
   * opts.wrappingKeyHex overrides the built-in K for this serial.
   */
  async handshake({ wrappingKeyHex, steps = [] } = {}) {
    const note = (k, v) => { steps.push({ step: k, ...v }); this.log(k, v); };
    const cf = await this.plain(buildCf());
    note('cf', { reply: cf.toString('hex') });
    for (const op of [[0x12, 0, 0, 0], [0x77], [0x03], [0x60, 0, 0, 0]]) note(`op ${op[0].toString(16)}`, { reply: (await this.plain(Buffer.from(op))).toString('hex') });
    note('serial', { serial: await this.readSerial() });
    for (const op of [[0xb9], [0xa0, 0, 0xa3], [0xa0, 0, 0x9b], [0xa0, 0, 0x11], [0x0a], [0xa4], [0x60, 0, 0, 0], [0xa0, 0, 0x65], [0xa0, 0, 0x66]]) note(`op ${Buffer.from(op).toString('hex')}`, { reply: (await this.plain(Buffer.from(op))).toString('hex') });

    const K = wrappingKeyFor(this.serial, wrappingKeyHex);
    // Design Space retries c7 until the device answers sanely (its first tries in the circle capture gave junk offsets 46 and 90, the third worked)
    let resp = null;
    for (let attempt = 1; attempt <= 6; attempt++) {
      resp = await this.plain(buildC7());
      if (resp.length !== 48) throw new Error(`c7 reply is ${resp.length} bytes, expected 48`);
      note('c7', { attempt, reply: resp.toString('hex') });
      try { this.sessionKey = deriveSessionKey(K, resp); break; }
      catch (e) { if (attempt === 6) throw e; note('c7 retry', { why: e.message }); await new Promise((r) => setTimeout(r, 300)); }
    }
    const poll = await this.secure(Buffer.from([0x60, 0, 0, 0])); // proves the key: reply must decrypt with a valid checksum
    note('secure 60', { payload: poll.payload.toString('hex') });
    return { serial: this.serial, status60: poll.payload };
  }
}

/** Find and open the cutter (CDC-ACM, 20D3:0015) with the given serialport module. */
export async function openCutter(serialportModule, pathOverride) {
  const SerialPort = serialportModule.SerialPort ?? serialportModule.default?.SerialPort ?? serialportModule;
  let path = pathOverride;
  if (!path) {
    const ports = await SerialPort.list();
    const hit = ports.find((p) => p.vendorId?.toLowerCase() === VID.toString(16) && p.productId?.toLowerCase() === PID.toString(16).padStart(4, '0'));
    if (!hit) throw new Error(`no Cricut found (looking for USB ${VID.toString(16)}:${PID.toString(16).padStart(4, '0')}); ports: ${ports.map((p) => p.path).join(', ') || 'none'}`);
    path = hit.path;
  }
  const port = new SerialPort({ path, baudRate: 115200, autoOpen: false });
  await new Promise((res, rej) => port.open((e) => {
    if (!e) return res();
    if (/EACCES|permission denied/i.test(e.message) && process.platform === 'linux')
      return rej(new Error(`found the Cricut at ${path} but this user may not open it (${e.message}). Add a udev rule, e.g. /etc/udev/rules.d/70-cricut.rules: SUBSYSTEM=="tty", ATTRS{idVendor}=="20d3", MODE="0660", GROUP="plugdev", TAG+="uaccess" , then replug the machine.`));
    rej(e);
  }));
  return { port, path };
}
