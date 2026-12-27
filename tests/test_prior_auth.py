"""
Unit tests for Da Vinci CRD/DTR Prior-Authorization Readiness Engine.
"""

import unittest
import json
import asyncio
import os
from healthgraph.api.routes import HealthGraphService
from healthgraph.core.cds import evaluate_prior_auth_readiness, evaluate_hcc_and_hedis_gaps, evaluate_medication_reconciliation

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUNDLE_PATH = os.path.join(BASE_DIR, "healthgraph", "data", "synthetic_bundle.json")


class TestPriorAuthAndEnterpriseCDS(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.service = HealthGraphService(BUNDLE_PATH)
        cls.repo = cls.service.repo

    def test_eleanor_vance_prior_auth_approval(self):
        """Eleanor Vance's records carry every documentation item the check asks for."""
        res = evaluate_prior_auth_readiness("PAT-VANCE-01", self.repo)
        self.assertEqual(res["status"], "READY_TO_SUBMIT")
        self.assertEqual(res["approvalReadinessScore"], 100)
        self.assertGreater(len(res["criteria"]), 3)
        for crit in res["criteria"]:
            self.assertEqual(crit["status"], "MET")
        # Every criterion must point at a record, or say plainly that it has none.
        for crit in res["criteria"]:
            if crit["evidence"]:
                self.assertIn("id", crit["evidence"])
        # No money figure is invented from data the prototype does not hold.
        self.assertIsNone(res["costImpact"])

    def test_marcus_thorne_surgical_prior_auth(self):
        """Marcus Thorne's check names his own most recent order, read from the record."""
        res = evaluate_prior_auth_readiness("PAT-THORNE-02", self.repo)
        self.assertEqual(res["status"], "READY_TO_SUBMIT")
        self.assertIn("Atorvastatin", res["procedure"])
        self.assertEqual(res["serviceEvidence"]["id"], "MED-THORNE-ATORVASTATIN")

    def test_anomaly_cohort_prior_auth_denial(self):
        """Anomaly cohort with missing practitioner reference must be DENIED."""
        res = evaluate_prior_auth_readiness("PAT-ANOMALY-05", self.repo)
        self.assertEqual(res["status"], "NOT_READY")
        self.assertLessEqual(res["approvalReadinessScore"], 50)
        unmet = [c["id"] for c in res["criteria"] if c["status"] == "UNMET"]
        # The broken prescriber reference and the condition with no status must both show.
        self.assertIn("CRIT-ATTRIBUTION", unmet)
        self.assertIn("CRIT-COMPLETE", unmet)

    def test_hcc_and_hedis_recapture_vance(self):
        """Eleanor Vance should have active HCC recapture and compliant HEDIS measures."""
        res = evaluate_hcc_and_hedis_gaps("PAT-VANCE-01", self.repo)
        self.assertGreater(res["totalHccCount"], 0)
        # Payment weights depend on a contract this prototype does not hold.
        self.assertIsNone(res["totalRafWeight"])
        self.assertIsNone(res["estimatedAnnualCapitation"])
        measures = {g["measureId"]: g for g in res["hedisGaps"]}
        # Her latest HbA1c is 7.0% and she has both kidney tests, so both measures pass.
        self.assertEqual(measures["HBD"]["status"], "COMPLIANT")
        self.assertEqual(measures["KED"]["status"], "COMPLIANT")

    def test_medication_reconciliation_vance(self):
        """Verify medication reconciliation and PDC adherence score."""
        res = evaluate_medication_reconciliation("PAT-VANCE-01", self.repo)
        self.assertGreater(res["totalActivePrescriptions"], 0)
        # There are no refill claims in the bundle, so adherence is not calculable.
        self.assertIsNone(res["overallPdcAdherence"])
        self.assertIsNone(res["cmsStarRatingAdherence"])
        self.assertIn("refill claims", res["adherenceNote"])
        self.assertEqual(res["unresolvedPrescribers"], [])
        # Prescribers are resolved from the Practitioner records, not assumed.
        self.assertTrue(any("Jenkins" in m["requester"] for m in res["medications"]))

    def test_prior_auth_api_endpoint(self):
        """Verify GET /api/patient/{id}/prior-auth-readiness responds with 200."""
        from tests.test_api_and_pipeline import make_mock_request
        req = make_mock_request("/api/patient/PAT-VANCE-01/prior-auth-readiness", path_params={"id": "PAT-VANCE-01"})
        res = asyncio.run(self.service.api_get_patient_prior_auth_readiness(req))
        self.assertEqual(res.status_code, 200)
        data = json.loads(res.body.decode("utf-8"))
        self.assertEqual(data["status"], "READY_TO_SUBMIT")

    def test_chaos_scenarios_catalog(self):
        """Verify chaos scenarios returns dictionary of real-world glitches."""
        from healthgraph.core.chaos import get_chaos_scenarios
        scenarios = get_chaos_scenarios()
        self.assertIn("MPI_MISMATCH", scenarios)
        self.assertIn("TEMPORAL_INVERSION", scenarios)
        self.assertIn("DANGLING_PROVENANCE", scenarios)
        self.assertIn("UNIT_MISMATCH", scenarios)

    def test_clinical_trials_screener(self):
        """Verify clinical trials screening across synthetic cohort."""
        from healthgraph.core.trials import screen_cohort_for_trials
        results = screen_cohort_for_trials(self.repo)
        self.assertGreater(len(results), 0)
        t1 = results[0]
        self.assertEqual(t1["trial"]["id"], "TRIAL-DIAB-CKD-2026")
        eligible_pids = [p["patientId"] for p in t1["eligiblePatients"]]
        self.assertIn("PAT-VANCE-01", eligible_pids)
        self.assertNotIn("PAT-THORNE-02", eligible_pids)
        # Each decision must carry the record that produced it.
        vance = next(p for p in t1["eligiblePatients"] if p["patientId"] == "PAT-VANCE-01")
        self.assertTrue(all(c["met"] for c in vance["inclusion"]))
        self.assertTrue(all(c["reason"] for c in vance["inclusion"]))
        thorne = next(p for p in t1["excludedPatients"] if p["patientId"] == "PAT-THORNE-02")
        self.assertTrue(
            any(not c["met"] for c in thorne["inclusion"]) or any(c["triggered"] for c in thorne["exclusion"])
        )


if __name__ == "__main__":
    unittest.main()

