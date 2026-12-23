import { namesFromText, settingsFromValues, autoLayout, inspect, wordCells, vectorShapes } from '../layout.mjs';

const $ = (id) => document.getElementById(id);
let words = [], settings, selected = 0, design = null, drag = null, pending = false;
const svgNS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}) => { const node = document.createElementNS(svgNS, tag); for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value)); return node; };
const status = (message, good = false) => { $('status').textContent = message; $('status').classList.toggle('good', good); };
const pitch = () => settings.tile + settings.gap;
const point = (event) => { const p = $('preview').createSVGPoint(); p.x = event.clientX; p.y = event.clientY; return p.matrixTransform($('preview').getScreenCTM().inverse()); };

function refreshSettings() { settings = settingsFromValues($('side').value, $('tile').value, $('gap').value); }

function draw() {
  const svg = $('preview');
  svg.replaceChildren();
  if (!settings || !words.length) return;
  const { side, tile, inset, grid } = settings;
  svg.setAttribute('viewBox', `0 0 ${side} ${side}`);
  svg.append(el('rect', { x: 0, y: 0, width: side, height: side, fill: '#fffefa', stroke: '#aa9d86', 'stroke-width': 0.8 }));
  const review = inspect(words, grid);
  for (const cell of review.cells.values()) {
    const x = inset + cell.x * pitch(), y = inset + cell.y * pitch();
    svg.append(el('rect', { x, y, width: tile, height: tile, fill: '#dbbd8e', stroke: '#795b3b', 'stroke-width': 0.5 }));
  }
  const shapes = vectorShapes(words, settings, 0, 0, false, true);
  for (const shape of shapes.filter((s) => s.layer === 'Crossword letters')) {
    const d = shape.rings.map((ring) => 'M' + ring.map(([x, y]) => `${x},${side - y}`).join('L')).join('');
    svg.append(el('path', { d, fill: 'none', stroke: '#382c21', 'stroke-width': Math.max(0.45, tile * 0.03), 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  }
  words.forEach((word, index) => wordCells(word).forEach((cell) => {
    const x = inset + cell.x * pitch(), y = inset + cell.y * pitch();
    if (cell.x < 0 || cell.y < 0 || cell.x >= grid || cell.y >= grid) return;
    if (index === selected) svg.append(el('rect', { x: x - 0.6, y: y - 0.6, width: tile + 1.2, height: tile + 1.2, fill: 'none', stroke: '#bd4f25', 'stroke-width': 1.2, 'pointer-events': 'none' }));
    svg.append(el('rect', { x, y, width: tile, height: tile, class: 'hit', 'data-word': index }));
  }));
  $('count').textContent = `${review.cells.size} tiles · ${grid} × ${grid} grid`;
  $('accept').disabled = pending || !!review.conflicts || !!review.outside;
  if (review.conflicts || review.outside) status(`${review.conflicts} conflicting tiles, ${review.outside} outside the board.`);
  else if (!pending) status('Ready to add to Design.', true);
}

function wordControls() {
  $('wordList').replaceChildren();
  words.forEach((word, i) => {
    const row = document.createElement('div'); row.className = `word${i === selected ? ' selected' : ''}`;
    const label = document.createElement('strong'); label.textContent = word.text; label.title = 'Select this word'; label.onclick = () => { selected = i; wordControls(); draw(); };
    const direction = document.createElement('select'); direction.setAttribute('aria-label', `${word.text} direction`);
    for (const value of ['across', 'down']) { const option = document.createElement('option'); option.value = value; option.textContent = value === 'across' ? 'Across' : 'Down'; direction.append(option); }
    direction.value = word.dir; direction.onchange = () => { word.dir = direction.value; selected = i; wordControls(); draw(); };
    const makeNumber = (key) => { const input = document.createElement('input'); input.type = 'number'; input.min = '0'; input.max = String(settings.grid - 1); input.value = word[key]; input.setAttribute('aria-label', `${word.text} ${key === 'x' ? 'column' : 'row'}`); input.onchange = () => { word[key] = Number(input.value); selected = i; wordControls(); draw(); }; return input; };
    row.append(label, direction, makeNumber('x'), makeNumber('y')); $('wordList').append(row);
  });
}

function arrange() {
  try { refreshSettings(); words = autoLayout(namesFromText($('names').value), settings.grid); selected = 0; wordControls(); draw(); }
  catch (error) { status(error.message); $('accept').disabled = true; }
}

$('arrange').onclick = arrange;
for (const id of ['side', 'tile', 'gap']) $(id).onchange = () => { try { refreshSettings(); wordControls(); draw(); } catch (error) { status(error.message); $('accept').disabled = true; } };
$('outline').onchange = draw;
$('preview').addEventListener('pointerdown', (event) => {
  const index = Number(event.target.getAttribute('data-word'));
  if (!Number.isInteger(index) || !words[index] || !event.target.classList.contains('hit')) return;
  selected = index; const p = point(event); drag = { x: p.x, y: p.y, wordX: words[index].x, wordY: words[index].y, index };
  $('preview').setPointerCapture(event.pointerId); wordControls(); draw();
});
$('preview').addEventListener('pointermove', (event) => {
  if (!drag) return;
  const p = point(event), word = words[drag.index];
  word.x = drag.wordX + Math.round((p.x - drag.x) / pitch());
  word.y = drag.wordY + Math.round((p.y - drag.y) / pitch());
  wordControls(); draw();
});
for (const type of ['pointerup', 'pointercancel']) $('preview').addEventListener(type, () => { drag = null; });

window.addEventListener('message', (event) => {
  if (event.source !== parent || event.origin !== location.origin) return;
  if (event.data?.type === 'demonx:design') design = event.data;
  if (event.data?.type === 'demonx:add-shapes-result') {
    pending = false;
    if (event.data.ok) { status('Vectors added to Design.', true); parent.postMessage({ type: 'demonx:close' }, location.origin); }
    else { draw(); status(event.data.error || 'Design could not add these vectors.'); }
  }
});
parent.postMessage({ type: 'demonx:get-design' }, location.origin);

$('accept').onclick = () => {
  try {
    refreshSettings();
    const bounds = design?.bounds;
    const offsetX = bounds ? Math.ceil(bounds.maxX + 10) : 0;
    const offsetY = bounds ? Math.floor(design?.yAxis === 'down' ? design.page.height - bounds.maxY : bounds.minY) : 0;
    const shapes = vectorShapes(words, settings, offsetX, offsetY, $('outline').checked);
    pending = true; $('accept').disabled = true; status('Adding vectors…');
    parent.postMessage({ type: 'demonx:add-shapes', layers: [
      { name:'Crossword tiles', mode:'cut' }, { name:'Crossword letters', mode:'score' },
      ...($('outline').checked ? [{ name:'Crossword board', mode:'cut' }] : []),
    ], shapes }, location.origin);
  } catch (error) { status(error.message); }
};

arrange();
