"""Every inner page opens with the same teal top, named as the menu names it, in text large enough to read."""
import os
import re

import pytest

SRC = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "frontend", "src")
PAGES = {
    "privacy": "PrivacySandbox", "ehr-sim": "EhrSimulator", "copilot": "ClinicalCopilot",
    "rosetta": "RosettaStone", "pipeline": "InteropLab", "terminology": "TerminologyMap",
    "smart": "SmartOnFhir", "subscriptions": "SubscriptionsConsole", "benchmark": "BenchmarkLab",
    "quality": "QualityLedger", "actuarial": "ActuarialSandbox", "api": "ArchitectureAndApi",
}
OLD_ACCENTS = ("#6366F1", "#4F46E5", "#818CF8", "#4A0E4E", "#0284C7", "#38BDF8", "#2563EB", "#3B82F6", "99, 102, 241", "74, 14, 78")


def source(*parts):
    with open(os.path.join(SRC, *parts), encoding="utf-8") as handle:
        return handle.read()


@pytest.mark.parametrize("tab,name", PAGES.items())
def test_page_opens_with_the_shared_top(tab, name):
    page = source("components", f"{name}.jsx")
    assert f'<PageTop tab="{tab}"' in page
    assert "<h1" not in page, "the shared top holds the only page title, taken from the menu"


def test_every_menu_entry_is_a_page_with_the_shared_top():
    tabs = set(re.findall(r"\['([\w-]+)', '", source("components", "Header.jsx")))
    assert tabs == set(PAGES) | {"dossier", "graph", "pgx"}


@pytest.mark.parametrize("name", PAGES.values())
def test_page_uses_the_one_palette(name):
    page = source("components", f"{name}.jsx")
    assert not [c for c in OLD_ACCENTS if c.lower() in page.lower()]


def test_no_text_is_smaller_than_13px():
    small = []
    for name in os.listdir(os.path.join(SRC, "components")):
        for size in re.findall(r"fontSize(?:: '|=\"|=\{)([\d.]+)", source("components", name)):
            if float(size) < 13:
                small.append((name, size))
    small += [("index.css", s) for s in re.findall(r"font-size: ([\d.]+)px", source("index.css")) if float(s) < 13]
    assert not small, small


@pytest.mark.parametrize("name", ["PrivacySandbox", "EhrSimulator", "ClinicalCopilot"])
def test_the_header_holds_the_only_patient_picker(name):
    assert "setPatientId" not in source("components", f"{name}.jsx")


def test_the_build_page_types_in_no_counts_and_reports_the_real_status():
    """It said 69 links, which the engine does not count, and "OK" after a 404."""
    page = source("components", "ArchitectureAndApi.jsx")
    assert "69 typed" not in page and "65 " not in page and "{httpStatus} OK" not in page


def test_signing_an_order_does_not_claim_to_send_it():
    page = source("components", "EhrSimulator.jsx")
    assert "Transmitted" not in page and "DR-REED" not in page


def test_connecting_a_hospital_uses_the_practice_sign_in():
    """The button sent an invented code to a real server, so it always failed, and the
    last step would have swapped every sample patient for whatever came back."""
    import base64
    import hashlib

    from starlette.testclient import TestClient

    from healthgraph.app import app

    page = source("components", "SmartOnFhir.jsx")
    assert "api.signInToPractice" in page and "ingestSmartPatient" not in page
    client = TestClient(app)
    verifier = "v" * 64
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    ask = {"launch": "PAT-THORNE-02", "code_challenge": challenge}
    code = client.get("/oauth/authorize", params=ask).json()["code"]
    assert client.post("/oauth/token", json={"code": code, "code_verifier": "wrong"}).status_code == 400
    token = client.post("/oauth/token", json={"code": code, "code_verifier": verifier}).json()
    assert token["patient"] == "PAT-THORNE-02" and token["access_token"]


@pytest.mark.parametrize("name", list(PAGES.values()) + ["PatientDossier", "WhatIfPanel"])
def test_no_purple_or_blue_tokens(name):
    assert not re.findall(r"var\(--(?:indigo|azure|purple)", source("components", f"{name}.jsx"))
