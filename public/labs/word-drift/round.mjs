import { loadHandwrittenFont, InkFrames } from './handwritten-type.mjs';
import { normalizeChallengeCatalog, normalizeDaily, dailyTrialLabel, normalizeRound, captureOffer, selectionIsCurrent, nudgePayload, skipPayload, canSkipOffer, remainingTime, expiredAfterSnapshot, autoProgress, roundVerdict } from './round-state.mjs';
import { sharedSelection, sharedScore, startPayload, committedMoves, finishSummary } from './race-result.mjs';
import { shareReferral } from './share-destinations.mjs';
import { createSharePanel } from './share-panel.mjs';
import { cueTransition, manualBonusCue } from './cue-feedback.mjs';

const $ = id => document.getElementById(id);
const DEFAULT_DURATION = 30_000;
const configuredBase = window.WORD_DRIFT_API_BASE ?? document.querySelector('meta[name="word-drift-api-base"]')?.content ?? '';
const apiBase = configuredBase ? new URL(configuredBase, document.baseURI) : new URL('./', import.meta.url);
if (!apiBase.pathname.endsWith('/')) apiBase.pathname += '/';
const motion = window.matchMedia('(prefers-reduced-motion: reduce)');

let round = null;
const sharePanel = createSharePanel({ apiBase, text, fitAllLettering });
let challenges = [];
let catalogDate = null;
let selectedChallengeId = null;
let selectedDraw = null;
let daily = null;
let receivedAt = 0;
let selection = null;
let selectionAction = null;
let selectedIndex = null;
let pendingAction = null;
let busy = false;
let localExpired = false;
let autoPending = false;
let serverReady = false;
let readinessTimer = null;
let checkingReadiness = false;
let refreshTimer = null;
let requestController = null;
let requestEpoch = 0;
let font = null;
let inkFrames = null;
let pageExited = false;
let fitFrame = null;
let clockFrame = null;
let feedbackTimer = null;
const cueTimers = new Map();
const cueClasses = ['cue-manual-arrive', 'cue-skip-swap', 'cue-auto-arrive'];

function fitLettering(element) {
  if (!element.hasAttribute('data-fit-lettering') || element.hidden || !element.clientWidth) return;
  element.style.fontSize = '';
  const visual = element.querySelector('.handwritten-visual');
  if (!visual) return;
  const width = visual.getBoundingClientRect().width;
  const available = element.clientWidth;
  if (width > available - 6) element.style.fontSize = `${Math.max(12, Math.floor(parseFloat(getComputedStyle(element).fontSize) * (available - 6) / width))}px`;
}

function fitAllLettering() {
  cancelAnimationFrame(fitFrame);
  fitFrame = requestAnimationFrame(() => document.querySelectorAll('[data-fit-lettering]').forEach(fitLettering));
}

function text(element, value) {
  const next = String(value);
  if (font && element.hasAttribute('data-lettering')) {
    if (element.dataset.handwrittenText !== next) { font.render(element, next); fitLettering(element); }
  } else if (element.textContent !== next) element.textContent = next;
}

function status(message, error = false) {
  text($('round-status'), message);
  $('round-status').classList.toggle('is-error', error);
}

function chosenChallenge() { return challenges.find(challenge => challenge.id === selectedChallengeId) ?? null; }

function attemptsAvailable() { return (daily?.remaining ?? 1) > 0; }

function clearReplay({ updateUrl = false } = {}) {
  selectedDraw = null;
  if (!updateUrl) return;
  const url = new URL(location.href);
  if (url.searchParams.has('draw')) {
    url.searchParams.delete('draw');
    url.searchParams.delete('score');
    url.searchParams.delete('landed');
    url.searchParams.delete('via');
    window.history.replaceState(window.history.state, '', url);
  }
}

function applyDaily(value) {
  const next = normalizeDaily(value);
  if (!next || (daily && (next.date < daily.date ||
      (next.date === daily.date && next.attemptsUsed < daily.attemptsUsed)))) return;
  daily = next;
  renderStreak();
}

function renderStreak() {
  $('streak-stats').hidden = !daily;
  text($('streak-date'), daily ? new Intl.DateTimeFormat(undefined, {
    month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(daily.date + 'T12:00:00Z')) : 'Waiting for your daily record…');
  if (!daily) return;
  text($('streak-count'), `${daily.streak} ${daily.streak === 1 ? 'day' : 'days'}`);
  text($('streak-remaining'), `${daily.remaining} / ${daily.attemptLimit}`);
  const score = best => [
    `${best.moves} ${best.moves === 1 ? 'step' : 'steps'}`,
    `${(best.elapsedMs / 1000).toFixed(1)}s`,
    ...(best.skipsUsed === undefined ? [] : [`${best.skipsUsed} ${best.skipsUsed === 1 ? 'skip' : 'skips'}`]),
  ].join(' · ');
  text($('streak-best'), daily.best ? score(daily.best) : 'No buzzer win yet.');
  $('streak-earlier-row').hidden = !daily.arrivalBest;
  if (daily.arrivalBest) text($('streak-earlier'), score(daily.arrivalBest));
}

function updateChallengeCopy() {
  const pair = round ?? chosenChallenge();
  if (!pair) return;
  for (const id of ['start-word', 'intro-seed', 'help-seed']) text($(id), pair.seed);
  for (const id of ['target-word', 'intro-target', 'help-target']) text($(id), pair.target);
  $('round-shell').setAttribute('aria-label', `${pair.seed} to ${pair.target} round`);
  document.title = `Word Drift · ${pair.seed} to ${pair.target}`;
  if (!round) text($('current-word'), pair.seed);
  const params = new URL(location.href).searchParams;
  const previousPair = !round && !selectedDraw && params.has('draw') && params.has('score') &&
    challenges.length > 0 && !challenges.some(item => item.id === params.get('challenge'));
  $('replay-note').hidden = !selectedDraw && !previousPair;
  if (previousPair) text($('replay-note'), 'That draw has closed. Today’s pair is ready when you are.');
  if (selectedDraw) {
    const score = sharedScore(params.get('score'));
    let note = 'Same draw. Start when you’re ready.';
    if (score) note = score.won ? `Your score to beat is ${score.moves} ${score.moves === 1 ? 'step' : 'steps'} in ${(score.elapsedMs / 1000).toFixed(1)}s.` : `Your challenger missed ${pair.target}. Can you land on it at zero?`;
    text($('replay-note'), note);
  }
  fitAllLettering();
}

function applyChallengeCatalog(value) {
  const catalog = normalizeChallengeCatalog(value);
  applyDaily(value.daily);
  const newDay = catalogDate && catalogDate !== daily?.date;
  catalogDate = daily?.date ?? null;
  challenges = catalog.challenges;
  if (newDay) {
    selectedChallengeId = catalog.challengeId;
    clearReplay();
  } else if (!selectedChallengeId) {
    const shared = sharedSelection(catalog, location.href);
    selectedChallengeId = shared.challengeId;
    selectedDraw = shared.draw;
  } else if (!challenges.some(challenge => challenge.id === selectedChallengeId)) {
    selectedChallengeId = catalog.challengeId;
    clearReplay();
  }
  $('challenge-select').replaceChildren(...challenges.map(challenge => {
    const option = document.createElement('option');
    option.value = challenge.id;
    option.textContent = `${challenge.seed} to ${challenge.target}`;
    return option;
  }));
  $('challenge-select').value = selectedChallengeId;
  updateChallengeCopy();
}

async function request(path, { payload, signal } = {}) {
  const response = await fetch(new URL(`api/${path}`, apiBase), {
    method: payload === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store', signal,
    ...(payload === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }),
  });
  let body;
  try { body = await response.json(); }
  catch { throw new Error('The round server returned an unreadable response.'); }
  if (!response.ok) {
    const error = new Error(typeof body.error === 'string' ? body.error.slice(0, 350) : `The round server returned ${response.status}.`);
    error.round = body.round;
    error.daily = body.daily;
    throw error;
  }
  return body;
}

function remaining() { return round ? remainingTime(round, receivedAt, performance.now()) : DEFAULT_DURATION; }

function dueReason() {
  if (!round || round.done) return null;
  if (localExpired || remaining() <= 0) { localExpired = true; return 'time'; }
  if (autoPending || autoProgress(round, receivedAt, performance.now()) >= 1) { autoPending = true; return 'auto'; }
  return null;
}

function controlsLocked() { return busy || localExpired || autoPending || round?.done; }

function renderControls() {
  const done = round?.done === true;
  text($('live-steps'), round ? committedMoves(round) : 0);
  $('intro-panel').hidden = Boolean(round);
  for (const id of ['clock-panel', 'clock-track', 'round-brief', 'stage', 'round-controls']) $(id).hidden = !round;
  $('restart-button').hidden = !round || done;
  $('restart-button').disabled = !serverReady || busy || !attemptsAvailable();
  const canStart = serverReady && !busy && chosenChallenge() && attemptsAvailable();
  $('start-button').disabled = !canStart;
  $('start-fresh-button').hidden = !selectedDraw;
  $('start-fresh-button').disabled = !canStart;
  $('challenge-select').disabled = !serverReady || busy || Boolean(round);
  text($('start-button'), selectedDraw ? 'START SAME DRAW' : 'START ROUND');
  text($('intro-clock-note'), attemptsAvailable() ? 'Your clock starts when you press Start.' : 'You’ve played all three trials. A new pair arrives at midnight UTC.');
  for (const id of ['intro-trials', 'finish-trials']) {
    $(id).hidden = !daily;
    text($(id), dailyTrialLabel(daily));
  }
  $('thought-panel').hidden = !round || done;
  $('thought-panel').setAttribute('aria-busy', String(busy));
  $('another-thought').disabled = controlsLocked() || !canSkipOffer(round);
  $('check-button').hidden = !round || done || (!localExpired && !autoPending) || busy;
  text($('check-button'), localExpired ? 'CHECK THE BUZZER' : 'CHECK THE DRIFT');
  if (round) text($('skip-count'), `${round.skipsRemaining} ${round.skipsRemaining === 1 ? 'skip' : 'skips'} left`);
  const prompt = round?.rememberedWord ? `AT ${round.current}, PAST PICKS FAVOR ${round.rememberedWord}` : 'WHICH WAY?';
  text($('thought-label'), pendingAction === 'nudge' ? 'YOU CHOSE' : pendingAction === 'skip' ? 'LOOKING AGAIN' : localExpired ? 'BUZZER.' : autoPending ? 'IT’S MOVING…' : prompt);
  $('round-instruction').hidden = done;
  let instruction = 'Pick a card or let it drift. Be on the target at zero.';
  if (localExpired) instruction = 'Buzzer! Checking the word at zero…';
  else if (autoPending) instruction = 'Following the filling card…';
  else if (round?.goalAtBuzzer && round.current === round.target) {
    instruction = round.autoOfferId === null ? 'You’re on target. Stay here until zero to win.' : 'On target early! The filling card will move you before zero.';
  }
  text($('round-instruction'), instruction);
  document.body.classList.toggle('is-busy', busy);
}

function renderChoices() {
  for (let index = 0; index < 2; index++) {
    const offer = round?.offers[index];
    const button = $(`choice-${index}`);
    button.hidden = !offer;
    button.disabled = controlsLocked() || !offer;
    button.classList.toggle('is-selected', pendingAction === 'nudge' && selection?.offerId === offer?.id);
    if (offer) { text($(`choice-word-${index}`), offer.word); button.setAttribute('aria-label', `Choose ${offer.word}`); }
    button.style.setProperty('--auto-progress', '0');
  }
  const auto = round?.offers.find(offer => offer.id === round.autoOfferId);
  text($('auto-note'), auto && !round.done ? `Left alone: ${auto.word}.${motion.matches ? ' The fill is shown in steps.' : ''}` : '');
}

function renderResult() {
  const done = round?.done === true;
  const won = done && round.reason === 'goal';
  $('round-verdict').hidden = !done;
  const summary = finishSummary(round);
  $('finish-stats').hidden = !summary;
  $('finish-actions').hidden = !summary;
  if (summary) {
    text($('finish-steps'), summary.moves);
    text($('finish-time'), summary.seconds);
    text($('finish-skips'), `${summary.skipsUsed} / 5`);
    $('play-again').disabled = busy || !attemptsAvailable();
    text($('fresh-draw'), attemptsAvailable() ? 'Fresh draw' : 'Back tomorrow');
  }
  document.body.classList.toggle('is-goal', won);
  const onTarget = round?.goalAtBuzzer && round.current === round.target;
  text($('current-label'), won ? onTarget ? 'ON TARGET AT ZERO' : 'DESTINATION REACHED' : done ? 'CAUGHT AT THE BUZZER' : onTarget ? 'ON TARGET · STILL LIVE' : 'CURRENT WORD');
  if (!done) return;
  const copy = roundVerdict(round);
  text($('verdict-title'), copy.title);
  text($('verdict-copy'), copy.quip);
}

function renderView() { renderControls(); renderChoices(); renderResult(); fitAllLettering(); }

function clearCueFeedback() {
  clearTimeout(feedbackTimer); feedbackTimer = null;
  $('cue-feedback').hidden = true;
  $('clock-bonus').hidden = true;
  text($('cue-announcement'), '');
  for (const [element, timer] of cueTimers) { clearTimeout(timer); element.classList.remove(...cueClasses); }
  cueTimers.clear();
}

function playCueFeedback(event) {
  if (!event) return;
  const animation = event.kind === 'manual' ? 'cue-manual-arrive' : event.kind === 'skip' ? 'cue-skip-swap' : 'cue-auto-arrive';
  for (const index of event.changed) {
    const button = $(`choice-${index}`);
    clearTimeout(cueTimers.get(button));
    button.classList.remove(...cueClasses);
    void button.offsetWidth;
    button.classList.add(animation);
    cueTimers.set(button, setTimeout(() => { button.classList.remove(animation); cueTimers.delete(button); }, 260));
  }
  const bonus = manualBonusCue(event, round);
  const announcement = event.kind === 'skip'
    ? `New thought: ${event.changed.map(index => round.offers[index].word).join(', ')}.`
    : `${event.kind === 'manual' ? 'Chose' : 'Drifted to'} ${event.word}.`;
  const earlyTarget = round.goalAtBuzzer && !round.done && round.current === round.target;
  text($('cue-announcement'), announcement + (bonus ? ` ${bonus.announcement}` : '') +
    (earlyTarget ? ' On target. The round stays live until zero.' : ''));
  if (event.kind === 'skip') return;
  const badge = $('cue-feedback');
  clearTimeout(feedbackTimer);
  badge.hidden = false;
  badge.dataset.kind = event.kind;
  badge.classList.remove('cue-manual-confirm', 'cue-auto-confirm');
  text(badge, event.kind === 'manual' ? 'CHOSEN' : 'DRIFTED');
  void badge.offsetWidth;
  badge.classList.add(event.kind === 'manual' ? 'cue-manual-confirm' : 'cue-auto-confirm');
  const bonusBadge = $('clock-bonus');
  bonusBadge.hidden = !bonus;
  if (bonus) text(bonusBadge, bonus.badge);
  feedbackTimer = setTimeout(() => {
    badge.hidden = true;
    bonusBadge.hidden = true;
  }, bonus ? 720 : 430);
}

function applyRound(value, acknowledgement = {}) {
  const next = normalizeRound(value);
  const transition = cueTransition(round, next, acknowledgement);
  const same = round?.sessionId === next.sessionId;
  if (same && next.revision < round.revision) return false;
  localExpired = expiredAfterSnapshot(round, next, localExpired);
  round = next;
  applyDaily(next.daily);
  receivedAt = performance.now();
  autoPending = !next.done && !localExpired && autoProgress(round, receivedAt, receivedAt) >= 1;
  selection = null;
  selectionAction = null;
  selectedIndex = null;
  if (next.done) { clearTimeout(refreshTimer); refreshTimer = null; }
  if (next.done && history.state?.finishedSnapshot?.sessionId !== next.sessionId) {
    history.replaceState({ ...history.state, activeRound: null, finishedResult: next.sessionId, finishedSnapshot: next }, '');
  } else if (!next.done && history.state?.activeRound !== next.sessionId) {
    history.replaceState({ ...history.state, activeRound: next.sessionId, finishedResult: null, finishedSnapshot: null }, '');
  }
  text($('current-word'), next.current);
  updateChallengeCopy();
  renderView();
  playCueFeedback(transition);
  return true;
}

function paintClocks() {
  const left = remaining();
  const seconds = Math.ceil(left / 1000);
  text($('clock'), String(seconds).padStart(2, '0'));
  const urgent = left > 0 && left <= 10000;
  $('timer').classList.toggle('urgent', urgent);
  $('timer').setAttribute('aria-label', `${seconds} seconds remaining`);
  $('time-fill').classList.toggle('urgent', urgent);
  $('time-fill').style.transform = `scaleX(${Math.min(1, left / (round?.durationMs ?? DEFAULT_DURATION))})`;
  const raw = round ? autoProgress(round, receivedAt, performance.now()) : 0;
  const progress = motion.matches ? Math.floor(raw * 4) / 4 : raw * raw;
  for (let index = 0; index < 2; index++) {
    const offer = round?.offers[index];
    $(`choice-${index}`).style.setProperty('--auto-progress', String(offer && offer.id === round.autoOfferId ? progress : 0));
  }
}

function scheduleRefresh(delay = 0) {
  if (pageExited || !round || round.done || refreshTimer !== null) return;
  refreshTimer = setTimeout(() => { refreshTimer = null; void refreshRound(dueReason() || 'resume'); }, delay);
}

function flushDeadlines(delay = 0) {
  if (!round || round.done || pageExited) return;
  const reason = dueReason();
  if (!reason) return;
  renderControls();
  for (let index = 0; index < 2; index++) $(`choice-${index}`).disabled = true;
  if (!busy) scheduleRefresh(delay);
}

function clockLoop() {
  if (pageExited) return;
  paintClocks();
  if (round && !round.done && (remaining() <= 0 || autoProgress(round, receivedAt, performance.now()) >= 1)) flushDeadlines();
  clockFrame = requestAnimationFrame(clockLoop);
}

function finishRequest(epoch, retryDelay = 0) {
  if (epoch !== requestEpoch || pageExited) return;
  busy = false; pendingAction = null; selection = null; selectionAction = null; selectedIndex = null;
  renderControls();
  renderChoices();
  renderResult();
  flushDeadlines(retryDelay);
}

async function startRound({ fresh = false } = {}) {
  const challenge = chosenChallenge();
  if (busy || !serverReady || !challenge || !attemptsAvailable()) return;
  if (fresh) {
    clearReplay({ updateUrl: true });
    updateChallengeCopy();
  }
  clearTimeout(refreshTimer); refreshTimer = null;
  clearCueFeedback();
  round = null; localExpired = false; autoPending = false;
  selection = null; selectionAction = null; selectedIndex = null;
  busy = true; pendingAction = 'start';
  const epoch = ++requestEpoch;
  const dateAtStart = catalogDate;
  requestController?.abort(); requestController = new AbortController();
  text($('current-word'), challenge.seed); renderView(); paintClocks();
  status('Opening your round…');
  try {
    const payload = startPayload(challenge.id, selectedDraw);
    const via = shareReferral(new URL(location.href).searchParams.get('via'));
    if (via && payload.draw) payload.via = via;
    const next = await request('round', { payload, signal: requestController.signal });
    if (epoch !== requestEpoch || pageExited) return;
    if (next.challengeId !== challenge.id || next.seed !== challenge.seed || next.target !== challenge.target) throw new Error('The server started a different challenge. Please choose your pair again.');
    applyRound(next); status('');
  } catch (error) {
    if (error.name !== 'AbortError' && epoch === requestEpoch && !pageExited) {
      applyDaily(error.daily);
      status(`Couldn’t start the round. ${error.message}`, true);
    }
  } finally {
    finishRequest(epoch);
    if (epoch === requestEpoch && !round && dateAtStart !== (daily?.date ?? null)) void checkReadiness(true);
  }
}

function returnToIntro() {
  if (busy) return;
  if (history.state?.finishedResult || history.state?.activeRound) history.replaceState({ ...history.state, activeRound: null, finishedResult: null, finishedSnapshot: null }, '');
  clearReplay({ updateUrl: true });
  requestEpoch += 1;
  requestController?.abort();
  clearTimeout(refreshTimer); refreshTimer = null;
  clearCueFeedback();
  round = null; localExpired = false; autoPending = false;
  selection = null; selectionAction = null; selectedIndex = null; pendingAction = null;
  updateChallengeCopy();
  renderView(); paintClocks(); status('');
  $('start-button').focus();
  void checkReadiness(true);
}

function replayFinishedRound() {
  if (!round?.done || busy || !attemptsAvailable()) return;
  if (challenges.some(challenge => challenge.id === round.challengeId)) selectedChallengeId = round.challengeId;
  returnToIntro();
}

function pinOffer(action, index = null) {
  if (!round || controlsLocked()) return;
  if (dueReason()) { flushDeadlines(); return; }
  if (action === 'skip' && !canSkipOffer(round)) return;
  selection = action === 'skip' ? Object.freeze({ sessionId: round.sessionId, revision: round.revision }) : captureOffer(round, index);
  selectionAction = action; selectedIndex = index;
}

function releaseOffer() {
  if (busy) return;
  selection = null; selectionAction = null; selectedIndex = null;
}

async function submitChoice(action, index = null) {
  if (!round || controlsLocked()) return;
  if (dueReason()) { flushDeadlines(); return; }
  if (action === 'skip' && !canSkipOffer(round)) return;
  const chosen = selectionAction === action && selectedIndex === index ? selection : action === 'skip' ? { sessionId: round.sessionId, revision: round.revision } : captureOffer(round, index);
  const valid = action === 'skip' ? chosen?.sessionId === round.sessionId && chosen?.revision === round.revision : selectionIsCurrent(round, chosen);
  if (!valid) { releaseOffer(); status('That thought changed. Choose one that’s showing now.'); return; }
  clearCueFeedback();
  selection = chosen; selectionAction = action; selectedIndex = index;
  busy = true; pendingAction = action;
  const epoch = ++requestEpoch;
  requestController?.abort(); requestController = new AbortController();
  renderControls(); renderChoices();
  status(action === 'skip' ? 'Asking for another thought…' : `Choosing ${chosen.word}…`);
  try {
    const next = await request(action, { payload: action === 'skip' ? skipPayload(chosen) : nudgePayload(chosen), signal: requestController.signal });
    if (epoch !== requestEpoch || pageExited) return;
    applyRound(next, { action, chosen });
    status(round.done ? round.reason === 'goal' ? `${round.target} reached.` : 'The buzzer caught your word.' : '');
  } catch (error) {
    if (error.name === 'AbortError' || epoch !== requestEpoch || pageExited) return;
    if (error.round) { try { applyRound(error.round); } catch (invalid) { console.warn('Could not adopt server round:', invalid); } }
    status(`Couldn’t confirm that ${action}. ${error.message}`, true);
  } finally { finishRequest(epoch); }
}

async function refreshRound(reason = 'resume') {
  if (!round || round.done || pageExited || busy) return;
  clearTimeout(refreshTimer); refreshTimer = null;
  const id = round.sessionId;
  const previousWord = round.current;
  busy = true; pendingAction = 'refresh';
  const epoch = ++requestEpoch;
  requestController?.abort(); requestController = new AbortController();
  renderControls(); renderChoices();
  status(reason === 'time' ? 'The buzzer says: checking your final word…' : reason === 'auto' ? 'Following its thought…' : 'Checking your round…');
  let failed = false;
  try {
    const next = await request(`round/${encodeURIComponent(id)}`, { signal: requestController.signal });
    if (epoch !== requestEpoch || pageExited) return;
    applyRound(next);
    status(round.done ? round.reason === 'goal' ? `${round.target} reached.` : 'The buzzer caught your word.' : round.lastMove === 'auto' && round.current !== previousWord ? `It drifted to ${round.current}.` : '');
  } catch (error) {
    if (error.name === 'AbortError' || epoch !== requestEpoch || pageExited) return;
    failed = true;
    status(`Couldn’t check the ${reason === 'time' ? 'buzzer' : 'round'}. ${error.message}`, true);
  } finally { finishRequest(epoch, failed ? 1200 : 180); }
}

async function checkReadiness(refresh = false) {
  clearTimeout(readinessTimer);
  if (checkingReadiness || pageExited || (serverReady && !refresh) ||
      (refresh && (busy || (round && !round.done)))) return;
  checkingReadiness = true;
  try {
    const state = await request('status');
    if (pageExited || (refresh && (busy || (round && !round.done)))) return;
    if (state.ready === true || (Array.isArray(state.challenges) && state.challenges.length)) applyChallengeCatalog(state);
    if (state.ready === true) {
      if (!chosenChallenge()) throw new Error('The server has not supplied its challenge menu yet.');
      serverReady = true; status(''); renderView(); return;
    }
    if (serverReady) { renderView(); return; }
    status(state.error ? 'Today’s draw is taking a little longer. Trying again…' : 'Getting today’s draw ready…', Boolean(state.error));
  } catch (error) {
    if (serverReady) return;
    if (!pageExited) status(/challenge|menu|destination|start word/i.test(error.message) ? error.message : 'Connecting to the round server…');
  } finally { checkingReadiness = false; }
  if (!pageExited) readinessTimer = setTimeout(checkReadiness, 1500);
}

function startInkFrames() {
  if (!font || pageExited) return;
  inkFrames?.destroy(); inkFrames = new InkFrames(document.body, { frameDurationMs: font.frameDurationMs }); inkFrames.setMode('animate');
}

function applyLettering() {
  document.body.classList.add('daily-lettering');
  for (const element of document.querySelectorAll('[data-lettering]')) text(element, element.dataset.handwrittenText ?? element.textContent);
  fitAllLettering();
}

async function startLettering() {
  try { font = await loadHandwrittenFont('./handwritten/glyphs.json'); if (!pageExited) { applyLettering(); startInkFrames(); } }
  catch (error) { console.warn('Handwriting could not load; keeping readable game text.', error); }
}

for (const [id, action, index] of [['choice-0', 'nudge', 0], ['choice-1', 'nudge', 1], ['another-thought', 'skip', null]]) {
  $(id).addEventListener('pointerdown', event => { if (event.button === 0 && !$(id).disabled) pinOffer(action, index); });
  $(id).addEventListener('keydown', event => { if ((event.key === ' ' || event.key === 'Enter') && !$(id).disabled) pinOffer(action, index); });
  $(id).addEventListener('pointercancel', releaseOffer); $(id).addEventListener('blur', releaseOffer);
  $(id).addEventListener('click', () => void submitChoice(action, index));
}
$('start-button').addEventListener('click', () => void startRound());
$('start-fresh-button').addEventListener('click', () => void startRound({ fresh: true }));
$('challenge-select').addEventListener('change', () => {
  if (busy || round) return;
  if (!challenges.some(challenge => challenge.id === $('challenge-select').value)) return;
  selectedChallengeId = $('challenge-select').value;
  clearReplay({ updateUrl: true });
  updateChallengeCopy();
  status('');
});
$('restart-button').addEventListener('click', () => returnToIntro());
$('play-again').addEventListener('click', replayFinishedRound);
$('share-result').addEventListener('click', () => sharePanel.open(round));
$('check-button').addEventListener('click', () => void refreshRound(localExpired ? 'time' : 'auto'));
for (const name of ['help', 'streak']) {
  const trigger = $(`${name}-button`), dialog = $(`${name}-dialog`);
  trigger.addEventListener('click', () => {
    if (name === 'streak') renderStreak();
    dialog.showModal();
    trigger.setAttribute('aria-expanded', 'true');
    fitAllLettering();
  });
  $(`${name}-close`).addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    trigger.setAttribute('aria-expanded', 'false');
    trigger.focus({ preventScroll: true });
  });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
  });
}
document.querySelector('.wordmark').addEventListener('click', event => {
  if (!round || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  $('round-shell').focus();
});
window.addEventListener('pointerup', event => { if (!['choice-0', 'choice-1', 'another-thought'].some(id => $(id).contains(event.target))) releaseOffer(); });
window.addEventListener('blur', releaseOffer); window.addEventListener('resize', fitAllLettering);
window.addEventListener('focus', () => { if (serverReady && (!round || round.done)) void checkReadiness(true); });
motion.addEventListener('change', () => { renderChoices(); paintClocks(); });
document.addEventListener('visibilitychange', () => {
  releaseOffer();
  if (!document.hidden && round && !round.done && !busy && !pageExited) void refreshRound(dueReason() || 'resume');
  else if (!document.hidden && !attemptsAvailable()) void checkReadiness(true);
});
window.addEventListener('pagehide', () => {
  pageExited = true; clearTimeout(readinessTimer); clearTimeout(refreshTimer); refreshTimer = null;
  clearCueFeedback();
  inkFrames?.destroy(); inkFrames = null; cancelAnimationFrame(fitFrame); cancelAnimationFrame(clockFrame);
});
window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  pageExited = false; requestEpoch += 1; requestController?.abort(); busy = false; pendingAction = null; releaseOffer();
  if (font) applyLettering(); startInkFrames(); renderView(); clockLoop();
  if (round && !round.done) void refreshRound(dueReason() || 'resume');
  else void checkReadiness(serverReady);
});

async function openPage() {
  const url = new URL(location.href);
  const resultId = new URLSearchParams(url.hash.slice(1)).get('result');
  const activeSession = history.state?.activeRound;
  const session = resultId ?? history.state?.finishedResult ?? activeSession;
  if (resultId !== null) {
    url.hash = '';
    history.replaceState(history.state, '', url);
  }
  if (typeof session === 'string' && /^[0-9a-f]{32}$/.test(session)) {
    try {
      const snapshot = await request(`round/${session}`);
      if (snapshot.sessionId === session && (snapshot.done || (resultId === null && session === activeSession))) applyRound(snapshot);
    } catch { /* A finished round can outlive the server session. */ }
    const saved = history.state?.finishedSnapshot;
    if (!round && saved?.done === true && saved.sessionId === session) {
      try { applyRound(saved); } catch { /* Ignore an incompatible saved result. */ }
    }
    if (!round) history.replaceState({ ...history.state, activeRound: null, finishedResult: null, finishedSnapshot: null }, '');
  }
  await checkReadiness();
}

renderView(); clockLoop(); void startLettering(); void openPage();
