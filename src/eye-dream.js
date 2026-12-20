import { strips } from './eye-art.js';

// The iris moves in whole pixels inside a fixed 16 × 16 outline.
export function eyeSvg(ink, x = 0, y = 0) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="32" height="32" shape-rendering="crispEdges">
  <path d="M5 3H11V4H13V5H14V6H15V7H16V9H15V10H14V11H13V12H11V13H5V12H3V11H2V10H1V9H0V7H1V6H2V5H3V4H5Z"/>
  <clipPath id="lid"><path d="M5 4H11V5H13V6H14V7H15V9H14V10H13V11H11V12H5V11H3V10H2V9H1V7H2V6H3V5H5Z"/></clipPath>
  <g clip-path="url(#lid)">
    <rect width="16" height="16" fill="white"/>
    <g transform="translate(${x} ${y})">
      <path fill="${ink}" d="M6 4H10V5H11V6H12V10H11V11H10V12H6V11H5V10H4V6H5V5H6Z"/>
      <path fill="white" opacity=".22" d="M6 10H10V12H6Z"/>
      <path d="M6 6H10V10H6Z"/>
      <path fill="white" d="M6 6H8V8H6Z"/>
    </g>
  </g>
</svg>`;
}

function frame(art) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="32" height="32" shape-rendering="crispEdges">${art}</svg>`;
}

export const objects = [
  'eye', 'boat', 'umbrella', 'flower', 'balloon', 'planet',
  'clock', 'hourglass', 'bottle', 'key', 'door'
];
export const steps = 8;

// The strips stay as strings. Only read the 16 rows of the requested drawing.
function drawing(strip, column) {
  const offset = column * 17;
  const stride = 17 * (steps + 1);
  return Array.from({ length: 16 }, (_, i) => {
    const start = offset + i * stride;
    return strips[strip].slice(start, start + 16);
  });
}

function pixels(ink, rows) {
  const colors = { x: ink, '#': 'black', o: 'white', '+': '#ffcf54' };
  const paths = { x: '', '#': '', o: '', '+': '' };
  rows.forEach((row, y) => {
    for (const { 0: run, index: x } of row.matchAll(/([x#o+])\1*/g)) {
      paths[run[0]] += `M${x} ${y}h${run.length}v1H${x}Z`;
    }
  });
  return frame(Object.entries(paths).map(([key, path]) =>
    path ? `<path fill="${colors[key]}" d="${path}"/>` : ''
  ).join(''));
}

// Frame zero is the closed lid. A pass starting elsewhere can wrap via the door.
export function dreamSvg(ink, stage) {
  if (stage === 0) return pixels(ink, drawing(0, 0));
  const index = (stage - 1) % (objects.length * steps);
  if (index === objects.length * steps - 1) return eyeSvg(ink);
  return pixels(ink, drawing(Math.floor(index / steps), index % steps + 1));
}

function shift(row, distance) {
  const empty = '.'.repeat(Math.abs(distance));
  return distance < 0 ? (row + empty).slice(-distance) : (empty + row).slice(0, 16);
}

// Every object has the same five columns and three rows of input as the iris.
// Move individual parts on the pixel grid. No idle animation or extra listeners.
export function objectSvg(ink, name, x = 0, y = 0, pressed = false) {
  const index = objects.indexOf(name);
  if (pressed) return pixels(ink, drawing(index, 0));
  if (!index) return eyeSvg(ink, x, y);
  if (!x && !y) return dreamSvg(ink, index * steps);
  const rows = drawing(index - 1, steps);
  function put(col, row, mark) {
    rows[row] = rows[row].slice(0, col) + mark + rows[row].slice(col + mark.length);
  }

  switch (name) {
    case 'boat':
      // Catch the wind along the mast. The hull rides one pixel higher or lower.
      for (let r = 0; r <= 8; r++) rows[r] = shift(rows[r], Math.round(x * (9 - r) / 9));
      if (y < 0) rows.splice(10, 1);
      if (y > 0) rows.splice(10, 0, rows[10]);
      break;
    case 'umbrella':
      for (let r = 2; r <= 7; r++) {
        const left = rows[r].indexOf('o');
        if (left < 0) continue;
        const inset = Math.round(x * (r - 2) / 5);
        const width = Math.min(6, 2 * (r - 2));
        put(rows[r].indexOf('#') + 1, r, 'x'.repeat(14 - 2 * rows[r].indexOf('#')));
        put(left + inset - 1, r, '#' + 'o'.repeat(width) + '#');
      }
      if (y < 0) rows.splice(7, 3, rows[8], rows[9], rows[10]);
      if (y > 0) rows.splice(0, 11, '................', ...rows.slice(0, 10));
      break;
    case 'flower':
      // Bend the stem and leave the roots fixed.
      for (let r = 0; r < 11; r++) {
        rows[r] = shift(rows[r], Math.max(-1, Math.round(x * Math.min(1, (12 - r) / 4))));
      }
      if (x === -2) put(2, 3, 'oo');
      if (y < 0) rows.splice(9, 1, rows[10]);
      if (y > 0) rows.splice(0, 10, '................', ...rows.slice(0, 8), rows[9]);
      break;
    case 'balloon':
      for (let r = 11; r < 16; r++) rows[r] = shift(rows[r], Math.round(x * Math.min(1, (r - 10) / 3)));
      if (y < 0) rows.splice(5, 1);
      if (y > 0) rows.splice(0, 12, '................', ...rows.slice(0, 11));
      break;
    case 'planet':
      // The orbit rocks around the equator while the little suns move.
      for (let r = 0; r < 16; r++) {
        rows[r] = rows[r].replace(/\+/g, (p, c) => r < 3 || (r === 3 && c < 4) || (r >= 11 && c >= 13) || r === 14 ? '.' : p);
      }
      for (const [cx, cy] of [[2, 2 + y], [14, 12 + y]]) {
        put(cx, cy - 1, '+');
        put(cx - 1, cy, '+++');
        put(cx, cy + 1, '+');
      }
      for (let r = 4; r <= 10; r++) rows[r] = shift(rows[r], Math.round(x * (7 - r) / 8));
      put(7 + x, 10 + y, 'o');
      break;
    case 'clock': {
      // The long hand points toward the active part of the page.
      for (let r = 5; r <= 8; r++) put(6, r, 'oooo');
      put(7, 8, '#');
      const reach = y ? 3 : 1 + Math.abs(x);
      for (let i = 1; i <= reach; i++) {
        const angle = y ? x / 2 : Math.sign(x);
        put(7 + Math.round(i * angle), 8 + i * y, '#');
      }
      put(7 - y, 8 + Math.sign(x), '#');
      break;
    }
    case 'hourglass':
      put(6, 5, y === 1 ? 'oooo' : '++++');
      put(5, 4, y === -1 ? '++++++' : 'oooooo');
      put(6, 9, x > 0 ? 'oo+o' : 'o+oo');
      put(5, 10, 'oooooo');
      put(4, 11, 'oooooooo');
      put(3, 12, y < 0 ? 'oo++++++oo' : 'o++++++++o');
      put(6 + x, 11, '++++');
      if (y > 0) put(7 + x, 10, '++');
      break;
    case 'bottle':
      // Tilt the meniscus and move the bubbles within the glass.
      for (let r = 6; r <= 12; r++) {
        const left = rows[r].indexOf('#') + 2;
        const right = rows[r].lastIndexOf('#') - 2;
        for (let c = left; c <= right; c++) put(c, r, r >= 8 + y - x * (c - 7) / 5 ? 'x' : 'o');
      }
      put(7 + x, 10 + y, 'o');
      put(9 - x, 11, '+');
      put(5, 12, '+');
      break;
    case 'key':
      // A glint travels with the pointer, and light catches the bow.
      for (let r = 1; r <= 3; r++) put(12, r, '...');
      put(12 + x, 1 + y, 'x');
      put(11 + x, 2 + y, 'xxx');
      put(12 + x, 3 + y, 'x');
      put(2, 2, '+++++');
      put(4 + x, 2, 'o');
      break;
    case 'door': {
      // Swing the panel on its right hinge. The moon climbs behind it.
      const edge = 9 + x;
      for (let r = 2; r <= 11; r++) {
        const panel = Math.min(13, edge + Math.max(0, 4 - r));
        const light = r === 11 ? '+' : 'o';
        put(4, r, light.repeat(panel - 4) + '#' + 'x'.repeat(13 - panel));
      }
      for (let r = 0; r < 4; r++) {
        const moon = r === 0 || r === 3 ? 6 : 5;
        put(moon, 5 + y + r, 'xx'.slice(0, edge - moon));
      }
      put(edge + 2, 7, 'o');
      put(edge + 2, 8, 'o');
      break;
    }
  }
  return pixels(ink, rows.slice(0, 16));
}
