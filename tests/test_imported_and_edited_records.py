"""
Records a visitor brings or edits are read as carefully as the five sample patients.

Each test is a case that went wrong before: an undated prescription that vanished,
a patient with only test results, a date without a time, and an edit that changed nothing.
"""

import json
import subprocess

import pytest

from tests.test_record_page import FRONTEND, IDS, NODE, client, inputs

needs_node = pytest.mark.skipif(not NODE, reason="needs Node to run the pages' own code")

PATIENT = {"resourceType": "Patient", "id": "P1", "name": [{"family": "Kim", "given": ["David"]}], "birthDate": "1957-03-19"}
SUBJECT = {"reference": "Patient/P1"}
STATIN = {"resourceType": "MedicationRequest", "id": "M1", "status": "active", "intent": "order", "subject": SUBJECT,
          "medicationCodeableConcept": {"coding": [{"code": "259255", "display": "Atorvastatin 40 MG Oral Tablet"}]}}
STOPPED = {**STATIN, "id": "M2", "status": "stopped", "medicationCodeableConcept": {"text": "Warfarin 5 mg Oral Tablet"}}
ASTHMA = {"resourceType": "Condition", "id": "C1", "subject": SUBJECT, "code": {"text": "Asthma"}}
PULSE = {"resourceType": "Observation", "id": "O1", "status": "final", "subject": SUBJECT, "effectiveDateTime": "2024-01-15T08:30:00Z",
         "code": {"coding": [{"system": "http://loinc.org", "code": "8867-4", "display": "Heart rate"}]},
         "valueQuantity": {"value": 68, "unit": "beats/minute"}}


@pytest.fixture(autouse=True)
def original_records():
    client.post("/api/bundle/reset")
    yield
    client.post("/api/bundle/reset")


def load(*resources):
    body = {"resourceType": "Bundle", "type": "collection", "entry": [{"resource": r} for r in (PATIENT, *resources)]}
    done = client.post("/api/bundle/import", json=body)
    assert done.status_code == 200
    return done.json()["importedPatientId"]


def run(code, data):
    done = subprocess.run([NODE, "--input-type=module", "-e",
                           "import { readFileSync } from 'node:fs'; const input = JSON.parse(readFileSync(0, 'utf8'));" + code],
                          cwd=FRONTEND, text=True, encoding="utf-8", input=json.dumps(data), capture_output=True, timeout=60)
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)


def record_page(patient_id):
    return run("import { summarise } from './src/recordSummary.js'; console.log(JSON.stringify(summarise(input)));", inputs(patient_id))


def connections(patient_id):
    data = {"graph": client.get(f"/api/graph/patient/{patient_id}").json(),
            "events": client.get(f"/api/patient/{patient_id}/dossier").json()["timeline"]["events"]}
    return run("import { buildMap, linksOf } from './src/connections.js'; const m = buildMap(input);"
               "console.log(JSON.stringify({ ...m, start: m.start ?? null, links: m.start ? linksOf(m, m.start) : [] }));", data)


def matters(page):
    return {m["title"]: m["text"] for m in page["matters"]}


@needs_node
def test_an_undated_medicine_and_condition_are_still_on_the_record():
    page = record_page(load(STATIN, STOPPED, ASTHMA))
    assert matters(page)["1 current medicine"] == "Atorvastatin 40 MG"
    assert "Asthma" in page["intro"]


@needs_node
def test_a_medicine_named_only_by_its_code_shows_the_name_that_came_with_it():
    assert connections(load(STATIN))["nodes"]["MedicationRequest/M1"]["name"] == "Atorvastatin 40 MG"


@needs_node
def test_a_measurement_named_only_by_its_code_is_not_called_observation():
    assert record_page(load(PULSE))["days"][0]["text"] == "Measured: Heart rate 68 beats/minute."


@needs_node
def test_connections_opens_for_a_patient_with_only_test_results():
    page = connections(load(PULSE))
    assert page["nodes"][page["start"]]["name"] == "Heart rate 68 beats/minute"


@needs_node
def test_connections_says_so_when_there_is_nothing_to_connect():
    page = connections(load())
    assert page["start"] is None and page["focuses"] == []


@needs_node
def test_a_critical_warning_weakens_the_heartbeat():
    levels = lambda page: [o.get("level") for o in page["top"]["options"]]
    assert levels(record_page("PAT-VANCE-01")) == [0, 1]
    assert levels(record_page("PAT-CHEN-03")) == [1]
    client.post("/api/whatif/apply", json={"patient_id": "PAT-VANCE-01", "egfr": 20})
    assert levels(record_page("PAT-VANCE-01")) == [0.5]


FACTS = "import { editableFacts } from './src/editable.js'; console.log(JSON.stringify(input.map(([d, g]) => editableFacts(d, g))));"


@needs_node
def test_the_edit_panel_offers_only_what_the_patient_has():
    found = dict(zip(IDS, run(FACTS, [[client.get(f"/api/patient/{i}/dossier").json(), client.get(f"/api/pgx/profile/{i}").json()] for i in IDS])))
    assert found["PAT-VANCE-01"] == {"egfr": 57, "hba1c": 7, "cyp2c19": True, "diabetes": True, "metformin": True}
    assert found["PAT-CHEN-03"] == {"egfr": None, "hba1c": None, "cyp2c19": False, "diabetes": False, "metformin": False}


@pytest.mark.parametrize("edit", [{"egfr": 57}, {"hba1c": 7}, {"remove_genes": ["CYP2C19"]}, {"remove_conditions": ["E11"]}, {}])
def test_an_edit_that_changes_nothing_says_so(edit):
    answer = client.post("/api/whatif/apply", json={"patient_id": "PAT-CHEN-03", **edit}).json()
    assert answer["changed"] is False
    assert not any(c.startswith("Removed") for c in answer["changes"])


@pytest.mark.parametrize("edit", [{"egfr": 20}, {"remove_genes": ["CYP2C19"]}, {"remove_conditions": ["E11"]}, {"remove_medications": ["metformin"]}])
def test_an_edit_that_changes_the_record_says_so(edit):
    assert client.post("/api/whatif/apply", json={"patient_id": "PAT-VANCE-01", **edit}).json()["changed"] is True


def test_setting_a_result_to_the_value_it_has_is_not_a_change():
    assert client.post("/api/whatif/apply", json={"patient_id": "PAT-VANCE-01", "egfr": 57}).json()["changed"] is False


READING = {"resourceType": "Observation", "id": "O9", "status": "final", "code": {"text": "Glucose"},
           "subject": {"reference": "Patient/PAT-VANCE-01"}, "encounter": {"reference": "Encounter/ENC-VANCE-2023-03"}}


def early(when):
    done = client.post("/api/chaos/check", json={**READING, "effectiveDateTime": when})
    assert done.status_code == 200
    return [f["scenario"] for f in done.json()["contextFindings"]]


def test_a_date_without_a_time_is_compared_by_day():
    start = client.get("/api/patient/PAT-VANCE-01/dossier").json()
    visit = next(e for e in start["resourcesByType"]["Encounter"] if e["id"] == "ENC-VANCE-2023-03")["period"]["start"]
    assert early("2023-01-15") == ["TEMPORAL_INVERSION"]
    assert early(visit[:10]) == [], "the same day is not before the visit"
    assert early("2023-01-15T08:00:00") == ["TEMPORAL_INVERSION"]


@pytest.mark.parametrize("field,value", [("valueQuantity", "7.8"), ("code", "glucose"), ("encounter", "ENC"), ("code", {"coding": ["x"]})])
def test_a_field_of_the_wrong_kind_does_not_crash_the_arrival_checks(field, value):
    assert client.post("/api/chaos/check", json={**READING, field: value}).status_code == 200


@pytest.mark.parametrize("name", ["Eleanor Vance", ["Eleanor"], [{"family": "Vance", "given": "Eleanor"}]])
def test_a_malformed_name_does_not_crash_the_arrival_checks(name):
    assert client.post("/api/chaos/check", json={"resourceType": "Patient", "id": "P9", "name": name}).status_code == 200


@pytest.mark.parametrize("path", ["/api/chaos/check", "/api/validate"])
def test_a_body_that_is_not_a_record_is_refused(path):
    assert client.post(path, json=["not", "a", "record"]).status_code == 400


PARTS = "import { messageParts } from './src/oldMessage.js'; console.log(JSON.stringify(messageParts(...input)));"
SUMMARY = ('<ClinicalDocument><effectiveTime value="20250102"/><patient><name><family>Testname</family><given>Ana</given></name>'
           '<birthTime value="19700203"/></patient><text>Some prose.</text></ClinicalDocument>')


@needs_node
def test_the_care_summary_side_shows_the_message_that_was_converted():
    done = client.post("/api/rosetta/convert", json={"format": "ccda", "rawText": SUMMARY}).json()
    parts = run(PARTS, ["ccda", SUMMARY, done["bundle"]])
    assert [p["seg"] for p in parts] == ["HEADER", "PATIENT", "NARRATIVE"], "no diagnosis was sent, so none is shown"
    assert "Ana Testname" in parts[1]["detail"] and "1970-02-03" in parts[1]["detail"]
    assert "Okafor" not in json.dumps(parts)


@needs_node
def test_a_blank_field_in_an_old_message_is_not_filled_in():
    text = json.dumps(run(PARTS, ["hl7v2", "MSH|^~\\&\nPID|1\nPV1|1", None]))
    assert "not given" in text
    for invented in ("NOW", "Staff", "Ambulatory", "MRN"):
        assert invented not in text


@needs_node
def test_conditions_and_medicines_stay_in_date_order_with_undated_ones_last():
    assert "Type 2 diabetes, high blood pressure and kidney disease" in record_page("PAT-VANCE-01")["intro"]
    late = {**STATIN, "id": "M3", "authoredOn": "2024-05-01", "medicationCodeableConcept": {"text": "Later"}}
    early = {**STATIN, "id": "M4", "authoredOn": "2023-05-01", "medicationCodeableConcept": {"text": "Earlier"}}
    assert matters(record_page(load(STATIN, late, early)))["3 current medicines"] == "Earlier, Later and Atorvastatin 40 MG"
