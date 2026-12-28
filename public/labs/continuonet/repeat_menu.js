import { sections, sameRange, overlaps, writable } from './repeats.js?v=e2d43e880efc';
import { write } from './music.js?v=e2d43e880efc';

const get = id => document.getElementById(id);
const notesIn = r => r.from === r.to ? 'note ' + (r.from + 1) : 'notes ' + (r.from + 1) + '–' + (r.to + 1);

export function editRepeats(piece, preset, selected, changed) {
  const list = get('repeat-list'), from = get('repeat-from'), to = get('repeat-to');
  const add = get('repeat-add'), available = get('repeat-new');
  const ranges = sections(piece), defaults = preset?.ranges ?? [];
  const apply = next => {
    piece.sections = next.sort((a, b) => a.from - b.from);
    changed();
  };
  list.replaceChildren();
  for (const [i, range] of defaults.entries()) {
    const row = document.createElement('label'), box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = ranges.some(r => sameRange(r, range));
    box.disabled = !box.checked && ranges.some(r => overlaps(r, range));
    box.onchange = () => apply(box.checked ? [...ranges, range] : ranges.filter(r => !sameRange(r, range)));
    row.append(box, 'Repeat ' + 'AB'[i] + ' · ' + notesIn(range));
    list.append(row);
  }
  for (const range of ranges.filter(r => !defaults.some(s => sameRange(r, s)))) {
    const row = document.createElement('div'), clear = document.createElement('button');
    clear.type = 'button';
    clear.textContent = 'Remove';
    clear.setAttribute('aria-label', 'Remove repeat for ' + notesIn(range));
    clear.onclick = () => apply(ranges.filter(r => r !== range));
    row.append('Repeat ' + notesIn(range) + ' ', clear);
    list.append(row);
  }
  const names = write({ ...piece, finish: false }).text.replaceAll('|', ' ').trim().split(/\s+/);
  const option = i => new Option((i + 1) + ' · ' + names[i].split(/[:*]/)[0].replace(/^r$/, 'rest'), i);
  const free = Array.from({ length: writable(piece) }, (_, i) => i)
    .filter(i => !ranges.some(r => i >= r.from && i <= r.to));
  available.hidden = !free.length;
  if (!free.length) return;
  from.replaceChildren(...free.map(option));
  from.value = free.includes(selected) ? selected : free[0];
  from.onchange = () => {
    const start = +from.value, end = ranges.find(r => r.from > start)?.from ?? writable(piece);
    to.replaceChildren(...free.filter(i => i >= start && i < end).map(option));
    to.value = end - 1;
  };
  from.onchange();
  add.onclick = () => apply([...ranges, { from: +from.value, to: +to.value }]);
}
