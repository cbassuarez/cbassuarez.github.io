package main

import (
	"image"
	"image/color"
	"strings"
	"testing"
)

func TestBlogPrintHalfCells(t *testing.T) {
	// Keep the original ink, including at a nonzero source origin.
	img := image.NewRGBA(image.Rect(-1, 8, 1, 10))
	img.SetRGBA(-1, 8, color.RGBA{235, 104, 0, 255})
	img.SetRGBA(0, 8, color.RGBA{235, 104, 0, 255})
	img.SetRGBA(-1, 9, color.RGBA{0, 98, 207, 255})
	got := blogPrintRows(img, 2, 1)
	want := "\x1b[38;2;235;104;0m\x1b[48;2;0;98;207m▀\x1b[48;2;0;0;0m▀" + sgrReset
	if len(got) != 1 || got[0] != want {
		t.Fatalf("half cells %q", got)
	}
}

func TestBlogPrintDotCoverage(t *testing.T) {
	// Sampling every second pixel would make this checker solid orange or black.
	img := image.NewPaletted(image.Rect(0, 0, 160, 48), color.Palette{color.Black, color.RGBA{235, 104, 0, 255}})
	for y := range 48 {
		for x := range 160 {
			img.SetColorIndex(x, y, byte((x+y)%2))
		}
	}
	got := blogPrintRows(img, 20, 3)
	want := "\x1b[38;2;173;74;0m\x1b[48;2;173;74;0m" + strings.Repeat("▀", 20) + sgrReset
	if len(got) != 3 {
		t.Fatal(len(got))
	}
	for _, row := range got {
		if row != want {
			t.Fatalf("expected uniform half coverage, got %q", row)
		}
	}
}

func TestBlogPrintFractionalEdges(t *testing.T) {
	// The center white pixel contributes one third to each destination pixel.
	img := image.NewGray(image.Rect(0, 0, 3, 1))
	img.SetGray(1, 0, color.Gray{255})
	got := blogPrintRows(img, 2, 1)
	want := "\x1b[38;2;156;156;156m\x1b[48;2;156;156;156m▀▀" + sgrReset
	if len(got) != 1 || got[0] != want {
		t.Fatalf("uneven coverage %q", got)
	}
	if blogPrintRows(nil, 2, 1) != nil || blogPrintRows(img, 0, 1) != nil || blogPrintRows(img, 65535, 65535) != nil {
		t.Error("unexpected output for missing image or invalid terminal dimensions")
	}
}
