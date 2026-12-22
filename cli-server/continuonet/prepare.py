"""Lay out ContinuoNet for the SSH server: the page's player, its recorded keys as raw samples, and its rooms.

    python prepare.py ../../public/labs/continuonet /opt/continuonet

Needs ffmpeg and NumPy. The Dockerfile runs it while the image is built.
"""
import compileall, py_compile, shutil, subprocess, sys, zipfile
from pathlib import Path
import numpy as np

RATE = 44100
page, out = Path(sys.argv[1]), Path(sys.argv[2])


def decode(path, channels):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 's16le', '-ac', str(channels), '-ar', str(RATE), '-'],
                         check=True, capture_output=True).stdout
    return np.frombuffer(raw, '<i2')


shutil.rmtree(out, ignore_errors=True)
(out / 'keys').mkdir(parents=True)
with zipfile.ZipFile(page / 'player.zip') as z:
    z.extractall(out / 'player')
shutil.copy(page / 'bridge.py', out / 'player')
shutil.copy(page / 'instrument.json', out)
shutil.copy(Path(__file__).with_name('perform.py'), out)
for sample in sorted((page / 'samples').glob('*.mp3')):
    np.save(out / 'keys' / sample.stem, decode(sample, 1))

# audio.js puts the harpsichord in a recorded room and both instruments in a hall made of dying noise. In one
# channel, each is a single impulse response. The hall is scaled as a browser scales a convolver.
rng, t = np.random.default_rng(1), np.arange(2 * RATE) / RATE
noise, low, h = rng.uniform(-1, 1, len(t)), 0., np.empty(len(t))
opening = .75 * np.exp(-2.2 * t) + .06
for i, (x, o) in enumerate(zip(noise, opening)):
    low += o * (x - low)
    h[i] = low
h *= np.minimum(1, t / .012) * np.exp(-3.8 * t) * np.minimum(1, (t[-1] - t) / .1)
h *= .00125 / np.sqrt(np.mean(h ** 2))
hall = np.zeros(len(h) + round(.022 * RATE))
hall[0], hall[-len(h):] = 1, .3 * h
room = decode(page / 'samples' / 'room.flac', 2).reshape(-1, 2).mean(1) / 32768
room[0] += 1
np.save(out / 'organ', hall.astype('f4'))
np.save(out / 'harpsichord', np.convolve(room, hall).astype('f4'))
compileall.compile_dir(out / 'player', quiet=1, invalidation_mode=py_compile.PycInvalidationMode.UNCHECKED_HASH)
