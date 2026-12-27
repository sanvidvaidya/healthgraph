"""
Clinical trial feasibility screening.

Each criterion is answered from the patient's own records, one at a time, and
the reason given back is the record that decided it. No patient is matched or
excluded by id.
"""

import datetime
from typing import Any, Callable, Dict, List, Optional


def _codes(concept: Dict[str, Any]) -> List[str]:
    return [c.get("code", "") for c in (concept or {}).get("coding", [])]


def _text(concept: Dict[str, Any]) -> str:
    if not concept:
        return ""
    if concept.get("text"):
        return concept["text"]
    return next((c.get("display", "") for c in concept.get("coding", [])), "")


def _when(resource: Dict[str, Any]) -> str:
    for key in ("effectiveDateTime", "onsetDateTime", "authoredOn", "performedDateTime", "recordedDate"):
        if resource.get(key):
            return str(resource[key])
    period = resource.get("performedPeriod") or resource.get("period") or {}
    return str(period.get("start", ""))


def _as_date(value: str) -> Optional[datetime.date]:
    try:
        return datetime.date.fromisoformat(str(value)[:10])
    except (ValueError, TypeError):
        return None


class _Record:
    """Everything one patient has, read once."""

    def __init__(self, repository, patient: Dict[str, Any]):
        self.patient = patient
        self.id = patient.get("id")
        names = patient.get("name") or [{}]
        self.name = f"{' '.join(names[0].get('given', []))} {names[0].get('family', '')}".strip() or self.id
        self.conditions = repository.list_resources(resource_type="Condition", patient_id=self.id) or []
        self.observations = repository.list_resources(resource_type="Observation", patient_id=self.id) or []
        self.medications = repository.list_resources(resource_type="MedicationRequest", patient_id=self.id) or []
        self.procedures = repository.list_resources(resource_type="Procedure", patient_id=self.id) or []
        dates = [d for d in (_as_date(_when(r)) for r in self.conditions + self.observations + self.procedures) if d]
        # Ages and windows are measured against the newest record, so screening
        # results do not drift as real time passes.
        self.reference_date = max(dates) if dates else datetime.date.today()

    def age(self) -> Optional[int]:
        born = _as_date(self.patient.get("birthDate", ""))
        if not born:
            return None
        ref = self.reference_date
        return ref.year - born.year - ((ref.month, ref.day) < (born.month, born.day))

    def condition(self, *prefixes: str) -> Optional[Dict[str, Any]]:
        for cond in self.conditions:
            if any(code.startswith(prefixes) for code in _codes(cond.get("code", {}))):
                return cond
        return None

    def latest_value(self, loinc: str) -> Optional[Dict[str, Any]]:
        found = [o for o in self.observations if loinc in _codes(o.get("code", {}))]
        return max(found, key=_when) if found else None

    def medication(self, *words: str) -> Optional[Dict[str, Any]]:
        for med in self.medications:
            text = _text(med.get("medicationCodeableConcept", {})).lower()
            if any(word in text for word in words):
                return med
        return None

    def procedure(self, *words: str) -> Optional[Dict[str, Any]]:
        for proc in self.procedures:
            text = _text(proc.get("code", {})).lower()
            if any(word in text for word in words):
                return proc
        return None


def _age_between(low: int, high: int) -> Callable[[_Record], tuple]:
    def check(record: _Record) -> tuple:
        age = record.age()
        if age is None:
            return False, "No date of birth is recorded."
        return low <= age <= high, f"Age {age} at the latest record."
    return check


def _has_condition(prefixes, label: str, min_months: int = 0) -> Callable[[_Record], tuple]:
    def check(record: _Record) -> tuple:
        cond = record.condition(*prefixes)
        if not cond:
            return False, f"No {label} is recorded."
        onset = _as_date(_when(cond))
        if min_months and onset:
            months = (record.reference_date - onset).days / 30.44
            if months < min_months:
                return False, f"{label} recorded only {round(months)} months ago; {min_months} are required."
            return True, f"{label} recorded {round(months)} months ago (Condition/{cond.get('id')})."
        return True, f"{label} recorded in Condition/{cond.get('id')}."
    return check


def _value_between(loinc: str, low: float, high: float, label: str) -> Callable[[_Record], tuple]:
    def check(record: _Record) -> tuple:
        obs = record.latest_value(loinc)
        if not obs:
            return False, f"No {label} result is recorded."
        value = obs.get("valueQuantity", {}).get("value")
        if value is None:
            return False, f"The latest {label} has no value."
        inside = low <= value <= high
        return inside, f"Latest {label} is {value} (needs {low} to {high})."
    return check


def _value_below(loinc: str, limit: float, label: str) -> Callable[[_Record], tuple]:
    def check(record: _Record) -> tuple:
        obs = record.latest_value(loinc)
        if not obs:
            return False, f"No {label} result is recorded."
        value = obs.get("valueQuantity", {}).get("value")
        return (value is not None and value < limit), f"Latest {label} is {value} (excluded below {limit})."
    return check


def _event_within_days(prefixes, days: int, label: str) -> Callable[[_Record], tuple]:
    def check(record: _Record) -> tuple:
        cond = record.condition(*prefixes)
        if not cond:
            return False, f"No {label} is recorded."
        onset = _as_date(_when(cond))
        if not onset:
            return False, f"{label} is recorded without a date."
        age_days = (record.reference_date - onset).days
        return age_days <= days, f"{label} was {age_days} days before the latest record (excluded within {days})."
    return check


def _has_medication(words, label: str) -> Callable[[_Record], tuple]:
    def check(record: _Record) -> tuple:
        med = record.medication(*words)
        if not med:
            return False, f"No {label} prescription is on file."
        return True, f"{_text(med.get('medicationCodeableConcept', {}))} is prescribed."
    return check


def _has_procedure(words, label: str) -> Callable[[_Record], tuple]:
    def check(record: _Record) -> tuple:
        proc = record.procedure(*words)
        if not proc:
            return False, f"No {label} is recorded."
        return True, f"{_text(proc.get('code', {}))} on {_when(proc)[:10]}."
    return check


LOINC_HBA1C = "4548-4"
LOINC_EGFR = "33914-3"

DEFAULT_TRIAL_PROTOCOLS = [
    {
        "id": "TRIAL-DIAB-CKD-2026",
        "title": "Phase III Renal Outcomes Study with SGLT2/GLP-1 Co-Therapy",
        "sponsor": "Global Biopharma Clinical Research",
        "phase": "Phase 3",
        "therapeuticArea": "Endocrinology & Nephrology",
        "inclusionCriteria": [
            {"id": "INC-1", "description": "Age 40 to 80 years old", "check": _age_between(40, 80)},
            {"id": "INC-2", "description": "Documented Type 2 Diabetes for >= 12 months",
             "check": _has_condition(("E11",), "type 2 diabetes", min_months=12)},
            {"id": "INC-3", "description": "Latest HbA1c between 7.0% and 10.5%",
             "check": _value_between(LOINC_HBA1C, 7.0, 10.5, "HbA1c")},
            {"id": "INC-4", "description": "Latest eGFR between 30 and 75 mL/min/1.73m2",
             "check": _value_between(LOINC_EGFR, 30.0, 75.0, "eGFR")},
        ],
        "exclusionCriteria": [
            {"id": "EXC-1", "description": "End-stage renal disease (eGFR < 30)",
             "check": _value_below(LOINC_EGFR, 30.0, "eGFR")},
            {"id": "EXC-2", "description": "Acute coronary syndrome within 90 days",
             "check": _event_within_days(("I21",), 90, "heart attack")},
        ],
    },
    {
        "id": "TRIAL-CARD-RECOVERY-04",
        "title": "Longitudinal Post-Revascularization Dual Antiplatelet & Lipid Surveillance",
        "sponsor": "Cardiovascular Outcomes Consortium",
        "phase": "Phase 4",
        "therapeuticArea": "Cardiology",
        "inclusionCriteria": [
            {"id": "INC-1", "description": "History of myocardial infarction",
             "check": _has_condition(("I21",), "heart attack")},
            {"id": "INC-2", "description": "Documented CABG or PCI procedure",
             "check": _has_procedure(("bypass", "angioplasty", "stent"), "revascularisation procedure")},
            {"id": "INC-3", "description": "Documented statin prescription",
             "check": _has_medication(("statin", "atorvastatin", "rosuvastatin", "simvastatin", "pravastatin"), "statin")},
        ],
        "exclusionCriteria": [
            {"id": "EXC-1", "description": "Uncontrolled asthma / severe bronchospasm",
             "check": _has_condition(("J45",), "asthma")},
        ],
    },
]


def _public_protocol(trial: Dict[str, Any]) -> Dict[str, Any]:
    """The protocol without the Python callables, so it can be sent as JSON."""
    return {
        **{k: v for k, v in trial.items() if k not in ("inclusionCriteria", "exclusionCriteria")},
        "inclusionCriteria": [{"id": c["id"], "description": c["description"]} for c in trial["inclusionCriteria"]],
        "exclusionCriteria": [{"id": c["id"], "description": c["description"]} for c in trial["exclusionCriteria"]],
    }


def screen_patient_for_trial(record: _Record, trial: Dict[str, Any]) -> Dict[str, Any]:
    """Runs every criterion of one trial against one patient's records."""
    inclusion = []
    for criterion in trial["inclusionCriteria"]:
        met, reason = criterion["check"](record)
        inclusion.append({"id": criterion["id"], "description": criterion["description"], "met": met, "reason": reason})

    exclusion = []
    for criterion in trial["exclusionCriteria"]:
        triggered, reason = criterion["check"](record)
        exclusion.append({"id": criterion["id"], "description": criterion["description"], "triggered": triggered, "reason": reason})

    unmet = [c for c in inclusion if not c["met"]]
    hit = [c for c in exclusion if c["triggered"]]
    eligible = not unmet and not hit

    if eligible:
        rationale = "Meets every inclusion criterion and triggers no exclusion."
    elif hit:
        rationale = "Excluded: " + "; ".join(c["reason"] for c in hit)
    else:
        rationale = "Does not meet: " + "; ".join(c["reason"] for c in unmet)

    return {
        "patientId": record.id,
        "name": record.name,
        "isEligible": eligible,
        "rationale": rationale,
        "inclusion": inclusion,
        "exclusion": exclusion,
    }


def screen_cohort_for_trials(repository) -> List[Dict[str, Any]]:
    """Screens every patient in the bundle against every protocol."""
    patients = repository.list_resources(resource_type="Patient") or []
    records = [_Record(repository, p) for p in patients]

    results = []
    for trial in DEFAULT_TRIAL_PROTOCOLS:
        screened = [screen_patient_for_trial(record, trial) for record in records]
        matched = [s for s in screened if s["isEligible"]]
        excluded = [s for s in screened if not s["isEligible"]]
        results.append({
            "trial": _public_protocol(trial),
            "totalEvaluated": len(records),
            "eligibleCount": len(matched),
            "excludedCount": len(excluded),
            "eligiblePatients": matched,
            "excludedPatients": excluded,
        })
    return results
