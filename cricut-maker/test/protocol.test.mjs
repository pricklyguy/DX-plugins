import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { deriveSessionKey, encryptCommand, decryptFrameBody, checksum8, buildInnerPlaintext, FrameParser,
  framePlain, buildC7, buildCf, serialChunk } from '../lib/protocol.mjs';
import { wrappingKeyFor } from '../lib/keys.mjs';

const V = JSON.parse(fs.readFileSync(new URL('./vectors.json', import.meta.url), 'utf8'));
const K = Buffer.from(V.K, 'hex');
const hex = (s) => Buffer.from(s, 'hex');

test('session key derivation matches every live-hooked session', () => {
  for (const s of V.sessions) {
    const key = deriveSessionKey(K, hex(s.ct));
    assert.equal(key.toString('hex'), s.key);
  }
});

test('c7 response captured in USB trace derives the key the process installed', () => {
  const key = deriveSessionKey(K, hex(V.liveCapture.c7response));
  assert.equal(key.toString('hex'), V.liveCapture.key);
});

test('encrypt reproduces captured host frames byte-for-byte', () => {
  const key = hex(V.liveCapture.key);
  for (const f of V.liveCapture.frames.filter((f) => f.dir === 'host')) {
    const frame = encryptCommand(key, hex(f.payload));
    assert.equal(frame.subarray(0, 2).toString('hex'), '8010');
    assert.equal(frame.subarray(2).toString('hex'), f.cipher, f.payload);
  }
});

test('decrypt validates checksum and unwraps device frames', () => {
  const key = hex(V.liveCapture.key);
  for (const f of V.liveCapture.frames.filter((f) => f.dir === 'device')) {
    const r = decryptFrameBody(key, hex(f.cipher));
    assert.ok(r.ok);
    assert.ok(r.payload.toString('hex').startsWith(f.payloadPrefix));
  }
  const bad = Buffer.from(V.liveCapture.frames[3].cipher, 'hex'); bad[0] ^= 1;
  assert.equal(decryptFrameBody(key, bad).ok, false);
});

test('plaintext block layout and checksum', () => {
  const pt = buildInnerPlaintext(hex('60000000'));
  assert.equal(pt.toString('hex'), '00046000000000000000000000000064');
  assert.equal(pt[15], checksum8(pt, 15));
  assert.equal(buildInnerPlaintext(Buffer.alloc(14)).length, 32); // 2+14=16 -> spills to 32 (need checksum byte)
});

test('frame parser splits plain + encrypted frames across chunk boundaries', () => {
  const p = new FrameParser();
  const a = framePlain(hex('cf010203')), b = Buffer.concat([hex('8010'), Buffer.alloc(16, 7)]);
  const all = Buffer.concat([a, b]);
  const out = [...p.push(all.subarray(0, 3)), ...p.push(all.subarray(3, 9)), ...p.push(all.subarray(9))];
  assert.equal(out.length, 2);
  assert.deepEqual([out[0].encrypted, out[1].encrypted], [false, true]);
  assert.equal(out[1].body.length, 16);
});

test('request builders: c7 X in 2..13, 49 bytes; cf 4 bytes', () => {
  for (let i = 0; i < 50; i++) { const c = buildC7(); assert.equal(c.length, 49); assert.equal(c[0], 0xc7); assert.ok(c[1] >= 2 && c[1] <= 13); }
  assert.equal(buildCf().length, 4);
});

test('serial register parsing reproduces the USB serial', () => {
  const regs = ['a00051 00343051 00343051', 'a00052 00323530 00323530', 'a00053 00314931 00314931', 'a00054 00323332 00323332'];
  const s = regs.map((r) => serialChunk(hex(r.replaceAll(' ', '')))).join('');
  assert.equal(s, V.serial);
});

test('wrapping key lookup', () => {
  assert.equal(wrappingKeyFor(V.serial).toString('hex'), V.K);
  assert.equal(wrappingKeyFor('ANY-OTHER-MAKER').toString('hex'), V.K); // the key is not per-device
  assert.throws(() => wrappingKeyFor(V.serial, 'abcd'), /64 hex/);
});
