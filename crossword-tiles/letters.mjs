// The letters and digits on the tiles: the built-in single line letters, or the outlines of a font, at any weight.
import ClipperLib from './vendor/clipper.mjs';

export const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', DIGITS = '0123456789';

/** `line` is the stroke of the single line letters and `grow` is added all around a font's letters, as parts of a letter's height. */
export const WEIGHTS = [
  { id: 'light', name: 'Lighter', grow: -0.012 },
  { id: 'normal', name: 'Normal', line: 0, grow: 0 },
  { id: 'medium', name: 'Medium', line: 0.09, grow: 0.012 },
  { id: 'bold', name: 'Bold', line: 0.15, grow: 0.025 },
  { id: 'heavy', name: 'Extra bold', line: 0.21, grow: 0.04 },
];

// Monoline uppercase letters and digits in a 5 x 7 frame. Each | separates an open stroke.
const GLYPHS = {
  0:'1,0 4,0 5,1 5,6 4,7 1,7 0,6 0,1 1,0', 1:'1,1.5 2.5,0 2.5,7', 2:'0,1 1,0 4,0 5,1 5,2.5 0,7 5,7', 3:'0,0 5,0 2.5,3 4,3 5,4 5,6 4,7 1,7 0,6',
  4:'4,7 4,0 0,5 5,5', 5:'5,0 0,0 0,3 4,3 5,4 5,6 4,7 0,7', 6:'5,1 4,0 1,0 0,1 0,6 1,7 4,7 5,6 5,4 4,3 0,3', 7:'0,0 5,0 2,7',
  8:'1,3.5 0,2.5 0,1 1,0 4,0 5,1 5,2.5 4,3.5 1,3.5 0,4.5 0,6 1,7 4,7 5,6 5,4.5 4,3.5', 9:'5,4 1,4 0,3 0,1 1,0 4,0 5,1 5,6 4,7 1,7 0,6',
  A:'0,7 2.5,0 5,7|1,4 4,4', B:'0,7 0,0 3.5,0 5,1.2 5,2.4 3.5,3.5 0,3.5|3.5,3.5 5,4.6 5,5.8 3.5,7 0,7',
  C:'5,0.8 3.8,0 1.2,0 0,1.2 0,5.8 1.2,7 3.8,7 5,6.2', D:'0,0 3,0 5,2 5,5 3,7 0,7 0,0',
  E:'5,0 0,0 0,7 5,7|0,3.5 4,3.5', F:'0,7 0,0 5,0|0,3.5 4,3.5',
  G:'5,1 4,0 1,0 0,1 0,6 1,7 4,7 5,6 5,3.5 3,3.5', H:'0,0 0,7|5,0 5,7|0,3.5 5,3.5',
  I:'0,0 5,0|2.5,0 2.5,7|0,7 5,7', J:'0,0 5,0 5,5.5 4,7 1,7 0,5.5',
  K:'0,0 0,7|5,0 0,4 5,7', L:'0,0 0,7 5,7', M:'0,7 0,0 2.5,3.5 5,0 5,7',
  N:'0,7 0,0 5,7 5,0', O:'1,0 4,0 5,1 5,6 4,7 1,7 0,6 0,1 1,0',
  P:'0,7 0,0 4,0 5,1 5,2.5 4,3.5 0,3.5', Q:'1,0 4,0 5,1 5,6 4,7 1,7 0,6 0,1 1,0|3,5 5,7',
  R:'0,7 0,0 4,0 5,1 5,2.5 4,3.5 0,3.5|2.5,3.5 5,7', S:'5,0.8 4,0 1,0 0,1 0,2.5 1,3.5 4,3.5 5,4.5 5,6 4,7 1,7 0,6.2',
  T:'0,0 5,0|2.5,0 2.5,7', U:'0,0 0,5.5 1.5,7 3.5,7 5,5.5 5,0',
  V:'0,0 2.5,7 5,0', W:'0,0 1,7 2.5,3.5 4,7 5,0', X:'0,0 5,7|5,0 0,7',
  Y:'0,0 2.5,3.5 5,0|2.5,3.5 2.5,7', Z:'0,0 5,0 0,7 5,7'
};

/** An outline this detailed is more than one path in Design can hold. */
const MAX_RINGS = 12, MAX_POINTS = 1000;
const UNIT = 100000;   // Clipper works in whole numbers
const toInt = (ring) => ring.map(([x, y]) => ({ X: Math.round(x * UNIT), Y: Math.round(y * UNIT) }));
const fromInt = (path) => path.map(({ X, Y }) => [X / UNIT, Y / UNIT]);

/** Clean, grown outlines as groups: each group is one solid part followed by its holes. */
function outlines(paths, grow, open) {
  let source = paths.map(toInt);
  if (!open) source = ClipperLib.Clipper.SimplifyPolygons(source, ClipperLib.PolyFillType.pftNonZero);
  const tree = new ClipperLib.PolyTree();
  const offset = new ClipperLib.ClipperOffset(2, UNIT * 0.0006);
  offset.AddPaths(source, open ? ClipperLib.JoinType.jtRound : ClipperLib.JoinType.jtMiter, open ? ClipperLib.EndType.etOpenRound : ClipperLib.EndType.etClosedPolygon);
  offset.Execute(tree, grow * UNIT);
  const groups = [], clean = (node) => fromInt(ClipperLib.Clipper.CleanPolygon(node.Contour(), UNIT * 0.0006));
  const visit = (node) => {
    const group = [clean(node), ...node.Childs().map(clean)].filter((ring) => ring.length > 2);
    if (group.length) groups.push(group);
    for (const hole of node.Childs()) hole.Childs().forEach(visit);
  };
  tree.Childs().forEach(visit);
  return groups;
}

const boxOf = (glyph) => {
  const points = glyph.flat(2), xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
  return { left: Math.min(...xs), right: Math.max(...xs), low: Math.min(...ys), high: Math.max(...ys) };
};

/** A set of glyphs with the sizes needed to put them on a tile. The baseline is 0 and Y goes up. */
function letterSet(filled, glyphs) {
  const boxes = Object.fromEntries(Object.entries(glyphs).map(([character, glyph]) => [character, boxOf(glyph)]));
  const over = (characters) => {
    const list = [...characters].map((c) => boxes[c]);
    return { low: Math.min(...list.map((b) => b.low)), high: Math.max(...list.map((b) => b.high)), width: Math.max(...list.map((b) => b.right - b.left)) };
  };
  return { filled, glyphs, boxes, letters: over(LETTERS), digits: over(DIGITS), capital: boxes.H };
}

export function lineLetters(weight = 'normal') {
  const line = WEIGHTS.find((w) => w.id === weight)?.line ?? 0, glyphs = {};
  for (const character of LETTERS + DIGITS) {
    const strokes = GLYPHS[character].split('|').map((stroke) => stroke.split(' ').map((pair) => { const [x, y] = pair.split(',').map(Number); return [x / 7, 1 - y / 7]; }));
    glyphs[character] = line ? outlines(strokes, line / 2, true) : [strokes];
  }
  return letterSet(line > 0, glyphs);
}

/** The straight pieces of a font's path, in parts of `size`. */
function flatten(commands, size) {
  const rings = [];
  let ring = [];
  const at = (x, y) => [x / size, -y / size];
  for (const c of commands) {
    if (c.type === 'M') { ring = [at(c.x, c.y)]; rings.push(ring); }
    else if (c.type === 'L') ring.push(at(c.x, c.y));
    else if (c.type === 'Q' || c.type === 'C') {
      const [px, py] = ring[ring.length - 1], [x, y] = at(c.x, c.y), [ax, ay] = at(c.x1, c.y1), [bx, by] = c.type === 'C' ? at(c.x2, c.y2) : [ax, ay];
      const steps = Math.max(2, Math.min(16, Math.ceil(Math.sqrt(Math.hypot(px - 2 * ax + bx, py - 2 * ay + by) + Math.hypot(ax - 2 * bx + x, ay - 2 * by + y)) * 14)));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps, u = 1 - t;
        ring.push(c.type === 'C'
          ? [u ** 3 * px + 3 * u * u * t * ax + 3 * u * t * t * bx + t ** 3 * x, u ** 3 * py + 3 * u * u * t * ay + 3 * u * t * t * by + t ** 3 * y]
          : [u * u * px + 2 * u * t * ax + t * t * x, u * u * py + 2 * u * t * ay + t * t * y]);
      }
    }
  }
  return rings.filter((r) => r.length > 2);
}

/** Letters from a font read by opentype.js. `style` picks the matching look of a variable font. */
export function fontLetters(font, weight = 'normal', style = '') {
  const grow = WEIGHTS.find((w) => w.id === weight)?.grow ?? 0, size = font.unitsPerEm, glyphs = {};
  const named = font.tables.fvar?.instances?.find((instance) => Object.values(instance.name ?? {}).some((name) => String(name).toLowerCase() === style.toLowerCase()));
  const options = named ? { variation: named.coordinates } : {};
  for (const character of LETTERS + DIGITS) {
    const glyph = font.charToGlyph(character);
    const rings = glyph?.index ? flatten(glyph.getPath(0, 0, size, options, font).commands, size) : [];
    if (!rings.length) throw new Error('This font has no plain capital letters and numbers. Pick another one.');
    glyphs[character] = outlines(rings, grow, false);
    if (!glyphs[character].length) throw new Error('This font is too thin to make lighter. Pick another weight.');
    if (glyphs[character].some((group) => group.length > MAX_RINGS || group.some((ring) => ring.length > MAX_POINTS))) throw new Error('This font is too detailed for tiles. Pick a simpler one.');
  }
  return letterSet(true, glyphs);
}

/** Changes made by hand: the size in percent, and how far to move right and up in percent of the tile. */
export const NO_ADJUST = { size: 100, x: 0, y: 0 };
const EDGE = 0.04, VALUE = { right: 0.92, low: 0.08, height: 0.16, space: 0.04 };

/**
 * Where a letter and its point value go, in parts of the tile. Letters line up by their capitals: they share one size and one
 * baseline, in the middle of the tile. Only a letter that would run off the tile or into its point value is made smaller.
 */
function layout({ boxes, letters, digits, capital }, letter, value, adjust) {
  const wide = (character) => boxes[character].right - boxes[character].left;
  const digitScale = Math.min(VALUE.height / (digits.high - digits.low), 0.2 / digits.width), numbers = [];
  let left = VALUE.right;
  if (value !== null) for (const character of [...String(value)].reverse()) {
    left -= wide(character) * digitScale;
    numbers.push({ character, left, base: VALUE.low - digits.low * digitScale, scale: digitScale });
    left -= VALUE.space;
  }
  if (letter === null) return { numbers };
  const valueTop = VALUE.low + (digits.high - digits.low) * digitScale, valueLeft = left;

  const capitalHeight = capital.high - capital.low;
  let scale = Math.min(Math.min(0.55 / capitalHeight, 0.8 / letters.width) * adjust.size / 100, (1 - 2 * EDGE) / letters.width);
  const height = capitalHeight * scale;
  // With a point value the letter sits a little higher, clear of the number.
  const bottom = Math.min(1 - EDGE - height, value === null ? 0.5 - height / 2 : Math.max(valueTop + 0.03, 0.575 - height / 2));
  const base = bottom - capital.low * scale + adjust.y / 100;
  let low = base + boxes[letter].low * scale, high = base + boxes[letter].high * scale;
  const middle = 0.5 + adjust.x / 100, right = middle + wide(letter) * scale / 2;
  const hangs = value !== null && base + capital.low * scale >= valueTop && low < valueTop + 0.02 && right > valueLeft;
  const floor = hangs ? valueTop + 0.02 : EDGE, tall = high - low;
  if (high > 1 - EDGE) { low = Math.max(floor, low - (high - 1 + EDGE)); high = 1 - EDGE; }
  low = Math.max(floor, low); high = Math.max(high, low + tall * 0.5);
  scale *= Math.min(1, (high - low) / tall);
  const width = wide(letter) * scale, start = Math.min(1 - EDGE - width, Math.max(EDGE, middle - width / 2));
  return {
    letter: { character: letter, left: start, base: low - boxes[letter].low * scale, scale }, numbers,
    touching: value !== null && low < valueTop && start + width > valueLeft + VALUE.space,
  };
}

/** One tile's letter (null for a blank tile) and point value in mm, as groups of rings. x, y is the tile's lower left corner. */
export function tileLetter(set, letter, value, x, y, tile, adjust = NO_ADJUST) {
  const { letter: main, numbers } = layout(set, letter, value, adjust);
  return [...(main ? [main] : []), ...numbers].flatMap(({ character, left, base, scale }) => set.glyphs[character].map((group) => group.map((ring) => ring.map(
    ([gx, gy]) => [x + (left + (gx - set.boxes[character].left) * scale) * tile, y + (base + gy * scale) * tile]))));
}

/** Whether a letter, moved or sized by hand, runs into its point value. */
export const touchesValue = (set, letter, value, adjust) => layout(set, letter, value, adjust).touching;

/** Pack groups into as few paths as Design allows, keeping every hole with its solid part. */
export function packGroups(groups) {
  const paths = [];
  for (const group of groups) {
    const last = paths[paths.length - 1];
    if (last && last.length + group.length <= MAX_RINGS) last.push(...group); else paths.push([...group]);
  }
  return paths;
}
