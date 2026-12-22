// Turns clean outlines into pen strokes: edges wander a little and corners fill in. Nothing here is random,
// so a sign looks the same each time the staff is drawn.
const wander = (x, y, k) => [
  0.012 * Math.sin(5.1 * x + 3.3 * y + k) + 0.008 * Math.sin(11.7 * y - 4.1 * x + 2.3 * k),
  0.012 * Math.sin(4.3 * y - 2.9 * x + 1.7 * k) + 0.008 * Math.sin(9.2 * x + 5.7 * y + 3.1 * k),
];
const f = (v) => +v.toFixed(3);

const cache = new Map();
export function inked(d, k) {
  const id = k + d;
  if (cache.has(id)) return cache.get(id);
  let x = 0, y = 0, sx = 0, sy = 0, out = '';
  const put = (a, b) => { const [i, j] = wander(a, b, k); return `${f(a + i)} ${f(b + j)}`; };
  const line = (a, b) => {
    // Straight edges get points to bend at.
    const steps = Math.max(1, Math.round(Math.hypot(a - x, b - y) / 0.4)), x0 = x, y0 = y;
    for (let i = 1; i <= steps; i += 1) out += `L${put(x0 + (a - x0) * i / steps, y0 + (b - y0) * i / steps)}`;
    x = a; y = b;
  };
  for (const [, c, rest] of d.matchAll(/([MLHVCZ])([^MLHVCZ]*)/g)) {
    const v = (rest.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
    if (c === 'M') { [x, y] = v; sx = x; sy = y; out += `M${put(x, y)}`; for (let i = 2; i < v.length; i += 2) line(v[i], v[i + 1]); }
    else if (c === 'L') for (let i = 0; i < v.length; i += 2) line(v[i], v[i + 1]);
    else if (c === 'H') for (const a of v) line(a, y);
    else if (c === 'V') for (const b of v) line(x, b);
    else if (c === 'C') for (let i = 0; i < v.length; i += 6) { out += `C${put(v[i], v[i + 1])} ${put(v[i + 2], v[i + 3])} ${put(v[i + 4], v[i + 5])}`; x = v[i + 4]; y = v[i + 5]; }
    else { if (x !== sx || y !== sy) line(sx, sy); out += 'Z'; }
  }
  cache.set(id, out);
  return out;
}
// A ruled line. The burin runs along a ruler, so the line is straight and only its width changes. Measured on five
// plates of d'Anglebert's Pièces de clavecin (1689): 0.045 to 0.083 of a staff space thick, straight to 0.026.
export const HAIR = 0.08;
export function ruled(x, y, w, h) {
  const long = w > h, length = long ? w : h, thick = long ? h : w, steps = Math.max(2, Math.round(length / 0.9));
  const edge = (side) => Array.from({ length: steps + 1 }, (_, i) => {
    const t = length * i / steps, at = long ? x + t : y + t, k = 7 * side + (long ? y : x);
    const off = side * thick / 2 * (1 + 0.12 * Math.sin(0.9 * at + k) + 0.08 * Math.sin(2.3 * at + 2 * k)) + 0.01 * Math.sin(0.31 * at + (long ? y : x)) + 0.018 * Math.sin(1.1 * at + 2 * (long ? y : x));
    return long ? `${f(at)} ${f(y + thick / 2 + off)}` : `${f(x + thick / 2 + off)} ${f(at)}`;
  });
  return `M${[...edge(-1), ...edge(1).reverse()].join('L')}Z`;
}
// A flourish: a curve through [x, y, width] points, given as cubic segments, swelling and thinning along the way.
export function swelled(start, segments) {
  const left = [], right = [];
  let [x, y, w] = start;
  for (const [ax, ay, bx, by, cx, cy, end] of segments) {
    for (let i = 0; i <= 16; i += 1) {
      const t = i / 16, u = 1 - t, p = u * u * u, q = 3 * u * u * t, r = 3 * u * t * t, s = t * t * t;
      const dx = u * u * (ax - x) + 2 * u * t * (bx - ax) + t * t * (cx - bx), dy = u * u * (ay - y) + 2 * u * t * (by - ay) + t * t * (cy - by);
      const size = Math.hypot(dx, dy) || 1, half = (w + (end - w) * t * t * (3 - 2 * t)) / 2;
      const px = p * x + q * ax + r * bx + s * cx, py = p * y + q * ay + r * by + s * cy;
      left.push(`${f(px - dy / size * half)} ${f(py + dx / size * half)}`); right.push(`${f(px + dy / size * half)} ${f(py - dx / size * half)}`);
    }
    [x, y, w] = [cx, cy, end];
  }
  return `M${[...left, ...right.reverse()].join('L')}Z`;
}
// Ink is lighter where the pen runs dry.
export const wet = (x, y) => f(0.9 + 0.09 * Math.sin(1.9 * x + 2.7 * y));
