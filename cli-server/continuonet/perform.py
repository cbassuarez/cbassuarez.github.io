"""One performance. Reads {config, rate, most, wav} on stdin, writes the page's reading as JSON, and the sound to `wav`.

The player is the page's. The mixing follows audio.js: the same recorded keys, tuning, damping and releases, in one channel.
"""
import json, os, sys, wave
from pathlib import Path

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')
try:                                        # If memory runs out, lose this performance and keep the server.
    Path('/proc/self/oom_score_adj').write_text('1000')
except OSError:
    pass
import numpy as np

HOME, RATE = Path(__file__).resolve().parent, 44100
job = json.load(sys.stdin)


def realize():
    """Run the player in a process of its own, so that its memory is free again before the mixing."""
    out, into = os.pipe()
    if not (child := os.fork()):
        os.close(out)
        os.chdir(HOME / 'player')
        sys.path.insert(0, str(HOME / 'player'))
        import bridge
        with os.fdopen(into, 'w') as f:
            f.write(bridge.realize(json.dumps(job['config'])))
        os._exit(0)
    os.close(into)
    with os.fdopen(out) as f:
        answer = f.read()
    os.waitpid(child, 0)
    return json.loads(answer or '{"error": "stopped"}')


reading = realize()
if reading.get('error'):
    print(json.dumps(reading))
    sys.exit()

organ, most = job['config']['instrument'] == 'organ', job['most']
instrument = json.loads((HOME / 'instrument.json').read_text())
length = min(reading['length'], most)
reading['cut'] = reading['length'] > most
mix = np.zeros(round((length + 2.5) * RATE), 'f4')
db = lambda v: 10 ** (v / 20)
between = lambda m, a, b: a + (b - a) * min(1, max(0, (m - 42) / 32))
kept = {}


def key(name):
    if name not in kept:
        kept[name] = np.load(HOME / 'keys' / (name + '.npy'), mmap_mode='r')
    return kept[name]


def put(sound, at):
    i = round(at * RATE)
    n = min(len(sound), len(mix) - i)
    if n > 0:
        mix[i:i + n] += sound[:n]


def read(name, where):
    """The recording at fractional positions, silent past its end."""
    x = key(name)
    where = where[where < len(x) - 1]
    if not len(where):
        return np.zeros(0, 'f4')
    first = int(where[0])
    near = np.asarray(x[first:int(where[-1]) + 2], 'f4') / 32768
    i = where.astype(int)
    f = (where - i).astype('f4')
    return near[i - first] * (1 - f) + near[i - first + 1] * f


def pluck(name, rate, gain, on, off=None, tau=0.):
    n = round((off - on + .35) * RATE) if off is not None else len(key(name)) + RATE
    sound = gain * read(name, np.arange(n) * rate)
    if off is not None:
        after = np.arange(len(sound)) / RATE - (off - on)
        sound *= np.exp(-np.maximum(0, after) / tau).astype('f4')
    put(sound, on)


def pipe(name, rate, gain, on, off):
    """Hold a pipe on its loop, then cross into the recorded release."""
    p, x = instrument['pipes'][name], key(name)
    a, b = (t * RATE for t in p['loop'])
    n = round((off - on) * RATE)
    where = np.arange(n) * rate
    where = np.where(where > b, a + (where - a) % (b - a), where)
    i = np.minimum(where.astype(int), len(x) - 2)
    f = (where - i).astype('f4')
    fade = max(1, min(round(.05 * RATE), n // 2))
    curve = np.linspace(0, np.pi, fade, dtype='f4')
    held = gain * ((x[i] / 32768).astype('f4') * (1 - f) + (x[i + 1] / 32768).astype('f4') * f)
    held[-fade:] *= .5 + .5 * np.cos(curve)
    put(held, on)
    tail = gain * read(name, p['edge'] * RATE - fade * rate + np.arange(round(.8 * RATE)) * rate)
    if len(tail) > fade:
        tail[:fade] *= .5 - .5 * np.cos(curve)
        put(tail, off - fade / RATE)


for m, on, off, octave in reading['notes']:
    if on >= length:
        continue
    k = instrument['keys'][str(m)]
    off = min(off, length)
    if organ:
        for rank in ['organ8'] + ['organ4'] * bool(octave):
            name, rate, gain = k[rank]
            pipe(name, rate, db(gain), on, off)
        continue
    name, rate, gain = k['harpsichord']
    pluck(name, rate, db(gain), on, off, between(m, .052, .026))
    if octave:
        pluck(name, rate * k['octave'], .38 * db(gain), on + .0017, off, between(m, .026, .013))
    name, rate, gain = k['release']
    pluck(name, rate, .36 * db(gain), off)

# The room, a block at a time so that a long piece takes no more memory than a short one.
room = np.load(HOME / ('organ.npy' if organ else 'harpsichord.npy'))
block, size = 1 << 17, 1 << 18
spectrum = np.fft.rfft(room, size)
wet = np.zeros(len(mix) + size, 'f4')
for i in range(0, len(mix), block):
    wet[i:i + size] += np.fft.irfft(np.fft.rfft(mix[i:i + block], size) * spectrum, size).astype('f4')
del mix
wet = wet[:round((length + 2.5) * RATE)]
tail = round(1.2 * RATE)
wet[-tail:] *= np.linspace(1, 0, tail, dtype='f4')
if job['rate'] == RATE // 2:                # A halfband filter, then every other sample.
    n = np.arange(-31, 32)
    wet = np.convolve(wet, (np.sinc(n * .46) * .46 * np.hanning(65)[1:-1]).astype('f4'), 'same')[::2]
wet *= (.5 if organ else .84) / max(1e-6, float(np.abs(wet).max()))
with wave.open(job['wav'], 'wb') as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(job['rate'])
    w.writeframes((wet * 32767).astype('<i2').tobytes())
print(json.dumps(reading))
