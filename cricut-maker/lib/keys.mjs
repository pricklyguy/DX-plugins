// Wrapping key K (32 bytes) used to unwrap the c7 handshake reply into the session key.
// It is NOT per-device: the same K works on the first Maker (Q040521I1232), the Explore Air 2, and a second Maker
// (Q300719I6998, checked live 2026-12-20: c7 unwrapped and the encrypted 0x60 poll passed its checksum).
// An override can still be passed for a unit that ever rejects it.
export const DEFAULT_WRAPPING_KEY = '184086c9cbb2e51e002c878a8b0538d9aa603694dbc3dd83551621e2ad37cd4c';

/** Serials that have completed a secure handshake with DEFAULT_WRAPPING_KEY (documentation only). */
export const CONFIRMED_SERIALS = ['Q040521I1232', 'Q300719I6998'];

export function wrappingKeyFor(serial, override) {
  const k = Buffer.from(override || DEFAULT_WRAPPING_KEY, 'hex');
  if (k.length !== 32) throw new Error('wrapping key must be 64 hex chars');
  return k;
}
