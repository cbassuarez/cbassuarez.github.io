import { normalizeMoment } from './share-destinations.mjs';
import { replayCode } from './race-result.mjs';

/** No model or fake offers live here. These guards only protect server selections. */
const WORD = /^[A-Z]+(?:['’-][A-Z]+)*$/u;

function milliseconds(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function word(value, field) {
  if (typeof value !== 'string' || !WORD.test(value)) throw new TypeError(`Invalid ${field} from the model server`);
  return value;
}

export function normalizeDaily(value) {
  if (!value || typeof value.date !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value.date)) return null;
  const { date, attemptsUsed, attemptLimit, remaining } = value;
  if (![attemptsUsed, attemptLimit, remaining].every(Number.isSafeInteger) || attemptLimit < 1 ||
      attemptsUsed < 0 || remaining < 0 || attemptsUsed + remaining !== attemptLimit) return null;
  function score(best) {
    if (!best || !Number.isSafeInteger(best.moves) || best.moves < 0 ||
        !Number.isSafeInteger(best.elapsedMs) || best.elapsedMs < 0) return null;
    return {
      moves: best.moves, elapsedMs: best.elapsedMs, replayCode: replayCode(best.replayCode),
      ...(Number.isSafeInteger(best.skipsUsed) && best.skipsUsed >= 0 && best.skipsUsed <= 5 ? { skipsUsed: best.skipsUsed } : {}),
    };
  }
  const arrivalBest = score(value.arrivalBest);
  return {
    date, attemptsUsed, attemptLimit, remaining, streak: milliseconds(value.streak),
    best: score(value.best), ...(arrivalBest ? { arrivalBest } : {}),
  };
}

export function dailyTrialLabel(daily) {
  if (!daily) return '';
  const count = `${daily.attemptsUsed} of ${daily.attemptLimit} trials used`;
  return daily.streak > 0 ? `${count} · ${daily.streak}-day streak` : count;
}

export function normalizeChallengeCatalog(value) {
  if (!value || !Array.isArray(value.challenges) || !value.challenges.length || typeof value.challengeId !== 'string') throw new TypeError('The server has not supplied its challenge menu yet.');
  const ids = new Set();
  const challenges = value.challenges.map(challenge => {
    if (!challenge || typeof challenge.id !== 'string' || !challenge.id || ids.has(challenge.id)) throw new TypeError('Invalid challenge menu from the server');
    ids.add(challenge.id);
    return { id: challenge.id, seed: word(challenge.seed, 'start word'), target: word(challenge.target, 'destination') };
  });
  if (!ids.has(value.challengeId)) throw new TypeError('The server’s default challenge is missing from its menu.');
  return { challenges, challengeId: value.challengeId };
}

export function normalizeRound(value) {
  if (!value || typeof value.sessionId !== 'string' || !value.sessionId || !Number.isInteger(value.revision) || value.revision < 0 || !Array.isArray(value.offers)) {
    throw new TypeError('Invalid round from the model server');
  }
  if (typeof value.challengeId !== 'string' || !value.challengeId) throw new TypeError('This server needs the challenge-pair update.');
  const seed = word(value.seed, 'start word');
  const target = word(value.target, 'destination');
  if (!Number.isInteger(value.skipsRemaining) || value.skipsRemaining < 0 || value.skipsRemaining > 5 || typeof value.canSkip !== 'boolean' || value.offers.length > 2) {
    throw new TypeError('This round server needs the five-skip update. Start a round on the updated server.');
  }
  if (!['endsAt', 'serverNow', 'durationMs'].every(key => Number.isFinite(value[key]) && value[key] > 0) || (value.done && !['goal', 'time'].includes(value.reason))) {
    throw new TypeError('This round server needs the timed-round update.');
  }
  const ids = new Set();
  const offers = value.offers.map(offer => {
    if (!offer || !['string', 'number'].includes(typeof offer.id) || String(offer.id) === '' || ids.has(String(offer.id))) throw new TypeError('Invalid offer from the model server');
    ids.add(String(offer.id));
    return { id: offer.id, word: word(offer.word, 'suggested word') };
  });
  const autoOfferId = value.autoOfferId ?? null;
  if (autoOfferId !== null && (!offers.some(offer => offer.id === autoOfferId) || !Number.isFinite(value.autoStartsAt) || !Number.isFinite(value.autoDueAt) || value.autoDueAt <= value.autoStartsAt)) {
    throw new TypeError('Invalid automatic move from the model server');
  }
  return {
    sessionId: value.sessionId,
    challengeId: value.challengeId,
    seed,
    target,
    goalAtBuzzer: value.goalAtBuzzer === true,
    shareMoment: value.done === true ? normalizeMoment(value.shareMoment) : null,
    daily: normalizeDaily(value.daily),
    replayCode: replayCode(value.replayCode),
    moves: Number.isInteger(value.moves) && value.moves >= 0 ? value.moves : null,
    elapsedMs: typeof value.elapsedMs === 'number' && Number.isFinite(value.elapsedMs) && value.elapsedMs >= 0 ? value.elapsedMs : null,
    revision: value.revision,
    current: word(value.current, 'current word'),
    offers,
    rememberedWord: offers.some(offer => offer.word === value.rememberedWord) ? value.rememberedWord : null,
    skipsRemaining: value.skipsRemaining,
    canSkip: value.canSkip,
    endsAt: value.endsAt,
    serverNow: value.serverNow,
    durationMs: value.durationMs,
    bonusPerMoveMs: milliseconds(value.bonusPerMoveMs),
    bonusLimitMs: milliseconds(value.bonusLimitMs),
    bonusEarnedMs: milliseconds(value.bonusEarnedMs),
    lastBonusMs: milliseconds(value.lastBonusMs),
    autoOfferId,
    autoStartsAt: autoOfferId === null ? null : value.autoStartsAt,
    autoDueAt: autoOfferId === null ? null : value.autoDueAt,
    lastMove: ['auto', 'nudge'].includes(value.lastMove) ? value.lastMove : null,
    done: value.done === true,
    reason: typeof value.reason === 'string' ? value.reason : '',
    history: Array.isArray(value.history) ? value.history.slice() : [],
  };
}

export function captureOffer(round, index) {
  if (!round || round.done || !round.offers[index]) return null;
  const offer = round.offers[index];
  return Object.freeze({ sessionId: round.sessionId, revision: round.revision, offerId: offer.id, word: offer.word });
}

export function selectionIsCurrent(round, selection) {
  return Boolean(round && selection && !round.done && round.sessionId === selection.sessionId && round.revision === selection.revision && round.offers.some(offer => offer.id === selection.offerId && offer.word === selection.word));
}

export function nudgePayload(selection) {
  if (!selection) throw new TypeError('No suggestion was selected');
  return { sessionId: selection.sessionId, revision: selection.revision, offerId: selection.offerId };
}

export function skipPayload(selection) {
  if (!selection) throw new TypeError('No round was selected');
  return { sessionId: selection.sessionId, revision: selection.revision };
}

export function canSkipOffer(round) {
  return Boolean(round && !round.done && round.offers.length > 0 && round.skipsRemaining > 0 && round.canSkip);
}

export function serverTime(round, receivedAt, now) {
  return round.serverNow + Math.max(0, now - receivedAt);
}

export function remainingTime(round, receivedAt, now) {
  if (round.done) return !round.goalAtBuzzer && round.reason === 'goal' ? Math.max(0, round.endsAt - round.serverNow) : 0;
  return Math.max(0, round.endsAt - serverTime(round, receivedAt, now));
}

export function expiredAfterSnapshot(previous, next, wasExpired) {
  if (next.done) return false;
  if (next.serverNow >= next.endsAt) return true;
  return Boolean(wasExpired && previous?.sessionId === next.sessionId && next.endsAt <= previous.endsAt);
}

export function autoProgress(round, receivedAt, now) {
  if (round.done || round.autoOfferId === null) return 0;
  const t = (serverTime(round, receivedAt, now) - round.autoStartsAt) / (round.autoDueAt - round.autoStartsAt);
  return Math.max(0, Math.min(1, t));
}

export function roundVerdict(round) {
  if (round.goalAtBuzzer) {
    if (round.reason === 'goal') return { title: 'ANNOYINGLY CORRECT.', quip: `${round.target} at zero. Fine. That counts.` };
    if (round.history.includes(round.target)) return { title: 'YOU HAD IT.', quip: `You visited ${round.target}. The buzzer got ${round.current}.` };
  }
  return round.reason === 'goal'
    ? { title: 'ANNOYINGLY CORRECT.', quip: `${round.target}. Exactly what was on the card. I’ll try to contain my enthusiasm.` }
    : { title: 'A WORD WAS CERTAINLY SUBMITTED.', quip: `${round.current}. A complete word. ${round.target} was the one on the card.` };
}
