# Microwear: battery dose and modeled capacity loss

Microwear estimates the irreversible cycling-related battery capacity loss attributable to this benchmark, in millionths of a 20% capacity-loss service budget.

**Measured:** this run’s battery current, voltage, temperature, state of charge and firmware capacity readings. **Inferred:** capacity loss under a published cell-aging model, transferred to the visitor’s battery. The original Sanyo cell tests do not validate that laptop transfer or the very small discharge excursion.

## Current calculation

The [published-model account](published-model.md) specifies the Schmalstieg 2014 cycling fit and the NREL reproduction used for its coefficient and voltage table. The browser compares measured discharge with a linearly interpolated idle-current estimate over the load window. Both profiles start from the same assumed prior cycling loss. A final reading uses the idle periods on both sides; an earlier reading is provisional.

One microwear is `2 × 10⁻⁷` of original capacity: one-millionth of the budget between full capacity and the 80% service endpoint. This is a modeled capacity-budget fraction, not failure probability. The account retains sensitivity to assigning 100%, 50% or 25% of the firmware-reported capacity deficit to prior cycling. It does not identify that partition experimentally.

The helper’s raw samples, phase boundaries, run identifier and the model’s inputs must support the result. The [model record](battery-wear-model.json) and [calculation source](../wear-model.js) state the implemented choices. A nonpositive comparison retains its signed value without a positive bill; ineligible or insufficient readings yield no wear amount. Hash checkpoints provide separate workload witnesses. Neither a fixed experiment, battery-cycle rating nor joules-per-hash coefficient supplies the bill.

## Verification and limits

| Retained run | Load (s) | Measured discharge (mAh) | Estimated idle (mAh) | Modeled microwear |
| --- | ---: | ---: | ---: | ---: |
| [Full 1](battery-wear-full-1.json) | 30.022 | 26.497 | 13.043 | 0.165214 |
| [Full 2](battery-wear-full-2.json) | 30.016 | 28.654 | 13.353 | 0.167270 |
| [Early stop](battery-wear-early-stop.json) | 6.395 | 5.445 | 2.738 | 0.027005 |
| [Zero load](battery-wear-zero-load.json) | 0 | 0 | 0 | 0 |

Values are rounded. All four receipts report 100% load coverage and no software errors. Full 2 completed the load and was stopped during recovery after 5.937 seconds. Zero load started no workers; its zero is assigned benchmark expenditure, not proof that the page used no resources. The other runs used four workers.

These are actual native SMC battery readings and reproducible model outputs. Capacity fade was not directly observed. The runs do not establish independent sensor calibration, an aging dose-response curve or validation of the model’s transfer to this laptop.

No result from the former CPU meter is a battery-model validation. The original cycling fit has no temperature or C-rate correction; recorded temperature therefore documents the transfer conditions rather than correcting the coefficient. The laptop’s chemistry, pack behavior, prior damage mechanisms and short-run extrapolation remain unvalidated. State-allocation sensitivity is not a statistical confidence interval.

Independent current integration can test the dose. Standardized capacity checks on matched cells and predictions for held-out discharge profiles can test the wear conversion. Sampling errors, mixed run identifiers, a workload continuing after stop or an irreproducible calculation falsify the corresponding software claim. A failed component-transfer check defeats the claimed laptop wear interpretation even if its arithmetic is correct.

## Preserved evidence

- [Earlier CPU-exposure arithmetic](exposure-summary.json), [source manifest](exposure-manifest.json), and [full](exposure-full-1.json), [early-stop](exposure-early-stop.json) and [zero-load](exposure-zero-load.json) records. These test the previous CPU-power instrument.
- [Historical reference report](reference-v6-report.html), [raw telemetry](reference-telemetry.jsonl) and [three reference visits](reference-summary.json). Fixed reference and energy/cycle units are withdrawn from the visitor account.
- [Implementation audit](methodology.md): tuned coefficients, two ledgers rescaling the same work counter and GPU work omitted from their calculation.
- [Earlier registry-cadence observation](battery-telemetry-cadence.json). The new sampler uses selected SMC keys rather than that registry update route.
- [Lab protocol](lab-protocol.md). Its model-selection status is historical; its matched-control, endpoint, uncertainty and held-out validation requirements remain applicable.

Paglen and Crawford’s [ImageNet Roulette](https://paglen.studio/2020/04/29/imagenet-roulette/) produced classifications with the actual mechanism it examined. [Excavating AI](https://excavating.ai/) traced the classifications to their underlying taxonomy and examples. Microwear’s corresponding requirement is a result traceable through the visitor’s dose, the stated model and its experimental evidence.

## Independent calculation and sensor discrepancy

[The independent summary](battery-wear-summary.json) recalculates all four receipts without importing application or helper code. It verifies recorded-current integrals, published-model arithmetic and sensitivities. Remaining-charge gauge changes disagree with the current integrals; the cause is unknown. The discrepancy is retained, no correction is applied, and absolute discharge accuracy remains uncalibrated.
