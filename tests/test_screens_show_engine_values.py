"""
Screens show what the engine returns, and the engine checks what it claims to.

Each test here pins a value a screen once invented (a typed-in number, a
fallback that stood in for a missing field, a field name the API never sends)
or a check that claimed more than it did.
"""

import json
import os
import re
import sys

from starlette.testclient import TestClient

from healthgraph.api.routes import HealthGraphService
from healthgraph.app import app
from healthgraph.core.chaos import CHAOS_SCENARIOS, check_against_repository

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUNDLE_PATH = os.path.join(BASE_DIR, "healthgraph", "data", "synthetic_bundle.json")
FRONTEND = os.path.join(BASE_DIR, "frontend")
COMPONENTS = os.path.join(FRONTEND, "src", "components")

client = TestClient(app)


def source(*parts):
    with open(os.path.join(*parts), encoding="utf-8") as handle:
        return handle.read()


def component(name):
    return source(COMPONENTS, name)


def fields_read(page, expression):
    return set(re.findall(re.escape(expression) + r"\??\.([A-Za-z]\w*)", page))


# --- Invented values ---------------------------------------------------------

INVENTED = {
    "InteropLab.jsx": ["|| 65", "|| 48", "|| '0.0115'", "|| 1} warning", "PRAC-UNKNOWN", "ev.resource_id"],
    "QualityLedger.jsx": ["PRAC-UNKNOWN", "Insulin Glargine", "SYNTAX VALID"],
    "ArchitectureAndApi.jsx": ["PRAC-UNKNOWN", "against the active ASGI server instance"],
    "PrivacySandbox.jsx": ["k = 12", "0.018%", "18 Safe Harbor Identifiers Sanitized", "Eliminates PHI"],
    "RosettaStone.jsx": ["?? 92", "|| 'active'", "|| 'Biomarker'", "VANCE^HAROLD"],
    "RelationshipGraph.jsx": ["(65 Res)", "PRAC-UNKNOWN"],
    "TerminologyMap.jsx": ["'IES'", "RxNorm: 860975"],
    "PatientDossier.jsx": ["currentRafScore", "unrecapturedRevenueRisk", "hccCategories", "priorYearDocumented",
                           "|| 2} Genes", "overall_vulnerability_score || 0", "'20.0%'", "ACTION_REQUIRED'"],
    "ActuarialSandbox.jsx": ["patient.age", "capitationValue", "rafLiftOpportunity", "return '$0'"],
    "EhrSimulator.jsx": ["EPIC HYPERSPACE", "PRODUCTION", "Epic Hyperspace"],
    "CommandPalette.jsx": ["Verified Subject"],
}


def test_no_screen_types_in_a_value_the_engine_does_not_return():
    for name, literals in INVENTED.items():
        page = component(name)
        for literal in literals:
            assert literal not in page, f"{name} still contains {literal!r}"


def test_page_title_and_link_preview_are_short():
    html = source(FRONTEND, "index.html")
    title = re.search(r"<title>(.*?)</title>", html).group(1)
    assert len(title) <= 60, title
    for tag in ('property="og:title"', 'name="twitter:title"'):
        assert f'{tag} content="{title}"' in html


# --- Screens read fields the engine sends -----------------------------------

def test_dossier_risk_view_reads_fields_the_engine_sends():
    hcc = client.get("/api/patient/PAT-VANCE-01/hcc-gaps").json()
    used = fields_read(component("PatientDossier.jsx"), "hccData") - {"then"}
    assert used and used <= set(hcc), used - set(hcc)
    cds = source(BASE_DIR, "healthgraph", "core", "cds.py")
    for status in ("GAP", "NON_COMPLIANT"):
        assert f'"{status}"' in cds, f"the open-gap count filters on {status}, which the engine never sends"


def test_actuarial_roster_reads_fields_the_engine_sends():
    roster = client.post("/api/actuarial/simulate", json={}).json()
    assert roster["highOpportunityPatients"], "the bundle has patients with open gaps"
    entry = roster["highOpportunityPatients"][0]
    used = fields_read(component("ActuarialSandbox.jsx"), "patient")
    assert used and used <= set(entry), used - set(entry)
    assert "rosterNote" in component("ActuarialSandbox.jsx")


def test_interop_graph_and_trajectory_read_fields_the_engine_sends():
    stages = {s["stageNumber"]: s for s in client.get("/api/interop/pipeline").json()["stages"]}
    page = component("InteropLab.jsx")
    metrics = set().union(*(set(s.get("metrics") or {}) for s in stages.values()))
    used = fields_read(page, "curr.metrics")
    assert used and used <= metrics, used - metrics
    event = stages[8]["trajectory"]["events"][0]
    for field in ("dateOnly", "resourceType", "resourceId"):
        assert field in event and f"ev.{field}" in page


def test_privacy_screen_reads_fields_the_engine_sends():
    metrics = client.post("/api/privacy/deidentify", json={"patient_id": "PAT-VANCE-01"}).json()["metrics"]
    used = fields_read(component("PrivacySandbox.jsx"), "deidResult?.metrics")
    assert used and used <= set(metrics), used - set(metrics)
    assert metrics["reidentificationRisk"] is None
    statuses = {i["status"] for i in metrics["hipaaSafeHarborChecklist"]}
    assert statuses == {"HANDLED_BY_THIS_PROTOTYPE", "NOT_CHECKED"}, "the screen shows both states"


def test_validator_sends_counts_the_status_line_reads():
    report = client.post("/api/validate", json=CHAOS_SCENARIOS["UNIT_MISMATCH"]["sample"]).json()
    assert "summary" not in report
    assert {"errorCount", "warningCount"} <= set(report)


# --- Chaos checks catch what they advertise ----------------------------------

def test_each_chaos_scenario_is_caught_by_the_repository_check_and_missed_by_the_validator():
    service = HealthGraphService(BUNDLE_PATH)
    for key, scenario in CHAOS_SCENARIOS.items():
        caught = {f["scenario"] for f in check_against_repository(scenario["sample"], service.store)}
        assert key in caught, f"{key} is advertised but not detected"
        assert service.validator.validate_resource(scenario["sample"]).is_valid, \
            f"{key}: the sample should be structurally clean so only the advertised anomaly is wrong"


def test_clean_records_raise_no_context_findings():
    service = HealthGraphService(BUNDLE_PATH)
    for key in ("Patient/PAT-VANCE-01", "Observation/OBS-VANCE-EGFR-1", "MedicationRequest/MED-VANCE-METFORMIN"):
        assert check_against_repository(service.store[key], service.store) == [], key


def test_chaos_check_endpoint_returns_validator_and_context_findings():
    body = client.post("/api/chaos/check", json=CHAOS_SCENARIOS["TEMPORAL_INVERSION"]["sample"]).json()
    assert body["validator"]["isValid"] is True
    finding = body["contextFindings"][0]
    assert finding["scenario"] == "TEMPORAL_INVERSION"
    assert finding["evidence"]["daysBefore"] == 58


# --- Engine data -------------------------------------------------------------

def test_duplicate_resource_id_fails_identity_uniqueness():
    audit = HealthGraphService(BUNDLE_PATH).auditor.run_audit()
    identity = audit["dimensions"]["identityUniqueness"]
    assert identity["status"] == "ERROR" and identity["collisionCount"] == 1
    finding = next(f for f in audit["findings"] if f["dimension"] == "Identity Uniqueness")
    assert finding["resourceKey"] == "Observation/OBS-ANOMALY-TEMPORAL-CLASH"
    assert finding["rawEvidence"]["conflicting"] is True


def test_interpretation_codes_agree_with_reference_ranges():
    bundle = json.loads(source(BUNDLE_PATH))
    checked = 0
    for entry in bundle["entry"]:
        obs = entry["resource"]
        coding = ((obs.get("interpretation") or [{}])[0].get("coding") or [{}])[0].get("code")
        rng = (obs.get("referenceRange") or [{}])[0]
        if not coding or "low" not in rng or "high" not in rng:
            continue
        value = obs["valueQuantity"]["value"]
        expected = "L" if value < rng["low"]["value"] else "N" if value <= rng["high"]["value"] else coding[:1]
        assert coding[:1] == expected, (obs["id"], value, coding)
        checked += 1
    assert checked >= 15


def test_generator_reproduces_the_shipped_bundle():
    sys.path.insert(0, os.path.join(BASE_DIR, "scripts"))
    import generate_synthetic
    assert generate_synthetic.generate_synthetic_bundle() == json.loads(source(BUNDLE_PATH))


def test_metformin_codes_match_rxnorm():
    # RxNav: 860975 = 24 HR metformin 500 MG ER tablet; 861004 = metformin 1000 MG oral tablet.
    entries = client.get("/api/terminology").json()["catalog"]
    assert any(e.get("code") == "861004" for e in entries)
    for entry in entries:
        if entry.get("code") == "860975":
            assert "500 MG" in entry["display"], entry
        if entry.get("code") == "861004":
            assert "1000 MG" in entry["display"], entry
    med = HealthGraphService(BUNDLE_PATH).store["MedicationRequest/MED-VANCE-METFORMIN"]
    assert med["medicationCodeableConcept"]["coding"][0]["code"] == "861004"
    assert "'44054006'" not in component("TerminologyMap.jsx"), "a glucose test is not a diabetes diagnosis"


# --- Wiring -----------------------------------------------------------------

def test_dev_proxy_covers_every_prefix_the_screens_call():
    config = source(FRONTEND, "vite.config.js")
    for prefix in ("/api", "/fhir", "/cds-services"):
        assert f"'{prefix}'" in config, prefix


def test_ordering_screen_starts_with_an_order_from_its_catalog():
    page = component("EhrSimulator.jsx")
    initial = re.search(r"selectedOrders, setSelectedOrders\] = useState\(\[\s*'([^']+)'", page).group(1)
    assert f"name: '{initial}'" in page, initial


def test_subscription_event_marks_the_record_edited():
    page = component("SubscriptionsConsole.jsx")
    assert "setRecordEdited(true)" in page
    assert "EditedRecordBanner" in source(FRONTEND, "src", "App.jsx")


def test_roster_lists_a_patient_whose_control_is_poor(tmp_path):
    """NON_COMPLIANT is an open gap just as GAP is; the roster once listed only GAP."""
    from healthgraph.core.actuarial import ActuarialEngine
    from healthgraph.core.cds import evaluate_hcc_and_hedis_gaps

    bundle = json.loads(source(BUNDLE_PATH))
    for entry in bundle["entry"]:
        if "4548-4" in json.dumps(entry["resource"].get("code", {})) and "valueQuantity" in entry["resource"]:
            entry["resource"]["valueQuantity"]["value"] = 10.5
    path = tmp_path / "bundle.json"
    path.write_text(json.dumps(bundle), encoding="utf-8")
    repo = HealthGraphService(str(path)).repo
    gaps = {g["measureId"]: g["status"] for g in evaluate_hcc_and_hedis_gaps("PAT-VANCE-01", repo)["hedisGaps"]}
    assert gaps["HBD"] == "NON_COMPLIANT"
    row = next(r for r in ActuarialEngine.opportunity_roster(repo) if r["patientId"] == "PAT-VANCE-01")
    assert any("(HBD)" in gap for gap in row["unclosedGaps"])


def test_twin_claims_no_privacy_guarantee_or_fidelity_score():
    """The twin gets plain uniform noise: no differential privacy, and nothing measures its fidelity."""
    for root in (os.path.join(FRONTEND, "src"), os.path.join(BASE_DIR, "healthgraph")):
        for folder, _, names in os.walk(root):
            for name in names:
                if name.endswith((".jsx", ".js", ".py")):
                    text = source(folder, name).lower()
                    for claim in ("laplace", "differential privacy", "differentialprivacy", "jensen-shannon"):
                        assert claim not in text, (name, claim)
