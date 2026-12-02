#!/usr/bin/env python3
"""Independently audit saved exposure receipts using only Python's standard library.

This checks the receipt arithmetic and SHA final-operation witnesses. It does not
replay the entire hash chain, calibrate the power instrument, or establish wear.
"""

import argparse
import hashlib
import json
import math
from pathlib import Path


PROTOCOL = "microwear-exposure/1"
PHASES = ("baseline", "load", "recovery")
SECRET_KEYS = {
    "token", "sessiontoken", "authorization", "accesstoken", "refreshtoken",
    "xmicroweartoken",
}
CONVERSION_KEYS = {
    "microwear", "reservewh", "unitj", "reservesource", "batterymorts",
    "thermalmorts", "ratedcycles", "lifetimeloss", "wearfraction",
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def number(value, label, minimum=None):
    require(type(value) in (int, float) and math.isfinite(value), f"{label}: finite number required")
    require(minimum is None or value >= minimum, f"{label}: below minimum")
    return value


def integer(value, label):
    require(type(value) is int and value >= 0, f"{label}: nonnegative integer required")
    return value


def equal(actual, expected, label):
    number(actual, label)
    require(math.isclose(actual, expected, rel_tol=1e-10, abs_tol=1e-7),
            f"{label}: recorded {actual!r}, independently calculated {expected!r}")


def check_no_credentials_or_conversion(value, path=()):
    if isinstance(value, dict):
        for key, child in value.items():
            normalized = "".join(c for c in key.lower() if c.isalnum())
            require(normalized not in SECRET_KEYS, "Credential field in receipt")
            if normalized in CONVERSION_KEYS:
                require(path == ("wear",) and key == "microwear" and child is None,
                        "Exposure-to-wear conversion field in receipt")
            check_no_credentials_or_conversion(child, path + (key,))
    elif isinstance(value, list):
        for child in value:
            check_no_credentials_or_conversion(child, path)


def phase_stats(samples, phase):
    if phase is None:
        return {"durationSeconds": 0, "coveredSeconds": 0, "coverage": 0,
                "sampleCount": 0, "cpuEnergyJ": 0, "meanCpuPowerW": None,
                "temperature": {"meanC": None, "minC": None, "maxC": None,
                                "coveredSeconds": 0}}
    intersections = []
    for sample in samples:
        start = max(phase["startMs"], sample["startMs"])
        end = min(phase["endMs"], sample["endMs"])
        if end > start:
            intersections.append((sample, start, end))
    seconds = math.fsum((end - start) / 1000 for _, start, end in intersections)
    energy = math.fsum(s["cpuPowerW"] * (end - start) / 1000 for s, start, end in intersections)
    temps = [(s["cpuTempC"], (end - start) / 1000) for s, start, end in intersections
             if s["cpuTempC"] is not None]
    temp_seconds = math.fsum(dt for _, dt in temps)
    duration = (phase["endMs"] - phase["startMs"]) / 1000
    return {
        "durationSeconds": duration, "coveredSeconds": seconds,
        "coverage": seconds / duration if duration else 0,
        "sampleCount": len(intersections), "cpuEnergyJ": energy,
        "meanCpuPowerW": energy / seconds if seconds else None,
        "temperature": {
            "meanC": math.fsum(t * dt for t, dt in temps) / temp_seconds if temp_seconds else None,
            "minC": min((t for t, _ in temps), default=None),
            "maxC": max((t for t, _ in temps), default=None),
            "coveredSeconds": temp_seconds,
        },
    }


def verify_workers(receipt):
    require(receipt["workloadId"] == "sha256-chain64-v1", "Unexpected workload")
    seed = hashlib.sha256(receipt["seedText"].encode("utf-8")).digest()
    require(seed.hex() == receipt["seedDigest"], "Seed digest mismatch")
    worker_results, ids = [], set()
    for worker in receipt["workers"]:
        worker_id = integer(worker["id"], "worker id")
        require(worker_id not in ids, "Duplicate worker id")
        ids.add(worker_id)
        require(worker["done"] is True and worker["verified"] is True,
                "Worker final flags not true")
        checkpoints = worker["checkpoints"]
        require(bool(checkpoints), "Missing worker checkpoints")
        previous = None
        witnessed = 0
        for point in checkpoints + [worker["snapshot"]]:
            rounds = integer(point["rounds"], "rounds")
            occupied = number(point["occupiedMs"], "occupiedMs", 0)
            elapsed = number(point["elapsedMs"], "elapsedMs", 0)
            require(occupied <= elapsed + 0.1, "Occupied time exceeds elapsed time")
            require(integer(point["inputBytes"], "inputBytes") == rounds * 64,
                    "Workload byte arithmetic mismatch")
            for key in ("digest", "previousDigest"):
                value = point[key]
                require(isinstance(value, str) and len(value) == 64
                        and all(c in "0123456789abcdef" for c in value), "Invalid digest")
            if rounds == 0:
                require(occupied == 0 and point["digest"] == seed.hex()
                        and point["previousDigest"] == seed.hex(), "Invalid initial snapshot")
            else:
                digest = hashlib.sha256(bytes.fromhex(point["previousDigest"]) + seed).hexdigest()
                require(digest == point["digest"], "SHA final-operation witness mismatch")
            if "receivedEpochMs" in point:
                received = number(point["receivedEpochMs"], "receivedEpochMs", 0)
                if previous is not None:
                    require(all(point[k] >= previous[k] for k in
                                ("rounds", "occupiedMs", "elapsedMs", "receivedEpochMs")),
                            "Nonmonotonic worker checkpoint")
                previous = point
                witnessed += rounds > 0
        require(checkpoints[0]["rounds"] == 0, "Missing initial checkpoint")
        require(all(checkpoints[-1][key] == value for key, value in worker["snapshot"].items()),
                "Final checkpoint and worker snapshot differ")
        worker_results.append({
            "id": worker_id, "reportedSteps": worker["snapshot"]["rounds"],
            "occupiedMs": worker["snapshot"]["occupiedMs"],
            "checkpointCount": len(checkpoints),
            "nonzeroCheckpointFinalOperationsVerified": witnessed,
            "finalOperationVerified": worker["snapshot"]["rounds"] > 0,
            "reportedDone": True, "reportedVerified": True,
        })
    total_steps = sum(w["reportedSteps"] for w in worker_results)
    require(integer(receipt["workload"]["rounds"], "total rounds") == total_steps,
            "Aggregate workload count mismatch")
    occupied = math.fsum(w["occupiedMs"] for w in worker_results)
    equal(receipt["workload"]["occupiedMs"], occupied, "Aggregate occupiedMs")
    return {
        "reportedSteps": total_steps, "occupiedMs": occupied,
        "checkpointCount": sum(w["checkpointCount"] for w in worker_results),
        "nonzeroCheckpointFinalOperationsVerified": sum(
            w["nonzeroCheckpointFinalOperationsVerified"] for w in worker_results),
        "workers": worker_results,
        "scope": "Checks final SHA operation at each checkpoint, not the intervening chain or reported step count by replay.",
    }


def verify_record(path):
    raw = path.read_bytes()
    def reject_constant(value):
        raise ValueError(f"Nonfinite JSON constant: {value}")
    receipt = json.loads(raw, parse_constant=reject_constant)
    check_no_credentials_or_conversion(receipt)
    require(receipt["version"] == 8, "Unexpected receipt version")
    require(receipt["errors"] == [], "Receipt records errors")
    require(receipt["wear"]["status"] == "uncalibrated"
            and receipt["wear"]["microwear"] is None, "Wear is not explicitly unavailable")
    meter, metadata = receipt["meter"], receipt["meterMetadata"]
    require(meter["protocol"] == metadata["protocol"] == PROTOCOL, "Unexpected exposure protocol")
    require(meter["state"] == meter["phase"] == "finished"
            and meter["provisional"] is False, "Receipt is not final")
    require(isinstance(meter["runId"], str) and bool(meter["runId"]), "Missing run identity")
    require(meter["status"] == "ok" and metadata["ready"] is True, "Receipt is unresolved")
    required = number(meter["coverageRequired"], "coverageRequired", 0)
    require(0 < required <= 1 and required == metadata["coverageRequired"], "Invalid coverage threshold")
    minimum = integer(meter["minimumPhaseSamples"], "minimumPhaseSamples")
    require(minimum >= 2 and minimum == metadata["minimumPhaseSamples"], "Invalid sample threshold")
    phase_list = meter["phases"]
    require(0 < len(phase_list) <= 3, "Invalid phase count")
    last = 0
    for i, phase in enumerate(phase_list):
        require(phase["name"] == PHASES[i], "Invalid phase order")
        equal(number(phase["startMs"], "phase start", 0), last, "Phase continuity")
        last = number(phase["endMs"], "phase end", phase["startMs"])
    phases = {p["name"]: p for p in phase_list}
    samples = meter["samples"]
    require(integer(meter["sampleCount"], "sampleCount") == len(samples), "Raw sample count mismatch")
    previous_end = 0
    for sample in samples:
        start = number(sample["startMs"], "sample start", 0)
        end = number(sample["endMs"], "sample end", 0)
        require(start >= previous_end and end > start and end <= last, "Sample interval outside run or overlaps")
        number(sample["cpuPowerW"], "cpuPowerW", 0)
        if sample["cpuTempC"] is not None:
            number(sample["cpuTempC"], "cpuTempC")
        previous_end = end
    stats = {name: phase_stats(samples, phases.get(name)) for name in PHASES}
    for name in PHASES:
        equal(meter["phaseCoverage"][name], stats[name]["coverage"], f"{name} coverage")
        require(meter["phaseSampleCount"][name] == stats[name]["sampleCount"], "Phase sample count mismatch")
    load = stats["load"]
    equal(meter["loadSeconds"], load["durationSeconds"], "Load duration")
    equal(meter["coveredLoadSeconds"], load["coveredSeconds"], "Covered load duration")
    equal(meter["coverage"], load["coverage"] if "load" in phases else 1, "Load coverage")
    alternatives = None
    if "load" not in phases:
        gross = background = incremental = 0
        require(receipt["workload"]["rounds"] == 0 and not receipt["workers"], "Work without load phase")
        boundary = "No load phase: assigned benchmark exposure is zero; baseline/page CPU expenditure is not zero."
    else:
        require(len(phase_list) == 3, "Loaded final receipt lacks bracketing idle phases")
        require(all(s["coverage"] >= required and s["sampleCount"] >= minimum for s in stats.values()),
                "Insufficient phase coverage")
        p0, p1 = stats["baseline"]["meanCpuPowerW"], stats["recovery"]["meanCpuPowerW"]
        t0 = (phases["baseline"]["startMs"] + phases["baseline"]["endMs"]) / 2
        t1 = (phases["recovery"]["startMs"] + phases["recovery"]["endMs"]) / 2
        slope = (p1 - p0) / (t1 - t0)
        # Analytic antiderivative, independently integrated over each observed overlap.
        background_intervals = []
        for sample in samples:
            a = max(sample["startMs"], phases["load"]["startMs"])
            b = min(sample["endMs"], phases["load"]["endMs"])
            if b > a:
                background_intervals.append((p0 * (b - a) + slope *
                    ((b - t0) ** 2 - (a - t0) ** 2) / 2) / 1000)
        gross = load["cpuEnergyJ"]
        background = math.fsum(background_intervals)
        incremental = gross - background
        require(incremental > 0, "Resolved load has nonpositive contrast")
        before = gross - p0 * load["coveredSeconds"]
        after = gross - p1 * load["coveredSeconds"]
        alternatives = {"baselineOnlyIncrementalJ": before, "recoveryOnlyIncrementalJ": after,
                        "incrementalRangeJ": [min(before, after), max(before, after)],
                        "meaning": "Sensitivity to idle estimator; not a confidence interval or calibrated error bound."}
        equal(meter["baselineOnlyCpuEnergyJ"], before, "Baseline-only alternative")
        equal(meter["recoveryOnlyCpuEnergyJ"], after, "Recovery-only alternative")
        boundary = "Whole-CPU load interval minus interpolated bracketing idle power; processes other than this page remain in scope."
    for key, expected in (("grossCpuEnergyJ", gross), ("backgroundCpuEnergyJ", background),
                          ("incrementalCpuEnergyJ", incremental)):
        equal(meter[key], expected, key)
    workload = verify_workers(receipt)
    return {
        "file": path.name, "sha256": hashlib.sha256(raw).hexdigest(), "runId": meter["runId"],
        "verification": "passed", "reason": receipt["reason"],
        "hardware": metadata["hardware"], "powerSource": meter["powerSource"],
        "loadSeconds": load["durationSeconds"], "coveredLoadSeconds": load["coveredSeconds"],
        "grossCpuEnergyJ": gross, "backgroundCpuEnergyJ": background,
        "incrementalCpuEnergyJ": incremental, "alternativeIdleEstimates": alternatives,
        "phaseStatistics": stats, "workload": workload, "boundary": boundary,
        "credentialsAbsent": True, "energyToWearConversionAbsent": True,
        "wearStatus": "uncalibrated", "microwear": None,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--records", type=Path, nargs="+", required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    records = [verify_record(path) for path in args.records]
    summary = {
        "verification": "passed", "protocol": PROTOCOL,
        "verifierSha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
        "methods": {
            "energy": "Sum interval-average CPU power times raw interval/phase intersection duration; no tail extrapolation.",
            "background": "Analytic integral of the line joining time-weighted idle power at baseline/recovery phase midpoints, over observed load intervals.",
            "temperature": "Duration-weighted average, minimum and maximum of available CPU sensor readings in each phase.",
            "workload": "SHA-256 of previousDigest || seed independently checked at every nonzero checkpoint and final snapshot; aggregate count/timing arithmetic checked.",
            "comparisonTolerance": {"relative": 1e-10, "absolute": 1e-7},
        },
        "limits": [
            "This verifies receipt arithmetic and recorded final-step witnesses, not instrument accuracy or authenticity of a remote receipt.",
            "The intervening SHA chains are not replayed; reported step counts are not independently proven by full replay.",
            "macmon is a whole-CPU power estimate, not an externally calibrated or per-tab energy measurement.",
            "Clipped sample intervals assume uniform average power and temperature within each instrument interval.",
            "Idle-estimator alternatives are sensitivity bounds for this calculation, not statistical uncertainty bounds.",
            "No endurance, fatigue, irreversible deterioration or device failure endpoint is measured or validated.",
            "No energy-to-wear conversion is applied; microwear remains unavailable.",
        ],
        "records": records,
    }
    args.output.write_text(json.dumps(summary, indent=2, allow_nan=False) + "\n")
    for record in records:
        print(f"{record['file']}: verified {record['loadSeconds']:.6f} s load, "
              f"{record['incrementalCpuEnergyJ']:.6f} J idle contrast, "
              f"{record['workload']['checkpointCount']} checkpoints")


if __name__ == "__main__":
    main()
