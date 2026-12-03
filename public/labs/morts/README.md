# microwear

Microwear runs a bounded browser computation benchmark on phones and computers. With a compatible local meter, it also estimates the irreversible cycling-related battery capacity loss attributable to this benchmark, in millionths of a 20% capacity-loss service budget.

## Browser run

Open `/labs/morts/` and choose **run benchmark**. The public page needs no local helper, including on iPhone Safari. It runs one module worker for at most 30 seconds, records real SHA-256 checkpoints and stops on request, page hiding or navigation. It opens no dialog automatically. The content scrolls inside the page between its pinned header and footer.

Without a meter, the result displays computation rather than a fictitious wear amount. Its downloaded version-10 record has `mode: "browser"`, `meter: null`, `meterMetadata: null` and `wear: null`. Hash counts and elapsed time are never converted to battery energy or wear. WebCrypto independently checks each final hash operation where available; this does not independently replay the full chain count.

Safari [does not implement Battery Status API](https://webkit.org/tracking-prevention/#anti-fingerprinting). Even the [standardized API](https://www.w3.org/TR/battery-status/#the-batterymanager-interface) cannot supply the current, voltage, temperature and capacity history needed by this model. Module workers require Safari 15 or newer. The loopback helper remains the hardware measurement path; an unavailable helper falls back to computation with a clear measurement boundary.

## Metered run

The visitor’s battery readings supply the dose. A published Sanyo UR18650E cycling model supplies the conversion. **The conversion is an extrapolation to this laptop, not a measured loss of its capacity.** The original cycle tests used a particular NMC/graphite cell at 35°C and 1C. The transfer to laptop chemistry, current and the very small discharge excursion is unvalidated.

## Unit and account

One microwear is `0.20 / 1,000,000 = 0.0000002` of original battery capacity. The endpoint is 80% retained capacity, a service criterion. It is not a probability of device death or a fraction of whole-machine life. Recharging restores charge without reversing capacity loss.

A local helper reads battery current, voltage, temperature, state of charge and reported capacity. The browser records idle, runs its bounded CPU workload, stops the workers and records idle again. `accountBatteryWear()` compares measured discharge with an idle estimate over the same load window. Both model calculations start from the same assumed prior cycling loss. Hash checkpoints witness computation separately; elapsed time and hash counts do not determine wear.

The [published-model account](evidence/published-model.md) gives the coefficients, full voltage lookup source, units, state update and assumptions. The primary calculation allocates all reported capacity shortfall to cycling; half and quarter allocations show sensitivity to that unobserved partition. These alternatives are not confidence bounds.

## Run locally

The hardware meter requires a compatible Apple Silicon Mac, Python 3 and Apple’s C compiler/frameworks. It builds a small read-only SMC sampler; macmon is not required.

```sh
npm run build
python3 scripts/microwear/serve_metered.py --directory dist
```

The helper compiles `scripts/microwear/battery_meter.c` into a temporary directory. `--battery-meter /path/to/battery_meter` selects an existing build; `--port` changes the default 8768.

Open the helper’s loopback URL. Disconnect external power and wait for battery discharge. The webpage remains the participant interface. AC power, charging, a non-discharge interval, stale telemetry or insufficient phase coverage leave the wear amount unresolved. A nonpositive comparison retains its signed result without a positive bill. The helper installs no service and uploads no telemetry. Stop ends the benchmark; Ctrl-C ends the helper and sampler.

## Evidence

The [evidence page](evidence/) distinguishes raw visitor readings, reproducible model arithmetic and physical validation. The retained [first full run](evidence/battery-wear-full-1.json) measured 26.497 mAh during 30.022 seconds of load, against an estimated 13.043 mAh idle dose, yielding 0.165214 modeled microwear. A [second full load](evidence/battery-wear-full-2.json), [early stop](evidence/battery-wear-early-stop.json) and [zero-load case](evidence/battery-wear-zero-load.json) exercise the run and stop paths. Each reports full load coverage and no software errors. The fade is a model output; it was not directly measured. The previous [CPU-exposure checks](evidence/exposure-summary.json), [reference experiment](evidence/reference-v6-report.html) and [original implementation audit](evidence/methodology.md) remain historical records. None supplies the current visitor’s dose.

A current run must reproduce from its own samples and declared model state. Independent battery-dose measurement, matched-cell capacity checks and held-out profiles are needed to validate the laptop transfer. The earlier [lab protocol](evidence/lab-protocol.md) records those requirements; its statement that no model had been selected describes the preceding exposure-only revision. Unbriefed visitor understanding remains a separate acceptance check.

## Reproduce the saved model accounts

```sh
python3 scripts/microwear/verify_battery_wear.py --records public/labs/morts/evidence/battery-wear-full-1.json public/labs/morts/evidence/battery-wear-full-2.json public/labs/morts/evidence/battery-wear-early-stop.json public/labs/morts/evidence/battery-wear-zero-load.json --output /tmp/microwear-battery-check.json
```

The independent implementation verifies arithmetic, not physical sensor calibration or model transfer. The remaining-charge gauge disagrees with integrated current in the short runs; see the [summary](evidence/battery-wear-summary.json). The cause is unknown.
