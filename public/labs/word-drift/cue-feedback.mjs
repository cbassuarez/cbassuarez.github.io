/** Visual consequences of authoritative snapshots; never changes round state. */
export function cueTransition(previous, next, { action = null, chosen = null } = {}) {
  if (!previous || previous.sessionId !== next.sessionId || next.revision <= previous.revision) return null;
  const changed = [0, 1].filter(index => next.offers[index] && previous.offers[index]?.word !== next.offers[index].word);
  const moved = previous.current !== next.current || next.history.length > previous.history.length || (typeof next.moves === 'number' && typeof previous.moves === 'number' && next.moves > previous.moves);
  if (next.lastMove === 'auto' && moved) return { kind: 'auto', changed, word: next.current };
  if (action === 'nudge' && chosen && next.lastMove === 'nudge' && next.current === chosen.word) return { kind: 'manual', changed, word: next.current };
  if (action === 'skip' && !moved && changed.length) return { kind: 'skip', changed };
  return null;
}

export function manualBonusCue(event, round) {
  if (event.kind !== 'manual' || round.done || !(round.lastBonusMs > 0)) return null;
  const seconds = round.lastBonusMs / 1000;
  return {
    badge: `+${seconds}s`,
    announcement: `Added ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`,
  };
}
