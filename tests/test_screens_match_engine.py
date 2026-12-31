"""
Guards against the screens and the engine drifting apart.

The pharmacogenomics screen once read ``preOrderResult.alert`` while the engine
returned ``alerts``, so every patient and drug showed a green "Safe" box. Both
sides passed their own tests. These tests read the field names straight out of
the JSX and check that the API really sends them, so that failure mode cannot
come back quietly.
"""

import asyncio
import json
import os
import re
import unittest

from healthgraph.api.routes import HealthGraphService
from tests.test_pharmacogenomics import make_request

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUNDLE_PATH = os.path.join(BASE_DIR, "healthgraph", "data", "synthetic_bundle.json")
COMPONENTS = os.path.join(BASE_DIR, "frontend", "src", "components")


def fields_read_from(component: str, expression: str) -> set:
    """Field names the component reads off ``expression``, e.g. preOrderResult.alert.gene."""
    source = open(os.path.join(COMPONENTS, component), encoding="utf-8").read()
    pattern = re.escape(expression) + r"\??\.([A-Za-z][A-Za-z0-9_]*)"
    return set(re.findall(pattern, source))


class TestScreensMatchEngine(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.service = HealthGraphService(BUNDLE_PATH)

    def post(self, handler, path, body):
        res = asyncio.run(handler(make_request("POST", path, json_body=body)))
        self.assertEqual(res.status_code, 200)
        return json.loads(res.body.decode("utf-8"))

    def get(self, handler, path, patient_id):
        res = asyncio.run(handler(make_request("GET", path, path_params={"id": patient_id})))
        self.assertEqual(res.status_code, 200)
        return json.loads(res.body.decode("utf-8"))

    def test_pre_order_check_sends_every_field_the_screen_reads(self):
        payload = self.post(
            self.service.api_post_pgx_pre_order_check,
            "/api/pgx/pre-order-check",
            {"patient_id": "PAT-VANCE-01", "drug_name": "Clopidogrel (Plavix)"},
        )
        self.assertIsNotNone(payload["alert"], "a poor metabolizer ordering clopidogrel must raise an alert")

        for field in fields_read_from("PharmacogenomicsLab.jsx", "preOrderResult.alert"):
            self.assertIn(field, payload["alert"], f"the screen reads alert.{field}, the API does not send it")
        for field in fields_read_from("PharmacogenomicsLab.jsx", "preOrderResult?"):
            if field in ("alert", "then", "catch"):
                continue
            self.assertIn(field, payload, f"the screen reads preOrderResult.{field}, the API does not send it")

    def test_patient_profile_sends_every_field_the_screen_reads(self):
        payload = self.get(self.service.api_get_patient_pgx_profile, "/api/pgx/profile/PAT-VANCE-01", "PAT-VANCE-01")
        for field in fields_read_from("PharmacogenomicsLab.jsx", "patientProfile?"):
            self.assertIn(field, payload, f"the screen reads patientProfile.{field}, the API does not send it")
        for variant in payload["variants"]:
            for field in fields_read_from("PharmacogenomicsLab.jsx", "v?"):
                self.assertIn(field, variant)

    def test_a_dangerous_order_is_never_reported_as_safe(self):
        """The bug that started this: every patient and drug showed 'Safe'."""
        dangerous = [
            ("PAT-VANCE-01", "Clopidogrel (Plavix)"),
            ("PAT-THORNE-02", "Abacavir (Ziagen)"),
            ("PAT-THORNE-02", "Codeine / Tramadol"),
        ]
        for patient_id, drug in dangerous:
            payload = self.post(
                self.service.api_post_pgx_pre_order_check,
                "/api/pgx/pre-order-check",
                {"patient_id": patient_id, "drug_name": drug},
            )
            self.assertEqual(payload["safetyStatus"], "CONTRAINDICATED", f"{drug} for {patient_id}")
            self.assertFalse(payload["allowOrder"])
            self.assertEqual(payload["alert"]["severity"], "CRITICAL")

    def test_a_patient_without_a_genetic_result_is_not_cleared(self):
        payload = self.post(
            self.service.api_post_pgx_pre_order_check,
            "/api/pgx/pre-order-check",
            {"patient_id": "PAT-CHEN-03", "drug_name": "Clopidogrel (Plavix)"},
        )
        self.assertEqual(payload["safetyStatus"], "NOT_ASSESSED")
        self.assertFalse(payload["allowOrder"])

    def test_screens_name_the_patient_the_record_names(self):
        """No screen may fall back to a name belonging to another patient."""
        payload = self.get(self.service.api_get_patient_pgx_profile, "/api/pgx/profile/PAT-VANCE-01", "PAT-VANCE-01")
        self.assertEqual(payload["patientName"], "Eleanor Rose Vance")

        wrong_names = ("Harold Vance", "Arthur Thorne", "Elena Rivera", "PAT-RIVERA")
        for folder, names in ((COMPONENTS, wrong_names), (os.path.join(BASE_DIR, "healthgraph"), wrong_names)):
            for root, _dirs, files in os.walk(folder):
                for filename in files:
                    if not filename.endswith((".jsx", ".js", ".py")):
                        continue
                    path = os.path.join(root, filename)
                    text = open(path, encoding="utf-8").read()
                    for name in names:
                        self.assertNotIn(
                            name, text,
                            f"{os.path.relpath(path, BASE_DIR)} names {name}, who is not in the patient data",
                        )


if __name__ == "__main__":
    unittest.main()

def test_quality_and_provenance_screens_read_fields_the_engine_sends():
    """These screens once read names the engine never sends, so they showed
    dashes, "Not recorded", or invented fallbacks."""
    import re
    from starlette.testclient import TestClient
    from healthgraph.app import app

    def source(name):
        with open(os.path.join(COMPONENTS, name), encoding="utf-8") as handle:
            return handle.read()

    client = TestClient(app)
    audit = client.get("/api/quality/audit").json()
    page = source("QualityLedger.jsx")
    assert "audit.dimensions" in page
    used = set(re.findall(r"metrics\.(\w+)\?\.(\w+)", page))
    assert used
    for dimension, field in used:
        assert field in audit["dimensions"][dimension], (dimension, field)
    for invented in ("SHA-256", "Grade A", "CERTIFICATE ID", "98.4"):
        assert invented not in page

    stages = client.get("/api/interop/pipeline").json()["stages"]
    links = next(s["metrics"] for s in stages if s["stageNumber"] == 5)
    assert links["totalReferences"] == audit["dimensions"]["referentialIntegrity"]["totalReferences"]
    record = next(s["provenanceRecord"] for s in stages if "provenanceRecord" in s)
    fields = set(re.findall(r"\{prov\.(\w+) \|\|", source("ResourceInspector.jsx")))
    assert fields and fields <= set(record), fields - set(record)


def test_home_story_tells_the_truth_about_the_sample_patient():
    """The scroll story shows Eleanor's values before the engine has loaded, so
    each one is held to what the engine answers."""
    from starlette.testclient import TestClient
    from healthgraph.app import app

    with open(os.path.join(BASE_DIR, "frontend", "src", "story.json"), encoding="utf-8") as handle:
        story = json.load(handle)
    client = TestClient(app)
    check = client.post(
        "/api/pgx/pre-order-check", json={"patient_id": story["patientId"], "drug_name": story["order"]}
    ).json()
    assert check["allowOrder"] is False
    for field in ("gene", "diplotype", "phenotype"):
        assert check["alert"][field] == story[field]
    offered = check["alert"]["alternativeMedications"]
    assert len(offered) == len(story["alternatives"])
    assert all(real.startswith(shown) for real, shown in zip(offered, story["alternatives"]))

    record = client.get(f"/api/patient/{story['patientId']}/dossier").json()
    assert record["patient"]["birthDate"].startswith(str(story["birthYear"]))
    kidney = next(v for k, v in record["timeline"]["series"].items() if "Glomerular" in k)
    assert kidney[-1]["value"] == story["egfr"]
    orders = [e["title"] for e in record["timeline"]["events"] if e["resourceType"] == "MedicationRequest"]
    assert len(orders) == len(story["medicines"])
    assert all(any(m in title for title in orders) for m in story["medicines"])

    links = client.get("/api/quality/audit").json()["dimensions"]["referentialIntegrity"]
    assert (links["resolvedReferences"], links["totalReferences"]) == (story["linksWorking"], story["linksTotal"])
