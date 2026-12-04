const DRAW = /^(?:(?:d[23])?[0-9a-f]{16}|d4[0-9a-f]{32})$/;

export function replayCode(value) {
  return typeof value === 'string' && DRAW.test(value) ? value : null;
}

export function sharedSelection(catalog, href) {
  const url = new URL(href);
  const challengeId = url.searchParams.get('challenge');
  const match = catalog.challenges.find(challenge => challenge.id === challengeId);
  return match
    ? { challengeId: match.id, draw: replayCode(url.searchParams.get('draw')) }
    : { challengeId: catalog.challengeId, draw: null };
}

export function startPayload(challengeId, draw) {
  if (typeof challengeId !== 'string' || !challengeId) throw new TypeError('Choose a challenge before starting.');
  const validDraw = replayCode(draw);
  return validDraw ? { challengeId, draw: validDraw } : { challengeId };
}

export function sharedScore(value) {
  const groups = /^([wm])\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,5})\.([0-5])$/.exec(value ?? '');
  if (!groups || +groups[3] > 180000 || (groups[1] === 'w' && +groups[2] === 0)) return null;
  return { won: groups[1] === 'w', moves: +groups[2], elapsedMs: +groups[3], skipsUsed: +groups[4] };
}

export function committedMoves(round) {
  return Number.isInteger(round.moves) && round.moves >= 0 ? round.moves : Math.max(0, round.history.length - 1);
}

export function finishSummary(round) {
  if (!round?.done || !['goal', 'time'].includes(round.reason)) return null;
  const moves = committedMoves(round);
  const allowance = round.durationMs + (round.bonusEarnedMs ?? 0);
  const remaining = round.reason === 'goal' ? Math.max(0, round.endsAt - round.serverNow) : 0;
  const elapsedMs = typeof round.elapsedMs === 'number' && Number.isFinite(round.elapsedMs) && round.elapsedMs >= 0 ? round.elapsedMs : Math.max(0, allowance - remaining);
  const seconds = `${(elapsedMs / 1000).toFixed(1)}s`;
  const skipsUsed = 5 - round.skipsRemaining;
  return { won: round.reason === 'goal', moves, elapsedMs, seconds, skipsUsed };
}

export function resultShare(round, href) {
  const summary = finishSummary(round);
  if (!summary) return null;
  const link = new URL(href);
  link.search = '';
  link.hash = '';
  const draw = replayCode(round.replayCode);
  if (draw && round.challengeId) {
    link.searchParams.set('challenge', round.challengeId);
    link.searchParams.set('draw', draw);
    const score = [summary.won ? 'w' : 'm', summary.moves, Math.round(summary.elapsedMs), summary.skipsUsed].join('.');
    if (sharedScore(score)) {
      link.searchParams.set('score', score);
      if (!summary.won) link.searchParams.set('landed', round.current);
    }
  }
  const { won, moves, seconds, skipsUsed } = summary;
  const title = 'Word Drift';
  const text = [`${title} · ${round.seed} → ${round.target}`,
    `${won ? 'WIN' : 'MISS'} · ${moves} ${moves === 1 ? 'step' : 'steps'} · ${seconds} · ${skipsUsed}/5 skips used`,
    won ? 'Can you beat my score?' : `I landed on ${round.current}. Can you land on ${round.target}?`].join('\n');
  return { ...summary, title, text, url: link.href, copyText: `${text}\n${link.href}` };
}

export async function copyScore(result, navigator = globalThis.navigator) {
  if (typeof navigator?.clipboard?.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(result.copyText);
      return 'copied';
    } catch { /* The dialog displays selectable text when copying is blocked. */ }
  }
  return 'manual';
}
