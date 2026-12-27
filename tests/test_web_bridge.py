"""The website runs healthgraph.web_bridge inside Pyodide. These tests prove
that the bridge returns exactly what the HTTP server returns for the same
request, so the live site and the local server cannot drift apart."""

import asyncio
import json

import pytest
from starlette.testclient import TestClient

from healthgraph.app import app
from healthgraph.web_bridge import handle_request

client = TestClient(app)

GET_PATHS = [
    "/api/stats",
    "/api/patients",
    "/api/patient/PAT-VANCE-01/dossier",
    "/api/patient/PAT-VANCE-01/cds-alerts",
    "/api/patient/PAT-ANOMALY-05/prior-auth-readiness",
    "/api/patient/PAT-VANCE-01/hcc-gaps",
    "/api/patient/PAT-VANCE-01/medication-rec",
    "/api/patient/PAT-VANCE-01/transfer-readiness",
    "/api/graph",
    "/api/graph/patient/PAT-VANCE-01",
    "/api/timeline/patient/PAT-VANCE-01",
    "/api/quality/audit",
    "/api/terminology",
    "/api/search?q=metformin",
    "/api/resources?type=Observation",
    "/api/pgx/guidelines",
    "/api/sdoh/catalogs",
    "/fhir/Patient",
    "/fhir/Patient/PAT-VANCE-01",
    "/cds-services",
]


def bridge(method, target, body=None):
    raw = asyncio.run(handle_request(method, target, json.dumps(body) if body is not None else ""))
    out = json.loads(raw)
    return out["status"], out["body"]


@pytest.mark.parametrize("path", GET_PATHS)
def test_bridge_matches_http_server(path):
    http = client.get(path)
    status, body = bridge("GET", path)
    assert status == http.status_code
    assert json.loads(body) == http.json()


def test_bridge_post_matches_http_server():
    payload = {"patientId": "PAT-VANCE-01", "queryType": "prior_auth", "customText": ""}
    http = client.post("/api/copilot/query", json=payload)
    status, body = bridge("POST", "/api/copilot/query", payload)
    assert status == http.status_code == 200
    assert json.loads(body) == http.json()


def test_bridge_reports_real_errors():
    status, _ = bridge("GET", "/api/does-not-exist")
    assert status == 404


def test_smart_discovery_uses_the_page_host():
    """In the browser the worker passes the site's own host, so the SMART
    issuer is whatever address the visitor opened, never a hard-coded one."""
    result = json.loads(asyncio.run(handle_request("GET", "/.well-known/smart-configuration", "", json.dumps({"host": "healthgraph.example.org"}))))
    assert result["status"] == 200
    assert json.loads(result["body"])["issuer"] == "https://healthgraph.example.org"
