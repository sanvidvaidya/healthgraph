"""
The Record page says only what the patient's own record supports.

The page's words are built in frontend/src/recordSummary.js. These tests feed
that file real answers from the engine, for every sample patient, and check
what it would put on screen.
"""

import json
import os
import shutil
import subprocess

import pytest
from starlette.testclient import TestClient

from healthgraph.app import app

FRONTEND = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "frontend")
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(not NODE, reason="needs Node to run the page's own code")

client = TestClient(app)

RUN = """
import { readFileSync } from 'node:fs';
import { summarise } from './src/recordSummary.js';
console.log(JSON.stringify(JSON.parse(readFileSync(0, 'utf8')).map(summarise)));
"""


def order(patient_id, drug):
    return client.post("/api/pgx/pre-order-check",
                       json={"patient_id": patient_id, "drug_name": drug, "rxnorm_code": ""}).json()


def inputs(patient_id):
    check = order(patient_id, "Clopidogrel (Plavix)")
    alternatives = (check["alert"] or {}).get("alternativeMedications") or []
    return {
        "dossier": client.get(f"/api/patient/{patient_id}/dossier").json(),
        "alerts": client.get(f"/api/patient/{patient_id}/cds-alerts").json()["alerts"],
        "priorAuth": client.get(f"/api/patient/{patient_id}/prior-auth-readiness").json(),
        "genes": client.get(f"/api/pgx/profile/{patient_id}").json(),
        "check": check,
        "altCheck": order(patient_id, alternatives[0].split(" (")[0]) if alternatives else None,
    }


IDS = ["PAT-VANCE-01", "PAT-THORNE-02", "PAT-CHEN-03", "PAT-ROSS-04", "PAT-ANOMALY-05"]


@pytest.fixture(scope="module")
def pages():
    done = subprocess.run([NODE, "--input-type=module", "-e", RUN], cwd=FRONTEND, text=True, encoding="utf-8",
                          input=json.dumps([inputs(i) for i in IDS]), capture_output=True, timeout=60)
    assert done.returncode == 0, done.stderr
    return dict(zip(IDS, json.loads(done.stdout)))


def test_only_eleanor_opens_on_a_stopped_order(pages):
    assert {i: p["top"]["kind"] for i, p in pages.items()} == {
        "PAT-VANCE-01": "stopped", "PAT-THORNE-02": "medicine", "PAT-CHEN-03": "quiet",
        "PAT-ROSS-04": "quiet", "PAT-ANOMALY-05": "alert"}


def test_the_alternative_is_never_called_safe(pages):
    # The engine has no rule for ticagrelor, so the page may only say who suggested it.
    first, second = pages["PAT-VANCE-01"]["top"]["options"]
    assert first["stopped"] and "Clopidogrel" in first["name"]
    assert second["name"] == "Ticagrelor" and not second["stopped"]
    words = json.dumps(second).lower()
    assert "no gene rule of its own" in words
    assert "safe" not in words and "passed" not in words


def test_a_patient_without_gene_results_is_told_so(pages):
    for i in ("PAT-CHEN-03", "PAT-ROSS-04"):
        assert "no gene results" in pages[i]["top"]["text"].lower()


def test_marcus_opens_on_the_medicine_he_takes(pages):
    words = json.dumps(pages["PAT-THORNE-02"]["top"])
    assert "Atorvastatin" in words and "SLCO1B1" in words and "20 mg" in words


def test_charts_use_the_readings_in_the_record(pages):
    sugar, kidney, pressure = pages["PAT-VANCE-01"]["measures"]
    assert [p["value"] for p in sugar["points"]] == [9.4, 8.3, 8.8, 7.6, 7.0]
    assert "9.4%" in sugar["caption"] and "7.0%" in sugar["caption"]
    assert [p["date"] for p in kidney["points"]] == ["2023-03-14", "2023-09-18", "2024-08-22", "2025-05-10"]
    assert [p["value"] for p in pressure["points"]] == [148, 138, 154, 126]
    assert "154" in pressure["caption"], "the highest reading is not hidden between the first and the latest"
    assert "18.2" in pages["PAT-THORNE-02"]["measures"][0]["caption"]
    # One reading is not a trend.
    assert pages["PAT-CHEN-03"]["measures"] == [] and pages["PAT-ROSS-04"]["measures"] == []


def test_a_visit_lists_what_was_recorded_that_day(pages):
    days = {d["date"]: d for d in pages["PAT-VANCE-01"]["days"]}
    er = days["2024-02-11"]
    assert er["title"].startswith("Emergency visit")
    assert "342 mg/dL" in er["text"]
    assert "Empagliflozin" in days["2024-08-22"]["text"]


def test_a_missing_prescriber_is_said_in_plain_words(pages):
    assert "doctor who isn't in the record" in pages["PAT-ANOMALY-05"]["top"]["options"][0]["verdict"]


def test_advice_is_in_plain_words(pages):
    words = json.dumps(pages, ensure_ascii=False)
    assert "Check kidney function every 3 to 6 months" in words
    for jargon in ("renal function surveillance", "antihyperglycemic", "practitioner registry", "MedicationRequest"):
        assert jargon not in words


def test_nothing_is_missing_or_half_written(pages):
    for i, page in pages.items():
        words = json.dumps(page, ensure_ascii=False)
        for bad in ("undefined", "NaN", "null", "[object", "Invalid Date"):
            assert bad not in words, f"{i}: {bad}"
        assert page["name"] and page["matters"]


def test_the_page_uses_the_tested_summary():
    with open(os.path.join(FRONTEND, "src", "components", "PatientDossier.jsx"), encoding="utf-8") as f:
        assert "summarise(" in f.read()
