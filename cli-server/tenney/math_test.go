package tenney

import (
	"math"
	"testing"
)

// Expected values come from Tenney's shared/fixtures/math/ratio_math.v1.json,
// not a reimplementation of the functions being tested.
func TestNativeRatioFixtures(t *testing.T) {
	for _, tc := range []struct {
		p, q         int
		wantP, wantQ int
	}{{9, 4, 9, 8}, {3, 8, 3, 2}, {3, 2, 3, 2}} {
		got, err := CanonicalRatio(tc.p, tc.q)
		if err != nil || got.P != tc.wantP || got.Q != tc.wantQ {
			t.Fatalf("CanonicalRatio(%d,%d) = %v,%v, want %d/%d", tc.p, tc.q, got, err, tc.wantP, tc.wantQ)
		}
	}
	for _, tc := range []struct {
		name      string
		got, want float64
	}{
		{"fifth cents", CentsForRatio(3, 2), 701.9550008653874},
		{"fifth Hz", RatioToHz(3, 2, 0, 440, 0), 660},
		{"fifth octave", RatioToHz(3, 2, 1, 440, 0), 1320},
		{"five-cent offset", RatioToHz(3, 2, 0, 440, 5), 661.9089099937823},
		{"fifth ET deviation", CentsFromET(660, 440), 1.955000865387433},
		{"third ET deviation", CentsFromET(550, 440), -13.686286135165176},
	} {
		if math.Abs(tc.got-tc.want) > 1e-9 {
			t.Errorf("%s: got %.12f, want %.12f", tc.name, tc.got, tc.want)
		}
	}
}

func TestFiveLimitLattice(t *testing.T) {
	// A real local 3-by-5 patch: horizontal steps are powers of three,
	// vertical steps powers of five, with octave folding at every node.
	want := map[[2]int]string{
		{-1, -1}: "16/15", {0, -1}: "8/5", {1, -1}: "6/5",
		{-1, 0}: "4/3", {0, 0}: "1/1", {1, 0}: "3/2",
		{-1, 1}: "5/3", {0, 1}: "5/4", {1, 1}: "15/8",
	}
	for coord, label := range want {
		ratio, err := LatticeRatio(coord[0], coord[1])
		if err != nil || ratio.String() != label {
			t.Errorf("lattice %v = %v,%v, want %s", coord, ratio, err, label)
		}
		if hz := ratio.Frequency(220, 0); hz < 220 || hz >= 440 {
			t.Errorf("lattice %v frequency outside root octave: %f", coord, hz)
		}
	}
	for e3 := -MaxExponent; e3 <= MaxExponent; e3++ {
		for e5 := -MaxExponent; e5 <= MaxExponent; e5++ {
			ratio, err := LatticeRatio(e3, e5)
			if err != nil || ratio.P < ratio.Q || ratio.P >= 2*ratio.Q {
				t.Errorf("lattice %d,%d failed unit-octave invariant: %v,%v", e3, e5, ratio, err)
			}
		}
	}
}

func TestInvalidMathInputs(t *testing.T) {
	for _, ratio := range [][2]int{{0, 1}, {1, 0}, {-1, 1}, {1 << 31, 1}} {
		if _, err := CanonicalRatio(ratio[0], ratio[1]); err == nil {
			t.Errorf("invalid ratio %v accepted", ratio)
		}
	}
	for _, coords := range [][2]int{{MaxExponent + 1, 0}, {0, -MaxExponent - 1}} {
		if _, err := LatticeRatio(coords[0], coords[1]); err == nil {
			t.Errorf("out-of-range lattice %v accepted", coords)
		}
	}
	for _, root := range []float64{0, -1, math.NaN(), math.Inf(1)} {
		if !math.IsNaN(RatioToHz(3, 2, 0, root, 0)) || !math.IsNaN(CentsFromET(660, root)) {
			t.Errorf("invalid root %v did not produce NaN", root)
		}
	}
}
