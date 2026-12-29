import { KEYS, LENGTHS, LETTERS, LONG, METERS, alterOf, barLength, chords, clean, forPlayer, inRange, keyAlter, layout, midiOf, repeats, restOf, signature, voicing, write } from './music.js?v=4e80dcf1b0ec';
import margin from './margins.js';
import { ask, drop, hurry, request, spare, start, waiting } from './players.js?v=4e80dcf1b0ec';
import NUMERALS from './numerals.js';
import PENS from './pens.js';
import { FIGURES_Y, SPACE, UNDER, castOff, cell, engrave, flourish, handNotes, handStaff, lineAt, stepAt } from './staff.js?v=4e80dcf1b0ec';
import { Keyboard, Performance } from './audio.js?v=4e80dcf1b0ec';
import { PRESETS } from './presets.js?v=4e80dcf1b0ec';
import { compact, credited, encode, expand, passage, route, sections, spliceNotes } from './repeats.js?v=4e80dcf1b0ec';
import { editRepeats } from './repeat_menu.js?v=4e80dcf1b0ec';
import { formOf, atStrain } from './form.js?v=4e80dcf1b0ec';
import { BEGIN, explain, next } from './explain.js?v=4e80dcf1b0ec';
import { CLOSING, FLORID, REGIONS, TIMING, characterOf, genreName } from './character.js?v=4e80dcf1b0ec';
import { CHOICES, address, open } from './address.js?v=4e80dcf1b0ec';
import { body as roundOf, fitting, heard, inWriting, last as lastRounds, pack, placed, strike, unpack } from './take.js?v=4e80dcf1b0ec';

const $ = (id) => document.getElementById(id);
const staff = $('staff'), scroll = $('scroll'), field = $('figure'), status = $('status');
// The figures offered, with the ones the page's own basses use most among them: [figure, its name, a short name].
const COMMON = {
  held: [['', 'Plain chord', 'Plain'], ['6', 'Sixth chord', 'Sixth'], ['65', 'Six five'], ['43', 'Four three'], ['42', 'Four two'], ['64', 'Six four'],
    ['7', 'Seventh chord', 'Seventh'], ['9', 'Ninth chord', 'Ninth'], ['54', 'Five four'], ['97', 'Nine seven'],
    ['t.s.', 'Tasto solo, the bass alone until the next figure', 'Bass alone'], ['unis.', 'All’unisono, the bass in octaves until the next figure', 'Octaves']],
  signed: [['#', 'Sharp third', 'Sharp third'], ['b', 'Flat third', 'Flat third'], ['n', 'Natural third', 'Natural third'], ['#6', 'Sharp sixth', 'Sharp sixth'], ['b6', 'Flat sixth', 'Flat sixth'], ['n6', 'Natural sixth', 'Natural sixth'],
    ['b5', 'Flat fifth', 'Flat fifth'], ['6b5', 'Six, flat five', 'Six, flat 5'], ['#42', 'Sharp four, two', 'Sharp 4, 2'], ['b7', 'Flat seventh', 'Flat seventh'], ['7#3', 'Seventh with a sharp third', 'Seventh, sharp 3rd'], ['#742', 'Sharp seven, four, two', 'Sharp 7, 4, 2']],
  moving: [['5-6', 'Fifth, then sixth', 'Fifth, sixth'], ['6-5', 'Sixth, then fifth', 'Sixth, fifth'], ['4-3', 'Fourth, then third', 'Fourth, third'], ['4-#', 'Fourth, then sharp third', 'Fourth, sharp 3rd'], ['7-6', 'Seventh, then sixth', 'Seventh, sixth'], ['7-#6', 'Seventh, then sharp sixth', 'Seventh, sharp 6th'],
    ['8-7', 'Octave, then seventh', 'Octave, seventh'], ['9-8', 'Ninth, then octave', 'Ninth, octave'], ['64-53', 'Six four, then plain', 'Six four, plain'], ['64-#', 'Six four, then sharp third', 'Six four, sharp 3rd'], ['54-#', 'Five four, then sharp third', 'Five four, sharp 3rd'], ['94-83', 'Nine four, then eight three', 'Nine four, plain']],
};
// Different ways of typing the same figures count as one.
const same = (fig) => JSON.stringify(layout(fig) ?? fig);
const NAMES = new Map(Object.values(COMMON).flat().map(([fig, name]) => [same(fig), [fig, name]]));
const LENGTH_NAMES = { 0.25: 'sixteenth', 0.5: 'eighth', 0.75: 'dotted eighth', 1: 'quarter', 1.5: 'dotted quarter', 2: 'half', 3: 'dotted half', 4: 'whole', 6: 'dotted whole', 8: 'breve', 16: 'longa' };
const OLD_NAMES = { 0.25: 'semifusa', 0.5: 'fusa', 0.75: 'dotted fusa', 1: 'semiminim', 1.5: 'dotted semiminim', 2: 'minim', 3: 'dotted minim', 4: 'semibreve', 6: 'dotted semibreve', 8: 'breve', 16: 'longa' };

// ---- the piece, kept in the address ----
let piece;
try { piece = open(new URLSearchParams(location.hash.slice(1))); } catch { piece = open(new URLSearchParams()); }
let selected = piece.notes.length ? 0 : -1, sounding = -1, ghost = null, columns = [];
let unreadable = new Set();
// While the staff is empty, a pale keynote stands where the first note will. Whatever is done to it writes it.
const pale = () => { const letter = LETTERS.indexOf(piece.key[0]); return { step: letter + (letter > 3 ? 14 : 21), acc: null, dur: 1, fig: '' }; };
const seen = () => (piece.notes.length ? piece : { ...piece, notes: [pale()] });
function begin() {
  if (piece.notes.length) return;
  piece.notes = [pale()];
  selected = 0;
  changed();
}

function save() {
  history.replaceState(history.state, '', '#' + address(piece));
}

// Every state of the piece, for Undo.
const past = [];
let current = { hash: location.hash, selected };
function remember() {
  if (location.hash === current.hash) return;
  past.push(current);
  if (past.length > 200) past.shift();
  current = { hash: location.hash, selected };
}
function undo() {
  const back = past.pop();
  if (!back) return;
  history.replaceState(history.state, '', back.hash || location.pathname + location.search);
  piece = open(new URLSearchParams(back.hash.slice(1)));
  selected = Math.min(back.selected, piece.notes.length - 1);
  current = { hash: location.hash, selected };
  show();
  changed({ record: false });
}

// ---- the player ----
let workerState = 'loading';
function boot() {
  workerState = 'loading';
  prepared = null;
  lift();
  getReady();
  start((state) => {
    // The later players only make it quicker, so their arrival is no news.
    if (state === workerState) return;
    workerState = state;
    if (state === 'ready' && news === LOADING) say(WORKING);
    if (state === 'failed' && !opened && !sent) fail();
    // A take that was sent can be heard without the player.
    else if (state === 'failed') sent && !taken ? prompt() : say('The player could not load. Press Play to try again.');
    else { prepareSoon(); setTimeout(settle, 4000); }
  });
}
// ---- opening the page ----
// The page has loaded when pressing Play will sound at once, and not before. Until then a veil lies over everything that needs the
// player, and none of it answers. The veil is drawn off from the left as the player, its first performance and its sounds arrive.
const LOADING = 'The player is loading, and will then begin.', WORKING = 'Working out how to play it.';
const SOUNDS = 600000;                              // about what the keys of a first performance come to, in bytes
let opened = false, more = { bytes: SOUNDS, seconds: 1 }, voiced = 0;
function left() {
  const { left: seconds } = waiting(opened ? undefined : more);
  if (seconds === null || (sent && !opened)) return '';
  return seconds < 5 ? ' A few seconds left.' : seconds < 55 ? ` About ${5 * Math.round(seconds / 5)} seconds left.` : seconds < 90 ? ' About a minute left.' : ` About ${Math.round(seconds / 60)} minutes left.`;
}
function lift() {
  clearTimeout(lift.timer);
  document.documentElement.style.setProperty('--here', opened ? 1 : sent ? voiced : waiting(more).share);
  const line = status.querySelector('span'), text = left();
  if (line && line.textContent !== text) line.textContent = text;
  if (workerState === 'loading' || !opened) lift.timer = setTimeout(lift, 250);
}
const keysOf = ({ notes }) => [new Set(notes.map((note) => note[0])), notes.some((note) => note[3])];
// Key by key, to know how many of them have come.
async function sounds(reading) {
  const [keys, octaves] = keysOf(reading), [first, ...rest] = keys, board = keyboard();
  let come = 0;
  const load = (key) => board.load([key], octaves).then(() => { come += 1; voiced = come / keys.size; more = { bytes: SOUNDS * (1 - voiced), seconds: 0 }; });
  await load(first);
  await Promise.all(rest.map(load));
}
async function getReady() {
  const turn = getReady.turn = (getReady.turn ?? 0) + 1;
  let mine;
  do {
    mine = piece;
    more = { bytes: SOUNDS, seconds: 1 };
    voiced = 0;
    // A take that was sent needs only the instrument. An empty staff has the player try the pale note, since its first try is its slowest.
    const reading = sent ?? await (mine.notes.length ? (prepared ??= stretch(10, { opening: true })).result : ask({ kind: 'realize', config: configuration({ of: seen(), passes: 1 }) }));
    if (turn !== getReady.turn || reading.error === 'offline') return;
    // Figures that cannot be played are for the reader to change, so the page opens on those too.
    try { if (!reading.error) await sounds(reading); } catch (error) { console.warn(error); if (turn === getReady.turn) fail(); return; }
    if (turn !== getReady.turn) return;
  } while (mine !== piece);
  opened = true;
  document.documentElement.classList.remove('loading');
  document.body.removeAttribute('aria-busy');
  for (const part of document.querySelectorAll('[inert]')) part.inert = false;
  lift();
  prompt();
}
// Without the player the page stays shut, and says so.
function fail() {
  getReady.turn += 1;
  workerState = 'failed';
  clearTimeout(lift.timer);
  prompt();
}
// Keep the page and the player on this device for the next visit, once this one is under way.
async function settle() {
  if (settle.done || !('serviceWorker' in navigator) || navigator.connection?.saveData) return;
  settle.done = true;
  try {
    await navigator.serviceWorker.register(new URL('./sw.js', import.meta.url));
    const { active } = await navigator.serviceWorker.ready, here = new URL('.', import.meta.url).href;
    const parts = ['worker.js?v=4e80dcf1b0ec', 'bridge.py?v=4e80dcf1b0ec', 'player.zip?v=4e80dcf1b0ec', 'instrument.json', 'organ_return.py?v=4e80dcf1b0ec', 'repeats.js?v=4e80dcf1b0ec', 'repeat_menu.js?v=4e80dcf1b0ec', 'form.js?v=4e80dcf1b0ec', 'source.js?v=4e80dcf1b0ec', 'source.css?v=4e80dcf1b0ec'].map((name) => here + name);
    active.postMessage([...new Set([location.href.split('#')[0], ...parts, ...window.performance.getEntriesByType('resource').map(({ name }) => name).filter((name) => name.startsWith(here))])]);
  } catch { /* The page works as well without it. */ }
}
// The line above the staff: news if there is any, otherwise what to do next.
let news = '', whole = null;     // `whole` is the ready-made bass, while it is unchanged
function say(text) { news = text; prompt(); }
function prompt() {
  const note = piece.notes[selected], keys = !matchMedia('(pointer: coarse)').matches;
  done.figured ||= piece.notes.some(({ fig }) => fig); done.several ||= piece.notes.reduce((sum, { dur }) => sum + dur, 0) >= barLength(piece.meter);
  // The first few seconds of the first playing say what is being shown.
  if (performance) done.played ??= performance;
  const first = performance && done.played === performance && performance.now < 8 && !ending;
  if (!opened) return shut();
  offer(news || performance || busy ? '' : sent && !taken ? 'sent' : !taken ? '' : taken.take === sent ? 'heard' : 'made');
  status.value = news || (listening && performance ? listeningStatus() : performance ? (first && replaying === sent && sent ? 'This is the take you were sent. The upper staff shows the chords the player chose.'
    : replaying ? 'This is the same take again.' : first && !whole?.form && !sections(piece).length ? 'The upper staff shows the chords the player has chosen. Each playing chooses again.' : playing())
    : !note ? BEGIN(keys)
      : note.rest ? 'This is a rest. Type a letter to put a note here.'
        : whole && !looking ? whole.by : lesson(keys));
  if (whole && status.value === whole.by && (status.scrollHeight > status.clientHeight ||
      status.scrollWidth > status.clientWidth)) status.value = phoneCredit(whole);
  // The time left is only to look at: a screen reader would have to say every change of it.
  if (news === LOADING) status.insertAdjacentHTML('beforeend', `<span aria-hidden="true">${left()}</span>`);
}
// The same line while the page is shut.
function shut() {
  const failed = workerState === 'failed', text = failed ? 'The player could not load.' : sent ? 'Loading the take you were sent.' : 'Loading the player.';
  if (shut.said === text) return;
  shut.said = status.value = text;
  status.insertAdjacentHTML('beforeend', failed ? ' <button type="button">Try again</button>' : `<span aria-hidden="true">${left()}</span>`);
  if (failed) status.lastChild.addEventListener('click', () => { boot(); prompt(); check(); });
}
// What the shaded note asks for, and then the next step, until each has been taken once.
const done = { figured: false, several: false, played: null };
let looking = false;                                // a note of a ready-made bass has been chosen
function lesson(keys) {
  const [asks, others] = explain(piece.notes, selected, signature(piece.key)) ?? ['These figures cannot be read yet.', ''], step = next(done, keys);
  return [asks, step || others].filter(Boolean).join(' ');
}

// ---- takes ----
// `sent` came with the address, and `taken` is what was heard last. An edit lets go of both.
let sent = null, taken = null, replaying = null, nudged = false;
const DEFAULT = 45, LIMIT = 180;                   // seconds offered to begin with, and at most
const keep = (all) => { if (all) taken = { all, take: lastRounds(all, fitting(all, DEFAULT)) }; };
// After a take the line above the staff offers it. Why it is worth keeping is said once.
function offer(state) {
  const line = $('take');
  if (line.dataset.state === state) return;
  if (line.dataset.state === 'made') nudged = true;
  line.dataset.state = state;
  line.hidden = !state;
  status.hidden = Boolean(state);
  if (!state) return;
  $('taking').textContent = { sent: 'Someone shared this take with you. Press Play to hear it.', heard: 'Play makes new choices over the same bass. You can also ', made: nudged ? '' : 'The next playing will be different. ' }[state];
  $('again').textContent = state === 'heard' ? 'hear this take again' : nudged ? 'Hear this take again' : 'Hear this one again';
  $('again').hidden = state === 'sent';
  $('or').textContent = { sent: '', heard: '.', made: ' or ' }[state];
  $('share').hidden = $('full').hidden = state !== 'made';
}
// Plays the very notes of a take, which needs the instrument and not the player.
async function replay(take) {
  if (busy) return;
  halt();
  const turn = turns += 1;
  busy = true;
  replaying = take;
  transport();
  try {
    const awake = wake(), board = keyboard();
    say('Loading the instrument.');
    await Promise.all([awake, board.load(new Set(take.notes.map((note) => note[0])), take.notes.some((note) => note[3]))]);
    if (turn !== turns) return;
    say('');
    audition.bus?.gain.setTargetAtTime(0, context.currentTime, 0.03);
    round = 1;
    const mine = performance = new Performance(board, {
      onBass: (i, n) => { performed = i; sounding = route(piece)?.[i] ?? i; round = n; draw({ follow: true }); },
      onNeed() {},
      onEnd: () => { if (performance === mine) { performance = replaying = null; taken ??= { all: null, take }; } sounding = -1; draw(); transport(); prepareSoon(); },
    });
    if (take === sent) done.played = mine;
    mine.add(take, { count: body(), rounds: take.rounds, last: true });
    record();
  } catch (error) {
    console.warn(error);
    replaying = null;
    if (turn === turns) say('The instrument could not load. Press Play to try again.');
  } finally {
    if (turn === turns) { busy = false; transport(); }
  }
}

let checking = 0;
async function check() {
  const turn = checking += 1, count = piece.notes.length;
  const map = route(piece), { text, finish } = forPlayer(expand(piece));
  if (!count) { unreadable = new Set(); return; }
  const flags = await ask({ kind: 'read', text: finish ? `${text} ${finish}` : text, key: piece.key }, { first: true });
  if (turn !== checking || !Array.isArray(flags)) return;
  unreadable = new Set(flags.flatMap((ok, i) => (ok ? [] : [map?.[i] ?? i])));
  draw();
  if (unreadable.size) say('The player cannot read the figures marked with a question mark. Pick another chord there.');
  else if (news.startsWith('The player cannot')) say('');
}

// `seed` is this playing. The piece's own seed only settles its character. With `lead`, the music goes on into two notes of the
// next round. With one note, or none, the player slows down as if to end.
function configuration({ of = piece, seed = of.seed, passes = of.passes || 4, lead = false } = {}) {
  of = expand(of);
  const { text, finish, silent, hands, light } = forPlayer(of), [top, bottom] = of.meter.split('/').map(Number);
  // The player takes quarter meters as a count and the others as a signature.
  const { bpm, region, florid, timing, closing, genre } = characterOf(of);
  const config = {
    text, key: of.key, meter: bottom === 4 && top < 5 ? top : of.meter, passes, seed, tries: 4, silent,
    instrument: of.instrument, bpm, timing, closing, style: genre, school: REGIONS[region].school, florid: of.ornaments ? florid : 0,
  };
  if (lead) config.finish = text.split(' ').filter((note) => note !== '|').slice(0, 2).join(' ');
  else if (finish) config.finish = finish;
  else if (of.finish && of.passes === 1 && of.notes.length > 1) {
    const split = text.lastIndexOf(' ');
    config.finish = text.slice(split + 1);
    config.text = text.slice(0, split).replace(/ [|]$/, '');
  }
  if (hands.length) config.hands = hands;
  if (light.length) config.light = light;
  const form = formOf(of);
  if (form) config.form = form;
  return config;
}

// A touch on the score belongs to the browser until Stop or the end of the take.
const handset = matchMedia('(max-width: 760px), (pointer: coarse) and (max-width: 999px) and (max-height: 540px)');
const followMusic = $('follow');
let listening = false;
function listen() {
  const active = handset.matches && Boolean(performance || busy);
  if (active === listening) return;
  listening = active;
  press = ghost = null;
  followMusic.hidden = true;
  if (active) {
    for (const sheet of document.querySelectorAll(':popover-open')) sheet.hidePopover();
    if (![$('play'), $('stop'), $('last')].includes(document.activeElement)) $('play').focus({ preventScroll: true });
  }
  box.inert = document.querySelector('footer').inert = active;
  staff.setAttribute('tabindex', active ? '-1' : '0');
  staff.setAttribute('role', active ? 'img' : 'application');
  if (active) {
    staff.removeAttribute('aria-describedby');
    scroll.setAttribute('tabindex', '0');
    scroll.setAttribute('role', 'region');
    scroll.setAttribute('aria-label', 'Score');
  } else {
    staff.setAttribute('aria-describedby', 'keys');
    for (const name of ['tabindex', 'role', 'aria-label']) scroll.removeAttribute(name);
  }
  document.body.classList.toggle('listening', active);
  if (!active) requestAnimationFrame(() => { if (!listening) draw({ follow: true }); });
}
handset.addEventListener('change', listen);
function listeningStatus() {
  if (context.state !== 'running') return 'Paused.';
  if (replaying) return replaying === sent ? 'Playing the shared take.' : 'Replaying this take.';
  if (piece.passes === 1 && !sections(piece).length && !whole?.form) return 'Playing.';
  return playing();
}
// A swipe detaches the score. Do not steal it back on the next bass attack.
function browse() {
  if (listening && scroll.scrollHeight > scroll.clientHeight + 1) followMusic.hidden = false;
}
for (const event of ['touchmove', 'wheel']) scroll.addEventListener(event, browse, { passive: true });
followMusic.addEventListener('click', () => {
  followMusic.hidden = true;
  $('play').focus({ preventScroll: true });
  draw({ follow: true });
});

// ---- drawing ----
const narrow = matchMedia('(max-width: 999px)'), phone = matchMedia('(max-width: 760px)'), close = matchMedia('(max-width: 1279px)');
const box = $('note'), originals = Object.values(PRESETS).flat();
const PIECES = [...originals.map(compact), ...originals.filter(p => p.form?.kind === 'binary')];
let zoom = 1, rows = 1, cast = null;
function draw({ follow = false, opened = false } = {}) {
  // Each piece is cast off to fill the page when it is opened, and again for another window. Edits never change its size.
  const wide = scroll.clientWidth, high = scroll.clientHeight, page = `${wide} ${high} ${piece.old}`;
  const shown = seen(), blank = shown !== piece, now = blank ? 0 : selected;
  if (!cast || opened || cast.page !== page) cast = { ...castOff(piece, wide, high), page };
  zoom = cast.zoom;
  const place = blank && !ghost && engrave(shown, { ...cast, selected: -1, sounding: -1, unreadable, width: wide / zoom }).columns[0];
  const image = engrave(piece, { ...cast, selected, sounding, unreadable, ghost: place ? { x: place.x + 0.59 * SPACE, line: 0, step: shown.notes[0].step } : ghost, width: wide / zoom });
  const moved = draw.lines !== JSON.stringify([image.width, image.columns]);
  columns = image.columns; rows = image.lines.length;
  // Drawing the same thing again would cut its motion short.
  if (draw.shown !== image.svg) { draw.shown = staff.innerHTML = image.svg; glide(columns); }
  for (const svg of [staff, $('hand')]) {
    svg.setAttribute('viewBox', `0 0 ${image.width} ${image.height}`);
    svg.setAttribute('width', image.width * zoom); svg.setAttribute('height', image.height * zoom);
  }
  $('intro').hidden = !blank;
  $('intro').style.top = `${UNDER * zoom}px`;
  $('lines').innerHTML = handStaff(piece, image);
  if (moved) { draw.lines = JSON.stringify([image.width, columns]); inscribe(); }
  const note = shown.notes[now], sig = signature(piece.key);
  box.hidden = !note;
  if (note) {
    for (const id of ['figureDrawer', 'alters']) $(id).hidden = Boolean(note.rest);
    unfold(note.rest ? 'lengths' : drawer);
    $('name').textContent = note.rest ? 'Rest' : 'Pitch';
    label('more', 'add', close.matches ? 'Add' : note.rest ? 'Put a note here' : 'Add a note');
    label('clear', 'clear', phone.matches ? 'Clear' : 'Clear all');
    $('length').value = lengthName(note.dur) || `${note.dur} quarter notes`;
    pick('dur', note.dur);
    $('after').hidden = sections(piece).at(-1)?.to === piece.notes.length - 1 || !repeats(piece) || piece.notes.length < 2 || selected !== piece.notes.length - 1 || Boolean(note.rest);
    $('finish').checked = piece.finish;
    if (note.rest) $('chord').value = '';
  }
  if (note && !note.rest) {
    if (clean(field.value) !== note.fig || document.activeElement !== field) field.value = note.fig;
    const parts = chords(shown.notes, now, sig), alone = { solo: 'the bass alone', tacet: 'the bass alone', unison: 'the bass and its octave' };
    const names = parts?.map(({ mode, notes }) => alone[mode] ?? notes.map((c) => c.name).join(' ')).join(', then ');
    const title = parts?.every(({ mode }) => mode !== 'chord') ? 'No chord' : NAMES.get(same(note.fig))?.[1] ?? 'These figures';
    $('chord').value = !names ? (phone.matches ? 'Not readable' : 'These figures cannot be read yet.') : phone.matches ? names : `${title}: ${names}`;
    for (const l of $('alters').children) l.lastChild.textContent = LETTERS[note.step % 7] + { '-1': '♭', 0: '', 1: '♯' }[l.firstChild.value];
    pick('fig', blank ? null : NAMES.get(same(note.fig))?.[0] ?? null); pick('alter', alterOf(note, sig));
  }
  $('clear').disabled = $('delete').disabled = $('play').disabled = blank;
  $('undo').disabled = !past.length;
  whole = credited(matchPreset(PIECES, piece), piece);
  $('repeat-menu').disabled = blank;
  showSource($('preset-source'), whole);
  $('preset').value = whole?.name ?? '';
  paint();
  reveal();
  describe();
  prompt();
  if (opened) scroll.scrollTo({ top: 0, behavior: 'instant' });
  else if (follow && followMusic.hidden) {
    // Turn to the line in question, unless it can be seen already.
    const row = columns[sounding >= 0 ? sounding : selected]?.line, top = row * cast.pitch * zoom, bottom = top + cast.pitch * zoom;
    if (row !== undefined && (top < scroll.scrollTop - 1 || bottom > scroll.scrollTop + scroll.clientHeight + 1)) scroll.scrollTo({ top, behavior: calm.matches ? 'auto' : 'smooth' });
  }
}
new ResizeObserver(() => draw({ follow: listening && sounding >= 0 })).observe(scroll);

// ---- motion ----
// Every drawing replaces the last one. What moved travels from where it was, so that the eye can follow: the shading to
// the note chosen, and the notes after an edit to their new places. A new note fades in. Nothing else on the page moves.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let last = null;
function glide(now) {
  const was = last;
  last = { notes: [...piece.notes], columns: now, selected, zoom, key: piece.key, old: piece.old };
  last.marks = marksOf(selected);
  if (!was || calm.matches || sounding >= 0 || was.zoom !== zoom || was.old !== piece.old) return;
  const timing = { duration: 170, easing: 'cubic-bezier(.2, .7, .3, 1)' };
  const same = was.notes.length === piece.notes.length, from = piece.notes.map((note, i) => { const at = was.notes.indexOf(note); return at < 0 && same ? i : at; });
  // Another piece altogether is simply shown.
  if (!piece.notes.some((note) => was.notes.includes(note)) && piece.notes.length > 1) return;
  piece.notes.forEach((note, i) => {
    const mark = staff.querySelector(`g[data-note="${i}"]`), before = was.notes[from[i]];
    if (!before) { mark.animate([{ opacity: 0 }, { opacity: 1 }], timing); return; }
    if (note.fig && note.fig !== before.fig) inking = { note, began: clock.now(), pens: unwritten(i, from[i] === was.selected ? was.marks : []) };
    if (inking?.note === note && clock.now() - inking.began < 1000) penIn(i, inking);
    const x = was.columns[from[i]].x - now[i].x;
    if (was.columns[from[i]].line !== now[i].line) mark.animate([{ opacity: 0 }, { opacity: 1 }], timing);
    else if (Math.abs(x) > 0.5) mark.animate([{ transform: `translate(${x}px, 0)` }, { transform: 'none' }], timing);
  });
  const shade = staff.querySelectorAll('[data-selected], [data-selected] + rect'), x = was.columns[was.selected]?.x - now[selected]?.x;
  if (Math.abs(x) > 0.5 && was.columns[was.selected].line === now[selected].line) for (const part of shade) part.animate([{ transform: `translate(${x}px, 0)` }, { transform: 'none' }], timing);
}

// ---- writing a figure ----
// A figure is written on, stroke by stroke in the order a pen would make it. The strokes only uncover the outline that is
// already there, so a finished figure is exactly the one that is drawn. What was there before the edit stays as it is.
const clock = globalThis.performance;
let inking = null, masks = 0;
const marksOf = (i) => [...staff.querySelectorAll(`g[data-note="${i}"] [data-fig] > *`)].map((e) => e.dataset.pen ?? e.textContent + e.tagName);
function unwritten(i, before) {
  const left = [...before];
  return marksOf(i).map((name) => { const at = left.indexOf(name); if (at < 0) return true; left.splice(at, 1); return false; });
}
function penIn(i, { began, pens }) {
  const gone = clock.now() - began, all = [...staff.querySelectorAll(`g[data-note="${i}"] [data-fig] > *`)].filter((_, k) => pens[k]);
  const middle = (r) => r.top + r.height / 2, first = Math.min(...all.map((e) => middle(e.getBoundingClientRect())));
  const place = (e) => { const r = e.getBoundingClientRect(); return [Math.round((middle(r) - first) / (14 * zoom)), r.left]; };
  // From the top down, and each row from the left.
  const order = all.map((e) => [e, place(e)]).sort(([, a], [, b]) => a[0] - b[0] || a[1] - b[1]).map(([e]) => e);
  const strokes = order.flatMap((e) => {
    const pen = PENS[e.dataset.pen];
    if (!pen) return [{ e, wide: 1 }];                             // a line, or a word: wiped on from the left
    const mask = document.createElementNS(staff.namespaceURI, 'mask');
    mask.id = `ink${masks += 1}`;
    for (const [k, v] of Object.entries({ maskUnits: 'userSpaceOnUse', x: -1, y: -2, width: 4, height: 3 })) mask.setAttribute(k, v);
    mask.innerHTML = pen.d.map((d) => `<path d="${d}" fill="none" stroke="#fff" stroke-width="${pen.w}" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
    e.before(mask);
    e.setAttribute('mask', `url(#${mask.id})`);
    return [...mask.children].map((path) => ({ e, mask, path, wide: path.getTotalLength() }));
  });
  // About as fast as a quick hand, and never long enough to wait for.
  const lift = 30, natural = strokes.reduce((sum, { wide }) => sum + 40 + wide * 105, 0), rate = Math.min(1, 900 / (natural + lift * strokes.length));
  let at = 0;
  for (const { e, mask, path, wide } of strokes) {
    const timing = { delay: at * rate - gone, duration: (40 + wide * 105) * rate, easing: 'cubic-bezier(.4, .1, .5, 1)', fill: 'backwards' };
    at += 40 + wide * 105 + lift;
    let drawn;
    if (path) { path.style.strokeDasharray = `${wide + 0.01} ${wide * 3}`; drawn = path.animate([{ strokeDashoffset: wide + 0.02, opacity: 0 }, { opacity: 1, offset: 0.01 }, { strokeDashoffset: 0, opacity: 1 }], timing); }
    else e.animate([{ clipPath: 'inset(-50% 100% -50% -5%)' }, { clipPath: 'inset(-50% -5% -50% -5%)' }], timing);
    if (path && path === mask.lastElementChild) drawn.finished.then(() => { e.removeAttribute('mask'); mask.remove(); }, () => {});
  }
}

// ---- the realization, written out as it is played ----
// Each bass note keeps the keys last struck over it, until the bass comes round to it again.
let written = [], follow = null;
function struck(from) {
  if (strike(written, from, performance, piece)) inscribe();
}
function inscribe() { $('keys-struck').innerHTML = handNotes(piece, placed(written, columns, scroll.clientWidth / zoom - 4), cast.pitch); }
function record() {
  cancelAnimationFrame(follow);
  const from = { bass: -1, note: 0 }, mine = performance;
  written = [];
  $('keys-struck').innerHTML = '';
  const step = () => { if (performance !== mine) return; struck(from); follow = requestAnimationFrame(step); };
  mine.finishWriting = () => { if (performance === mine) struck(from); };
  step();
}
function erase() { written = []; $('keys-struck').innerHTML = ''; }

// Each choice is worded for its place in the sentence, and offers its guess first.
const SHORT_NOTES = { auto: 'up to the player', micro: 'even', inegal: 'unequal' };
const FINAL = { key: 'follows the key', italian: 'has a major third', open: 'has no third' };
const article = (name) => (/^[aeiou]/i.test(name) ? 'an ' : 'a ') + name;
function describe() {
  const c = characterOf(expand(piece)), names = {
    genre: (v) => article(genreName(v, c.region)), region: (v) => REGIONS[v].label.replace(/ \(.*/, '').replace('Mixed', 'mixed'), florid: (v) => (v === '0' ? 'no' : FLORID[v]),
    timing: (v) => SHORT_NOTES[v] ?? TIMING[v], closing: (v) => FINAL[v] ?? CLOSING[v],
  };
  for (const [id, name] of Object.entries(names)) {
    for (const o of $(id).options) o.textContent = o.value ? name(o.value) : `${name(c.guess[id])} (automatic)`;
    $(id).value = piece.set[id] ?? '';
  }
  if (!piece.ornaments) $('florid').value = '0';
  $('bpm').placeholder = c.guess.bpm;
  if (document.activeElement !== $('bpm')) $('bpm').value = piece.set.bpm ?? '';
  const mine = Object.keys(piece.set).length || !piece.ornaments;
  $('summary').value = !piece.notes.length ? 'chosen from the music as you write it' : `like ${names.genre(c.genre)}, ${names.region(c.region)} style, ${c.bpm} quarter notes a minute${mine ? '' : ', all automatic'}`;
  $('auto').disabled = !Object.keys(piece.set).length && piece.ornaments;
}

// Every edit passes through here.
function changed({ hear = false, record = true, opened = false } = {}) {
  halt();
  sent = taken = null;
  if ($('sharing').matches(':popover-open')) $('sharing').hidePopover();
  erase();
  prepared?.cancel();
  prepared = null;
  // A piece cannot begin with a rest or save one for the end.
  while (piece.notes[0]?.rest) { spliceNotes(piece, 0, 1); selected -= 1; }
  if (!piece.notes.length || piece.notes.at(-1).rest) piece.finish = false;
  if (piece.finish && sections(piece).at(-1)?.to === piece.notes.length - 1) piece.finish = false;
  if (selected < 0 && piece.notes.length) selected = 0;
  if (selected >= piece.notes.length) selected = piece.notes.length - 1;
  save();
  if (record) remember();
  checking += 1;
  draw({ follow: true, opened });
  if ($('repeats').matches(':popover-open')) refreshRepeats();
  if (hear) audition();
  clearTimeout(changed.timer);
  changed.timer = setTimeout(check, 150);
  prepareSoon();
}
function select(i) {
  looking = true;
  selected = Math.min(piece.notes.length - 1, Math.max(0, i));
  draw({ follow: true });
}

// ---- editing ----
function insert(step) {
  const near = piece.notes[selected];
  const note = { step, acc: null, dur: near?.dur ?? 1, fig: '' };
  if (!inRange(note, signature(piece.key))) return;
  if (near?.rest) {
    // Fill the rest, up to the longest single note.
    const dur = LENGTHS.findLast((d) => d <= near.dur);
    spliceNotes(piece, selected, 1, { ...note, dur }, ...(near.dur > dur ? [restOf(near.dur - dur)] : []));
    return changed({ hear: true });
  }
  spliceNotes(piece, selected + 1, 0, note);
  selected += 1;
  changed({ hear: true });
}
function insertLetter(letter) {
  const from = piece.notes.slice(0, selected + 1).findLast((n) => !n.rest)?.step ?? 20, sig = signature(piece.key);
  const steps = [1, 2, 3, 4].map((octave) => letter + 7 * octave).filter((step) => inRange({ step, acc: null }, sig));
  insert(steps.sort((a, b) => Math.abs(a - from) - Math.abs(b - from))[0]);
}
function edit(change, hear) {
  begin();
  const old = piece.notes[selected];
  if (!old || old.rest || Object.keys(change).every((k) => old[k] === change[k])) return;
  const note = { ...old, ...change };
  if (!inRange(note, signature(piece.key))) return;
  piece.notes[selected] = note;
  changed({ hear });
}
function setAlter(alter) {
  begin();
  const note = piece.notes[selected];
  if (!note || note.rest || Math.abs(alter) > 1) return;
  edit({ acc: alter === keyAlter(note.step % 7, signature(piece.key)) ? null : alter }, true);
}
// Whatever follows keeps its place in the bar. A shorter note leaves a rest behind it. A longer one uses up
// the rests that follow, then adds whole bars. After the last note there is nothing to keep in place.
function setLength(dur) {
  if (dur) begin();
  const note = piece.notes[selected], at = selected + 1;
  if (!note || !dur || dur === note.dur) return;
  let more = dur - note.dur;
  const next = () => piece.notes[at];
  if (next() && more < 0) {
    if (next().rest && !note.rest) piece.notes[at] = restOf(next().dur - more);
    else spliceNotes(piece, at, 0, restOf(-more));
  } else if (next()) {
    while (more > 0 && next()?.rest) {
      const used = Math.min(more, next().dur);
      if (used === next().dur) spliceNotes(piece, at, 1);
      else piece.notes[at] = restOf(next().dur - used);
      more -= used;
    }
    const bar = barLength(piece.meter), spare = Math.ceil(more / bar - 1e-9) * bar - more;
    if (next() && spare > 0) spliceNotes(piece, at, 0, restOf(spare));
  }
  piece.notes[selected] = { ...note, dur };
  changed();
}
function remove() {
  if (!piece.notes[selected]) return;
  if (selected === piece.notes.length - 1) piece.finish = false;
  spliceNotes(piece, selected, 1);
  selected = Math.max(selected - 1, piece.notes.length ? 0 : -1);
  changed();
}
function resize(by) {
  const now = piece.notes[selected]?.dur, all = piece.old ? [...LENGTHS, ...LONG] : LENGTHS;
  setLength(by > 0 ? all.find((d) => d > now) : all.findLast((d) => d < now));
}
function dot() {
  const d = piece.notes[selected]?.dur, next = LENGTHS.includes(d * 1.5) ? d * 1.5 : d / 1.5;
  if (LENGTHS.includes(next)) setLength(next);
}
function toFigures(text) {
  begin();
  if (!piece.notes[selected] || piece.notes[selected].rest) return;
  field.focus({ preventScroll: true });
  if (text) { field.value = text; field.dispatchEvent(new Event('input')); } else field.select();
}

// Typing works anywhere on the page, except where a control needs the key for itself.
document.addEventListener('keydown', (e) => {
  if (!opened) return;
  const at = e.target;
  if (listening && e.key !== 'Escape' && e.key !== ' ') {
    if (/^(ArrowUp|ArrowDown|PageUp|PageDown|Home|End)$/.test(e.key)) browse();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') { undo(); e.preventDefault(); return; }
  if (e.key === 'Escape' && document.querySelector(':popover-open')) return;
  if (e.metaKey || e.ctrlKey || e.altKey || at.matches('select, input:not([type=radio], [type=checkbox])')) return;
  if (at.matches('button, a, summary, input') && /^(Arrow|Home|End|Enter$| $)/.test(e.key)) return;
  const letter = /^[a-g]$/i.test(e.key) ? LETTERS.indexOf(e.key.toUpperCase()) : -1;
  const found = seen().notes[Math.max(0, selected)], note = found?.rest ? undefined : found, alter = note && alterOf(note, signature(piece.key));
  const actions = {
    ArrowLeft: () => select(selected - 1), ArrowRight: () => select(selected + 1),
    Home: () => select(0), End: () => select(piece.notes.length - 1),
    ArrowUp: () => note && edit({ step: note.step + (e.shiftKey ? 7 : 1), acc: null }, true),
    ArrowDown: () => note && edit({ step: note.step - (e.shiftKey ? 7 : 1), acc: null }, true),
    '+': () => setAlter(alter + 1), '=': () => setAlter(alter + 1), _: () => setAlter(alter - 1), ',': () => setAlter(alter - 1),
    '[': () => resize(-1), ']': () => resize(1), '.': dot,
    Backspace: remove, Delete: remove, ' ': toggle, Enter: () => toFigures(), Escape: halt,
  };
  if (letter >= 0) insertLetter(letter);
  else if (note && /^[0-9#(*\\]$/.test(e.key)) toFigures(e.key);
  else if (actions[e.key]) actions[e.key]();
  else return;
  e.preventDefault();
});

field.addEventListener('input', () => {
  const fig = clean(field.value);
  if (fig !== field.value) field.value = fig;
  edit({ fig });
  // Heard once the typing pauses, so that 65 is not first a 6.
  clearTimeout(field.pause);
  field.pause = setTimeout(audition, 350);
});
// In the middle of a direction such as "tasto solo", letters and spaces belong to it.
const wording = () => /[^bnx]/i.test(field.value.replace(/[^a-z]/gi, ''));
field.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
  const last = selected === piece.notes.length - 1;
  if (e.key === ' ' && /^(tasto|senza)$/i.test(field.value)) { /* one direction, two words */ }
  else if (e.key === ' ') {
    // Past the last note, the staff is ready for another.
    if (last && !e.shiftKey) staff.focus({ preventScroll: true });
    else { select(selected + (e.shiftKey ? -1 : 1)); field.select(); }
  } else if (e.key === 'Enter' || e.key === 'Escape') staff.focus({ preventScroll: true });
  else if (/^[ac-g]$/i.test(e.key) && !wording()) { insertLetter(LETTERS.indexOf(e.key.toUpperCase())); staff.focus({ preventScroll: true }); }
  else if (e.key === 'ArrowLeft' && field.selectionEnd === 0 && selected > 0) { select(selected - 1); field.select(); }
  else if (e.key === 'ArrowRight' && field.selectionStart === field.value.length && !last) { select(selected + 1); field.select(); }
  else return;
  e.preventDefault();
});
// Phone keyboards may send a space without a key event.
field.addEventListener('beforeinput', (e) => {
  if (e.data !== ' ') return;
  e.preventDefault();
  if (/^(tasto|senza)$/i.test(field.value)) return;
  if (selected < piece.notes.length - 1) select(selected + 1);
});

// ---- pointer: tap empty staff to add a note, tap a note to select it, drag it up or down ----
let press = null;
const locate = (e) => { const r = staff.getBoundingClientRect(); return { x: (e.clientX - r.left) / zoom, ...lineAt((e.clientY - r.top) / zoom, rows, cast.pitch) }; };
// Inside the written music every place belongs to its nearest note. A little way past the last note, the staff is empty.
function hit({ x, line }) {
  if (!piece.notes.length) return -1;
  const all = columns.flatMap((c, i) => c.parts.filter((p) => p.line === line).map((p) => ({ i, away: Math.abs(x - p.x - 0.6 * SPACE) }))), last = columns.at(-1)?.parts.at(-1);
  if (!all.length || (last.line === line && x > Math.min(last.right + 1.2 * SPACE, last.x + 3.4 * SPACE))) return -1;
  return all.reduce((a, b) => (b.away < a.away ? b : a)).i;
}
const onStaff = (y) => y > 0 && y < FIGURES_Y;
staff.addEventListener('pointerdown', (e) => {
  if (listening) return;
  const at = locate(e), i = hit(at);
  if (at.y < 0) return;                             // the player's own staff
  press = { ...at, i, step: piece.notes[i]?.step, moved: false };
  if (i < 0) return;
  if (onStaff(at.y)) staff.setPointerCapture(e.pointerId);
  ghost = null;
  select(i);
});
staff.addEventListener('pointermove', (e) => {
  if (listening) return;
  const at = locate(e);
  if (press?.i >= 0 && onStaff(press.y) && !piece.notes[press.i]?.rest) {
    const step = press.step - Math.round((at.y - press.y) / (SPACE / 2));
    if (step !== piece.notes[press.i].step) { press.moved = true; edit({ step, acc: null }, true); }
    return;
  }
  const before = ghost, step = stepAt(at.y);
  ghost = e.pointerType === 'mouse' && !press && onStaff(at.y) && hit(at) < 0 && inRange({ step, acc: null }, signature(piece.key))
    ? { x: at.x, line: at.line, step } : null;
  staff.style.cursor = ghost ? 'copy' : at.y < 0 || hit(at) < 0 ? '' : onStaff(at.y) ? 'ns-resize' : 'pointer';
  if (before || ghost) draw();
});
staff.addEventListener('pointerleave', () => { if (ghost) { ghost = null; draw(); } });
staff.addEventListener('pointercancel', () => { press = null; });
staff.addEventListener('pointerup', (e) => {
  if (listening) return;
  const at = locate(e), was = press;
  press = null;
  if (!was || Math.abs(at.x - was.x) > 8) return;
  if (was.i < 0 && onStaff(at.y) && Math.abs(at.y - was.y) < 8) {
    ghost = null;
    selected = piece.notes.length - 1;
    insert(stepAt(at.y));
  } else if (was.i >= 0 && !was.moved) audition();
});

// ---- controls ----
const option = (value, label = value) => new Option(label, value);
function refreshRepeats() {
  editRepeats(piece, whole, selected, () => {
    looking = false;
    changed();
    say('');
  });
}
$('repeats').addEventListener('beforetoggle', e => {
  if (e.newState === 'open') refreshRepeats();
});
$('key').replaceChildren(...KEYS.map((k) => option(k, k.replace('b', '♭').replace('#', '♯').replace('m', '') + (k.endsWith('m') ? ' minor' : ' major'))));
$('meter').replaceChildren(...METERS.map((m) => option(m)));
$('passes').replaceChildren(...['until I stop it', 'once', 'twice', '3 times', '4 times', '5 times', '6 times', '7 times', '8 times'].map((t, i) => option(i, t)));
$('preset').replaceChildren(option('', 'a bass'), ...Object.entries(PRESETS).map(([label, all]) => {
  const group = document.createElement('optgroup');
  group.label = label;
  group.append(...all.map((p) => option(p.name)));
  return group;
}));

// A row of bars on one staff, one of them chosen. `picture` says what to write in each.
function row(id, name, items, choose) {
  $(id).replaceChildren(...items.map(({ value, picture, label, caption = label, small, column }) => {
    const l = document.createElement('label'), input = document.createElement('input');
    Object.assign(input, { type: 'radio', name, value });
    input.setAttribute('aria-label', label);
    input.addEventListener('change', () => choose(value));
    l.title = label;
    l.picture = picture;
    l.append(input, ...(picture ? [document.createElement('svg')] : []), document.createElement('span'));
    l.lastChild.textContent = caption;
    if (small) l.append(Object.assign(document.createElement('small'), { textContent: small }));
    if (column) l.style.setProperty('--column', column);
    return l;
  }));
}
// The bars show the shaded note, in one octave whatever its own so that they all keep their places, with the notes each figure adds to it in this key.
function paint() {
  const found = seen().notes[Math.max(0, selected)], note = found && !found.rest ? found : { step: 22, acc: null, fig: '' }, down = 7 * Math.floor((note.step - 17) / 7), sig = signature(piece.key);
  const wide = $('choices').clientWidth - parseFloat(getComputedStyle($('choices')).paddingRight) - 1 - (narrow.matches ? 0 : 190), labels = [...document.querySelectorAll('#choices .choices label')], lengths = $('lengths').children.length;
  if (wide <= 0) return;
  const columns = wide > 680 ? 12 : wide > 300 ? 6 : 4, across = phone.matches ? 4 : narrow.matches ? (piece.old ? 7 : 5) : lengths;
  const widths = { lengths: Math.min(116, Math.floor(wide / across)), figures: Math.min(140, Math.floor(wide / columns)) };
  $('lengths').style.setProperty('--columns', across);
  for (const group of Object.keys(COMMON)) [...$(group).children].forEach((l, i) => { l.picture.last = i % columns === columns - 1; });
  [...$('lengths').children].forEach((l, i) => { l.picture.last = phone.matches ? i % across === across - 1 || i === lengths - 1 : narrow.matches ? l.dataset.last === 'true' : i === lengths - 1; });
  const before = piece.notes.slice(0, Math.max(0, selected));
  const all = labels.map((l) => [l.picture, widths[l.closest('#lengths') ? 'lengths' : 'figures']]).map(([picture, wide]) => ({ step: note.step - down, wide, tall: picture.fig === undefined ? (narrow.matches ? 62 : 84) : 100, ...picture, ...(picture.fig !== undefined && { chords: voicing([...before, { ...note, fig: picture.fig }], before.length, sig)?.map((notes) => notes.map((c) => ({ ...c, step: c.step - down }))) ?? [] }) }));
  const key = JSON.stringify([piece.old, all]);
  if (paint.key === key) return;
  paint.key = key;
  for (const [id, wide] of Object.entries(widths)) $(id).style.setProperty('--cell', `${wide}px`);
  labels.forEach((l, i) => { l.children[1].outerHTML = cell({ ...all[i], ...(all[i].chords && { above: 4.3 }) }, piece.old); });
}
const pick = (name, value) => { for (const input of document.getElementsByName(name)) input.checked = input.value === String(value); };
function lengthName(d) {
  const modern = LENGTH_NAMES[d] && LENGTH_NAMES[d] + (d < 8 ? ' note' : '');
  if (!modern) return '';                          // a rest can be any length
  return piece.old && d < 8 ? OLD_NAMES[d] : modern;
}
// Signs for the buttons, in a square one unit wide.
const ICONS = {
  play: 'M.18 .08L.92 .5L.18 .92Z', pause: 'M.15 .1H.4V.9H.15ZM.6 .1H.85V.9H.6Z', stop: 'M.14 .14H.86V.86H.14Z', flag: 'M.16 .02H.28V.98H.16ZM.28 .08H.95L.74 .32L.95 .56H.28Z',
  add: 'M.43 .08H.57V.43H.92V.57H.57V.92H.43V.57H.08V.43H.43Z', undo: 'M.4 .08V.3H.62C.86 .3 .98 .46 .98 .64C.98 .82 .84 .96 .62 .96H.3V.82H.6C.76 .82 .83 .74 .83 .63C.83 .52 .75 .45 .6 .45H.4V.68L.04 .38Z',
  bin: 'M.06 .16H.36V.04H.64V.16H.94V.28H.06ZM.14 .36H.86L.78 .98H.22Z', clear: 'M.18 .08L.5 .4L.82 .08L.92 .18L.6 .5L.92 .82L.82 .92L.5 .6L.18 .92L.08 .82L.4 .5L.08 .18Z',
};
// The others are drawn with a pen, or written with the page's own numerals, in a square of 24.
const numerals = (...all) => all.map(([name, x, y, size]) => `<path fill="currentColor" stroke="none" transform="translate(${x} ${y}) scale(${size})" d="${NUMERALS[name].d}"/>`).join('');
const DRAWN = {
  six: numerals(['6', 7, 20.5, 15]), minim: '<path d="M12 13l4 4-4 4-4-4z" fill="currentColor"/><path d="M12 13V3l4 5"/>',
  held: numerals(['6', 7, 12, 9.5], ['4', 7, 22.5, 9.5]), signed: numerals(['sharp', 1.5, 17, 12], ['6', 12, 17.5, 12]), moving: numerals(['4', 0.5, 17.5, 11], ['3', 16, 17.5, 11]) + '<path d="M10.5 12.5H14"/>',
  share: '<path d="M4 21v-6c0-4 2-6 6-6h10M14 3l6 6-6 6" stroke-width="3"/>', copy: '<path d="M9 8h12v13H9zM15 8V3H3v13h6" stroke-width="2.4"/>', done: '<path d="M4 13l5 5L20 6" stroke-width="3"/>',
  quill: '<path d="M20 3C12 4 7 9 6 18l-2 3M6 18c7 0 12-5 14-15M8 14h6"/>', keys: '<path d="M2.5 6h19v12h-19zM6 10h.5M10 10h.5M14 10h.5M18 10h.5M7 14h10"/>',
  caret: numerals(['7', 3, 18, 12]) + '<path d="M17 5h4M19 5v14M17 19h4"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7v.6" stroke-width="2.2"/>',
};
const sign = (icon) => (DRAWN[icon] ? `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">${DRAWN[icon]}</svg>`
  : `<svg viewBox="0 0 1 1" aria-hidden="true" fill="currentColor"><path d="${ICONS[icon]}"/></svg>`);
// A button is a sign and a word, and some have a creature. Another word leaves the creature as it is, so that it can go on with what it is doing.
function label(at, icon, text) {
  const button = typeof at === 'string' ? $(at) : at, key = `${icon} ${text}`;
  if (button.dataset.shown === key) return;
  button.dataset.shown = key;
  if (!button.querySelector('.w')) button.innerHTML = `<span class="w"></span>${button.dataset.art ? margin(button.dataset.art) : ''}`;
  button.firstChild.innerHTML = `${sign(icon)}<span></span>`;
  button.firstChild.lastChild.textContent = text;
}
for (const b of document.querySelectorAll('[data-icon]')) label(b, b.dataset.icon, b.textContent.trim());
for (const l of document.querySelectorAll('label[data-art]')) if (!l.querySelector('.art')) l.insertAdjacentHTML(l.dataset.art === 'king' ? 'afterbegin' : 'beforeend', margin(l.dataset.art));
// A creature is drawn in several pictures, and comes in whole.
for (const art of document.querySelectorAll('.art')) Promise.allSettled([...art.querySelectorAll('img')].map((image) => image.decode())).then(() => art.classList.add('whole'));
// The pictures follow the notation in use.
function pictures() {
  const { old } = piece;
  for (const [id, figs] of Object.entries(COMMON)) row(id, 'fig', figs.map(([fig, name, caption = name]) => ({ value: fig, label: name, caption, picture: { fig } })), (fig) => edit({ fig }, true));
  // Longest to shortest in one row, or on a phone in three. A narrow window puts the dotted ones underneath, each below its plain one.
  const plain = [...(old ? LONG : []), 4, 2, 1, 0.5, 0.25].sort((a, b) => b - a), dotted = LENGTHS.filter((d) => plain.includes(d / 1.5)).reverse();
  const MODERN = { 16: '4 wholes', 8: '2 wholes', 4: 'whole', 2: 'half', 1: 'quarter', 0.5: 'eighth', 0.25: '16th' }, names = old ? OLD_NAMES : LENGTH_NAMES;
  row('lengths', 'dur', [...plain, ...dotted].sort((a, b) => b - a).map((d) => {
    const dot = dotted.includes(d), of = dot ? d / 1.5 : d;
    return { value: d, label: names[d], caption: dot ? 'dotted' : names[d], small: dot ? (old ? OLD_NAMES : MODERN)[of] : old && MODERN[d], column: plain.indexOf(of) + 1, picture: { dur: d } };
  }), (d) => { setLength(d); draw(); });
  for (const l of $('lengths').children) { const d = Number(l.querySelector('input').value); l.dataset.last = d === 0.25 || d === dotted.at(-1); l.style.setProperty('--row', dotted.includes(d) ? 2 : 1); }
  const signs = { '4/4': 'C', '2/2': '₵', '2/4': '2', '3/4': '3', '6/8': '6' };
  for (const o of $('meter').options) o.textContent = old && signs[o.value] ? `${signs[o.value]} (${o.value})` : o.value;
  document.documentElement.classList.toggle('red', old);
  $('flourish').innerHTML = flourish(170, old);
  paint.key = '';
  pictures.old = old;
}
row('alters', 'alter', [[-1, 'flat'], [0, 'natural'], [1, 'sharp']].map(([value, label]) => ({ value, label })), (alter) => { setAlter(alter); draw(); });
function show() {
  $('key').value = piece.key; $('meter').value = piece.meter; $('passes').value = piece.passes;
  $('instrument').value = piece.instrument; $('old').value = piece.old ? '1' : '0';
  if (pictures.old !== piece.old) pictures();
}
// The figures come in three pages. Another note, or another figure, opens the page its figure is on.
const tabs = [...document.querySelectorAll('#tabs [aria-pressed]')];
function page(id) {
  for (const tab of tabs) {
    const on = tab.getAttribute('aria-controls') === id;
    tab.setAttribute('aria-pressed', on);
    $(tab.getAttribute('aria-controls')).hidden = !on;
  }
}
for (const tab of tabs) tab.addEventListener('click', () => page(tab.getAttribute('aria-controls')));
function reveal() {
  const at = `${selected} ${piece.notes[selected]?.fig}`, chosen = document.querySelector('#figures :checked');
  if (!chosen || reveal.at === at) return;
  reveal.at = at;
  page(chosen.closest('.choices').id);
}
// One set of choices is open at a time, in a space that is the same for both.
const pulls = [...document.querySelectorAll('.pull')];
let drawer = 'figures';
function unfold(id) {
  for (const p of pulls) { const on = p.getAttribute('aria-controls') === id; p.setAttribute('aria-expanded', on); $(p.getAttribute('aria-controls')).hidden = !on; }
}
for (const p of pulls) p.addEventListener('click', () => { drawer = p.getAttribute('aria-controls'); unfold(piece.notes[selected]?.rest ? 'lengths' : drawer); if (phone.matches) $(drawer).querySelector(':checked')?.parentElement.scrollIntoView({ block: 'nearest' }); });
field.addEventListener('focus', () => unfold(drawer = 'figures'));
$('undo').addEventListener('click', undo);
$('delete').addEventListener('click', remove);
$('more').addEventListener('click', () => insert(seen().notes[Math.max(0, selected)].step));
$('clear').addEventListener('click', () => { piece.notes = []; piece.sections = []; piece.finish = false; selected = -1; show(); changed(); });
$('key').addEventListener('change', (e) => {
  // Notes keep their place on the staff, unless the new signature pushes one off the keyboard.
  const sig = signature(e.target.value);
  piece.key = e.target.value;
  for (const note of piece.notes) if (!note.rest && !inRange(note, sig)) note.acc = 0;
  changed();
});
$('meter').addEventListener('change', (e) => { piece.meter = e.target.value; changed(); });
$('finish').addEventListener('change', (e) => { piece.finish = e.target.checked; changed(); });
$('passes').addEventListener('change', (e) => { piece.passes = Number(e.target.value); changed(); });
$('instrument').addEventListener('change', (e) => { piece.instrument = e.target.value; changed({ hear: true }); });
$('old').addEventListener('change', (e) => { piece.old = e.target.value === '1'; show(); save(); remember(); draw(); inscribe(); });
$('preset').addEventListener('change', (e) => {
  const p = PIECES.find(({ name }) => name === e.target.value);
  if (!p) { e.target.value = whole?.name ?? ''; return; }
  const { instrument, ornaments, old, seed } = piece;
  const params = new URLSearchParams({ k: p.k, m: p.m, n: p.n ?? 0, s: seed, b: p.b, g: p.g });
  if (p.ranges) params.set('z', encode(p.ranges));
  if (p.f) params.set('f', p.f);
  if (p.r) params.set('r', p.r);
  if (p.q) params.set('q', p.q);
  piece = { ...open(params), instrument, ornaments, old };
  selected = 0;
  show();
  changed({ opened: true });
  looking = false;
  say('');
});
for (const id of Object.keys(CHOICES)) {
  $(id).append(option(''), ...(id === 'florid' ? [option('0')] : []), ...Object.keys(CHOICES[id]).sort((a, b) => a - b).map((v) => option(v)));
  $(id).addEventListener('change', (e) => {
    const v = e.target.value;
    if (id === 'florid') piece.ornaments = v !== '0';
    if (v === '0') delete piece.set[id];
    else if (v) piece.set[id] = id === 'florid' ? Number(v) : v;
    else delete piece.set[id];
    changed();
  });
}
$('bpm').addEventListener('change', (e) => {
  const v = Math.round(Number(e.target.value));
  if (v) piece.set.bpm = e.target.value = Math.min(200, Math.max(30, v));
  else delete piece.set.bpm;
  changed();
});
$('auto').addEventListener('click', () => { piece.set = {}; piece.ornaments = true; changed(); });

// ---- transport ----
let performed = -1;
let context, prepared = null, later = null, ending = '', round = 0, performance = null, turns = 0, busy = false;
// The context may be made before anything is pressed, to have the sounds ready. It is silent until then.
const audio = () => (context ??= new AudioContext({ latencyHint: 'interactive' }));
function wake() {
  // An iPhone set to silent plays music only from a page that says it is music.
  if (navigator.audioSession) navigator.audioSession.type = 'playback';
  return audio().resume();
}
const keyboards = {};
const keyboard = () => (keyboards[piece.instrument] ??= new Keyboard(audio(), piece.instrument));
function transport() {
  listen();
  const on = performance && context.state === 'running';
  label('play', on ? 'pause' : 'play', on ? 'Pause' : 'Play');
  $('play').dataset.on = Boolean(on);
  $('stop').disabled = !performance && !busy;
  const during = Boolean(performance || busy);
  if (!during && $('during').contains(document.activeElement)) $('play').focus({ preventScroll: true });
  $('during').hidden = !during;
  staff.classList.toggle('playing', during);
  $('setting').classList.toggle('away', during);
  $('last').hidden = piece.passes !== 0 || Boolean(replaying);
  $('last').disabled = !performance || Boolean(ending);
  prompt();
}
// The bass note with its chord above it, one after another if the figures change.
async function audition() {
  const note = piece.notes[selected];
  if (!note || note.rest || performance || !navigator.userActivation?.hasBeenActive) return;
  const sig = signature(piece.key), bass = midiOf(note, sig), turn = audition.turn = (audition.turn ?? 0) + 1;
  const steps = (chords(piece.notes, selected, sig) ?? []).map(({ notes: chord }) => {
    let last = Math.max(bass, 57);
    return chord.map(({ pc }) => { last += ((pc - last - 1) % 12 + 12) % 12 + 1; return last; });
  });
  try {
    await wake();
    const board = keyboard();
    await board.load(new Set([bass, ...steps.flat()]), false);
    if (turn !== audition.turn || performance) return;
    audition.bus?.gain.setTargetAtTime(0, context.currentTime, 0.03);
    const bus = audition.bus = context.createGain(), start = context.currentTime + 0.02, each = steps.length > 1 ? 0.75 : 1;
    bus.connect(board.input);
    board.note(bass, start, start + each * Math.max(1, steps.length), 0, bus);
    steps.forEach((chord, i) => chord.forEach((m, j) => board.note(m, start + i * each + 0.012 * (j + 1), start + (i + 1) * each - 0.02, 0, bus)));
    setTimeout(() => bus.disconnect(), 1000 * (each * steps.length + 2.5));
  } catch { /* Writing goes on without the sound of each note. */ }
}

function halt() {
  turns += 1;
  busy = false;
  later?.cancel();
  later = null;
  ending = '';
  const playing = performance;
  if (playing?.finishJob) drop(playing.finishJob);
  if (playing) { if (replaying) taken ??= { all: null, take: replaying }; else keep(heard(playing, true)); }
  replaying = null;
  performance = null;
  if (playing) { playing.stop(); context.resume(); }
  if (sounding >= 0) { sounding = -1; draw(); }
  if (news.startsWith('Working out')) say('');
  transport();
}
// What the line above the staff says while the player plays.
function playing() {
  const where = sections(piece).length || whole?.ranges
    ? passage(piece, whole, performed) : atStrain(whole, sounding);
  if (where && piece.passes === 1) return where;
  if (piece.passes === 1) return 'Playing. The shaded note is the bass you are hearing.';
  if (piece.passes) return `Round ${round} of ${piece.passes}.`;
  if (ending === 'last') return `Round ${round}, the last.`;
  return ending ? `Round ${round}. The last round comes next.` : `Round ${round}. Press Last round to play it once more and end.`;
}
// Every playing has a seed of its own.
const fresh = () => 1 + Math.floor(Math.random() * 999998);
const body = () => roundOf(piece);
const seconds = () => expand(piece).notes.slice(0, body()).reduce((sum, n) => sum + n.dur, 0) * 60 / characterOf(expand(piece)).bpm;
// Keep the native audio clock and include any verified rest before all incoming events.
function appendReading(mine, reading, options) {
  const hand = reading.join29;
  if (hand) {
    const { last, count, rounds } = options;
    if (hand.before !== (mine.history?.digest ?? null) || last !== hand.after.body.closed ||
        hand.keep !== (last ? null : count * rounds) ||
        !Number.isInteger(hand.pause_ms) || hand.pause_ms < 0 || hand.pause_ms > 80)
      throw new Error('Out-of-order performance');
    if (mine.history && mine.length < mine.now + 0.12) {
      mine.closed = true;
      say('The next round was late. Press Play to try again.');
      return;
    }
    mine.history = hand.after;
    const d = hand.pause_ms / 1000;
    if (d) reading = { ...reading, length: reading.length + d, bass: reading.bass.map(t => t + d),
      notes: reading.notes.map(([m,a,b,u]) => [m,a+d,b+d,u]) };
  } else if (mine.history || !options.last) throw new Error('Missing hand history');
  mine.add(reading, options);
}
function stretch(length, { left = piece.passes || Infinity, opening = false, after = null } = {}) {
  if (opening && Number.isSafeInteger(left) && left > 1 && left <= 8 &&
      (left - 1) * body() + expand(piece).notes.length <= 32) length = Infinity;
  if (length !== Infinity) length = 4;
  const rounds = Math.min(left, 8, Math.max(1, Math.ceil(length / seconds()))), last = rounds === left, lead = !last;
  const jobs = [], all = { rounds, last, took: 0 };
  all.result = new Promise((resolve) => {
    const attempt = () => {
      const job = request({ kind: 'realize', config: { ...configuration({ seed: fresh(), passes: rounds, lead }),
        ...(!last || after ? { continuation: { after, keep: last ? null : body() * rounds } } : {}) } }, {
        first: Boolean(all.first),
        // Now and then the player gets stuck for a long time. If another is free, it tries other notes, and whoever is done first plays.
        onBegin: () => {
          const help = () => { if (jobs.length > 1 || jobs.some((j) => j.settled)) return; if (spare()) attempt(); else setTimeout(help, 500); };
          setTimeout(help, opening ? 3000 : 6000);
        },
      });
      jobs.push(job);
      job.result.then((result) => {
        if (result.error && jobs.some((j) => !j.settled)) return;
        all.took ||= job.took / 1000;
        resolve(result);
        jobs.forEach(drop);
      });
    };
    attempt();
  });
  all.hurry = () => { all.first = true; jobs.forEach(hurry); };
  all.cancel = () => jobs.forEach(drop);
  return all;
}
// The opening of the next playing is worked out while nothing else is going on, so Play can start at once.
function prepareSoon() {
  clearTimeout(prepareSoon.timer);
  prepareSoon.timer = setTimeout(() => { if (workerState === 'ready' && piece.notes.length && !performance && !busy) {
    prepared ??= stretch(10, { opening: true });
    // Its sounds too, or Play would still have those to wait for.
    prepared.result.then((reading) => { if (!reading.error) return keyboard().load(...keysOf(reading)); }).catch(() => {});
  } }, 900);
}
async function play() {
  if (!piece.notes.length || busy) return;
  const turn = turns += 1;
  busy = true;
  transport();
  try {
    const awake = wake();
    if (workerState === 'failed') { prepared = null; boot(); }
    say(workerState === 'ready' ? WORKING : LOADING);
    const first = prepared ??= stretch(10, { opening: true });
    first.hurry();
    let left = (piece.passes || Infinity) - first.rounds, tries = 0;
    const result = await first.result;
    if (turn !== turns) return;
    prepared = null;
    if (result.error) {
      later?.cancel();
      console.warn(result.error);
      if (Number.isInteger(result.note)) { const i = route(piece)?.[result.note] ?? result.note; unreadable.add(i); select(i); }
      if (result.error !== 'offline') say(Number.isInteger(result.note) ? 'The player cannot play the figures marked with a question mark.' : 'The player found no way to play this. Try other figures, or press Play again.');
      return;
    }
    if (!first.last) later = stretch(12, { left, after: result.join29.after });
    const board = keyboard(), count = body();
    const load = (reading) => board.load(new Set(reading.notes.map((note) => note[0])), reading.notes.some((note) => note[3]));
    // Give a slow counted continuation a head start without blocking playback indefinitely.
    if (later && piece.passes && first.took > 0.6 * result.bass[count * first.rounds]) await Promise.race([later.result, new Promise(done => setTimeout(done, 6000))]);
    await awake;
    await load(result);
    if (turn !== turns) return;
    say('');
    audition.bus?.gain.setTargetAtTime(0, context.currentTime, 0.03);
    const join = (reading, { rounds, last }) => appendReading(performance, reading, { count, rounds, last });
    let asked = false;
    round = 1;
    const more = async () => {
      // add() immediately calls tick(). Disable its repeat shortcut before
      // returning, even if there is already a worker job in flight.
      performance.again = null;
      // A worker can disappear without ever resolving. Never wait in
      // silence beyond the last committed key or invent a repeated hand.
      if (!performance.closed && performance.now >= performance.length) {
        performance.closed = true;
        later?.cancel();
        later = null;
        if (performance.finishJob) drop(performance.finishJob);
        ending = '';
        say('The next round was late. Press Play to try again.');
        return;
      }
      if (asked || ending || performance.closed) return;
      asked = true;
      const mine = performance;
      const active = () => turn === turns && mine === performance && !mine.closed && !ending;
      try {
        const next = later ??= stretch(12, { left, after: mine.history });
        const reading = await next.result;
        if (later === next) later = null;
        if (!active()) return;
        if (reading.error) {
          if (++tries > 2) {
            mine.closed = true;
            say('The player could not continue. Press Play to try again.');
          }
          return;
        }
        await load(reading);
        // Keep just the imminent round committed for an open performance.
        while (active() && !piece.passes && mine.length - mine.now > 2.7)
          await new Promise(resolve => setTimeout(resolve, 90));
        if (!active()) return;
        tries = 0;
        left -= next.rounds;
        join(reading, next);
      } catch (error) {
        if (active()) {
          mine.closed = true;
          say('The player could not continue. Press Play to try again.');
          console.warn(error);
        }
      } finally { asked = false; }
    };
    performance = new Performance(board, {
      onBass: (i, n) => { if (ending && performance?.closed && n === performance.rounds.length) ending = 'last'; performed = i; sounding = route(piece)?.[i] ?? i; round = n; draw({ follow: true }); },
      onNeed: more,
      onEnd: () => { if (performance) keep(heard(performance)); performance = null; ending = ''; sounding = -1; draw(); transport(); prepareSoon(); },
    });
    join(result, first);
    record();
  } catch (error) {
    console.warn(error);
    if (turn === turns) say('The instrument could not load. Press Play to try again.');
  } finally {
    if (turn === turns) { busy = false; transport(); }
  }
}
// Finish the round in progress, then play one more that closes the piece.
async function finishUp() {
  if (!performance || ending || performance.closed) return;
  const turn = turns, mine = performance, count = body();
  ending = 'asked';
  later?.cancel();
  transport();
  for (let tries = 0; tries < 3; tries += 1) {
    mine.finishJob = request({ kind: 'realize', config: { ...configuration({ seed: fresh(), passes: 1 }),
      continuation: { after: mine.history, keep: null } } }, { first: true });
    const result = await mine.finishJob.result;
    mine.finishJob = null;
    if (mine.closed || performance !== mine) return;
    if (turn !== turns) return;
    if (result.error) continue;
    await mine.instrument.load(new Set(result.notes.map((note) => note[0])), result.notes.some((note) => note[3]));
    if (turn === turns && performance === mine && !mine.closed) appendReading(mine, result, { count, rounds: 1, last: true });
    return;
  }
  if (performance === mine) {
    mine.closed = true;
    ending = '';
    say('The player could not finish this round. Press Play to try again.');
    transport();
  }
}
async function toggle() {
  if (!opened) return undefined;
  if (!performance) return sent && !taken ? replay(sent) : play();
  await (context.state === 'running' ? context.suspend() : context.resume());
  return transport();
}
$('play').addEventListener('click', toggle);
$('stop').addEventListener('click', halt);
$('last').addEventListener('click', finishUp);

// ---- sharing ----
// A link holds the take itself. The Worker keeps it under a short name, and without the Worker the long one does as well.
const SHORTEN = 'https://seb-feed.cbassuarez.workers.dev/api/continuonet', NUMBERS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
const shortened = new Map(), link = $('link');
function longLink(take) { const params = address(piece); params.set('p', pack(take)); return params.toString(); }
async function shorten(query) {
  const answer = await fetch(SHORTEN, { method: 'POST', body: query, signal: AbortSignal.timeout(6000) });
  if (!answer.ok) throw new Error(`short link ${answer.status}`);
  return (await answer.json()).url;
}
function preview(take) {
  const view = $('shown'), wide = view.parentElement.clientWidth, size = castOff(piece, wide, phone.matches ? 250 : 270);
  const image = engrave(piece, { ...size, selected: -1, sounding: -1, unreadable: new Set(), ghost: null, width: wide / size.zoom });
  view.innerHTML = image.svg + handStaff(piece, image) + handNotes(piece, placed(inWriting(take, piece), image.columns, wide / size.zoom - 4), image.pitch);
  // The first line is enough to know it by, and leaves the link in view.
  const tall = Math.min(image.pitch, image.height);
  view.setAttribute('viewBox', `0 0 ${image.width} ${tall}`);
  view.setAttribute('width', image.width * size.zoom); view.setAttribute('height', tall * size.zoom);
}
async function prepareLink(count) {
  const { all } = taken, take = taken.take = lastRounds(all, count), query = longLink(take), several = count > 1;
  $('extent').textContent = ` exactly as you heard ${several ? 'them' : 'it'}: ${Math.round(take.length)} seconds, on ${piece.instrument}.`;
  preview(take);
  label('copy', 'copy', 'Copy link');
  link.value = location.href.split('#')[0] + '#' + query;
  link.dataset.query = query;
  $('copy').disabled = $('send').disabled = true;
  $('linked').textContent = 'Making a short link.';
  if (!shortened.has(query)) try { shortened.set(query, await shorten(query)); } catch (error) { console.warn(error); }
  if (link.dataset.query !== query) return;       // Another choice was made in the meantime.
  link.value = shortened.get(query) ?? link.value;
  $('linked').textContent = shortened.has(query) ? 'The link opens this page with the take on the staff. It holds the music and nothing about you.'
    : 'No short link could be made just now. This one is long because the whole take is written in it, and it works as well.';
  $('copy').disabled = $('send').disabled = false;
}
function share() {
  if (!taken?.all) return;
  const { all } = taken, choices = Math.max(1, Math.min(8, fitting(all, LIMIT))), now = Math.min(choices, fitting(all, DEFAULT)), rounds = $('rounds');
  rounds.replaceChildren(...Array.from({ length: choices }, (_, i) => new Option(i ? (i + 1 === all.starts.length ? (i === 1 ? 'both rounds' : `all ${NUMBERS[i + 1]} rounds`) : `the last ${NUMBERS[i + 1]} rounds`) : 'the last round', i + 1)));
  rounds.value = now;
  rounds.hidden = all.starts.length === 1;
  $('only').hidden = !rounds.hidden;
  $('send').hidden = !navigator.share;
  $('sharing').showPopover();
  prepareLink(now);
}
$('again').addEventListener('click', () => taken && replay(taken.take));
$('share').addEventListener('click', share);
$('rounds').addEventListener('change', (e) => prepareLink(Number(e.target.value)));
$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(link.value); label('copy', 'done', 'Copied'); } catch { link.select(); $('linked').textContent = 'The link is selected. Copy it from here.'; }
});
$('send').addEventListener('click', () => navigator.share({ title: 'A take on ContinuoNet', url: link.value }).catch(() => {}));
link.addEventListener('focus', () => link.select());

addEventListener('hashchange', () => {
  try { piece = open(new URLSearchParams(location.hash.slice(1))); } catch { return; }
  const params = new URLSearchParams(location.hash.slice(1));
  selected = piece.notes.length ? 0 : -1;
  show();
  changed();
  receive(params);
});
// A take in the address goes on the staff at once, and Play begins with it.
function receive(params) {
  sent = unpack(params.get('p'), piece);
  if (!sent) return;
  written = inWriting(sent, piece);
  inscribe();
  prompt();
}

show();
draw();
receive(new URLSearchParams(location.hash.slice(1)));
transport();
boot();
check();

export { configuration, ask, piece };

import { matchPreset, showSource, phoneCredit } from './source.js?v=4e80dcf1b0ec';
