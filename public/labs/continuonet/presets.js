// Basses to start from. `by` says where the notes and the figures come from.
// An upbeat is folded into the last bar, so the bass can go round.
// g and r are the genre and region to play it as; n is how many times (0 for ever), q a tempo of its own.
const LULLY = 'Notes and figures from Nicolas Sceaux’s edition at Mutopia';
const WALSH = 'Notes and figures read from Walsh’s London print';
const ADDED = 'figures added for this page';
export const PRESETS = {
  'Grounds and stock basses': [
    { name: 'Romanesca', by: `Traditional, ${ADDED}.`, k: 'Gm', m: '3/2', g: 'air', r: 'italian', b: 'Bb3*6 | F3*6 | G3*6 | D3:#*6 | Bb3*6 | F3*6 | G3*4 D3:#*2 | G3:n*6' },
    { name: 'Passamezzo antico', by: `Traditional, ${ADDED}.`, k: 'Gm', m: '4/4', g: 'pavane', r: 'italian', b: 'G3*4 | F3*4 | G3*4 | D3:#*4 | Bb3*4 | F3*4 | G3*2 D3:#*2 | G3*4' },
    { name: 'Passamezzo moderno', by: 'Traditional.', k: 'G', m: '4/4', g: 'pavane', r: 'italian', b: 'G3*4 | C3*4 | G3*4 | D3*4 | G3*4 | C3*4 | G3*2 D3*2 | G2*4' },
    { name: 'Follia', by: 'Corelli, Sonata op. 5 no. 12, 1700. Notes and figures read from Walsh’s London print, page 84.', k: 'Dm', m: '3/4', g: 'folia', r: 'italian', b: 'D3*3 | A2:#*3 | D3:5-6*3 | C3*3 | F3*3 | C3*2 C#3:6*1 | D3*1 Bb2:7-6*2 | A2:#*3 | D3*3 | A2:#*3 | D3:5-6*3 | C3*3 | F3*3 | C3*1.5 C#3:6*0.5 D3*1 | G2:75*1 A2:54-#*2 | D3*3' },
    { name: 'Bergamasca', by: 'Traditional.', k: 'G', m: '2/2', g: 'gavotte', r: 'italian', b: 'G3*2 C3*2 | D3*2 G2*2', f: 'G2*4' },
    { name: 'Descending tetrachord', by: `Traditional, ${ADDED}.`, k: 'Am', m: '3/4', g: 'passacaille', b: 'A3*3 | G3:6*3 | F3:6*3 | E3:#*3', f: 'A2*3' },
    { name: 'Chromatic lament', by: `Traditional, ${ADDED}.`, k: 'Dm', m: '3/2', g: 'passacaille', b: 'D3*6 | C#3:6*6 | C3:6*6 | B2:6*6 | Bb2:6*6 | A2:4-#*6', f: 'D3*6' },
    { name: 'An Italian Ground', by: `From Walsh’s Division Flute, London, 1708, ${ADDED}.`, k: 'Dm', m: '3/4', g: 'chaconne', b: 'D3*3 | G2*3 | C3*3 | F2*3 | Bb2*3 | G2*3 | A2:#*3 | D2*3' },
  ],
  Dances: [
    { name: 'Allemanda', by: `Corelli, Sonata op. 4 no. 5, 1694, the opening four bars. ${WALSH}.`, k: 'Am', m: '4/4', g: 'allemande', r: 'italian', b: 'A3*0.5 C4*0.5 B3*0.5 A3*0.5 G#3:6*0.5 F#3*0.5 G#3*0.5 E3*0.5 | A3*0.5 A2*0.5 C3*0.5 A2*0.5 D3:65*0.5 B2*0.5 E3:#*0.5 E2*0.5 | A2*0.5 C3*0.5 E3:6*0.5 C3*0.5 F3:65*0.5 D3*0.5 G3:3*0.5 G2*0.5 | C3*0.5 D3*0.5 E3*0.5 C3*0.5 F3:65*0.5 D3*0.5 G3:3*0.5 G2*0.5', f: 'C3*4' },
    { name: 'Bourrée', by: `Lully, Phaéton, 1683. ${LULLY}.`, k: 'C', m: '2/2', g: 'bourree', r: 'french', b: 'C4*1 B3*1 C4*1 F3*1 | G3*2 E3*2 | A3*1 F3*1 G3*1 G2*1 | C3*3 C3*1 | G2*1 A2:#6*1 B2*1 C3*1 | D3:#*1 B2*1 E3*1 C3*1 | D3:7#3*1 G2*1 D2:7#3*2 | G2*3 C4*1', f: 'C3*4' },
    { name: 'Canarie', by: `Lully, Le Bourgeois gentilhomme, 1670, ${ADDED}.`, k: 'Gm', m: '3/4', g: 'canarie', r: 'french', b: 'G3*2 F3:6*1 | Eb3*1.5 F3*0.5 G3*1 | C3*1 D3:#*2 | G2*3 | A2:6*1 F2*2 | Bb2*1 G2*2 | C3*1 A2:6*2 | D3:#*3', f: 'G2*3' },
    { name: 'Corrente', by: `Corelli, Sonata op. 4 no. 5, 1694. ${WALSH}.`, k: 'Am', m: '3/4', g: 'courante', r: 'italian', b: 'A3*3 | G3:6*1 F3:6*2 | E3:#*3 | A3*3 | A3:7*1 B3:5*2 | C4*2 B3:6*1 | A3:6*2 G3:6*1 | F3:5-64*2 E3:6*1 | F3*1 G3:4*1 G2:3*1 | C3*3' },
    { name: 'Gaillarde', by: `Lully, LWV 8, ${ADDED}.`, k: 'Gm', m: '3/2', g: 'gaillarde', r: 'french', b: 'G2*4 C3*2 | D3:#*6 | G3*2 C3*2 D3:#*2 | G2*6 | Bb2*6 | Eb3*6 | F3*6 | Bb2*6', f: 'G2*6' },
    { name: 'Gavotta', by: `Corelli, Sonata op. 4 no. 5, 1694. ${WALSH}.`, k: 'Am', m: '2/2', g: 'gavotte', r: 'italian', b: 'A2*2 C4*1 G3*1 | C3:5-6*2 D3*1 E3:#*1 | F3:7-6*2 E3:#*2 | r*2 A3*1 E3:#*1', f: 'A2*4' },
    { name: 'Giga', by: `Corelli, Sonata op. 4 no. 7, 1694. ${WALSH}.`, k: 'F', m: '4/4', g: 'gigue', r: 'italian', b: 'F3*2 Bb2*1 F3*1 | D3:6*1 E3:5*1 F3*2 | E3:6*2 D3:7*1 G3:7n3*1 | C3*2 D3:6*1 E3:5*1 | F3*2 G3:b6*1 A3:5*1 | Bb3:5-6*2 C4:7*1 D4:5*1 | Bb3:65*1 C4:3*1 F3*2 | E3:6*2 F3*2 | B2:6*2 C3*1 E3:6*1 | F3:5-6*2 G3:7n3*1 A3:5*1 | F3:65*1 G3:n*1 C3*2', f: 'F2*4' },
    { name: 'Loure', by: 'Bass and figures written for this page.', k: 'G', m: '6/4', g: 'loure', r: 'french', b: 'G2*1.5 A2:6*0.5 B2:6*1 C3*2 A2:6*1 | D3*1.5 C3:42*0.5 B2:6*1 C3*1 D3:4-3*2 | G3*2 F#3:6*1 E3*2 C#3:65*1 | D3*2 G2*1 D2*3', f: 'G2*6' },
    { name: 'Marche', by: `Lully, Phaéton, 1683. ${LULLY}.`, k: 'D', m: '2/2', g: 'marche', r: 'french', b: 'D4*2 C#4:65*2 | D4*2 G3:65*2 | A3*2 A3*1.5 G3*0.5 | F#3:6*3 F#3:6*1 | G3*1.5 G3*0.5 G3:42*1.5 F#3:6*0.5 | E3*1.5 D3*0.5 C#3:65*2 | D3*1.5 C#3*0.5 B2:#6*1.5 A2*0.5 | E3:#*1.5 F#3*0.5 G#3:65*2 | A3*2 D3:65*2 | E3:#*2 A2*2', f: 'D3*4' },
    { name: 'Menuet', by: `Lully, Le Bourgeois gentilhomme, 1670, ${ADDED}.`, k: 'C', m: '3/4', g: 'menuet', r: 'french', b: 'C4*1.5 B3:6*0.5 C4*1 | F3*1 C3*2 | G3*2 A3:6*1 | B3:6*2 C4*1 | A3*1.5 B3:6*0.5 C4*1 | F3*1 C3*2 | B2:6*2 C3*1 | G2*3', f: 'C3*3' },
    { name: 'Passepied', by: `Rameau, Les Fêtes de Ramire, 1745, ${ADDED}.`, k: 'D', m: '3/8', g: 'passepied', r: 'french', b: 'D4*0.5 C#4:6*0.5 B3*0.5 | A3*0.5 G3:6*0.5 F#3:6*0.5 | F#3:6*0.5 E3:6*0.5 D3*0.5 | A3*1 D4*0.5 | D4*0.5 C#4:6*0.5 B3*0.5 | A3*0.5 G3:6*0.5 F#3:6*0.5 | G3*0.5 A3*1 | D3*1 D4*0.5', f: 'D3*1.5' },
    { name: 'Pavane', by: 'Bass and figures written for this page.', k: 'Gm', m: '2/2', g: 'pavane', b: 'G2*2 G3*1 F3:6*1 | Eb3*2 D3:#*2 | G3*2 C3*1 D3:#*1 | G2*4 | Bb2*2 Bb3*1 A3:6*1 | G3*2 F3*2 | Eb3*1 C3*1 D3:4-#*2 | G2*4' },
    { name: 'Rigaudon', by: `Charpentier, David et Jonathas, 1688, ${ADDED}.`, k: 'D', m: '2/2', g: 'rigaudon', r: 'french', b: 'D3*3 D3*1 | G3*1 F#3:6*1 E3:65*1 A3*1 | D3*3 D4*1 | C#4:6*1 D4*1 G3*1 A3*1', f: 'D3*4' },
    { name: 'Sarabanda', by: `Corelli, Sonata op. 4 no. 3, 1694. ${WALSH}.`, k: 'A', m: '3/2', g: 'sarabande', r: 'italian', b: 'G#3:6*1 F#3*1 G#3*1 E3*1 A3*1 A2*1 | E3*1 D#3*1 E3*1 F#3*1 G#3*1 E3*1 | F#3:7*1 G#3*1 F#3:#6*1 E3*1 D#3*1 B2*1 | E3:9*1 D#3*1 E3*1 F#3*1 G#3*1 E3*1 | A3:9*1 G#3*1 A3:8*1 B3*1 C#4*1 A3*1 | B3:7#3*1 C#4*1 B3*1 A3*1 G#3:6*1 E3*1 | A3:65*1 F#3*1 B3:4*2 B2:#*2 | E3*4 A3*2', f: 'A2*6' },
    { name: 'Siciliana', by: `Handel, Recorder Sonata in F, HWV 369, ${ADDED}.`, k: 'Dm', m: '12/8', g: 'sicilienne', r: 'italian', b: 'D3*1 E3:6*0.5 F3:6*1 G3:6*0.5 A3:#*1 A2:#*0.5 A3:#*1 G3:42*0.5 | F3:6*1 G3:6*0.5 A3:6*1 Bb3*0.5 C4*1 C3*0.5 C4*1 F3*0.5 | Bb3*1 A3:6*0.5 Bb3*1 G3:6*0.5 A3:6*1 G3:6*0.5 F3:6*1 E3:6*0.5 | D3*1 Bb3:6*0.5 A3:#*1 A2:#*0.5 D3*3' },
  ],
  'Chaconnes and passacailles': [
    { name: 'Lully, Passacaille from Armide', by: `Paris, 1686. ${LULLY}, without the bass’s drop of an octave at each cadence.`, k: 'Gm', m: '3/4', g: 'passacaille', r: 'french', b: 'G3*3 | F3:5-6*3 | Eb3:7-6*3 | D3:64-#*3 | G2*1 G3*2 | F3:5-6*3 | Eb3:7-6*3 | D3:64-#*3', f: 'G2*3' },
    { name: 'Lully, Chaconne from Phaéton', by: `Paris, 1683. ${LULLY}.`, k: 'G', m: '3/4', g: 'chaconne', r: 'french', b: 'G2*1 G3*2 | D3*2 D3*1 | E3:5-6*2 C3*1 | D3:7*1 D2:7*2 | G2*1 G3*2 | D3*2 D3*1 | E3:5-6*2 C3*1 | D3:64*1 D2*2', f: 'G2*3' },
    { name: 'Lully, Chaconne from Le Bourgeois gentilhomme', by: `Paris, 1670, ${ADDED}.`, k: 'G', m: '3/4', g: 'chaconne', r: 'french', b: 'G2*1 G3*2 | F#3:6*3 | E3*2 C3*1 | D3*1 D2*2 | G2*1 G3*2 | F#3:6*2 D3*1 | E3*3 | C3*1 D3*1 D2*1', f: 'G2*3' },
    { name: 'Monteverdi, Ciaccona from Zefiro torna', by: 'Venice, 1632, read from the print, which has almost no figures.', k: 'G', m: '3/2', g: 'chaconne', r: 'italian', b: 'G2*2 G2*4 | G2*2 D3*4 | E3*2 B2*4 | C3*2 D3*4', f: 'G2*6' },
    { name: 'Marini, Passacalio', by: `Venice, 1655, notes read from the print, ${ADDED}.`, k: 'Gm', m: '3/2', g: 'passacaille', r: 'italian', b: 'F3:6*2 D3*4 | Eb3*2 C3*4 | C#3:6*2 D3:#*4 | G2*4 G3*2', f: 'G2*6' },
    { name: 'Pachelbel, Canon in D', by: 'The bass has no figures.', k: 'D', m: '4/4', g: 'chaconne', b: 'D3*1 A2*1 B2*1 F#2*1 | G2*1 D2*1 G2*1 A2*1', f: 'D3*4' },
    { name: 'Bach, Passacaglia in C minor', by: `BWV 582, ${ADDED}.`, k: 'Cm', m: '3/4', g: 'passacaille', b: 'C2*2 C3*1 | G3:n*2 Eb3*1 | F3*2 G3:n*1 | Ab3*2 F3*1 | G3:n*2 D3:6*1 | Eb3*2 B2:6*1 | C3*2 F2*1 | G2:4-n*3', f: 'C2*3' },
    { name: 'Bach, Ciaccona in D minor', by: 'BWV 1004, the opening, an octave down. Figures taken from the violin’s chords.', k: 'Dm', m: '3/4', g: 'chaconne', q: 60, b: 'D3*1 D3*2 | D3:42*1 C#3:65*2 | D3*1 Bb2*2 | G2*1 A2:64*1 C#3:6*1', f: 'D3*3' },
  ],
  Toccatas: [
    { name: 'Bach, Toccata in D minor', by: 'BWV 565, bars 1 to 12 reduced to their bass. Figures taken from the organ’s chords.', k: 'Dm', m: '4/4', n: 1, g: 'toccata', b: 'D3*4 | D2:#742*2 D2:#*2 | E4*1 D4*1 C4*1 Bb3*1 | A3*1 G3*1 F3*1 E3*1 | D3*1 C#3*1 D2:#742*2 | D2*4' },
    { name: 'Muffat, Toccata prima', by: 'Salzburg, 1690, the opening over its held pedal. Figures taken from the organ’s chords.', k: 'Dm', m: '4/4', n: 1, g: 'toccata', b: 'D2*4 | D2:5-6*4 | D2:5-64*4 | D2:4-#*2 D2:n6*1 D2:#742*1 | D2:#*4' },
    { name: 'Durezze e ligature', by: 'Bass and figures written for this page, after the slow Italian toccatas of held dissonances.', k: 'Dm', m: '2/2', n: 1, g: 'toccata', r: 'italian', b: 'D3*4 | G3:7-6*4 | F3:7-6*4 | E3:7-6*4 | D3:4-#*4 | G2*4 | C3:4-3*4 | F2*4 | Bb2:7-6*4 | A2:4-#*4 | D3:n6*4 | A2:4-#*4 | D2:#*4' },
  ],
};
