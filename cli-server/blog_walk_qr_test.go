package main

import (
	"strings"
	"testing"

	"github.com/skip2/go-qrcode"
)

func TestWalkQR(t *testing.T) {
	const token = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1dfbff"
	const compact = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwd-_8"
	for _, tc := range []struct {
		id   string
		size int
	}{{"local", 45}, {"080079df09dd38", 45}, {strings.Repeat("ab", 16), 49}} {
		r := &tenneySoundRoom{hub: newTenneySoundHub("", tc.id), walk: true, token: token}
		rows := r.walkQR()
		code, err := qrcode.New("https://cbassuarez.com/blog/continue/#ssh="+tc.id+"."+compact, qrcode.Low)
		if err != nil {
			t.Fatal(err)
		}
		want := code.Bitmap()
		if len(want) != tc.size || len(rows) != (tc.size+1)/2 {
			t.Fatalf("%s got %d modules and %d rows", tc.id, len(want), len(rows))
		}
		for n, row := range rows {
			if !strings.HasPrefix(row, fg(16)+bg(colWhite)) || !strings.HasSuffix(row, sgrReset) || visibleWidth(row) != tc.size {
				t.Fatalf("%s bad colors or width in row %d", tc.id, n)
			}
			for x, ch := range []rune(ansiSeq.ReplaceAllString(row, "")) {
				for y := 2 * n; y < 2*n+2; y++ {
					black := ch == '█' || (y%2 == 0 && ch == '▀') || (y%2 == 1 && ch == '▄')
					margin := x < 4 || y < 4 || x >= tc.size-4 || y >= tc.size-4
					if black != (y < tc.size && want[y][x]) || (black && margin) {
						t.Fatalf("%s wrong module at (%d, %d)", tc.id, x, y)
					}
				}
			}
		}
	}
}
