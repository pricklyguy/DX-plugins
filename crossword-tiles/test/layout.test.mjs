import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { namesFromText, settingsFromValues, autoLayout, inspect, vectorShapes } from '../layout.mjs';

test('arranges crossing names into unique tiles and real vector paths', () => {
  const settings = settingsFromValues(260, 18, 2);
  const words = autoLayout(namesFromText('MARLOWE\nCHARLIE\nDANIEL\nSALVADOR'), settings.grid);
  const review = inspect(words, settings.grid);
  assert.equal(review.conflicts, 0);
  assert.equal(review.outside, 0);
  assert.ok(review.cells.size < words.reduce((n, word) => n + word.text.length, 0), 'at least one letter crosses');
  const shapes = vectorShapes(words, settings, 10, 20, true);
  assert.equal(shapes.length, review.cells.size * 2 + 1);
  assert.equal(shapes.filter((shape) => shape.layer === 'Crossword letters').length, review.cells.size);
  assert.ok(shapes.every((shape) => shape.rings.every((ring) => ring.every(([x, y]) => x >= 10 && x <= 270 && y >= 20 && y <= 280))));
});

test('rejects bad words, collisions, and tiles outside the board', () => {
  assert.throws(() => namesFromText('Mary Jane'), /letters/);
  assert.throws(() => autoLayout(['A'.repeat(18)], 10), /longer/);
  const settings = settingsFromValues(100, 10, 2);
  const words = [{ text: 'ANNA', x: 0, y: 0, dir: 'across' }, { text: 'BOB', x: 1, y: 0, dir: 'down' }];
  assert.equal(inspect(words, settings.grid).conflicts, 1);
  assert.throws(() => vectorShapes(words, settings), /conflicting/);
  words[1].x = -1;
  assert.ok(inspect(words, settings.grid).outside > 0);
});
