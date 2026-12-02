# Microwear: reference experiment

Three complete visits produced a consistent CPU-power contrast on this reference Mac: estimated CPU power was higher during the workload than during either bracketing idle period in all three visits. The independent hash-chain replays also matched all three browser records.

This substantiates a bounded computation account and an observed physical response on one reference configuration. It does not measure a visitor’s energy consumption or device-life loss.

## Conditions and instrument

- Measured **2026-12-02, 14:35:02–14:38:18 America/Denver (MST)**; raw timestamps retain UTC.
- Reference hardware: **Apple M4 Pro, Mac16,8, 48 GB**, physical Apple Silicon Mac; macOS 27.2.
- Browser: Codex in-app browser, desktop visit. The Chromium engine version was not recorded, which limits exact environment reconstruction.
- Protocol: one bounded worker; **8 seconds before / 30 seconds at work / 8 seconds after**, repeated three times in one session.
- Passive collector: **macmon 0.12.2**, requesting 500 ms samples; **392 samples** preserved across the complete capture. Capture was stopped after all visits and their recovery windows completed.
- The Mac was connected to AC and charging. This was an in-use machine; other applications and ambient temperature were not controlled.
- Power is estimated by macOS IOReport/firmware counters across all machine activity. CPU temperature is a mean CPU sensor value. No external power meter or battery-cell/solder-joint temperature instrument was used.

## CPU-power observations

Values below are duration-weighted means of complete sampling intervals inside each phase. Intervals spanning a phase boundary are excluded.

| Visit | Before (W) | At work (W) | After (W) | Work minus before (W) | Work minus after (W) |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 1.840 | 2.898 | 1.098 | 1.058 | 1.800 |
| 2 | 2.154 | 3.517 | 2.066 | 1.364 | 1.451 |
| 3 | 1.889 | 2.913 | 1.970 | 1.024 | 0.943 |

The contrast is positive against both bracketing periods in all three visits. This is evidence consistent with the intended CPU intervention. The counters cover the whole CPU, so these observations do not isolate every competing process or establish an exact per-tab energy cost.

## Energy calculation and baseline sensitivity

The analysis integrates estimated CPU power only over fully observed load intervals (about 29.50 seconds per visit). The central reference contrast subtracts a line connecting the mean powers of the before and after periods at their midpoints. The other columns show how the result changes when either single idle period supplies the entire background. No negative contrast is clipped.

| Visit | Estimated CPU energy during covered work (J) | Minus before background (J) | Minus linear bracketing background (J) | Minus after background (J) |
| --- | ---: | ---: | ---: | ---: |
| 1 | 85.517 | 31.226 | 42.278 | 53.124 |
| 2 | 103.766 | 40.224 | 41.501 | 42.806 |
| 3 | 85.932 | 30.210 | 29.014 | 27.819 |

The three central contrasts range from **29.014 to 42.278 J** (mean **37.598 J**). Across visits, the single-background alternatives span **27.819–53.124 J**. These are observed repeat/baseline sensitivities, **not confidence limits or calibrated instrument uncertainty**. Absolute counter accuracy was not independently measured.

No number above is used to estimate energy on a visitor’s machine. Different devices, scheduling, background activity and power states may change both power and throughput.

## Reference battery-mort account

One **reference battery-mort** denotes one-millionth of a constructed nominal rated-cycle energy budget for the reference battery:

```text
72.4 Wh × 3,600 J/Wh × 1,000 cycles / 1,000,000 = 260.64 J
reference battery-morts = estimated reference CPU energy J / 260.64 J
```

Apple publishes the [72.4 Wh nominal battery capacity](https://support.apple.com/en-us/121553) and [1,000-cycle maximum](https://support.apple.com/en-us/102888) separately. Their product is a **notional denominator defined here**, not an Apple rating for cumulative lifetime energy. [Apple's model table](https://support.apple.com/en-us/108052) identifies Mac16,8 as the 14-inch 2024 model.

| Visit | Central reference CPU energy contrast (J) | Reference battery-morts |
| --- | ---: | ---: |
| 1 | 42.278 | 0.162208 |
| 2 | 41.501 | 0.159228 |
| 3 | 29.014 | 0.111317 |

The central range is **0.111–0.162 reference battery-morts** (mean **0.144**); single-background alternatives span **0.107–0.204**. Extra arithmetic digits do not imply measurement accuracy. The complete inputs, conversions, source links and scope are in [reference-account.json](reference-account.json).

This is a **reference energy equivalence**, not a degradation model or calibrated visitor value. The experiment ran on AC while charging; it did not measure battery discharge or cycles consumed. The convention does not establish capacity lost, failure probability or a fraction of actual device life consumed. No thermal-mort number is supplied.

## Contrary and limiting observations

| Visit | Mean CPU temperature before (°C) | At work (°C) | After (°C) | Whole-chip work minus before power (W) |
| --- | ---: | ---: | ---: | ---: |
| 1 | 55.994 | 59.156 | 56.429 | 1.367 |
| 2 | 58.161 | 57.906 | 57.435 | -0.995 |
| 3 | 54.817 | 54.551 | 53.896 | 1.599 |

Temperature did **not** rise consistently: the work-period mean was lower than the before-period mean in visits 2 and 3. Whole-chip power was also lower in visit 2 because other chip activity changed; mean GPU power fell from 2.962 W before to 1.580 W during that visit. The CPU-only workload does not explain that background change. The data therefore do not substantiate a general heating claim or an unqualified total-device energy contrast.

An eight-second after period is too short to establish thermal equilibrium. Mean CPU temperature is not solder-joint or battery-cell exposure. These observations are not a degradation model.

## Independently reproducible work

Each SHA-256 chain was recomputed from its declared seed with Python’s independent `hashlib` implementation after physical capture ended. All final digests matched the recorded round counts:

| Visit | Recorded rounds | Full replay |
| --- | ---: | --- |
| 1 | 30,437,154 | matches |
| 2 | 30,482,166 | matches |
| 3 | 30,744,680 | matches |

Replay validates the consistency of the reported work and result; it is not hardware attestation. The browser’s occupied worker time is elapsed time inside computation batches, including any scheduling pauses. It is not OS CPU time.

## Files and reproduction

- [Selected raw power/temperature samples](reference-telemetry.jsonl)
- Browser records: [visit 1](reference-run-1.json), [visit 2](reference-run-2.json), [visit 3](reference-run-3.json)
- [Complete calculations, phase coverage and replay digests](reference-summary.json)
- [Reference battery-mort definition, inputs and run conversions](reference-account.json)
- Exact measured source: [HTML](measured-index.html), [page controller](measured-script.js) and [accounting module](measured-accounting.js), whose SHA-256 values match the raw trace
- [Source/artifact SHA-256 manifest](reference-manifest.json)
- [Current post-capture source hashes](final-source-hashes.json)
- [Audit, original experimental sources and missing lifetime evidence](methodology.md)

To reproduce the measured revision in a separate checkout, use `measured-index.html` as `public/labs/morts/index.html`, `measured-script.js` as `public/labs/morts/script.js`, and `measured-accounting.js` as `public/labs/morts/accounting.js`; the workload engine is unchanged. For the current controller, leave the source in place and treat the result as a new experiment. From that checkout’s root, with Python 3 and the separately downloaded official macmon binary:

```sh
python3 scripts/microwear/capture_reference.py --macmon /path/to/macmon --output trace.jsonl --duration 240 --interval 500
# During passive capture, operate three browser visits and export their run records.
python3 scripts/microwear/analyze_reference.py --trace trace.jsonl --records run-1.json run-2.json run-3.json --output summary.json
python3 -m unittest discover -s scripts/microwear -p "test_*.py"
```

On a restricted environment, IOReport access may require running the collector outside its filesystem sandbox. It requires no administrator password. The binary is a development instrument, never a visitor dependency.

The raw trace’s source hashes identify the **measured revision**. After capture, the interface was aligned with String at repository revision `98b1446`; definition and arithmetic copy and the reference battery-mort account were restored; page-exit/BFCache and zero-work handling were corrected; and the accounting module gained a pure reference-unit conversion helper. Those interface, exit-path and conversion changes were not exercised by the three uninterrupted measured visits. The original HTML, controller and accounting module are preserved with hashes matching capture. **The workload engine and its computation loop are unchanged.** The new reference account converts preserved energy observations and introduces no new physical measurement or visitor calibration. The manifest distinguishes measured and final hashes. The measurement binary and its verified official release archive are also identified; see methodology.

## Applicability and acceptance

The supported claim is that this exact browser workload performs replayable computation and, on this reference Mac in this session, coincides with a repeatable CPU-power increase against both bracketing periods. The experiment does not establish energy or wear for unidentified devices, and it does not physically validate the post-capture BFCache handling change. Battery-morts interpreted as actual lifetime loss, and any thermal-mort value, remain unestablished because the required device-specific exposure-to-degradation models are absent. The restored reference battery-mort is the explicit nominal energy-accounting convention above. Unknown loss is not zero loss.

Unbriefed viewer understanding has not been measured. Automated browser checks and this physical reference experiment cannot substitute for observing people use the work. A readable interface is an implementation result; viewer comprehension remains a separate acceptance requirement.

The account would fail if independent replay did not match, if stopping/hidden-page handling left the workload active, or if repeated controlled reference runs could not distinguish the asserted CPU intervention from background. A future calibrated power meter, device-specific degradation study or participant evaluation could strengthen or contradict the present result.
