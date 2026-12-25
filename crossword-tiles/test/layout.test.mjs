import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { namesFromText, settingsFromValues, autoLayout, autoLayouts, layoutKey, keepWords, carryValues, rotated, tileValue, tileRows, inspect, groupCount, vectorShapes, placeOnPage, layersFor, layerWarnings, biggestTile, solidPiece, tooMuch, LAYERS, POINTS } from '../layout.mjs';
import { SHAPES, shapeOutline, selectedShape, boxInside } from '../shapes.mjs';
import { LETTERS, DIGITS, WEIGHTS, lineLetters, fontLetters, tileLetter, touchesValue, NO_ADJUST, packGroups } from '../letters.mjs';
import { Font, Glyph, Path, parse } from '../vendor/opentype.mjs';

const settings = settingsFromValues(260, 260, 18, 2);
const pointsOf = (shapes) => shapes.flatMap((shape) => shape.rings.flat());

test('joins names that share letters, whatever order they are typed in', () => {
  for (const names of [['SHAWN', 'EMILY', 'JACOB', 'OLIVIA', 'ETHAN'], ['ETHAN', 'OLIVIA', 'JACOB', 'EMILY', 'SHAWN'], ['MARLOWE', 'CHARLIE', 'DANIEL', 'SALVADOR']]) {
    const words = autoLayout(names, settings);
    const review = inspect(words, settings);
    assert.deepEqual(words.map((word) => word.text), names);
    assert.equal(groupCount(words), 1, names.join());
    assert.deepEqual([review.conflicts, review.outside], [0, 0]);
  }
});

test('never makes accidental words next to each other', () => {
  const words = autoLayout(['ANNA', 'LIAM', 'NOAH', 'MIA', 'EMMA', 'JAMES', 'SOPHIA', 'LUCAS'], settings);
  const { cells } = inspect(words, settings);
  const runs = (dx, dy) => [...cells.values()].filter((c) => !cells.has(`${c.x - dx},${c.y - dy}`)).map((c) => {
    let text = '';
    for (let i = 0; cells.has(`${c.x + dx * i},${c.y + dy * i}`); i++) text += cells.get(`${c.x + dx * i},${c.y + dy * i}`).letter;
    return text;
  }).filter((text) => text.length > 1);
  assert.deepEqual([...runs(1, 0), ...runs(0, 1)].sort(), words.map((word) => word.text).sort());
});

test('keeps names that share no letters as separate groups, and handles the largest list', () => {
  assert.equal(groupCount(autoLayout(['BOB', 'JIM', 'TED'], settings)), 3);
  assert.equal(autoLayout(['ANNA', 'ANNA'], settings).length, 2);
  const many = Array.from({ length: 30 }, (_, i) => 'ABCDEFGHIJKLMNOPQR'.slice(i % 6, i % 6 + 12));
  const board = settingsFromValues(1500, 1500, 18, 2);
  assert.equal(inspect(autoLayout(many, board), board).outside, 0);
});

test('lays out one loose tile per letter', () => {
  const words = tileRows(['SHAWN', 'EMILY', 'JACOB'], settings);
  assert.deepEqual(words.map(({ x, y, dir }) => [x, y, dir]), [[1, 0, 'across'], [7, 0, 'across'], [4, 1, 'across']]);
  assert.equal(inspect(words, settings).cells.size, 15);
  assert.throws(() => tileRows(Array(30).fill('ABCDEFGHIJ'), settings), /do not fit/);
});

test('point values stay on the tile and clear of the letter', () => {
  assert.equal(Object.keys(POINTS).length, 26);
  const small = settingsFromValues(40, 40, 18, 2);
  for (const letter of Object.keys(POINTS)) {
    const word = [{ text: letter, x: 0, y: 0, dir: 'across' }];
    const plain = vectorShapes(word, small)[0], valued = vectorShapes(word, small, { points: true })[0];
    assert.ok(valued.rings.length > plain.rings.length);
    const lowest = Math.min(...valued.rings.slice(0, plain.rings.length).flat().map(([, y]) => y));
    const highest = Math.max(...valued.rings.slice(plain.rings.length).flat().map(([, y]) => y));
    assert.ok(highest < lowest, letter);
    assert.ok(pointsOf([valued]).every(([x, y]) => x > 1 && x < 19 && y > 21 && y < 39), letter);
  }
});

test('letters come before cuts, in the layers and the shapes', () => {
  assert.deepEqual(layersFor({ boardOutline: true }).map((layer) => layer.name), [LAYERS.letters, LAYERS.tiles, LAYERS.board]);
  const words = autoLayout(['ANNA', 'LIAM'], settings), shapes = vectorShapes(words, settings, { boardOutline: true });
  const size = inspect(words, settings).cells.size;
  assert.equal(shapes.length, size * 2 + 1);
  assert.ok(shapes.slice(0, size).every((shape) => shape.layer === LAYERS.letters));
});

test('with no gap, each shared edge is cut once', () => {
  const tight = settingsFromValues(100, 100, 10, 0);
  const length = (words) => vectorShapes(words, tight).filter((s) => s.layer === LAYERS.tiles)
    .reduce((sum, { rings: [[a, b]] }) => sum + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);
  assert.equal(length([{ text: 'BOB', x: 0, y: 0, dir: 'across' }]), 100);
  assert.equal(length([{ text: 'BOB', x: 0, y: 0, dir: 'across' }, { text: 'BEN', x: 0, y: 0, dir: 'down' }]), 160);
});

test('places the tiles on the page, clear of the design', () => {
  const page = { kind: 'laser', width: 300, height: 180 }, board = settingsFromValues(300, 180, 18, 2);
  const words = autoLayout(['ANNA', 'LIAM'], board);
  const box = (design) => {
    const at = placeOnPage(words, board, design), p = pointsOf(vectorShapes(words, board, at));
    return { state: at.state, minX: Math.min(...p.map((q) => q[0])), maxX: Math.max(...p.map((q) => q[0])), minY: Math.min(...p.map((q) => q[1])), maxY: Math.max(...p.map((q) => q[1])) };
  };
  const inPage = (b) => b.minX >= 0 && b.minY >= 0 && b.maxX <= 300 && b.maxY <= 180;
  const empty = box({ page, bounds: null });
  assert.ok(empty.state === 'ok' && inPage(empty));
  const beside = box({ page, bounds: { minX: 0, minY: 0, maxX: 150, maxY: 180 } });
  assert.ok(beside.state === 'ok' && inPage(beside) && beside.minX >= 150);
  // Y counted down from the top: this design fills the top, so the tiles go below it.
  const below = box({ page, yAxis: 'down', bounds: { minX: 0, minY: 0, maxX: 300, maxY: 80 } });
  assert.ok(below.state === 'ok' && inPage(below) && below.maxY <= 100);
  const full = box({ page, bounds: { minX: 0, minY: 0, maxX: 300, maxY: 180 } });
  assert.ok(full.state === 'outside' && full.minX >= 300);
});

test('warns about existing layers that would spoil the job', () => {
  const layer = (name, mode, more) => ({ name, mode, output: true, visible: true, ...more });
  assert.deepEqual(layerWarnings([layer('0', 'cut'), layer(LAYERS.letters, 'score'), layer(LAYERS.tiles, 'cut')]), []);
  assert.match(layerWarnings([layer(LAYERS.tiles, 'cut'), layer(LAYERS.letters, 'score')]).join(), /marked before/);
  assert.match(layerWarnings([layer(LAYERS.tiles, 'cut')]).join(), /marked before/);
  assert.match(layerWarnings([layer(LAYERS.letters, 'engrave', { output: false, visible: false })]).join(), /output off.*hidden.*engrave/);
});

test('cleans up names and rejects bad input', () => {
  assert.deepEqual(namesFromText("Mary Jane\nO'Brien, José\nAnne-Marie"), ['MARYJANE', 'OBRIEN', 'JOSE', 'ANNEMARIE']);
  assert.throws(() => namesFromText('Bob\nR2D2'), /"R2D2"/);
  assert.throws(() => namesFromText(''), /1 to 30/);
  assert.throws(() => settingsFromValues('', 100, 10, 2), /Fill in/);
  assert.throws(() => autoLayout(['A'.repeat(18)], settingsFromValues(100, 100, 10, 2)), /longer/);
  const small = settingsFromValues(100, 100, 10, 2);
  const words = [{ text: 'ANNA', x: 0, y: 0, dir: 'across' }, { text: 'BOB', x: 1, y: 0, dir: 'down' }];
  assert.equal(inspect(words, small).conflicts, 1);
  assert.throws(() => vectorShapes(words, small), /conflicting/);
  words[1].x = -1;
  assert.ok(inspect(words, small).outside > 0);
});

const family = ['SHAWN', 'EMILY', 'JACOB', 'OLIVIA', 'ETHAN'];

test('every shape has a clean outline and holds a family in both layouts', () => {
  assert.equal(new Set(SHAPES.map((shape) => shape.id)).size, SHAPES.length);
  for (const { id } of SHAPES) {
    const [ring] = shapeOutline(id, 300, 180);
    assert.ok(ring.length > 2 && ring.length <= 1000 && ring.every(([x, y]) => x >= -1e-9 && y >= -1e-9 && x <= 300 + 1e-9 && y <= 180 + 1e-9), id);
    for (const mode of ['crossword', 'tiles']) {
      const tile = biggestTile(family, mode, { width: 300, height: 180, gap: 2, shape: id });
      assert.ok(tile >= 5, `${id} ${mode}`);
      const board = settingsFromValues(300, 180, tile, 2, id);
      const words = mode === 'tiles' ? tileRows(family, board) : autoLayout(family, board);
      const review = inspect(words, board);
      assert.deepEqual([review.conflicts, review.outside], [0, 0], `${id} ${mode}`);
      if (mode === 'tiles') assert.equal(review.cells.size, 26);
      for (const { rings: [r] } of vectorShapes(words, board).filter((s) => s.layer === LAYERS.tiles)) assert.ok(id === 'rectangle' || boxInside([ring], ...r[0], ...r[2]), `${id} ${mode}`);
    }
  }
});

test('shapes keep their proportions and are cut as drawn', () => {
  const [heart] = shapeOutline('heart', 300, 180), xs = heart.map(([x]) => x);
  assert.ok(Math.max(...xs) - Math.min(...xs) < 210);
  const board = settingsFromValues(300, 180, 8, 2, 'heart');
  const cut = vectorShapes(autoLayout(family, board), board, { x: 5, boardOutline: true }).at(-1);
  assert.equal(cut.layer, LAYERS.board);
  assert.deepEqual(cut.rings[0][0], [heart[0][0] + 5, heart[0][1]]);
});

test('a hole in an outline stays empty', () => {
  const rings = [[[0, 0], [100, 0], [100, 100], [0, 100]], [[40, 40], [60, 40], [60, 60], [40, 60]]];
  assert.ok(boxInside(rings, 5, 5, 35, 35));
  assert.ok(!boxInside(rings, 45, 45, 55, 55));
  assert.ok(!boxInside(rings, 30, 30, 70, 70));
  assert.ok(!boxInside(rings, 90, 90, 110, 110));
});

test('reads the one closed shape selected in Design', () => {
  const shape = (more) => ({ id: 1, closed: true, selected: true, rings: [[[10, 20], [60, 20], [60, 50]]], ...more });
  const found = selectedShape({ page: { height: 200 }, yAxis: 'up', shapes: [shape(), shape({ selected: false })] });
  assert.deepEqual([found.x, found.y, found.width, found.height, found.rings[0][0]], [10, 20, 50, 30, [0, 0]]);
  assert.equal(selectedShape({ page: { height: 200 }, yAxis: 'down', shapes: [shape()] }).y, 150);
  assert.equal(selectedShape({ page: { height: 200 }, shapes: [shape({ closed: false })] }), null);
  assert.equal(selectedShape({ page: { height: 200 }, shapes: [shape(), shape()] }), null);
});

// Eight names in one piece: JESSICA and KIRSTEN meet only at a corner.
const arranged = [['JUSTYN', 6, 0, 'down'], ['PEYTON', 8, 1, 'down'], ['KIRSTEN', 3, 2, 'across'], ['TIFFANI', 0, 3, 'down'], ['JESSICA', 2, 3, 'down'], ['LANDON', 4, 4, 'down'], ['SHAWN', 2, 5, 'across'], ['NICHOLE', 0, 8, 'across']]
  .map(([text, x, y, dir]) => ({ text, x, y, dir }));
const area = (ring) => Math.abs(ring.reduce((sum, [x, y], i) => { const [u, v] = ring[(i + 1) % ring.length]; return sum + x * v - u * y; }, 0)) / 2;

test('a solid piece is one outside cut, its openings, and a line at every joint', () => {
  const board = settingsFromValues(390, 390, 36, 2), { cells, conflicts } = inspect(arranged, board);
  assert.equal(conflicts, 0);
  const { pieces, lines } = solidPiece(cells, board);
  assert.equal(pieces.length, 1);
  assert.equal(pieces[0].length, 2, 'one enclosed opening');
  let joints = 0;
  for (const { x, y } of cells.values()) joints += cells.has(`${x + 1},${y}`) + cells.has(`${x},${y + 1}`);
  assert.equal(lines.length, joints);
  assert.ok(lines.every((line) => area(line) === 2 * 36));
  assert.equal(area(pieces[0][0]) - area(pieces[0][1]), cells.size * 36 * 36 + joints * 2 * 36);

  const shapes = vectorShapes(arranged, board, { solid: true }), layers = layersFor({ solid: true, gap: 2 });
  assert.deepEqual(layers.map(({ name, mode }) => [name, mode]), [[LAYERS.letters, 'score'], [LAYERS.lines, 'engrave'], [LAYERS.piece, 'cut']]);
  assert.equal(shapes.filter((shape) => shape.layer === LAYERS.piece).length, 1);
  assert.ok(!shapes.some((shape) => shape.layer === LAYERS.tiles));
  // Every engraved gap is a closed box that crosses the cut edge at both ends, by up to 1 mm.
  const gaps = shapes.filter((shape) => shape.layer === LAYERS.lines);
  assert.equal(gaps.length, joints);
  for (const { closed, rings: [ring] } of gaps) {
    assert.ok(closed);
    assert.equal(ring.length, 4);
    assert.equal(area(ring), 2 * 38);
  }
  const xs = pointsOf(shapes).map(([x]) => x);
  assert.ok(Math.min(...xs) >= 0 && Math.max(...xs) <= 390);
});

test('a solid piece with no gap has thin lines, and blocks and loose words are handled', () => {
  const tight = settingsFromValues(100, 100, 10, 0), at = (list) => new Map(list.map(([x, y]) => [`${x},${y}`, { x, y }]));
  const block = solidPiece(at([[0, 0], [1, 0], [0, 1], [1, 1]]), tight);
  assert.deepEqual([block.pieces.length, block.pieces[0].length, area(block.pieces[0][0]), block.pieces[0][0].length, block.lines.length], [1, 1, 400, 4, 4]);
  const wide = solidPiece(at([[0, 0], [1, 0], [0, 1], [1, 1]]), { tile: 10, gap: 2 });
  assert.equal(area(wide.pieces[0][0]), 22 * 22);
  assert.equal(wide.lines.reduce((sum, line) => sum + area(line), 0), 22 * 22 - 400);
  const past = solidPiece(at([[0, 0], [1, 0], [0, 1], [1, 1]]), { tile: 10, gap: 2 }, 1);
  assert.equal(past.lines.reduce((sum, line) => sum + area(line), 0), 22 * 22 - 400 + 4 * 2, 'only the four outer ends run over');
  assert.equal(solidPiece(at([[0, 0], [2, 0]]), tight).pieces.length, 2);
  assert.equal(solidPiece(at([[0, 0], [1, 1]]), tight).pieces.length, 2, 'a corner does not hold two tiles together');
  // A ring of tiles with another tile alone in the middle: the opening belongs to the ring.
  const ring = []; for (let i = 0; i < 5; i++) ring.push([i, 0], [i, 4], [0, i], [4, i]);
  const nested = solidPiece(at([...ring, [2, 2]]), { tile: 10, gap: 2 }).pieces.sort((a, b) => b.length - a.length);
  assert.deepEqual(nested.map((piece) => piece.length), [2, 1]);
  assert.equal(area(nested[0][0]), 58 * 58);
  assert.equal(layersFor({ solid: true, gap: 0 })[1].mode, 'score');
});

/** A test font: every letter is two overlapping bars, and O has a hole. */
function testFont(characters = LETTERS + DIGITS, hanging = '') {
  const box = (path, x0, y0, x1, y1, hole) => {
    const corners = [[x0, y0], [x0, y1], [x1, y1], [x1, y0]]; if (hole) corners.reverse();
    corners.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y))); path.close();
  };
  const glyphs = [new Glyph({ name: '.notdef', advanceWidth: 600, path: new Path() })];
  for (const character of characters) {
    const path = new Path();
    if (character === 'O') { box(path, 50, 0, 550, 700); box(path, 200, 150, 400, 550, true); } else { const low = hanging.includes(character) ? -200 : 0; box(path, 50, low, 200, 700); box(path, 50, low, 500, low + 150); }
    glyphs.push(new Glyph({ name: `g${character}`, unicode: character.charCodeAt(0), advanceWidth: 600, path }));
  }
  return parse(new Font({ familyName: 'Test', styleName: 'Regular', unitsPerEm: 1000, ascender: 800, descender: -200, glyphs }).toArrayBuffer());
}

test('letters from a font are filled outlines that join overlaps and keep holes', () => {
  const plain = fontLetters(testFont()), bold = fontLetters(testFont(), 'bold');
  assert.ok(plain.filled);
  assert.deepEqual(plain.glyphs.L.map((group) => group.length), [1]);
  assert.deepEqual(plain.glyphs.O.map((group) => group.length), [2]);
  const ink = (set) => area(set.glyphs.O[0][0]) - area(set.glyphs.O[0][1]);
  assert.ok(ink(bold) > ink(plain) * 1.15);
  assert.throws(() => fontLetters(testFont(LETTERS)), /capital letters and numbers/);
  const shapes = vectorShapes(autoLayout(family, settings), settings, { letters: plain, points: true });
  assert.ok(shapes.filter((shape) => shape.layer === LAYERS.filled).every((shape) => shape.closed));
  assert.deepEqual(layersFor({ filled: true })[0], { name: LAYERS.filled, mode: 'engrave' });
  assert.equal(tooMuch(shapes), null);
  assert.match(tooMuch(Array(2001).fill(shapes[0])), /too detailed/);
});

test('every weight keeps letters and point values on the tile and apart', () => {
  const sets = [...WEIGHTS.filter((w) => w.line !== undefined).map((w) => lineLetters(w.id)), ...WEIGHTS.map((w) => fontLetters(testFont(), w.id))];
  assert.deepEqual(sets.slice(0, 4).map((set) => set.filled), [false, true, true, true]);
  for (const set of sets) for (const letter of LETTERS) {
    const only = tileLetter(set, letter, null, 0, 0, 20), both = tileLetter(set, letter, POINTS[letter], 0, 0, 20);
    assert.ok([...only, ...both].flat(2).every(([x, y]) => x > 1 && x < 19 && y > 1 && y < 19), letter);
    const letterRings = both.slice(0, set.glyphs[letter].length).flat(2), digitRings = both.slice(set.glyphs[letter].length).flat(2);
    assert.ok(Math.max(...digitRings.map(([, y]) => y)) < Math.min(...letterRings.map(([, y]) => y)), letter);
    assert.ok(packGroups(both).every((rings) => rings.length <= 12));
  }
});

const extent = (groups) => { const p = groups.flat(2), xs = p.map(([x]) => x), ys = p.map(([, y]) => y); return { left: Math.min(...xs), right: Math.max(...xs), low: Math.min(...ys), high: Math.max(...ys) }; };

test('a font with a hanging J and Q lines up like any other', () => {
  const plain = fontLetters(testFont()), hanging = fontLetters(testFont(undefined, 'JQ'));
  const letter = (set, character, value) => extent(tileLetter(set, character, value, 0, 0, 100).slice(0, set.glyphs[character].length));
  for (const value of [null, 1, 10]) for (const character of 'HAMN') {
    const a = letter(plain, character, value), b = letter(hanging, character, value);
    assert.deepEqual(b, a);
    assert.ok(Math.abs((a.left + a.right) / 2 - 50) < 0.01);
    if (value === null) assert.ok(Math.abs((a.low + a.high) / 2 - 50) < 0.01);
  }
  // The hanging letters keep the baseline where there is room, and stay clear of the number.
  assert.ok(letter(hanging, 'J', null).low < letter(hanging, 'H', null).low);
  for (const value of [8, 10]) {
    const all = tileLetter(hanging, 'Q', value, 0, 0, 100), number = extent(all.slice(1));
    const main = extent(all.slice(0, 1));
    assert.ok(main.low > number.high || main.right < number.left);
    assert.ok(Math.abs(extent(all.slice(0, 1)).high - letter(hanging, 'H', value).high) < 0.01);
    assert.ok(!touchesValue(hanging, 'Q', value, NO_ADJUST));
  }
});

test('letters can be moved and sized by hand, but never leave the tile', () => {
  const set = lineLetters(), at = (adjust, value = null, letter = 'H') => extent(tileLetter(set, letter, value, 0, 0, 100, { ...NO_ADJUST, ...adjust }).slice(0, 1));
  const start = at({}), near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`);
  near(at({ y: 10 }).low, start.low + 10); near(at({ y: -10 }).high, start.high - 10); near(at({ x: 10 }).left, start.left + 10);
  near(at({ size: 50 }).high - at({ size: 50 }).low, (start.high - start.low) / 2);
  near((at({ size: 120 }).low + at({ size: 120 }).high) / 2, 50);
  for (const size of [50, 100, 150]) for (const x of [-25, 0, 25]) for (const y of [-25, 0, 25]) for (const value of [null, 10]) for (const letter of LETTERS) {
    const box = at({ size, x, y }, value, letter);
    assert.ok(box.left >= 3.9 && box.low >= 3.9 && box.right <= 96.1 && box.high <= 96.1 && box.high > box.low, `${letter} ${size} ${x} ${y}`);
  }
  assert.ok(touchesValue(set, 'Q', 10, { size: 150, x: 0, y: -25 }));
  assert.ok(![...LETTERS].some((letter) => touchesValue(set, letter, POINTS[letter], NO_ADJUST)));
});

test('a blank tile is cut but has no letter or points, in every layout', () => {
  assert.deepEqual(namesFromText('Mary_Ann\n_\n__'), ['MARY_ANN', '_', '__']);
  assert.throws(() => namesFromText('A'), /_ for a blank/);
  const names = ['MARY_ANN', 'JOHN', '_', '_'];
  for (const [words, more] of [[autoLayout(names, settings), {}], [tileRows(names, settings), {}], [autoLayout(names, settings), { solid: true }]]) {
    const { cells, conflicts, outside } = inspect(words, settings), blanks = [...cells.values()].filter((cell) => cell.letter === '_').length;
    assert.deepEqual([conflicts, outside, blanks], [0, 0, 3]);
    assert.deepEqual(words.map((word) => word.text), names);
    const shapes = vectorShapes(words, settings, { ...more, points: true });
    assert.equal(shapes.filter((shape) => shape.layer === LAYERS.letters).length, cells.size - 3);
    if (!more.solid) assert.equal(shapes.filter((shape) => shape.layer === LAYERS.tiles).length, cells.size);
  }
  assert.equal(groupCount(autoLayout(names, settings)), 1, 'extra blanks are not separate names');
  assert.equal(autoLayout(['_', '_'], settings).length, 2);
  assert.equal(biggestTile(names, 'crossword', { width: 260, height: 260, gap: 2 }), biggestTile(names.slice(0, 2), 'crossword', { width: 260, height: 260, gap: 2 }));
});

test('extra blank tiles come and go without moving the names', () => {
  const words = autoLayout(['ANNA', 'LIAM'], settings), more = keepWords(words, ['ANNA', '_', 'LIAM', '__'], settings);
  assert.deepEqual([more[0], more[2]], words);
  const { conflicts, outside, cells } = inspect(more, settings);
  assert.deepEqual([conflicts, outside, cells.size], [0, 0, 10]);
  assert.deepEqual(keepWords(more, ['ANNA', 'LIAM'], settings), words);
  assert.equal(keepWords(words, ['ANNA', 'LIAM', 'NOAH'], settings), null);
  assert.equal(keepWords(words, ['AN_NA', 'LIAM'], settings), null);
  // A blank joins two words that do not touch, but cannot lie on another tile.
  const apart = [{ text: 'BOB', x: 0, y: 0, dir: 'across' }, { text: 'TED', x: 4, y: 0, dir: 'across' }], at = (x) => [...apart, { text: '_', x, y: 0, dir: 'across' }];
  assert.equal(solidPiece(inspect(at(3), settings).cells, settings).pieces.length, 1);
  assert.equal(inspect(at(2), settings).conflicts, 1);
  assert.equal(inspect([{ text: 'A_A', x: 0, y: 0, dir: 'down' }, { text: '_', x: 0, y: 1, dir: 'across' }], settings).conflicts, 1);
});

test('a row of blanks crosses a blank in a name', () => {
  const cross = [{ text: 'ALY_K', x: 5, y: 0, dir: 'down' }, { text: '____', x: 2, y: 3, dir: 'across' }];
  assert.deepEqual([inspect(cross, settings).conflicts, inspect(cross, settings).cells.size], [0, 8]);
  assert.equal(solidPiece(inspect(cross, settings).cells, settings).pieces.length, 1);
  assert.equal(inspect([cross[0], { ...cross[1], y: 2 }], settings).conflicts, 1, 'but not a letter');
  // Automatic layouts join them, for a new layout and when the row is added later.
  const names = ['MARIO', 'MICHELE', 'KYLA', 'DAVID', 'ALY_K', 'KYSON'], board = settingsFromValues(390, 390, 20, 2);
  const all = autoLayout([...names, '____'], board), before = autoLayout(names, board), later = keepWords(before, [...names, '____'], board);
  assert.deepEqual(later.slice(0, 6), before);
  for (const words of [all, later]) {
    const { conflicts, outside } = inspect(words, board);
    assert.deepEqual([conflicts, outside, groupCount(words, true)], [0, 0, 1]);
  }
  // Names that only meet through a row of blanks are joined.
  assert.equal(groupCount([{ text: 'A_A', x: 0, y: 0, dir: 'down' }, { text: 'B_B', x: 2, y: 0, dir: 'down' }, { text: '___', x: 0, y: 1, dir: 'across' }]), 1);
});

test('the number on a tile can be changed, also to 0 or none, and crossing words share it', () => {
  assert.deepEqual([{ letter: 'K' }, { letter: 'K', value: '0' }, { letter: 'K', value: '' }, { letter: '_' }, { letter: '_', value: '7' }].map((cell) => tileValue(cell, true)), ['5', '0', null, null, '7']);
  assert.deepEqual([{ letter: 'K' }, { letter: '_', value: '0' }].map((cell) => tileValue(cell, false)), [null, '0']);
  const words = [{ text: 'ALY_K', x: 5, y: 0, dir: 'down' }, { text: '____', x: 2, y: 3, dir: 'across', values: { 0: '2', 1: '0', 2: '2', 3: '7' } }];
  assert.equal(inspect(words, settings).cells.get('5,3').value, '7');
  const letters = vectorShapes(words, settings).filter((shape) => shape.layer === LAYERS.letters);
  assert.equal(letters.length, 8, 'four letters and four numbers');
  for (const set of [lineLetters(), fontLetters(testFont())]) for (const digit of DIGITS) {
    const box = extent(tileLetter(set, null, digit, 0, 0, 100));
    assert.ok(box.left > 50 && box.right < 96 && box.low > 4 && box.high < 30);
  }
  const moved = carryValues(words, autoLayout(['____', 'ALY_K'], settings));
  assert.deepEqual(moved.map((word) => word.values), [words[1].values, undefined]);
});

test('the layout slides over when a row of blanks needs room at the edge', () => {
  const board = settingsFromValues(100, 100, 18, 2), words = [{ text: 'ALY_K', x: 0, y: 0, dir: 'down' }, { text: 'KYS', x: 0, y: 4, dir: 'across' }];
  const [name, , row] = keepWords(words, ['ALY_K', 'KYS', '__'], board);
  assert.deepEqual([name.x, name.y, row.x, row.y, row.dir], [1, 0, 0, 3, 'across']);
});

test('a word rotates around the tile that is held, and stays on the grid', () => {
  const word = { text: 'KYSON', x: 3, y: 5, dir: 'across', values: { 0: '7' } };
  const down = rotated(word, 2, settings);
  assert.deepEqual(down, { ...word, x: 5, y: 3, dir: 'down' });
  assert.deepEqual(rotated(down, 2, settings), word);
  assert.deepEqual([rotated({ ...word, y: 0 }, 4, settings).y, rotated({ ...word, y: 12 }, 0, settings).y], [0, settings.rows - 5]);
  const side = rotated({ ...word, x: 12, dir: 'down' }, 0, settings);
  assert.deepEqual([side.x, side.y], [settings.cols - 5, 5]);
});

test('lists different layouts that join the names equally well, best first', () => {
  const names = ['KYLA', 'KYSON', 'ALY_K', 'DAVID', 'MARIO', 'MICHELE'];
  for (const board of [settingsFromValues(390, 390, 20, 2), settingsFromValues(390, 390, 18, 2, 'circle')]) {
    const list = autoLayouts(names, board);
    assert.ok(list.length > 5 && list.length <= 50);
    assert.equal(new Set(list.map(layoutKey)).size, list.length, 'no layout twice');
    assert.deepEqual(list[0], autoLayout(names, board));
    assert.deepEqual(autoLayouts(names, board), list, 'the same list every time');
    const size = (words) => { const c = [...inspect(words, board).cells.values()], span = (k) => Math.max(...c.map((p) => p[k])) - Math.min(...c.map((p) => p[k])) + 1; return span('x') * span('y'); };
    list.forEach((words, i) => {
      const { conflicts, outside } = inspect(words, board);
      assert.deepEqual([conflicts, outside, groupCount(words)], [0, 0, 1]);
      assert.deepEqual(words.map((word) => word.text), names);
      if (i) assert.ok(size(words) >= size(list[i - 1]));
    });
  }
  assert.equal(layoutKey([{ text: 'A_', x: 3, y: 4, dir: 'down' }]), layoutKey([{ text: 'A_', x: 0, y: 1, dir: 'down', values: { 0: '3' } }]));
});
