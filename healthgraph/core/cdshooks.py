"""
HealthGraph CDS Hooks & SMART-on-FHIR Engine.
Implements the HL7 CDS Hooks 1.0 / 2.0 specification:
- CDS Services Discovery (GET /cds-services)
- patient-view hook
- order-select hook
- order-sign hook
"""

from typing import Dict, Any, List, Optional
import uuid


class CDSHooksEngine:
    """Evaluates HL7 CDS Hooks against patient longitudinal records."""

    def __init__(self, repo, store):
        self.repo = repo
        self.store = store

    def get_services_discovery(self) -> Dict[str, Any]:
        """Returns standard CDS Hooks discovery manifest."""
        return {
            "services": [
                {
                    "hook": "patient-view",
                    "title": "HealthGraph Longitudinal Quality & HCC Sentinel",
                    "description": "Fires on chart open to surface un-recaptured HCC chronic codes and HEDIS quality gaps.",
                    "id": "healthgraph-patient-view",
                    "prefetch": {
                        "patient": "Patient/{{context.patientId}}",
                        "conditions": "Condition?patient={{context.patientId}}",
                        "observations": "Observation?patient={{context.patientId}}"
                    }
                },
                {
                    "hook": "order-select",
                    "title": "HealthGraph Prior-Auth DTR & Formulary Pre-Flight",
                    "description": "Fires when clinician selects high-cost specialty medication or procedure to verify coverage criteria.",
                    "id": "healthgraph-order-select",
                    "prefetch": {
                        "patient": "Patient/{{context.patientId}}",
                        "medications": "MedicationRequest?patient={{context.patientId}}"
                    }
                },
                {
                    "hook": "order-sign",
                    "title": "HealthGraph Denial Prevention & Safety Gate",
                    "description": "Pre-signature verification halting medical necessity denials before claim generation.",
                    "id": "healthgraph-order-sign"
                }
            ]
        }

    # -------------------------------------------------------------------------
    # Every card below is built from this patient's records through the same
    # rule engines the rest of the site uses. No card is written in advance,
    # so a patient with nothing to flag gets no flags.
    # -------------------------------------------------------------------------

    def _patient_name(self, patient: Dict[str, Any], patient_id: str) -> str:
        for name in patient.get("name", []):
            full = f"{' '.join(name.get('given', []))} {name.get('family', '')}".strip()
            if full:
                return full
        return patient_id

    @staticmethod
    def _indicator(severity: str) -> str:
        return {"CRITICAL": "critical", "WARNING": "warning"}.get(severity, "info")

    def evaluate_patient_view(self, patient_id: str, context: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        """Handles 'patient-view': what the record itself flags when the chart opens."""
        from healthgraph.core.cds import evaluate_cds_rules, evaluate_hcc_and_hedis_gaps

        patient = self.repo.get_patient(patient_id)
        if not patient:
            return {"cards": []}
        patient_name = self._patient_name(patient, patient_id)
        cards: List[Dict[str, Any]] = []

        for alert in evaluate_cds_rules(patient_id, self.repo):
            cards.append({
                "uuid": str(uuid.uuid4()),
                "summary": alert["title"],
                "indicator": self._indicator(alert.get("severity", "INFO")),
                "source": {"label": alert.get("guideline", "HealthGraph rule engine"), "url": "https://healthgraph.dev/cds"},
                "detail": f"{alert['summary']} {alert.get('recommendation', '')}".strip(),
                "links": [{"label": "Open patient dossier", "url": f"/dossier?patient={patient_id}", "type": "smart"}],
            })

        quality = evaluate_hcc_and_hedis_gaps(patient_id, self.repo)
        for gap in quality["hedisGaps"]:
            if gap["status"] != "GAP":
                continue
            cards.append({
                "uuid": str(uuid.uuid4()),
                "summary": f"Quality gap: {gap['measureName']} ({gap['measureId']})",
                "indicator": "warning",
                "source": {"label": "HEDIS measure, calculated from this record", "url": "https://healthgraph.dev/hedis"},
                "detail": gap["detail"],
                "links": [{"label": "View quality ledger", "url": f"/quality?patient={patient_id}", "type": "smart"}],
            })

        stale = [f for f in quality["hccFindings"] if f["currentYearStatus"] == "NEEDS_REDOCUMENTATION" and f["hccCategory"].startswith("HCC")]
        if stale:
            listed = "; ".join(f"{f['description']} (last documented {f['lastDocumented']})" for f in stale[:3])
            cards.append({
                "uuid": str(uuid.uuid4()),
                "summary": f"{len(stale)} chronic condition(s) not documented in the last 12 months",
                "indicator": "info",
                "source": {"label": "CMS-HCC category map, calculated from this record", "url": "https://healthgraph.dev/cds/hcc"},
                "detail": f"{patient_name}: {listed}. Risk-adjustment payment is not modelled here.",
                "links": [{"label": "Open patient dossier", "url": f"/dossier?patient={patient_id}&tab=hcc", "type": "smart"}],
            })

        if not cards:
            cards.append({
                "uuid": str(uuid.uuid4()),
                "summary": "No rule in this prototype fires for this patient",
                "indicator": "info",
                "source": {"label": "HealthGraph rule engine", "url": "https://healthgraph.dev"},
                "detail": f"The rules implemented here found nothing to flag on {patient_name}'s record. Other issues may still exist.",
                "links": [{"label": "Open patient dossier", "url": f"/dossier?patient={patient_id}", "type": "smart"}],
            })
        return {"cards": cards}

    def evaluate_order_select(self, patient_id: str, selections: List[str], draft_orders: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
        """Handles 'order-select': checks the drug being picked against this patient."""
        from healthgraph.core.cds import evaluate_prior_auth_readiness
        from healthgraph.core.pharmacogenomics import PharmacogenomicsEngine

        cards: List[Dict[str, Any]] = []
        pgx = PharmacogenomicsEngine(repository=self.repo)

        for selection in selections or []:
            drug = str(selection)
            check = pgx.pre_order_cds_check(patient_id=patient_id, drug_name=drug)
            status = check["safety_status"]
            if status in ("CONTRAINDICATED", "WARNING"):
                worst = check["alerts"][0]
                cards.append({
                    "uuid": str(uuid.uuid4()),
                    "summary": f"Genetic conflict: {worst['gene']} {worst['phenotype']} and {drug}",
                    "indicator": "critical" if status == "CONTRAINDICATED" else "warning",
                    "source": {"label": f"CPIC {worst['cpic_level']}", "url": "https://cpicpgx.org"},
                    "detail": f"{worst['clinical_risk']} {worst['recommendation']}",
                    "links": [{"label": "Open the genetics lab", "url": f"/pgx?patient={patient_id}", "type": "smart"}],
                })
            elif status == "NOT_ASSESSED":
                cards.append({
                    "uuid": str(uuid.uuid4()),
                    "summary": f"Not assessed: no genetic result for {', '.join(check['genes_missing'])}",
                    "indicator": "warning",
                    "source": {"label": "CPIC Level A/B catalogue", "url": "https://cpicpgx.org"},
                    "detail": f"{drug} depends on a gene this patient has no result for. This is not a safety clearance.",
                    "links": [{"label": "Open the genetics lab", "url": f"/pgx?patient={patient_id}", "type": "smart"}],
                })

        readiness = evaluate_prior_auth_readiness(patient_id, self.repo)
        unmet = [c for c in readiness["criteria"] if c["status"] == "UNMET"]
        cards.append({
            "uuid": str(uuid.uuid4()),
            "summary": (
                "Documentation complete for a prior-authorisation request"
                if not unmet else f"{len(unmet)} documentation item(s) missing for a prior-authorisation request"
            ),
            "indicator": "info" if not unmet else "warning",
            "source": {"label": "Da Vinci DTR documentation check", "url": "https://hl7.org/fhir/us/davinci-dtr/"},
            "detail": readiness["summary"] + (" Missing: " + "; ".join(c["name"] for c in unmet) if unmet else ""),
            "links": [{"label": "Review the checklist", "url": f"/dossier?patient={patient_id}&tab=prior-auth", "type": "smart"}],
        })
        return {"cards": cards}

    def evaluate_order_sign(self, patient_id: str, orders: List[Dict[str, Any]]) -> Dict[str, Any]:
        """Handles 'order-sign': counts the real hard stops before a signature."""
        from healthgraph.core.cds import evaluate_cds_rules

        hard_stops = [a for a in evaluate_cds_rules(patient_id, self.repo) if a.get("severity") == "CRITICAL"]
        drug_names: List[str] = []
        for order in orders or []:
            resource = order.get("resource", order) if isinstance(order, dict) else {}
            concept = resource.get("medicationCodeableConcept", {}) or {}
            name = concept.get("text") or next((c.get("display", "") for c in concept.get("coding", [])), "")
            if name:
                drug_names.append(name)

        if drug_names:
            from healthgraph.core.pharmacogenomics import PharmacogenomicsEngine
            pgx = PharmacogenomicsEngine(repository=self.repo)
            for drug in drug_names:
                check = pgx.pre_order_cds_check(patient_id=patient_id, drug_name=drug)
                if check["safety_status"] == "CONTRAINDICATED":
                    hard_stops.append({
                        "title": f"{drug} is contraindicated by this patient's genetics",
                        "summary": check["alerts"][0]["clinical_risk"],
                    })

        if hard_stops:
            listed = "; ".join(stop["title"] for stop in hard_stops[:4])
            return {"cards": [{
                "uuid": str(uuid.uuid4()),
                "summary": f"Pre-signature check: {len(hard_stops)} hard stop(s)",
                "indicator": "critical",
                "source": {"label": "HealthGraph rule engine", "url": "https://healthgraph.dev"},
                "detail": f"Resolve before signing: {listed}.",
                "suggestions": [],
            }]}

        checked = "the rules in this prototype" if not drug_names else f"{len(drug_names)} order(s) against the rules in this prototype"
        return {"cards": [{
            "uuid": str(uuid.uuid4()),
            "summary": "Pre-signature check: no hard stop found",
            "indicator": "info",
            "source": {"label": "HealthGraph rule engine", "url": "https://healthgraph.dev"},
            "detail": (
                f"Checked {checked}: kidney dosing, genetics and reference integrity. "
                "Drug-drug interactions and dose ceilings are not implemented here, so this is not a full safety check."
            ),
            "suggestions": [],
        }]}
