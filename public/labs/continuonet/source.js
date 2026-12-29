import { write } from './music.js?v=4e80dcf1b0ec';

export function matchPreset(presets, piece) {
  const match = ({ text, finish }) => presets.find(p =>
    p.k === piece.key && p.m === piece.meter && p.b === text && (p.f ?? '') === (finish ?? ''));
  const preset = match(write(piece));
  if (preset || piece.passes !== 1 || piece.notes.length < 2) return preset;
  // A one-pass address includes a ground's final note in the bass itself.
  // Recover the credit only if separating that note matches the entire preset.
  return match(write({ ...piece, passes: 2, finish: true }));
}

// Above the score there are either one or two lines. Keep the attribution
// on the link even while the player uses this space for transport messages.
const shortCredits = new Map([
  ['Follia', 'Corelli, Op. 5 No. 12. Walsh, p. 84.'],
  ['An Italian Ground', 'Walsh, The Division Flute, 1708. Figures added.'],
  ['Allemanda', 'Corelli, Op. 4 No. 5. New close and B.'],
  ['Bourrée', 'Lully, Phaéton. After Sceaux. New B.'],
  ['Canarie', 'Lully, Le Bourgeois gentilhomme. New B.'],
  ['Corrente', 'Corelli, Op. 4 No. 5. New B.'],
  ['Gaillarde', 'Lully, Ballet de l’Amour malade. New B.'],
  ['Gavotta', 'Corelli, Op. 4 No. 5. After Walsh. New B.'],
  ['Giga', 'Corelli, Op. 4 No. 7. New B.'],
  ['Loure', 'Original. Compare Bach, BWV 816.'],
  ['Marche', 'Lully, Phaéton. After Sceaux. New B.'],
  ['Menuet', 'Lully, Le Bourgeois gentilhomme. New B.'],
  ['Passepied', 'Rameau, Les Fêtes de Ramire. New B.'],
  ['Pavane', 'Original. Compare Purcell’s G minor pavane.'],
  ['Rigaudon', 'Charpentier, David et Jonathas. New B.'],
  ['Rondeau', 'Original gavotte. Compare Purcell’s Abdelazer.'],
  ['Sarabanda', 'Corelli, Op. 4 No. 3. New B.'],
  ['Siciliana', 'Handel, HWV 369. Adapted A, new B.'],
  ['Lully, Passacaille from Armide', 'Lully, Armide. After Sceaux. Octave drops omitted.'],
  ['Lully, Chaconne from Phaéton (excerpt)', 'Phaéton, eight-bar opening. Ed. N. Sceaux.'],
  ['Bach, Ciaccona in D minor', 'BWV 1004. Opening down an octave. Figures added.'],
  ['Bach, Toccata in D minor', 'BWV 565, bars 1–12. Bass reduction.'],
  ['Muffat, Toccata prima', 'Muffat, 1690. Opening pedal, figures added.'],
  ['Durezze e ligature', 'Original study after Italian toccatas.'],
  ['Francesca Caccini, O chiome belle', '1618, adapted bass and figures.'],
  ['Barbara Strozzi, Lagrime mie', '1659, adapted opening lament.'],
  ['Isabella Leonarda, Sonata duodecima', '1693, new close.'],
]);

export function phoneCredit(preset) {
  const short = shortCredits.get(preset.name);
  if (!short) return preset.by;
  if (preset.form) return preset.form.order.join('\u00a0') + ' · ' + short;
  return /^\d{4},/.test(short) ? preset.name + ' · ' + short : short;
}

export function showSource(link, preset) {
  if (!preset?.sourceUrl) {
    link.hidden = true;
    link.removeAttribute('href');
    link.removeAttribute('aria-label');
    link.removeAttribute('title');
    link.removeAttribute('aria-description');
    return;
  }
  const word = preset.comparison ? 'Model' : 'Source';
  const label = `${word} for ${preset.name}. ${preset.sourceLabel} (opens in a new tab)`;
  if (link.getAttribute('href') === preset.sourceUrl && link.ariaLabel === label && link.getAttribute('aria-description') === preset.by) return;
  link.textContent = word;
  link.href = preset.sourceUrl;
  link.title = preset.sourceLabel;
  link.setAttribute('aria-label', label);
  link.setAttribute('aria-description', preset.by);
  link.hidden = false;
}
