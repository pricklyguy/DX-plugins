# Cricut Maker (direct USB) — DemonX plugin

Drives a Cricut Maker (USB 20D3:0015) without Design Space. **Status: read-only.** No motion/cut commands exist in this
version, and `lib/session.mjs` refuses any opcode outside a read-only allowlist.

- `lib/protocol.mjs` framing, 8-bit checksum, AES-256-ECB (node:crypto), c7 session-key derivation
- `lib/session.mjs` handshake + request/response, read-only guard
- `lib/keys.mjs` per-device wrapping key K (known only for serial Q040521I1232; K's serial-patch rule is **unconfirmed**,
  so a different unit needs its K captured with the Frida hook in the protocol notes)
- `test/` offline validation against captured vectors + simulated cutter: `npm test`
- `tools/probe.mjs` standalone live probe: `npm i && node tools/probe.mjs` (close Design Space first)

Session key: `AES256_ECB_decrypt(K, <device's raw 48-byte c7 reply>)[pt[0] : pt[0]+32]`.
Encrypted frames: `0x8000|len` header, ciphertext = ECB(`[len16][payload]` zero-padded, last byte = sum8 of the rest);
device replies carry the inner length byte-swapped (`09 00`).

Install: copy this folder (or a zip with `plugin.json` at top) into DemonX's plugins folder, `npm install` for none at runtime
(DemonX supplies `serialport`).

## Status (2026-11-22)
Proven live on a Maker (serial Q040521I1232) both via `tools/probe.mjs` and inside DemonX Design (Settings > Plugins, zip install):
full plaintext handshake, c7 key unwrap, authenticated encrypted reads (`60`, `73`, `a0 00 d0/d4`). Read-only only.
Finding: the c7 reply only unwraps under K if registers `a0 00 a3/9b/11/65/66` were read first (as Design Space does).
Not mapped / not implemented: any motion, cut, or write opcode.
