"""
Runs every rule in the engine over a whole cohort and counts what happened.

This answers questions a five-patient demonstration cannot: which rules fire
often, which never fire at all, how often an order cannot be assessed because
the evidence is missing, and how long the engine takes per patient.

It reports counts, not accuracy. Nothing here says a rule is clinically
correct: it says how often the rule fires on this cohort. Measuring accuracy
would need records with known right answers, which this prototype does not
have, and that limitation is printed with the results rather than hidden.
"""

from __future__ import annotations

import statistics
import time
from typing import Any, Callable, Dict, List, Optional

from healthgraph.core.cds import (
    evaluate_cds_rules,
    evaluate_hcc_and_hedis_gaps,
    evaluate_prior_auth_readiness,
)
from healthgraph.core.cohort import generate_cohort
from healthgraph.core.db import FHIRRepository
from healthgraph.core.pharmacogenomics import PharmacogenomicsEngine
from healthgraph.core.trials import screen_cohort_for_trials

# Every rule the engine can raise. Declaring them here is what makes
# "never fired" meaningful: without the list, a rule that is silently
# unreachable looks the same as a rule nothing matched.
DECLARED_CDS_RULES = [
    "CDS-RENAL-METFORMIN-CRIT",
    "CDS-RENAL-METFORMIN-WARN",
    "CDS-RENAL-METFORMIN-SURVEILLANCE",
    "CDS-GLYCEMIC-CONTROL-WARN",
    "CDS-GLYCEMIC-ABOVE-TARGET",
    "CDS-GLYCEMIC-CONTROL-TARGET",
    "CDS-INTEGRITY-MISSING-PRAC",
    "CDS-PGX-UNAVAILABLE",
]

# Rules that are expected to stay silent on a healthy run, with the reason.
# Without this, an error-path rule looks like dead code in the results.
EXPECTED_SILENT = {
    "CDS-PGX-UNAVAILABLE": "Only fires when the genetics check itself throws; silence here means it ran.",
}

# The orders a clinician can place on the pharmacogenomics screen. Every one is
# tried against every patient, so the benchmark covers each drug and gene pair.
BENCHMARK_ORDERS = [
    "Clopidogrel (Plavix)",
    "Codeine / Tramadol",
    "Atorvastatin (Lipitor)",
    "Fluorouracil (5-FU)",
    "Abacavir (Ziagen)",
]


def _normalise_rule_id(rule_id: str) -> str:
    """Integrity alerts carry the broken resource's id; group them as one rule."""
    if rule_id.startswith("CDS-INTEGRITY-MISSING-PRAC"):
        return "CDS-INTEGRITY-MISSING-PRAC"
    if rule_id.startswith("PGX-"):
        parts = rule_id.split("-")
        return "-".join(parts[:3]) if len(parts) >= 3 else rule_id
    return rule_id


def _summarise(values: List[float]) -> Dict[str, Any]:
    if not values:
        return {"mean": None, "median": None, "max": None, "min": None}
    return {
        "mean": round(statistics.fmean(values), 3),
        "median": round(statistics.median(values), 3),
        "max": round(max(values), 3),
        "min": round(min(values), 3),
    }


def _cohort_composition(repository: FHIRRepository, patient_ids: List[str]) -> Dict[str, Any]:
    counts = {"diabetes": 0, "kidneyDisease": 0, "heartAttack": 0, "onMetformin": 0,
              "onStatin": 0, "onClopidogrel": 0, "withGenomicResults": 0}
    ages: List[float] = []
    egfrs: List[float] = []
    pgx_engine = PharmacogenomicsEngine(repository)

    for patient_id in patient_ids:
        conditions = repository.list_resources(resource_type="Condition", patient_id=patient_id) or []
        codes = [c.get("code", "") for cond in conditions for c in (cond.get("code") or {}).get("coding", [])]
        if any(code.startswith("E11") for code in codes):
            counts["diabetes"] += 1
        if any(code.startswith("N18") for code in codes):
            counts["kidneyDisease"] += 1
        if any(code.startswith("I21") for code in codes):
            counts["heartAttack"] += 1

        meds = repository.list_resources(resource_type="MedicationRequest", patient_id=patient_id) or []
        texts = " ".join(((m.get("medicationCodeableConcept") or {}).get("text") or "").lower() for m in meds)
        if "metformin" in texts:
            counts["onMetformin"] += 1
        if "atorvastatin" in texts:
            counts["onStatin"] += 1
        if "clopidogrel" in texts:
            counts["onClopidogrel"] += 1

        if pgx_engine.extract_patient_pgx_profile(patient_id):
            counts["withGenomicResults"] += 1

        patient = repository.get_resource("Patient", patient_id) or {}
        birth = (patient.get("birthDate") or "")[:4]
        if birth.isdigit():
            ages.append(2026 - int(birth))

        observations = repository.list_resources(resource_type="Observation", patient_id=patient_id) or []
        egfr = [o for o in observations
                if "33914-3" in [c.get("code") for c in (o.get("code") or {}).get("coding", [])]]
        egfr.sort(key=lambda o: o.get("effectiveDateTime", ""), reverse=True)
        for obs in egfr[:1]:
            value = (obs.get("valueQuantity") or {}).get("value")
            if value is not None:
                egfrs.append(float(value))

    bands = {"under30": 0, "30to44": 0, "45to59": 0, "60plus": 0}
    for value in egfrs:
        if value < 30:
            bands["under30"] += 1
        elif value < 45:
            bands["30to44"] += 1
        elif value < 60:
            bands["45to59"] += 1
        else:
            bands["60plus"] += 1

    return {"counts": counts, "age": _summarise(ages), "latestEgfr": _summarise(egfrs),
            "latestEgfrBands": bands, "patientsWithoutEgfr": len(patient_ids) - len(egfrs)}


def run_benchmark(
    repository: FHIRRepository,
    patient_ids: Optional[List[str]] = None,
    orders: Optional[List[str]] = None,
    progress: Optional[Callable[[str, int, int], None]] = None,
) -> Dict[str, Any]:
    """Run every rule over every patient in ``repository`` and count the results."""
    started = time.perf_counter()
    if patient_ids is None:
        patient_ids = [p.get("id") for p in (repository.list_resources(resource_type="Patient") or [])]
    patient_ids = [pid for pid in patient_ids if pid]
    orders = orders or BENCHMARK_ORDERS
    pgx_engine = PharmacogenomicsEngine(repository)

    composition = _cohort_composition(repository, patient_ids)

    # --- clinical decision support ------------------------------------------
    cds_started = time.perf_counter()
    alerts_per_patient: List[float] = []
    rule_counts: Dict[str, int] = {rule: 0 for rule in DECLARED_CDS_RULES}
    severity_counts: Dict[str, int] = {}
    patients_with_critical = 0

    for index, patient_id in enumerate(patient_ids):
        alerts = evaluate_cds_rules(patient_id, repository)
        alerts_per_patient.append(len(alerts))
        if any(a.get("severity") == "CRITICAL" for a in alerts):
            patients_with_critical += 1
        for alert in alerts:
            rule = _normalise_rule_id(alert.get("id", "UNKNOWN"))
            rule_counts[rule] = rule_counts.get(rule, 0) + 1
            severity = alert.get("severity", "UNKNOWN")
            severity_counts[severity] = severity_counts.get(severity, 0) + 1
        if progress and index % 25 == 0:
            progress("rules", index, len(patient_ids))
    cds_ms = (time.perf_counter() - cds_started) * 1000

    # --- order checks, every drug against every patient ----------------------
    orders_started = time.perf_counter()
    status_counts: Dict[str, int] = {}
    per_drug: Dict[str, Dict[str, int]] = {}
    blocked_examples: List[Dict[str, Any]] = []

    for index, patient_id in enumerate(patient_ids):
        for drug in orders:
            result = pgx_engine.pre_order_cds_check(patient_id=patient_id, drug_name=drug)
            status = result.get("safety_status", "UNKNOWN")
            status_counts[status] = status_counts.get(status, 0) + 1
            per_drug.setdefault(drug, {})
            per_drug[drug][status] = per_drug[drug].get(status, 0) + 1
            if status == "CONTRAINDICATED" and len(blocked_examples) < 12:
                alert = (result.get("alerts") or [{}])[0]
                blocked_examples.append({
                    "patientId": patient_id,
                    "drug": drug,
                    "gene": alert.get("gene"),
                    "diplotype": alert.get("diplotype"),
                    "phenotype": alert.get("phenotype"),
                })
        if progress and index % 25 == 0:
            progress("orders", index, len(patient_ids))
    orders_ms = (time.perf_counter() - orders_started) * 1000

    # --- paperwork and quality -----------------------------------------------
    paperwork_started = time.perf_counter()
    prior_auth_counts: Dict[str, int] = {}
    unmet_criteria: Dict[str, int] = {}
    hedis_counts: Dict[str, Dict[str, int]] = {}

    for index, patient_id in enumerate(patient_ids):
        readiness = evaluate_prior_auth_readiness(patient_id, repository)
        status = readiness.get("status", "UNKNOWN")
        prior_auth_counts[status] = prior_auth_counts.get(status, 0) + 1
        for criterion in readiness.get("criteria", []):
            if criterion.get("status") == "UNMET":
                key = criterion.get("id", "UNKNOWN")
                unmet_criteria[key] = unmet_criteria.get(key, 0) + 1

        quality = evaluate_hcc_and_hedis_gaps(patient_id, repository)
        for gap in quality.get("hedisGaps", []):
            measure = gap.get("measureId", "UNKNOWN")
            hedis_counts.setdefault(measure, {})
            gap_status = gap.get("status", "UNKNOWN")
            hedis_counts[measure][gap_status] = hedis_counts[measure].get(gap_status, 0) + 1
        if progress and index % 25 == 0:
            progress("paperwork", index, len(patient_ids))
    paperwork_ms = (time.perf_counter() - paperwork_started) * 1000

    # --- trial screening, once over the whole cohort --------------------------
    trials_started = time.perf_counter()
    trials = [
        {
            "id": result["trial"]["id"],
            "title": result["trial"]["title"],
            "evaluated": result["totalEvaluated"],
            "eligible": result["eligibleCount"],
        }
        for result in screen_cohort_for_trials(repository)
    ]
    trials_ms = (time.perf_counter() - trials_started) * 1000

    total_ms = (time.perf_counter() - started) * 1000
    patient_count = len(patient_ids) or 1
    checks = sum(status_counts.values())

    return {
        "patients": len(patient_ids),
        "resources": len(repository.list_resources() or []),
        "composition": composition,
        "timing": {
            "totalMs": round(total_ms, 1),
            "msPerPatient": round(total_ms / patient_count, 2),
            "rulesMs": round(cds_ms, 1),
            "orderChecksMs": round(orders_ms, 1),
            "paperworkMs": round(paperwork_ms, 1),
            "trialScreeningMs": round(trials_ms, 1),
        },
        "cds": {
            "totalAlerts": int(sum(alerts_per_patient)),
            "alertsPerPatient": _summarise(alerts_per_patient),
            "patientsWithNoAlert": sum(1 for n in alerts_per_patient if n == 0),
            "patientsWithCriticalAlert": patients_with_critical,
            "bySeverity": severity_counts,
            "byRule": dict(sorted(rule_counts.items(), key=lambda kv: -kv[1])),
            "rulesNeverFired": [
                {"rule": rule,
                 "expected": rule in EXPECTED_SILENT,
                 "note": EXPECTED_SILENT.get(rule, "No patient in this cohort matched it.")}
                for rule in sorted(rule for rule, count in rule_counts.items() if count == 0)
            ],
        },
        "orderChecks": {
            "drugsTried": orders,
            "totalChecks": checks,
            "byStatus": status_counts,
            "byDrug": per_drug,
            "contraindicatedExamples": blocked_examples,
            "shareNotAssessed": round(status_counts.get("NOT_ASSESSED", 0) / checks, 4) if checks else None,
        },
        "priorAuth": {"byStatus": prior_auth_counts, "unmetCriteria": unmet_criteria},
        "quality": {"hedis": hedis_counts},
        "trials": trials,
        "limitations": [
            "These are counts on synthetic records, not a measure of clinical accuracy.",
            "No record here carries a known right answer, so no false-positive or false-negative rate can be computed.",
            "The cohort's prevalences and phenotype frequencies are approximations chosen to exercise the rules.",
            "A rule that never fires may be unreachable, or may simply have no matching patient in this cohort.",
        ],
    }


def run_generated_benchmark(size: int = 250, seed: int = 20261227,
                            progress: Optional[Callable[[str, int, int], None]] = None) -> Dict[str, Any]:
    """Generate a cohort from ``seed`` and benchmark the engine against it."""
    generation_started = time.perf_counter()
    bundle = generate_cohort(size=size, seed=seed)
    repository = FHIRRepository()
    repository.load_bundle(bundle)
    generation_ms = (time.perf_counter() - generation_started) * 1000

    result = run_benchmark(repository, progress=progress)
    result["cohort"] = bundle.get("generator", {})
    result["timing"]["cohortGenerationMs"] = round(generation_ms, 1)
    result["reproduce"] = (
        f"python scripts/run_benchmark.py --size {size} --seed {seed}"
    )
    return result
