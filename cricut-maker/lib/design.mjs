// DemonX design message -> one closed polygon in MAT inches. Pure; no I/O.
// DemonX sends millimetres; toMat() below places them on the mat, whose Y grows downward.
export const MAT_MARGIN_IN = 0.25;
const MM = 1 / 25.4;

/** Pick the shape to cut: selected shapes if any are selected, otherwise every visible output 'cut' shape. Must be exactly one. */
export function pickShape(design) {
  if (!design || !Array.isArray(design.shapes)) throw new Error('no design received from DemonX');
  const layers = new Map((design.layers ?? []).map((l) => [l.name, l]));
  const usable = (s) => { const l = layers.get(s.layer); return !l || (l.visible !== false && l.output !== false && (l.mode ?? 'cut') === 'cut'); };
  const sel = new Set(design.selection ?? []);
  let list = design.shapes.filter(usable);
  if (sel.size) list = list.filter((s) => sel.has(s.id));
  if (list.length === 0) throw new Error('nothing to cut: no visible cut-layer shape (select one shape, or put exactly one on a cut layer)');
  if (list.length > 1) throw new Error(`${list.length} shapes found; this version cuts exactly one. Select a single shape.`);
  const s = list[0];
  if (!s.closed) throw new Error('the shape is not closed');
  if (!Array.isArray(s.rings) || s.rings.length !== 1) throw new Error('the shape has holes or several rings; only a single outline is supported so far');
  return s;
}

/**
 * One design point (mm) -> mat inches.
 * Bottom-left page (the default): Y counts up from the bottom, and the page starts at the 0.25 in margin.
 * Top-left page (the Vinyl mat presets): Y already counts down and the page is the whole mat, so positions are used as they are.
 */
function toMat(design) {
  if (design.yAxis === 'down') return ([x, y]) => [x * MM, y * MM];
  const H = design.page?.height;
  if (!(H > 0)) throw new Error('design page height missing');
  return ([x, y]) => [x * MM + MAT_MARGIN_IN, (H - y) * MM + MAT_MARGIN_IN];
}

/** mm ring -> mat-inch vertices, de-duplicated and with collinear points removed. */
export function designToMatVerts(design, shape, { mirror = false } = {}) {
  let pts = shape.rings[0].map(toMat(design));
  const eq = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-4;
  pts = pts.filter((p, i) => i === 0 || !eq(p, pts[i - 1]));
  if (pts.length > 1 && eq(pts[0], pts[pts.length - 1])) pts.pop();
  let changed = true;
  while (changed && pts.length > 3) { // drop vertices that lie on a straight line between their neighbours
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
      if (Math.abs(cross) < 1e-6 && dot > 0) { pts.splice(i, 1); changed = true; break; }
    }
  }
  if (pts.length < 3) throw new Error('the shape has fewer than 3 corners');
  if (mirror) { const xs = pts.map((p) => p[0]), c = (Math.min(...xs) + Math.max(...xs)) / 2; pts = pts.map(([x, y]) => [2 * c - x, y]); } // iron-on: flip about the design's centre
  return pts;
}

// ---- several shapes and holes (v0.5) -------------------------------------------------------------------------
/** Shapes to cut: the selection if any, else every visible output 'cut'-layer shape. Closed shapes only; all rings (holes included). */
export function pickShapes(design) {
  if (!design || !Array.isArray(design.shapes)) throw new Error('no design received from DemonX');
  const layers = new Map((design.layers ?? []).map((l) => [l.name, l]));
  const usable = (s) => { const l = layers.get(s.layer); return !l || (l.visible !== false && l.output !== false && (l.mode ?? 'cut') === 'cut'); };
  const sel = new Set(design.selection ?? []);
  let list = design.shapes.filter(usable);
  if (sel.size) list = list.filter((s) => sel.has(s.id));
  if (!list.length) throw new Error('nothing to cut: no visible cut-layer shape (select shapes, or put them on a cut layer)');
  for (const s of list) {
    if (!s.closed) throw new Error('a shape is not closed');
    if (!Array.isArray(s.rings) || !s.rings.length) throw new Error('a shape has no outline');
  }
  return list;
}

function cleanRing(pts) {
  const eq = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-4;
  pts = pts.filter((p, i) => i === 0 || !eq(p, pts[i - 1]));
  if (pts.length > 1 && eq(pts[0], pts[pts.length - 1])) pts.pop();
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
      if (Math.abs(cross) < 1e-6 && dot > 0) { pts.splice(i, 1); changed = true; break; }
    }
  }
  if (pts.length < 3) throw new Error('a shape has fewer than 3 corners');
  return pts;
}

/** mm rings -> mat-inch rings for every shape to cut. mirror (iron-on) flips x about the centre of everything together. */
export function designToRings(design, { mirror = false } = {}) {
  const point = toMat(design);
  let rings = pickShapes(design).flatMap((s) => s.rings.map((r) => cleanRing(r.map(point))));
  if (mirror) {
    const xs = rings.flat().map((p) => p[0]), c = (Math.min(...xs) + Math.max(...xs)) / 2;
    rings = rings.map((r) => r.map(([x, y]) => [2 * c - x, y]));
  }
  return rings;
}
