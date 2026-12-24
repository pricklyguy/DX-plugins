// The fonts installed on this computer, through the browser's Local Font Access feature, which asks the person first.
import { parse } from '../vendor/opentype.mjs';

/** Why this window cannot list the computer's fonts, or null. */
export function fontsProblem() {
  if (typeof window.queryLocalFonts === 'function' && window.isSecureContext) return null;
  return 'Fonts can be listed in the DemonX Design app, or in Chrome or Edge on the computer that runs it.';
}

/** Whether the list can be read without asking again. */
export async function fontsAllowed() {
  if (fontsProblem()) return false;
  try { return (await navigator.permissions.query({ name: 'local-fonts' })).state === 'granted'; } catch { return false; }
}

/** The fonts by family: a sorted Map of family name to its styles. */
export async function listFonts() {
  let list;
  try { list = await window.queryLocalFonts(); } catch (error) { throw new Error(error.name === 'NotAllowedError' ? 'Access to the fonts was not allowed.' : `The fonts could not be listed: ${error.message}`); }
  const families = new Map();
  for (const face of list) {
    const faces = families.get(face.family) ?? [];
    if (!faces.some((other) => other.style === face.style)) faces.push(face);
    families.set(face.family, faces);
  }
  if (!families.size) throw new Error('No fonts were found, or access to them was not allowed.');
  return new Map([...families].sort(([a], [b]) => a.localeCompare(b)));
}

export async function readFont(face) {
  const file = await (await face.blob()).arrayBuffer();
  try { return parse(file); } catch { throw new Error(`${face.family} could not be read. Pick another font.`); }
}
