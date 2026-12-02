# Microwear: endurance calibration protocol

**Intended claim:** Microwear accounts for the irreversible wear caused by this visit’s benchmark, in millionths of a defined component’s experimentally established endurance.

That claim is presently unsubstantiated. The current instrument records CPU-power and temperature exposure during the visitor’s run. It does not measure irreversible damage or establish an exposure-to-endurance conversion. No wear coefficient or wear bill is justified yet.

## Definition to establish

One microwear would denote one-millionth of the estimated exposure needed for a specified component to reach a stated failure criterion under specified conditions. Endurance must be reported with its distribution or bound and uncertainty. A million nominal units reaching a model’s median endpoint is not a guarantee that an individual machine will fail there.

The micromort is a unit of probability. A fraction of an endurance budget is a different quantity. If the project instead claims an increase in failure probability, it needs a conditional failure distribution, an explicit time horizon and a baseline comparison. Do not present a life fraction as that probability.

## Preregister before testing

| Item | Required decision or record |
| --- | --- |
| Component and population | Exact component, material or chemistry, part/lot, fixture, initial condition and operating history. No whole-machine claim inferred from one component. |
| Failure criterion | A measurable endpoint and test procedure: for example, fracture, electrical discontinuity or a specified retained-capacity threshold. The endpoint is fixed before results are inspected. |
| Quantity | Endurance fraction or additional failure probability. Specify the endurance quantile or failure horizon and the required confidence. |
| Exposure | The physical stress variables that cause the selected mechanism, their sampling resolution and uncertainty. Joules alone are not assumed sufficient. |
| Controls | Matched specimens assigned to benchmark exposure and idle/sham operation. Keep the browser, measurement apparatus, ambient conditions and diagnostic checks comparable; randomize allocation and order where applicable. |
| Replication | Specimen count and dose levels chosen to estimate scatter and the stated confidence, including failures and censored observations. Retain exclusions with reasons. |
| Model and acceptance | Candidate dose-response form, acceleration assumptions, fitting method, held-out units and predeclared prediction tolerances. Do not select a coefficient to produce a preferred bill. |

## Test sequence

1. Characterize each specimen before exposure. Run the same diagnostic procedure on matched controls so the measurement process does not supply an unaccounted dose.
2. Apply repeated, measured exposure blocks at several dose levels. Measure irreversible deterioration at fixed intervals under a standardized diagnostic condition. Continue sufficient specimens to the declared endpoint; retain complete histories and failures.
3. Fit the deterioration and endurance model to the training specimens. Check state and history dependence. Do not impose linear accumulation or a constant cost per repetition without evidence.
4. If accelerated testing is used, verify that it produces the same failure mechanism as ordinary use. Estimate the stress-to-use mapping separately for that mechanism. Higher stress is not automatically equivalent to more repetitions.
5. Predict held-out specimens before inspecting their outcomes. Test partial runs, different duty cycles and the relevant operating range. A later claim for another hardware family requires a new applicability check, not just the same manufacturer or nominal capacity.
6. Propagate uncertainty from the exposure measurement, model parameters and specimen variability. Report where a short visit lies below direct damage resolution and what validated extrapolation supports its estimate. If the prediction fails or its uncertainty cannot support the claimed scale, withhold the wear bill.

## Candidate mechanisms, not a selection

**Battery capacity fade:** measure actual battery charge throughput, current, temperature and state-of-charge history, with repeated standardized capacity checks and a declared capacity endpoint. A matched aging model could connect those histories to deterioration. CPU energy while connected to AC does not establish battery cycling. A local readout check also found that repeated registry polling did not establish the cadence needed for short discharge-dose measurements: 211 polls over 60 seconds produced one new driver update while charging on AC. That observation does not determine battery-discharge cadence or another sensor route. [Retained cadence observation](battery-telemetry-cadence.json)

A manufacturer’s rated cycle count is a service specification, not a failure distribution or proof of linear incremental wear. [Apple’s cycle guidance](https://support.apple.com/en-us/102888)

**Thermal fatigue of a specified joint:** measure the joint’s temperature/strain history, thermal expansion constraints, dwell and cooling, with repeated diagnostic checks and an electrical or mechanical endpoint. The full heating and cooling history must be retained; a load-window energy contrast is insufficient. Mean CPU temperature does not supply joint strain or its endurance curve. A published solder test applies only after its material, geometry and loading conditions have been matched.

Neither candidate is currently calibrated for the visitor’s component. The component, endpoint and model remain undecided.

## Basis

NIST distinguishes [failure probability and conditional hazard](https://www.itl.nist.gov/div898/handbook/apr/section1/apr123.htm), requires [physical acceleration to preserve the failure mechanism](https://www.itl.nist.gov/div898/handbook/apr/section1/apr14.htm), and states that [use-condition reliability projection depends on the correct acceleration and lifetime models](https://www.itl.nist.gov/div898/handbook/apr/section4/apr43.htm). These are calibration requirements, not evidence that Microwear has already met them.
