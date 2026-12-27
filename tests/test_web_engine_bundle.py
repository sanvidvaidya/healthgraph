"""The website downloads frontend/public/engine/engine.zip and runs it in the
browser. These tests fail if that zip is not a copy of the healthgraph
package in this repository, so the live site cannot quietly run older code
than the tests check.

Line endings are normalised to LF on both sides, exactly as the builder does
it, so that a bundle built on Windows and one built on Linux are the same
bundle and this check means the same thing on either."""

import hashlib
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / "frontend" / "public" / "engine"


def _source_files():
    files = [p for p in (ROOT / "healthgraph").rglob("*.py") if "__pycache__" not in p.parts]
    files.append(ROOT / "healthgraph" / "data" / "synthetic_bundle.json")
    return {
        p.relative_to(ROOT).as_posix(): p.read_bytes().replace(b"\r\n", b"\n")
        for p in sorted(files)
    }


def test_manifest_hashes_match_source():
    manifest = json.loads((ENGINE / "manifest.json").read_text(encoding="utf-8"))
    source = _source_files()
    expected = {name: hashlib.sha256(data).hexdigest() for name, data in source.items()}
    assert manifest["files"] == expected, "engine bundle is stale: run python scripts/build_web_engine.py"


def test_zip_contents_match_source():
    source = _source_files()
    with zipfile.ZipFile(ENGINE / "engine.zip") as bundle:
        names = sorted(bundle.namelist())
        assert names == sorted(source), "engine.zip file list differs from the healthgraph package"
        for name in names:
            assert bundle.read(name) == source[name], f"{name} in engine.zip differs from the repository"


def test_cohort_counts_are_honest():
    manifest = json.loads((ENGINE / "manifest.json").read_text(encoding="utf-8"))
    cohort = json.loads((ROOT / "healthgraph" / "data" / "synthetic_bundle.json").read_text(encoding="utf-8"))
    resources = [e["resource"] for e in cohort["entry"]]
    assert manifest["cohort"]["bundleEntries"] == len(resources)
    assert manifest["cohort"]["uniqueResources"] == len({(r["resourceType"], r["id"]) for r in resources})
    assert manifest["cohort"]["synthetic"] is True
