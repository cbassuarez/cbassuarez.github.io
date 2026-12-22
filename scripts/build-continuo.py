"""Build public/labs/continuonet's player archive, instrument and glyph outlines.

    uv run --with fonttools --with numpy python scripts/build-continuo.py \
        --continuo ../continuo --bank ../continuo/local/pretrain/round-009/audio-player/instrument/cache \
        --bravura /path/to/Bravura.otf

The player comes unmodified from a pinned commit. Tuning, gain and room come from
its own renderer. Needs ffmpeg.
"""
import argparse, io, json, subprocess, sys, tarfile, tempfile, zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

COMMIT = 'b91624a'
OUT = Path(__file__).resolve().parent.parent / 'public/labs/continuonet'
EXTRA = {'player/instrument/samples.json', 'player/instrument/render.py', 'player/results/pitch.json',
         'player/legacy/score.py', 'player/studies/repeats/tavern/context9.npz', 'player/studies/repeats/tavern/LICENSE',
         'player/studies/repeats/tavern/README.md', 'player/SOURCES.md', 'player/ACoRD-LICENSE.txt',
         'player/PERIOD-CREDITS.json', 'player/BAR-CREDITS.json'}
GLYPHS = dict(gClef=0xE050, fClef=0xE062, whole=0xE0A2, half=0xE0A3, black=0xE0A4, b=0xE260, n=0xE261, sharp=0xE262,
              flag8u=0xE240, flag8d=0xE241, flag16u=0xE242, flag16d=0xE243, dot=0xE1E7,
              **{f't{i}': 0xE080 + i for i in range(10)},
              f2=0xEA52, f3=0xEA54, f4=0xEA55, f5=0xEA57, f6=0xEA5B, f7=0xEA5D, f8=0xEA60, f9=0xEA61,
              fb=0xEA64, fn=0xEA65, fsharp=0xEA66,
              f0=0xEA50, f1=0xEA51, fbb=0xEA63, fx=0xEA67, fparenL=0xEA6A, fparenR=0xEA6B, fplus=0xEA6C,
              rwhole=0xE4E3, rhalf=0xE4E4, rblack=0xE4E5, r8=0xE4E6, r16=0xE4E7,
              # The same signs in white mensural notation, for the historical staff.
              mC=0xE915, mCut=0xE918, m1=0xE926, m2=0xE927, m3=0xE928, m4=0xE929, m6=0xEE91, m8=0xEE93,
              mlonga=0xE95D, mbreve=0xE95E, mwhole=0xE962, mhalf=0xE93C, mblack=0xE93D,
              mUp=0xE93E, mDown=0xE93F, mUp8=0xE949, mDown8=0xE94A, mUp16=0xE94B, mDown16=0xE94C,
              mb=0xE9E0, mn=0xE9E2, msharp=0xE9E3, custos=0xEA02,
              mrlonga=0xE9F2, mrbreve=0xE9F3, mrwhole=0xE9F4, mrhalf=0xE9F5, mrblack=0xE9F6, mr8=0xE9F7, mr16=0xE9F8)


def wanted(name):
    p = Path(name)
    return name in EXTRA or p.parent == Path('player') and p.suffix == '.py' or p.parent == Path('player/models')


def player(raw):
    with zipfile.ZipFile(OUT / 'player.zip', 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name in sorted(n for n in raw if wanted(n)):
            info = zipfile.ZipInfo(name.removeprefix('player/'), (1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, raw[name])


def glyphs(path):
    from fontTools.ttLib import TTFont
    from fontTools.pens.svgPathPen import SVGPathPen
    from fontTools.pens.transformPen import TransformPen
    from fontTools.pens.boundsPen import BoundsPen
    font = TTFont(path); cmap = font.getBestCmap(); gs = font.getGlyphSet()
    k = 4 / font['head'].unitsPerEm                       # SMuFL: one em is four staff spaces
    out = {}
    for name, code in GLYPHS.items():
        g = gs[cmap[code]]
        pen = SVGPathPen(gs, ntos=lambda v: f'{v:.3f}'.rstrip('0').rstrip('.'))
        g.draw(TransformPen(pen, (k, 0, 0, -k, 0, 0)))
        box = BoundsPen(gs); g.draw(box)
        out[name] = dict(d=pen.getCommands(), w=round(g.width * k, 3), box=[round(v * k, 3) for v in box.bounds])
    (OUT / 'glyphs.js').write_text(
        '// Glyph outlines from Bravura, Copyright Steinberg Media Technologies GmbH, SIL Open Font License 1.1.\n'
        '// https://github.com/steinbergmedia/bravura. Units are staff spaces, y down.\n'
        'export default ' + json.dumps(out, separators=(',', ':')) + ';\n')


def organ(r, keys):
    """One file per pipe: its speech with a seamless loop, a gap, then its recorded release."""
    import numpy as np
    S = r.SR; f = r.frames

    def near(ref, x, center, radius):
        seg = x[center - radius:center + radius + len(ref)]
        dot = sum(np.correlate(seg[:, c], ref[:, c], 'valid') for c in (0, 1))
        e = np.r_[0, np.cumsum((seg.astype(float) ** 2).sum(axis=1))]
        corr = dot / np.sqrt((e[len(ref):] - e[:-len(ref)]) * np.sum(ref ** 2) + 1e-24)
        return center - radius + int(corr.argmax()), float(corr.max())

    def pipe(job):
        rank, m = job
        x = r.sample(rank, m); step = f(.01)
        energy = (x[:len(x) // step * step].reshape(-1, step, 2) ** 2).mean(axis=(1, 2))
        edge = int(np.flatnonzero(energy > np.median(energy[30:120]) * .30)[-1] * step)     # as in render.organ
        b = min(edge - f(.45), f(6)); w = f(.1)
        ref = x[b - 2 * w:b - w]
        found = max((near(ref, x, at, f(.02)) for at in range(f(1.1), b - f(1.2), f(.04))), key=lambda q: q[1])
        a = found[0] + 2 * w
        mix = .5 - .5 * np.cos(np.linspace(0, np.pi, w))[:, None]
        loop = np.vstack((x[:b - 2 * w], ref * (1 - mix) + x[a - 2 * w:a - w] * mix, x[a - w:a + w]))
        tail = x[edge - f(.25):edge + f(1.6)].copy()
        tail[-f(.2):] *= np.linspace(1, 0, f(.2))[:, None]
        db = 10 * np.log10(energy[edge // step:edge // step + 40] + 1e-16)
        fall = np.polyfit(np.arange(len(db)) * .01, db, 1)[0]
        name = f'{rank}-{m}'
        args, data = r.audio(np.vstack((loop, np.zeros((f(.15), 2)), tail)))
        subprocess.run(['ffmpeg', '-v', 'error', '-y', *args, '-fflags', '+bitexact', '-c:a', 'libmp3lame', '-q:a', '5',
                        OUT / 'samples' / (name + '.mp3')], input=data, check=True)
        return name, dict(loop=[round(a / S, 5), round(b / S, 5)], edge=round((len(loop) + f(.15) + f(.25)) / S, 5),
                          tau=round(min(.4, max(.03, -8.686 / min(fall, -1e-3))), 3), match=round(found[1], 3))
    jobs = [(rank, m) for rank in ('organ8', 'organ4') for m in range(36, 85, 2)]
    with ThreadPoolExecutor(4) as ex:
        pipes = dict(ex.map(pipe, jobs))
        list(ex.map(lambda j: r.sample(*j), [(rank, m) for rank in ('organ8', 'organ4') for m in range(35, 86)]))
    for m, row in keys.items():
        for rank in ('organ8', 'organ4'):
            s = r.stats[rank + str(m)]; root = int(Path(s['sample']).stem.split('-')[1])
            row[rank] = [f'{rank}-{root}', round(r.target(m) / r.target(root), 6), round(s['gain_db'] - r.stats[rank + str(root)]['gain_db'], 2)]
    return pipes


def instrument(root, bank):
    import numpy as np
    sys.path.insert(0, str(root))
    from instrument import render as r
    import acoustics11
    r.HERE = root / 'instrument'
    (r.HERE / 'cache').symlink_to(bank.resolve())
    (OUT / 'samples').mkdir(exist_ok=True)
    files = {i['file'] for i in r.BANK if i['label'] in ('harpsichord', 'release')}

    def encode(f):
        src = (bank / f).with_suffix('.flac')
        src = src if src.exists() else bank / f
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-t', '9', '-ar', '44100', '-map_metadata', '-1',
                        '-fflags', '+bitexact', '-c:a', 'libmp3lame', '-q:a', '3', OUT / 'samples' / (Path(f).stem + '.mp3')], check=True)
    with ThreadPoolExecutor(4) as ex:
        list(ex.map(encode, sorted(files)))

    def key(m):
        row = {}
        for rank in ('harpsichord', 'release'):
            x = r.sample(rank, m); s = r.stats[rank + str(m)]
            row[rank] = [Path(s['sample']).stem, round(s['resample_rate'] / r.SR, 6), s['gain_db']]
            if rank == 'harpsichord':   # The player's own octave register: this key's pluck at twice the rate.
                row['octave'] = round(2 * 2 ** (-r.cents(x[::2], 2 * r.target(m)) / 1200), 6)
        return m, row
    with ThreadPoolExecutor(4) as ex:
        keys = dict(ex.map(key, range(35, 86)))
    pipes = organ(r, keys)
    (OUT / 'instrument.json').write_text(json.dumps(dict(commit=COMMIT, keys=keys, pipes=pipes), separators=(',', ':')) + '\n')

    # sound.room is linear: its response to an impulse, less the impulse, is the room.
    import sound
    n = r.frames(1.4); ir = np.zeros((n, 2))
    for c in (0, 1):
        x = np.zeros((n + 4410, 2)); x[0] = 1          # .74 + .26 = 1, so an equal impulse isolates each ear
        ir[:, c] = sound.room(x)[:n, c]
        ir[0, c] -= 1
    args, data = r.audio(ir)
    r.ff('-y', *args, '-c:a', 'flac', '-sample_fmt', 's16', str(OUT / 'samples/room.flac'), data=data)


if __name__ == '__main__':
    a = argparse.ArgumentParser()
    for k in ('continuo', 'bank', 'bravura'):
        a.add_argument('--' + k, type=Path, required=True)
    a = a.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    tar = subprocess.run(['git', '-C', a.continuo, 'archive', COMMIT, 'player'], check=True, stdout=subprocess.PIPE).stdout
    with tempfile.TemporaryDirectory() as tmp, tarfile.open(fileobj=io.BytesIO(tar)) as t:
        t.extractall(tmp, filter='data')
        player({m.name: t.extractfile(m).read() for m in t.getmembers() if m.isfile()})
        glyphs(a.bravura)
        instrument(Path(tmp) / 'player', a.bank)
