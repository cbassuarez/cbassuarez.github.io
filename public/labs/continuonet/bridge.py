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


def thin(c, amount, light):
    """Bass slots left without added ornaments. The player's own `omit` option does the rest.

    Each slot keeps one draw per seed, so a lower amount only ever takes ornaments away.
    `light` holds the slots, counted through the text and then the finish, whose figures are passing or optional.
    """
    each = len(figures.read(c['text'], c['key'])['slots'])
    slots = body = each * c['passes']
    if c.get('finish'):
        slots += len(figures.read(c['finish'], c['key'])['slots'])
    draw = np.random.default_rng([c['seed'], 5]).random(slots)
    return [i for i, u in enumerate(draw)
            if u >= amount or (i % each if i < body else each + i - body) in light]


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


def realize(config):
    c = json.loads(config)
    school, florid = c.pop('school', 'couperin'), c.pop('florid', 1)
    count = len(c['text'].replace('|', ' ').split())
    seed, silent = c['seed'], set(c.pop('silent', []))
    hands, light = c.pop('hands', []), set(c.pop('light', []))
    flags = readable(c['text'] + ' ' + (c.get('finish') or ''), c['key'])
    if not all(flags):
        return json.dumps(dict(error='ValueError: unknown figure', note=flags.index(False)))
    for attempt in range(c.pop('tries', 1)):
        c['seed'] = seed + attempt
        try:
            hand = {'school': school}
            if florid < 1 or light:
                hand['omit'] = thin(c, florid, light)
            p = reader.chains(**c, rh_options=hand)
            break
        except (ValueError, AssertionError, IndexError, KeyError, RuntimeError) as ex:
            failed = dict(error=type(ex).__name__ + ': ' + str(ex)[:300], note=culprit(ex, count))
        except Exception as ex:            # voice15.Blocked and its kin derive from Exception
            failed = dict(error=type(ex).__name__ + ': ' + str(ex)[:300], note=None)
    else:
        return json.dumps(failed)
    sec = record.clock(p)[1]
    at = lambda q: sec(round(q * 960) / 960)
    bass, length = [at(b[1]) for b in p['bass']], at(p['length'])
    notes = [[n['m'], at(n['on']), at(n['end']), int(u)] for n, u in zip(p['actions'], acoustics11.registered(p))]
    if hands:
        notes = bare(notes, [n['hand'] == 'R' for n in p['actions']], bass, bass[1:] + [length], hands, count, bool(c.get('finish')))
    if silent:
        notes = silence(notes, bass, length, silent, count, bool(c.get('finish')))
    return json.dumps(dict(
        seed=c['seed'], length=length, bass=bass, notes=notes,
        plucks=sum(n['hand'] == 'R' for n in p['actions']),
        sha256=hashlib.sha256(assess10.encode(p)).hexdigest()))
