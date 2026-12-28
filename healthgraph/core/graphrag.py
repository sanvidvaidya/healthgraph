"""
HealthGraph deterministic clinical reasoning over the patient's own records.

Every node, edge, citation and sentence this module returns is built from
resources read out of the repository at call time. Nothing is written in
advance: if a record is not in the bundle, the answer says so instead of
describing it. ``groundingCheck`` re-reads each cited id so the website can
show that the citations resolve.
"""

from typing import Any, Dict, List, Optional

# LOINC codes used by the reasoning below.
LOINC_HBA1C = "4548-4"
LOINC_EGFR = "33914-3"
LOINC_CREATININE = "2160-0"
LOINC_TROPONIN = "49563-0"


def _text(concept: Dict[str, Any]) -> str:
    """A readable label for a CodeableConcept."""
    if not concept:
        return ""
    if concept.get("text"):
        return concept["text"]
    for coding in concept.get("coding", []):
        if coding.get("display"):
            return coding["display"]
    return ""


def _codes(concept: Dict[str, Any]) -> List[str]:
    return [c.get("code", "") for c in (concept or {}).get("coding", [])]


def _when(resource: Dict[str, Any]) -> str:
    for key in ("effectiveDateTime", "onsetDateTime", "authoredOn", "performedDateTime", "issued"):
        if resource.get(key):
            return resource[key]
    period = resource.get("performedPeriod") or resource.get("period") or {}
    return period.get("start", "")


class GraphRAGCopilot:
    """Answers a question by walking the patient's own graph of records."""

    def __init__(self, repo, store, graph_engine):
        self.repo = repo
        self.store = store
        self.graph_engine = graph_engine

    # -- reading the record -------------------------------------------------

    def _resources(self, patient_id: str, resource_type: str) -> List[Dict[str, Any]]:
        return self.repo.list_resources(resource_type=resource_type, patient_id=patient_id) or []

    def _observations(self, patient_id: str, loinc: str) -> List[Dict[str, Any]]:
        """Observations with this LOINC code, oldest first."""
        found = [
            o for o in self._resources(patient_id, "Observation")
            if loinc in _codes(o.get("code", {}))
        ]
        return sorted(found, key=_when)

    def _exists(self, ref: str) -> bool:
        """True when ``Type/id`` names a resource that is really in the bundle."""
        if "/" not in ref:
            return False
        resource_type, resource_id = ref.split("/", 1)
        if self.store and ref in self.store:
            return True
        return self.repo.get_resource(resource_type, resource_id) is not None

    # -- building the answer ------------------------------------------------

    def _node(self, resource: Dict[str, Any], label: str, node_type: str) -> Dict[str, Any]:
        ref = f"{resource.get('resourceType', node_type)}/{resource.get('id')}"
        return {"id": ref, "label": label, "type": node_type, "verified": self._exists(ref)}

    def _answer(
        self,
        patient_id: str,
        patient_name: str,
        query: str,
        thesis: str,
        verdict: str,
        nodes: List[Dict[str, Any]],
        edges: List[Dict[str, Any]],
        citations: List[Dict[str, str]],
        chain: List[str],
        unmet: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        resolved = [c for c in citations if self._exists(f"{c['resourceType']}/{c['resourceId']}")]
        unresolved = [c for c in citations if c not in resolved]
        return {
            "patientId": patient_id,
            "patientName": patient_name,
            "query": query,
            "thesis": thesis,
            "verdict": verdict,
            "nodes": nodes,
            "edges": edges,
            "citations": citations,
            "clinicalEvidenceChain": chain,
            "unmetCriteria": unmet or [],
            # What was actually checked, rather than a claim about it.
            "groundingCheck": {
                "citationsChecked": len(citations),
                "citationsResolved": len(resolved),
                "citationsMissing": [f"{c['resourceType']}/{c['resourceId']}" for c in unresolved],
                "method": "Each cited id was read back from the loaded bundle after the answer was built.",
            },
        }

    # -- the questions ------------------------------------------------------

    def query(self, patient_id: str, query_type: str, custom_text: str = "") -> Dict[str, Any]:
        patient = self.repo.get_patient(patient_id)
        if not patient:
            return {"error": f"Patient {patient_id} not found."}

        patient_name = patient_id
        for name in patient.get("name", []):
            full = f"{' '.join(name.get('given', []))} {name.get('family', '')}".strip()
            if full:
                patient_name = full
                break

        text = (custom_text or "").lower()
        if query_type == "prior_auth" or "prior-auth" in query_type or "sglt2" in text:
            return self._prior_auth(patient_id, patient_name, patient)
        if (query_type == "ckd_med_safety" or "ckd" in text or "renal" in text
                or "kidney" in text or "metformin" in text or "egfr" in text):
            return self._renal_dosing(patient_id, patient_name, patient)
        if query_type == "cabg" or "cabg" in text or "stemi" in text or "heart" in text or "cardiac" in text:
            return self._cardiac(patient_id, patient_name, patient)
        if query_type == "provenance" or not custom_text or any(
            word in text for word in ("record", "reference", "resolve", "provenance", "what is in")
        ):
            return self._provenance(patient_id, patient_name, patient)
        # A question this prototype has no answer for gets told so, instead of
        # the record-integrity answer dressed up as a reply to it.
        return self._cannot_answer(patient_id, patient_name, custom_text)

    ANSWERABLE_QUESTIONS = [
        "Does this patient meet the SGLT2 prior-authorisation criteria?",
        "How does kidney function constrain this patient's medicines?",
        "What is the cardiac history, and what follows from it?",
        "What is in this patient's record, and does every reference resolve?",
    ]

    def _cannot_answer(self, patient_id: str, patient_name: str, question: str) -> Dict[str, Any]:
        """Says plainly that the question is outside what this prototype answers."""
        listed = " ".join(f"{i}. {q}" for i, q in enumerate(self.ANSWERABLE_QUESTIONS, start=1))
        return self._answer(
            patient_id, patient_name, question or "(no question)",
            "This prototype cannot answer that question.",
            "CANNOT_ANSWER",
            [{"id": f"Patient/{patient_id}", "label": patient_name, "type": "Patient", "verified": True}],
            [], [],
            [f"1. Four questions are implemented here, and this is not one of them: {listed}"],
            ["The question is outside the four implemented here."],
        )

    def _prior_auth(self, patient_id: str, patient_name: str, patient: Dict[str, Any]) -> Dict[str, Any]:
        """Do this patient's own records meet the SGLT2 coverage criteria?"""
        conditions = self._resources(patient_id, "Condition")
        medications = self._resources(patient_id, "MedicationRequest")
        a1cs = self._observations(patient_id, LOINC_HBA1C)
        egfrs = self._observations(patient_id, LOINC_EGFR)

        diabetes = next(
            (c for c in conditions if any(code.startswith("E11") for code in _codes(c.get("code", {})))),
            None,
        )
        metformin = next(
            (m for m in medications if "metformin" in _text(m.get("medicationCodeableConcept", {})).lower()),
            None,
        )
        peak_a1c = max((o.get("valueQuantity", {}).get("value", 0) for o in a1cs), default=None)
        latest_egfr = egfrs[-1].get("valueQuantity", {}).get("value") if egfrs else None

        nodes: List[Dict[str, Any]] = [
            {"id": f"Patient/{patient_id}", "label": patient_name, "type": "Patient", "verified": True}
        ]
        edges: List[Dict[str, Any]] = []
        citations: List[Dict[str, str]] = []
        chain: List[str] = []
        unmet: List[str] = []

        if diabetes:
            nodes.append(self._node(diabetes, _text(diabetes.get("code", {})), "Condition"))
            edges.append({"source": f"Patient/{patient_id}", "target": f"Condition/{diabetes['id']}", "predicate": "has_active_diagnosis"})
            citations.append({"resourceType": "Condition", "resourceId": diabetes["id"], "criterion": "Primary indication"})
            chain.append(f"1. Type 2 diabetes is recorded in Condition/{diabetes['id']}.")
        else:
            unmet.append("No type 2 diabetes diagnosis (ICD-10 E11.x) is recorded for this patient.")
            chain.append("1. No type 2 diabetes diagnosis is recorded, so the primary indication is not met.")

        if a1cs and peak_a1c is not None:
            obs = max(a1cs, key=lambda o: o.get("valueQuantity", {}).get("value", 0))
            nodes.append(self._node(obs, f"HbA1c {peak_a1c}% (highest on record)", "Observation"))
            citations.append({"resourceType": "Observation", "resourceId": obs["id"], "criterion": "HbA1c on record"})
            if diabetes:
                edges.append({"source": f"Condition/{diabetes['id']}", "target": f"Observation/{obs['id']}", "predicate": "monitored_by_biomarker"})
            latest = a1cs[-1].get("valueQuantity", {}).get("value")
            chain.append(
                f"2. HbA1c reached {peak_a1c}% (Observation/{obs['id']}); the latest reading is {latest}%."
            )
            if peak_a1c < 7.0:
                unmet.append(f"HbA1c never reached 7.0%; the highest on record is {peak_a1c}%.")
        else:
            unmet.append("No HbA1c result is recorded for this patient.")
            chain.append("2. No HbA1c result is recorded.")

        if metformin:
            nodes.append(self._node(metformin, _text(metformin.get("medicationCodeableConcept", {})), "MedicationRequest"))
            citations.append({"resourceType": "MedicationRequest", "resourceId": metformin["id"], "criterion": "First-line therapy tried"})
            if diabetes:
                edges.append({"source": f"Condition/{diabetes['id']}", "target": f"MedicationRequest/{metformin['id']}", "predicate": "first_line_therapy"})
            chain.append(f"3. A metformin prescription is on file (MedicationRequest/{metformin['id']}).")
        else:
            unmet.append("No metformin prescription is on file, so step therapy is not evidenced.")
            chain.append("3. No metformin prescription is on file.")

        if latest_egfr is not None:
            obs = egfrs[-1]
            nodes.append(self._node(obs, f"eGFR {latest_egfr} mL/min/1.73m2 (latest)", "Observation"))
            citations.append({"resourceType": "Observation", "resourceId": obs["id"], "criterion": "Renal safety"})
            if metformin:
                edges.append({"source": f"MedicationRequest/{metformin['id']}", "target": f"Observation/{obs['id']}", "predicate": "renal_contraindication_screen"})
            chain.append(f"4. The latest eGFR is {latest_egfr} mL/min/1.73m2 (Observation/{obs['id']}), dated {_when(obs)[:10]}.")
            if latest_egfr < 30:
                unmet.append(f"The latest eGFR of {latest_egfr} is below the 30 mL/min/1.73m2 safety floor.")
        else:
            unmet.append("No eGFR result is recorded, so renal safety cannot be confirmed.")
            chain.append("4. No eGFR result is recorded.")

        met = 4 - len(unmet)
        verdict = "CRITERIA_MET" if not unmet else "DOCUMENTATION_INCOMPLETE"
        thesis = (
            f"{patient_name} meets all 4 documented coverage criteria for an SGLT2 inhibitor."
            if not unmet
            else f"{patient_name} meets {met} of 4 coverage criteria. The rest are not evidenced in the loaded records."
        )
        chain.append(
            "5. This compares the patient's records against four coverage criteria. It is not a payer decision."
        )
        return self._answer(
            patient_id, patient_name,
            "Do the records meet the SGLT2 inhibitor coverage criteria?",
            thesis, verdict, nodes, edges, citations, chain, unmet,
        )

    def _renal_dosing(self, patient_id: str, patient_name: str, patient: Dict[str, Any]) -> Dict[str, Any]:
        """Stage the kidney disease from the latest eGFR and check metformin against it."""
        egfrs = self._observations(patient_id, LOINC_EGFR)
        creatinines = self._observations(patient_id, LOINC_CREATININE)
        medications = self._resources(patient_id, "MedicationRequest")
        metformin = next(
            (m for m in medications if "metformin" in _text(m.get("medicationCodeableConcept", {})).lower()),
            None,
        )

        if not egfrs:
            return self._answer(
                patient_id, patient_name,
                "How does kidney function constrain this patient's medicines?",
                f"No eGFR result is recorded for {patient_name}, so kidney function cannot be staged from these records.",
                "NOT_ASSESSABLE",
                [{"id": f"Patient/{patient_id}", "label": patient_name, "type": "Patient", "verified": True}],
                [], [],
                ["1. The bundle holds no eGFR observation for this patient."],
                ["No eGFR result is recorded."],
            )

        obs = egfrs[-1]
        egfr = obs.get("valueQuantity", {}).get("value")
        # KDIGO stages, read off the measured value. A normal eGFR is not CKD:
        # stages 1 and 2 need evidence of kidney damage as well, which this
        # prototype does not look for, so it does not claim them.
        if egfr >= 90:
            stage = "a normal filtration rate (CKD stage 1 also needs evidence of kidney damage, which is not checked here)"
        elif egfr >= 60:
            stage = "a mildly reduced filtration rate (CKD stage 2 also needs evidence of kidney damage, which is not checked here)"
        elif egfr >= 45:
            stage = "stage 3a (mild to moderate)"
        elif egfr >= 30:
            stage = "stage 3b (moderate to severe)"
        elif egfr >= 15:
            stage = "stage 4 (severely reduced)"
        else:
            stage = "stage 5 (kidney failure)"

        nodes = [
            {"id": f"Patient/{patient_id}", "label": patient_name, "type": "Patient", "verified": True},
            self._node(obs, f"eGFR {egfr} mL/min/1.73m2", "Observation"),
        ]
        edges = [{"source": f"Patient/{patient_id}", "target": f"Observation/{obs['id']}", "predicate": "staged_by"}]
        citations = [{"resourceType": "Observation", "resourceId": obs["id"], "criterion": "Kidney function"}]
        chain = [f"1. The latest eGFR is {egfr} mL/min/1.73m2 ({_when(obs)[:10]}), which is {stage}."]

        if creatinines:
            cr = creatinines[-1]
            nodes.append(self._node(cr, f"Creatinine {cr.get('valueQuantity', {}).get('value')} mg/dL", "Observation"))
            edges.append({"source": f"Observation/{cr['id']}", "target": f"Observation/{obs['id']}", "predicate": "derived_calculation"})
            citations.append({"resourceType": "Observation", "resourceId": cr["id"], "criterion": "Serum creatinine"})

        verdict = "NO_CHANGE_INDICATED"
        if metformin:
            dose_text = (metformin.get("dosageInstruction") or [{}])[0].get("text", "no dose text recorded")
            nodes.append(self._node(metformin, _text(metformin.get("medicationCodeableConcept", {})), "MedicationRequest"))
            edges.append({"source": f"Observation/{obs['id']}", "target": f"MedicationRequest/{metformin['id']}", "predicate": "dosing_constrained_by"})
            citations.append({"resourceType": "MedicationRequest", "resourceId": metformin["id"], "criterion": "Metformin order"})
            chain.append(f"2. Metformin is prescribed: {dose_text}.")
            if egfr < 30:
                verdict = "STOP_INDICATED"
                chain.append("3. Metformin is contraindicated below an eGFR of 30; this order needs review.")
            elif egfr < 45:
                verdict = "DOSE_CEILING_INDICATED"
                chain.append("3. Between 30 and 45, guidance is to cap metformin at 1000 mg a day and not to start it.")
            else:
                chain.append("3. At this eGFR no metformin dose change is indicated; recheck kidney function at least yearly.")
        else:
            chain.append("2. No metformin prescription is on file for this patient.")

        thesis = f"The latest eGFR of {egfr} mL/min/1.73m2 puts {patient_name} at {stage}."
        return self._answer(
            patient_id, patient_name,
            "How does kidney function constrain this patient's medicines?",
            thesis, verdict, nodes, edges, citations, chain,
        )

    def _cardiac(self, patient_id: str, patient_name: str, patient: Dict[str, Any]) -> Dict[str, Any]:
        """Trace a heart attack and any revascularisation through the record."""
        conditions = self._resources(patient_id, "Condition")
        procedures = self._resources(patient_id, "Procedure")
        troponins = self._observations(patient_id, LOINC_TROPONIN)

        stemi = next(
            (c for c in conditions if any(code.startswith("I21") for code in _codes(c.get("code", {})))),
            None,
        )
        cabg = next(
            (p for p in procedures if "bypass" in _text(p.get("code", {})).lower()),
            None,
        )

        nodes = [{"id": f"Patient/{patient_id}", "label": patient_name, "type": "Patient", "verified": True}]
        edges: List[Dict[str, Any]] = []
        citations: List[Dict[str, str]] = []
        chain: List[str] = []
        unmet: List[str] = []

        if stemi:
            nodes.append(self._node(stemi, _text(stemi.get("code", {})), "Condition"))
            edges.append({"source": f"Patient/{patient_id}", "target": f"Condition/{stemi['id']}", "predicate": "admitting_diagnosis"})
            citations.append({"resourceType": "Condition", "resourceId": stemi["id"], "criterion": "Heart attack recorded"})
            chain.append(f"1. A heart attack is recorded in Condition/{stemi['id']}.")
        else:
            unmet.append("No heart attack (ICD-10 I21.x) is recorded for this patient.")
            chain.append("1. No heart attack is recorded for this patient.")

        if troponins:
            peak = max(troponins, key=lambda o: o.get("valueQuantity", {}).get("value", 0))
            value = peak.get("valueQuantity", {})
            nodes.append(self._node(peak, f"Troponin peak {value.get('value')} {value.get('unit', '')}".strip(), "Observation"))
            citations.append({"resourceType": "Observation", "resourceId": peak["id"], "criterion": "Peak troponin"})
            if stemi:
                edges.append({"source": f"Condition/{stemi['id']}", "target": f"Observation/{peak['id']}", "predicate": "confirmed_by_troponin"})
            chain.append(
                f"2. Troponin peaked at {value.get('value')} {value.get('unit', '')} across {len(troponins)} readings "
                f"(Observation/{peak['id']})."
            )
        else:
            unmet.append("No troponin result is recorded.")
            chain.append("2. No troponin result is recorded.")

        if cabg:
            nodes.append(self._node(cabg, _text(cabg.get("code", {})), "Procedure"))
            citations.append({"resourceType": "Procedure", "resourceId": cabg["id"], "criterion": "Revascularisation performed"})
            if troponins:
                edges.append({"source": f"Observation/{troponins[-1]['id']}", "target": f"Procedure/{cabg['id']}", "predicate": "preceded"})
            chain.append(f"3. Bypass surgery is recorded on {_when(cabg)[:10]} (Procedure/{cabg['id']}).")
        else:
            unmet.append("No bypass procedure is recorded.")
            chain.append("3. No bypass procedure is recorded.")

        verdict = "SURGICAL_PATHWAY_DOCUMENTED" if not unmet else "PATHWAY_INCOMPLETE"
        thesis = (
            f"{patient_name}'s record traces a heart attack, its troponin curve and the bypass that followed."
            if not unmet
            else f"{patient_name}'s record does not hold the full heart attack to bypass pathway."
        )
        chain.append("4. This describes what the records contain. It is not a judgement on whether surgery was right.")
        return self._answer(
            patient_id, patient_name,
            "What does the record show about a heart attack and bypass surgery?",
            thesis, verdict, nodes, edges, citations, chain, unmet,
        )

    def _provenance(self, patient_id: str, patient_name: str, patient: Dict[str, Any]) -> Dict[str, Any]:
        """Count what the patient actually has, and check every reference resolves."""
        nodes = [{"id": f"Patient/{patient_id}", "label": patient_name, "type": "Patient", "verified": True}]
        edges: List[Dict[str, Any]] = []
        citations = [{"resourceType": "Patient", "resourceId": patient_id, "criterion": "Patient record"}]
        counts: Dict[str, int] = {}
        dangling: List[str] = []

        for resource_type in ("Encounter", "Condition", "Observation", "MedicationRequest", "Procedure", "DiagnosticReport"):
            found = self._resources(patient_id, resource_type)
            counts[resource_type] = len(found)
            for resource in found[:3]:
                label = _text(resource.get("code", {})) or _text(resource.get("medicationCodeableConcept", {})) or resource_type
                nodes.append(self._node(resource, label, resource_type))
                edges.append({"source": f"Patient/{patient_id}", "target": f"{resource_type}/{resource['id']}", "predicate": "subject_of"})
            for resource in found:
                for field in ("requester", "performer", "asserter", "encounter"):
                    value = resource.get(field)
                    refs = value if isinstance(value, list) else [value]
                    for ref in refs:
                        target = (ref or {}).get("reference", "") if isinstance(ref, dict) else ""
                        if target and not self._exists(target):
                            dangling.append(f"{resource_type}/{resource['id']} -> {target}")

        summary = ", ".join(f"{count} {name}" for name, count in counts.items() if count)
        chain = [f"1. The record holds {summary or 'no clinical resources'} for this patient."]
        if dangling:
            chain.append(f"2. {len(dangling)} reference(s) point at records that are not in the bundle: {', '.join(dangling[:3])}.")
            verdict = "BROKEN_REFERENCES_FOUND"
            thesis = f"{patient_name}'s record contains {len(dangling)} reference(s) that do not resolve."
        else:
            chain.append("2. Every practitioner and encounter reference on these records resolves to a record in the bundle.")
            verdict = "REFERENCES_RESOLVE"
            thesis = f"Every reference on {patient_name}'s records resolves within the loaded bundle."

        answer = self._answer(
            patient_id, patient_name,
            "What is in this patient's record, and does every reference resolve?",
            thesis, verdict, nodes, edges, citations, chain,
        )
        answer["resourceCounts"] = counts
        answer["danglingReferences"] = dangling
        return answer
