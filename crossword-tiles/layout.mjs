export function namesFromText(text) {
  const names = text.split(/\r?\n|,/).map((line) => line.trim().toUpperCase()).filter(Boolean);
  if (!names.length || names.length > 30) throw new Error('Enter 1 to 30 names.');
  if (names.some((name) => !/^[A-Z]{2,18}$/.test(name))) throw new Error('Use 2 to 18 letters (A–Z) per name.');
  return names;
}

export function settingsFromValues(side, tile, gap) {
  side = Number(side); tile = Number(tile); gap = Number(gap);
  if (![side, tile, gap].every(Number.isFinite) || side < 50 || side > 1000 || tile < 5 || tile > 100 || gap < 0 || gap > 30) throw new Error('Check the board, tile, and gap sizes.');
  const grid = Math.floor((side + gap) / (tile + gap));
  if (grid < 2 || grid > 50) throw new Error('Choose sizes that fit 2 to 50 tiles per side.');
  return { side, tile, gap, grid, inset: (side - (grid * tile + (grid - 1) * gap)) / 2 };
}

export function wordCells(word) {
  return [...word.text].map((letter, i) => ({ x: word.x + (word.dir === 'across' ? i : 0), y: word.y + (word.dir === 'down' ? i : 0), letter }));
}

export function inspect(words, grid) {
  const cells = new Map();
  let conflicts = 0, outside = 0;
  for (const word of words) for (const cell of wordCells(word)) {
    if (cell.x < 0 || cell.y < 0 || cell.x >= grid || cell.y >= grid) { outside++; continue; }
    const key = `${cell.x},${cell.y}`;
    if (cells.has(key) && (cells.get(key).letter !== cell.letter || cells.get(key).dirs.has(word.dir))) conflicts++;
    else if (!cells.has(key)) cells.set(key, { ...cell, dirs: new Set([word.dir]) });
    else cells.get(key).dirs.add(word.dir);
  }
  return { cells, conflicts, outside };
}

function placementScore(word, words, grid) {
  const other = inspect(words, grid).cells;
  let crossings = 0;
  for (const cell of wordCells(word)) {
    if (cell.x < 0 || cell.y < 0 || cell.x >= grid || cell.y >= grid) return null;
    const found = other.get(`${cell.x},${cell.y}`);
    if (found) {
      if (found.letter !== cell.letter || found.dirs.has(word.dir)) return null;
      crossings++;
    } else {
      // Leave a clear channel around each word, except at a matching crossing.
      const neighbors = word.dir === 'across' ? [[cell.x, cell.y - 1], [cell.x, cell.y + 1]] : [[cell.x - 1, cell.y], [cell.x + 1, cell.y]];
      if (neighbors.some(([x, y]) => other.has(`${x},${y}`))) return null;
    }
  }
  const before = word.dir === 'across' ? [word.x - 1, word.y] : [word.x, word.y - 1];
  const after = word.dir === 'across' ? [word.x + word.text.length, word.y] : [word.x, word.y + word.text.length];
  if (other.has(before.join(',')) || other.has(after.join(','))) return null;
  const distance = Math.abs(word.x + (word.dir === 'across' ? word.text.length / 2 : 0) - grid / 2) + Math.abs(word.y + (word.dir === 'down' ? word.text.length / 2 : 0) - grid / 2);
  return crossings * 100 - distance;
}

export function autoLayout(names, grid) {
  if (names.some((name) => name.length > grid)) throw new Error('A name is longer than the board. Increase the side or reduce the tile size.');
  const words = [{ text: names[0], x: Math.floor((grid - names[0].length) / 2), y: Math.floor(grid / 2), dir: 'across' }];
  for (const text of names.slice(1)) {
    let best = null, score = -Infinity;
    for (const dir of ['down', 'across']) for (let y = 0; y < grid; y++) for (let x = 0; x < grid; x++) {
      const candidate = { text, x, y, dir };
      const s = placementScore(candidate, words, grid);
      if (s !== null && s > score) { best = candidate; score = s; }
    }
    if (!best) throw new Error(`No room for ${text}. Increase the board or reduce the tile size.`);
    words.push(best);
  }
  return words;
}

// Monoline uppercase glyphs in a 5 x 7 frame. Each | separates an open stroke.
const GLYPHS = {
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

export function vectorShapes(words, settings, offsetX = 0, offsetY = 0, boardOutline = false, preview = false) {
  const { side, tile, gap, inset, grid } = settings;
  const { cells, conflicts, outside } = inspect(words, grid);
  if (!preview && (conflicts || outside)) throw new Error(`Fix ${conflicts} conflicting and ${outside} out-of-bounds tiles before adding the design.`);
  const shapes = [];
  const pitch = tile + gap;
  if (boardOutline) shapes.push({ layer:'Crossword board', closed:true, rings:[[[offsetX,offsetY],[offsetX+side,offsetY],[offsetX+side,offsetY+side],[offsetX,offsetY+side]]] });
  for (const cell of cells.values()) {
    const x = offsetX + inset + cell.x * pitch, y = offsetY + side - inset - tile - cell.y * pitch;
    shapes.push({ layer:'Crossword tiles', closed:true, rings:[[[x,y],[x+tile,y],[x+tile,y+tile],[x,y+tile]]] });
    const scale = tile * 0.55 / 7, glyphWidth = 5 * scale;
    const left = x + (tile - glyphWidth) / 2, bottom = y + (tile - 7 * scale) / 2;
    const rings = GLYPHS[cell.letter].split('|').map((stroke) => stroke.split(' ').map((pair) => {
      const [gx, gy] = pair.split(',').map(Number);
      return [left + gx * scale, bottom + (7 - gy) * scale];
    }));
    shapes.push({ layer:'Crossword letters', closed:false, rings });
  }
  return shapes;
}
