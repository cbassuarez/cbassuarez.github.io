package main

// Images in the terminal: half-block cells (▀, foreground = upper pixel,
// background = lower pixel) in the xterm 256-colour palette, which every
// common terminal draws, macOS Terminal included. Only images on
// cbassuarez.com are fetched.

import (
	"bytes"
	"errors"
	"fmt"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

var imageStore = struct {
	sync.Mutex
	images  map[string]image.Image
	failed  map[string]time.Time
	renders map[string][]string
}{images: map[string]image.Image{}, failed: map[string]time.Time{}, renders: map[string][]string{}}

var imageClient = &http.Client{Timeout: 10 * time.Second}

func ownURL(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && u.Scheme == "https" && (u.Host == "cbassuarez.com" || u.Host == "www.cbassuarez.com")
}

func isImageURL(raw string) bool {
	low := strings.ToLower(strings.SplitN(raw, "?", 2)[0])
	return strings.HasSuffix(low, ".png") || strings.HasSuffix(low, ".jpg") || strings.HasSuffix(low, ".jpeg") || strings.HasSuffix(low, ".gif")
}

// fetchImage downloads and decodes once; later calls use the cache. A failure
// is remembered for a minute so a missing image isn't fetched on every key.
func fetchImage(raw string) (image.Image, error) {
	imageStore.Lock()
	if img, ok := imageStore.images[raw]; ok {
		imageStore.Unlock()
		return img, nil
	}
	if at, ok := imageStore.failed[raw]; ok && time.Since(at) < time.Minute {
		imageStore.Unlock()
		return nil, errors.New("recently failed")
	}
	imageStore.Unlock()

	if !ownURL(raw) || !isImageURL(raw) {
		return nil, errors.New("not an image on cbassuarez.com")
	}
	img, err := func() (image.Image, error) {
		req, err := http.NewRequest("GET", raw, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("User-Agent", userAgent)
		resp, err := imageClient.Do(req)
		if err != nil {
			return nil, err
		}
		defer resp.Body.Close()
		if resp.StatusCode != 200 {
			return nil, fmt.Errorf("status %d", resp.StatusCode)
		}
		body, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
		if err != nil {
			return nil, err
		}
		img, _, err := image.Decode(bytes.NewReader(body))
		return img, err
	}()
	imageStore.Lock()
	defer imageStore.Unlock()
	if err != nil {
		imageStore.failed[raw] = time.Now()
		return nil, err
	}
	imageStore.images[raw] = img
	return img, nil
}

// cachedImage returns an already-fetched image without blocking.
func cachedImage(raw string) image.Image {
	imageStore.Lock()
	defer imageStore.Unlock()
	return imageStore.images[raw]
}

// ── colour ───────────────────────────────────────────────────────────────

var cubeLevels = [6]int{0, 95, 135, 175, 215, 255}

func nearestLevel(v int) int {
	best, bestD := 0, 1<<30
	for i, l := range cubeLevels {
		if d := (v - l) * (v - l); d < bestD {
			best, bestD = i, d
		}
	}
	return best
}

// to256 maps an RGB colour to the nearest xterm-256 index (cube or grey ramp).
func to256(r, g, b int) int {
	ri, gi, bi := nearestLevel(r), nearestLevel(g), nearestLevel(b)
	cr, cg, cb := cubeLevels[ri], cubeLevels[gi], cubeLevels[bi]
	cubeD := (r-cr)*(r-cr) + (g-cg)*(g-cg) + (b-cb)*(b-cb)
	avg := (r + g + b) / 3
	gIdx := (avg - 8 + 5) / 10
	if gIdx < 0 {
		gIdx = 0
	}
	if gIdx > 23 {
		gIdx = 23
	}
	gv := 8 + 10*gIdx
	greyD := (r-gv)*(r-gv) + (g-gv)*(g-gv) + (b-gv)*(b-gv)
	if greyD < cubeD {
		return 232 + gIdx
	}
	return 16 + 36*ri + 6*gi + bi
}

// ── drawing ──────────────────────────────────────────────────────────────

// imageSize fits an image into cols × rows of half-block cells, keeping its
// aspect ratio (a cell is one pixel wide and two pixels tall).
func imageSize(img image.Image, maxCols, maxRows int) (int, int) {
	b := img.Bounds()
	if b.Dx() == 0 || b.Dy() == 0 || maxCols < 1 || maxRows < 1 {
		return 0, 0
	}
	aspect := float64(b.Dx()) / float64(b.Dy())
	cols := maxCols
	rows := int(float64(cols)/(2*aspect) + 0.5)
	if rows > maxRows {
		rows = maxRows
		cols = int(float64(rows)*2*aspect + 0.5)
	}
	if cols < 1 {
		cols = 1
	}
	if rows < 1 {
		rows = 1
	}
	return cols, rows
}

// drawImage renders img as at most maxCols × maxRows cells. Results are
// cached per image and size.
func drawImage(raw string, img image.Image, maxCols, maxRows int) []string {
	cols, rows := imageSize(img, maxCols, maxRows)
	if cols == 0 {
		return nil
	}
	key := fmt.Sprintf("%s|%d|%d", raw, cols, rows)
	imageStore.Lock()
	if lines, ok := imageStore.renders[key]; ok {
		imageStore.Unlock()
		return lines
	}
	imageStore.Unlock()

	b := img.Bounds()
	pw, ph := cols, rows*2
	px := make([]int, pw*ph)
	for y := 0; y < ph; y++ {
		y0 := b.Min.Y + y*b.Dy()/ph
		y1 := b.Min.Y + (y+1)*b.Dy()/ph
		if y1 <= y0 {
			y1 = y0 + 1
		}
		for x := 0; x < pw; x++ {
			x0 := b.Min.X + x*b.Dx()/pw
			x1 := b.Min.X + (x+1)*b.Dx()/pw
			if x1 <= x0 {
				x1 = x0 + 1
			}
			// Average a sparse grid of the box: plenty for terminal cells.
			var rs, gs, bs, n int
			sx := (x1 - x0 + 3) / 4
			sy := (y1 - y0 + 3) / 4
			for yy := y0; yy < y1; yy += sy {
				for xx := x0; xx < x1; xx += sx {
					r, g, bl, a := img.At(xx, yy).RGBA()
					// composite over ink (#141414) so transparent pixels read as dark
					af := float64(a) / 0xffff
					rs += int(float64(r>>8)*af + 20*(1-af))
					gs += int(float64(g>>8)*af + 20*(1-af))
					bs += int(float64(bl>>8)*af + 20*(1-af))
					n++
				}
			}
			px[y*pw+x] = to256(rs/n, gs/n, bs/n)
		}
	}
	lines := make([]string, rows)
	for r := 0; r < rows; r++ {
		var sb strings.Builder
		lastFg, lastBg := -1, -1
		for x := 0; x < cols; x++ {
			top, bottom := px[(2*r)*pw+x], px[(2*r+1)*pw+x]
			if top != lastFg {
				fmt.Fprintf(&sb, "\x1b[38;5;%dm", top)
				lastFg = top
			}
			if bottom != lastBg {
				fmt.Fprintf(&sb, "\x1b[48;5;%dm", bottom)
				lastBg = bottom
			}
			sb.WriteString("▀")
		}
		sb.WriteString(sgrReset)
		lines[r] = sb.String()
	}
	imageStore.Lock()
	imageStore.renders[key] = lines
	imageStore.Unlock()
	return lines
}
