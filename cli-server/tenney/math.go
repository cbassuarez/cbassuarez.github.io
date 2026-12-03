// Copyright 2025 Tenney
// SPDX-License-Identifier: Apache-2.0
//
// Modified for the SSH demo: ported from Swift to Go, with bounded lattice
// coordinates and ratio inputs. See SOURCES.md for the original source.

// Package tenney contains the small, source-derived tuning and synthesis core
// used by the Tenney SSH demonstration. It does not access audio hardware.
package tenney

import (
	"fmt"
	"math"
)

// MaxExponent bounds the demo's 3-by-5 prime lattice in each direction.
const MaxExponent = 4

// Ratio is an exact rational pitch. Constructors fold it into the unit octave,
// 1 <= P/Q < 2, as Tenney's RatioMath.canonicalPQUnit does.
type Ratio struct {
	P int
	Q int
}

func (r Ratio) String() string { return fmt.Sprintf("%d/%d", r.P, r.Q) }

// Frequency applies the unit-octave ratio and an explicit octave displacement.
// Invalid ratios or roots produce NaN, matching Tenney's RatioMath contract.
func (r Ratio) Frequency(rootHz float64, octave int) float64 {
	return RatioToHz(r.P, r.Q, octave, rootHz, 0)
}

// CanonicalRatio reduces a positive ratio after shifting powers of two until
// it lies in [1, 2). Input limits prevent the wrapping-overflow behavior of the
// Swift implementation from entering this public demonstration.
func CanonicalRatio(p, q int) (Ratio, error) {
	const maxComponent = 1 << 30
	if p <= 0 || q <= 0 || p > maxComponent || q > maxComponent {
		return Ratio{}, fmt.Errorf("ratio components must be in 1..%d", maxComponent)
	}
	num, den := int64(p), int64(q)
	for num >= 2*den {
		den *= 2
	}
	for num < den {
		num *= 2
	}
	a, b := num, den
	for b != 0 {
		a, b = b, a%b
	}
	return Ratio{P: int(num / a), Q: int(den / a)}, nil
}

// LatticeRatio maps prime exponents to 3^e3 * 5^e5, then octave-folds the
// exact fraction. This is Tenney's LatticeStore.exactFreq plane calculation,
// with root, pivot and octave shifts left to the caller.
func LatticeRatio(e3, e5 int) (Ratio, error) {
	if e3 < -MaxExponent || e3 > MaxExponent || e5 < -MaxExponent || e5 > MaxExponent {
		return Ratio{}, fmt.Errorf("lattice exponents must be in -%d..%d", MaxExponent, MaxExponent)
	}
	p, q := 1, 1
	for _, axis := range []struct{ prime, exponent int }{{3, e3}, {5, e5}} {
		for k := 0; k < axis.exponent; k++ {
			p *= axis.prime
		}
		for k := 0; k > axis.exponent; k-- {
			q *= axis.prime
		}
	}
	return CanonicalRatio(p, q)
}

// RatioToHz ports RatioMath.ratioToHz, including its optional cents offset.
func RatioToHz(p, q, octave int, rootHz float64, centsError int) float64 {
	if !finitePositive(rootHz) {
		return math.NaN()
	}
	ratio, err := CanonicalRatio(p, q)
	if err != nil {
		return math.NaN()
	}
	hz := rootHz * (float64(ratio.P) / float64(ratio.Q)) * math.Exp2(float64(octave))
	if centsError != 0 {
		hz *= math.Exp2(float64(centsError) / 1200)
	}
	return hz
}

// CentsForRatio returns the raw ratio's distance from unison; it does not fold.
func CentsForRatio(p, q int) float64 {
	if p <= 0 || q <= 0 {
		return math.NaN()
	}
	return 1200 * math.Log2(float64(p)/float64(q))
}

// CentsFromET returns the deviation from the nearest equal-tempered semitone,
// anchored at rootHz, in the same (-50, +50] range as Tenney's RatioMath.
func CentsFromET(freqHz, rootHz float64) float64 {
	if !finitePositive(freqHz) || !finitePositive(rootHz) {
		return math.NaN()
	}
	cents := 1200 * math.Log2(freqHz/rootHz)
	delta := cents - math.Round(cents/100)*100
	if delta <= -50 {
		delta += 100
	}
	if delta > 50 {
		delta -= 100
	}
	return delta
}

func finitePositive(x float64) bool { return x > 0 && !math.IsInf(x, 0) && !math.IsNaN(x) }
