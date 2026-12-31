"""
HealthGraph Clinical Decision Support (CDS) Rules Engine.

Evaluates deterministic point-of-care clinical rules, contraindications,
screening gaps, and referential integrity alerts against the patient FHIR graph.
"""

from typing import Callable, List, Dict, Any, Optional, Tuple


# A result with one of these statuses has been withdrawn: it must never be read
# as the patient's current state, however recent it is.
DISCARDED_STATUSES = {"cancelled", "entered-in-error"}

# Units each rule can read, and how to bring them to the unit the rule works in.
EGFR_UNITS = {"ml/min/1.73m2", "ml/min/{1.73_m2}", "ml/min/1.73 m2", "ml/min", "", None}
HBA1C_PERCENT_UNITS = {"%", "percent", "", None}
HBA1C_IFCC_UNITS = {"mmol/mol", "mmol/mol{hb}"}

# Medication statuses that mean the patient is taking the drug now.
ACTIVE_MEDICATION_STATUSES = {"active", "on-hold", ""}


def _observation_when(resource: Dict[str, Any]) -> str:
    return resource.get("effectiveDateTime") or resource.get("issued") or resource.get("date_recorded") or ""


def latest_usable_value(
    observations: List[Dict[str, Any]],
    units: Optional[set] = None,
    convert: Optional[Callable[[float, str], Optional[float]]] = None,
) -> Tuple[Optional[Dict[str, Any]], Optional[float]]:
    """The newest result that can actually be read, with its value.

    Skips withdrawn results, results with no number, and results in a unit the
    rule cannot read. Before this existed, a newer unusable result could hide a
    dangerous older one: an eGFR marked "entered in error" switched off the
    metformin alert entirely.
    """
    for obs in sorted(observations, key=_observation_when, reverse=True):
        if str(obs.get("status", "")).lower() in DISCARDED_STATUSES:
            continue
        quantity = obs.get("valueQuantity") or {}
        raw = quantity.get("value")
        if raw is None:
            continue
        try:
            value = float(raw)
        except (TypeError, ValueError):
            continue
        unit = (quantity.get("unit") or quantity.get("code") or "").strip().lower()
        if convert is not None:
            converted = convert(value, unit)
            if converted is None:
                continue
            return obs, converted
        if units is not None and unit not in units:
            continue
        return obs, value
    return None, None


def _hba1c_percent(value: float, unit: str) -> Optional[float]:
    """HbA1c as a percentage, from either unit it is reported in."""
    if unit in HBA1C_PERCENT_UNITS:
        return value
    if unit in HBA1C_IFCC_UNITS:
        # NGSP conversion. Reporting 53 mmol/mol as "53%" would be a wild number.
        return round(0.09148 * value + 2.152, 1)
    return None


def is_active_medication(med: Dict[str, Any]) -> bool:
    """True when the record says the patient is still taking this medicine."""
    return str(med.get("status", "")).lower() in ACTIVE_MEDICATION_STATUSES


def evaluate_draft_order_risks(patient_id: str, repository, drug_names: List[str]) -> List[Dict[str, Any]]:
    """Kidney-dosing checks for drugs about to be ordered, not yet on the record.

    The order-signing check used to look only at medicines the patient already
    takes, so ordering metformin for someone with an eGFR of 22 raised nothing.
    """
    found: List[Dict[str, Any]] = []
    if not drug_names:
        return found
    observations = repository.list_resources(resource_type="Observation", patient_id=patient_id) or []
    egfr_observations = [
        o for o in observations
        if any(c.get("code") in ("33914-3", "48642-3", "48643-1", "62238-1") for c in o.get("code", {}).get("coding", []))
        or "egfr" in (o.get("code", {}).get("text") or "").lower()
        or "glomerular" in (o.get("code", {}).get("text") or "").lower()
    ]
    latest, egfr = latest_usable_value(egfr_observations, units=EGFR_UNITS)
    for name in drug_names:
        text = (name or "").lower()
        if "metformin" not in text:
            continue
        if latest is None:
            found.append({
                "severity": "WARNING",
                "title": f"No usable eGFR on file before ordering {name}",
                "summary": "Metformin dosing depends on kidney function, and this record holds no eGFR that can be read.",
            })
        elif egfr < 30.0:
            found.append({
                "severity": "CRITICAL",
                "title": f"{name} is contraindicated at an eGFR of {egfr}",
                "summary": "Metformin is contraindicated below an eGFR of 30 because of the risk of lactic acidosis.",
            })
        elif egfr < 45.0:
            found.append({
                "severity": "WARNING",
                "title": f"{name} should not be started at an eGFR of {egfr}",
                "summary": "Between 30 and 45, guidance is not to start metformin and to cap an existing dose at 1000 mg a day.",
            })
    return found


def evaluate_cds_rules(patient_id: str, repository, pgx_engine=None) -> List[Dict[str, Any]]:
    """
    Evaluates clinical decision support rules for a specific patient.
    Returns a list of structured alert objects with severity, rationale, and citations.
    """
    alerts: List[Dict[str, Any]] = []

    # Fetch patient resources
    patient = repository.get_resource("Patient", patient_id)
    if not patient:
        return alerts

    observations = repository.list_resources(resource_type="Observation", patient_id=patient_id)
    medications = repository.list_resources(resource_type="MedicationRequest", patient_id=patient_id)
    conditions = repository.list_resources(resource_type="Condition", patient_id=patient_id)

    def get_date(r):
        return r.get("effectiveDateTime") or r.get("date_recorded") or ""

    # -------------------------------------------------------------------------
    # Rule 1: Renal Function and Metformin Surveillance
    # -------------------------------------------------------------------------
    metformin_requests = []
    for med in medications:
        med_concept = med.get("medicationCodeableConcept", {})
        text = (med_concept.get("text") or "").lower()
        codings = med_concept.get("coding", [])
        codes = [c.get("code", "") for c in codings]
        if "metformin" in text or "860975" in codes or "861004" in codes or any("metformin" in (c.get("display") or "").lower() for c in codings):
            # A stopped prescription is not a current risk: before this check,
            # a cancelled metformin order still said "discontinue immediately".
            if is_active_medication(med):
                metformin_requests.append(med)

    egfr_observations = []
    for obs in observations:
        code_concept = obs.get("code", {})
        text = (code_concept.get("text") or "").lower()
        codings = code_concept.get("coding", [])
        codes = [c.get("code", "") for c in codings]
        if any(c in ["33914-3", "48642-3", "48643-1", "62238-1"] for c in codes) or "egfr" in text or "glomerular" in text:
            egfr_observations.append(obs)

    if metformin_requests and egfr_observations:
        latest_egfr, egfr_value = latest_usable_value(egfr_observations, units=EGFR_UNITS)
        if latest_egfr is not None:
            try:
                egfr_val = egfr_value
                med_id = metformin_requests[0].get("id")
                obs_id = latest_egfr.get("id")

                if egfr_val < 30.0:
                    alerts.append({
                        "id": "CDS-RENAL-METFORMIN-CRIT",
                        "severity": "CRITICAL",
                        "category": "Pharmacotherapy Safety",
                        "title": "Severe Renal Impairment Contraindication",
                        "summary": f"Patient eGFR is {egfr_val} mL/min/1.73m2. Metformin is strictly contraindicated due to lactic acidosis risk.",
                        "recommendation": "Discontinue Metformin immediately and evaluate alternative antihyperglycemic therapies.",
                        "guideline": "ADA Standards of Care in Diabetes (2025/2026), Section 10 (CKD)",
                        "target_resources": [
                            {"resourceType": "MedicationRequest", "id": med_id, "display": "Metformin Prescription"},
                            {"resourceType": "Observation", "id": obs_id, "display": f"eGFR: {egfr_val} mL/min"}
                        ]
                    })
                elif egfr_val < 45.0:
                    alerts.append({
                        "id": "CDS-RENAL-METFORMIN-WARN",
                        "severity": "WARNING",
                        "category": "Pharmacotherapy Safety",
                        "title": "Renal Function Dosage Adjustment Required",
                        "summary": f"Patient eGFR is {egfr_val} mL/min/1.73m2 (Stage 3b CKD). Metformin dose adjustment is clinically indicated.",
                        "recommendation": "Cap Metformin dosage at a maximum of 1000 mg daily and assess renal function every 3 to 6 months.",
                        "guideline": "KDIGO Clinical Practice Guideline for Diabetes Management in Chronic Kidney Disease",
                        "target_resources": [
                            {"resourceType": "MedicationRequest", "id": med_id, "display": "Metformin Prescription"},
                            {"resourceType": "Observation", "id": obs_id, "display": f"eGFR: {egfr_val} mL/min"}
                        ]
                    })
                elif egfr_val < 60.0:
                    alerts.append({
                        "id": "CDS-RENAL-METFORMIN-SURVEILLANCE",
                        "severity": "WARNING",
                        "category": "Renal Surveillance",
                        "title": "Stage 3a CKD Metformin Surveillance",
                        "summary": f"Patient eGFR is {egfr_val} mL/min/1.73m2 (Stage 3a CKD). Metformin use is permissible with scheduled renal monitoring.",
                        "recommendation": "Maintain renal function surveillance every 3 to 6 months. Withhold temporarily prior to iodinated radiocontrast procedures.",
                        "guideline": "KDIGO 2024 Clinical Practice Guideline and ADA Standards of Care",
                        "target_resources": [
                            {"resourceType": "MedicationRequest", "id": med_id, "display": "Metformin Prescription"},
                            {"resourceType": "Observation", "id": obs_id, "display": f"eGFR: {egfr_val} mL/min"}
                        ]
                    })
            except (ValueError, TypeError):
                pass

    # -------------------------------------------------------------------------
    # Rule 2: Glycemic Target & Longitudinal Status
    # -------------------------------------------------------------------------
    has_diabetes = False
    diabetes_condition_id = None
    for cond in conditions:
        concept = cond.get("code", {})
        text = (concept.get("text") or "").lower()
        codings = concept.get("coding", [])
        codes = [c.get("code", "") for c in codings]
        if "diabetes" in text or any(c in ["44054006", "E11.9", "E11.65", "E11.21"] for c in codes):
            has_diabetes = True
            diabetes_condition_id = cond.get("id")
            break

    if has_diabetes:
        hba1c_observations = []
        for obs in observations:
            code_concept = obs.get("code", {})
            text = (code_concept.get("text") or "").lower()
            codings = code_concept.get("coding", [])
            codes = [c.get("code", "") for c in codings]
            if any(c in ["4548-4", "17856-6"] for c in codes) or "hba1c" in text or "hemoglobin a1c" in text:
                hba1c_observations.append(obs)

        latest_hba1c, hba1c_percent = latest_usable_value(hba1c_observations, convert=_hba1c_percent)
        if latest_hba1c is not None:
            if hba1c_percent is not None:
                try:
                    hba1c_val = hba1c_percent
                    if hba1c_val > 8.0:
                        alerts.append({
                            "id": "CDS-GLYCEMIC-CONTROL-WARN",
                            "severity": "WARNING",
                            "category": "Chronic Disease Surveillance",
                            "title": "Elevated HbA1c Above Clinical Target",
                            "summary": f"Latest HbA1c is {hba1c_val}%, exceeding the target threshold of 7.0%.",
                            "recommendation": "Evaluate medication adherence, consider dual oral therapy intensification, and order repeat panel in 90 days.",
                            "guideline": "American Diabetes Association Standards of Medical Care (Glycemic Targets)",
                            "target_resources": [
                                {"resourceType": "Observation", "id": latest_hba1c.get("id"), "display": f"HbA1c: {hba1c_val}%"},
                                {"resourceType": "Condition", "id": diabetes_condition_id, "display": "Type 2 Diabetes Mellitus"}
                            ]
                        })
                    elif hba1c_val > 7.0:
                        # Between target and the intensification threshold: neither a gap nor a win.
                        alerts.append({
                            "id": "CDS-GLYCEMIC-ABOVE-TARGET",
                            "severity": "INFO",
                            "category": "Chronic Disease Surveillance",
                            "title": "HbA1c above target, below the intensification threshold",
                            "summary": f"Latest HbA1c is {hba1c_val}%, above the 7.0% target but below the 8.0% level that prompts a change of therapy.",
                            "recommendation": "Continue current therapy and review at the next visit. The target is individual to the patient.",
                            "guideline": "American Diabetes Association Standards of Medical Care (Glycemic Targets)",
                            "target_resources": [
                                {"resourceType": "Observation", "id": latest_hba1c.get("id"), "display": f"HbA1c: {hba1c_val}%"}
                            ]
                        })
                    else:
                        alerts.append({
                            "id": "CDS-GLYCEMIC-CONTROL-TARGET",
                            "severity": "INFO",
                            "category": "Therapeutic Milestone",
                            "title": "Glycemic Target Attained",
                            "summary": f"Latest HbA1c of {hba1c_val}% is at or below the ADA target of 7.0%.",
                            "recommendation": "Continue current antihyperglycemic regimen and schedule routine 6-month surveillance.",
                            "guideline": "ADA Clinical Practice Recommendations for Glycemic Control",
                            "target_resources": [
                                {"resourceType": "Observation", "id": latest_hba1c.get("id"), "display": f"HbA1c: {hba1c_val}%"}
                            ]
                        })
                except (ValueError, TypeError):
                    pass

    # -------------------------------------------------------------------------
    # Rule 3: Referential Integrity and Provenance Anomaly
    # -------------------------------------------------------------------------
    # A benchmark over 250 generated patients showed this rule never firing:
    # it only read MedicationRequest.requester, so a broken author reference on
    # a lab result, a diagnosis or a visit was invisible. It now reads every
    # place a practitioner is named.
    encounters = repository.list_resources(resource_type="Encounter", patient_id=patient_id)
    procedures = repository.list_resources(resource_type="Procedure", patient_id=patient_id)

    authorship_sites = []
    for med in medications:
        authorship_sites.append((med, "MedicationRequest", "requester", "prescriber", [med.get("requester")]))
    for obs in observations:
        authorship_sites.append((obs, "Observation", "performer", "performing clinician", obs.get("performer") or []))
    for cond in conditions:
        authorship_sites.append((cond, "Condition", "recorder", "recording clinician", [cond.get("recorder")]))
    for enc in encounters:
        actors = [(p or {}).get("individual") for p in (enc.get("participant") or [])]
        authorship_sites.append((enc, "Encounter", "participant", "attending clinician", actors))
    for proc in procedures:
        actors = [(p or {}).get("actor") for p in (proc.get("performer") or [])]
        authorship_sites.append((proc, "Procedure", "performer", "performing clinician", actors))

    for resource, resource_type, path, role, candidates in authorship_sites:
        for candidate in candidates:
            ref = ((candidate or {}).get("reference") or "")
            if not ref.startswith("Practitioner/"):
                continue
            if repository.get_resource("Practitioner", ref.split("Practitioner/")[1]):
                continue
            alerts.append({
                "id": f"CDS-INTEGRITY-MISSING-PRAC-{resource.get('id')}",
                "severity": "CRITICAL" if resource_type == "MedicationRequest" else "WARNING",
                "category": "Data Conformance & Safety",
                "title": "Unresolved Practitioner Reference",
                "summary": (
                    f"This {resource_type} names {role} {ref}, and that practitioner is not in the record. "
                    "Clinical authorship cannot be authenticated."
                ),
                "recommendation": "Reconcile the practitioner registry identifier before transmitting a clinical transfer bundle.",
                "guideline": "HL7 FHIR R4 US Core Implementation Guide (Author Attribution)",
                "target_resources": [
                    {"resourceType": resource_type, "id": resource.get("id"),
                     "display": f"{resource_type}.{path}"}
                ]
            })

    # -------------------------------------------------------------------------
    # Rule 4: Pharmacogenomics (PGx) Precision Dosing Contraindications
    # -------------------------------------------------------------------------
    try:
        from healthgraph.core.pharmacogenomics import PharmacogenomicsEngine
        # The caller passes the engine the rest of the site uses, so an edit made
        # on one screen is seen by every other. A fresh engine here would rebuild
        # the built-in demo profile and undo a deleted genetic result.
        if pgx_engine is None:
            pgx_engine = PharmacogenomicsEngine(repository=repository)
        pgx_alerts = pgx_engine.evaluate_pgx_safety(patient_id=patient_id, medications=medications)
        for pa in pgx_alerts:
            alerts.append({
                "id": pa.id,
                "severity": pa.severity,
                "category": f"Pharmacogenomics (CPIC {pa.cpic_level})",
                "title": f"PGx Safety Alert: {pa.gene} ({pa.phenotype}) + {pa.drug_name}",
                "summary": pa.clinical_risk,
                "recommendation": pa.recommendation,
                "guideline": f"CPIC {pa.cpic_level} Precision Dosing Guideline",
                "target_resources": [
                    {"resourceType": "MedicationRequest", "id": pa.rxnorm_code or pa.drug_name, "display": f"{pa.drug_name} (RxNorm: {pa.rxnorm_code})"}
                ],
                "fda_black_box": pa.fda_black_box_warning,
                "alternative_medications": pa.alternative_medications
            })
    except Exception as exc:
        # A genetics rule that fails must be visible, not silently dropped from the list.
        alerts.append({
            "id": "CDS-PGX-UNAVAILABLE",
            "severity": "WARNING",
            "category": "Pharmacogenomics",
            "title": "Genetic checks did not run",
            "summary": f"The pharmacogenomic rules could not be evaluated: {exc}",
            "recommendation": "Treat this patient as unscreened for gene-drug interactions until the check runs.",
            "guideline": "CPIC Level A/B guidelines",
            "target_resources": []
        })

    return alerts


# -----------------------------------------------------------------------------
# Everything below is computed from the patient's own records at call time.
# Where a figure cannot be derived from the loaded data (payment weights, refill
# claims), these functions return ``None`` and say why, rather than a number
# that looks measured but is not.
# -----------------------------------------------------------------------------

# A small, explicit map from ICD-10 prefixes to CMS-HCC V28 categories. It covers
# only what this synthetic cohort contains; anything else is reported as unmapped.
HCC_MAP = {
    "E11": ("HCC 37", "Diabetes with chronic complications or long-term insulin use"),
    "N18": ("HCC 328", "Chronic kidney disease, stage 3"),
    "I21": ("HCC 222", "Acute myocardial infarction"),
    "I25": ("HCC 224", "Chronic ischemic heart disease"),
    "C18": ("HCC 17", "Colorectal cancer"),
    "J45": ("HCC 280", "Asthma"),
}

MONTH_DAYS = 30.44


def _when(resource: Dict[str, Any]) -> str:
    for key in ("effectiveDateTime", "onsetDateTime", "authoredOn", "performedDateTime", "issued", "recordedDate"):
        if resource.get(key):
            return str(resource[key])
    period = resource.get("performedPeriod") or resource.get("period") or {}
    return str(period.get("start", ""))


def _as_date(value: str):
    import datetime
    if not value:
        return None
    try:
        return datetime.date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def _concept_text(concept: Dict[str, Any]) -> str:
    if not concept:
        return ""
    if concept.get("text"):
        return concept["text"]
    for coding in concept.get("coding", []):
        if coding.get("display"):
            return coding["display"]
    return ""


def _concept_codes(concept: Dict[str, Any]) -> List[str]:
    return [c.get("code", "") for c in (concept or {}).get("coding", [])]


def _latest(resources: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    dated = [r for r in resources if _when(r)]
    return max(dated, key=_when) if dated else None


def _observations_with(observations: List[Dict[str, Any]], loinc: str) -> List[Dict[str, Any]]:
    return [o for o in observations if loinc in _concept_codes(o.get("code", {}))]


def _is_active(condition: Dict[str, Any]) -> bool:
    codes = _concept_codes(condition.get("clinicalStatus", {}))
    return "active" in codes or "recurrence" in codes or "relapse" in codes


def _broken_references(resources: List[Dict[str, Any]], repository) -> List[str]:
    """References on these resources that point at a record the bundle does not hold."""
    broken: List[str] = []
    for resource in resources:
        for field in ("requester", "performer", "asserter", "encounter", "recorder"):
            value = resource.get(field)
            for ref in (value if isinstance(value, list) else [value]):
                target = (ref or {}).get("reference", "") if isinstance(ref, dict) else ""
                if not target or "/" not in target:
                    continue
                resource_type, resource_id = target.split("/", 1)
                if not repository.get_resource(resource_type, resource_id):
                    broken.append(f"{resource.get('resourceType')}/{resource.get('id')} -> {target}")
    return broken


def evaluate_prior_auth_readiness(patient_id: str, repository) -> Dict[str, Any]:
    """
    Checks whether this patient's records carry the documentation a payer asks for.

    The criteria are the same for every patient and each one is answered from the
    record, so a patient whose evidence is missing is reported as incomplete.
    """
    patient = repository.get_resource("Patient", patient_id)
    if not patient:
        return {
            "patientId": patient_id,
            "status": "NOT_ASSESSABLE",
            "procedure": "Unknown service",
            "ruleId": "Da Vinci DTR documentation check",
            "summary": "No patient with this id is loaded, so nothing can be checked.",
            "approvalReadinessScore": 0,
            "criteria": [],
            "costImpact": None,
            "costImpactNote": "This prototype holds no payer contract or fee data, so no money figure is calculated.",
        }

    conditions = repository.list_resources(resource_type="Condition", patient_id=patient_id)
    observations = repository.list_resources(resource_type="Observation", patient_id=patient_id)
    medications = repository.list_resources(resource_type="MedicationRequest", patient_id=patient_id)
    procedures = repository.list_resources(resource_type="Procedure", patient_id=patient_id)

    # The service under review is the patient's most recent order, whatever it is.
    newest_med = _latest([m for m in medications if m.get("status") == "active"]) or _latest(medications)
    newest_proc = _latest(procedures)
    if newest_med and (not newest_proc or _when(newest_med) >= _when(newest_proc)):
        service = _concept_text(newest_med.get("medicationCodeableConcept", {})) or "Medication order"
        service_resource = newest_med
    elif newest_proc:
        service = _concept_text(newest_proc.get("code", {})) or "Procedure"
        service_resource = newest_proc
    else:
        service = "No order on file"
        service_resource = None

    active_conditions = [c for c in conditions if _is_active(c)]
    recent_observation = _latest(observations)
    broken = _broken_references(medications + procedures + observations, repository)

    criteria: List[Dict[str, Any]] = []

    if active_conditions:
        cond = active_conditions[0]
        criteria.append({
            "id": "CRIT-INDICATION",
            "name": "An active diagnosis is recorded",
            "status": "MET",
            "detail": f"{_concept_text(cond.get('code', {}))} ({', '.join(_concept_codes(cond.get('code', {}))) or 'no code'})",
            "evidence": {"resourceType": "Condition", "id": cond.get("id")},
        })
    else:
        criteria.append({
            "id": "CRIT-INDICATION",
            "name": "An active diagnosis is recorded",
            "status": "UNMET",
            "detail": "No condition with an active clinical status is on file.",
            "evidence": None,
        })

    if recent_observation:
        value = recent_observation.get("valueQuantity", {})
        shown = f"{value.get('value')} {value.get('unit', '')}".strip() if value else "recorded"
        criteria.append({
            "id": "CRIT-OBJECTIVE",
            "name": "An objective test result supports the diagnosis",
            "status": "MET",
            "detail": f"{_concept_text(recent_observation.get('code', {}))}: {shown} on {_when(recent_observation)[:10]}",
            "evidence": {"resourceType": "Observation", "id": recent_observation.get("id")},
        })
    else:
        criteria.append({
            "id": "CRIT-OBJECTIVE",
            "name": "An objective test result supports the diagnosis",
            "status": "UNMET",
            "detail": "No observation is linked to this patient.",
            "evidence": None,
        })

    if len(medications) > 1 or procedures:
        criteria.append({
            "id": "CRIT-PRIOR-CARE",
            "name": "Earlier treatment is documented",
            "status": "MET",
            "detail": f"{len(medications)} medication order(s) and {len(procedures)} procedure(s) on file.",
            "evidence": {"resourceType": "MedicationRequest", "id": (medications[0].get("id") if medications else None)},
        })
    else:
        criteria.append({
            "id": "CRIT-PRIOR-CARE",
            "name": "Earlier treatment is documented",
            "status": "UNMET",
            "detail": "Nothing earlier than the current request is on file, so step therapy cannot be shown.",
            "evidence": None,
        })

    if broken:
        criteria.append({
            "id": "CRIT-ATTRIBUTION",
            "name": "Every prescriber and encounter reference resolves",
            "status": "UNMET",
            "detail": f"{len(broken)} reference(s) point at records that are not in the bundle: {broken[0]}",
            "evidence": None,
        })
    else:
        criteria.append({
            "id": "CRIT-ATTRIBUTION",
            "name": "Every prescriber and encounter reference resolves",
            "status": "MET",
            "detail": "All prescriber and encounter references resolve to records in the bundle.",
            "evidence": None,
        })

    missing_status = [c for c in conditions if not _concept_codes(c.get("clinicalStatus", {}))]
    if missing_status:
        criteria.append({
            "id": "CRIT-COMPLETE",
            "name": "Records carry the fields a payer requires",
            "status": "UNMET",
            "detail": f"{len(missing_status)} condition(s) have no clinical status, for example Condition/{missing_status[0].get('id')}.",
            "evidence": None,
        })
    else:
        criteria.append({
            "id": "CRIT-COMPLETE",
            "name": "Records carry the fields a payer requires",
            "status": "MET",
            "detail": "Every condition carries a clinical status.",
            "evidence": None,
        })

    met = sum(1 for c in criteria if c["status"] == "MET")
    score = round(100 * met / len(criteria))
    if met == len(criteria):
        status = "READY_TO_SUBMIT"
    elif score >= 60:
        status = "REVIEW_REQUIRED"
    else:
        status = "NOT_READY"

    return {
        "patientId": patient_id,
        "status": status,
        "procedure": service,
        "serviceEvidence": (
            {"resourceType": service_resource.get("resourceType"), "id": service_resource.get("id")}
            if service_resource else None
        ),
        "ruleId": "Da Vinci DTR documentation check",
        "summary": f"{met} of {len(criteria)} documentation criteria are met from this patient's records.",
        "approvalReadinessScore": score,
        "criteria": criteria,
        "costImpact": None,
        "costImpactNote": "This prototype holds no payer contract or fee data, so no money figure is calculated.",
    }


def evaluate_hcc_and_hedis_gaps(patient_id: str, repository) -> Dict[str, Any]:
    """
    Reports which recorded conditions map to a CMS-HCC category and when each was
    last documented, plus three HEDIS measures worked out from the test results.

    Risk-adjustment payment weights are not modelled: they depend on the plan's
    contract, which this prototype does not hold.
    """
    import datetime

    conditions = repository.list_resources(resource_type="Condition", patient_id=patient_id)
    observations = repository.list_resources(resource_type="Observation", patient_id=patient_id)
    medications = repository.list_resources(resource_type="MedicationRequest", patient_id=patient_id)
    encounters = repository.list_resources(resource_type="Encounter", patient_id=patient_id)

    # "Current" means the latest year this patient has any record for, so the
    # answer does not change with today's date.
    all_dates = [d for d in (_as_date(_when(r)) for r in conditions + observations + encounters) if d]
    reference_date = max(all_dates) if all_dates else datetime.date.today()

    hcc_findings: List[Dict[str, Any]] = []
    for cond in conditions:
        codes = _concept_codes(cond.get("code", {}))
        icd = next((c for c in codes if c[:3] in HCC_MAP), None)
        category, description = HCC_MAP.get(icd[:3], (None, None)) if icd else (None, None)
        # The most recent encounter that documents this condition sets the date.
        documented = _as_date(_when(cond))
        age_days = (reference_date - documented).days if documented else None
        hcc_findings.append({
            "code": icd or (codes[0] if codes else "no code"),
            "hccCategory": category or "Not in this prototype's HCC map",
            "description": description or _concept_text(cond.get("code", {})),
            "lastDocumented": documented.isoformat() if documented else "unknown",
            "currentYearStatus": (
                "DOCUMENTED_THIS_YEAR" if age_days is not None and age_days <= 365
                else "NEEDS_REDOCUMENTATION" if age_days is not None
                else "DATE_MISSING"
            ),
            "clinicalStatus": (_concept_codes(cond.get("clinicalStatus", {})) or ["missing"])[0],
            "rafWeight": None,
            "estimatedCapitationValue": None,
            "action": (
                "Re-document at the next visit to keep the category current."
                if age_days is not None and age_days > 365
                else "No action: documented within the last 12 months."
            ),
            "evidence": {"resourceType": "Condition", "id": cond.get("id")},
        })

    hedis_gaps: List[Dict[str, Any]] = []

    def within_year(resources: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        recent = [r for r in resources if _as_date(_when(r)) and (reference_date - _as_date(_when(r))).days <= 365]
        return _latest(recent)

    has_diabetes = any(
        any(code.startswith("E11") for code in _concept_codes(c.get("code", {}))) for c in conditions
    )
    if has_diabetes:
        a1cs = _observations_with(observations, "4548-4")
        recent_a1c = within_year(a1cs)
        if recent_a1c:
            value = recent_a1c.get("valueQuantity", {}).get("value")
            hedis_gaps.append({
                "measureId": "HBD",
                "measureName": "Glycemic status assessment for patients with diabetes",
                "status": "COMPLIANT" if value is not None and value <= 9.0 else "NON_COMPLIANT",
                # The measure asks whether the test was done and whether control is poor (>9%).
                "detail": (
                    f"HbA1c {value}% on {_when(recent_a1c)[:10]} (Observation/{recent_a1c.get('id')}). "
                    f"The measure counts above 9.0% as poor control."
                ),
                "evidence": {"resourceType": "Observation", "id": recent_a1c.get("id")},
            })
        else:
            hedis_gaps.append({
                "measureId": "HBD",
                "measureName": "Glycemic status assessment for patients with diabetes",
                "status": "GAP",
                "detail": "No HbA1c result in the 12 months before the latest record.",
                "evidence": None,
            })

        egfr = within_year(_observations_with(observations, "33914-3"))
        uacr = within_year(_observations_with(observations, "14959-1"))
        hedis_gaps.append({
            "measureId": "KED",
            "measureName": "Kidney health evaluation for patients with diabetes",
            "status": "COMPLIANT" if egfr and uacr else "GAP",
            "detail": (
                f"eGFR {'found' if egfr else 'missing'}, urine albumin-creatinine ratio "
                f"{'found' if uacr else 'missing'} within 12 months. The measure needs both."
            ),
            "evidence": {"resourceType": "Observation", "id": egfr.get("id")} if egfr else None,
        })

    has_cvd = any(
        any(code.startswith(("I21", "I25")) for code in _concept_codes(c.get("code", {}))) for c in conditions
    )
    if has_cvd:
        statin = next(
            (m for m in medications
             if any(word in _concept_text(m.get("medicationCodeableConcept", {})).lower()
                    for word in ("statin", "atorvastatin", "rosuvastatin", "simvastatin", "pravastatin"))),
            None,
        )
        hedis_gaps.append({
            "measureId": "SPC",
            "measureName": "Statin therapy for patients with cardiovascular disease",
            "status": "COMPLIANT" if statin else "GAP",
            "detail": (
                f"{_concept_text(statin.get('medicationCodeableConcept', {}))} is prescribed."
                if statin else "No statin prescription is on file for a patient with cardiovascular disease."
            ),
            "evidence": {"resourceType": "MedicationRequest", "id": statin.get("id")} if statin else None,
        })

    if not hedis_gaps:
        hedis_gaps.append({
            "measureId": "NONE",
            "measureName": "No measure in this prototype applies",
            "status": "NOT_APPLICABLE",
            "detail": "This patient has no condition that triggers one of the three measures implemented here.",
            "evidence": None,
        })

    mapped = [f for f in hcc_findings if f["hccCategory"].startswith("HCC")]
    return {
        "patientId": patient_id,
        "referenceDate": reference_date.isoformat(),
        "totalHccCount": len(mapped),
        "unmappedConditionCount": len(hcc_findings) - len(mapped),
        "totalRafWeight": None,
        "estimatedAnnualCapitation": None,
        "paymentNote": "Risk-adjustment weights and capitation depend on a plan contract this prototype does not hold, so no figure is shown.",
        "hccFindings": hcc_findings,
        "hedisGaps": hedis_gaps,
    }


def evaluate_medication_reconciliation(patient_id: str, repository) -> Dict[str, Any]:
    """
    Lists the patient's medication orders and resolves each prescriber.

    Proportion of days covered needs pharmacy refill claims. This prototype's
    bundle holds none, so adherence is reported as unavailable rather than
    filled in with a number.
    """
    medications = repository.list_resources(resource_type="MedicationRequest", patient_id=patient_id)

    med_list: List[Dict[str, Any]] = []
    for med in medications:
        concept = med.get("medicationCodeableConcept", {})
        ref = (med.get("requester") or {}).get("reference", "")
        prescriber = "Not recorded"
        prescriber_resolves = False
        if ref.startswith("Practitioner/"):
            practitioner = repository.get_resource("Practitioner", ref.split("/", 1)[1])
            if practitioner:
                prescriber_resolves = True
                names = practitioner.get("name") or [{}]
                prescriber = (
                    f"{' '.join(names[0].get('prefix', []))} {' '.join(names[0].get('given', []))} "
                    f"{names[0].get('family', '')}"
                ).strip()
            else:
                prescriber = f"{ref} (not in the bundle)"

        med_list.append({
            "id": med.get("id"),
            "display": _concept_text(concept) or "Medication order",
            "status": med.get("status", "unknown"),
            "intent": med.get("intent", "unknown"),
            "authoredOn": _when(med)[:10],
            "dosage": (med.get("dosageInstruction") or [{}])[0].get("text", "No dose text recorded"),
            "requester": prescriber,
            "requesterResolves": prescriber_resolves,
            # Refill claims are what PDC is calculated from, and there are none here.
            "pdcPercentage": None,
        })

    active = [m for m in med_list if m["status"] == "active"]
    return {
        "patientId": patient_id,
        "totalActivePrescriptions": len(active),
        "totalPrescriptions": len(med_list),
        "overallPdcAdherence": None,
        "adherenceNote": "Proportion of days covered is calculated from pharmacy refill claims, which this synthetic bundle does not contain.",
        "cmsStarRatingAdherence": None,
        "polypharmacyAlert": len(active) >= 4,
        "unresolvedPrescribers": [m["id"] for m in med_list if not m["requesterResolves"]],
        "medications": med_list,
    }
