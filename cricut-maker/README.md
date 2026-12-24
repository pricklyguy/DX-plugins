# Cricut Maker (direct USB) — DemonX plugin

Cuts shapes from the open design on a Cricut Maker (USB 20D3:0015) without Design Space.
**There is no software stop once a cut starts.** Keep a hand by the machine's Pause button or power switch.

## Cutting (v0.5.2)
The plugin window walks through six steps: check the machine, pick the material and mat, check the preview, load the mat, cut, unload.

- **What gets cut:** the selected shapes, or everything on visible cut layers if nothing is selected. Shapes must be closed. Holes are cut
  before the outline around them, and the preview numbers show the cut order.
- **Material:** Regular Vinyl only, because it is the only one captured from Design Space. Others go in `lib/materials.mjs` once captured.
- **Mat:** 12 x 24 in (default) or 12 x 12 in, with a 0.25 in margin.
- **Position:** on a Vinyl mat page (top-left datum), shapes cut exactly where they are drawn; keep them inside the 0.25 in margin.
  On a bottom-left page, the page's top-left corner sits 0.25 in inside the mat's top-left corner.
- **Mirror:** flips the whole layout for iron-on.
- **Limit:** 2000 path records per job.

**Not yet verified on a machine:** several outlines or holes in one job, and paths over 269 records. Supervise the first ones, using scrap.

**Cut length:** there is no time limit. The plugin waits until the machine reports it is finished (versions before 0.5.2 gave up after 4 minutes).

## Files

- `lib/protocol.mjs` framing, 8-bit checksum, AES-256-ECB (node:crypto), c7 session-key derivation
- `lib/session.mjs` handshake + request/response; blocks every motion command until a cut is armed
- `lib/keys.mjs` wrapping key K. The same key works on two different Makers, so it is not per-device
- `lib/materials.mjs` material settings captured from Design Space
- `test/` offline validation against captured vectors + simulated cutter: `npm test`
- `tools/probe.mjs` standalone live probe: `npm i && node tools/probe.mjs` (close Design Space first)

Session key: `AES256_ECB_decrypt(K, <device's raw 48-byte c7 reply>)[pt[0] : pt[0]+32]`.
Encrypted frames: `0x8000|len` header, ciphertext = ECB(`[len16][payload]` zero-padded, last byte = sum8 of the rest);
device replies carry the inner length byte-swapped (`09 00`).

Install: copy this folder (or a zip with `plugin.json` at top) into DemonX's plugins folder, `npm install` for none at runtime
(DemonX supplies `serialport`).

# History
The notes below describe older versions; limits listed there may no longer apply.

## First connection (2026-11-22)
Proven live on a Maker (serial Q040521I1232) both via `tools/probe.mjs` and inside DemonX Design (Settings > Plugins, zip install):
full plaintext handshake, c7 key unwrap, authenticated encrypted reads (`60`, `73`, `a0 00 d0/d4`). Read-only only.
Finding: the c7 reply only unwraps under K if registers `a0 00 a3/9b/11/65/66` were read first (as Design Space does).
Not mapped / not implemented: any motion, cut, or write opcode.

## v0.2.0 - cutting (2026-11-22)
Cut workflow in the plugin window: pick one closed single-outline shape (select it, or keep one on a cut layer), preview it on the mat,
tick the safety checklist, press **Start cut**, then press the machine's flashing **Go** button. Mat position = design position + 0.25 in
(verified with calipers: 6.38 mm). Limits: one closed outline without holes, up to 50 path points in v0.2 (a few straight-edged corners; curves/circles
are refused), inside a 12 x 12 in area. There is NO software stop once the path is sent: use the machine's Pause button or power switch.
Command-line equivalents: `node tools/cut.mjs --plan|--dry|--go --square 1`.

Updating from 0.3.2 or older: if you see a `session.arm is not a function` error, restart DemonX. Newer versions put the version number on every
import in `server.mjs` and `lib/` (`?v=0.5.2`) so updated modules load fresh. Change all of them with each release; `npm test` checks this.

## v0.3.0 - circles and curves (2026-11-22)
Decoded from a Design Space 1.5 in circle capture (`test/circle-vectors.json`): a long path is split into messages of up to 56 records
(`43 02` first, `43 00` continuations), sent back to back, each acknowledged by the machine (`00 43 ..`). Smooth curve points are sent as plain points
(~0.25-0.5 mm apart in Design Space); only real corners (turn > 12 deg) get the 0.4 mm blade-swivel arcs. Dense polylines from DemonX are thinned to a
0.01 mm chord tolerance, and the overcut past the start is 1.05 mm along the curve (0.8 mm along the first edge for corner starts).
Limit: one closed outline, no holes, at most 400 path records (only a 269-record circle is verified on the machine so far; the first
long cut should be supervised). `node tools/cut.mjs --plan|--dry|--go --circle 1.5`.

**Verified on the machine (2026-11-22, v0.3.2):** a 1.5 in circle (Design Space capture replay) and a mixed outline of straight edges, 90 degree corners and a circular arc
(79 outline points -> 117 path records in 3 messages) cut cleanly from the plugin; after the cut the head returns to the top middle, Load/Unload flashes,
and pressing it releases the mat. Still unsupported: holes, several shapes in one job, paths over 400 records.
