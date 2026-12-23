// The shapes names can be arranged in. To add one, add an entry to SHAPES: an id, a name, and its corner points in order.
// Use any scale, with Y up. The plugin sizes the shape to the board, draws its button, and keeps the tiles inside it.
// `stretch: true` lets a shape fill the whole board; the others keep their proportions.

/** Points along a curve given by a function of the angle, from 0 to a full turn. */
const curve = (at, count = 240) => Array.from({ length: count }, (_, i) => at(i / count * 2 * Math.PI));
/** Corners at an even spacing around a middle point, the first one at the top. `radii` repeats around the shape. */
const corners = (count, radii = [1]) => Array.from({ length: count }, (_, i) => {
  const angle = Math.PI / 2 - i / count * 2 * Math.PI, r = radii[i % radii.length];
  return [r * Math.cos(angle), r * Math.sin(angle)];
});
const circle = curve((a) => [Math.cos(a), Math.sin(a)]);

export const SHAPES = [
  { id: 'rectangle', name: 'Rectangle', stretch: true, points: [[0, 0], [1, 0], [1, 1], [0, 1]] },
  { id: 'heart', name: 'Heart', points: curve((a) => [16 * Math.sin(a) ** 3, 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)]) },
  { id: 'circle', name: 'Circle', points: circle },
  { id: 'oval', name: 'Oval', stretch: true, points: circle },
  { id: 'house', name: 'House', points: [[0, 0], [10, 0], [10, 6], [5, 10], [0, 6]] },
  { id: 'tree', name: 'Tree', points: [[4, 0], [6, 0], [6, 1.5], [10, 1.5], [7.5, 5], [9, 5], [5, 11], [1, 5], [2.5, 5], [0, 1.5], [4, 1.5]] },
  { id: 'star', name: 'Star', points: corners(10, [1, 0.5]) },
  { id: 'hexagon', name: 'Hexagon', points: corners(6) },
  { id: 'diamond', name: 'Diamond', points: corners(4) },
];

const boxOf = (points) => {
  const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
};

/** The outline of a shape in mm, as large as fits a board of this size and in its middle. */
export function shapeOutline(id, width, height) {
  const shape = SHAPES.find((s) => s.id === id) ?? SHAPES[0], box = boxOf(shape.points);
  let sx = width / (box.maxX - box.minX), sy = height / (box.maxY - box.minY);
  if (!shape.stretch) sx = sy = Math.min(sx, sy);
  const left = (width - (box.maxX - box.minX) * sx) / 2, bottom = (height - (box.maxY - box.minY) * sy) / 2;
  return [shape.points.map(([x, y]) => [left + (x - box.minX) * sx, bottom + (y - box.minY) * sy])];
}

/** The one closed shape selected in Design, as { layer, width, height, x, y, rings } with rings measured from its lower left corner; otherwise null. */
export function selectedShape(design) {
  const picked = (design?.shapes ?? []).filter((shape) => shape.selected);
  if (picked.length !== 1 || !picked[0].closed) return null;
  const rings = picked[0].rings.map((ring) => ring.map(([x, y]) => [x, design.yAxis === 'down' ? design.page.height - y : y])).filter((ring) => ring.length > 2);
  if (!rings.length) return null;
  const box = boxOf(rings.flat());
  return { layer: picked[0].layer, x: box.minX, y: box.minY, width: box.maxX - box.minX, height: box.maxY - box.minY, rings: rings.map((ring) => ring.map(([x, y]) => [x - box.minX, y - box.minY])) };
}

/** Whether a box lies fully inside the rings. A ring inside another ring is a hole. */
export function boxInside(rings, x0, y0, x1, y1) {
  let inside = false;
  for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length];
    // An edge that passes through the box means part of the box is outside.
    let from = 0, to = 1;
    for (const [d, low, high] of [[bx - ax, x0 - ax, x1 - ax], [by - ay, y0 - ay, y1 - ay]]) {
      if (d === 0) { if (low >= 0 || high <= 0) from = 2; } else { from = Math.max(from, Math.min(low / d, high / d)); to = Math.min(to, Math.max(low / d, high / d)); }
    }
    if (from < to) return false;
    if ((ay > y0) !== (by > y0) && x0 < (bx - ax) * (y0 - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}
