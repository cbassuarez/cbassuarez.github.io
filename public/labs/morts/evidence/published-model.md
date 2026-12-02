# Published model and visitor account

Microwear estimates the irreversible cycling-related battery capacity loss attributable to this benchmark, in millionths of a 20% capacity-loss service budget.

**This is a model estimate from the visitor’s measured battery dose. Its transfer from the tested Sanyo cell to this laptop is unvalidated.** Capacity loss is inferred; no sensor resolves the visit’s permanent capacity change.

## Experimental basis

Schmalstieg, Käbitz, Ecker and Sauer fitted aging functions to Sanyo UR18650E NMC/graphite cells. Cycle tests varied cycle depth and mean state of charge at 35°C and 1C, with capacity and resistance checkups every three weeks. Calculated calendar aging was removed before fitting cycling loss. The [original 2013 experimental paper](https://www.citelec.org/EVS27/download.php?f=papers%2FEVS27-2870281.pdf) describes the tests and their verification profiles. The selected coefficients are from the subsequent [2014 journal model](https://doi.org/10.1016/j.jpowsour.2014.02.012), reproduced in [NREL’s Sanyo implementation](https://raw.githubusercontent.com/NatLabRockies/BLAST-Lite/main/blast/models/nmc111_gr_Sanyo2Ah_2014.py). The 2013 paper has earlier coefficients; they are not substituted here.

The [underlying cell study by Ecker et al.](https://doi.org/10.1016/j.jpowsour.2013.09.143) examined capacity and resistance deterioration. This is experimental capacity-fade evidence, not a manufacturer’s rated-cycle denominator.

## Measured input and comparison

The native helper samples selected battery-controller keys at a requested 1 Hz. It retains current (positive for discharge), voltage, temperature, state of charge, reported design/full-charge capacity, AC/charging status and phase boundaries under one run identifier. Each current reading is held over the preceding observed interval; boundary overlaps are clipped. This endpoint-hold approximation is not a calibrated interval-average measurement. The dose is integrated over the browser’s load window. It does not account for the entire visit, future recharge or all subsequent thermal history. Calendar aging and other component wear are not included in this cycling account. Applying a cycle-aging fit to a short, one-way discharge segment is itself an extrapolation.

The idle comparison joins the time-weighted before/after mean discharge currents at the idle-phase midpoints. Idle state of charge is integrated from the first measured load SOC; actual RMS OCV uses duration-weighted measured SOC. Its integral over the same observed load intervals estimates discharge without the benchmark. Other applications and changes in device power state can affect that comparison. Before the recovery period, the comparison uses only the initial idle period and is provisional.

For each profile:

```text
Ah = integral(I_discharge × dt) / 3600
DOD = Ah / C_design
Q = DOD × 2.15 Ah
V_rms = RMS of reference-cell OCV(SOC) over the profile
β = 0.007348 × (V_rms − 3.667)² + 0.000760 + 0.004081 × DOD
```

`L` is dimensionless relative capacity loss; `β` has units of Ah⁻¹ᐟ². `DOD` is a fraction, not a percentage. `Q` scales the measured fractional discharge to the published 2.15 Ah reference cell. It is not a fixed benchmark dose. The full NREL/Sanyo OCV table is interpolated at the profile’s state of charge; measured pack terminal voltage is not used as reference-cell open-circuit voltage. Pack voltage and temperature remain in the record. The selected cycling fit contains no temperature or current-rate correction.

## Prior state and stable increment

The published constant-condition cycling relation is `L = β × sqrt(Q)`, where `L` is relative capacity loss. Applying it from a new-cell state at every visit would discard the battery’s history. The visitor account instead begins both profiles at the same prior cycling loss:

```text
L_reported = max(0, 1 − C_full / C_design)
L0 = f × L_reported
ΔL(profile) = β²Q / (sqrt(L0² + β²Q) + L0)
```

This is the stable algebraic form of `sqrt(L0² + β²Q) − L0`. It avoids subtracting nearly equal numbers. The primary partition is `f = 1`: all reported capacity deficit assigned to cycling. Results for `f = 0.5` and `f = 0.25` show the consequence of a different partition. The learned full-charge estimate may include estimation and reversible effects; it is not a direct measurement of irreversible loss. Firmware capacity estimates do not identify calendar/cycling contributions; this allocation is an explicit assumption, not a fitted fact or confidence interval.

Each profile uses its whole load-window dose and cycle depth. Polling intervals do not create fresh cycles or fresh batteries.

## Unit and result

```text
attributable loss = ΔL(actual) − ΔL(idle)
microwear = attributable loss / (0.20 / 1,000,000)
```

The signed difference is retained. A nonpositive comparison or failed eligibility/coverage check yields no positive wear amount. The [machine-readable model record](battery-wear-model.json) and [calculation source](../wear-model.js) retain these choices.

The [first captured full run](battery-wear-full-1.json) recorded 26.497226 mAh of battery discharge during 30.022145 seconds of load. Its bracketed idle estimate was 13.043191 mAh. The two shared-state model advances produced a difference of 0.1652143200 microwear, or about `3.3042864 × 10⁻⁸` relative capacity. The raw dose was measured by the native battery controller; that permanent capacity difference was calculated, not observed.

The 20% denominator defines a service budget ending at 80% retained capacity. It does not claim that the battery or machine dies there. A million units sum to that modeled capacity budget; a million repetitions need not have identical cost because state and operating conditions change. Micromorts measure probability, while this unit measures a capacity-budget fraction.

## Applicability and falsification

The original cycling fit is specific to Sanyo UR18650E cells near 35°C and 1C. This laptop’s chemistry, pack architecture, damage history and tiny discharge excursion are outside the demonstrated transfer. The original model also omits some observed late-life knees. Neither extra decimal places nor the alternative state partitions establish uncertainty at the scale of one visit.

A calibrated independent current measurement can falsify the battery-dose estimate. Standardized capacity measurements on matched hardware, with idle controls and held-out profiles, can falsify the conversion. The [lab protocol](lab-protocol.md) specifies those checks. Until that transfer is validated, the result is a conditional published-model estimate of capacity loss, not a measured fraction of device life consumed.
