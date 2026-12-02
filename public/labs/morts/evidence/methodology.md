# Microwear: evidence and limits

Claim: this webpage causes additional resource expenditure on the visitor’s device and makes that expenditure inspectable.

The browser accounts for actual completed work. A separate reference experiment observes physical response. Neither is a measurement of device life consumed.

## Audit of the preceding implementation

The reviewed source was `public/labs/morts/index.html` at repository commit `8f40b7b745d7d97f9222afaf1e8fa7e9a78d78ed`.

| Step | What the implementation did | What it did not establish |
| --- | --- | --- |
| Workload | Ran CPU kernels in several workers and a GPU stress pass. | More load did not validate the accounting model. |
| Observation | Summed `performance.now()` differences around CPU kernels. | Elapsed worker time includes scheduling pauses; it is not OS CPU time or energy. GPU work did not enter this sum. |
| Battery ledger | Multiplied worker milliseconds by `1.20e-8`, then divided by a generic 800-cycle life. | The coefficient was explicitly tuned rather than measured. No battery-specific aging model connected exposure to capacity loss. |
| Thermal ledger | Multiplied the same milliseconds by `2.20e-7`, then divided by a generic 1,500-cycle life. | No temperature history, joint geometry, strain or validated fatigue model entered the calculation. |
| Two reported results | Printed battery-morts and thermal-morts. | The second number was always 9.777… times the first. They were rescalings of one counter, not two independently observed wear mechanisms. |

An optional battery-level comparison did not drive the headline figures. A change in state of charge is energy throughput, not a direct observation of proportional capacity degradation. The move from 60 to 120 seconds and the added GPU pass increased the intervention while leaving the inference from elapsed work to life loss unsupported.

## Smallest retained mechanism

One Web Worker performs a deterministic SHA-256 chain for a bounded interval. Its completed rounds and final digest can be independently replayed. The page reports those rounds and elapsed time inside the worker’s computation batches. It calls the latter *occupied worker time*, never CPU-seconds, joules or wear. Idle and recovery periods bracket the intervention. Stopping terminates the worker.

The run record preserves the timings and output needed to challenge this account. A full replay checks the consistency of count and digest; it is not remote hardware attestation. The workload’s sole purpose here is to expose the work the page asks the machine to do. It is not a benchmark of useful throughput or a model of ordinary web browsing.

No calibration from this reference Mac is applied to a visitor’s machine. The page does not infer energy from the visitor’s user agent, timer, hash count or generic battery rating.

## Physical reference protocol

1. Serve the unchanged browser artifact locally and record its source revision/hash.
2. Collect passive power/temperature samples throughout repeated 8-second baseline, 30-second load and 8-second recovery visits. Keep the page and measurement tool consistent. Preserve incomplete or contrary results.
3. Export each browser run record. Align its epoch origin and phase offsets with the collector’s UTC timestamps.
4. Exclude telemetry intervals crossing a phase boundary. Calculate duration-weighted phase means and power integrals using the observed interval lengths.
5. For a reference contrast, subtract a line between the mean baseline and recovery powers, placed at each phase’s midpoint. Also publish baseline-only and recovery-only alternatives. Keep negative results.
6. Replay every exported hash chain with Python’s independent `hashlib` implementation.

Collector: `scripts/microwear/capture_reference.py`. Analysis: `scripts/microwear/analyze_reference.py`. Four focused calculation checks cover a known energy contrast, phase-boundary exclusion, a drifting background, preservation of negative evidence and hash replay.

### Instrument boundary

The reference tool is [macmon v0.12.2](https://github.com/vladkens/macmon/tree/v0.12.2), used only during development, with no system installation or visitor dependency. The official arm64 release archive SHA-256 was checked against GitHub’s published digest: `e54ba1424a36f1128d7a2c7aa2ca156768bef456b920902b5b4fc7f8e82ab711`.

Macmon reads macOS private IOReport/firmware counters and CPU temperature sensors. On macOS 27 it uses [CLPC counter mappings](https://github.com/vladkens/macmon/blob/v0.12.2/docs/clpc-discovery.md). These are OS/firmware estimates; no calibrated external meter verified their absolute accuracy here. `cpu_power` covers CPU activity across the machine, `chip_power` covers the chip, and `sys_power` is a separate system sensor estimate. They are not per-tab measurements. The collector retains selected material counters, not unrelated application names, process lists, network traffic or visitor identities.

This is an in-use reference machine. Other applications, charging, display state and ambient temperature are not controlled. Bracketing baselines reduce some drift; they do not isolate all confounds. Repeated-run ranges and alternative baselines describe observed variability, not a calibrated confidence interval. An eight-second recovery is an observation window, not proof of thermal equilibrium.

The public browser reports no per-visitor joule value. Reference net joules, if shown in the experiment record, are explicitly the integral of estimated reference CPU power above a chosen background. They are not a conversion factor or invoice for the visitor.

## Reference battery-mort and lifetime-loss scope

A **reference battery-mort** is retained as an explicit unit of account: one-millionth of a constructed nominal rated-cycle energy budget for this reference battery. It differs from the earlier assertion that the page could report one-millionth of actual device life consumed. That lifetime-loss interpretation remains unestablished.

Apple [identifies Mac16,8 as a 14-inch 2024 model](https://support.apple.com/en-us/108052), [specifies a 72.4 Wh battery for the M4 Pro model](https://support.apple.com/en-us/121553), and [lists a maximum cycle count of 1,000 for the 14-inch 2024 model](https://support.apple.com/en-us/102888). These separately published inputs define the following convention:

```text
nominal reference battery energy = 72.4 Wh × 3,600 J/Wh
                                 = 260,640 J
constructed nominal cycle budget = 260,640 J × 1,000
                                 = 260,640,000 J
one reference battery-mort       = 260,640,000 J / 1,000,000
                                 = 260.64 J
reference battery-morts          = estimated reference CPU energy J / 260.64 J
```

Apple does not rate cumulative lifetime energy. The denominator is constructed here, assuming constant nominal capacity across the stated number of cycles; real capacity and operating conditions change. Apple's maximum-cycle rating is a battery performance/service criterion, not a death probability or a universal failure point.

The three reference central energy contrasts of 42.2780068602, 41.5012005873 and 29.0137480549 J convert to **0.162208, 0.159228 and 0.111317 reference battery-morts**. The range is **0.111–0.162**, with mean **0.144**. Alternative single-period backgrounds span **0.107–0.204**. These ranges retain the original measurement and background-model limits; conversion does not improve them. Extra digits make the arithmetic reproducible, not more accurate. Inputs and run-by-run calculations are preserved in [reference-account.json](reference-account.json).

The reference Mac was connected to AC and charging. This account expresses an **energy equivalence**, not battery discharge, cycles actually consumed, capacity lost, damage or a fraction of remaining life. Its numerator covers estimated reference CPU power above a chosen background, not total device or charger energy. It supplies no thermal-mort value and no personal energy/wear bill. No calibration from the reference is applied to an unidentified visitor's device.

No applicable, validated exposure-to-life model was found for this short browser encounter. Inventing another damage coefficient would preserve the original gap. Original experimental evidence shows the missing dependencies:

- [Preger et al. (2020), *Degradation of Commercial Lithium-Ion Cells as a Function of Chemistry and Cycling Conditions*](https://www.osti.gov/biblio/1650174), [author manuscript](https://www.osti.gov/pages/servlets/purl/1650174), DOI [10.1149/1945-7111/abae37](https://doi.org/10.1149/1945-7111/abae37). This multi-year cycling experiment varied chemistry, temperature, depth of discharge and discharge rate. Its reported capacity endpoint and cycling conditions are not a universal device-life budget. Raw cycling files are identified through the study’s [Battery Archive dataset](https://batteryarchive.org/snl_study.html) and [Sandia data repository](https://www.sandia.gov/energystoragesafety/rd-data-repository/). The original paper and dataset/protocol documentation were inspected as evidence of model requirements. Raw cell-cycling files were not downloaded, fitted or transferred to an unidentified visitor battery.
- [Abueed et al. (2022), *The Reliability of SAC305 Individual Solder Joints during Creep–Fatigue Conditions at Room Temperature*](https://www.mdpi.com/2073-4352/12/9/1306), DOI [10.3390/cryst12091306](https://doi.org/10.3390/cryst12091306). The experiment used actual joints on defined coupons, an Instron micromechanical tester and controlled stress/dwell profiles. Its joint-specific mechanical inputs are absent from a browser encounter. A mean CPU sensor temperature does not supply them.

To support battery-morts **as actual lifetime loss**, rather than the declared reference energy equivalence, would require the relevant battery’s chemistry, condition, operating history, current/temperature/SOC exposure, a defined end-of-life criterion and a model validated for the incremental exposure. To support thermal-morts would require joint/package/material data, relevant temperature/strain histories including cooling and dwell, and a validated fatigue model. Neither chain is available here. Unknown lifetime loss is not zero lifetime loss.

## Artistic method

[ImageNet Roulette](https://paglen.studio/2020/04/29/imagenet-roulette/) used ImageNet’s actual person categories to produce the encounter that exposed them. Crawford and Paglen’s [*Excavating AI*](https://excavating.ai/) traces results back through categories, material construction and assumptions. The corresponding requirement here is that the page’s actual operation supplies the account. A counter whose coefficients were selected to yield a plausible loss could not carry that burden.

This revision retains the material question—what does a webpage ask of a machine?—and exposes the evidential boundary of the answer. It does not present uncertainty itself as a substitute concept, or treat a new appearance as validation.

## Acceptance and falsification

- A mismatch between independent replay and a reported hash/count invalidates the work account.
- A stopped or hidden page continuing its workload invalidates the stated control over expenditure.
- Repeated reference load observations that cannot be distinguished from background do not substantiate an attributable physical effect on that reference configuration. Such results must remain in the evidence, not be clipped to positive values.
- A reference result does not establish the magnitude of energy or wear on another device.
- Unbriefed visitor understanding requires observation of people using the piece. No model review, source check or automated browser test substitutes for that evidence. Unless actual participant notes are added, that acceptance remains unverified.
