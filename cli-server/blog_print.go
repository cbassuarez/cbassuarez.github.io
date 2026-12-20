package main

import (
	"fmt"
	"image"
	"math"
	"strings"
)

// A sparse sampling grid can hit the same dot in every repeat of a screen.
// Average the light from the entire footprint of each half cell instead.
var blogLinear = func() [256]float64 {
	var table [256]float64
	for i := range table {
		c := float64(i) / 255
		if c <= .04045 {
			table[i] = c / 12.92
		} else {
			table[i] = math.Pow((c+.055)/1.055, 2.4)
		}
	}
	return table
}()

func blogSRGB(c float64) byte {
	if c <= .0031308 {
		c *= 12.92
	} else {
		c = 1.055*math.Pow(c, 1/2.4) - .055
	}
	return byte(c*255 + .5)
}

// blogPrintRows receives the already fitted size. One cell is two pixels.
func blogPrintRows(img image.Image, cols, rows int) []string {
	if img == nil || img.Bounds().Empty() || cols < 1 || rows < 1 || cols > (1<<18)/rows {
		return nil
	}
	b := img.Bounds()
	w, h := cols, 2*rows
	area := float64(b.Dx()) * float64(b.Dy())
	rgba, _ := img.(*image.RGBA)
	sample := func(x, y int) [3]byte {
		// In these integer coordinates the source pixel is w by h and
		// the destination pixel is b.Dx() by b.Dy(). Weight partial edges.
		x0, x1 := x*b.Dx(), (x+1)*b.Dx()
		y0, y1 := y*b.Dy(), (y+1)*b.Dy()
		var red, green, blue float64
		for j := y0 / h; j*h < y1; j++ {
			dy := min(y1, (j+1)*h) - max(y0, j*h)
			for i := x0 / w; i*w < x1; i++ {
				dx := min(x1, (i+1)*w) - max(x0, i*w)
				weight := float64(dx * dy)
				px, py := b.Min.X+i, b.Min.Y+j
				// RGBA is already premultiplied over black. Avoid boxing
				// each pixel of true-color PNGs in a color.Color.
				var r, g, bl uint32
				if rgba != nil {
					r, g, bl, _ = rgba.RGBAAt(px, py).RGBA()
				} else {
					r, g, bl, _ = img.At(px, py).RGBA()
				}
				red += weight * blogLinear[r>>8]
				green += weight * blogLinear[g>>8]
				blue += weight * blogLinear[bl>>8]
			}
		}
		return [3]byte{blogSRGB(red / area), blogSRGB(green / area), blogSRGB(blue / area)}
	}

	lines := make([]string, rows)
	for y := range lines {
		var line strings.Builder
		var upper, lower [3]byte
		for x := range cols {
			if c := sample(x, 2*y); x == 0 || c != upper {
				fmt.Fprintf(&line, "\x1b[38;2;%d;%d;%dm", c[0], c[1], c[2])
				upper = c
			}
			if c := sample(x, 2*y+1); x == 0 || c != lower {
				fmt.Fprintf(&line, "\x1b[48;2;%d;%d;%dm", c[0], c[1], c[2])
				lower = c
			}
			line.WriteString("▀")
		}
		line.WriteString(sgrReset)
		lines[y] = line.String()
	}
	return lines
}
