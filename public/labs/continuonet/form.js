// The address and the staff contain exactly what will be played, including each return.
// Only recover a plan on an exact written match. Editing a note cannot leave a stale jump.
import { write } from './music.js?v=1a07b437a9e7';
import { PRESETS } from './presets.js?v=1a07b437a9e7';

const forms = new Map();
for (const preset of Object.values(PRESETS).flat()) {
  if (!preset.form) continue;
  const { kind, order, sections } = preset.form;
  if (preset.n !== 1 || preset.f || order.map(k => sections[k]).join(preset.form.pickup ? ' ' : ' | ') !== preset.b)
    throw new Error('Inconsistent repeat plan for ' + preset.name);
  const counts = order.map(k => sections[k].replaceAll('|', ' ').trim().split(/\s+/).length);
  forms.set(preset, { kind, order, counts });
}

export function formOf(piece) {
  if (piece.finish) return;
  const { text } = write(piece);
  for (const [p, plan] of forms)
    if (p.k === piece.key && p.m === piece.meter && p.b === text) return plan;
}

// Use the playing line already above the staff, including after pause and resume.
export function atStrain(preset, index) {
  const plan = forms.get(preset);
  if (!plan) return '';
  let from = 0;
  for (const [i, label] of plan.order.entries()) {
    from += plan.counts[i];
    if (index >= from) continue;
    const returnNo = plan.order.slice(0, i).filter(k => k === label).length;
    const name = plan.kind === 'binary' ? 'Strain ' + label
      : label === 'A' ? 'Refrain' : 'Couplet ' + (label === 'B' ? '1' : '2');
    const which = returnNo === 0 ? '' : plan.kind === 'binary' ? ' repeated'
      : i === plan.order.length - 1 ? ' · final return' : ' · first return';
    return name + which + ' · ' + plan.order.join(' ');
  }
  return '';
}
