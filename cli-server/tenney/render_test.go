package tenney

import (
	"encoding/binary"
	"math"
	"testing"
)

func pcmSamples(t *testing.T, wav []byte) []float64 {
	t.Helper()
	if len(wav) < 44 || string(wav[:4]) != "RIFF" || string(wav[8:16]) != "WAVEfmt " || string(wav[36:40]) != "data" {
		t.Fatalf("not a canonical PCM WAV header")
	}
	if binary.LittleEndian.Uint16(wav[20:22]) != 1 || binary.LittleEndian.Uint16(wav[22:24]) != 1 || binary.LittleEndian.Uint16(wav[34:36]) != 16 {
		t.Fatalf("expected mono 16-bit PCM")
	}
	if got := binary.LittleEndian.Uint32(wav[24:28]); got != SampleRate {
		t.Fatalf("sample rate = %d, want %d", got, SampleRate)
	}
	if int(binary.LittleEndian.Uint32(wav[4:8])) != len(wav)-8 || int(binary.LittleEndian.Uint32(wav[40:44])) != len(wav)-44 {
		t.Fatalf("WAV length fields disagree with the actual payload")
	}
	samples := make([]float64, (len(wav)-44)/2)
	for i := range samples {
		samples[i] = float64(int16(binary.LittleEndian.Uint16(wav[44+i*2:]))) / 32767
	}
	return samples
}

func TestWAVContainsPitchedAudioWithFiniteEnvelope(t *testing.T) {
	// 441Hz has exactly 100 samples per period at 44,100Hz. The envelope
	// must not affect sustained periods; the native folded waveform is odd.
	wav, err := Render([]float64{441}, 0.5)
	if err != nil {
		t.Fatal(err)
	}
	samples := pcmSamples(t, wav)
	if len(samples) != SampleRate/2 {
		t.Fatalf("rendered %d frames instead of a half-second", len(samples))
	}
	if samples[0] != 0 || samples[len(samples)-1] != 0 {
		t.Fatal("clip does not start/end at zero")
	}
	peak := 0.0
	for _, value := range samples {
		peak = math.Max(peak, math.Abs(value))
	}
	if peak < 0.05 || peak > 0.1 {
		t.Fatalf("expected an audible, low-level voice; peak=%f", peak)
	}
	for i := 1000; i < 1800; i++ {
		if math.Abs(samples[i]-samples[i+100]) > 2.0/32767 {
			t.Fatalf("audio does not repeat at the selected 441Hz at frame %d", i)
		}
		if math.Abs(samples[i]+samples[i+50]) > 2.0/32767 {
			t.Fatalf("folded-sine symmetry lost at frame %d", i)
		}
	}
	rms := func(values []float64) float64 {
		sum := 0.0
		for _, value := range values {
			sum += value * value
		}
		return math.Sqrt(sum / float64(len(values)))
	}
	if rms(samples[:100]) >= rms(samples[1000:1100])/2 {
		t.Fatal("attack does not ramp up from silence")
	}
	if rms(samples[len(samples)-100:]) >= rms(samples[len(samples)-1500:len(samples)-1400])/5 {
		t.Fatal("release does not fade to silence")
	}
}

func TestChordContainsExactRatioFrequencies(t *testing.T) {
	third, _ := LatticeRatio(0, 1)
	fifth, _ := LatticeRatio(1, 0)
	wav, err := Render([]float64{440, third.Frequency(440, 0), fifth.Frequency(440, 0)}, 1)
	if err != nil {
		t.Fatal(err)
	}
	samples := pcmSamples(t, wav)
	// Measure energy in a 0.8s sustain window. Its exact 1.25Hz bin spacing
	// contains 440,550,660Hz, so adjacent off-tone bins discriminate the
	// requested pitches from silence, an ET-only synth, or a wrong ratio.
	samples = samples[4410:39690]
	energy := func(frequency float64) float64 {
		real, imaginary := 0.0, 0.0
		for i, value := range samples {
			phase := 2 * math.Pi * frequency * float64(i) / SampleRate
			real += value * math.Cos(phase)
			imaginary -= value * math.Sin(phase)
		}
		return math.Hypot(real, imaginary) / float64(len(samples))
	}
	for _, frequency := range []float64{440, 550, 660} {
		center := energy(frequency)
		if center < 0.001 || center < 5*energy(frequency-2.5) || center < 5*energy(frequency+2.5) {
			t.Errorf("expected resolved exact-ratio pitch %.0fHz; energy=%f", frequency, center)
		}
	}
}

func TestMaximumPolyphonyHasHeadroom(t *testing.T) {
	// Coincident phases/frequencies produce the largest possible coherent sum.
	wav, err := Render([]float64{440, 440, 440, 440, 440, 440, 440, 440}, MaxDurationSeconds)
	if err != nil {
		t.Fatal(err)
	}
	peak := 0.0
	for _, value := range pcmSamples(t, wav) {
		peak = math.Max(peak, math.Abs(value))
	}
	if peak < 0.1 || peak > 2.0/3.0+1.0/32767 {
		t.Fatalf("polyphonic output lost headroom: peak=%f", peak)
	}
	if len(wav) != 44+SampleRate*2*2 {
		t.Fatalf("maximum output size is not bounded: %d", len(wav))
	}
}

func TestRejectsUnboundedRenderRequests(t *testing.T) {
	for _, freqs := range [][]float64{nil, {}, {0}, {-440}, {math.NaN()}, {math.Inf(1)}, {39.9}, {4000.1}, {440, 440, 440, 440, 440, 440, 440, 440, 440}} {
		if wav, err := Render(freqs, 0.5); err == nil || wav != nil {
			t.Errorf("invalid frequencies %v accepted", freqs)
		}
	}
	for _, duration := range []float64{0, -1, 0.079, 2.001, math.NaN(), math.Inf(1)} {
		if wav, err := Render([]float64{440}, duration); err == nil || wav != nil {
			t.Errorf("invalid duration %v accepted", duration)
		}
	}
	for _, freqs := range [][]float64{{MinFrequency}, {MaxFrequency}} {
		if _, err := Render(freqs, MinDurationSeconds); err != nil {
			t.Errorf("valid boundary rejected: %v", err)
		}
	}
}
