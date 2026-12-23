import { namesFromText, settingsFromValues, autoLayout, tileRows, inspect, groupCount, wordCells, vectorShapes, placeOnPage, layersFor, layerWarnings, biggestTile, LAYERS } from '../layout.mjs';
import { SHAPES, shapeOutline, selectedShape } from '../shapes.mjs';

const $ = (id) => document.getElementById(id);
const STORE = 'crossword-tiles:setup';
let words = [], settings = null, selected = 0, design = null, drag = null, waiting = null;
let arrangedText = '', boardEdited = false, seed = 1, failure = '', notice = '';
let shape = 'rectangle', own = null;   // `own` is the shape selected in Design, used when `shape` is 'own'
const svgNS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}) => { const node = document.createElementNS(svgNS, tag); for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value)); return node; };
const status = (message, kind = '') => { $('status').textContent = message; $('status').className = kind; };
const mode = () => document.querySelector('input[name=mode]:checked').value;
const pitch = () => settings.tile + settings.gap;
const point = (event) => { const p = $('preview').createSVGPoint(); p.x = event.clientX; p.y = event.clientY; return p.matrixTransform($('preview').getScreenCTM().inverse()); };
const board = () => shape === 'own' ? { width: own.width, height: own.height, shape: own.rings } : { width: $('width').value, height: $('height').value, shape };
const readSettings = () => { const b = board(); return settingsFromValues(b.width, b.height, $('tile').value, $('gap').value, b.shape); };
const cutOutline = () => shape !== 'own' && $('outline').checked;
/** A shape taken from Design is already in place, so the tiles go right inside it. */
const placement = () => shape === 'own' ? { x: own.x, y: own.y, state: 'ok' } : placeOnPage(words, settings, design, cutOutline());

function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify({
      names: $('names').value, mode: mode(), shape: shape === 'own' ? 'rectangle' : shape, points: $('points').checked, outline: $('outline').checked,
      tile: $('tile').value, gap: $('gap').value, board: boardEdited ? [$('width').value, $('height').value] : null, arrangedText, words,
    }));
  } catch { /* storage can be off; the plugin still works */ }
}

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    if (typeof saved?.names !== 'string') return;
    $('names').value = saved.names;
    $(saved.mode === 'tiles' ? 'modeTiles' : 'modeCrossword').checked = true;
    if (SHAPES.some((s) => s.id === saved.shape)) shape = saved.shape;
    $('points').checked = !!saved.points; $('outline').checked = !!saved.outline;
    $('tile').value = saved.tile; $('gap').value = saved.gap;
    if (Array.isArray(saved.board)) { boardEdited = true; [$('width').value, $('height').value] = saved.board; }
    const good = Array.isArray(saved.words) && saved.words.every((w) => /^[A-Z]{2,18}$/.test(w?.text) && Number.isInteger(w.x) && Number.isInteger(w.y) && ['across', 'down'].includes(w.dir));
    if (good && saved.arrangedText === saved.names) { words = saved.words; arrangedText = saved.arrangedText; }
  } catch { /* start fresh */ }
}

/** The one place that decides what the status says and whether the words can be added. */
function check(review) {
  let problem = failure;
  if (!problem && $('names').value !== arrangedText) problem = 'The names changed. Press Arrange words to update the layout.';
  if (!problem && review.conflicts) problem = `${review.conflicts} ${review.conflicts === 1 ? 'tile overlaps' : 'tiles overlap'} another word.`;
  if (!problem && review.outside) problem = `${review.outside} ${review.outside === 1 ? 'tile is' : 'tiles are'} outside the ${shape === 'rectangle' ? 'board' : 'shape'}.`;
  $('accept').disabled = !!waiting || !!problem || !words.length;
  if (waiting) return status('Adding vectors…');
  if (problem) return status(problem);
  const notes = notice ? [notice] : [];
  const groups = mode() === 'crossword' ? groupCount(words) : 1;
  if (groups > 1) notes.push(`The names form ${groups} separate groups. Drag words together, or press Arrange words to try again.`);
  if (design) {
    const place = placement();
    if (place.state === 'outside') notes.push(design.bounds ? 'There is no free room on the page, so the shapes will go beside your design. Move them before you run the job.' : 'This is bigger than the page. Use a smaller board or smaller tiles.');
    if (design.page.kind === 'cnc') notes.push('This page is set up for CNC. The layers are made for a laser.');
    notes.push(...layerWarnings(design.layers, cutOutline()));
    if (shape === 'own' && design.layers.some((layer) => layer.name === own.layer && layer.mode === 'cut' && layer.output)) notes.push(`After adding, move the "${own.layer}" layer to the end of the layer list, so your shape is cut last.`);
  }
  return notes.length ? status(notes.join(' '), 'note') : status('Ready to add to Design.', 'good');
}

function draw() {
  const svg = $('preview');
  svg.replaceChildren();
  if (!settings || !words.length) { $('count').textContent = ''; check({ conflicts: 0, outside: 0 }); return; }
  const { width, height, tile, insetX, insetY, cols, rows } = settings;
  svg.setAttribute('viewBox', `-1 -1 ${width + 2} ${height + 2}`);
  const edge = settings.outline.map((ring) => `M${ring.map(([x, y]) => `${x},${height - y}`).join('L')}Z`).join('');
  svg.append(el('path', { d: edge, fill: '#fffefa', 'fill-rule': 'evenodd', stroke: '#aa9d86', 'stroke-width': width / 300, ...(cutOutline() || shape === 'own' ? {} : { 'stroke-dasharray': `${width / 60} ${width / 90}` }) }));
  const review = inspect(words, settings);
  for (const cell of review.cells.values()) {
    svg.append(el('rect', { x: insetX + cell.x * pitch(), y: insetY + cell.y * pitch(), width: tile, height: tile, fill: '#dbbd8e', stroke: '#795b3b', 'stroke-width': 0.5 }));
  }
  for (const shape of vectorShapes(words, settings, { points: $('points').checked, preview: true }).filter((s) => s.layer === LAYERS.letters)) {
    const d = shape.rings.map((ring) => 'M' + ring.map(([x, y]) => `${x},${height - y}`).join('L')).join('');
    svg.append(el('path', { d, fill: 'none', stroke: '#382c21', 'stroke-width': Math.max(0.3, tile * 0.025), 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  }
  words.forEach((word, index) => wordCells(word).forEach((cell) => {
    if (cell.x < 0 || cell.y < 0 || cell.x >= cols || cell.y >= rows) return;
    const x = insetX + cell.x * pitch(), y = insetY + cell.y * pitch();
    if (index === selected) svg.append(el('rect', { x: x - 0.6, y: y - 0.6, width: tile + 1.2, height: tile + 1.2, fill: 'none', stroke: '#bd4f25', 'stroke-width': 1.2, 'pointer-events': 'none' }));
    svg.append(el('rect', { x, y, width: tile, height: tile, class: 'hit', 'data-word': index }));
  }));
  $('count').textContent = `${review.cells.size} tiles · ${cols} × ${rows} grid`;
  check(review);
}

function wordControls() {
  $('wordList').replaceChildren();
  if (!settings || !words.length) return;
  const loose = mode() === 'tiles';
  const head = document.createElement('div'); head.className = `word head${loose ? ' loose' : ''}`;
  for (const text of ['Name', ...(loose ? [] : ['Direction']), 'Column', 'Row']) { const cell = document.createElement('span'); cell.textContent = text; head.append(cell); }
  $('wordList').append(head);
  words.forEach((word, i) => {
    const row = document.createElement('div'); row.className = `word${loose ? ' loose' : ''}${i === selected ? ' selected' : ''}`;
    const change = () => { selected = i; wordControls(); draw(); save(); };
    const label = document.createElement('strong'); label.textContent = word.text; label.title = 'Select this word'; label.onclick = change;
    row.append(label);
    if (!loose) {
      const direction = document.createElement('select'); direction.setAttribute('aria-label', `${word.text} direction`);
      for (const value of ['across', 'down']) { const option = document.createElement('option'); option.value = value; option.textContent = value === 'across' ? 'Across' : 'Down'; direction.append(option); }
      direction.value = word.dir; direction.onchange = () => { word.dir = direction.value; change(); };
      row.append(direction);
    }
    for (const [key, count] of [['x', settings.cols], ['y', settings.rows]]) {
      const input = document.createElement('input'); input.type = 'number'; input.min = '1'; input.max = String(count); input.value = word[key] + 1;
      input.setAttribute('aria-label', `${word.text} ${key === 'x' ? 'column' : 'row'}`);
      input.onchange = () => { word[key] = Math.min(count, Math.max(1, Math.round(Number(input.value)) || 1)) - 1; change(); };
      row.append(input);
    }
    $('wordList').append(row);
  });
}

/** `shrink`: when the names do not fit, use the biggest tiles that do. */
function arrange(shrink = true) {
  notice = '';
  const layOut = () => {
    const names = namesFromText($('names').value);
    settings = readSettings();
    words = mode() === 'tiles' ? tileRows(names, settings) : autoLayout(names, settings, seed);
    arrangedText = $('names').value; selected = 0; failure = '';
  };
  try {
    try { layOut(); } catch (error) {
      const tile = shrink && error.tooBig && fittingTile();
      if (!tile || tile >= Number($('tile').value)) throw error;
      $('tile').value = tile; layOut();
      notice = `Tiles are now ${tile} mm, so every name fits.`;
    }
  } catch (error) { failure = error.message; }
  wordControls(); draw(); save();
}

function fittingTile() {
  const { width, height, shape: outline } = board();
  return biggestTile(namesFromText($('names').value), mode(), { width: Number(width), height: Number(height), gap: Number($('gap').value), shape: outline });
}

function pickShape(id) {
  shape = id;
  if (id !== 'rectangle' && id !== 'own') $('outline').checked = true;
  shapeButtons(); arrange();
}

function shapeButtons() {
  const choices = SHAPES.map((s) => ({ id: s.id, name: s.name, rings: shapeOutline(s.id, 34, 26), size: [34, 26] }));
  choices.push({ id: 'own', name: 'My shape', rings: own?.rings, size: own && [own.width, own.height] });
  $('shapes').replaceChildren(...choices.map(({ id, name, rings, size }) => {
    const button = document.createElement('button'); button.type = 'button'; button.setAttribute('aria-pressed', String(id === shape));
    if (rings) {
      const [w, h] = size, icon = el('svg', { viewBox: `${-w * 0.04} ${-h * 0.04} ${w * 1.08} ${h * 1.08}`, 'aria-hidden': 'true' });
      icon.append(el('path', { d: rings.map((ring) => `M${ring.map(([x, y]) => `${x},${h - y}`).join('L')}Z`).join(''), 'fill-rule': 'evenodd' }));
      button.append(icon);
    } else button.disabled = true;
    button.append(name); button.onclick = () => pickShape(id);
    return button;
  }));
  $('ownHint').hidden = !!own;
  for (const id of ['width', 'height', 'outline']) $(id).disabled = shape === 'own';
}

/** New sizes keep the words where they are while they still fit. */
function resize(shrink = true) {
  notice = '';
  try {
    settings = readSettings(); failure = '';
    if (mode() === 'tiles' || !words.length || inspect(words, settings).outside) { if ($('names').value === arrangedText || !words.length) return arrange(shrink); }
  } catch (error) {
    if (shrink && error.tooBig) return arrange();
    failure = error.message;
  }
  wordControls(); draw(); save();
}

$('fit').onclick = () => {
  try {
    const tile = fittingTile();
    if (!tile) throw new Error('These names do not fit, even with 5 mm tiles. Use a bigger board.');
    $('tile').value = tile; arrange(false);
  } catch (error) { failure = error.message; draw(); }
};
$('arrange').onclick = () => { seed++; arrange(); };
$('names').oninput = () => { failure = ''; notice = ''; try { settings = readSettings(); } catch (error) { failure = error.message; } draw(); save(); };
for (const id of ['tile', 'gap']) $(id).onchange = () => resize(false);
for (const id of ['width', 'height']) $(id).onchange = () => { boardEdited = true; resize(); };
for (const id of ['modeCrossword', 'modeTiles']) $(id).onchange = () => arrange();
for (const id of ['outline', 'points']) $(id).onchange = () => { draw(); save(); };
$('preview').addEventListener('pointerdown', (event) => {
  if (!event.target.classList.contains('hit')) return;
  const index = Number(event.target.getAttribute('data-word'));
  selected = index; const p = point(event); drag = { x: p.x, y: p.y, wordX: words[index].x, wordY: words[index].y, index };
  $('preview').setPointerCapture(event.pointerId); wordControls(); draw();
});
$('preview').addEventListener('pointermove', (event) => {
  if (!drag) return;
  const p = point(event), word = words[drag.index];
  const x = drag.wordX + Math.round((p.x - drag.x) / pitch()), y = drag.wordY + Math.round((p.y - drag.y) / pitch());
  if (x === word.x && y === word.y) return;
  word.x = x; word.y = y;
  wordControls(); draw();
});
for (const type of ['pointerup', 'pointercancel']) $('preview').addEventListener(type, () => { if (drag) { drag = null; save(); } });

function stopWaiting() { clearTimeout(waiting); waiting = null; draw(); }

window.addEventListener('message', (event) => {
  if (event.source !== parent || event.origin !== location.origin) return;
  if (event.data?.type === 'demonx:design') {
    design = event.data;
    own = selectedShape(design);
    if (shape === 'own' && !own) shape = 'rectangle';
    shapeButtons();
    const { kind } = design.page;
    // Start a little inside the page, so an outline is not cut along its very edge.
    const [width, height] = [design.page.width, design.page.height].map((side) => side > 60 ? side - 10 : side);
    if (!boardEdited && (kind === 'laser' || kind === 'canvas') && (Number($('width').value) !== width || Number($('height').value) !== height)) {
      $('width').value = width; $('height').value = height; resize();
    } else draw();
  }
  if (event.data?.type === 'demonx:add-shapes-result' && waiting) {
    stopWaiting();
    if (event.data.ok) parent.postMessage({ type: 'demonx:close' }, location.origin);
    else status(event.data.error || 'Design could not add these vectors.');
  }
});

$('accept').onclick = () => {
  try {
    const boardOutline = cutOutline(), { x, y } = placement();
    const shapes = vectorShapes(words, settings, { x, y, boardOutline, points: $('points').checked });
    waiting = setTimeout(() => { stopWaiting(); status('DemonX Design did not answer. This version may not accept shapes from plugins yet. Update DemonX Design, then try again.'); }, 5000);
    draw();
    parent.postMessage({ type: 'demonx:add-shapes', layers: layersFor(boardOutline), shapes }, location.origin);
  } catch (error) { if (waiting) stopWaiting(); status(error.message); }
};

load();
shapeButtons();
if (words.length) resize(); else arrange();
parent.postMessage({ type: 'demonx:get-design' }, location.origin);
