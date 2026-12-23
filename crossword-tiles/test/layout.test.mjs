import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { namesFromText, settingsFromValues, autoLayout, tileRows, inspect, groupCount, vectorShapes, placeOnPage, layersFor, layerWarnings, biggestTile, LAYERS, POINTS } from '../layout.mjs';
import { SHAPES, shapeOutline, selectedShape, boxInside } from '../shapes.mjs';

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
  assert.deepEqual(layersFor(true).map((layer) => layer.name), [LAYERS.letters, LAYERS.tiles, LAYERS.board]);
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
  assert.match(layerWarnings([layer(LAYERS.tiles, 'cut'), layer(LAYERS.letters, 'score')]).join(), /marked first/);
  assert.match(layerWarnings([layer(LAYERS.tiles, 'cut')]).join(), /marked first/);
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
