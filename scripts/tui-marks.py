#!/usr/bin/env python3
"""Make the portfolio TUI's marks: each project's own logo, ASCII-dithered.

Nothing here is drawn by hand. Each mark starts from a file in that project's
own repo (copied into scripts/marks/src, with its original path and sha256
below), is reduced to a tone image by a recorded rule, dithered with its own
algorithm at 2×4 dots per character cell, and each cell is drawn with the
character from its own set whose shape is nearest those dots.

  python3 scripts/tui-marks.py            # write cli-server/marks/<name>.json
  python3 scripts/tui-marks.py --check    # fail if a source or an output changed
  python3 scripts/tui-marks.py --report   # tone fidelity per mark and size
Needs Pillow and numpy. Glyph shapes come from SF Mono (macOS Terminal's font).
"""
import hashlib, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "marks", "src")
OUT = os.path.join(HERE, "..", "cli-server", "marks")
SIZES = (3, 4, 5, 6)  # rows; the TUI picks one to suit the terminal
# Densities: the TUI shows a mark faint (a ghost) until it's chosen, then
# develops it through these, ending at the full mark (1.0).
LEVELS = (0.22, 0.34, 0.46, 0.58, 0.70, 0.82, 0.92, 1.0)

# name: source in SRC, its origin, sha256 prefix of that file, crop, tone rule, dither, characters
MARKS = {
    "nus":    ("Newsreader-Italic.ttf", "nus/assets/fonts/Newsreader-Italic.ttf: \"nus\", weight 500, as nus-promo/src/design/Wordmark.tsx sets it", "796668611f80",
               None, "alpha", "floyd-steinberg", " .,'`/\\|()_#"),
    "tenney": ("tenney-wordmark.png", "tenney-web/public/assets/wordmark.png (icon cut from the lockup)", "43f6a3372fdb",
               (209, 0, 1032, 1200), "saturated", "bayer", " .:oO0@"),
    "dmosh":  ("dmosh-favicon.png", "dmosh/public/favicon.svg (rasterized at 1024 px)", "527af8cca45a",
               None, "value", "atkinson", " _-=~#"),
    "vpp":    ("vpp-mark.png", "viable-prompt-protocol/website/docs/public/canvas/vpp-mark.svg (rasterized)", "03a08a6ce306",
               None, "alpha", "jarvis", " .:!|I"),
    "dex":    ("dex-wordmark.png", "dexdsl.github.io/docs/static/…/dex_web_wordmark_black_transparent_72dpi.png", "c6598e2acd84",
               None, "gloss", "halftone", " .xX%"),
}

def tone(img, rule):
    """0 = empty, 1 = full ink, from the source's own pixels."""
    a = np.asarray(img.convert("RGBA")).astype(float) / 255
    rgb, al = a[..., :3], a[..., 3]
    lum = rgb @ [0.2126, 0.7152, 0.0722]
    sat = rgb.max(-1) - rgb.min(-1)
    return {
        "alpha": al,
        "dark": al * (1 - lum),                         # dark strokes on a transparent ground
        "saturated": al * np.clip(sat * 1.6, 0, 1),     # only the coloured parts
        "bright": al * lum,                             # light parts on a dark tile
        "gloss": al * (1 - 0.55 * lum),                 # glossy black: highlights read lighter
        "value": al * rgb.max(-1),                      # every coloured part, the dark tile empty
    }[rule]

def trim(t):
    ys, xs = np.where(t > 0.15)
    return t[ys.min():ys.max() + 1, xs.min():xs.max() + 1]

BAYER4 = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]) / 16 + 1 / 32
HALFTONE4 = np.array([[12, 5, 6, 13], [4, 0, 1, 7], [11, 3, 2, 8], [15, 10, 9, 14]]) / 16 + 1 / 32
KERNELS = {  # (dy, dx, weight) behind the current pixel; weights over their divisor
    "floyd-steinberg": ([(0, 1, 7), (1, -1, 3), (1, 0, 5), (1, 1, 1)], 16),
    "atkinson": ([(0, 1, 1), (0, 2, 1), (1, -1, 1), (1, 0, 1), (1, 1, 1), (2, 0, 1)], 8),
    "jarvis": ([(0, 1, 7), (0, 2, 5), (1, -2, 3), (1, -1, 5), (1, 0, 7), (1, 1, 5), (1, 2, 3),
                (2, -2, 1), (2, -1, 3), (2, 0, 5), (2, 1, 3), (2, 2, 1)], 48),
}

def dither(t, method):
    if method in ("bayer", "halftone"):
        m = BAYER4 if method == "bayer" else HALFTONE4
        h, w = t.shape
        return t > np.tile(m, (h // 4 + 1, w // 4 + 1))[:h, :w]
    kernel, div = KERNELS[method]
    t = t.copy(); h, w = t.shape; out = np.zeros_like(t, bool)
    for y in range(h):
        for x in range(w):
            out[y, x] = t[y, x] >= 0.5
            err = t[y, x] - out[y, x]
            for dy, dx, k in kernel:
                if 0 <= y + dy < h and 0 <= x + dx < w:
                    t[y + dy, x + dx] += err * k / div
    return out

FONT = "/System/Applications/Utilities/Terminal.app/Contents/Resources/Fonts/SF-Mono-Regular.otf"
_glyphs = {}
def glyph_dots(ch):
    """A character's shape as 2×4 dots: which eighths of the cell it inks."""
    if ch not in _glyphs:
        f = ImageFont.truetype(FONT, 40)
        cell = Image.new("L", (24, 48)); ImageDraw.Draw(cell).text((0, 2), ch, font=f, fill=255)
        cov = np.asarray(cell.resize((2, 4), Image.BOX)).astype(float) / 255
        _glyphs[ch] = (cov > 0.12, cov)
    return _glyphs[ch]

def render(name, rows, level=1.0):
    src, origin, sha, crop, rule, method, chars = MARKS[name]
    if src.endswith(".ttf"):  # a wordmark set in its own typeface
        font = ImageFont.truetype(os.path.join(SRC, src), 400)
        font.set_variation_by_axes([500, 72])  # wght 500; opsz at its display maximum
        img = Image.new("RGBA", (1200, 640), (0, 0, 0, 0))
        ImageDraw.Draw(img).text((40, 40), name, font=font, fill=(0, 0, 0, 255))
    else:
        img = Image.open(os.path.join(SRC, src))
    if crop:
        img = img.crop(crop)
    t = trim(tone(img, rule))
    cols = max(1, round(2 * rows * t.shape[1] / t.shape[0]))
    small = np.asarray(Image.fromarray((t * 255).astype(np.uint8)).resize((cols * 2, rows * 4), Image.BOX)).astype(float) / 255
    dots = dither(small * level, method)
    lines = []
    for r in range(rows):
        line = ""
        for c in range(cols):
            want = dots[4 * r:4 * r + 4, 2 * c:2 * c + 2]
            best = min(chars, key=lambda ch: (np.sum(glyph_dots(ch)[0] != want), abs(glyph_dots(ch)[1].mean() - want.mean())))
            line += best
        lines.append(line.rstrip())
    return lines, small

def fidelity(lines, small):
    """Correlation between each cell's ink in the drawn characters and in the source."""
    rows, cols = small.shape[0] // 4, small.shape[1] // 2
    drawn = np.zeros((rows, cols)); want = small.reshape(rows, 4, cols, 2).mean(axis=(1, 3))
    for r, l in enumerate(lines):
        for c, ch in enumerate(l.ljust(cols)):
            drawn[r, c] = glyph_dots(ch)[1].mean()
    return float(np.corrcoef(drawn.ravel(), want.ravel())[0, 1])

def main(args):
    import json
    problems = []
    for name, (src, origin, sha, *_rest) in MARKS.items():
        digest = hashlib.sha256(open(os.path.join(SRC, src), "rb").read()).hexdigest()
        if not digest.startswith(sha):
            problems.append(f"{name}: {src} changed (sha256 {digest[:12]}, recorded {sha})")
        out_data = {"levels": list(LEVELS), "sizes": {}}
        for rows in SIZES:
            frames = []
            for level in LEVELS:
                lines, small = render(name, rows, level)
                frames.append(lines)
            out_data["sizes"][str(rows)] = frames
            if "--report" in args:
                lines, small = render(name, rows)
                print(f"{name:7} {rows} rows × {max(map(len, lines)):>2} cols  tone r {fidelity(lines, small):.3f}")
        text = json.dumps(out_data, ensure_ascii=True, separators=(",", ":")) + "\n"
        out = os.path.join(OUT, f"{name}.json")
        if "--check" in args:
            if not os.path.exists(out) or open(out, encoding="utf-8").read() != text:
                problems.append(f"{name}: output differs from the committed file")
        elif "--report" not in args:
            os.makedirs(OUT, exist_ok=True)
            open(out, "w", encoding="utf-8").write(text)
    if problems:
        sys.exit("\n".join(problems))


if __name__ == "__main__":
    main(sys.argv[1:])
