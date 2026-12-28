"""What the page asks of the player. The player itself is untouched."""
import hashlib, json
import numpy as np
import assess10, acoustics11, figcheck, figures, reader, record


def readable(text, key):
    """One flag per bass note: can both of the player's own parsers read it?"""
    sig, _ = figures.keyinfo(key)
    out = []
    for token in text.replace('|', ' ').split():
        try:
            figures.read(token, key)
            list(figcheck.parse(token, sig))
            out.append(True)
        except ValueError:
            out.append(False)
    return out


def culprit(ex, count):
    """The bass note an exception names, if it names one."""
    a = ex.args[0] if ex.args else None
    if isinstance(a, tuple) and a[0] == 'projection missed':
        return a[1][0]['index'] % count
    return None


def bare(notes, right, bass, ends, hands, count, finish):
    """Take the chord out where the score asks for the bass alone, and double the bass for all'unisono."""
    out = list(zip(notes, right))
    for i, (a, b) in enumerate(zip(bass, ends)):
        slot = count if finish and i == len(bass) - 1 else i % count
        for note, start, stop, mode in hands:
            if note != slot:
                continue
            lo, hi = a + (b - a) * start, a + (b - a) * stop
            kept = []
            for (m, on, off, u), r in out:
                if r and lo - .01 <= on < hi - .01:
                    if off < hi + .1:
                        continue
                    on = hi                    # tied into the next chord, so it enters there
                kept.append(([m, on, min(off, lo) if r and on < lo - .01 else off, u], r))
            if mode == 'unison':
                kept += [([m + 12, max(on, lo), min(off, hi), 0], True) for (m, on, off, u), r in out
                         if not r and on < hi - .01 and off > lo + .01]
            out = kept
    return [n for n, _ in out if n[2] > n[1]]


def silence(notes, bass, length, silent, count, finish):
    """Take out what sounds during the slots that are rests in the page's score."""
    ends = bass[1:] + [length]
    for i, (a, b) in enumerate(zip(bass, ends)):
        slot = count if finish and i == len(bass) - 1 else i % count
        if slot not in silent:
            continue
        # A note held into the rest stops there, and one held out of it enters with the next chord.
        kept = []
        for m, on, off, u in notes:
            if on < a - .01:
                kept.append([m, on, min(off, a), u])
            if on >= b - .01 or off >= b + .1:
                kept.append([m, max(on, b) if on < b - .01 else on, off, u])
        notes = kept
    return [n for n in notes if n[2] > n[1]]


def _read(c, section=False):
    school, florid = c.pop('school', 'couperin'), c.pop('florid', 1)
    count = len(c['text'].replace('|', ' ').split())
    seed, silent = c['seed'], set(c.pop('silent', []))
    hands, light = c.pop('hands', []), set(c.pop('light', []))
    flags = readable(c['text'] + ' ' + (c.get('finish') or ''), c['key'])
    if not all(flags):
        return json.dumps(dict(error='ValueError: unknown figure', note=flags.index(False)))
    written_count = count
    def schedule(p):
        count = len(p['bass']) if section else written_count
        sec = record.clock(p)[1]
        at = lambda q: sec(round(q * 960) / 960)
        bass, length = [at(b[1]) for b in p['bass']], at(p['length'])
        notes = [[n['m'], at(n['on']), at(n['end']), int(u)] for n, u in zip(p['actions'], acoustics11.registered(p))]
        if hands:
            notes = bare(notes, [n['hand'] == 'R' for n in p['actions']], bass, bass[1:] + [length], hands, count, not section and bool(c.get('finish')))
        if silent:
            notes = silence(notes, bass, length, silent, count, not section and bool(c.get('finish')))
        return bass, length, notes
    for attempt in range(c.pop('tries', 1)):
        c['seed'] = seed + attempt
        try:
            project = (lambda trial: schedule(trial)[2]) if 'continuation' in c and (hands or silent) else None
            p = reader.chains(**c, school=school, florid=florid, light=sorted(light), projection=project, pickup_protected=bool(hands or silent))
            break
        except (ValueError, AssertionError, IndexError, KeyError, RuntimeError) as ex:
            failed = dict(error=type(ex).__name__ + ': ' + str(ex)[:300], note=culprit(ex, count))
        except Exception as ex:            # voice15.Blocked and its kin derive from Exception
            failed = dict(error=type(ex).__name__ + ': ' + str(ex)[:300], note=None)
    else:
        return json.dumps(failed)
    bass, length, notes = schedule(p)
    return json.dumps(dict(
        seed=c['seed'], length=length, bass=bass, notes=notes,
        **({'variation': p['round024']['variation106']} if section else {}),
        **({'join29': p['round024']['join29']} if 'join29' in p['round024'] else {}),
        plucks=sum(n['hand'] == 'R' for n in p['actions']),
        sha256=hashlib.sha256(assess10.encode(p)).hexdigest()))


# Appended to the existing worker bridge by form_patch.install. Only a verified
# realization can supply a hand, heard ornaments or a pause to another strain.
import json
import cadence9
import decisions
import organ_return
from r024.ledger24 import fingerprint
from r029.join29 import require, state_of
from r106 import form106


def _strains(c, plan):
    order, counts = plan['order'], plan['counts']
    require(''.join(order) == {'binary': 'AABB', 'rondeau': 'ABACA'}.get(plan['kind'])
            and len(order) == len(counts) and all(type(n) is int and n >= 3 for n in counts),
            'Invalid repeat order')
    words = c['text'].replace('|', ' ').split()
    require(sum(counts) == len(words), 'Incomplete repeat plan')
    strains, start = {}, 0
    for name, n in zip(order, counts):
        stop = start + n
        text = words[start:stop]
        require(text == strains.setdefault(name, text), 'Written return changed')
        yield name, start, stop
        start = stop


def _part(c, words, slots, start, stop, lead):
    # The UI indexes silence and tasto solo by bass notes, but lightness by
    # changes of figure. A lead is the next strain's first two actual events.
    where = list(range(start, stop))
    if lead:
        where.extend(i % len(words) for i in (stop, stop + 1))
    part = dict(c, passes=1, text=' '.join(words[start:stop]))
    if lead:
        part['finish'] = ' '.join(words[i] for i in where[-2:])
    part['silent'] = [j for j, i in enumerate(where) if i in c.get('silent', ())]
    part['hands'] = [[j, *mode] for j, i in enumerate(where)
                     for k, *mode in c.get('hands', ()) if i == k]
    changes = (k for i in where for k in range(slots[i], slots[i + 1]))
    part['light'] = [j for j, k in enumerate(changes) if k in c.get('light', ())]
    return part



def _pickup_sections(c, path, words):
    # A strain cut can be inside a bar. The reader recognizes an anacrusis
    # from the first written downbeat and its complementary last measure.
    meter = c['meter']
    if isinstance(meter, str):
        n, d = map(int, meter.split('/'))
        require(n > 0 and d > 0, 'Invalid time signature')
        meter = 4 * n / d
    full = figures.read(c['text'], c['key'], meter)
    phase = full['slots'][0].beat
    if not phase:
        return 0, {}

    # Retain the real downbeats in each strain. Never pass a repeat
    # boundary as a barline or count a barline as a preview attack.
    boundaries = set()
    index = 0
    for token in c['text'].replace('|', ' | ').split():
        if token == '|':
            boundaries.add(index)
        else:
            index += 1
    texts = {}
    for _, a, b in path:
        if a in texts:
            continue
        text = ' '.join(('| ' if i in boundaries else '') + words[i] for i in range(a, b))
        section = figures.read(text, c['key'], meter)
        require(section['slots'][0].beat == phase, 'Strain loses the pickup')
        texts[a] = text
    return phase, texts


def _terminal_identity(c, words, text=None):
    # An Italian close may supply a major third only at the last tonic. R106
    # identifies the *effective* harmony. Use its own written-score planner
    # to address the same literal strain under this final inflection.
    m = c['meter']
    sig = [int(x) for x in m.split('/')] if isinstance(m, str) else [m, 4]
    bar = sig[0] * 4 / sig[1]
    src, slots, events, _, _ = decisions.written(text or ' '.join(words), c['key'], bar, None, 1, None)
    cadence9.plan(slots, events, src, bar, c.get('closing', 'key'))
    score = dict(time_signature=sig, bass=src['events'], structure=[vars(s) for s in slots])
    return form106.identity(score, 0, len(words), form106.words(score))


def _remember(after, archive, label, next_label, score, terminal=None, *, recall):
    # Keep the immediate predecessor for hand, voice and pulse. Only R106's
    # *statement* history is addressed by strain. Save it before changing focus.
    body = state_of(after)
    archive[label] = body['form106']
    outgoing = dict(body)
    outgoing.pop('form106')
    if next_label in archive:
        previous = archive[next_label]
        outgoing['form106'] = dict(previous, score=terminal) if terminal else previous

    start = body['starts'][-1]
    hand = body['physical']
    ticks = hand['cut'] - start
    keys = sorted([r['tick'] - start, r['pitch']] for r in hand['rows']
                  if r['track'] == 2 and start <= r['tick'] < hand['cut'])
    recall[label] = dict(ticks=ticks, keys=keys)
    outgoing['strains'] = dict(score=score, heard=dict(archive),
                               focus=next_label, recall=dict(recall))
    return dict(body=outgoing, digest=fingerprint(outgoing))


def _form(c):
    plan = c.pop('form')
    passes = c['passes']
    require(type(passes) is int and 1 <= passes <= 8, 'Invalid pass count')
    path = list(_strains(c, plan)) * passes
    words = c['text'].replace('|', ' ').split()
    slots = [0]
    for token in words:
        slots.append(slots[-1] + 1 + token.count('-'))
    previous = c.pop('continuation', {}) or {}
    after = previous.get('after')
    before = after and after['digest']
    keep = previous.get('keep')
    lead = c.pop('finish', '').split()
    require((keep is None and not lead) or (keep == len(words) * passes and lead == words[:2]),
            'Invalid outer repeat boundary')
    score = fingerprint([plan, c['text'], c['key'], c['meter']])
    phase, sections = _pickup_sections(c, path, words)
    archive, recall = {}, {}
    if after:
        stored = state_of(after).get('strains', {})
        require(stored.get('score') == score, 'Continuation belongs to another form')
        archive = dict(stored['heard'])
        require(stored.get('focus') == path[0][0] and type(stored.get('recall')) is dict
                and set(stored['recall']) == set(archive), 'Incomplete named contacts')
        recall = dict(stored['recall'])
        require(set(archive) == set(plan['order']) and after['body']['form106'] == archive[path[0][0]],
                'Incomplete return history')
        for log in archive.values():
            form106.validate({'form106': log})

    bass, notes, trace = [], [], []
    elapsed = 0
    for j, (name, start, stop) in enumerate(path):
        more = j + 1 < len(path) or keep is not None
        part = _part(c, words, slots, start, stop, more)
        if phase:
            part['text'] = sections[start]
        part['seed'] = (c['seed'] - 1 + 7919 * j) % 999999 + 1
        cut = stop - start if more else None
        part['continuation'] = dict(after=after, keep=cut)
        protected = bool(part.get('hands') or part.get('silent'))
        r = json.loads(_read(part, section=True))
        if 'error' in r:
            if isinstance(r.get('note'), int):
                r['note'] += start
            r['error'] = 'Strain ' + name + ': ' + r['error']
            return r
        join = r['join29']
        require(join['before'] == (after and after['digest']) and join['keep'] == cut and
                join['after']['body']['closed'] == (not more), 'Incorrect hand at repeat')
        after = join['after']
        if more:
            following, a, b = path[(j + 1) % len(path)]
            final = j + 2 == len(path) and keep is None
            terminal = _terminal_identity(c, words[a:b], sections.get(a)) if final else None
            after = _remember(after, archive, name, following, score, terminal, recall=recall)
        # Exactly the same cut and 10 ms attack margin as R029 and Performance.add.
        # The outer transport owns any gap *before* this complete request.
        if j:
            elapsed += join['pause_ms'] / 1000
        limit = r['bass'][cut] if more else r['length']
        observed, = r['variation']
        require(observed['first'] == 0 and observed['stop'] == stop - start,
                'Preview entered strain history')
        trace.append(dict(label=name, first=len(bass), stop=len(bass) + stop - start,
                          seed=r['seed'], previous=observed['previous'], played=observed['played'],
                          pause_ms=join['pause_ms'], midiSHA256=r['sha256']))
        if phase:
            trace[-1]['phase'] = phase
        issued = len(notes)
        bass.extend(elapsed + t for t in r['bass'][:cut])
        notes.extend([m, elapsed + on, elapsed + min(off, limit), u]
                     for m, on, off, u in r['notes'] if not more or on < limit - .01)
        require(len(notes) - issued == join['notes'], 'Schedule differs from the verified hand')
        if c['instrument'] == 'organ':
            trace[-1]['organ'] = organ_return.register(
                notes[issued:], join, part['continuation']['after'], elapsed, protected=protected)
        elapsed += limit

    if keep is not None:
        bass.append(elapsed)  # outer Performance.add consults this cut, then discards it
    return dict(seed=c['seed'], notes=notes, bass=bass, length=elapsed,
                sha256=fingerprint([notes, bass, elapsed]),
                trace=dict(kind=plan['kind'], sections=trace),
                join29=dict(before=before,
                            after=after, pause_ms=trace[0]['pause_ms'], keep=keep))


def realize(config):
    c = json.loads(config)
    if 'form' not in c:
        return _read(c)
    try:
        return json.dumps(_form(c))
    except (ValueError, KeyError, TypeError, IndexError) as exc:
        return json.dumps(dict(error='Form: ' + str(exc)[:300]))
