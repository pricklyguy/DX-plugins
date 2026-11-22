// Cricut Maker wire protocol: framing, checksum, AES-256-ECB wrapping, c7 handshake key derivation.
// Pure functions only (no I/O). Crypto is node:crypto's stock aes-256-ecb; nothing custom.
// Source of truth for the byte layouts: cricut_protocol_report.md (reverse-engineered from the owner's own device).
import { createDecipheriv, createCipheriv, randomBytes } from 'node:crypto';

export const BLOCK = 16;

/** 8-bit additive checksum of buf[0..n). */
export function checksum8(buf, n = buf.length) {
  let s = 0;
  for (let i = 0; i < n; i++) s = (s + buf[i]) & 0xff;
  return s;
}

/** Plain frame: 2-byte big-endian length + payload. */
export function framePlain(payload) {
  const out = Buffer.alloc(2 + payload.length);
  out.writeUInt16BE(payload.length, 0);
  Buffer.from(payload).copy(out, 2);
  return out;
}

/** Encrypted frame header: top bit of the 2-byte length set. */
export function frameEncrypted(ciphertext) {
  const out = Buffer.alloc(2 + ciphertext.length);
  out.writeUInt16BE(0x8000 | ciphertext.length, 0);
  ciphertext.copy(out, 2);
  return out;
}

/**
 * Build the AES plaintext for a short command: [len16 BE][payload], zero padded to a multiple of 16
 * with at least one spare byte, last byte = additive checksum of everything before it.
 */
export function buildInnerPlaintext(payload) {
  const n = 2 + payload.length;
  const padded = (Math.floor(n / BLOCK) + 1) * BLOCK; // "round down to 16, then +16" per encrypt_command_bytes
  const pt = Buffer.alloc(padded);
  pt.writeUInt16BE(payload.length, 0);
  Buffer.from(payload).copy(pt, 2);
  pt[padded - 1] = checksum8(pt, padded - 1);
  return pt;
}

export function aesEcbEncrypt(key, pt) {
  const c = createCipheriv('aes-256-ecb', key, null);
  c.setAutoPadding(false);
  return Buffer.concat([c.update(pt), c.final()]);
}

export function aesEcbDecrypt(key, ct) {
  const d = createDecipheriv('aes-256-ecb', key, null);
  d.setAutoPadding(false);
  return Buffer.concat([d.update(ct), d.final()]);
}

/** Full outbound encrypted frame (header + ciphertext) for a short command payload. */
export function encryptCommand(sessionKey, payload) {
  return frameEncrypted(aesEcbEncrypt(sessionKey, buildInnerPlaintext(payload)));
}

/**
 * Decrypt an encrypted frame body. Verifies the checksum over the whole plaintext.
 * Returns { ok, plaintext, payload }. payload = inner [len16][payload] unwrapped (short-message convention);
 * for bulk messages (opcode-first) callers should use `plaintext` directly.
 */
export function decryptFrameBody(sessionKey, ct) {
  if (ct.length === 0 || ct.length % BLOCK) return { ok: false, plaintext: null, payload: null };
  const plaintext = aesEcbDecrypt(sessionKey, ct);
  const ok = plaintext[plaintext.length - 1] === checksum8(plaintext, plaintext.length - 1);
  let payload = null;
  if (ok) {
    // read_response swaps bytes 0 and 1 when the first byte is non-zero: device replies arrive as <len_lo><len_hi> (e.g. 09 00).
    const len = plaintext[0] !== 0 ? (plaintext[1] << 8) | plaintext[0] : plaintext.readUInt16BE(0);
    if (len <= plaintext.length - 3) payload = plaintext.subarray(2, 2 + len);
  }
  return { ok, plaintext, payload };
}

// ---- handshake -------------------------------------------------------------------------------------------------

/** `cf` + 3 random bytes -> device answers with 16 bytes. Purpose not fully understood; Design Space always sends it first. */
export function buildCf(rand = randomBytes(3)) {
  return Buffer.concat([Buffer.from([0xcf]), rand]);
}

/** c7 request: opcode, X in 2..13, then 47 random bytes (49-byte payload). */
export function buildC7(rand = randomBytes(48)) {
  const x = (rand[0] % 12) + 2;
  return Buffer.concat([Buffer.from([0xc7, x]), rand.subarray(1, 48)]);
}

/**
 * session_key = AES256_ECB_decrypt(K, c7ResponseBody(48 bytes))[pt[0] : pt[0]+32]
 * c7ResponseBody is the device's raw (unencrypted-frame) 48-byte answer to the c7 request.
 * K is the 32-byte "wrapping key" (see lib/keys.mjs).
 */
export function deriveSessionKey(K, c7ResponseBody) {
  if (K.length !== 32) throw new Error('K must be 32 bytes');
  if (c7ResponseBody.length !== 48) throw new Error('c7 response must be 48 bytes');
  const pt = aesEcbDecrypt(K, c7ResponseBody);
  const off = pt[0];
  if (off + 32 > pt.length) throw new Error(`derived offset ${off} out of range (wrong K for this device?)`);
  return pt.subarray(off, off + 32);
}

/** a0 00 51..54 register read response -> 3 ASCII chars (stored reversed in the low 3 bytes of the word). */
export function serialChunk(resp) {
  // resp: a0 00 RR | 00 b2 b1 b0 | (same word repeated); chars are b0 b1 b2 (low byte first)
  return String.fromCharCode(resp[6], resp[5], resp[4]);
}

// ---- stream parser ---------------------------------------------------------------------------------------------

/** Incremental frame splitter for the serial byte stream. Emits { encrypted, body }. */
export class FrameParser {
  constructor() { this.buf = Buffer.alloc(0); }
  push(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    const frames = [];
    while (this.buf.length >= 2) {
      const hdr = this.buf.readUInt16BE(0);
      const len = hdr & 0x7fff;
      if (this.buf.length < 2 + len) break;
      frames.push({ encrypted: !!(hdr & 0x8000), body: Buffer.from(this.buf.subarray(2, 2 + len)) });
      this.buf = this.buf.subarray(2 + len);
    }
    return frames;
  }
}
