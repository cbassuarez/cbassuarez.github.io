// Local research catalogue. Source distinctions and transcriptions are in SOURCES.md.
// Each form is played once by default. The optional whole-piece loop remains independent.
const imslp = path => 'https://imslp.org/wiki/' + path;
const mutopia = id => 'https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=' + id;
const CORELLI = imslp('Trio_Sonatas_Op.4_(Corelli,_Arcangelo)');
const PHAETON = mutopia(1652);
const BOURGEOIS = mutopia(765);
const PASSAMEZZO = 'https://webbut.unitbv.ro/index.php/Series_VIII/article/download/7186/5470#page=2';
const ADDED = 'figures added for this page';
const LULLY = 'Notes and figures from Nicolas Sceaux’s edition at Mutopia';

function dance(name, k, m, g, r, sourceUrl, model, A, B, C) {
  const sections = C ? { A, B, C } : { A, B };
  const kind = C ? 'rondeau' : 'binary';
  const order = C ? ['A', 'B', 'A', 'C', 'A'] : ['A', 'A', 'B', 'B'];
  const by = order.join('\u00a0') + ' · ' + model;
  return {
    name, k, m, g, r, by, sourceUrl, sourceLabel: model,
    comparison: ['Loure', 'Pavane', 'Rondeau'].includes(name),
    form: { kind, order, sections }, n: 1, b: order.map(label => sections[label]).join(' | '),
  };
}

export const PRESETS = {
  'Grounds and stock basses': [
    { name: 'Romanesca', by: `Traditional, ${ADDED}.`, k: 'Gm', m: '3/2', g: 'air', r: 'italian', b: 'Bb3*6 | F3*6 | G3*6 | D3:#*6 | Bb3*6 | F3*6 | G3*4 D3:#*2 | G3:n*6',
      sourceUrl: 'https://www.earlymusicsources.com/youtube/romanesca', sourceLabel: 'Traditional schema. Early Music Sources, The Romanesca.' },
    { name: 'Passamezzo antico', by: `Traditional, ${ADDED}.`, k: 'Gm', m: '4/4', g: 'pavane', r: 'italian', b: 'G3*4 | F3*4 | G3*4 | D3:#*4 | Bb3*4 | F3*4 | G3*2 D3:#*2 | G3*4',
      sourceUrl: PASSAMEZZO, sourceLabel: 'Traditional schema. Gábor Kovács, section I.1, Passamezzo antico.' },
    { name: 'Passamezzo moderno', by: 'Traditional.', k: 'G', m: '4/4', g: 'pavane', r: 'italian', b: 'G3*4 | C3*4 | G3*4 | D3*4 | G3*4 | C3*4 | G3*2 D3*2 | G2*4',
      sourceUrl: PASSAMEZZO, sourceLabel: 'Traditional schema. Gábor Kovács, section I.2, Passamezzo moderno.' },
    { name: 'Follia', by: 'Corelli, Sonata op. 5 no. 12, 1700. Notes and figures read from Walsh’s London print, page 84.', k: 'Dm', m: '3/4', g: 'folia', r: 'italian', b: 'D3*3 | A2:#*3 | D3:5-6*3 | C3*3 | F3*3 | C3*2 C#3:6*1 | D3*1 Bb2:7-6*2 | A2:#*3 | D3*3 | A2:#*3 | D3:5-6*3 | C3*3 | F3*3 | C3*1.5 C#3:6*0.5 D3*1 | G2:75*1 A2:54-#*2 | D3*3',
      sourceUrl: imslp('12_Violin_Sonatas,_Op.5_(Corelli,_Arcangelo)'), sourceLabel: 'Corelli, Op. 5 No. 12. See the Walsh print, p. 84.' },
    { name: 'Bergamasca', by: 'Traditional.', k: 'G', m: '2/2', g: 'gavotte', r: 'italian', b: 'G3*2 C3*2 | D3*2 G2*2', f: 'G2*4',
      comparison: true, sourceUrl: imslp('Bergamasca_(Abondante,_Giulio)'), sourceLabel: 'Traditional schema. Compare Giulio Abondante’s Bergamasca.' },
    { name: 'Descending tetrachord', by: `Traditional, ${ADDED}.`, k: 'Am', m: '3/4', g: 'passacaille', b: 'A3*3 | G3:6*3 | F3:6*3 | E3:#*3', f: 'A2*3',
      comparison: true, sourceUrl: imslp('Lamento_della_ninfa,_SV_163_(Monteverdi,_Claudio)'), sourceLabel: 'Traditional tetrachord. Compare Monteverdi’s Lamento della ninfa.' },
    { name: 'Chromatic lament', by: `Traditional, ${ADDED}.`, k: 'Dm', m: '3/2', g: 'passacaille', b: 'D3*6 | C#3:6*6 | C3:6*6 | B2:6*6 | Bb2:6*6 | A2:4-#*6', f: 'D3*6',
      sourceUrl: 'https://musictheory.pugetsound.edu/mt21c/DescendingChromaticBassLines.html', sourceLabel: 'Traditional chromatic descent. Figures added.' },
    { name: 'An Italian Ground', by: `From Walsh’s Division Flute, London, 1708, ${ADDED}.`, k: 'Dm', m: '3/4', g: 'chaconne', b: 'D3*3 | G2*3 | C3*3 | F2*3 | Bb2*3 | G2*3 | A2:#*3 | D2*3',
      sourceUrl: imslp('The_Division_Flute_(Walsh,_John)'), sourceLabel: 'John Walsh, The Division Flute. Figures added.' },
  ],
  Dances: [
    dance('Allemanda', 'Am', '4/4', 'allemande', 'italian', CORELLI,
      'Corelli, Op. 4 No. 5, first three bars from Walsh. New close and second strain.',
      'A3*0.5 C4*0.5 B3*0.5 A3*0.5 G#3:6*0.5 F#3*0.5 G#3*0.5 E3*0.5 | A3*0.5 A2*0.5 C3*0.5 A2*0.5 D3:65*0.5 B2*0.5 E3:#*0.5 E2*0.5 | A2*0.5 C3*0.5 E3:6*0.5 C3*0.5 F3:65*0.5 D3*0.5 G3:3*0.5 G2*0.5 | C3*4',
      'C3*0.5 E3:6*0.5 D3*0.5 C3*0.5 B2:6*0.5 A2*0.5 G#2:6*0.5 E2:#*0.5 | A2*1 F3*0.5 E3:6*0.5 D3*1 B2:6*1 | C3:6*0.5 A2*0.5 D3*0.5 B2:6*0.5 E3:4-#*1 E2:#*1 | A2*4'),
    dance('Bourrée', 'C', '2/2', 'bourree', 'french', PHAETON,
      'Lully, Phaéton, first strain after Nicolas Sceaux’s edition. New second strain.',
      'C4*1 B3*1 C4*1 F3*1 | G3*2 E3*2 | A3*1 F3*1 G3*1 G2*1 | C3*3 C3*1 | G2*1 A2:#6*1 B2*1 C3*1 | D3:#*1 B2*1 E3*1 C3*1 | D3:7#3*1 G2*1 D2:7#3*2 | G2*3 C4*1',
      'G3*1 F3:42*1 E3:6*1 C3*1 | F3*2 D3*2 | G3*1 E3*1 A3*1 A2*1 | D3*3 E3:6*1 | F3*1 E3:6*1 D3*1 C3*1 | B2:6*1 G2*1 C3*1 F3*1 | G3:4*1 G3:3*1 G2*2 | C3*4'),
    dance('Canarie', 'Gm', '3/4', 'canarie', 'french', BOURGEOIS,
      'Lully, Le Bourgeois gentilhomme. New figures and second strain.',
      'G3*2 F3:6*1 | Eb3*1.5 F3*0.5 G3*1 | C3*1 D3:#*2 | G2*3 | A2:6*1 F2*2 | Bb2*1 G2*2 | C3*1 A2:6*2 | D3:#*3',
      'D3:#*2 C3*1 | Bb2*1.5 C3*0.5 D3:#*1 | Eb3*1 F3*2 | Bb2*3 | G3*1.5 F3:6*0.5 Eb3*1 | D3:#*1 G2*2 | C3*1 D3:4-#*2 | G2*3'),
    dance('Corrente', 'Am', '3/4', 'courante', 'italian', CORELLI,
      'Corelli, Op. 4 No. 5, from Walsh. New second strain.',
      'A3*3 | G3:6*1 F3:6*2 | E3:#*3 | A3*3 | A3:7*1 B3:5*2 | C4*2 B3:6*1 | A3:6*2 G3:6*1 | F3:5-64*2 E3:6*1 | F3*1 G3:4*1 G2:3*1 | C3*3',
      'C3*3 | B2:6*1 A2*2 | D3*3 | C3:6*1 B2:6*2 | E3:#*2 D3:42*1 | C3:6*2 B2:6*1 | A2*1 D3*2 | F3*2 B2:6*1 | E3:4*1 E3:#*1 E2:#*1 | A2*3'),
    dance('Gaillarde', 'Gm', '3/2', 'gaillarde', 'french', imslp('Ballet_de_l%27Amour_Malade,_LWV_8_(Lully,_Jean-Baptiste)'),
      'Lully, Ballet de l’Amour malade. New figures and second strain.',
      'G2*4 C3*2 | D3:#*6 | G3*2 C3*2 D3:#*2 | G2*6 | Bb2*6 | Eb3*6 | F3*6 | Bb2*6',
      'Bb2*4 F3*2 | G3*4 C3*2 | F3*2 D3:6*2 Eb3*2 | D3:#*6 | G2*4 Bb2:6*2 | C3*4 A2:6*2 | D3:4-#*4 D2:#*2 | G2*6'),
    dance('Gavotta', 'Am', '2/2', 'gavotte', 'italian', CORELLI,
      'Corelli, Op. 4 No. 5, after Walsh. Rearticulated dominant and a new second strain.',
      'A2*2 C4*1 G3*1 | C3:5-6*2 D3*1 E3:#*1 | F3:7-6*2 E3:#*2 | E2:#*2 A3*1 E3:#*1',
      'A2*2 G#2:6*1 A2*1 | F3*2 D3*1 B2:6*1 | C3:6*2 D3*1 E3:#*1 | A2*4'),
    dance('Giga', 'F', '4/4', 'gigue', 'italian', CORELLI,
      'Corelli, Op. 4 No. 7, condensed from Walsh. New second strain.',
      'F3*2 Bb2*1 F3*1 | D3:6*1 E3:5*1 F3*2 | E3:6*2 D3:7*1 G3:7n3*1 | C3*2 D3:6*1 E3:5*1 | B2:6*2 C3*1 E3:6*1 | F3:5-6*2 G3:7n3*1 A3:5*1 | F3:65*1 G3:n*1 C3*2 | C3*4',
      'C3*2 D3:6*1 E3:5*1 | F3*2 G3*1 A3:6*1 | Bb3*2 A3:6*1 G3*1 | C3*2 C4*1 Bb3:42*1 | A3:6*2 D3*1 E3:6*1 | F3*2 Bb2*1 A2:6*1 | G2*1 C3:4*1 C3:3*2 | F2*4'),
    dance('Loure', 'G', '6/4', 'loure', 'french', imslp('French_Suite_No.5_in_G_major,_BWV_816_(Bach,_Johann_Sebastian)'),
      'Original loure. Compare the dance in Bach’s French Suite No. 5.',
      'G2*1.5 A2:6*0.5 B2:6*1 C3*2 A2:6*1 | D3*1.5 C3:42*0.5 B2:6*1 C3*1 D3:4-3*2 | G3*2 F#3:6*1 E3*2 C#3:65*1 | D3*2 G2*1 D2*3',
      'D3*1.5 E3*0.5 F#3:6*1 G3*2 B2:6*1 | C3*1.5 B2:6*0.5 A2*1 D3*2 D2*1 | G2*2 B2:6*1 C3*1.5 B2:6*0.5 A2*1 | D3:4-3*3 G2*3'),
    dance('Marche', 'D', '2/2', 'marche', 'french', PHAETON,
      'Lully, Phaéton, from Nicolas Sceaux’s edition. New second strain.',
      'D4*2 C#4:65*2 | D4*2 G3:65*2 | A3*2 A3*1.5 G3*0.5 | F#3:6*3 F#3:6*1 | G3*1.5 G3*0.5 G3:42*1.5 F#3:6*0.5 | E3*1.5 D3*0.5 C#3:65*2 | D3*1.5 C#3*0.5 B2:#6*1.5 A2*0.5 | E3:#*1.5 F#3*0.5 G#3:65*2 | A3*2 D3:65*2 | E3:#*2 A2*2',
      'A3*2 G3:42*2 | F#3:6*2 D3*2 | G3*2 G3*1.5 F#3:6*0.5 | E3*3 E3*1 | F#3:6*1.5 G3*0.5 A3*1.5 A2*0.5 | D3*2 B2*2 | E3*1.5 D3:42*0.5 C#3:6*2 | D3*2 G3*2 | A3:4-3*2 A2*2 | D3*4'),
    dance('Menuet', 'C', '3/4', 'menuet', 'french', BOURGEOIS,
      'Lully, Le Bourgeois gentilhomme. New figures and second strain.',
      'C4*1.5 B3:6*0.5 C4*1 | F3*1 C3*2 | G3*2 A3:6*1 | B3:6*2 C4*1 | A3*1.5 B3:6*0.5 C4*1 | F3*1 C3*2 | B2:6*2 C3*1 | G2*3',
      'G3*1.5 F3:42*0.5 E3:6*1 | A3*1 D3*2 | G3*2 E3:6*1 | F3*2 C3*1 | D3*1.5 E3:6*0.5 F3*1 | B2:6*1 C3*2 | G3:4-3*2 G2*1 | C3*3'),
    dance('Passepied', 'D', '3/8', 'passepied', 'french', imslp('Les_F%C3%AAtes_de_Ramire,_RCT_40_(Rameau,_Jean-Philippe)'),
      'Rameau, Les Fêtes de Ramire. New figures and second strain.',
      'D4*0.5 C#4:6*0.5 B3*0.5 | A3*0.5 G3:6*0.5 F#3:6*0.5 | F#3:6*0.5 E3:6*0.5 D3*0.5 | A3*1 D4*0.5 | D4*0.5 C#4:6*0.5 B3*0.5 | A3*0.5 G3:6*0.5 F#3:6*0.5 | G3*0.5 A3*1 | D3*1 D4*0.5',
      'A3*0.5 G3:42*0.5 F#3:6*0.5 | B3*0.5 A3:6*0.5 G3*0.5 | E3*0.5 C#3:6*0.5 A2*0.5 | D3*1 A3*0.5 | B3*0.5 A3:6*0.5 G3*0.5 | F#3:6*0.5 E3*0.5 D3*0.5 | G3*0.5 A3*1 | D3*1.5'),
    dance('Pavane', 'Gm', '2/2', 'pavane', 'mixed', imslp('Pavan_and_chacony_in_g_(Purcell,_Henry)'),
      'Original pavane. Compare Purcell’s Pavane in G minor.',
      'G2*2 G3*1 F3:6*1 | Eb3*2 D3:#*2 | G3*2 C3*1 D3:#*1 | G2*4 | Bb2*2 Bb3*1 A3:6*1 | G3*2 F3*2 | Eb3*1 C3*1 D3:4-#*2 | G2*4',
      'Bb2*2 F3*2 | G3*2 D3:#*2 | Eb3*2 Bb2*2 | C3*2 D3:#*2 | G2*2 C3*1 Bb2:6*1 | A2:6*2 D3:#*2 | G3*1 C3*1 D3:4-#*2 | G2*4'),
    dance('Rigaudon', 'D', '2/2', 'rigaudon', 'french', imslp('David_et_Jonathas_(Charpentier,_Marc-Antoine)'),
      'Charpentier, David et Jonathas. New figures and second strain.',
      'D3*3 D3*1 | G3*1 F#3:6*1 E3:65*1 A3*1 | D3*3 D4*1 | C#4:6*1 D4*1 G3*1 A3*1',
      'A2*3 A3*1 | B3*1 A3:6*1 G3*1 F#3:6*1 | E3*1 G3*1 A3*1 A2*1 | D3*4'),
    dance('Rondeau', 'Dm', '2/2', 'gavotte', 'french', imslp('Abdelazer,_Z.570_(Purcell,_Henry)'),
      'Original gavotte en rondeau. Compare the refrain and couplets in Purcell’s Abdelazer.',
      'D3*2 F3:6*1 E3:6*1 | D3*2 Bb2*1 G2*1 | A2:4-#*2 A3:#*1 A2:#*1 | D3*4',
      'F3*2 E3:6*1 D3*1 | G3*1 C3*1 F3*1 Bb2*1 | E3:6*1 F3*1 C3:4-3*2 | F2*2 G2*1 A2:#*1',
      'G2*2 G3*1 F3:42*1 | E3:6*2 A2:#*2 | Bb2*1 C3*1 D3*1 E3:6*1 | F3*2 C3*2 | Bb2*2 Bb2:6*2 | A2:7-6*2 F3:6*2 | E3:4-#*2 E2:7#3*2 | A2:#*2 G2*1 A2:#*1'),
    dance('Sarabanda', 'A', '3/2', 'sarabande', 'italian', CORELLI,
      'Corelli, Op. 4 No. 3, condensed from Walsh. New second strain.',
      'G#3:6*1 F#3*1 G#3*1 E3*1 A3*1 A2*1 | E3*1 D#3*1 E3*1 F#3*1 G#3*1 E3*1 | F#3:7*2 B2:7#3*4 | E3*6 | A3:9-8*4 C#4:6*2 | B3:7#3*4 E3*2 | A3:65*1 F#3*1 B3:4*2 B2:#*2 | E3*6',
      'E3*2 A3:9-8*4 | D3*2 E3*2 C#3:6*2 | B2*2 C#3:6*2 A2*2 | D3*6 | F#3*2 B2*4 | E3*2 C#3:6*2 D3*2 | B2*2 E3:4-3*4 | A2*6'),
    dance('Siciliana', 'Dm', '12/8', 'sicilienne', 'italian', imslp('Recorder_Sonata_in_F_major,_HWV_369_(Handel,_George_Frideric)'),
      'Handel, Recorder Sonata HWV 369, opening adapted. New figures and second strain.',
      'D3*1 E3:6*0.5 F3:6*1 G3:6*0.5 A3:#*1 A2:#*0.5 A3:#*1 G3:42*0.5 | F3:6*1 G3:6*0.5 A3:6*1 Bb3*0.5 C4*1 C3*0.5 C4*1 F3*0.5 | Bb3*1 A3:6*0.5 Bb3*1 G3:6*0.5 A3:6*1 G3:6*0.5 F3:6*1 E3:6*0.5 | D3*1.5 A2:#*1.5 D3*3',
      'F3*0.75 E3:6*0.25 D3*0.5 C3:6*1 Bb2*0.5 A2:6*1 G2*0.5 C3*1.5 | F3*1 E3:6*0.5 D3*1.5 G3*0.75 F3:42*0.25 E3:6*0.5 A2:#*1.5 | Bb2*1 A2:6*0.5 G2*1.5 C3*1 Bb2:42*0.5 A2:6*1.5 | G2*1 Bb2:6*0.5 A2:4-#*1.5 D3*3'),
  ],
  'Airs and sonatas': [
    { name: 'Francesca Caccini, O chiome belle', k: 'C', m: '3/2', g: 'air', r: 'italian', n: 1, q: 106,
      by: 'Francesca Caccini, O chiome belle. Florence, 1618, p. 98. Shorter values, new figures.',
      sourceUrl: 'https://s9.imslp.org/files/imglnks/usimg/9/9f/IMSLP297159-PMLP32886-Caccini%2C_Francesca_-_Il_Primo_Libro_delle_Musiche_%281618%29.pdf#page=104',
      sourceLabel: 'Francesca Caccini, 1618 print, p. 98. Bass adaptation, one strophe.',
      b: 'C4*1 B3:6*1 A3*1 G3*1.5 A3*0.5 B3:6*1 | A3*2 E3:6*1 F3*2 F3*1 | F3*1 E3:6*1 D3*1 C3*1 A2*1 B2:6*1 | C3*1 D3*2 G2*2 G2*1 | E3:6*1 F3*1 G3*1 A3*2 F3*1 | G3*1 A3*2 D3*1 E3:6*1 F3*1 | D3*1 E3*2 A2*2 A2*1 | F3*1 E3:6*2 G3*2 G2*1 | C3*6' },
    { name: 'Barbara Strozzi, Lagrime mie', k: 'Em', m: '4/4', g: 'air', r: 'italian', n: 1, q: 48,
      by: 'Barbara Strozzi, Lagrime mie. Venice, 1659, p. 76. Opening lament, reduced and refigured.',
      sourceUrl: 'https://tile.loc.gov/image-services/iiif/public:music:musihas-200154784:musihas-200154784.0080/full/pct:50.0/0/default.jpg',
      sourceLabel: 'Barbara Strozzi, Op. 7, 1659 print, p. 76. Opening bass reduction.',
      b: 'E3*4 | E3*4 | E3*2 F#3:6*2 | E3*2 D3:6*1 E3*1 | D3:6*2 C3:7*2 | C3:7-6*4 | B2:#*4 | B2:6*1 A2*1 G2*2 | G2*2 G3*2' },
    { name: 'Isabella Leonarda, Sonata duodecima', k: 'Dm', m: '4/4', g: 'air', r: 'italian', n: 1, q: 58,
      by: 'Isabella Leonarda, Sonata duodecima. Bologna, 1693. Adagio with the violin’s opening turns reduced into the figures. Editorial close.',
      sourceUrl: 'https://www.bibliotecamusica.it/cmbm/images/ripro/gaspari/AA/AA193/AA193_096.jpg',
      sourceLabel: 'Isabella Leonarda, Organo, 1693, p. 36. D pedal to beat 3 of bar 7. Added figures and closing bars.',
      b: 'D3*4 | D3*4 | D3:9#75-53*4 | D3:64-53*4 | D3:9#75-53*4 | D3*4 | D3*2 Bb2:5-6*2 | A2:#*2 B2:6*2 | D3*2 G2*1 A2:#*1 | Bb2*4 | Bb2*2 A2:#*2 | G2*2 A2:4-#*2 | D3*4' },
  ],
  'Chaconnes and passacailles': [
    { name: 'Lully, Passacaille from Armide', by: `Paris, 1686. ${LULLY}, without the bass’s drop of an octave at each cadence.`, k: 'Gm', m: '3/4', g: 'passacaille', r: 'french', b: 'G3*3 | F3:5-6*3 | Eb3:7-6*3 | D3:64-#*3 | G2*1 G3*2 | F3:5-6*3 | Eb3:7-6*3 | D3:64-#*3', f: 'G2*3',
      sourceUrl: mutopia(935), sourceLabel: 'Armide, edited by Nicolas Sceaux. Octave drops omitted.' },
    { name: 'Lully, Chaconne from Phaéton (excerpt)', by: 'Paris, 1683. Eight-bar opening from the pickup through beat one of bar 9. Ed. Nicolas Sceaux.',
      k: 'G', m: '3/4', g: 'chaconne', r: 'french',
      b: 'G3*1 G3*1 | D3*2 D3*1 | E3:[]-6*2 C3*1 | D3:7*1 D2*2 | G2*1 G3*2 | D3*2 D3*1 | E3:[]-6*2 C3*1 | D3:64*1 D2*2 | G2*1',
      sourceUrl: PHAETON, sourceLabel: 'Phaéton, Act II, scene V, no. 2-8. Opening ground from Nicolas Sceaux’s edition.' },
    { name: 'Lully, Chaconne from Le Bourgeois gentilhomme', by: `Paris, 1670, ${ADDED}.`, k: 'G', m: '3/4', g: 'chaconne', r: 'french', b: 'G2*1 G3*2 | F#3:6*3 | E3*2 C3*1 | D3*1 D2*2 | G2*1 G3*2 | F#3:6*2 D3*1 | E3*3 | C3*1 D3*1 D2*1', f: 'G2*3',
      sourceUrl: BOURGEOIS, sourceLabel: 'Le Bourgeois gentilhomme. Figures added.' },
    { name: 'Monteverdi, Ciaccona from Zefiro torna', by: 'Venice, 1632, read from the print, which has almost no figures.', k: 'G', m: '3/2', g: 'chaconne', r: 'italian', b: 'G2*2 G2*4 | G2*2 D3*4 | E3*2 B2*4 | C3*2 D3*4', f: 'G2*6',
      sourceUrl: imslp('Zefiro_torna,_SV_251_(Monteverdi,_Claudio)'), sourceLabel: 'Monteverdi, Zefiro torna, SV 251.' },
    { name: 'Marini, Passacalio', by: `Venice, 1655, notes read from the print, ${ADDED}.`, k: 'Gm', m: '3/2', g: 'passacaille', r: 'italian', b: 'F3:6*2 D3*4 | Eb3*2 C3*4 | C#3:6*2 D3:#*4 | G2*4 G3*2', f: 'G2*6',
      sourceUrl: imslp('Passacalio,_Op.22_No.25_(Marini,_Biagio)'), sourceLabel: 'Biagio Marini, Op. 22 No. 25. Figures added.' },
    { name: 'Pachelbel, Canon in D', by: 'The bass has no figures.', k: 'D', m: '4/4', g: 'chaconne', b: 'D3*1 A2*1 B2*1 F#2*1 | G2*1 D2*1 G2*1 A2*1', f: 'D3*4',
      sourceUrl: imslp('Canon_and_Gigue_in_D_Major_(Pachelbel,_Johann)'), sourceLabel: 'Pachelbel, Canon and Gigue in D. Unfigured bass.' },
    { name: 'Bach, Passacaglia in C minor', by: `BWV 582, ${ADDED}.`, k: 'Cm', m: '3/4', g: 'passacaille', b: 'C2*2 C3*1 | G3:n*2 Eb3*1 | F3*2 G3:n*1 | Ab3*2 F3*1 | G3:n*2 D3:6*1 | Eb3*2 B2:6*1 | C3*2 F2*1 | G2:4-n*3', f: 'C2*3',
      sourceUrl: mutopia(741), sourceLabel: 'Bach, BWV 582. Figures added.' },
    { name: 'Bach, Ciaccona in D minor', by: 'BWV 1004, the opening, an octave down. Figures taken from the violin’s chords.', k: 'Dm', m: '3/4', g: 'chaconne', q: 60, b: 'D3*1 D3*2 | D3:42*1 C#3:65*2 | D3*1 Bb2*2 | G2*1 A2:64*1 C#3:6*1', f: 'D3*3',
      sourceUrl: imslp('Violin_Partita_No.2,_BWV_1004_(Bach,_Johann_Sebastian)'), sourceLabel: 'Bach, BWV 1004. Reduction an octave down.' },
  ],
  Toccatas: [
    { name: 'Bach, Toccata in D minor', by: 'BWV 565, bars 1 to 12 reduced to their bass. Figures taken from the organ’s chords.', k: 'Dm', m: '4/4', n: 1, g: 'toccata', b: 'D3*4 | D2:#742*2 D2:#*2 | E4*1 D4*1 C4*1 Bb3*1 | A3*1 G3*1 F3*1 E3*1 | D3*1 C#3*1 D2:#742*2 | D2*4',
      sourceUrl: imslp('Toccata_and_Fugue_in_D_minor,_BWV_565_(Bach,_Johann_Sebastian)'), sourceLabel: 'Bach, BWV 565. Reduction of the opening.' },
    { name: 'Muffat, Toccata prima', by: 'Salzburg, 1690, the opening over its held pedal. Figures taken from the organ’s chords.', k: 'Dm', m: '4/4', n: 1, g: 'toccata', b: 'D2*4 | D2:5-6*4 | D2:5-64*4 | D2:4-#*2 D2:n6*1 D2:#742*1 | D2:#*4',
      sourceUrl: imslp('Apparatus_Musico-Organisticus_(Muffat,_Georg)'), sourceLabel: 'Muffat, Apparatus musico-organisticus. Opening pedal.' },
    { name: 'Durezze e ligature', by: 'Bass and figures written for this page, after the slow Italian toccatas of held dissonances.', k: 'Dm', m: '2/2', n: 1, g: 'toccata', r: 'italian', b: 'D3*4 | G3:7-6*4 | F3:7-6*4 | E3:7-6*4 | D3:4-#*4 | G2*4 | C3:4-3*4 | F2*4 | Bb2:7-6*4 | A2:4-#*4 | D3:n6*4 | A2:4-#*4 | D2:#*4',
      comparison: true, sourceUrl: imslp('Toccata_di_Durezze_et_Ligature_(Trabaci,_Giovanni_Maria)'), sourceLabel: 'Original exercise. Compare Giovanni Maria Trabaci’s toccata.' },
  ],
};

// R115 can now hear paired short bars. Move the approach into the strain it
// introduces. At a repeat the two partial bars meet on one continuous pulse.
// Changes to editorial second strains are explicit, including the tonic length.
function pickupDance(name, replacements) {
  const preset = PRESETS.Dances.find(p => p.name === name);
  const {sections, order} = preset.form;
  for (const label of Object.keys(sections)) {
    const [head, before, after] = replacements[label];
    if (!sections[label].endsWith(before)) throw Error('Check the close of ' + name + ' ' + label);
    sections[label] = head + ' | ' + sections[label].slice(0, -before.length) + after;
  }
  preset.form.pickup = true;
  preset.b = order.map(k => sections[k]).join(' ');
}

pickupDance('Bourrée', {
  A: ['C4*1', 'G2*3 C4*1', 'G2*3'],
  B: ['D3*1', 'C3*4', 'C3*3'],
});
pickupDance('Passepied', {
  A: ['D4*0.5', 'D3*1 D4*0.5', 'D3*1'],
  B: ['E3*0.5', 'D3*1.5', 'D3*1'],
});
pickupDance('Gavotta', {
  A: ['A3*1 E3:#*1', 'E2:#*2 A3*1 E3:#*1', 'E2:#*2'],
  B: ['D3*1 E3:#*1', 'A2*4', 'A2*2'],
});
pickupDance('Rondeau', {
  A: ['G2*1 A2:#*1', 'D3*4', 'D3*2'],
  B: ['D3*1 C3*1', 'F2*2 G2*1 A2:#*1', 'F2*2'],
  C: ['F3*1 D3:#*1', 'A2:#*2 G2*1 A2:#*1', 'A2:#*2'],
});

// Append after pickup_dances.js in the R115 preview. Original bass and figures.
{
  const courante = dance('Courante', 'Gm', '3/2', 'courante', 'french',
    imslp('Pieces_de_clavecin,_1687_(Jacquet_de_La_Guerre,_Elisabeth)'),
    'Original study. Three beats give way to two.',
    'D3:#*1 | G2*2 Bb2:6*1 A2:6*1 G2*2 | C3*3 Bb2:6*1 A2:6*2 | ' +
    'Bb2*1.5 C3*0.5 D3:6*2 Eb3*2 | D3:4-#*4 G2*2 | ' +
    'G3*2 F3:6*2 Eb3*2 | D3:6*1 C3*1 Bb2*2 Eb3*2 | C3*3 F2:7*3 | Bb2*3 Bb3*2',
    'F3*1 | Bb2*3 A2:6*1 G2*2 | F2*2 Bb2*1 C3*1 D3:6*2 | ' +
    'Eb3*2 D3:6*2 C3*2 | F2:7*3 Bb2*3 | Bb3*1.5 A3:6*0.5 G3*2 F3:6*2 | ' +
    'Eb3*2 C3:6*2 Bb2:6*2 | C3*3 D3:4-#*3 | G3*3 G2*2');
  courante.comparison = true;
  courante.sourceLabel = 'Compare the courantes in Élisabeth Jacquet de La Guerre’s Pièces de clavecin, Livre 1 (1687).';
  courante.form.pickup = true;
  courante.b = courante.form.order.map(k => courante.form.sections[k]).join(' ');
  const index = PRESETS.Dances.findIndex(p => p.name === 'Corrente');
  if (index < 0) throw Error('Missing Italian Corrente');
  PRESETS.Dances.splice(index + 1, 0, courante);
}
