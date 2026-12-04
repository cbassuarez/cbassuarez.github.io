package main

import (
	"math"
	"strings"
	"testing"
	"time"
)

func TestStringArrowInitialStepIsFiveCentsInEitherDirection(t *testing.T) {
	now := time.Unix(1700000000, 0)
	for _, direction := range []int{-1, 1} {
		var motion stringArrowMotion
		position := stringPositionWithCents(.5, motion.stepCents(direction, now))
		initialHz := 41.2 * math.Pow(1046.5/41.2, .5)
		movedHz := 41.2 * math.Pow(1046.5/41.2, position)
		wantHz := initialHz * math.Exp2(float64(direction)*5/1200)
		if math.Abs(movedHz-wantHz) > 1e-10 {
			t.Fatalf("direction%d: first arrow moved to%.12fHz, want%.12fHz", direction, movedHz, wantHz)
		}
	}
}

func TestStringFineArrowRegistersInPositionReadout(t *testing.T) {
	now := time.Unix(1700000000, 0)
	st := &stringState{pos: .5, joined: true}
	var motion stringArrowMotion
	st.pos = stringPositionWithCents(st.pos, motion.stepCents(1, now))
	for _, size := range [][2]int{{80, 24}, {40, 12}, {24, 6}} {
		if body := strings.Join(st.frame(size[0], size[1], now, true), "\n"); !strings.Contains(body, "50.09%") {
			t.Errorf("%v: microtonal step not visible in position readout", size)
		}
	}
	if st.localSent != 0 || len(st.plucks) != 0 {
		t.Fatal("cursor movement or its readout created a pluck")
	}
}

func TestStringArrowRepeatCurveIsSmoothMonotonicAndBounded(t *testing.T) {
	now := time.Unix(1700000000, 0)
	var motion stringArrowMotion
	previous := motion.stepCents(1, now)
	for i := 1; i <= 60; i++ {
		step := motion.stepCents(1, now.Add(time.Duration(i)*50*time.Millisecond))
		if step < previous || step < 5 || step > 200 {
			t.Fatalf("repeat%d: nonmonotonic/unbounded step%.9f after%.9f", i, step, previous)
		}
		if step-previous > 10 {
			t.Fatalf("repeat%d: abrupt50ms jump%.9fcents", i, step-previous)
		}
		if i == 15 && math.Abs(step-102.5) > 1e-9 {
			t.Fatalf("curve midpoint%.9f, want102.5cents", step)
		}
		if i >= 30 && step != 200 {
			t.Fatalf("sustained repeat%d did not settle at200cents:%.9f", i, step)
		}
		previous = step
	}
}

func TestStringArrowReversalAndPauseResetToFine(t *testing.T) {
	now := time.Unix(1700000000, 0)
	var motion stringArrowMotion
	for i := 0; i <= 30; i++ {
		motion.stepCents(1, now.Add(time.Duration(i)*50*time.Millisecond))
	}
	now = now.Add(1550 * time.Millisecond)
	if got := motion.stepCents(-1, now); got != -5 {
		t.Fatalf("reversal retained acceleration:%.9f", got)
	}
	if got := motion.stepCents(-1, now.Add(50*time.Millisecond)); got >= -5 {
		t.Fatalf("same-direction repeat did not grow:%.9f", got)
	}
	if got := motion.stepCents(-1, now.Add(401*time.Millisecond)); got != -5 {
		t.Fatalf("pause retained acceleration:%.9f", got)
	}
}

func TestStringArrowSlowCadenceAndQueuedEventsCannotJumpCurve(t *testing.T) {
	now := time.Unix(1700000000, 0)
	var slow, fast stringArrowMotion
	slow.stepCents(1, now)
	fast.stepCents(1, now)
	for i := 1; i <= 4; i++ {
		slowStep := slow.stepCents(1, now.Add(time.Duration(i)*300*time.Millisecond))
		fastStep := fast.stepCents(1, now.Add(time.Duration(i)*100*time.Millisecond))
		if slowStep != fastStep {
			t.Fatalf("slow gap advanced more than100ms:%.9f != %.9f", slowStep, fastStep)
		}
	}
	if got := slow.stepCents(1, now.Add(2*time.Second)); got != 5 {
		t.Fatalf("post-lag press was not fine:%.9f", got)
	}
	// Buffered input processed in a burst cannot substitute event count for
	// elapsed held time, even after a long repeat before the lag.
	for i := 0; i < 100; i++ {
		if got := slow.stepCents(1, now.Add(2*time.Second)); got != 5 {
			t.Fatalf("frozen-clock event%d accelerated to%.9f", i, got)
		}
	}
	if got := slow.stepCents(1, now); got != 5 {
		t.Fatalf("backwards timestamp retained acceleration:%.9f", got)
	}
}

func TestStringArrowClockCadenceIsIndependentOfRepeatRate(t *testing.T) {
	now := time.Unix(1700000000, 0)
	for _, cadence := range []time.Duration{10 * time.Millisecond, 25 * time.Millisecond, 50 * time.Millisecond, 100 * time.Millisecond} {
		var motion stringArrowMotion
		motion.stepCents(1, now)
		var got float64
		for elapsed := cadence; elapsed <= 1500*time.Millisecond; elapsed += cadence {
			got = motion.stepCents(1, now.Add(elapsed))
		}
		if got != 200 {
			t.Errorf("cadence%s reached%.9fcents after1.5s, want200", cadence, got)
		}
	}
}

func TestStringArrowEdgesStayBoundedAndReverseFinely(t *testing.T) {
	now := time.Unix(1700000000, 0)
	for _, edge := range []struct {
		position  float64
		direction int
	}{{0, -1}, {1, 1}} {
		var motion stringArrowMotion
		position := edge.position
		for i := 0; i <= 40; i++ {
			position = stringPositionWithCents(position, motion.stepCents(edge.direction, now.Add(time.Duration(i)*50*time.Millisecond)))
			if position != edge.position {
				t.Fatalf("arrow escaped edge%.1f:%.12f", edge.position, position)
			}
		}
		reversed := motion.stepCents(-edge.direction, now.Add(2050*time.Millisecond))
		position = stringPositionWithCents(position, reversed)
		if math.Abs(reversed) != 5 || position <= 0 || position >= 1 {
			t.Fatalf("reversal did not leave edge with fine motion:%.12f / %.9fcents", position, reversed)
		}
	}
}
