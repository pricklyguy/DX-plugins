import { BLANK, validName, namesFromText, settingsFromValues, autoLayouts, layoutKey, centered, keepWords, tileRows, inspect, groupCount, wordCells, vectorShapes, tileValue, carryValues, rotated, placeOnPage, layersFor, layerWarnings, solidPiece, tooMuch, biggestTile, LAYERS } from '../layout.mjs';
import { WEIGHTS, NO_ADJUST, lineLetters, fontLetters, touchesValue } from '../letters.mjs';
import { fontsProblem, fontsAllowed, listFonts, readFont } from './fonts.mjs';
import { SHAPES, shapeOutline, selectedShape } from '../shapes.mjs';

const $ = (id) => document.getElementById(id);
const STORE = 'crossword-tiles:setup';
let words = [], settings = null, selected = 0, design = null, drag = null, waiting = null;
let arrangedText = '', boardEdited = false, failure = '', notice = '';
let shape = 'rectangle', own = null;   // `own` is the shape selected in Design, used when `shape` is 'own'
// The crossword layouts to step through. `key` is how one looked when it was made; `waiting` holds ones that do not fit right now.
let choices = { names: null, grid: '', list: [], at: 0, waiting: [] };
let families = new Map(), picked = { font: '', style: '', weight: 'normal' }, letters = lineLetters(), fontTurn = 0, adjust = { ...NO_ADJUST };
const svgNS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}) => { const node = document.createElementNS(svgNS, tag); for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value)); return node; };
const status = (message, kind = '') => { $('status').textContent = message; $('status').className = kind; };
const mode = () => document.querySelector('input[name=mode]:checked').value;
const pitch = () => settings.tile + settings.gap;
const point = (event) => { const p = $('preview').createSVGPoint(); p.x = event.clientX; p.y = event.clientY; return p.matrixTransform($('preview').getScreenCTM().inverse()); };
const board = () => shape === 'own' ? { width: own.width, height: own.height, shape: own.rings } : { width: $('width').value, height: $('height').value, shape };
// The part of the board on screen: `zoom` 1 shows all of it, and x, y is the middle of the picture in mm.
let view = { zoom: 1, x: 0, y: 0, width: 0, height: 0 }, pan = null;
const MAX_ZOOM = 20;

function showView() {
  const { width, height } = settings;
  if (view.width !== width || view.height !== height) view = { zoom: 1, x: width / 2, y: height / 2, width, height };
  const w = (width + 2) / view.zoom, h = (height + 2) / view.zoom;
  $('preview').setAttribute('viewBox', `${view.x - w / 2} ${view.y - h / 2} ${w} ${h}`);
  $('zoomOut').disabled = $('zoomFit').disabled = view.zoom === 1;
  $('zoomIn').disabled = view.zoom === MAX_ZOOM;
}

/** Zoom, keeping the place `at` (in mm) where it is on screen. All the way out always shows the whole board. */
function zoomTo(zoom, at = view) {
  if (!settings) return;
  const { width, height } = settings, next = Math.min(MAX_ZOOM, zoom < 1.01 ? 1 : zoom), k = view.zoom / next;
  moveTo(next === 1 ? width / 2 : at.x + (view.x - at.x) * k, next === 1 ? height / 2 : at.y + (view.y - at.y) * k, next);
}

/** Put this place in the middle, without losing the board off the side. */
function moveTo(x, y, zoom = view.zoom) {
  const { width, height } = settings;
  view = { ...view, zoom, x: Math.min(width, Math.max(0, x)), y: Math.min(height, Math.max(0, y)) };
  showView();
}

const readSettings = () => { const b = board(); return settingsFromValues(b.width, b.height, $('tile').value, $('gap').value, b.shape); };
const cutOutline = () => shape !== 'own' && $('outline').checked;
/** Everything besides the words that decides what is drawn and sent. */
const look = () => ({ boardOutline: cutOutline(), points: $('points').checked, solid: mode() === 'solid', letters, adjust });
const layers = () => layersFor({ ...look(), filled: letters.filled, gap: settings.gap });
/** A shape taken from Design is already in place, so the tiles go right inside it. */
const placement = () => shape === 'own' ? { x: own.x, y: own.y, state: 'ok' } : placeOnPage(words, settings, design, cutOutline());

function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify({
      names: $('names').value, mode: mode(), shape: shape === 'own' ? 'rectangle' : shape, points: $('points').checked, outline: $('outline').checked,
      letters: picked, adjust, tile: $('tile').value, gap: $('gap').value, board: boardEdited ? [$('width').value, $('height').value] : null, arrangedText, words,
    }));
  } catch { /* storage can be off; the plugin still works */ }
}

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    if (typeof saved?.names !== 'string') return;
    $('names').value = saved.names;
    $({ tiles: 'modeTiles', solid: 'modeSolid' }[saved.mode] ?? 'modeCrossword').checked = true;
    if (['font', 'style', 'weight'].every((key) => typeof saved.letters?.[key] === 'string')) picked = { font: saved.letters.font, style: saved.letters.style, weight: saved.letters.weight };
    if (saved.adjust && Object.keys(NO_ADJUST).every((key) => Number.isFinite(saved.adjust[key]))) adjust = { size: saved.adjust.size, x: saved.adjust.x, y: saved.adjust.y };
    if (SHAPES.some((s) => s.id === saved.shape)) shape = saved.shape;
    $('points').checked = !!saved.points; $('outline').checked = !!saved.outline;
    $('tile').value = saved.tile; $('gap').value = saved.gap;
    if (Array.isArray(saved.board)) { boardEdited = true; [$('width').value, $('height').value] = saved.board; }
    const good = Array.isArray(saved.words) && saved.words.every((w) => validName(w?.text) && Number.isInteger(w.x) && Number.isInteger(w.y) && ['across', 'down'].includes(w.dir)
      && Object.values(w.values ?? {}).every((value) => /^\d{0,2}$/.test(value)));
    if (good && saved.arrangedText === saved.names) { words = saved.words; arrangedText = saved.arrangedText; if (saved.mode !== 'tiles') choices.list = [{ words, key: '' }]; }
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
  if (mode() === 'solid') {
    const { pieces } = solidPiece(review.cells, settings);
    if (pieces.length > 1) notes.push(`This makes ${pieces.length} separate pieces. Drag words until they all touch, use smaller tiles, or try another layout.`);
  } else if (mode() === 'crossword' && groupCount(words) > 1) notes.push(`The names form ${groupCount(words)} separate groups. Drag words together, use smaller tiles, or try another layout.`);
  if ([...review.cells.values()].some((cell) => cell.letter !== BLANK && touchesValue(letters, cell.letter, tileValue(cell, $('points').checked), adjust))) notes.push('Some letters run into their point values. Move them up or make them smaller.');
  if (design) {
    const place = placement();
    if (place.state === 'outside') notes.push(design.bounds ? 'There is no free room on the page, so the shapes will go beside your design. Move them before you run the job.' : 'This is bigger than the page. Use a smaller board or smaller tiles.');
    if (design.page.kind === 'cnc') notes.push('This page is set up for CNC. The layers are made for a laser.');
    notes.push(...layerWarnings(design.layers, layers()));
    if (shape === 'own' && design.layers.some((layer) => layer.name === own.layer && layer.mode === 'cut' && layer.output)) notes.push(`After adding, move the "${own.layer}" layer to the end of the layer list, so your shape is cut last.`);
  }
  return notes.length ? status(notes.join(' '), 'note') : status('Ready to add to Design.', 'good');
}

function draw() {
  const svg = $('preview');
  layoutControls();
  svg.replaceChildren();
  if (!settings || !words.length) { $('count').textContent = ''; check({ conflicts: 0, outside: 0 }); return; }
  const { width, height, tile, insetX, insetY, cols, rows } = settings;
  showView();
  const edge = settings.outline.map((ring) => `M${ring.map(([x, y]) => `${x},${height - y}`).join('L')}Z`).join('');
  svg.append(el('path', { d: edge, class: `board${cutOutline() || shape === 'own' ? '' : ' guide'}`, 'fill-rule': 'evenodd' }));
  const review = inspect(words, settings), solid = mode() === 'solid';
  if (!solid) for (const cell of review.cells.values()) {
    svg.append(el('rect', { x: insetX + cell.x * pitch(), y: insetY + cell.y * pitch(), width: tile, height: tile, class: 'wood' }));
  }
  const kinds = { [LAYERS.piece]: 'wood', [LAYERS.lines]: settings.gap ? 'burn' : 'mark', [LAYERS.filled]: 'burn', [LAYERS.letters]: 'mark' };
  // The wood goes under the marks on it.
  const shapes = vectorShapes(words, settings, { ...look(), boardOutline: false, preview: true }).filter((s) => kinds[s.layer]);
  for (const item of shapes.sort((a, b) => (b.layer === LAYERS.piece) - (a.layer === LAYERS.piece))) {
    const d = item.rings.map((ring) => 'M' + ring.map(([x, y]) => `${x},${height - y}`).join('L') + (item.closed ? 'Z' : '')).join('');
    svg.append(el('path', { d, class: kinds[item.layer], 'fill-rule': 'evenodd' }));
  }
  words.forEach((word, index) => wordCells(word).forEach((cell, at) => {
    if (cell.x < 0 || cell.y < 0 || cell.x >= cols || cell.y >= rows) return;
    const x = insetX + cell.x * pitch(), y = insetY + cell.y * pitch();
    if (index === selected) svg.append(el('rect', { x, y, width: tile, height: tile, class: 'picked' }));
    svg.append(el('rect', { x, y, width: tile, height: tile, class: 'hit', 'data-word': index, 'data-tile': at }));
  }));
  $('count').textContent = `${review.cells.size} tiles · ${cols} × ${rows} grid`;
  check(review);
}

const wordName = ({ text }) => /[^_]/.test(text) ? text : text.length > 1 ? 'the blank tiles' : 'the blank tile';

/** One box for each tile of the selected word, with the number that is on it. */
function valueControls() {
  const word = settings && words[selected];
  $('values').hidden = !word;
  if (!word) return;
  const cells = wordCells(word), found = inspect(words, settings).cells, points = $('points').checked;
  // Words that cross share a tile. Its number is kept with the word it was typed on, so it stays there in a new layout.
  const sharing = (cell) => words.flatMap((w) => wordCells(w).flatMap((c, i) => c.x === cell.x && c.y === cell.y ? [[w, i]] : []));
  const forget = (cell) => { for (const [w, i] of sharing(cell)) if (w.values) { const { [i]: _, ...rest } = w.values; w.values = Object.keys(rest).length ? rest : undefined; } };
  const changed = () => cells.some((cell) => sharing(cell).some(([w, i]) => w.values?.[i] !== undefined));
  $('valuesName').textContent = wordName(word);
  $('valueBoxes').replaceChildren(...cells.map((cell, i) => {
    const label = document.createElement('label'), input = document.createElement('input');
    label.append(cell.letter === BLANK ? '\u00a0' : cell.letter, input);
    input.type = 'text'; input.inputMode = 'numeric'; input.maxLength = 2; input.autocomplete = 'off';
    input.setAttribute('aria-label', `Number on tile ${i + 1}, ${cell.letter === BLANK ? 'blank' : cell.letter}`);
    input.value = tileValue(found.get(`${cell.x},${cell.y}`) ?? cell, points) ?? '';
    input.onfocus = () => input.select();
    input.oninput = () => {
      input.value = input.value.replace(/\D/g, '');
      forget(cell);
      if (input.value !== (tileValue({ letter: cell.letter }, points) ?? '')) word.values = { ...word.values, [i]: input.value };
      $('valuesReset').disabled = !changed();
      draw(); save();
    };
    return label;
  }));
  $('valuesReset').disabled = !changed();
  $('valuesReset').onclick = () => { cells.forEach(forget); valueControls(); draw(); save(); };
}

function wordControls() {
  valueControls();
  $('gapHint').hidden = mode() !== 'solid';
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

/** The layouts to step through are for these names on this grid. */
const gridKey = () => JSON.stringify([settings.cols, settings.rows, settings.mask]);
const listIsCurrent = () => choices.names === $('names').value && choices.grid === gridKey();
const byHand = (choice) => layoutKey(choice.words) !== choice.key;

/** List the layouts again, keeping the one on screen and any that were moved by hand, as long as they still work. */
function listLayouts(names) {
  const now = choices.list[choices.at], grid = gridKey(), moved = choices.grid !== grid, kept = [], waiting = [];
  for (const choice of new Set([...choices.list, ...choices.waiting])) {
    if (choice !== now && !byHand(choice)) continue;
    let own = keepWords(choice.words, names, settings);
    if (!own) continue;
    if (moved && (choice !== now || inspect(own, settings).outside)) own = centered(own, settings);
    // One that does not fit right now comes back when the board has room for it.
    if (inspect(own, settings).outside) waiting.push(choice); else kept.push({ now: choice === now, key: choice.key, words: own });
  }
  let found = [];
  try { found = autoLayouts(names, settings); } catch (error) { if (!kept.length) throw error; }
  const list = found.map((own) => ({ words: own, key: layoutKey(own) }));
  for (const choice of kept.reverse()) {
    const same = list.findIndex((other) => other.key === layoutKey(choice.words));
    if (same < 0) list.unshift(choice); else list[same] = { ...choice, key: list[same].key };
  }
  choices = { names: $('names').value, grid, list, waiting, at: Math.max(0, list.findIndex((choice) => choice.now)) };
  for (const choice of list) delete choice.now;
}

/** Show the layout at this place in the list, with the numbers that are on the tiles now. */
function useLayout(at) {
  const choice = choices.list[at];
  choices.at = at;
  words = choice.words = carryValues(words, choice.words.map(({ values, ...word }) => word));
}

/** Go to the next or previous layout, around and around. */
function step(by) {
  if (mode() === 'tiles' || !words.length || failure || $('names').value !== arrangedText) return arrange();
  notice = '';
  try {
    if (!listIsCurrent()) listLayouts(namesFromText($('names').value));
    const count = choices.list.length;
    if (count > 1) useLayout((choices.at + by + count) % count); else notice = 'This is the only way found to join these names.';
  } catch (error) { failure = error.message; }
  wordControls(); draw(); save();
}

function layoutControls() {
  const shown = mode() !== 'tiles' && words.length > 0;
  $('layouts').hidden = !shown;
  if (!shown) return;
  const listed = settings && listIsCurrent(), now = choices.list[choices.at];
  $('layoutCount').textContent = listed ? `Layout ${choices.at + 1} of ${choices.list.length}${byHand(now) ? ', moved' : ''}` : 'Layouts';
  $('previous').disabled = $('next').disabled = $('names').value !== arrangedText;
  clearTimeout(listing);
  if (!listed) listing = setTimeout(listAgain, 300);
}

/** Count the layouts again after a change that left the words where they are. */
let listing = null;
function listAgain() {
  if (failure || drag || mode() === 'tiles' || $('names').value !== arrangedText || listIsCurrent() || inspect(words, settings).outside) return;
  try { listLayouts(namesFromText($('names').value)); } catch { return; }
  words = choices.list[choices.at].words;
  layoutControls(); save();
}

/** `shrink`: when the names do not fit, use the biggest tiles that do. */
function arrange(shrink = true) {
  notice = '';
  const layOut = () => {
    const names = namesFromText($('names').value);
    settings = readSettings();
    if (mode() === 'tiles') words = carryValues(words, tileRows(names, settings));
    else { if (!listIsCurrent()) listLayouts(names); useLayout(choices.at); }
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
  if (id !== 'rectangle' && id !== 'own' && mode() !== 'solid') $('outline').checked = true;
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

const option = (value, text) => { const node = document.createElement('option'); node.value = value; node.textContent = text; return node; };

function letterControls(message = '') {
  $('font').replaceChildren(option('', 'Single line'), ...[...families.keys()].map((name) => option(name, name)));
  $('font').value = picked.font;
  $('style').replaceChildren(...(families.get(picked.font) ?? []).map(({ style }) => option(style, style)));
  $('style').value = picked.style;
  $('styleRow').hidden = !picked.font;
  $('weight').replaceChildren(...WEIGHTS.filter((w) => picked.font || w.line !== undefined).map((w) => option(w.id, w.name)));
  $('weight').value = picked.weight;
  $('loadFonts').hidden = families.size > 0;
  $('fontHint').textContent = message; $('fontHint').hidden = !message;
}

/** Use these letters. When the font cannot be used, keep the ones on screen and say why. */
async function pickLetters(next) {
  const turn = ++fontTurn;
  let message = '';
  try {
    const faces = families.get(next.font);
    if (next.font && !faces?.some((face) => face.style === next.style)) next = { ...next, style: (faces.find((face) => /^(regular|normal|book|roman)$/i.test(face.style)) ?? faces[0]).style };
    if (!next.font && WEIGHTS.find((w) => w.id === next.weight)?.line === undefined) next = { ...next, weight: 'normal' };
    const made = next.font ? fontLetters(await readFont(faces.find((face) => face.style === next.style)), next.weight, next.style) : lineLetters(next.weight);
    if (turn !== fontTurn) return;
    letters = made; picked = next;
  } catch (error) {
    if (turn !== fontTurn) return;
    message = error.message;
  }
  letterControls(message); draw(); save();
}

async function loadFonts() {
  try { families = await listFonts(); letterControls(); return true; }
  catch (error) { letterControls(error.message); return false; }
}

/** List the computer's fonts if that is already allowed, and bring back the letters of last time. */
async function restoreLetters() {
  const wanted = picked;
  picked = { font: '', style: '', weight: 'normal' };
  letterControls();
  if (await fontsAllowed()) await loadFonts();
  if (!wanted.font) return wanted.weight === 'normal' ? undefined : pickLetters(wanted);
  if (families.has(wanted.font)) return pickLetters(wanted);
  letterControls(`${wanted.font} is not loaded, so the letters are single line for now.`);
}

function adjustControls() {
  for (const key of Object.keys(NO_ADJUST)) { $(`adjust-${key}`).value = adjust[key]; $(`adjust-${key}-value`).textContent = `${adjust[key]}%`; }
  $('adjustReset').disabled = Object.keys(NO_ADJUST).every((key) => adjust[key] === NO_ADJUST[key]);
}
for (const key of Object.keys(NO_ADJUST)) $(`adjust-${key}`).oninput = () => { adjust = { ...adjust, [key]: Number($(`adjust-${key}`).value) }; adjustControls(); draw(); save(); };
$('adjustReset').onclick = () => { adjust = { ...NO_ADJUST }; adjustControls(); draw(); save(); };

$('loadFonts').onclick = async () => { const problem = fontsProblem(); if (problem) letterControls(problem); else if (await loadFonts()) $('font').focus(); };
$('font').onchange = () => pickLetters({ ...picked, font: $('font').value, style: '' });
$('style').onchange = () => pickLetters({ ...picked, style: $('style').value });
$('weight').onchange = () => pickLetters({ ...picked, weight: $('weight').value });

/** Take the colors of DemonX Design, including the light theme and any chosen in Appearance. */
function useAppColors() {
  try {
    const root = parent.document.documentElement, colors = parent.getComputedStyle(root);
    for (const name of ['bg', 'panel', 'panel2', 'line', 'text', 'muted', 'accent', 'accent-text', 'amber', 'danger', 'ok']) {
      const value = colors.getPropertyValue(`--${name}`).trim();
      if (value) document.documentElement.style.setProperty(`--${name}`, value);
    }
    document.documentElement.style.colorScheme = root.dataset.theme === 'light' ? 'light' : 'dark';
  } catch { /* the plugin's own colors are the same dark theme */ }
}

$('fit').onclick = () => {
  try {
    const tile = fittingTile();
    if (!tile) throw new Error('These names do not fit, even with 5 mm tiles. Use a bigger board.');
    $('tile').value = tile; arrange(false);
  } catch (error) { failure = error.message; draw(); }
};
$('arrange').onclick = $('next').onclick = () => step(1);
$('previous').onclick = () => step(-1);
$('names').oninput = () => {
  failure = ''; notice = '';
  try { settings = readSettings(); } catch (error) { failure = error.message; }
  // Blank tiles can come and go without moving the names.
  if (!failure && mode() !== 'tiles' && words.length) try {
    const before = words, kept = keepWords(words, namesFromText($('names').value), settings);
    if (kept) { words = kept; if (choices.list.length) choices.list[choices.at].words = kept; arrangedText = $('names').value; const added = kept.findIndex((word) => !before.includes(word)); selected = Math.max(0, added < 0 ? kept.indexOf(before[selected]) : added); wordControls(); }
  } catch { /* still typing */ }
  draw(); save();
};
$('addBlank').onclick = () => {
  const box = $('names');
  box.setRangeText(BLANK, box.selectionStart, box.selectionEnd, 'end');
  box.focus(); box.oninput();
};
$('tile').onchange = () => resize(false);
$('gap').oninput = () => resize(false);
for (const id of ['width', 'height']) $(id).onchange = () => { boardEdited = true; resize(); };
for (const id of ['modeCrossword', 'modeSolid', 'modeTiles']) $(id).onchange = () => arrange();
for (const id of ['outline', 'points']) $(id).onchange = () => { valueControls(); draw(); save(); };
$('preview').addEventListener('wheel', (event) => {
  if (!settings) return;
  event.preventDefault();
  // A wheel can report lines instead of pixels; one notch is about 100 pixels.
  const turn = Math.max(-600, Math.min(600, event.deltaY * (event.deltaMode ? 33 : 1)));
  zoomTo(view.zoom * Math.exp(-turn * (event.ctrlKey ? 0.01 : 0.002)), point(event));
}, { passive: false });
$('zoomIn').onclick = () => zoomTo(view.zoom * 1.5);
$('zoomOut').onclick = () => zoomTo(view.zoom / 1.5);
$('zoomFit').onclick = () => zoomTo(1);

let held = null;   // the tile that was clicked last; its word turns around it
const hold = (index, tile) => { selected = index; held = { word: words[index], tile }; };
function rotate() {
  const word = words[selected];
  if (!settings || !word) return;
  Object.assign(word, rotated(word, held?.word === word ? held.tile : Math.floor((word.text.length - 1) / 2), settings));
  // Keep following the mouse from here.
  if (drag) drag = { ...drag, x: drag.nowX, y: drag.nowY, wordX: word.x, wordY: word.y, moved: true };
  wordControls(); draw(); save();
}
document.addEventListener('keydown', (event) => {
  if (event.code !== 'Space' || event.ctrlKey || event.altKey || event.metaKey) return;
  // In a box or on a button, the space bar does what it always does.
  if (!drag && ![document.body, $('preview')].includes(document.activeElement)) return;
  event.preventDefault();
  if (!event.repeat) rotate();
});

function closeMenu() {
  if ($('menu').hidden) return;
  if ($('menu').contains(document.activeElement)) $('preview').focus({ preventScroll: true });
  $('menu').hidden = true;
}
$('preview').addEventListener('contextmenu', (event) => {
  if (!settings || !event.target.classList.contains('hit') && !drag) return;
  event.preventDefault();
  if (drag?.moved) return rotate();
  drag = null;
  const p = point(event), x = Math.floor((p.x - settings.insetX) / pitch()), y = Math.floor((p.y - settings.insetY) / pitch());
  // Where words cross, the selected one is meant.
  const on = words.map((word) => wordCells(word).findIndex((cell) => cell.x === x && cell.y === y));
  const index = on[selected] >= 0 ? selected : on.findLastIndex((tile) => tile >= 0);
  if (index < 0) return;
  hold(index, on[index]); wordControls(); draw();
  $('menuName').textContent = wordName(words[index]);
  $('menuReset').disabled = $('valuesReset').disabled;
  const menu = $('menu'); menu.hidden = false;
  menu.style.left = `${Math.max(4, Math.min(event.clientX, innerWidth - menu.offsetWidth - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(event.clientY, innerHeight - menu.offsetHeight - 4))}px`;
  $('menuRotate').focus();
});
$('menuRotate').onclick = () => { closeMenu(); rotate(); };
$('menuNumber').onclick = () => { closeMenu(); $('valueBoxes').querySelectorAll('input')[held.tile]?.focus(); };
$('menuReset').onclick = () => { closeMenu(); $('valuesReset').click(); };
$('menu').addEventListener('contextmenu', (event) => event.preventDefault());
$('menu').addEventListener('keydown', (event) => {
  if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); return closeMenu(); }
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (!step) return;
  event.preventDefault();
  const items = [...$('menu').querySelectorAll('button:enabled')];
  items.at((items.indexOf(document.activeElement) + step) % items.length).focus();
});
document.addEventListener('pointerdown', (event) => { if (!$('menu').contains(event.target)) closeMenu(); }, true);
document.addEventListener('wheel', closeMenu, { passive: true });
window.addEventListener('blur', closeMenu);
window.addEventListener('resize', closeMenu);

$('preview').addEventListener('pointerdown', (event) => {
  if (!settings || drag || pan) return;
  if (event.button === 1 || !event.target.classList.contains('hit')) {
    if (view.zoom === 1 || event.button > 1) return;
    event.preventDefault();
    pan = { x: event.clientX, y: event.clientY, viewX: view.x, viewY: view.y, scale: $('preview').getScreenCTM().a };
    $('preview').setPointerCapture(event.pointerId); $('preview').classList.add('panning');
    return;
  }
  if (event.button) return;
  const index = Number(event.target.getAttribute('data-word'));
  const p = point(event), tile = Number(event.target.getAttribute('data-tile')); hold(index, tile);
  drag = { x: p.x, y: p.y, nowX: p.x, nowY: p.y, wordX: words[index].x, wordY: words[index].y, index, tile };
  $('preview').setPointerCapture(event.pointerId); wordControls(); draw();
});
$('preview').addEventListener('pointermove', (event) => {
  if (pan) return moveTo(pan.viewX - (event.clientX - pan.x) / pan.scale, pan.viewY - (event.clientY - pan.y) / pan.scale);
  if (!drag) return;
  const p = point(event), word = words[drag.index];
  drag.nowX = p.x; drag.nowY = p.y;
  const x = drag.wordX + Math.round((p.x - drag.x) / pitch()), y = drag.wordY + Math.round((p.y - drag.y) / pitch());
  if (x === word.x && y === word.y) return;
  word.x = x; word.y = y; drag.moved = true;
  wordControls(); draw();
});
let tapped = null;   // the last tile clicked without dragging it, to notice a double click
for (const type of ['pointerup', 'pointercancel']) $('preview').addEventListener(type, (event) => {
  pan = null; $('preview').classList.remove('panning');
  if (!drag) return;
  const { index, tile, moved } = drag, double = tapped?.index === index && tapped.tile === tile && event.timeStamp - tapped.time < 450;
  drag = null; save();
  tapped = moved || type === 'pointercancel' ? null : { index, tile, time: event.timeStamp };
  if (tapped && double) $('valueBoxes').querySelectorAll('input')[tile]?.focus();
});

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
      $('width').value = width; $('height').value = height;
      if (started) resize();
    }
    if (started) draw(); else start();
  }
  if (event.data?.type === 'demonx:add-shapes-result' && waiting) {
    stopWaiting();
    if (event.data.ok) parent.postMessage({ type: 'demonx:close' }, location.origin);
    else status(event.data.error || 'Design could not add these vectors.');
  }
});

$('accept').onclick = () => {
  try {
    const { x, y } = placement();
    const shapes = vectorShapes(words, settings, { ...look(), x, y }), problem = tooMuch(shapes);
    if (problem) throw new Error(problem);
    waiting = setTimeout(() => { stopWaiting(); status('DemonX Design did not answer. This version may not accept shapes from plugins yet. Update DemonX Design, then try again.'); }, 5000);
    draw();
    parent.postMessage({ type: 'demonx:add-shapes', layers: layers(), shapes }, location.origin);
  } catch (error) { if (waiting) stopWaiting(); status(error.message); }
};

useAppColors();
load();
shapeButtons();
adjustControls();
// Lay out once the page's size is known; without an answer, use the sizes in the boxes.
let started = false;
function start() {
  if (started) return;
  started = true;
  if (words.length) resize(); else arrange();
}
setTimeout(start, 1000);
parent.postMessage({ type: 'demonx:get-design' }, location.origin);
restoreLetters();
