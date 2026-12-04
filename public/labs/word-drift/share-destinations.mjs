const formats = {
  instagram: ['png', 'mp4', 'carousel'],
  tiktok: ['mp4', 'carousel', 'png'],
  x: ['card'],
  copy: ['card'],
};

export function shareReferral(value) {
  if (typeof value !== 'string') return null;
  const [channel, format] = value.split('.');
  return Object.hasOwn(formats, channel) && formats[channel].includes(format) &&
    value === channel + '.' + format ? value : null;
}

export function postFor(draft, round, channel, format) {
  const url = new URL(draft.url);
  const via = shareReferral(channel + '.' + format);
  if (via && url.searchParams.has('draw')) url.searchParams.set('via', via);
  const steps = draft.moves === 1 ? '1 step' : draft.moves + ' steps';
  const hook = draft.won
    ? round.seed + ' → ' + round.target + ' took me ' + steps + (draft.moves === 1 ? '. Can you match it?' : '. Can you do it in fewer?')
    : 'I tried ' + round.seed + ' → ' + round.target + ' and landed on ' + round.current + '. Can you hit it at zero?';
  const text = hook + '\nWord Drift · ' + (draft.won ? '' : steps + ' · ') + draft.seconds + ' · ' + draft.skipsUsed + '/5 skips used';
  return { text, url: url.href, copyText: text + '\n' + url.href };
}

export function xComposer(post) {
  const url = new URL('https://x.com/intent/tweet');
  url.searchParams.set('text', post.text);
  url.searchParams.set('url', post.url);
  return url.href;
}

export function normalizeMoment(value) {
  const isWord = s => typeof s === 'string' && /^[A-Z]+(?:['’-][A-Z]+)*$/u.test(s) && s.length <= 40;
  if (!value || !isWord(value.current) || !Array.isArray(value.offers) || value.offers.length !== 2 ||
      !value.offers.every(isWord) || value.offers[0] === value.offers[1] || !value.offers.includes(value.chosen) ||
      !['nudge', 'auto'].includes(value.kind) || !Number.isSafeInteger(value.decisionMs) || value.decisionMs < 0) return null;
  return { current: value.current, offers: [...value.offers], chosen: value.chosen, kind: value.kind, decisionMs: value.decisionMs };
}

export function mediaRequest(round, draft, format) {
  return { sessionId: round.sessionId, challengeId: round.challengeId,
    score: [draft.won ? 'w' : 'm', draft.moves, Math.round(draft.elapsedMs), draft.skipsUsed].join('.'),
    landed: round.current, goalAtBuzzer: round.goalAtBuzzer, shareMoment: normalizeMoment(round.shareMoment), format };
}
