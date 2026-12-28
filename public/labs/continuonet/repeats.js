// Written notes have a single owner on the staff. A pair of signs adds exactly
// one more traversal. Ranges are inclusive, sorted and may touch but never nest.
export const sections = piece => piece.sections ?? [];
export const writable = piece => piece.notes.length - Number(piece.finish && piece.notes.length > 1);
export const encode = ranges => ranges.map(({ from, to }) => (from + 1) + '-' + (to + 1)).join('.');

export function decode(piece, text) {
  if (!text) return [];
  const ranges = [];
  for (const part of text.split('.')) {
    const pair = /^([1-9]\d*)-([1-9]\d*)$/.exec(part);
    if (!pair) throw new Error('Malformed repeat signs');
    const from = +pair[1] - 1, to = +pair[2] - 1;
    if (from <= ranges.at(-1)?.to || from > to || to >= writable(piece))
      throw new Error('Overlapping or misplaced repeat signs');
    ranges.push({ from, to });
  }
  return ranges;
}

// Notes inserted before an opening or after a closing are outside. Deleting
// an endpoint shrinks the section. Replacing a rest keeps both of its edges.
export function spliceNotes(piece, at, remove, ...notes) {
  const delta = notes.length - remove;
  if (sections(piece).length) piece.sections = piece.sections.map(({ from, to }) => ({
    from: from < at ? from : from >= at + remove ? from + delta : at,
    to: to < at ? to : to >= at + remove ? to + delta : at + notes.length - 1,
  })).filter(({ from, to }) => from <= to);
  piece.notes.splice(at, remove, ...notes);
}

// Build this once for each performance. All audio and saved takes use the
// expanded clock. Only the display projects its indices back to the staff.
export function route(piece) {
  if (!sections(piece).length) return null;
  const order = [];
  let i = 0;
  for (const { from, to } of sections(piece)) {
    while (i <= to) order.push(i++);
    for (let j = from; j <= to; j++) order.push(j);
  }
  while (i < piece.notes.length) order.push(i++);
  return order;
}

export function expand(piece) {
  const order = route(piece);
  return order ? { ...piece, sections: [], notes: order.map(i => piece.notes[i]) } : piece;
}

export function project(bass, piece, cursor) {
  if (!sections(piece).length) return bass;
  if (cursor.source !== bass) {
    cursor.source = bass;
    cursor.route = route(piece);
    cursor.rows = [];
  }
  for (let i = cursor.rows.length; i < bass.length; i++) {
    const [time, slot, round] = bass[i];
    cursor.rows.push([time, cursor.route[slot] ?? slot, round]);
  }
  return cursor.rows;
}

// Only a preset's own explicit AABB instruction creates signs. Old addresses
// without signs stay literal, including expanded scores and packed takes.
export function compact(p) {
  if (p.form?.kind !== 'binary' || p.form.order.join('') !== 'AABB') return p;
  const { A, B } = p.form.sections, count = text => text.replaceAll('|', ' ').trim().split(/\s+/).length;
  const split = count(A);
  const ranges = [{ from: 0, to: split - 1 }, { from: split, to: split + count(B) - 1 }];
  return { ...p, b: A + (p.form.pickup ? ' ' : ' | ') + B, ranges };
}

export const sameRange = (a, b) => a.from === b.from && a.to === b.to;
export const overlaps = (a, b) => a.from <= b.to && b.from <= a.to;

export function credited(preset, piece) {
  if (!preset?.ranges) return preset;
  const ranges = sections(piece);
  const binary = ranges.every(r => preset.ranges.some(s => sameRange(r, s)));
  const order = binary ? ['A', 'B'].flatMap((name, i) =>
    ranges.some(r => sameRange(r, preset.ranges[i])) ? [name, name] : [name]) : [];
  const prefix = order.length ? order.join('\u00a0') + ' · ' : '';
  return { ...preset, by: prefix + preset.by.replace(/^A\s+A\s+B\s+B · /, ''),
    form: binary ? { ...preset.form, order } : null };
}

export function passage(piece, preset, slot) {
  let offset = 0;
  const parts = preset?.ranges && preset.form ? preset.ranges : sections(piece);
  for (const [i, part] of parts.entries()) {
    const start = part.from + offset, size = part.to - part.from + 1;
    if (slot < start) break;
    const twice = sections(piece).some(r => sameRange(part, r));
    if (slot < start + size * (twice ? 2 : 1)) {
      const name = preset?.ranges && preset.form ? 'Strain ' + 'AB'[i] : 'Section ' + (i + 1);
      return name + (slot >= start + size ? ' repeated' : '') +
        (preset?.ranges && preset.form ? ' · ' + preset.form.order.join(' ') : '');
    }
    if (twice) offset += size;
  }
  return '';
}
