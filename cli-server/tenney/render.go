// Copyright 2025 Tenney
// SPDX-License-Identifier: Apache-2.0
//
// Modified for the SSH demo: the native ToneOutputEngine oscillator, AR
// envelope and soft clipper are rendered offline into bounded PCM WAV clips.
// See SOURCES.md for original source and intentional demonstration limits.
package tenney

import (
	"encoding/binary"
	"fmt"
	"math"
)

const (
	SampleRate         = 44100
	MaxVoices          = 8
	MinFrequency       = 40.0
	MaxFrequency       = 4000.0
	MinDurationSeconds = 0.08
	MaxDurationSeconds = 2.0
)

// Render produces a finite, mono 16-bit PCM WAV note or chord. The duration
// includes an 8ms attack and 40ms release, from Tenney's dedicated test-tone
// path. The folded-sine oscillator, 6dB drive, -6dB output gain, 0.18 voice
// amplitude and cubic soft limiter come from its native ToneOutputEngine.
// There are no playback or network side effects.
func Render(freqs []float64, durationSeconds float64) ([]byte, error) {
	if len(freqs) < 1 || len(freqs) > MaxVoices {
		return nil, fmt.Errorf("play 1..%d frequencies", MaxVoices)
	}
	if math.IsNaN(durationSeconds) || math.IsInf(durationSeconds, 0) || durationSeconds < MinDurationSeconds || durationSeconds > MaxDurationSeconds {
		return nil, fmt.Errorf("duration must be %.2f..%.0f seconds", MinDurationSeconds, MaxDurationSeconds)
	}
	for _, frequency := range freqs {
		if !finitePositive(frequency) || frequency < MinFrequency || frequency > MaxFrequency {
			return nil, fmt.Errorf("frequencies must be %.0f..%.0f Hz", MinFrequency, MaxFrequency)
		}
	}

	frames := int(math.Ceil(durationSeconds * SampleRate))
	wav := make([]byte, 44+frames*2)
	copy(wav[0:4], "RIFF")
	binary.LittleEndian.PutUint32(wav[4:8], uint32(len(wav)-8))
	copy(wav[8:16], "WAVEfmt ")
	binary.LittleEndian.PutUint32(wav[16:20], 16)
	binary.LittleEndian.PutUint16(wav[20:22], 1) // PCM
	binary.LittleEndian.PutUint16(wav[22:24], 1) // mono
	binary.LittleEndian.PutUint32(wav[24:28], SampleRate)
	binary.LittleEndian.PutUint32(wav[28:32], SampleRate*2)
	binary.LittleEndian.PutUint16(wav[32:34], 2) // block alignment
	binary.LittleEndian.PutUint16(wav[34:36], 16)
	copy(wav[36:40], "data")
	binary.LittleEndian.PutUint32(wav[40:44], uint32(frames*2))

	rate := float64(SampleRate)
	attackFrames := max(1, int(0.008*rate))
	releaseFrames := max(1, int(0.040*rate))
	phases := make([]float64, len(freqs))
	drive := math.Pow(10, 6.0/20)
	outGain := math.Pow(10, -6.0/20)
	for frame := 0; frame < frames; frame++ {
		// Native AR ramps: envelope reaches one after attackFrames and zero
		// on the final release frame, avoiding a discontinuity at clip end.
		env := math.Min(1, float64(frame+1)/float64(attackFrames))
		if remaining := frames - frame - 1; remaining < releaseFrames {
			env = math.Min(env, float64(remaining)/float64(releaseFrames))
		}
		mix := 0.0
		for voice, frequency := range freqs {
			raw := math.Sin(2*math.Pi*phases[voice]) * drive
			mix += mirrorFold(raw, 1.25) * 0.18 * env
			phases[voice] += frequency / SampleRate
			if phases[voice] >= 1 {
				phases[voice] -= 1
			}
		}
		sample := int16(math.Round(softClip(mix*outGain) * 32767))
		binary.LittleEndian.PutUint16(wav[44+frame*2:], uint16(sample))
	}
	return wav, nil
}

// mirrorFold ports ToneOutputEngine's Buchla-style reflection loop.
func mirrorFold(x, folds float64) float64 {
	y := x
	for i, limit := 0, min(12, int(2+folds*4)); i < limit; i++ {
		if y > 1 {
			y = 2 - y
		} else if y < -1 {
			y = -2 - y
		} else {
			break
		}
	}
	return y
}

// softClip ports ToneOutputEngine.fastSoftClip: clamp, then x - x^3/3.
func softClip(x float64) float64 {
	x = math.Max(-1, math.Min(1, x))
	return x - x*x*x/3
}
