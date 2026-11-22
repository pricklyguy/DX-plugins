// Drives CricutSession against a simulated cutter (no hardware): proves ordering, key derivation and the read-only guard.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { randomBytes } from 'node:crypto';
import { CricutSession, isReadOnly } from '../lib/session.mjs';
import { FrameParser, framePlain, encryptCommand, decryptFrameBody, aesEcbEncrypt } from '../lib/protocol.mjs';
import { KNOWN_WRAPPING_KEYS } from '../lib/keys.mjs';

const SERIAL = 'Q040521I1232';
const K = Buffer.from(KNOWN_WRAPPING_KEYS[SERIAL], 'hex');

function fakeCutter() {
  const t = new EventEmitter(), parser = new FrameParser();
  t.sent = []; let key = null;
  const reply = (b) => setImmediate(() => t.emit('data', framePlain(b)));
  t.write = (buf, cb) => {
    for (const f of parser.push(buf)) {
      if (f.encrypted) {
        const r = decryptFrameBody(key, f.body); t.sent.push(['enc', r.payload.toString('hex')]);
        const out = Buffer.concat([r.payload]); // echo: status reply = same opcode + 8 zero bytes
        const inner = Buffer.concat([out, Buffer.alloc(8)]);
        const resp = encryptCommand(key, inner); setImmediate(() => t.emit('data', resp));
        continue;
      }
      const p = f.body; t.sent.push(['plain', p.toString('hex')]);
      if (p[0] === 0xcf) reply(randomBytes(16));
      else if (p[0] === 0xa0) { const chunk = SERIAL.slice((p[2] - 0x51) * 3, (p[2] - 0x51) * 3 + 3); const w = Buffer.from([0, ...Buffer.from(chunk).reverse()]); reply(Buffer.concat([p, w, w])); }
      else if (p[0] === 0xc7) {
        // device side: pick a session key, wrap it so AES-ECB-decrypt(K, resp)[pt[0]:+32] yields it
        key = randomBytes(32); const pt = Buffer.concat([Buffer.from([1]), key, randomBytes(15)]);
        const c = aesEcbEncrypt(K, pt); reply(c);
      } else reply(Buffer.concat([p, Buffer.alloc(4)]));
    }
    cb?.();
  };
  return t;
}

test('handshake against simulated cutter derives key and completes an encrypted read', async () => {
  const t = fakeCutter(); const s = new CricutSession(t, { timeoutMs: 500 });
  const r = await s.handshake();
  assert.equal(r.serial, SERIAL);
  assert.equal(s.sessionKey.length, 32);
  assert.equal(t.sent.at(-1)[0], 'enc');
  const x = await s.secure(Buffer.from([0x73]));
  assert.equal(x.payload[0], 0x73);
});

test('read-only guard refuses writes, motion and config', () => {
  for (const bad of ['a1005d00002710', 'a0005d00', '57014302', '31', '37', '3e', '76', '30', '3d00', '21', '22', '43']) {
    assert.equal(isReadOnly(Buffer.from(bad, 'hex')), false, bad);
  }
  for (const ok of ['60000000', '73', 'a00051', '0a', 'a4']) assert.equal(isReadOnly(Buffer.from(ok, 'hex')), true, ok);
});

test('session refuses to send a non-read-only command', async () => {
  const s = new CricutSession(fakeCutter(), { timeoutMs: 200 });
  await assert.rejects(s.plain(Buffer.from('a1005d', 'hex')), /refusing/);
  s.sessionKey = randomBytes(32);
  await assert.rejects(s.secure(Buffer.from('57014302', 'hex')), /refusing/);
});
