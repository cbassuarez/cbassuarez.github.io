# Tenney SSH synthesis core

This Go package adapts the native Tenney application by Sebastian Suarez-Solis
and the Tenney contributors, Copyright 2025 Tenney, under Apache-2.0. The
complete upstream license is included in `LICENSE`. No upstream `NOTICE` file
was present in the source checkout.

Source repository: https://github.com/stagedevices/Tenney

Source commit: `5c09ff2c00d4327456c20842426078669e1c01d0`

- `Tenney/Components/RatioMath.swift`, lines 18–36, 48–75 and 113–125:
  octave canonicalization, ratio-to-frequency mapping, cents and ET deviation.
- `Tenney/LatticeStore.swift`, lines 1417–1438: exact frequency on the prime
  3-by-5 lattice. The demo exposes the rational part with root/octave handled
  separately.
- `Tenney/Components/ToneOutputEngine.swift`, lines 85–94, 219–236,
  567–590, 629–636, 819–856, 906–909 and 1013–1025: folded-sine oscillator,
  per-sample phase, linear AR envelope, voice/output gains and soft limiter.
- `shared/fixtures/math/ratio_math.v1.json`: the selected reference cases
  checked by this package's tests.

The port changes AVFoundation playback into finite mono 16-bit PCM WAV clips
at 44,100 Hz. It bounds duration, frequency, polyphony, fraction size and
lattice coordinates; it adds no hardware or network access. It uses the
native engine's dedicated test-tone attack/release of 8/40ms, rather than the
current global defaults of 120 seconds. Phase uses Go float64 rather than
Swift Float; output is not claimed to be sample-identical to the native app.
The clip's requested duration includes its release. Existing native-app
configuration, microphone tracking, other waveforms and the full lattice UI
are outside this small demonstration.
