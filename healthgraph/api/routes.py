from healthgraph.core.resolver import concept_name
from healthgraph.core.pharmacogenomics import PharmacogenomicsEngine, CPIC_RULES
"""
HealthGraph REST & FHIR R4 API Routes.

Exposes:
- Standard FHIR R4 endpoints (GET /fhir/metadata, GET /fhir/{type}, GET /fhir/{type}/{id})
- Dedicated Interoperability Lab pipeline endpoint (GET /api/interop/pipeline)
- Curated Terminology Explorer endpoint (GET /api/terminology)
- Deterministic Multi-attribute Search (GET /api/search)
- Transfer Readiness Analysis (GET /api/patient/{id}/transfer-readiness)
- Provenance Metadata inspection
- Synthetic Bundle Import & Export endpoints
"""

import json
from typing import Dict, Any, List, Optional
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from healthgraph.core.db import FHIRRepository
from healthgraph.core.resolver import ReferenceResolver
from healthgraph.core.graph import GraphEngine
from healthgraph.core.longitudinal import LongitudinalEngine
from healthgraph.core.quality import QualityAuditor
from healthgraph.core.validator import FHIRValidator
from healthgraph.core.provenance import ProvenanceEngine, TransferReadinessAnalyzer
from healthgraph.core.terminology import get_terminology_catalog, get_interoperability_lesson
from healthgraph.core.cdshooks import CDSHooksEngine
from healthgraph.core.converter import RosettaConverter
from healthgraph.core.graphrag import GraphRAGCopilot
from healthgraph.core.privacy import PrivacyEngine
from healthgraph.core.actuarial import ActuarialEngine
from healthgraph.core.smart import SmartFhirEngine
from healthgraph.core.subscriptions import SubscriptionEngine
from healthgraph.core.bulk_data import BulkDataEngine
from healthgraph.core.sdoh import SDOHEngine
from healthgraph.core.smart import SmartServerEmulator


def create_fhir_bundle_response(resources: List[Dict[str, Any]], total: Optional[int] = None) -> JSONResponse:
    """Wraps a list of resources into a compliant FHIR searchset Bundle."""
    entries = [{"fullUrl": f"urn:uuid:{r.get('resourceType')}-{r.get('id')}", "resource": r} for r in resources]
    bundle = {
        "resourceType": "Bundle",
        "type": "searchset",
        "total": len(resources) if total is None else total,
        "entry": entries
    }
    return JSONResponse(bundle, headers={"Content-Type": "application/fhir+json; charset=utf-8"})


class HealthGraphService:
    """Stateful service orchestrating core engines, storage, and API handlers."""

    def __init__(self, bundle_path: str):
        self.bundle_path = bundle_path
        with open(bundle_path, "r", encoding="utf-8") as f:
            self.bundle = json.load(f)

        self.repo = FHIRRepository()
        self.repo.load_bundle(self.bundle)

        self.store: Dict[str, Dict[str, Any]] = {}
        self._sync_store_from_bundle()

        self.resolver = ReferenceResolver(self.store)
        self.resolver.rebuild_index()

        self.validator = FHIRValidator()
        self.graph_engine = GraphEngine(self.resolver)
        self.longitudinal_engine = LongitudinalEngine(self.store)
        self.auditor = QualityAuditor(self.store, self.resolver, self.validator, self.bundle.get("entry", []))
        self.provenance_engine = ProvenanceEngine(self.store)
        self.transfer_analyzer = TransferReadinessAnalyzer(self.store, self.resolver._forward_links)
        # Built before the engines that use it, so every screen shares one.
        self.pgx_engine = PharmacogenomicsEngine(self.repo)
        self.cds_hooks = CDSHooksEngine(self.repo, self.store, pgx_engine=self.pgx_engine)
        self.rosetta = RosettaConverter()
        self.graphrag = GraphRAGCopilot(self.repo, self.store, self.graph_engine)
        self.privacy = PrivacyEngine(self.repo)
        self.actuarial = ActuarialEngine()
        self.subscriptions = SubscriptionEngine(self.repo, self.store, rebuilder_callback=self._rebuild_all_engines)
        self.bulk_data = BulkDataEngine(self.repo, self.store)
        self.sdoh = SDOHEngine(self.repo)

    def _sync_store_from_bundle(self):
        self.store.clear()
        for entry in self.bundle.get("entry", []):
            res = entry.get("resource")
            if res:
                self.store[f"{res['resourceType']}/{res['id']}"] = res

    def _rebuild_all_engines(self):
        """Re-initializes all core engines after a bundle import."""
        self._sync_store_from_bundle()
        self.resolver.set_store(self.store)
        self.graph_engine = GraphEngine(self.resolver)
        self.longitudinal_engine = LongitudinalEngine(self.store)
        self.auditor = QualityAuditor(self.store, self.resolver, self.validator, self.bundle.get("entry", []))
        self.provenance_engine = ProvenanceEngine(self.store)
        self.transfer_analyzer = TransferReadinessAnalyzer(self.store, self.resolver._forward_links)
        self.cds_hooks = CDSHooksEngine(self.repo, self.store, pgx_engine=self.pgx_engine)
        self.graphrag = GraphRAGCopilot(self.repo, self.store, self.graph_engine)
        self.privacy = PrivacyEngine(self.repo)
        self.subscriptions.repo = self.repo
        self.subscriptions.store = self.store

    # -------------------------------------------------------------------------
    # FHIR Standard Endpoints
    # -------------------------------------------------------------------------

    async def get_capability_statement(self, request: Request) -> JSONResponse:
        """GET /fhir/metadata - Conformance CapabilityStatement."""
        cs = {
            "resourceType": "CapabilityStatement",
            "id": "healthgraph-capability-statement",
            "status": "active",
            "date": "2026-03-01",
            "kind": "instance",
            "software": {
                "name": "HealthGraph Information Explorer",
                "version": "1.0.0",
                "releaseDate": "2026-03-01"
            },
            "implementation": {
                "description": "Educational subset of FHIR R4 focusing on reference graphs and longitudinal modeling."
            },
            "fhirVersion": "4.0.1",
            "format": ["application/fhir+json", "application/json"],
            "rest": [{
                "mode": "server",
                "documentation": "Educational FHIR R4 server demonstrating reference resolution, provenance, and data quality.",
                "security": {
                    "cors": True,
                    "service": [
                        {
                            "coding": [
                                {
                                    "system": "http://terminology.hl7.org/CodeSystem/restful-security-service",
                                    "code": "SMART-on-FHIR",
                                    "display": "SMART on FHIR"
                                }
                            ],
                            "text": "OAuth 2.0 PKCE SMART App Launch"
                        }
                    ],
                    "extension": [
                        {
                            "url": "http://fhir-registry.smarthealthit.org/StructureDefinition/oauth-uris",
                            "extension": [
                                {"url": "authorize", "valueUri": f"{str(request.base_url).rstrip('/')}/oauth/authorize"},
                                {"url": "token", "valueUri": f"{str(request.base_url).rstrip('/')}/oauth/token"}
                            ]
                        }
                    ],
                    "description": "Educational synthetic demonstration supporting SMART on FHIR v2.0."
                },
                "resource": [
                    {
                        "type": "Patient",
                        "interaction": [{"code": "read"}, {"code": "search-type"}],
                        "searchParam": [{"name": "_id", "type": "token"}, {"name": "name", "type": "string"}, {"name": "gender", "type": "token"}]
                    },
                    {
                        "type": "Encounter",
                        "interaction": [{"code": "read"}, {"code": "search-type"}],
                        "searchParam": [{"name": "_id", "type": "token"}, {"name": "patient", "type": "reference"}, {"name": "status", "type": "token"}]
                    },
                    {
                        "type": "Observation",
                        "interaction": [{"code": "read"}, {"code": "search-type"}],
                        "searchParam": [{"name": "_id", "type": "token"}, {"name": "patient", "type": "reference"}, {"name": "code", "type": "token"}]
                    },
                    {
                        "type": "Condition",
                        "interaction": [{"code": "read"}, {"code": "search-type"}],
                        "searchParam": [{"name": "_id", "type": "token"}, {"name": "patient", "type": "reference"}]
                    },
                    {
                        "type": "Procedure",
                        "interaction": [{"code": "read"}, {"code": "search-type"}],
                        "searchParam": [{"name": "_id", "type": "token"}, {"name": "patient", "type": "reference"}]
                    },
                    {
                        "type": "DiagnosticReport",
                        "interaction": [{"code": "read"}, {"code": "search-type"}],
                        "searchParam": [{"name": "_id", "type": "token"}, {"name": "patient", "type": "reference"}]
                    },
                    {
                        "type": "MedicationRequest",
                        "interaction": [{"code": "read"}, {"code": "search-type"}],
                        "searchParam": [{"name": "_id", "type": "token"}, {"name": "patient", "type": "reference"}]
                    },
                    {
                        "type": "Practitioner",
                        "interaction": [{"code": "read"}, {"code": "search-type"}]
                    },
                    {
                        "type": "Organization",
                        "interaction": [{"code": "read"}, {"code": "search-type"}]
                    }
                ]
            }]
        }
        return JSONResponse(cs, headers={"Content-Type": "application/fhir+json; charset=utf-8"})

    async def get_fhir_resource_list(self, request: Request) -> JSONResponse:
        """GET /fhir/{resource_type} with standard search parameters."""
        res_type = request.path_params.get("resource_type")
        patient_param = request.query_params.get("patient") or request.query_params.get("subject")
        if patient_param and patient_param.startswith("Patient/"):
            patient_param = patient_param.split("Patient/")[1]

        name_param = request.query_params.get("name")
        code_param = request.query_params.get("code")

        results = self.repo.search_resources(
            resource_type=res_type,
            patient_id=patient_param,
            query=name_param,
            code=code_param
        )
        raw_list = [r["resource"] for r in results]
        return create_fhir_bundle_response(raw_list)

    async def get_fhir_resource_instance(self, request: Request) -> Response:
        """GET /fhir/{resource_type}/{id}."""
        res_type = request.path_params.get("resource_type")
        res_id = request.path_params.get("id")

        res = self.repo.get_resource(res_type, res_id)
        if not res:
            oo = {
                "resourceType": "OperationOutcome",
                "issue": [{
                    "severity": "error",
                    "code": "not-found",
                    "diagnostics": f"Resource {res_type}/{res_id} not found in repository."
                }]
            }
            return JSONResponse(oo, status_code=404, headers={"Content-Type": "application/fhir+json"})

        return JSONResponse(res, headers={"Content-Type": "application/fhir+json; charset=utf-8"})

    # -------------------------------------------------------------------------
    # Explorer Application Endpoints
    # -------------------------------------------------------------------------

    async def api_get_system_stats(self, request: Request) -> JSONResponse:
        """System statistics and high-level inventory."""
        counts = self.repo.count_by_type()
        patients = self.repo.get_all_patients()
        dangling = len(self.resolver.get_dangling_references())
        orphans = len(self.resolver.get_orphan_resources())

        return JSONResponse({
            "totalResources": sum(counts.values()),
            "countsByType": counts,
            "patientCount": len(patients),
            "danglingReferencesCount": dangling,
            "orphanResourcesCount": orphans,
            "fhirVersion": "4.0.1 (R4)"
        })

    async def api_list_patients(self, request: Request) -> JSONResponse:
        """Enhanced patient cohort list with summary demographics and counts."""
        patients = self.repo.get_all_patients()
        enriched = []
        for p in patients:
            pid = p.get("id")
            res_list = self.repo.list_resource_summaries(patient_id=pid)
            enc_count = sum(1 for r in res_list if r["resource_type"] == "Encounter")
            cond_count = sum(1 for r in res_list if r["resource_type"] == "Condition")
            obs_count = sum(1 for r in res_list if r["resource_type"] == "Observation")
            med_count = sum(1 for r in res_list if r["resource_type"] == "MedicationRequest")

            name = "Unknown Patient"
            if p.get("name"):
                n = p["name"][0]
                name = f"{' '.join(n.get('given', []))} {n.get('family', '')}".strip()

            mrn = None
            for ident in p.get("identifier", []):
                if ident.get("value"):
                    mrn = ident.get("value")
                    break

            # Transfer readiness quick status
            transfer_eval = self.transfer_analyzer.evaluate_patient(pid)

            enriched.append({
                "id": pid,
                "name": name,
                "mrn": mrn or "N/A",
                "gender": p.get("gender", "unknown"),
                "birthDate": p.get("birthDate") or "Not Recorded",
                "active": p.get("active", True),
                "managingOrg": (p.get("managingOrganization") or {}).get("display", "Metropolitan Health"),
                "counts": {
                    "encounters": enc_count,
                    "conditions": cond_count,
                    "observations": obs_count,
                    "medications": med_count,
                    "total": len(res_list)
                },
                "transferStatus": transfer_eval["transferStatus"],
                "transferReady": transfer_eval["isReady"]
            })

        return JSONResponse(enriched)

    async def api_get_patient_dossier(self, request: Request) -> JSONResponse:
        """Complete clinical longitudinal dossier for a single patient."""
        pid = request.path_params.get("id")
        patient_res = self.repo.get_resource("Patient", pid)
        if not patient_res:
            return JSONResponse({"error": f"Patient {pid} not found"}, status_code=404)

        all_patient_res = self.repo.list_resources(patient_id=pid)

        grouped: Dict[str, List[Dict[str, Any]]] = {}
        for r in all_patient_res:
            rt = r["resourceType"]
            if rt not in grouped:
                grouped[rt] = []
            grouped[rt].append(r)

        timeline = self.longitudinal_engine.get_patient_timeline(pid)
        subgraph = self.graph_engine.get_patient_subgraph(pid)
        transfer_readiness = self.transfer_analyzer.evaluate_patient(pid)

        return JSONResponse({
            "patient": patient_res,
            "resourcesByType": grouped,
            "totalResources": len(all_patient_res),
            "timeline": timeline,
            "subgraph": subgraph,
            "transferReadiness": transfer_readiness
        })

    async def api_list_resources(self, request: Request) -> JSONResponse:
        """Facilitated catalog with search and facets."""
        res_type = request.query_params.get("type")
        patient_id = request.query_params.get("patient")
        summaries = self.repo.list_resource_summaries(resource_type=res_type, patient_id=patient_id)
        return JSONResponse(summaries)

    async def api_get_resource_detail(self, request: Request) -> JSONResponse:
        """Detailed resource inspection with validation, provenance, and neighborhood links."""
        res_type = request.path_params.get("resource_type")
        res_id = request.path_params.get("id")

        res = self.repo.get_resource(res_type, res_id)
        if not res:
            return JSONResponse({"error": "Resource not found"}, status_code=404)

        val_report = self.validator.validate_resource(res)
        neighborhood = self.graph_engine.get_resource_neighborhood(res_type, res_id)
        provenance = self.provenance_engine.get_provenance_for_resource(res_type, res_id)

        forward = [l.to_dict() for l in self.resolver.get_forward_links(res_type, res_id)]
        reverse = [l.to_dict() for l in self.resolver.get_reverse_links(res_type, res_id)]

        return JSONResponse({
            "resource": res,
            "validation": val_report.to_dict(),
            "provenance": provenance.to_dict(),
            "neighborhood": neighborhood,
            "forwardLinks": forward,
            "reverseLinks": reverse
        })

    async def api_get_graph(self, request: Request) -> JSONResponse:
        """GET /api/graph - Complete knowledge graph serialization."""
        data = self.graph_engine.get_full_graph_data()
        return JSONResponse(data)

    async def api_get_patient_graph(self, request: Request) -> JSONResponse:
        """GET /api/graph/patient/{id} - Patient-centric ego network."""
        pid = request.path_params.get("id")
        data = self.graph_engine.get_patient_subgraph(pid)
        return JSONResponse(data)

    async def api_get_patient_timeline(self, request: Request) -> JSONResponse:
        """GET /api/timeline/patient/{id} - Ordered timeline & biomarker series."""
        pid = request.path_params.get("id")
        data = self.longitudinal_engine.get_patient_timeline(pid)
        return JSONResponse(data)

    async def api_get_quality_audit(self, request: Request) -> JSONResponse:
        """GET /api/quality/audit - Multidimensional data quality report and issue ledger."""
        audit_data = self.auditor.run_audit()
        return JSONResponse(audit_data)

    async def api_get_terminology(self, request: Request) -> JSONResponse:
        """GET /api/terminology - Curated terminology catalog and educational lessons."""
        catalog = get_terminology_catalog()
        lesson = get_interoperability_lesson()
        return JSONResponse({"catalog": catalog, "lesson": lesson})

    async def api_get_search(self, request: Request) -> JSONResponse:
        """GET /api/search - Deterministic multi-criteria search."""
        query = request.query_params.get("q")
        res_type = request.query_params.get("type")
        patient_id = request.query_params.get("patient")
        code = request.query_params.get("code")
        status = request.query_params.get("status")

        results = self.repo.search_resources(
            query=query,
            resource_type=res_type,
            patient_id=patient_id,
            code=code,
            status=status
        )
        return JSONResponse({"totalMatches": len(results), "results": results})

    async def api_get_patient_transfer_readiness(self, request: Request) -> JSONResponse:
        """GET /api/patient/{id}/transfer-readiness."""
        pid = request.path_params.get("id")
        eval_res = self.transfer_analyzer.evaluate_patient(pid)
        return JSONResponse(eval_res)

    async def api_get_patient_cds_alerts(self, request: Request) -> JSONResponse:
        """GET /api/patient/{id}/cds-alerts - Evaluates real-time CDS rules."""
        pid = request.path_params.get("id")
        from healthgraph.core.cds import evaluate_cds_rules
        alerts = evaluate_cds_rules(pid, self.repo, pgx_engine=self.pgx_engine)
        return JSONResponse({
            "patientId": pid,
            "totalAlerts": len(alerts),
            "criticalCount": sum(1 for a in alerts if a.get("severity") == "CRITICAL"),
            "warningCount": sum(1 for a in alerts if a.get("severity") == "WARNING"),
            "infoCount": sum(1 for a in alerts if a.get("severity") == "INFO"),
            "alerts": alerts
        })

    async def api_get_patient_prior_auth_readiness(self, request: Request) -> JSONResponse:
        """GET /api/patient/{id}/prior-auth-readiness - Evaluates Da Vinci CRD/DTR prior auth."""
        pid = request.path_params.get("id")
        from healthgraph.core.cds import evaluate_prior_auth_readiness
        eval_result = evaluate_prior_auth_readiness(pid, self.repo)
        return JSONResponse(eval_result)

    async def api_get_patient_hcc_gaps(self, request: Request) -> JSONResponse:
        """GET /api/patient/{id}/hcc-gaps - Evaluates HCC Risk Adjustment & HEDIS gaps."""
        pid = request.path_params.get("id")
        from healthgraph.core.cds import evaluate_hcc_and_hedis_gaps
        eval_result = evaluate_hcc_and_hedis_gaps(pid, self.repo)
        return JSONResponse(eval_result)

    async def api_get_patient_medication_rec(self, request: Request) -> JSONResponse:
        """GET /api/patient/{id}/medication-rec - Evaluates Medication Rec and PDC adherence."""
        pid = request.path_params.get("id")
        from healthgraph.core.cds import evaluate_medication_reconciliation
        eval_result = evaluate_medication_reconciliation(pid, self.repo)
        return JSONResponse(eval_result)

    async def api_get_chaos_scenarios(self, request: Request) -> JSONResponse:
        """GET /api/chaos/scenarios - Returns catalog of real-world healthcare chaos scenarios."""
        from healthgraph.core.chaos import get_chaos_scenarios
        return JSONResponse(get_chaos_scenarios())

    async def api_post_chaos_check(self, request: Request) -> JSONResponse:
        """POST /api/chaos/check - Validate one resource, then check it against the repository.

        The validator sees the resource alone; the context checks also see the
        records it would join, which is what a duplicate patient, a date that
        contradicts its encounter, a missing prescriber or a wrong unit needs.
        """
        body, err = await self._read_capped_json(request)
        if err:
            return err
        if not isinstance(body, dict):
            return JSONResponse({"error": "Payload must be a FHIR Resource"}, status_code=400)
        from healthgraph.core.chaos import check_against_repository
        report = self.validator.validate_resource(body)
        return JSONResponse({
            "validator": report.to_dict(),
            "contextFindings": check_against_repository(body, self.store),
        })

    async def api_get_trials_screen(self, request: Request) -> JSONResponse:
        """GET /api/trials/screen - Screens cohort against clinical trial protocols."""
        from healthgraph.core.trials import screen_cohort_for_trials
        return JSONResponse(screen_cohort_for_trials(self.repo))

    # -------------------------------------------------------------------------
    # 1. CDS Hooks & SMART-on-FHIR Endpoints
    # -------------------------------------------------------------------------

    async def api_cds_discovery(self, request: Request) -> JSONResponse:
        """GET /cds-services - HL7 CDS Hooks standard discovery manifest."""
        return JSONResponse(self.cds_hooks.get_services_discovery())

    async def api_cds_patient_view(self, request: Request) -> JSONResponse:
        """POST /cds-services/patient-view - Evaluates 'patient-view' hook."""
        body, _ = await self._read_capped_json(request)
        context = body.get("context", {}) if isinstance(body, dict) else {}
        patient_id = context.get("patientId") or request.query_params.get("patient", "PAT-VANCE-01")
        return JSONResponse(self.cds_hooks.evaluate_patient_view(patient_id, context))

    async def api_cds_order_select(self, request: Request) -> JSONResponse:
        """POST /cds-services/order-select - Evaluates 'order-select' hook."""
        body, _ = await self._read_capped_json(request)
        context = body.get("context", {}) if isinstance(body, dict) else {}
        patient_id = context.get("patientId") or "PAT-VANCE-01"
        selections = context.get("selections", [])
        if not selections and isinstance(body, dict):
            selections = body.get("selections", ["empagliflozin"])
        return JSONResponse(self.cds_hooks.evaluate_order_select(patient_id, selections))

    async def api_cds_order_sign(self, request: Request) -> JSONResponse:
        """POST /cds-services/order-sign - Evaluates 'order-sign' hook."""
        body, _ = await self._read_capped_json(request)
        context = body.get("context", {}) if isinstance(body, dict) else {}
        patient_id = context.get("patientId") or "PAT-VANCE-01"
        # The CDS Hooks shape and the plain list the ordering screen sends. The
        # screen's orders used to be ignored entirely, so nothing was checked.
        draft_orders = (context.get("draftOrders") or {}).get("entry") or context.get("orders") or []
        return JSONResponse(self.cds_hooks.evaluate_order_sign(patient_id, draft_orders))

    # -------------------------------------------------------------------------
    # 2. Legacy-to-FHIR Rosetta Stone Endpoints
    # -------------------------------------------------------------------------

    async def api_rosetta_convert(self, request: Request) -> JSONResponse:
        """POST /api/rosetta/convert - Converts HL7 v2 or C-CDA XML to FHIR R4 with loss audit."""
        body, err = await self._read_capped_json(request)
        if err:
            return err
        source_format = body.get("format", "hl7v2")
        raw_text = body.get("rawText", "")
        if not raw_text.strip():
            return JSONResponse({"error": "No rawText provided."}, status_code=400)

        if source_format == "ccda" or raw_text.strip().startswith("<"):
            bundle, audit = self.rosetta.parse_ccda(raw_text)
        else:
            bundle, audit = self.rosetta.parse_hl7v2(raw_text)

        return JSONResponse({
            "status": "success",
            "format": source_format,
            "bundle": bundle,
            "audit": audit
        })

    # -------------------------------------------------------------------------
    # 3. Deterministic Graph-RAG Clinical Copilot Endpoints
    # -------------------------------------------------------------------------

    async def api_copilot_query(self, request: Request) -> JSONResponse:
        """POST /api/copilot/query - Executes deterministic graph traversal clinical inquiry."""
        body, err = await self._read_capped_json(request)
        if err:
            return err
        patient_id = body.get("patientId", "PAT-VANCE-01")
        query_type = body.get("queryType", "prior_auth")
        custom_text = body.get("customText", "")
        result = self.graphrag.query(patient_id, query_type, custom_text)
        return JSONResponse(result)

    async def api_copilot_patient(self, request: Request) -> JSONResponse:
        """GET /api/copilot/patient/{id} - Returns default copilot traversal for patient."""
        patient_id = request.path_params.get("id", "PAT-VANCE-01")
        query_type = request.query_params.get("type", "prior_auth")
        result = self.graphrag.query(patient_id, query_type)
        return JSONResponse(result)

    # -------------------------------------------------------------------------
    # 4. HIPAA Safe Harbor De-ID & Synthetic Twin Endpoints
    # -------------------------------------------------------------------------

    async def api_privacy_deidentify(self, request: Request) -> JSONResponse:
        """POST /api/privacy/deidentify - Applies 18-identifier Safe Harbor de-identification."""
        body, err = await self._read_capped_json(request)
        if err:
            return err
        patient_id = body.get("patientId", "PAT-VANCE-01")
        shift_days = int(body.get("shiftDays", -42))
        bundle, metrics = self.privacy.deidentify_patient_record(patient_id, shift_days)
        return JSONResponse({
            "status": "success",
            "deidentifiedBundle": bundle,
            "metrics": metrics
        })

    async def api_privacy_synthetic_twin(self, request: Request) -> JSONResponse:
        """POST /api/privacy/synthetic-twin - Copies a patient with small random changes to the lab values."""
        body, err = await self._read_capped_json(request)
        if err:
            return err
        patient_id = body.get("patientId", "PAT-VANCE-01")
        epsilon = float(body.get("epsilon", 1.0))
        bundle, diff_summary = self.privacy.generate_synthetic_twin(patient_id, epsilon)

        # Optionally load into running repo if requested
        if body.get("persistToRepo", False):
            self.repo.load_bundle(bundle)
            self._rebuild_all_engines()

        return JSONResponse({
            "status": "success",
            "syntheticTwinBundle": bundle,
            "diffSummary": diff_summary
        })

    # -------------------------------------------------------------------------
    # 5. Value-Based Care Actuarial Risk Sandbox Endpoints
    # -------------------------------------------------------------------------

    async def api_actuarial_simulate(self, request: Request) -> JSONResponse:
        """GET/POST /api/actuarial/simulate - Runs actuarial risk contract financial model."""
        if request.method == "POST":
            body, _ = await self._read_capped_json(request)
            body = body or {}
        else:
            body = dict(request.query_params)

        contract_type = body.get("contractType", "mssp_enhanced")
        attributed_lives = int(body.get("attributedLives", 10000))
        benchmark_pmpm = float(body.get("benchmarkPmpm", 850.0))
        hcc_recapture_lift = float(body.get("hccRecaptureLift", 0.08))
        hedis_star_rating = float(body.get("hedisStarRating", 4.5))
        ed_reduction_pct = float(body.get("edReductionPct", 0.12))

        result = self.actuarial.simulate_contract(
            contract_type=contract_type,
            attributed_lives=attributed_lives,
            benchmark_pmpm=benchmark_pmpm,
            hcc_recapture_lift=hcc_recapture_lift,
            hedis_star_rating=hedis_star_rating,
            ed_reduction_pct=ed_reduction_pct,
            repository=self.repo
        )
        return JSONResponse(result)

    async def api_get_interop_pipeline(self, request: Request) -> JSONResponse:

        """
        GET /api/interop/pipeline - Step-by-step pipeline inspection data.
        Demonstrates: SOURCE -> BUNDLE -> INGESTION -> VALIDATION -> RESOLUTION ->
        NORMALIZATION -> RELATIONSHIPS -> LONGITUDINAL -> OPERATIONAL READINESS.
        """
        example_patient = "PAT-VANCE-01"
        vance_res = self.store.get(f"Patient/{example_patient}")
        vance_enc = self.store.get("Encounter/ENC-VANCE-2023-03")
        vance_obs = self.store.get("Observation/OBS-VANCE-A1C-1")
        dangling_med = self.store.get("MedicationRequest/MED-ANOMALY-DANGLING-PRAC")

        obs_val = self.validator.validate_resource(vance_obs)
        dangling_val = self.validator.validate_resource(dangling_med)

        stages = [
            {
                "stageNumber": 1,
                "title": "Originating Source Systems",
                "description": "Clinical data originates across disparate EHR systems, commercial labs, and clinics.",
                "artifacts": [
                    {
                        "name": "Metropolitan Health Epic EHR",
                        "type": "Inpatient / Ambulatory EHR",
                        "emits": "Patient, Encounter, Condition, MedicationRequest"
                    },
                    {
                        "name": "Precision Diagnostic Laboratories LIMS",
                        "type": "Laboratory Information System",
                        "emits": "Observation (HbA1c, eGFR, Troponin) with LOINC codes"
                    }
                ]
            },
            {
                "stageNumber": 2,
                "title": "Raw FHIR Bundle Packaging",
                "description": "Systems serialize records into a FHIR R4 Bundle for transport.",
                "sampleJson": {
                    "resourceType": "Bundle",
                    "id": "HEALTHGRAPH-SYNTHETIC-R4-BUNDLE",
                    "type": "collection",
                    "total": len(self.store),
                    "sampleEntry": vance_obs
                }
            },
            {
                "stageNumber": 3,
                "title": "3-Layer Validation Execution",
                "description": "Evaluates Structural (Layer 1), Resource-Specific (Layer 2), and Interoperability (Layer 3) conformance.",
                "sampleValidReport": obs_val.to_dict(),
                "sampleIssueReport": dangling_val.to_dict()
            },
            {
                "stageNumber": 4,
                "title": "Provenance & Attribution Attachment",
                "description": "Attaches metadata identifying source organization, recording clinician, and ingestion event.",
                "provenanceRecord": self.provenance_engine.get_provenance_for_resource("Observation", "OBS-VANCE-A1C-1").to_dict()
            },
            {
                "stageNumber": 5,
                "title": "Reference Resolution & Link Indexing",
                "description": "Matches relative pointers ('Patient/pat-1') to target entities, detects dangling foreign keys.",
                "metrics": {
                    "totalReferences": sum(len(links) for links in self.resolver._forward_links.values()),
                    "danglingCount": len(self.resolver.get_dangling_references()),
                    "orphanCount": len(self.resolver.get_orphan_resources())
                }
            },
            {
                "stageNumber": 6,
                "title": "Normalization & Relational Caching",
                "description": "Stores normalized records in SQLite with indexes on resourceType, patientId, encounterId, and date.",
                "tableCounts": self.repo.count_by_type()
            },
            {
                "stageNumber": 7,
                "title": "Relationship Graph Reconstruction",
                "description": "Builds multi-directed knowledge graph in NetworkX with clinical predicate edges.",
                "metrics": self.graph_engine.get_metrics()
            },
            {
                "stageNumber": 8,
                "title": "Longitudinal Patient Trajectory",
                "description": "Orders clinical events chronologically and extracts biomarker time-series (e.g. HbA1c progression).",
                "trajectory": self.longitudinal_engine.get_patient_timeline("PAT-VANCE-01")
            },
            {
                "stageNumber": 9,
                "title": "Operational Interoperability Decision",
                "description": "Assesses if longitudinal data is complete and referentially safe for outbound clinical transfer.",
                "transferAssessment": self.transfer_analyzer.evaluate_patient("PAT-VANCE-01")
            }
        ]

        return JSONResponse({
            "pipelineTitle": "HealthGraph Information Pipeline Architecture",
            "stages": stages,
            "distinctionExplanation": {
                "syntacticValidity": "Valid JSON syntax and primitive structures.",
                "structuralValidity": "Valid FHIR R4 resourceType and schema elements.",
                "referentialIntegrity": "All target pointers resolve to actual existing entities.",
                "semanticUsefulness": "Standard terminologies, sensible timestamps, and complete clinical context."
            }
        })

    async def _read_capped_json(self, request: Request, max_bytes: int = 10 * 1024 * 1024):
        """Safely reads and decodes JSON body, preventing memory exhaustion attacks."""
        content_length = request.headers.get("content-length")
        if content_length:
            try:
                if int(content_length) > max_bytes:
                    return None, JSONResponse({"error": "Payload too large. Maximum allowed size is 10 MB."}, status_code=413)
            except ValueError:
                return None, JSONResponse({"error": "Invalid Content-Length header."}, status_code=400)

        body_bytes = await request.body()
        if len(body_bytes) > max_bytes:
            return None, JSONResponse({"error": "Payload too large. Maximum allowed size is 10 MB."}, status_code=413)

        try:
            return json.loads(body_bytes.decode("utf-8")), None
        except Exception as e:
            return None, JSONResponse({"error": f"Invalid JSON syntax: {str(e)}"}, status_code=400)

    async def api_post_validate(self, request: Request) -> JSONResponse:
        """POST /api/validate - Custom FHIR JSON payload validation."""
        body, err = await self._read_capped_json(request)
        if err:
            return err
        if not isinstance(body, dict):
            return JSONResponse({"error": "Payload must be a FHIR Resource"}, status_code=400)

        report = self.validator.validate_resource(body)
        return JSONResponse(report.to_dict())

    async def api_post_bundle_import(self, request: Request) -> JSONResponse:
        """POST /api/bundle/import - Ingests a new synthetic or uploaded FHIR Bundle live."""
        body, err = await self._read_capped_json(request)
        if err:
            return err

        # Allow single resource or Bundle
        if isinstance(body, dict) and body.get("resourceType") != "Bundle":
            body = {
                "resourceType": "Bundle",
                "type": "collection",
                "entry": [{"resource": body}]
            }

        if not isinstance(body, dict) or body.get("resourceType") != "Bundle":
            return JSONResponse({"error": "Payload must be a FHIR Resource or Bundle"}, status_code=400)

        # Check every record before writing any of them. One record without an
        # id used to be saved before the error, leaving the session broken
        # until a reset.
        rejected = []
        for index, entry in enumerate(body.get("entry", []) or []):
            resource = (entry or {}).get("resource") if isinstance(entry, dict) else None
            if not isinstance(resource, dict):
                rejected.append(f"entry {index + 1}: no resource object")
                continue
            if not resource.get("resourceType"):
                rejected.append(f"entry {index + 1}: no resourceType")
            if not resource.get("id"):
                rejected.append(
                    f"entry {index + 1}"
                    + (f" ({resource.get('resourceType')})" if resource.get("resourceType") else "")
                    + ": no id"
                )
        if rejected:
            return JSONResponse({
                "error": "Nothing was imported, because some records cannot be stored.",
                "rejected": rejected[:20],
                "rejectedCount": len(rejected),
                "hint": "Every FHIR resource needs a resourceType and an id. Fix these and upload again.",
            }, status_code=400)

        mode = request.query_params.get("mode", "merge")
        if mode == "replace":
            self.repo.clear_all()
            self.bundle = body
        else:
            # Merge into the bundle. A record uploaded again replaces the one
            # held, so the screens and the stored records cannot disagree.
            entries = self.bundle.setdefault("entry", [])
            positions = {
                f"{e['resource']['resourceType']}/{e['resource']['id']}": i
                for i, e in enumerate(entries) if "resource" in e
            }
            replaced = 0
            for e in body.get("entry", []):
                r = e.get("resource")
                if not r:
                    continue
                key = f"{r.get('resourceType')}/{r.get('id')}"
                if key in positions:
                    entries[positions[key]] = {"resource": r}
                    replaced += 1
                else:
                    positions[key] = len(entries)
                    entries.append({"resource": r})

        loaded_count = self.repo.load_bundle(body)
        self._rebuild_all_engines()

        # Find newly imported patient ID if present
        imported_patients = [
            e["resource"]["id"] for e in body.get("entry", []) 
            if e.get("resource", {}).get("resourceType") == "Patient"
        ]

        return JSONResponse({
            "message": f"Successfully ingested {loaded_count} FHIR resources.",
            "totalResources": len(self.store),
            "importedPatientId": imported_patients[0] if imported_patients else None,
            "countsByType": self.repo.count_by_type(),
            "status": "success"
        })

    async def api_post_bundle_reset(self, request: Request) -> JSONResponse:
        """POST /api/bundle/reset - Restores the baseline synthetic bundle."""
        with open(self.bundle_path, "r", encoding="utf-8") as f:
            self.bundle = json.load(f)
        self.repo.clear_all()
        loaded_count = self.repo.load_bundle(self.bundle)
        # The genetics engine keeps its own copy of each patient's profile, and
        # the what-if editor can empty it. Rebuild it too, or a reset would
        # restore the records while leaving the patient untested.
        self.pgx_engine = PharmacogenomicsEngine(self.repo)
        self._rebuild_all_engines()
        return JSONResponse({
            "message": (
                f"Reset to default cohort: {loaded_count} bundle entries, {len(self.store)} unique resources "
                "(one Observation ID appears twice on purpose, as a data-quality test case)."
            ),
            "bundleEntries": loaded_count,
            "totalResources": len(self.store),
            "status": "success"
        })

    async def api_get_bundle_export(self, request: Request) -> JSONResponse:
        """GET /api/bundle/export - Exports current synthetic bundle or filtered subset."""
        patient_id = request.query_params.get("patient")
        if patient_id:
            resources = self.repo.list_resources(patient_id=patient_id)
            bundle = {
                "resourceType": "Bundle",
                "id": f"EXPORT-PATIENT-{patient_id}",
                "type": "collection",
                "total": len(resources),
                "entry": [{"fullUrl": f"urn:uuid:{r.get('resourceType')}-{r.get('id')}", "resource": r} for r in resources]
            }
            return JSONResponse(bundle, headers={"Content-Disposition": f"attachment; filename=patient_{patient_id}_export.json"})

        return JSONResponse(self.bundle, headers={"Content-Disposition": "attachment; filename=healthgraph_synthetic_bundle.json"})


    # -------------------------------------------------------------------------
    # SMART-on-FHIR Endpoints
    # -------------------------------------------------------------------------

    async def api_get_smart_presets(self, request: Request) -> JSONResponse:
        """GET /api/smart/presets - Returns curated sandbox FHIR servers for SMART launch."""
        return JSONResponse(SmartFhirEngine.SANDBOX_PRESETS)

    async def api_smart_discover(self, request: Request) -> JSONResponse:
        """GET /api/smart/discover?iss=... - Discovers SMART OAuth config and generates PKCE challenge."""
        iss = request.query_params.get("iss", "").strip()
        if not iss:
            return JSONResponse({"error": "Missing 'iss' query parameter"}, status_code=400)
        try:
            config = SmartFhirEngine.discover_smart_configuration(iss)
            verifier, challenge = SmartFhirEngine.generate_pkce_pair()
            return JSONResponse({
                "iss": iss,
                "smart_configuration": config,
                "code_verifier": verifier,
                "code_challenge": challenge,
            })
        except Exception as e:
            return JSONResponse({"error": f"SMART discovery failed: {str(e)}"}, status_code=502)

    async def api_smart_exchange_token(self, request: Request) -> JSONResponse:
        """POST /api/smart/exchange - Exchanges authorization code for access token & patient context."""
        try:
            body = await request.json()
        except Exception:
            return JSONResponse({"error": "Invalid JSON body"}, status_code=400)

        token_endpoint = body.get("token_endpoint")
        code = body.get("code")
        verifier = body.get("code_verifier")
        client_id = body.get("client_id", "healthgraph_smart_client")
        redirect_uri = body.get("redirect_uri")

        if not token_endpoint or not code or not verifier or not redirect_uri:
            return JSONResponse({"error": "Missing required exchange parameters"}, status_code=400)

        try:
            token_res = SmartFhirEngine.exchange_token(token_endpoint, code, verifier, client_id, redirect_uri)
            return JSONResponse(token_res)
        except Exception as e:
            return JSONResponse({"error": f"Token exchange failed: {str(e)}"}, status_code=502)

    async def api_smart_ingest_patient(self, request: Request) -> JSONResponse:
        """POST /api/smart/ingest - Hydrates live FHIR patient bundle and re-evaluates all deterministic engines."""
        try:
            body = await request.json()
        except Exception:
            return JSONResponse({"error": "Invalid JSON body"}, status_code=400)

        iss = body.get("iss", "").strip()
        access_token = body.get("access_token", "")
        patient_id = body.get("patient_id", "").strip()

        if not iss or not patient_id:
            return JSONResponse({"error": "Missing 'iss' or 'patient_id'"}, status_code=400)

        try:
            live_bundle = SmartFhirEngine.hydrate_patient_bundle(iss, access_token, patient_id)
            if not live_bundle.get("entry"):
                return JSONResponse({"error": f"No resources found for patient '{patient_id}'"}, status_code=404)

            self.bundle = live_bundle
            self.repo = FHIRRepository()
            self.repo.load_bundle(live_bundle)
            self._rebuild_all_engines()

            return JSONResponse({
                "status": "success",
                "patient_id": patient_id,
                "ingested_resources": len(live_bundle.get("entry", [])),
                "summary": {
                    "conditions": len(self.repo.list_resources("Condition", patient_id=patient_id)),
                    "observations": len(self.repo.list_resources("Observation", patient_id=patient_id)),
                    "medications": len(self.repo.list_resources("MedicationRequest", patient_id=patient_id)),
                    "encounters": len(self.repo.list_resources("Encounter", patient_id=patient_id)),
                }
            })
        except Exception as e:
            return JSONResponse({"error": f"Live patient ingestion failed: {str(e)}"}, status_code=500)


    # -------------------------------------------------------------------------
    # FHIR R4 Subscription Endpoints
    # -------------------------------------------------------------------------

    async def get_fhir_subscriptions(self, request: Request) -> JSONResponse:
        """GET /fhir/Subscription - Returns searchset bundle of registered subscriptions."""
        status_param = request.query_params.get("status")
        subs = self.subscriptions.list_subscriptions(status=status_param)
        return create_fhir_bundle_response(subs, total=len(subs))

    async def get_fhir_subscription_instance(self, request: Request) -> JSONResponse:
        """GET /fhir/Subscription/{id} - Returns single Subscription resource."""
        sub_id = request.path_params["id"]
        sub = self.subscriptions.get_subscription(sub_id)
        if not sub:
            return JSONResponse(
                {
                    "resourceType": "OperationOutcome",
                    "issue": [{
                        "severity": "error",
                        "code": "not-found",
                        "diagnostics": f"Subscription/{sub_id} not found"
                    }]
                },
                status_code=404,
                headers={"Content-Type": "application/fhir+json"}
            )
        return JSONResponse(sub, headers={"Content-Type": "application/fhir+json"})

    async def post_fhir_subscription(self, request: Request) -> JSONResponse:
        """POST /fhir/Subscription - Registers a new FHIR Subscription."""
        try:
            body = await request.json()
        except Exception:
            return JSONResponse({"error": "Invalid JSON body"}, status_code=400)

        created = self.subscriptions.create_subscription(body)
        return JSONResponse(
            created,
            status_code=201,
            headers={
                "Content-Type": "application/fhir+json",
                "Location": f"/fhir/Subscription/{created.get('id')}"
            }
        )

    async def put_fhir_subscription(self, request: Request) -> JSONResponse:
        """PUT /fhir/Subscription/{id} - Updates subscription configuration or status."""
        sub_id = request.path_params["id"]
        try:
            body = await request.json()
        except Exception:
            return JSONResponse({"error": "Invalid JSON body"}, status_code=400)

        updated = self.subscriptions.update_subscription(sub_id, body)
        if not updated:
            return JSONResponse({"error": f"Subscription/{sub_id} not found"}, status_code=404)
        return JSONResponse(updated, headers={"Content-Type": "application/fhir+json"})

    async def delete_fhir_subscription(self, request: Request) -> Response:
        """DELETE /fhir/Subscription/{id} - Deletes or deactivates subscription."""
        sub_id = request.path_params["id"]
        success = self.subscriptions.delete_subscription(sub_id)
        if not success:
            return JSONResponse({"error": f"Subscription/{sub_id} not found"}, status_code=404)
        return Response(status_code=204)

    # -------------------------------------------------------------------------
    # REST Hook Ingress, Audit, and Clinical Event Simulation
    # -------------------------------------------------------------------------

    async def api_post_subscription_notify(self, request: Request) -> JSONResponse:
        """
        POST /api/subscriptions/notify - Ingests EHR resource update, evaluates
        criteria, fires deterministic CDS safety checks, and logs audit trail.
        """
        try:
            body = await request.json()
        except Exception:
            return JSONResponse({"error": "Invalid JSON body"}, status_code=400)

        signature = request.headers.get("X-HealthGraph-Signature")
        secret = request.query_params.get("secret")

        try:
            result = self.subscriptions.process_incoming_resource(
                body,
                caller_signature=signature,
                verify_secret=secret,
                simulate_dispatch=True
            )
            return JSONResponse(result)
        except ValueError as ve:
            return JSONResponse({"error": str(ve)}, status_code=400)
        except Exception as e:
            return JSONResponse({"error": f"Event processing failed: {str(e)}"}, status_code=500)

    async def api_get_subscription_audit_log(self, request: Request) -> JSONResponse:
        """GET /api/subscriptions/audit-log - Retrieves audit ledger of notifications and dispatches."""
        limit = int(request.query_params.get("limit", 50))
        logs = self.subscriptions.get_audit_log(limit=limit)
        return JSONResponse({"total": len(logs), "audit_entries": logs})

    async def api_post_subscription_simulate(self, request: Request) -> JSONResponse:
        """
        POST /api/subscriptions/simulate - Simulates point-of-care EHR update events:
        'renal_drop', 'glycemic_spike', 'metformin_order', 'unresolved_provider_order'.
        """
        try:
            body = await request.json()
        except Exception:
            return JSONResponse({"error": "Invalid JSON body"}, status_code=400)

        patient_id = body.get("patient_id", "PAT-VANCE-01").strip()
        event_type = body.get("event_type", "renal_drop").strip()
        custom_data = body.get("custom_data")

        try:
            result = self.subscriptions.simulate_clinical_event(patient_id, event_type, custom_data)
            return JSONResponse(result)
        except ValueError as ve:
            return JSONResponse({"error": str(ve)}, status_code=400)
        except Exception as e:
            return JSONResponse({"error": f"Clinical event simulation failed: {str(e)}"}, status_code=500)

    async def api_get_pgx_guidelines(self, request: Request) -> JSONResponse:
        """GET /api/pgx/guidelines - Return CPIC Gene-Drug Guideline Rules catalog."""
        # A flat list as well as the nested catalogue. The rules screen used to
        # call .map on the nested object and blank the whole site.
        catalogue = []
        for gene, definition in CPIC_RULES.items():
            actions = definition.get("phenotype_actions", {})
            for drug, drug_info in definition.get("drugs", {}).items():
                overrides = drug_info.get("phenotype_overrides", {}) or {}
                for phenotype, action in actions.items():
                    # Same rule the engine follows: None means this phenotype is
                    # no concern for this drug, so it gets no row at all.
                    if phenotype in overrides:
                        if overrides[phenotype] is None:
                            continue
                        effective = {**(action or {}), **overrides[phenotype]}
                    else:
                        effective = dict(action or {})
                    catalogue.append({
                        "ruleId": f"{gene}:{drug}:{phenotype}".replace(" ", "-"),
                        "gene": gene,
                        "drug": drug,
                        "drugClass": drug_info.get("class"),
                        "phenotype": phenotype,
                        "cpicLevel": effective.get("cpic_level", "Not stated"),
                        "severity": effective.get("severity"),
                        "clinicalRisk": effective.get("clinical_risk", ""),
                        "recommendation": effective.get("recommendation", ""),
                        "alternatives": effective.get("alternatives", []),
                        "fdaBlackBox": bool(effective.get("fda_black_box")),
                        "citations": effective.get("citations", []),
                    })
        catalogue.sort(key=lambda r: (r["gene"], r["drug"], r["phenotype"]))
        return JSONResponse({
            "status": "success",
            "standard": "CPIC (Clinical Pharmacogenetics Implementation Consortium)",
            "rules": CPIC_RULES,
            "catalogue": catalogue,
            "ruleCount": len(catalogue),
            "supported_genes": list(CPIC_RULES.keys())
        })

    def patient_display_name(self, patient_id: str) -> str:
        """The patient's name as the record states it, never a stand-in from another patient."""
        patient = self.repo.get_resource("Patient", patient_id)
        names = (patient or {}).get("name") or []
        if names:
            n = names[0]
            full = f"{' '.join(n.get('given', []))} {n.get('family', '')}".strip()
            if full:
                return full
        return patient_id

    async def api_get_patient_pgx_profile(self, request: Request) -> JSONResponse:
        """GET /api/pgx/profile/{id} - Return patient pharmacogenomic profile."""
        from healthgraph.core.pharmacogenomics import CPIC_RULES

        patient_id = request.path_params.get("id") or request.query_params.get("patient_id")
        if not patient_id:
            return JSONResponse({"error": "patient_id required"}, status_code=400)

        profile = self.pgx_engine.extract_patient_pgx_profile(patient_id)
        # Alerts raised by what the patient is actually taking today.
        alerts = self.pgx_engine.evaluate_pgx_safety(patient_id=patient_id)
        by_gene: Dict[str, List[Dict[str, str]]] = {}
        for a in alerts:
            by_gene.setdefault(a.gene, []).append({
                "drug": a.drug_name,
                "severity": a.severity,
                "recommendation": a.recommendation,
            })

        def implication(gp) -> str:
            actions = CPIC_RULES.get(gp.gene, {}).get("phenotype_actions", {})
            for key, action in actions.items():
                if key.lower() in gp.phenotype.lower() or gp.phenotype.lower() in key.lower():
                    return action["clinical_risk"]
            return "No CPIC Level A or B dosing change is indicated for this result."

        genes_in_catalog = len(CPIC_RULES)
        genes_held = len({gp.gene for gp in profile})
        variants = [
            {
                "gene": gp.gene,
                "diplotype": gp.diplotype,
                "phenotype": gp.phenotype,
                "activityScore": gp.activity_score,
                "loincCode": gp.loinc_code,
                "clinicalImplication": implication(gp),
                "activeMedicationInteractions": by_gene.get(gp.gene, []),
            }
            for gp in profile
        ]
        return JSONResponse({
            # camelCase, because this is the shape the website reads.
            "patientId": patient_id,
            "patientName": self.patient_display_name(patient_id),
            "profileFound": len(profile) > 0,
            # Share of the catalogue's genes this patient has a result for, counted, not asserted.
            "pgxReadinessScore": round(100 * genes_held / genes_in_catalog) if genes_in_catalog else 0,
            "genesInCatalog": genes_in_catalog,
            "variants": variants,
            # Kept for existing API clients and tests.
            "patient_id": patient_id,
            "profile_found": len(profile) > 0,
            "phenotypes": [
                {
                    "gene": p.gene,
                    "diplotype": p.diplotype,
                    "phenotype": p.phenotype,
                    "activity_score": p.activity_score,
                    "loinc_code": p.loinc_code
                }
                for p in profile
            ]
        })

    async def api_post_pgx_evaluate(self, request: Request) -> JSONResponse:
        """POST /api/pgx/evaluate - Evaluate PGx safety alerts for patient or ad-hoc orders."""
        try:
            body = await request.json()
        except Exception:
            body = {}

        patient_id = body.get("patient_id") or "PAT-VANCE-01"
        medications = body.get("medications")
        alerts = self.pgx_engine.evaluate_pgx_safety(patient_id=patient_id, medications=medications)
        return JSONResponse({
            "patient_id": patient_id,
            "alerts_count": len(alerts),
            "alerts": [
                {
                    "id": a.id,
                    "severity": a.severity,
                    "cpic_level": a.cpic_level,
                    "gene": a.gene,
                    "drug_name": a.drug_name,
                    "rxnorm_code": a.rxnorm_code,
                    "phenotype": a.phenotype,
                    "diplotype": a.diplotype,
                    "clinical_risk": a.clinical_risk,
                    "recommendation": a.recommendation,
                    "alternative_medications": a.alternative_medications,
                    "dosage_adjustment_percent": a.dosage_adjustment_percent,
                    "fda_black_box_warning": a.fda_black_box_warning,
                    "evidence_citations": a.evidence_citations
                }
                for a in alerts
            ]
        })

    async def api_post_pgx_pre_order_check(self, request: Request) -> JSONResponse:
        """POST /api/pgx/pre-order-check - Point-of-care pre-order simulation."""
        try:
            body = await request.json()
        except Exception:
            return JSONResponse({"error": "Invalid JSON body"}, status_code=400)

        patient_id = body.get("patient_id") or "PAT-VANCE-01"
        drug_name = body.get("drug_name") or body.get("drug")
        rxnorm_code = body.get("rxnorm_code") or body.get("rxnorm")
        if not drug_name:
            return JSONResponse({"error": "drug_name is required"}, status_code=400)

        result = self.pgx_engine.pre_order_cds_check(patient_id=patient_id, drug_name=drug_name, rxnorm_code=rxnorm_code)

        # The website reads camelCase and shows one alert at a time: give it the worst.
        order = {"CRITICAL": 0, "WARNING": 1, "INFO": 2}
        worst = min(result["alerts"], key=lambda a: order.get(a["severity"], 3), default=None)
        result["drugName"] = drug_name
        result["patientName"] = self.patient_display_name(patient_id)
        result["safetyStatus"] = result["safety_status"]
        result["allowOrder"] = result["allow_order"]
        result["genesChecked"] = result["genes_checked"]
        result["genesMissing"] = result["genes_missing"]
        result["alert"] = None if worst is None else {
            "severity": worst["severity"],
            "cpicLevel": worst["cpic_level"],
            "gene": worst["gene"],
            "phenotype": worst["phenotype"],
            "diplotype": worst.get("diplotype", ""),
            "clinicalRisk": worst["clinical_risk"],
            "recommendation": worst["recommendation"],
            "alternativeMedications": worst["alternative_medications"],
            "fdaBlackBox": worst["fda_black_box_warning"],
        }
        return JSONResponse(result)


    # --- SMART on FHIR Server Discovery & OAuth 2.0 PKCE Handlers ---
    async def get_well_known_smart(self, request: Request) -> JSONResponse:
        """GET /.well-known/smart-configuration - Standard HL7 SMART App Launch discovery."""
        base_url = str(request.base_url).rstrip("/")
        doc = SmartServerEmulator.get_discovery_document(base_url=base_url)
        return JSONResponse(doc, headers={"Content-Type": "application/json; charset=utf-8"})

    async def oauth_authorize(self, request: Request) -> Response:
        """GET /oauth/authorize - Simulated SMART OAuth 2.0 PKCE Authorization Endpoint."""
        client_id = request.query_params.get("client_id", "healthgraph_smart_client")
        redirect_uri = request.query_params.get("redirect_uri", "")
        code_challenge = request.query_params.get("code_challenge", "")
        scope = request.query_params.get("scope", "patient/*.read launch/patient openid")
        state = request.query_params.get("state", "")
        launch_id = request.query_params.get("launch", "PAT-VANCE-01")

        patient_id = "PAT-VANCE-01"
        if launch_id and launch_id.startswith("PAT-"):
            patient_id = launch_id

        code = SmartServerEmulator.issue_auth_code(
            client_id=client_id,
            redirect_uri=redirect_uri,
            code_challenge=code_challenge,
            scope=scope,
            patient_id=patient_id,
            state=state
        )

        if redirect_uri:
            delim = "&" if "?" in redirect_uri else "?"
            redirect_target = f"{redirect_uri}{delim}code={code}&state={state}"
            return Response(status_code=302, headers={"Location": redirect_target})

        return JSONResponse({
            "status": "authorized",
            "code": code,
            "state": state,
            "scope": scope,
            "patient_context": patient_id
        })

    async def oauth_token(self, request: Request) -> JSONResponse:
        """POST /oauth/token - Simulated SMART OAuth 2.0 PKCE Token Exchange Endpoint."""
        body = {}
        try:
            content_type = request.headers.get("content-type", "")
            if "application/json" in content_type:
                body = await request.json()
            else:
                form = await request.form()
                body = dict(form)
        except Exception:
            body = {}

        code = body.get("code", "")
        client_id = body.get("client_id", "healthgraph_smart_client")
        code_verifier = body.get("code_verifier", "")
        redirect_uri = body.get("redirect_uri", "")

        try:
            token_payload = SmartServerEmulator.exchange_code_for_token(
                code=code,
                client_id=client_id,
                code_verifier=code_verifier,
                redirect_uri=redirect_uri
            )
            return JSONResponse(token_payload)
        except Exception as e:
            return JSONResponse({"error": "invalid_grant", "error_description": str(e)}, status_code=400)

    # --- ONC § 170.315(g)(10) FHIR Bulk Data Access ($export) Handlers ---
    async def fhir_bulk_export_patient(self, request: Request) -> Response:
        """GET/POST /fhir/Patient/$export - Patient-level FHIR Bulk Data export."""
        type_param = request.query_params.get("_type", "")
        type_filter = [t.strip() for t in type_param.split(",")] if type_param else None
        since = request.query_params.get("_since")

        job = self.bulk_data.create_export_job(
            export_type="patient",
            request_url=str(request.url),
            type_filter=type_filter,
            since=since
        )
        return Response(
            status_code=202,
            headers={
                "Content-Location": f"/fhir/bulk-status/{job.job_id}",
                "Access-Control-Expose-Headers": "Content-Location, X-Progress, Retry-After"
            }
        )

    async def fhir_bulk_export_system(self, request: Request) -> Response:
        """GET/POST /fhir/$export - System-wide FHIR Bulk Data export."""
        type_param = request.query_params.get("_type", "")
        type_filter = [t.strip() for t in type_param.split(",")] if type_param else None
        since = request.query_params.get("_since")

        job = self.bulk_data.create_export_job(
            export_type="system",
            request_url=str(request.url),
            type_filter=type_filter,
            since=since
        )
        return Response(
            status_code=202,
            headers={
                "Content-Location": f"/fhir/bulk-status/{job.job_id}",
                "Access-Control-Expose-Headers": "Content-Location, X-Progress, Retry-After"
            }
        )

    async def fhir_bulk_export_group(self, request: Request) -> Response:
        """GET/POST /fhir/Group/{id}/$export - Group-level FHIR Bulk Data export."""
        group_id = request.path_params.get("id", "all")
        type_param = request.query_params.get("_type", "")
        type_filter = [t.strip() for t in type_param.split(",")] if type_param else None
        since = request.query_params.get("_since")

        job = self.bulk_data.create_export_job(
            export_type=f"group-{group_id}",
            request_url=str(request.url),
            type_filter=type_filter,
            since=since
        )
        return Response(
            status_code=202,
            headers={
                "Content-Location": f"/fhir/bulk-status/{job.job_id}",
                "Access-Control-Expose-Headers": "Content-Location, X-Progress, Retry-After"
            }
        )

    async def fhir_bulk_status(self, request: Request) -> Response:
        """GET /fhir/bulk-status/{id} - Status polling for FHIR Bulk Data job."""
        job_id = request.path_params.get("id", "")
        job = self.bulk_data.get_job(job_id)
        if not job:
            return JSONResponse({"resourceType": "OperationOutcome", "issue": [{"severity": "error", "code": "not-found", "diagnostics": f"Job {job_id} not found"}]}, status_code=404)

        if job.status == "in-progress":
            return Response(
                status_code=202,
                headers={
                    "X-Progress": f"{job.progress_percent}%",
                    "Retry-After": "1",
                    "Access-Control-Expose-Headers": "X-Progress, Retry-After"
                }
            )

        base_url = str(request.base_url).rstrip("/")
        manifest = job.to_manifest(base_url=base_url)
        return JSONResponse(manifest, headers={"Content-Type": "application/json; charset=utf-8"})

    async def fhir_bulk_download(self, request: Request) -> Response:
        """GET /fhir/bulk-download/{id}/{resource_file} - Streams NDJSON file."""
        job_id = request.path_params.get("id", "")
        resource_file = request.path_params.get("resource_file", "")
        resource_type = resource_file.replace(".ndjson", "")

        stream = self.bulk_data.get_ndjson_stream(job_id, resource_type)
        if stream is None:
            return JSONResponse({"error": f"Resource stream {resource_file} not found in job {job_id}"}, status_code=404)

        return Response(
            content=stream,
            media_type="application/fhir+ndjson",
            headers={"Content-Disposition": f"attachment; filename={resource_file}"}
        )

    # --- Social Determinants of Health (SDOH) Handlers ---
    async def api_get_sdoh_catalogs(self, request: Request) -> JSONResponse:
        """GET /api/sdoh/catalogs - Gravity Project LOINC & Z-code catalogs."""
        return JSONResponse(self.sdoh.get_catalog())

    async def api_get_patient_sdoh(self, request: Request) -> JSONResponse:
        """GET /api/sdoh/patient/{id} - Longitudinal SDOH profile and Z-codes."""
        patient_id = request.path_params.get("id", "PAT-VANCE-01")
        return JSONResponse(self.sdoh.get_patient_sdoh(patient_id))

    async def api_post_sdoh_screen(self, request: Request) -> JSONResponse:
        """POST /api/sdoh/screen - Evaluates custom SDOH screening questionnaire."""
        try:
            body = await request.json()
        except Exception:
            body = {}
        patient_id = body.get("patient_id", "PAT-VANCE-01")
        answers = body.get("answers", {})
        res = self.sdoh.evaluate_screening(patient_id, answers)
        return JSONResponse(res)

    # -------------------------------------------------------------------------
    # Benchmark: run every rule over a generated cohort
    # -------------------------------------------------------------------------

    async def api_post_benchmark_run(self, request: Request) -> JSONResponse:
        """POST /api/benchmark/run - Generate a cohort and count what every rule does.

        The generated cohort is held in its own repository and thrown away, so
        running a benchmark never disturbs the records the user has loaded.
        """
        from healthgraph.core.benchmark import run_generated_benchmark

        try:
            body = await request.json()
        except Exception:
            body = {}
        try:
            size = int(body.get("size", 250))
            seed = int(body.get("seed", 20261227))
        except (TypeError, ValueError):
            return JSONResponse({"error": "size and seed must be whole numbers."}, status_code=400)
        if not 1 <= size <= 2000:
            return JSONResponse(
                {"error": "size must be between 1 and 2000. Larger runs belong on the command line: "
                          "python scripts/run_benchmark.py --size 10000"},
                status_code=400,
            )
        return JSONResponse(run_generated_benchmark(size=size, seed=seed))

    # -------------------------------------------------------------------------
    # What-if: change one fact in the record and recompute
    # -------------------------------------------------------------------------

    WHATIF_GENES = {
        "CYP2C19": "92841-6",
        "CYP2D6": "92842-4",
        "SLCO1B1": "92845-7",
        "HLA-B*57:01": "49683-6",
        "DPYD": "92847-3",
    }

    def _whatif_latest_observation(self, patient_id: str, loinc: str) -> Optional[Dict[str, Any]]:
        found = [
            o for o in (self.repo.list_resources(resource_type="Observation", patient_id=patient_id) or [])
            if loinc in [c.get("code") for c in (o.get("code") or {}).get("coding", [])]
        ]
        if not found:
            return None
        return max(found, key=lambda o: o.get("effectiveDateTime", ""))

    async def api_post_whatif_apply(self, request: Request) -> JSONResponse:
        """POST /api/whatif/apply - Edit one patient's record, then recompute everything.

        This is the honest version of "the answers are calculated": a visitor
        changes a number or removes a result, and every screen recomputes from
        the changed record. POST /api/bundle/reset puts the original back.
        """
        try:
            body = await request.json()
        except Exception:
            body = {}

        patient_id = body.get("patient_id") or body.get("patientId") or "PAT-VANCE-01"
        if not self.repo.get_resource("Patient", patient_id):
            return JSONResponse({"error": f"No patient {patient_id} is loaded."}, status_code=404)

        changes: List[str] = []
        changed = False

        def set_observation_value(loinc: str, new_value: float, label: str, unit: str) -> None:
            nonlocal changed
            observation = self._whatif_latest_observation(patient_id, loinc)
            if not observation:
                changes.append(f"No {label} result exists for this patient, so none was changed.")
                return
            old = (observation.get("valueQuantity") or {}).get("value")
            if old == round(float(new_value), 1):
                changes.append(f"Latest {label} is already {old}, so nothing was changed.")
                return
            changed = True
            observation.setdefault("valueQuantity", {"unit": unit})
            observation["valueQuantity"]["value"] = round(float(new_value), 1)
            self.repo.insert_resource(observation, overwrite=True)
            for entry in self.bundle.get("entry", []):
                resource = entry.get("resource") or {}
                if resource.get("resourceType") == "Observation" and resource.get("id") == observation.get("id"):
                    entry["resource"] = observation
            changes.append(f"Latest {label} changed from {old} to {observation['valueQuantity']['value']}.")

        if body.get("egfr") is not None:
            set_observation_value("33914-3", float(body["egfr"]), "eGFR", "mL/min/1.73m2")
        if body.get("hba1c") is not None:
            set_observation_value("4548-4", float(body["hba1c"]), "HbA1c", "%")

        # Removing a genetic result has to clear the engine's in-memory profile
        # as well, because that is consulted before the FHIR records.
        remove_genes = body.get("remove_genes") or body.get("removeGenes") or []
        profile = self.pgx_engine.extract_patient_pgx_profile(patient_id) if remove_genes else []
        missing = [g for g in remove_genes if g not in {gp.gene for gp in profile}]
        if missing:
            changes.append(f"No genetic result for {', '.join(missing)} exists for this patient, so none was removed.")
        remove_genes = [g for g in remove_genes if g not in missing]
        if remove_genes:
            changed = True
            kept = [gp for gp in profile if gp.gene not in remove_genes]
            self.pgx_engine.register_patient_profile(patient_id, kept)
            for gene in remove_genes:
                loinc = self.WHATIF_GENES.get(gene)
                observation = self._whatif_latest_observation(patient_id, loinc) if loinc else None
                if observation:
                    self.repo.delete_resource("Observation", observation.get("id"))
                    self.bundle["entry"] = [
                        e for e in self.bundle.get("entry", [])
                        if not ((e.get("resource") or {}).get("resourceType") == "Observation"
                                and (e.get("resource") or {}).get("id") == observation.get("id"))
                    ]
            changes.append(
                f"Removed the genetic result for {', '.join(remove_genes)}; the patient is now untested for "
                f"{'them' if len(remove_genes) > 1 else 'it'}."
            )

        remove_conditions = body.get("remove_conditions") or body.get("removeConditions") or []
        for prefix in remove_conditions:
            for condition in (self.repo.list_resources(resource_type="Condition", patient_id=patient_id) or []):
                codes = [c.get("code", "") for c in (condition.get("code") or {}).get("coding", [])]
                if any(code.startswith(prefix) for code in codes):
                    self.repo.delete_resource("Condition", condition.get("id"))
                    self.bundle["entry"] = [
                        e for e in self.bundle.get("entry", [])
                        if not ((e.get("resource") or {}).get("resourceType") == "Condition"
                                and (e.get("resource") or {}).get("id") == condition.get("id"))
                    ]
                    changed = True
                    changes.append(f"Removed the diagnosis {condition.get('id')} ({prefix}).")

        remove_medications = body.get("remove_medications") or body.get("removeMedications") or []
        for word in remove_medications:
            for med in (self.repo.list_resources(resource_type="MedicationRequest", patient_id=patient_id) or []):
                text = concept_name(med.get("medicationCodeableConcept"), "").lower()
                if word.lower() in text:
                    self.repo.delete_resource("MedicationRequest", med.get("id"))
                    self.bundle["entry"] = [
                        e for e in self.bundle.get("entry", [])
                        if not ((e.get("resource") or {}).get("resourceType") == "MedicationRequest"
                                and (e.get("resource") or {}).get("id") == med.get("id"))
                    ]
                    changed = True
                    changes.append(f"Removed the {word} prescription ({med.get('id')}).")

        if not changes:
            changes.append("Nothing was changed.")

        self._rebuild_all_engines()
        from healthgraph.core.cds import evaluate_cds_rules

        alerts = evaluate_cds_rules(patient_id, self.repo, pgx_engine=self.pgx_engine)
        return JSONResponse({
            "patientId": patient_id,
            "patientName": self.patient_display_name(patient_id),
            "changes": changes,
            "changed": changed,
            "alerts": alerts,
            "alertCount": len(alerts),
            "note": "Every screen now recomputes from the changed record. Reset restores the original.",
        })
