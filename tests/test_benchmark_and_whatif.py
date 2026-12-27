"""
Tests for the cohort generator, the benchmark, and the what-if editor.

The point of the benchmark is that a number quoted from it can be reproduced,
so the first thing tested here is that the same seed gives the same cohort and
the same counts. The point of the what-if editor is that the screens really do
recompute, so the tests change a record and check that the verdict follows.
"""

import asyncio
import json
import os
import unittest

from healthgraph.api.routes import HealthGraphService
from healthgraph.core.benchmark import DECLARED_CDS_RULES, run_benchmark, run_generated_benchmark
from healthgraph.core.cohort import generate_cohort
from healthgraph.core.db import FHIRRepository
from tests.test_pharmacogenomics import make_request

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUNDLE_PATH = os.path.join(BASE_DIR, "healthgraph", "data", "synthetic_bundle.json")


class TestCohortGenerator(unittest.TestCase):

    def test_the_same_seed_gives_the_same_cohort(self):
        first = generate_cohort(size=40, seed=99)
        second = generate_cohort(size=40, seed=99)
        self.assertEqual(json.dumps(first), json.dumps(second))

    def test_a_different_seed_gives_a_different_cohort(self):
        self.assertNotEqual(
            json.dumps(generate_cohort(size=40, seed=99)),
            json.dumps(generate_cohort(size=40, seed=100)),
        )

    def test_every_patient_is_loadable_and_distinct(self):
        bundle = generate_cohort(size=60, seed=3)
        repository = FHIRRepository()
        repository.load_bundle(bundle)
        patients = repository.list_resources(resource_type="Patient")
        self.assertEqual(len(patients), 60)
        self.assertEqual(len({p["id"] for p in patients}), 60)

    def test_the_cohort_covers_every_kidney_function_band(self):
        """A band with nobody in it means the rule for that band is never tested."""
        result = run_generated_benchmark(size=250, seed=20261227)
        bands = result["composition"]["latestEgfrBands"]
        for band, count in bands.items():
            self.assertGreater(count, 0, f"no patient has kidney function in the {band} band")

    def test_the_cohort_names_nobody_from_the_hand_written_bundle(self):
        text = json.dumps(generate_cohort(size=80, seed=11))
        for name in ("Vance", "Thorne", "Chen", "Ross", "Harold", "Arthur", "Rivera"):
            self.assertNotIn(name, text)


class TestBenchmark(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.result = run_generated_benchmark(size=250, seed=20261227)

    def test_it_reports_a_count_for_every_declared_rule(self):
        for rule in DECLARED_CDS_RULES:
            self.assertIn(rule, self.result["cds"]["byRule"])

    def test_no_rule_is_unexpectedly_silent(self):
        """A rule that never fires is either explained or a real gap."""
        unexplained = [e["rule"] for e in self.result["cds"]["rulesNeverFired"] if not e["expected"]]
        self.assertEqual(unexplained, [], f"these rules never fired on 250 patients: {unexplained}")

    def test_every_order_check_lands_in_a_known_state(self):
        statuses = set(self.result["orderChecks"]["byStatus"])
        self.assertTrue(statuses)
        self.assertTrue(statuses <= {"CONTRAINDICATED", "WARNING", "PASSED", "NO_RULE", "NOT_ASSESSED"},
                        f"unexpected order status: {statuses}")

    def test_an_untested_patient_is_never_counted_as_passed(self):
        """The bug this whole screen exists to prevent, measured across a cohort."""
        checks = self.result["orderChecks"]
        untested = checks["byStatus"].get("NOT_ASSESSED", 0)
        with_results = self.result["composition"]["counts"]["withGenomicResults"]
        self.assertGreater(untested, 0)
        # Patients with no genomic result at all cannot produce a PASSED check.
        max_possible_passes = with_results * len(checks["drugsTried"])
        self.assertLessEqual(checks["byStatus"].get("PASSED", 0), max_possible_passes)

    def test_the_result_states_its_own_limitations(self):
        self.assertGreaterEqual(len(self.result["limitations"]), 3)
        self.assertIn("reproduce", self.result)

    def test_the_same_seed_gives_the_same_counts(self):
        again = run_generated_benchmark(size=250, seed=20261227)
        self.assertEqual(again["cds"]["byRule"], self.result["cds"]["byRule"])
        self.assertEqual(again["orderChecks"]["byStatus"], self.result["orderChecks"]["byStatus"])

    def test_it_runs_over_a_bundle_it_was_given(self):
        """The benchmark is not tied to the generator; any loaded bundle works."""
        repository = FHIRRepository()
        with open(BUNDLE_PATH, encoding="utf-8") as handle:
            repository.load_bundle(json.load(handle))
        result = run_benchmark(repository)
        self.assertEqual(result["patients"], 5)
        self.assertGreater(result["cds"]["totalAlerts"], 0)


class TestWhatIfEditor(unittest.TestCase):

    def setUp(self):
        self.service = HealthGraphService(BUNDLE_PATH)

    def post(self, handler, path, body):
        res = asyncio.run(handler(make_request("POST", path, json_body=body)))
        return res.status_code, json.loads(res.body.decode("utf-8"))

    def pgx_check(self, patient_id, drug):
        return self.post(self.service.api_post_pgx_pre_order_check, "/api/pgx/pre-order-check",
                         {"patient_id": patient_id, "drug_name": drug})[1]

    def test_removing_the_genetic_result_turns_a_block_into_not_assessed(self):
        before = self.pgx_check("PAT-VANCE-01", "Clopidogrel (Plavix)")
        self.assertEqual(before["safetyStatus"], "CONTRAINDICATED")

        status, payload = self.post(self.service.api_post_whatif_apply, "/api/whatif/apply",
                                    {"patient_id": "PAT-VANCE-01", "remove_genes": ["CYP2C19"]})
        self.assertEqual(status, 200)
        self.assertTrue(any("CYP2C19" in change for change in payload["changes"]))

        after = self.pgx_check("PAT-VANCE-01", "Clopidogrel (Plavix)")
        self.assertEqual(after["safetyStatus"], "NOT_ASSESSED")
        self.assertFalse(after["allowOrder"])

    def test_lowering_kidney_function_escalates_the_metformin_alert(self):
        status, payload = self.post(self.service.api_post_whatif_apply, "/api/whatif/apply",
                                    {"patient_id": "PAT-VANCE-01", "egfr": 22})
        self.assertEqual(status, 200)
        ids = [a["id"] for a in payload["alerts"]]
        self.assertIn("CDS-RENAL-METFORMIN-CRIT", ids)
        self.assertNotIn("CDS-RENAL-METFORMIN-SURVEILLANCE", ids)

    def test_raising_kidney_function_removes_the_alert(self):
        _, payload = self.post(self.service.api_post_whatif_apply, "/api/whatif/apply",
                               {"patient_id": "PAT-VANCE-01", "egfr": 95})
        self.assertFalse([a for a in payload["alerts"] if a["id"].startswith("CDS-RENAL-METFORMIN")])

    def test_changing_hba1c_moves_the_glycaemic_verdict(self):
        _, high = self.post(self.service.api_post_whatif_apply, "/api/whatif/apply",
                            {"patient_id": "PAT-VANCE-01", "hba1c": 11.2})
        self.assertIn("CDS-GLYCEMIC-CONTROL-WARN", [a["id"] for a in high["alerts"]])

        _, low = self.post(self.service.api_post_whatif_apply, "/api/whatif/apply",
                           {"patient_id": "PAT-VANCE-01", "hba1c": 6.4})
        self.assertIn("CDS-GLYCEMIC-CONTROL-TARGET", [a["id"] for a in low["alerts"]])

    def test_removing_the_diagnosis_stops_the_diabetes_rules(self):
        _, payload = self.post(self.service.api_post_whatif_apply, "/api/whatif/apply",
                               {"patient_id": "PAT-VANCE-01", "remove_conditions": ["E11"]})
        self.assertFalse([a for a in payload["alerts"] if a["id"].startswith("CDS-GLYCEMIC")])

    def test_reset_puts_the_original_record_back(self):
        self.post(self.service.api_post_whatif_apply, "/api/whatif/apply",
                  {"patient_id": "PAT-VANCE-01", "egfr": 18, "remove_genes": ["CYP2C19"]})
        res = asyncio.run(self.service.api_post_bundle_reset(make_request("POST", "/api/bundle/reset")))
        self.assertEqual(res.status_code, 200)

        restored = self.pgx_check("PAT-VANCE-01", "Clopidogrel (Plavix)")
        self.assertEqual(restored["safetyStatus"], "CONTRAINDICATED")
        alerts = asyncio.run(self.service.api_get_patient_cds_alerts(
            make_request("GET", "/api/patient/PAT-VANCE-01/cds-alerts", path_params={"id": "PAT-VANCE-01"})))
        ids = [a["id"] for a in json.loads(alerts.body.decode("utf-8"))["alerts"]]
        self.assertIn("CDS-RENAL-METFORMIN-SURVEILLANCE", ids)

    def test_an_unknown_patient_is_refused(self):
        status, _ = self.post(self.service.api_post_whatif_apply, "/api/whatif/apply",
                              {"patient_id": "PAT-NOT-HERE", "egfr": 40})
        self.assertEqual(status, 404)


class TestBenchmarkRoute(unittest.TestCase):

    def setUp(self):
        self.service = HealthGraphService(BUNDLE_PATH)

    def test_it_runs_and_leaves_the_loaded_records_alone(self):
        before = len(self.service.repo.list_resources(resource_type="Patient"))
        res = asyncio.run(self.service.api_post_benchmark_run(
            make_request("POST", "/api/benchmark/run", json_body={"size": 30, "seed": 5})))
        self.assertEqual(res.status_code, 200)
        payload = json.loads(res.body.decode("utf-8"))
        self.assertEqual(payload["patients"], 30)
        self.assertEqual(len(self.service.repo.list_resources(resource_type="Patient")), before)

    def test_an_oversized_run_is_refused_with_the_command_line_instead(self):
        res = asyncio.run(self.service.api_post_benchmark_run(
            make_request("POST", "/api/benchmark/run", json_body={"size": 99999})))
        self.assertEqual(res.status_code, 400)
        self.assertIn("run_benchmark.py", json.loads(res.body.decode("utf-8"))["error"])


if __name__ == "__main__":
    unittest.main()
