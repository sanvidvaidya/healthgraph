"""
Healthcare Chaos Engineering & Edge-Case Generator.
Allows developers and healthtech teams to stress-test their FHIR pipelines
by simulating real-world dirty data patterns.
"""

from datetime import datetime, timezone
from typing import Dict, Any, List, Optional


CHAOS_SCENARIOS = {
    "MPI_MISMATCH": {
        "id": "MPI_MISMATCH",
        "name": "Master Patient Index (MPI) Collision",
        "description": "Swaps given/family names and modifies identifier authority to simulate disparate EHR registration discrepancy.",
        "sample": {
            "resourceType": "Patient",
            "id": "PAT-CHAOS-MPI",
            "identifier": [{"system": "http://hospital-b.org/mrn", "value": "MRN-DIFF-9812"}],
            "name": [{"use": "official", "family": "Eleanor", "given": ["Vance"]}],
            "gender": "female",
            "birthDate": "1958-04-12"
        },
        "impact": "Causes duplicate chart creation in downstream EHR if deterministic MPI matching is strict."
    },
    "TEMPORAL_INVERSION": {
        "id": "TEMPORAL_INVERSION",
        "name": "Retroactive Temporal Inversion",
        "description": "Observation effective date precedes the start of the encounter it references.",
        "sample": {
            "resourceType": "Observation",
            "id": "OBS-CHAOS-TEMPORAL",
            "status": "final",
            "code": {"coding": [{"system": "http://loinc.org", "code": "1558-6", "display": "Fasting Glucose"}]},
            "subject": {"reference": "Patient/PAT-VANCE-01"},
            "effectiveDateTime": "2023-01-15T08:00:00Z",
            "encounter": {"reference": "Encounter/ENC-VANCE-2023-03"},
            "valueQuantity": {"value": 138, "unit": "mg/dL"}
        },
        "impact": "Breaks clinical timeline sorting and causes episode-of-care attribution errors."
    },
    "DANGLING_PROVENANCE": {
        "id": "DANGLING_PROVENANCE",
        "name": "Dangling Prescriber Attribution",
        "description": "Medication order references non-existent practitioner identifier.",
        "sample": {
            "resourceType": "MedicationRequest",
            "id": "MED-CHAOS-DANGLING",
            "status": "active",
            "intent": "order",
            "medicationCodeableConcept": {"coding": [{"system": "http://www.nlm.nih.gov/research/umls/rxnorm", "code": "861004", "display": "metformin hydrochloride 1000 MG Oral Tablet"}]},
            "subject": {"reference": "Patient/PAT-VANCE-01"},
            "requester": {"reference": "Practitioner/PRAC-CHAOS-UNKNOWN"}
        },
        "impact": "Direct claim denial and prior-authorization rejection under CMS-0057-F."
    },
    "UNIT_MISMATCH": {
        "id": "UNIT_MISMATCH",
        "name": "Diagnostic Unit Mismatch (mmol/L vs mg/dL)",
        "description": "Blood glucose reported as 7.8 mmol/L without UCUM unit harmonization against standard mg/dL.",
        "sample": {
            "resourceType": "Observation",
            "id": "OBS-CHAOS-UNIT",
            "status": "final",
            "code": {"coding": [{"system": "http://loinc.org", "code": "1558-6", "display": "Glucose"}]},
            "subject": {"reference": "Patient/PAT-VANCE-01"},
            "effectiveDateTime": "2023-03-14T08:00:00Z",
            "valueQuantity": {"value": 7.8, "unit": "mmol/L", "system": "http://unitsofmeasure.org", "code": "mmol/L"}
        },
        "impact": "If downstream system naively checks threshold > 100, hypoglycemia false-alarm or missed diabetes diagnosis occurs."
    }
}


def get_chaos_scenarios() -> Dict[str, Any]:
    return CHAOS_SCENARIOS


# Context checks: the validator sees one resource alone, so these also get the repository.

# Mass/volume LOINC codes and their molar twins (checked against tx.fhir.org).
LOINC_UNIT_PROPERTY = {
    "1558-6": {"property": "Mass/volume", "units": {"mg/dL"}, "molarCode": "14771-0"},
    "2345-7": {"property": "Mass/volume", "units": {"mg/dL"}, "molarCode": "14749-6"},
}
MOLAR_UNITS = {"mmol/L", "umol/L"}
# Glucose: 1 mmol/L = 18.016 mg/dL (molar mass 180.16 g/mol).
GLUCOSE_MG_PER_MMOL = 18.016

REFERENCE_FIELDS = ("subject", "encounter", "requester", "performer", "recorder", "asserter")


def _parse_dt(value: Optional[str]) -> Optional[datetime]:
    """A time with no zone is read as UTC, so any two dates can be compared."""
    if not value or not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _obj(value: Any) -> Dict[str, Any]:
    """Records arrive unchecked: a field of the wrong kind reads as empty, and the validator reports it."""
    return value if isinstance(value, dict) else {}


def _objs(value: Any) -> List[Dict[str, Any]]:
    return [v for v in value if isinstance(v, dict)] if isinstance(value, list) else []


def _text(value: Any) -> str:
    return value.strip().lower() if isinstance(value, str) else ""


def _name_tokens(patient: Dict[str, Any]):
    name = (_objs(patient.get("name")) or [{}])[0]
    family = _text(name.get("family"))
    given = name.get("given")
    given = [_text(g) for g in given if _text(g)] if isinstance(given, list) else []
    return family, given


def _check_mpi(resource: Dict[str, Any], store: Dict[str, Dict[str, Any]]) -> List[Dict[str, Any]]:
    """A new Patient whose names are another patient's names, swapped."""
    findings = []
    family, given = _name_tokens(resource)
    if not family or not given:
        return findings
    own_systems = {i.get("system") for i in _objs(resource.get("identifier"))}
    for key, other in store.items():
        if other.get("resourceType") != "Patient" or other.get("id") == resource.get("id"):
            continue
        o_family, o_given = _name_tokens(other)
        swapped = family in o_given and o_family in given
        if not swapped:
            continue
        same_dob = bool(resource.get("birthDate")) and resource.get("birthDate") == other.get("birthDate")
        same_gender = resource.get("gender") == other.get("gender")
        if not (same_dob and same_gender):
            continue
        other_systems = {i.get("system") for i in _objs(other.get("identifier"))}
        findings.append({
            "scenario": "MPI_MISMATCH",
            "check": "Probable duplicate patient",
            "severity": "ERROR",
            "message": (
                f"Same birth date ({resource.get('birthDate')}) and gender as {key}, with the given and family "
                f"names swapped, under a different identifier system. Strict matching on name and MRN "
                f"would create a second chart."
            ),
            "evidence": {
                "matchedPatient": key,
                "birthDate": resource.get("birthDate"),
                "identifierSystems": sorted(s for s in own_systems if s),
                "matchedIdentifierSystems": sorted(s for s in other_systems if s),
            },
        })
    return findings


def _check_temporal(resource: Dict[str, Any], store: Dict[str, Dict[str, Any]]) -> List[Dict[str, Any]]:
    """An observation dated before the encounter it points to began."""
    ref = _obj(resource.get("encounter")).get("reference")
    effective = _parse_dt(resource.get("effectiveDateTime"))
    if not isinstance(ref, str) or not effective:
        return []
    encounter = store.get(ref)
    if not encounter:
        return []
    began = _obj(encounter.get("period")).get("start")
    start = _parse_dt(began)
    if not start:
        return []
    # A date with no time only says which day, so it is compared by day.
    by_day = "T" not in resource["effectiveDateTime"] or "T" not in began
    if (effective.date() >= start.date()) if by_day else (effective >= start):
        return []
    days = (start - effective).days
    return [{
        "scenario": "TEMPORAL_INVERSION",
        "check": "Effective date against encounter period",
        "severity": "ERROR",
        "message": (
            f"effectiveDateTime {resource.get('effectiveDateTime')} is {days} day(s) before {ref} started "
            f"({began})."
        ),
        "evidence": {"encounter": ref, "encounterStart": began,
                     "effectiveDateTime": resource.get("effectiveDateTime"), "daysBefore": days},
    }]


def _check_references(resource: Dict[str, Any], store: Dict[str, Dict[str, Any]]) -> List[Dict[str, Any]]:
    """References the repository cannot resolve."""
    findings = []
    for field in REFERENCE_FIELDS:
        value = resource.get(field)
        for item in value if isinstance(value, list) else [value]:
            ref = (item or {}).get("reference") if isinstance(item, dict) else None
            if not isinstance(ref, str) or ref.startswith("#") or "/" not in ref:
                continue
            if ref in store:
                continue
            findings.append({
                "scenario": "DANGLING_PROVENANCE" if ref.startswith("Practitioner/") else "DANGLING_REFERENCE",
                "check": "Reference resolution",
                "severity": "ERROR",
                "message": f"{field}.reference points to {ref}, which is not in the repository.",
                "evidence": {"path": field, "targetKey": ref},
            })
    return findings


def _check_units(resource: Dict[str, Any], store: Dict[str, Dict[str, Any]]) -> List[Dict[str, Any]]:
    """A molar unit on a LOINC code whose property is mass per volume."""
    if resource.get("resourceType") != "Observation":
        return []
    qty = _obj(resource.get("valueQuantity"))
    unit = qty.get("code") or qty.get("unit")
    for coding in _objs(_obj(resource.get("code")).get("coding")):
        if coding.get("system") != "http://loinc.org":
            continue
        rule = LOINC_UNIT_PROPERTY.get(coding.get("code"))
        if not rule or not unit or unit in rule["units"] or unit not in MOLAR_UNITS:
            continue
        value = qty.get("value")
        converted = round(value * GLUCOSE_MG_PER_MMOL, 1) if isinstance(value, (int, float)) and unit == "mmol/L" else None
        msg = (f"LOINC {coding.get('code')} is a {rule['property']} code ({', '.join(sorted(rule['units']))}), "
               f"but the value is in {unit}. A molar result belongs under LOINC {rule['molarCode']}.")
        if converted is not None:
            msg += f" {value} {unit} is {converted} mg/dL."
        return [{
            "scenario": "UNIT_MISMATCH",
            "check": "Unit against LOINC property",
            "severity": "ERROR",
            "message": msg,
            "evidence": {"loinc": coding.get("code"), "expectedUnits": sorted(rule["units"]),
                         "reportedUnit": unit, "reportedValue": value, "convertedMgPerDl": converted},
        }]
    return []


CONTEXT_CHECKS = (_check_mpi, _check_temporal, _check_references, _check_units)


def check_against_repository(resource: Dict[str, Any], store: Dict[str, Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Run every context check on one resource, with the repository it would join."""
    if not isinstance(resource, dict):
        return []
    findings: List[Dict[str, Any]] = []
    for check in CONTEXT_CHECKS:
        findings.extend(check(resource, store))
    return findings
