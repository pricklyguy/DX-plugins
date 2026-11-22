// Per-device wrapping key K (32 bytes). Static across sessions/ports for a given unit (3 live confirmations).
// K = fixed base with 5 bytes patched from the unit's USB serial; the exact patch rule is NOT known (unconfirmed), so K can't
// yet be computed for an unseen device. Known values are captured live from the owner's own cutter via the Frida hook.
export const KNOWN_WRAPPING_KEYS = {
  // serial -> K (hex)
  Q040521I1232: '184086c9cbb2e51e002c878a8b0538d9aa603694dbc3dd83551621e2ad37cd4c',
};

export function wrappingKeyFor(serial, override) {
  const hex = override || KNOWN_WRAPPING_KEYS[serial];
  if (!hex) throw new Error(`No wrapping key known for serial ${serial}. Capture it with the Frida hook (aes_decrypt_enter, 48-byte call) and pass it explicitly.`);
  const k = Buffer.from(hex, 'hex');
  if (k.length !== 32) throw new Error('wrapping key must be 64 hex chars');
  return k;
}
