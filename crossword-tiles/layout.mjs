import { shapeOutline, boxInside } from './shapes.mjs';
import { lineLetters, tileLetter, packGroups } from './letters.mjs';

const MAX_GRID = 100, TRIES = 150, MAX_LAYOUTS = 50;
/** An error that smaller tiles would solve. */
const tooBig = (message) => Object.assign(new Error(message), { tooBig: true });

/** Stands for a tile with nothing on it: "MARY_JANE" has one in the middle, and a line of only blanks adds extra ones. */
export const BLANK = '_';
const allBlank = (text) => !/[^_]/.test(text);
export const validName = (text) => /^([A-Z_]{2,18}|_)$/.test(text);

/** One name per line or comma. Spaces, hyphens, apostrophes and accents are dropped, so "Mary Jane" becomes MARYJANE. */
export function namesFromText(text) {
  const names = [];
  for (const line of text.split(/\r?\n|,/).map((part) => part.trim()).filter(Boolean)) {
    const name = line.normalize('NFD').replace(/[\u0300-\u036f\s.'’‘-]/g, '').toUpperCase();
    if (!validName(name)) throw new Error(`"${line}" does not work. Use 2 to 18 letters (A–Z) per name, and _ for a blank tile.`);
    names.push(name);
  }
  if (!names.length || names.length > 30) throw new Error('Enter 1 to 30 names.');
  return names;
}

/** `shape` is a shape's id, or the rings of an outline in mm that fills the board. */
export function settingsFromValues(width, height, tile, gap, shape = 'rectangle') {
  const values = [width, height, tile, gap];
  if (values.some((value) => String(value).trim() === '')) throw new Error('Fill in the board, tile, and gap sizes.');
  [width, height, tile, gap] = values.map(Number);
  if (![width, height, tile, gap].every(Number.isFinite)) throw new Error('Check the board, tile, and gap sizes.');
  if (width < 20 || width > 3000 || height < 20 || height > 3000) throw new Error('The board must be 20 to 3000 mm on each side.');
  if (tile < 5 || tile > 100) throw new Error('Tiles must be 5 to 100 mm.');
  if (gap < 0 || gap > 30) throw new Error('The gap must be 0 to 30 mm.');
  const count = (side) => Math.min(MAX_GRID, Math.floor((side + gap) / (tile + gap) + 1e-9));
  const cols = count(width), rows = count(height);
  if (cols < 2 || rows < 2) throw tooBig('Choose sizes that fit at least 2 tiles each way.');
  const inset = (side, n) => (side - (n * tile + (n - 1) * gap)) / 2;
  const insetX = inset(width, cols), insetY = inset(height, rows);
  const outline = Array.isArray(shape) ? shape : shapeOutline(shape, width, height);
  let mask = null;
  if (shape !== 'rectangle') {
    // Keep tiles off the outline, so its cut never runs along a tile.
    const margin = Math.max(gap, 1);
    mask = Array.from({ length: cols * rows }, (_, i) => {
      const x = insetX + (i % cols) * (tile + gap), y = height - insetY - tile - Math.floor(i / cols) * (tile + gap);
      return boxInside(outline, x - margin, y - margin, x + tile + margin, y + tile + margin);
    });
    if (!mask.includes(true)) throw tooBig('No tiles fit inside this shape. Use smaller tiles.');
  }
  return { width, height, tile, gap, cols, rows, insetX, insetY, outline, mask };
}

/** Whether a tile can go in this place on the board. */
export function isOpen({ cols, rows, mask }, x, y) {
  return x >= 0 && y >= 0 && x < cols && y < rows && (!mask || mask[y * cols + x]);
}
const wordFits = (word, settings) => wordCells(word).every(({ x, y }) => isOpen(settings, x, y));

export function wordCells(word) {
  return [...word.text].map((letter, i) => ({ x: word.x + (word.dir === 'across' ? i : 0), y: word.y + (word.dir === 'down' ? i : 0), letter, value: word.values?.[i] }));
}

/** Turn a word between across and down around one of its tiles, moved over if it would hang off the grid. */
export function rotated(word, tile, { cols, rows }) {
  const across = word.dir === 'across', dir = across ? 'down' : 'across', n = word.text.length;
  const inside = (at, size, length) => Math.max(0, Math.min(at, size - length));
  return {
    ...word, dir,
    x: inside(word.x + (across ? tile : -tile), cols, across ? 1 : n),
    y: inside(word.y + (across ? -tile : tile), rows, across ? n : 1),
  };
}

/** The number on a tile, or null: the one set by hand, where '' means none, or else the letter's usual points when those are on. */
export const tileValue = ({ letter, value }, points) => (value ?? (points ? POINTS[letter] : null) ?? '') === '' ? null : String(value ?? POINTS[letter]);

/** New words with the numbers that were set by hand on the old ones. */
export function carryValues(from, words) {
  const pool = from.filter((word) => word.values);
  return words.map((word) => {
    const i = pool.findIndex((old) => old.text === word.text);
    return i < 0 ? word : { ...word, values: pool.splice(i, 1)[0].values };
  });
}

/** Tiles where words cross are one tile, with the first number set by hand on it. */
export function inspect(words, settings) {
  const cells = new Map();
  let conflicts = 0, outside = 0;
  for (const word of words) for (const cell of wordCells(word)) {
    if (!isOpen(settings, cell.x, cell.y)) { outside++; continue; }
    const key = `${cell.x},${cell.y}`, found = cells.get(key);
    if (!found) cells.set(key, { ...cell, dirs: new Set([word.dir]), loose: word.text === BLANK });
    else if (found.letter !== cell.letter || found.dirs.has(word.dir) || found.loose || word.text === BLANK) conflicts++;
    else { found.dirs.add(word.dir); found.value ??= cell.value; }
  }
  return { cells, conflicts, outside };
}

/** How many separate pieces the names form. Words belong together when they share a tile. Blank tiles on their own only count with `blanks`. */
export function groupCount(words, blanks = false) {
  const parent = words.map((_, i) => i), owner = new Map();
  const root = (i) => { while (parent[i] !== i) i = parent[i]; return i; };
  words.forEach((word, i) => wordCells(word).forEach(({ x, y }) => {
    const key = `${x},${y}`;
    if (owner.has(key)) parent[root(i)] = root(owner.get(key)); else owner.set(key, i);
  }));
  return new Set(words.flatMap((word, i) => blanks || !allBlank(word.text) ? [root(i)] : [])).size;
}

const wordBox = ({ text, x, y, dir }) => ({ x0: x, y0: y, x1: x + (dir === 'across' ? text.length - 1 : 0), y1: y + (dir === 'down' ? text.length - 1 : 0) });
const joinBoxes = (a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
const boxArea = (box) => (box.x1 - box.x0 + 1) * (box.y1 - box.y0 + 1);

/** The score of a word in this place (higher is better), or null when it breaks crossword rules or no longer fits the board. */
function placementScore(word, cells, box, settings) {
  const all = joinBoxes(box, wordBox(word));
  // On a plain board the layout can slide, so only its size counts. In a shape every place is final.
  if (settings.mask ? !wordFits(word, settings) : all.x1 - all.x0 >= settings.cols || all.y1 - all.y0 >= settings.rows) return null;
  const across = word.dir === 'across', n = word.text.length;
  const taken = (x, y) => cells.has(`${x},${y}`);
  if (across ? taken(word.x - 1, word.y) || taken(word.x + n, word.y) : taken(word.x, word.y - 1) || taken(word.x, word.y + n)) return null;
  let crossings = 0;
  for (const cell of wordCells(word)) {
    const found = cells.get(`${cell.x},${cell.y}`);
    if (found) {
      if (found.letter !== cell.letter || found.dirs.has(word.dir) || found.loose || word.text === BLANK) return null;
      // Sharing a letter ties names together better than sharing a blank.
      crossings += cell.letter === BLANK ? 0.5 : 1;
    // Keep other words one tile away, except where they cross.
    } else if (across ? taken(cell.x, cell.y - 1) || taken(cell.x, cell.y + 1) : taken(cell.x - 1, cell.y) || taken(cell.x + 1, cell.y)) return null;
  }
  return crossings * 1000 - boxArea(all);
}

function startSpots(word, settings) {
  const spots = [];
  for (let y = 0; y < settings.rows; y++) for (let x = 0; x < settings.cols; x++) {
    const spot = { ...word, x, y };
    if (wordFits(spot, settings)) spots.push(spot);
  }
  return spots;
}

/** Slide a finished layout as close to the middle of the board or shape as it can go. */
export function centered(words, settings) {
  const box = words.map(wordBox).reduce(joinBoxes), { cols, rows, mask } = settings;
  if (!mask) {
    const dx = Math.floor((cols - (box.x1 - box.x0 + 1)) / 2) - box.x0, dy = Math.floor((rows - (box.y1 - box.y0 + 1)) / 2) - box.y0;
    return words.map((word) => ({ ...word, x: word.x + dx, y: word.y + dy }));
  }
  const open = mask.flatMap((on, i) => on ? [[i % cols, Math.floor(i / cols)]] : []);
  const middle = [0, 1].map((k) => open.reduce((sum, at) => sum + at[k], 0) / open.length);
  let best = words, score = Infinity;
  for (let dy = -box.y0; dy < rows - box.y1; dy++) for (let dx = -box.x0; dx < cols - box.x1; dx++) {
    const away = Math.hypot((box.x0 + box.x1) / 2 + dx - middle[0], (box.y0 + box.y1) / 2 + dy - middle[1]);
    if (away >= score) continue;
    const moved = words.map((word) => ({ ...word, x: word.x + dx, y: word.y + dy }));
    if (moved.every((word) => wordFits(word, settings))) { best = moved; score = away; }
  }
  return best;
}

/** Place names in this order, always taking one that can cross before starting a separate group. Null when they do not fit. */
function tryLayout(names, firstDir, settings, random) {
  // Blank tiles on their own go last: a row of them can cross a blank in a name, and a single one goes beside the names.
  const words = [], cells = new Map(), left = [...names].sort((a, b) => allBlank(a) - allBlank(b));
  let box = null;
  const add = (word) => {
    words.push(word);
    box = box ? joinBoxes(box, wordBox(word)) : wordBox(word);
    for (const cell of wordCells(word)) {
      const key = `${cell.x},${cell.y}`;
      if (cells.has(key)) cells.get(key).dirs.add(word.dir); else cells.set(key, { ...cell, dirs: new Set([word.dir]), loose: word.text === BLANK });
    }
  };
  let first = { text: left.shift(), x: 0, y: 0, dir: firstDir };
  if (settings.mask) {
    const spots = startSpots(first, settings);
    if (!spots.length) return null;
    first = spots[Math.floor(random() * spots.length)];
  } else if (first.text.length > (firstDir === 'across' ? settings.cols : settings.rows)) return null;
  add(first);
  while (left.length) {
    let best = null, score = -Infinity, index = 0;
    const consider = (word, i) => {
      const s = placementScore(word, cells, box, settings);
      if (s !== null && s > score) { best = word; score = s; index = i; }
    };
    for (let i = 0; i < left.length && !best; i++) for (const cell of cells.values()) {
      if (cell.dirs.size > 1) continue;
      const dir = cell.dirs.has('across') ? 'down' : 'across';
      [...left[i]].forEach((letter, at) => {
        if (letter === cell.letter) consider({ text: left[i], x: cell.x - (dir === 'across' ? at : 0), y: cell.y - (dir === 'down' ? at : 0), dir }, i);
      });
    }
    if (!best) {
      const n = left[0].length;
      for (const dir of ['across', 'down']) {
        for (let y = box.y0 - n - 1; y <= box.y1 + 2; y++) for (let x = box.x0 - n - 1; x <= box.x1 + 2; x++) consider({ text: left[0], x, y, dir }, 0);
      }
    }
    if (!best) return null;
    left.splice(index, 1);
    add(best);
  }
  return { words, rank: [groupCount(words), groupCount(words, true), boxArea(box)] };
}

/** The same for layouts that look alike, wherever they are on the board. */
export function layoutKey(words) {
  const { x0, y0 } = words.map(wordBox).reduce(joinBoxes);
  return words.map(({ text, x, y, dir }) => `${text},${x - x0},${y - y0},${dir}`).sort().join(' ');
}

/**
 * Try many orders and list the different layouts, best first: the ones that join the most names, the most compact ones first.
 * Layouts that join fewer names are left out. The same names on the same board always give the same list.
 */
export function autoLayouts(names, settings, tries = TRIES, limit = MAX_LAYOUTS) {
  const long = names.find((name) => name.length > Math.max(settings.cols, settings.rows));
  if (long) throw tooBig(`${long} is longer than the board. Use a bigger board or smaller tiles.`);
  if (settings.mask && names.some((text) => ['across', 'down'].every((dir) => !startSpots({ text, dir }, settings).length))) throw tooBig('These names do not fit in the shape. Use a bigger board or smaller tiles.');
  let state = 7919;
  const random = () => (state = state * 16807 % 2147483647) / 2147483647;
  const layouts = new Map(), order = [...names];
  for (let n = 0; n < tries; n++) {
    if (n) for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    for (const dir of ['across', 'down']) {
      const found = tryLayout(order, dir, settings, random);
      if (!found) continue;
      const key = layoutKey(found.words);
      if (!layouts.has(key)) layouts.set(key, found);
    }
  }
  const ranked = [...layouts.values()].sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.rank[2] - b.rank[2]), best = ranked[0];
  if (!best) throw tooBig('These names do not fit. Use a bigger board or smaller tiles.');
  return ranked.filter(({ rank }) => rank[0] === best.rank[0] && rank[1] === best.rank[1]).slice(0, limit).map(({ words }) => {
    // List the words in the order they were typed.
    const pool = centered(words, settings);
    return names.map((name) => pool.splice(pool.findIndex((word) => word.text === name), 1)[0]);
  });
}

/** The best layout. */
export const autoLayout = (names, settings, tries = TRIES) => autoLayouts(names, settings, tries, 1)[0];

/**
 * The words as they are, after only blank tiles on their own were added or taken away. New ones go where they cross or fit best.
 * On a plain board all the words may slide over together to make room.
 * Null when a name changed or there is no room, so the layout has to be made again.
 */
export function keepWords(words, names, settings) {
  const pool = [...words], kept = names.map((name) => { const i = pool.findIndex((word) => word.text === name); return i < 0 ? null : pool.splice(i, 1)[0]; });
  if (!kept.some(Boolean) || pool.some((word) => !allBlank(word.text)) || names.some((name, i) => !kept[i] && !allBlank(name))) return null;
  for (const [i, text] of names.entries()) {
    if (kept[i]) continue;
    const placed = kept.filter(Boolean), { cells } = inspect(placed, settings), box = placed.map(wordBox).reduce(joinBoxes);
    let score = -Infinity;
    const spots = (dir) => {
      if (settings.mask) return startSpots({ text, dir }, settings);
      const found = [], n = text.length;
      for (let y = box.y0 - n - 1; y <= box.y1 + 2; y++) for (let x = box.x0 - n - 1; x <= box.x1 + 2; x++) found.push({ text, x, y, dir });
      return found;
    };
    for (const dir of ['across', 'down']) for (const spot of spots(dir)) {
      // Where two places are as good, take the one that is already on the board.
      const found = placementScore(spot, cells, box, settings);
      if (found === null) continue;
      const s = found - (wordFits(spot, settings) ? 0 : 0.5);
      if (s > score) { kept[i] = spot; score = s; }
    }
    if (!kept[i]) return null;
  }
  const all = kept.map(wordBox).reduce(joinBoxes), slide = (low, high, size) => low < 0 ? -low : Math.min(0, size - 1 - high);
  const dx = slide(all.x0, all.x1, settings.cols), dy = slide(all.y0, all.y1, settings.rows);
  for (const word of kept) { word.x += dx; word.y += dy; }
  return kept;
}

/** Loose tiles: every letter gets its own tile. Names fill rows from the top, one empty tile apart, and each row is centered. */
export function tileRows(names, settings) {
  const fill = (list) => {
    const used = new Set(), words = [];
    for (const text of list) {
      const spot = startSpots({ text, dir: 'across' }, settings).find(({ x, y }) => {
        for (let i = -1; i <= text.length; i++) if (used.has(`${x + i},${y}`)) return false;
        return true;
      });
      if (!spot) return null;
      for (const cell of wordCells(spot)) used.add(`${cell.x},${cell.y}`);
      words.push(spot);
    }
    return words;
  };
  const words = fill(names) ?? fill([...names].sort((a, b) => b.length - a.length));
  if (!words) throw tooBig('These tiles do not fit. Use a bigger board or smaller tiles.');
  for (const y of new Set(words.map((word) => word.y))) {
    const row = words.filter((word) => word.y === y), end = Math.max(...row.map((word) => word.x + word.text.length));
    const open = Array.from({ length: settings.cols }, (_, x) => x).filter((x) => isOpen(settings, x, y));
    const start = Math.min(...row.map((word) => word.x));
    for (let dx = Math.floor((open[0] + open[open.length - 1] + 1 - start - end) / 2); dx > 0; dx--) {
      if (row.every((word) => wordFits({ ...word, x: word.x + dx }, settings))) { for (const word of row) word.x += dx; break; }
    }
  }
  return names.map((name) => words.splice(words.findIndex((word) => word.text === name), 1)[0]);
}

/** The biggest tile, in half millimeters, that holds every name, joined up if any size can join them. Null when nothing fits. */
export function biggestTile(names, mode, { width, height, gap, shape }) {
  let best = null;
  for (let tile = Math.min(100, Math.floor(Math.max(width, height) / 2)); tile >= 5; tile = Math.min(tile - 0.5, Math.floor(tile * 0.95 * 2) / 2)) {
    if (best && tile < best.tile / 2) break;
    let groups = 1;
    try {
      const settings = settingsFromValues(width, height, tile, gap, shape);
      if (mode === 'tiles') tileRows(names, settings); else groups = groupCount(autoLayout(names, settings, names.length > 12 ? 10 : 30));
    } catch (error) { if (error.tooBig) continue; throw error; }
    if (!best || groups < best.groups) best = { tile, groups };
    if (groups <= 1) break;
  }
  return best?.tile ?? null;
}

/** Where to put the board on the page, in mm with Y up. `state` is 'ok', 'outside' (hangs off the page) or 'unknown' (no page limits). */
export function placeOnPage(words, settings, design, boardOutline = false) {
  const { width, height, tile, gap, insetX, insetY, outline } = settings;
  const cells = [...inspect(words, settings).cells.values()];
  const ox = outline.flat().map(([x]) => x), oy = outline.flat().map(([, y]) => y);
  let box = { minX: Math.min(...ox), minY: Math.min(...oy), maxX: Math.max(...ox), maxY: Math.max(...oy) };
  if (!boardOutline && cells.length) {
    const xs = cells.map((c) => insetX + c.x * (tile + gap)), ys = cells.map((c) => height - insetY - tile - c.y * (tile + gap));
    box = { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs) + tile, maxY: Math.max(...ys) + tile };
  }
  const page = design?.page, limited = page && (page.kind === 'laser' || page.kind === 'canvas');
  let used = design?.bounds ?? null;
  if (used && design.yAxis === 'down') used = { ...used, minY: page.height - used.maxY, maxY: page.height - used.minY };
  const beside = used && { x: used.maxX + 10 - box.minX, y: used.minY - box.minY };
  if (!limited) return { ...(beside || { x: 0, y: 0 }), state: 'unknown' };
  const x = (page.width - width) / 2, y = (page.height - height) / 2;
  const middleX = (page.width - box.minX - box.maxX) / 2, middleY = (page.height - box.minY - box.maxY) / 2;
  const spots = [{ x, y }, { x: middleX, y: middleY }];
  if (used) spots.push(
    { x: used.maxX + 10 - box.minX, y: middleY }, { x: used.minX - 10 - box.maxX, y: middleY },
    { x: middleX, y: used.maxY + 10 - box.minY }, { x: middleX, y: used.minY - 10 - box.maxY },
  );
  const e = 1e-6;
  const spot = spots.find((s) => {
    const at = { minX: s.x + box.minX, minY: s.y + box.minY, maxX: s.x + box.maxX, maxY: s.y + box.maxY };
    if (at.minX < -e || at.minY < -e || at.maxX > page.width + e || at.maxY > page.height + e) return false;
    return !used || at.minX >= used.maxX - e || at.maxX <= used.minX + e || at.minY >= used.maxY - e || at.maxY <= used.minY + e;
  });
  return spot ? { ...spot, state: 'ok' } : { ...(beside || { x: middleX, y: middleY }), state: 'outside' };
}

export const LAYERS = { letters: 'Crossword letters', filled: 'Crossword filled letters', lines: 'Crossword lines', tiles: 'Crossword tiles', piece: 'Crossword outline', board: 'Crossword board' };

/** Layers in burn order: everything is marked while the wood is still held in the sheet. */
export function layersFor({ boardOutline = false, filled = false, solid = false, gap = 0 } = {}) {
  return [
    filled ? { name: LAYERS.filled, mode: 'engrave' } : { name: LAYERS.letters, mode: 'score' },
    ...(solid ? [{ name: LAYERS.lines, mode: gap ? 'engrave' : 'score' }] : []),
    { name: solid ? LAYERS.piece : LAYERS.tiles, mode: 'cut' },
    ...(boardOutline ? [{ name: LAYERS.board, mode: 'cut' }] : []),
  ];
}

/** Problems with layers of the same names that are already in the design, since the app keeps their order and settings. */
export function layerWarnings(existing = [], needed = layersFor()) {
  const warnings = [], at = (name) => existing.findIndex((layer) => layer.name === name);
  for (const { name, mode } of needed) {
    const layer = existing[at(name)];
    if (!layer) continue;
    if (!layer.output) warnings.push(`The "${name}" layer has output off.`);
    if (!layer.visible) warnings.push(`The "${name}" layer is hidden.`);
    if (layer.mode !== mode) warnings.push(`The "${name}" layer is set to ${layer.mode}, not ${mode}.`);
  }
  const cuts = needed.filter((layer) => layer.mode === 'cut').map((layer) => at(layer.name)).filter((i) => i >= 0);
  const late = needed.filter((layer) => layer.mode !== 'cut' && (at(layer.name) < 0 || at(layer.name) > Math.min(...cuts)));
  if (cuts.length && late.length) warnings.push(`Move ${late.map((layer) => `"${layer.name}"`).join(' and ')} above the cut layers, so the wood is marked before it is cut loose.`);
  return warnings;
}

/** The usual English point values. */
export const POINTS = { A:1, B:3, C:3, D:2, E:1, F:4, G:2, H:4, I:1, J:8, K:5, L:1, M:3, N:1, O:1, P:3, Q:10, R:1, S:1, T:1, U:1, V:4, W:4, X:8, Y:4, Z:10 };

/** Tiles that touch share their edges, so draw each edge once and join edges that run on in a straight line. */
function sharedEdges(cells) {
  const lines = new Map();
  const add = (kind, line, at) => { const key = `${kind},${line}`; if (!lines.has(key)) lines.set(key, new Set()); lines.get(key).add(at); };
  for (const { x, y } of cells.values()) { add('h', y, x); add('h', y + 1, x); add('v', x, y); add('v', x + 1, y); }
  const runs = [];
  for (const [key, set] of lines) {
    const [kind, line] = key.split(','), places = [...set].sort((a, b) => a - b);
    for (let i = 0; i < places.length; i++) {
      const start = places[i];
      while (places[i + 1] === places[i] + 1) i++;
      const end = places[i] + 1, l = Number(line);
      runs.push(kind === 'h' ? [[start, l], [end, l]] : [[l, start], [l, end]]);
    }
  }
  return runs;
}

/**
 * All the tiles as solid wood. Neighbors are joined across their gap, so only the outside and the enclosed openings are cut.
 * `pieces` holds each piece's outer edge followed by its openings; `lines` marks where the tiles meet, as wide as the gap.
 * `overrun` lets those lines run past the cut edge into the waste, so they are clean right up to it.
 * Everything is in mm from the top left tile's corner, with Y down.
 */
export function solidPiece(cells, { tile, gap }, overrun = 0) {
  const pitch = tile + gap, has = (x, y) => cells.has(`${x},${y}`);
  const lines = [], solid = new Set();
  const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  // Work on a finer grid where even places are tiles and odd places are the gaps between them.
  for (const { x, y } of cells.values()) {
    const left = x * pitch, top = y * pitch, right = left + tile, bottom = top + tile;
    solid.add(`${2 * x},${2 * y}`);
    // Where four tiles meet, the line ends at the square between them instead of at a cut edge.
    const four = (dx, dy) => has(x + dx, y) && has(x, y + dy) && has(x + dx, y + dy), end = (dx, dy) => gap && !four(dx, dy) ? overrun : 0;
    if (has(x + 1, y)) { solid.add(`${2 * x + 1},${2 * y}`); lines.push(gap ? rect(right, top - end(1, -1), right + gap, bottom + end(1, 1)) : [[right, top], [right, bottom]]); }
    if (has(x, y + 1)) { solid.add(`${2 * x},${2 * y + 1}`); lines.push(gap ? rect(left - end(-1, 1), bottom, right + end(1, 1), bottom + gap) : [[left, bottom], [right, bottom]]); }
    if (has(x + 1, y) && has(x, y + 1) && has(x + 1, y + 1)) { solid.add(`${2 * x + 1},${2 * y + 1}`); if (gap) lines.push(rect(right, bottom, right + gap, bottom + gap)); }
  }
  // Follow the edges with the wood on the right hand side.
  const next = new Map();
  for (const key of solid) {
    const [x, y] = key.split(',').map(Number), open = (dx, dy) => !solid.has(`${x + dx},${y + dy}`);
    if (open(0, -1)) next.set(`${x},${y}`, [...(next.get(`${x},${y}`) ?? []), [x + 1, y]]);
    if (open(1, 0)) next.set(`${x + 1},${y}`, [...(next.get(`${x + 1},${y}`) ?? []), [x + 1, y + 1]]);
    if (open(0, 1)) next.set(`${x + 1},${y + 1}`, [...(next.get(`${x + 1},${y + 1}`) ?? []), [x, y + 1]]);
    if (open(-1, 0)) next.set(`${x},${y + 1}`, [...(next.get(`${x},${y + 1}`) ?? []), [x, y]]);
  }
  const mm = (n) => (n >> 1) * pitch + (n & 1 ? tile : 0);
  const area = (ring) => ring.reduce((sum, [x, y], i) => { const [u, v] = ring[(i + 1) % ring.length]; return sum + x * v - u * y; }, 0);
  const outer = [], holes = [];
  while (next.size) {
    const start = next.keys().next().value, ring = [];
    let at = start;
    do {
      const to = next.get(at).pop();
      if (!next.get(at).length) next.delete(at);
      ring.push(at.split(',').map((n) => mm(Number(n))));
      at = to.join(',');
    } while (at !== start);
    const corners = ring.filter(([x, y], i) => { const [a, b] = ring.at(i - 1), [c, d] = ring[(i + 1) % ring.length]; return !((a === x && x === c) || (b === y && y === d)); });
    (area(corners) > 0 ? outer : holes).push(corners);
  }
  // An opening belongs to the smallest piece around it.
  const pieces = outer.sort((a, b) => area(a) - area(b)).map((ring) => [ring]);
  const inside = ([px, py], ring) => ring.reduce((odd, [ax, ay], i) => { const [bx, by] = ring[(i + 1) % ring.length]; return (ay > py) !== (by > py) && px < (bx - ax) * (py - ay) / (by - ay) + ax ? !odd : odd; }, false);
  for (const hole of holes) {
    const [x, y] = [0, 1].map((k) => Math.min(...hole.map((p) => p[k])));
    const corner = hole.find((p) => p[0] === x) ?? [x, y];
    (pieces.find(([ring]) => inside([corner[0] - tile / 2, corner[1] + 1e-6], ring) || inside([corner[0] - tile / 2, corner[1] - 1e-6], ring)) ?? pieces[0]).push(hole);
  }
  return { pieces, lines };
}

export function vectorShapes(words, settings, { x: offsetX = 0, y: offsetY = 0, boardOutline = false, points = false, solid = false, letters: set = lineLetters(), adjust, preview = false } = {}) {
  const { height, tile, gap, insetX, insetY, outline } = settings;
  const { cells, conflicts, outside } = inspect(words, settings);
  if (!preview && (conflicts || outside)) throw new Error(`Fix ${conflicts} conflicting and ${outside} out-of-bounds tiles before adding the design.`);
  const letters = [], cuts = [], lines = [], pitch = tile + gap;
  const left = offsetX + insetX, top = offsetY + height - insetY;
  const place = (ring) => ring.map(([x, y]) => [left + x, top - y]);
  for (const cell of cells.values()) {
    const x = left + cell.x * pitch, y = top - tile - cell.y * pitch;
    const groups = tileLetter(set, cell.letter === BLANK ? null : cell.letter, tileValue(cell, points), x, y, tile, adjust);
    for (const rings of packGroups(groups)) letters.push({ layer: set.filled ? LAYERS.filled : LAYERS.letters, closed: set.filled, rings });
    if (gap && !solid) cuts.push({ layer: LAYERS.tiles, closed: true, rings: [[[x, y], [x + tile, y], [x + tile, y + tile], [x, y + tile]]] });
  }
  if (solid) {
    const found = solidPiece(cells, settings, preview ? 0 : Math.min(1, gap / 2));
    for (const line of found.lines) lines.push({ layer: LAYERS.lines, closed: gap > 0, rings: [place(line)] });
    for (const piece of found.pieces) {
      // One path holds up to 12 rings; a piece with more openings than that is sent as separate closed paths.
      for (const rings of piece.length <= 12 ? [piece] : piece.map((ring) => [ring])) cuts.push({ layer: LAYERS.piece, closed: true, rings: rings.map(place) });
    }
  } else if (!gap) for (const run of sharedEdges(cells)) cuts.push({ layer: LAYERS.tiles, closed: false, rings: [place(run.map(([x, y]) => [x * tile, y * tile]))] });
  const board = boardOutline ? [{ layer: LAYERS.board, closed: true, rings: outline.map((ring) => ring.map(([x, y]) => [offsetX + x, offsetY + y])) }] : [];
  return [...letters, ...lines, ...cuts, ...board];
}

/** Why Design would refuse this many shapes in one go, or null. */
export function tooMuch(shapes) {
  const points = shapes.reduce((sum, shape) => sum + shape.rings.reduce((n, ring) => n + ring.length, 0), 0);
  return shapes.length > 2000 || points > 100000 ? 'This is too detailed to add in one go. Use a simpler font or fewer names.' : null;
}
