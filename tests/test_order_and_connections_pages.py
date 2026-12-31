"""
Check an order and Connections say only what the engine and the record support.

Their words are built in frontend/src/orderCheck.js and connections.js. These
tests feed those files the engine's real answers for every sample patient.
"""

import json
import subprocess

import pytest

from tests.test_record_page import FRONTEND, IDS, NODE, client, order

pytestmark = pytest.mark.skipif(not NODE, reason="needs Node to run the pages' own code")

RUN = """
import { readFileSync } from 'node:fs';
import { describeOrder } from './src/orderCheck.js';
import { buildMap, linksOf } from './src/connections.js';
const { orders, maps } = JSON.parse(readFileSync(0, 'utf8'));
console.log(JSON.stringify({
  orders: orders.map(([check, genes]) => describeOrder(check, genes)),
  maps: maps.map((m) => { const map = buildMap(m); return { ...map, linksOf: Object.fromEntries([...map.focuses, ...Object.keys(map.nodes)].map((id) => [id, linksOf(map, id)])) }; }),
}));
"""

CATALOGUE = client.get("/api/pgx/guidelines").json()["catalogue"]
DRUGS = sorted({r["drug"] for r in CATALOGUE}) + ["Clopidogrel (Plavix)", "Codeine / Tramadol", "Ticagrelor"]


def get(path):
    return client.get(path).json()


@pytest.fixture(scope="module")
def built():
    genes = {i: get(f"/api/pgx/profile/{i}") for i in IDS}
    checks = {(i, d): order(i, d) for i in IDS for d in DRUGS}
    maps = [{
        "graph": get(f"/api/graph/patient/{i}"),
        "events": get(f"/api/patient/{i}/dossier")["timeline"]["events"],
        "alerts": get(f"/api/patient/{i}/cds-alerts")["alerts"],
        "genes": genes[i],
        "check": checks[(i, "Clopidogrel (Plavix)")],
    } for i in IDS]
    done = subprocess.run([NODE, "--input-type=module", "-e", RUN], cwd=FRONTEND, text=True, encoding="utf-8", timeout=60,
                          input=json.dumps({"orders": [[c, genes[i]] for (i, _), c in checks.items()], "maps": maps}), capture_output=True)
    assert done.returncode == 0, done.stderr
    out = json.loads(done.stdout)
    return {"checks": checks, "orders": dict(zip(checks, out["orders"])), "maps": dict(zip(IDS, out["maps"])),
            "graphs": dict(zip(IDS, [m["graph"] for m in maps]))}


# --- Check an order -----------------------------------------------------------

def test_the_answer_always_matches_the_engine(built):
    expected = {"CONTRAINDICATED": "stopped", "WARNING": "held", "PASSED": "clear", "NOT_ASSESSED": "unknown", "NO_RULE": "unknown"}
    for key, check in built["checks"].items():
        assert built["orders"][key]["state"] == expected[check["safetyStatus"]], key


def test_only_a_clear_answer_keeps_a_full_heartbeat(built):
    for page in built["orders"].values():
        assert (page["level"] == 1) == (page["state"] == "clear")
        assert (page["level"] == 0) == (page["state"] == "stopped")


def test_an_order_nobody_could_check_is_never_called_fine(built):
    for key, page in built["orders"].items():
        words = json.dumps(page).lower()
        if page["state"] == "unknown":
            assert "does not mean" in words, key
            assert "no conflict" not in words, key


def test_the_gene_result_shown_is_the_patients_own(built):
    steps = dict(built["orders"][("PAT-THORNE-02", "Codeine / Tramadol")]["steps"])
    assert "ultrarapid" in steps["This patient's result"]
    steps = dict(built["orders"][("PAT-VANCE-01", "codeine")]["steps"])
    assert "*1/*1" in steps["This patient's result"]
    steps = dict(built["orders"][("PAT-CHEN-03", "clopidogrel")]["steps"])
    assert steps["This patient's result"] == "Not on file"


# --- Connections ----------------------------------------------------------------

def test_every_record_link_is_kept_and_none_is_added(built):
    for i, page in built["maps"].items():
        patient = f"Patient/{i}"
        real = {(e["source"], e["target"]) for e in built["graphs"][i]["edges"] if patient not in (e["source"], e["target"])}
        assert {(l["from"], l["to"]) for l in page["links"]} == real, i


def test_no_id_codes_are_shown(built):
    for page in built["maps"].values():
        for node in page["nodes"].values():
            for code in ("ENC-", "OBS-", "PRAC-", "COND-", "MED-", "undefined", "NaN"):
                assert code not in node["name"] + node["detail"], node


def test_eleanor_opens_on_the_stopped_order_marked_as_an_example(built):
    page = built["maps"]["PAT-VANCE-01"]
    first = page["nodes"].get(page["start"]) or page["example"]
    assert first["example"] and "Example" in first["detail"]
    assert "CYP2C19" in json.dumps(page["linksOf"][page["start"]])
    assert all(m["example"] is None for i, m in built["maps"].items() if i != "PAT-VANCE-01")


def test_metformin_shows_why_who_and_what_to_watch(built):
    page = built["maps"]["PAT-VANCE-01"]
    links = {l["relation"]: l["name"] for l in page["linksOf"]["MedicationRequest/MED-VANCE-METFORMIN"]}
    assert links["Prescribed for"] == "Type 2 diabetes"
    assert links["Prescribed by"] == "Dr. Sarah Jenkins"
    assert links["A rule compares it with"].startswith("Kidney function 57")


def test_marcus_statin_is_joined_to_his_gene_result(built):
    page = built["maps"]["PAT-THORNE-02"]
    assert page["start"] == "MedicationRequest/MED-THORNE-ATORVASTATIN"
    assert "SLCO1B1" in json.dumps(page["linksOf"][page["start"]])


def test_a_doctor_who_is_not_in_the_record_is_not_given_a_name(built):
    page = built["maps"]["PAT-ANOMALY-05"]
    doctor = page["nodes"]["Practitioner/PRAC-99999"]
    assert doctor["missing"] and doctor["name"] == "A doctor who isn't in the record"


def test_every_patient_has_somewhere_to_start(built):
    for i, page in built["maps"].items():
        assert page["start"] in page["focuses"] and page["linksOf"][page["start"]], i
