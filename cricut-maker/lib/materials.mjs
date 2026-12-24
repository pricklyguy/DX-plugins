// Materials for the Cricut Maker. The Maker has no Smart Set dial: Design Space sends the material's settings in the 0x30 config
// and the 0x31 pressure table at the start of each job. Only materials with a Design Space USB capture are listed; a guessed
// pressure could cut through the mat or not cut at all, so nothing here is interpolated.
import { JOB } from './job.mjs?v=0.5.1';

const H = (s) => Buffer.from(s.replaceAll(' ', ''), 'hex');

export const MATERIALS = {
  // All three Maker captures (2in hexagon, 1in square, 1.5in circle) were made with Regular Vinyl selected (Shawn, 2026-12-20).
  vinyl: { label: 'Regular Vinyl', blade: 'Fine-Point Blade', config30: JOB.config30, pressure31: JOB.pressure31, source: 'hexagon/square/circle captures' },
  // Add more here from new captures, e.g.
  // cardstock: { label: 'Medium Cardstock', blade: 'Fine-Point Blade', config30: H('30 ...'), pressure31: H('31 ...'), source: '<capture file>' },
};
void H;

export function materialFor(key = 'vinyl') {
  const m = MATERIALS[key];
  if (!m) throw new Error(`unknown material "${key}"; available: ${Object.keys(MATERIALS).join(', ')}`);
  return m;
}

/** For the UI: [{ key, label, blade }] */
export const materialList = () => Object.entries(MATERIALS).map(([key, m]) => ({ key, label: m.label, blade: m.blade }));
