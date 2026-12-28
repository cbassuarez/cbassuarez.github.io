"""Choose a prepared organ manual at a verified lift. Never edit a key contact."""
import keyaudit
from r106 import form106

# cadence11._register requires a 68 ms right-hand lift. A saved take can round
# the release up and the next onset down by 2.5 ms each.
LIFT = .068 + .005
SECOND = 960 * 1_000_000


def _right(notes, hand, origin):
    """Match every scheduled attack and release to the committed physical witness."""
    physical = hand['physical']
    clock = keyaudit.clock(physical['tempo'])
    first = hand['starts'][-1]
    rows = [x for x in physical['rows'] if x['tick'] >= first]
    if len(rows) != len(notes):
        return []
    start = clock(first)
    right = []
    for n, r in zip(sorted(notes, key=lambda x: (x[0], x[1])),
                    sorted(rows, key=lambda x: (x['pitch'], x['tick'])), strict=True):
        key, on, off, _ = n
        if (r['pitch'] != key or not 35 <= key <= 85 or
                abs((clock(r['tick'])-start)/SECOND - (on-origin)) > 1e-7 or
                abs((clock(r['end'])-start)/SECOND - (off-origin)) > 1e-7):
            return []
        if r['track'] == 2 and r['hand'] == 'R':
            right.append(n)
        elif r['hand'] != 'L' or r['track'] not in (0, 1):
            return []
    return sorted(right, key=lambda n: n[1])


def _phrases(right, origin, closed):
    """Allow one complete group between two lifts, or a terminal group after a lift."""
    stop = origin
    phrase = []
    entry = None
    for note in right:
        gap = note[1] - stop
        if gap >= LIFT:
            if phrase:
                yield phrase, entry, gap
            phrase = []
            entry = gap
        if entry is not None:
            phrase.append(note)
        stop = max(stop, note[2])
    # An open transport cut can be followed immediately by any right-hand
    # shape. Stay on the original manual at such a cut.
    if phrase and closed:
        yield phrase, entry, None


def register(notes, join, prior, origin, protected=False):
    """Set only upper-rank bits in this strain's issued rows, after R106 verifies them."""
    hand = join['after']['body']
    if hand['instrument'] != 'organ' or not prior:
        return None
    past = form106.validate(prior['body']).get('past')
    if not past:
        return None
    # Editorial response to the last sounding of this very strain. Respect a
    # conspicuous division (1/8 of the span) or an active bass
    # by leaving its answer in the player's own registration.
    _, rolled, divided, treble, moving_bass = past[-1]
    report = dict(previous=past[-1], added=0)
    if protected or any(n[3] for n in notes):
        return dict(report, reason='written direction or existing rank')
    if not treble or max(rolled, divided) >= 125 or moving_bass:
        return dict(report, reason='previous register or motion')
    # Favor sustained, lower-lying answers. A busy chain of short attacks
    # alone cannot qualify. Keep a phrase together even across a tied chord.
    best = None
    for phrase, entry, exit_gap in _phrases(_right(notes, hand, origin), origin, hand['closed']):
        length = max(n[2] for n in phrase) - phrase[0][1]
        if length < 1.25 or len({n[0] for n in phrase}) < 3:
            continue
        held = sum(max(0., off-on-.28) for _,on,off,_ in phrase)
        if held < .6:
            continue
        center = sum(m*(off-on) for m,on,off,_ in phrase) / sum(off-on for _,on,off,_ in phrase)
        # A high previous treble needs a lower answer by at least a fourth.
        if treble > 72 and center > treble - 5:
            continue
        value = held * 2**(-max(0., center-treble)/12)
        if best is None or value > best[0]:
            best = value, phrase, entry, exit_gap
    if best is None:
        return dict(report, reason='no free phrase')
    _, phrase, entry, exit_gap = best
    for note in phrase:
        note[3] = 1
    return dict(report, added=len(phrase), start=round(phrase[0][1]-origin, 6),
                stop=round(max(n[2] for n in phrase)-origin, 6), entry_ms=round(entry*1000, 3),
                exit_ms=round(exit_gap*1000, 3) if exit_gap is not None else None)
