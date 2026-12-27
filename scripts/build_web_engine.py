"""Package the HealthGraph Python engine for the in-browser (Pyodide) runtime.

Writes ``frontend/public/engine/engine.zip`` and ``manifest.json``:

* ``healthgraph/**/*.py``                    - the exact package pytest runs
* ``healthgraph/data/synthetic_bundle.json`` - the synthetic FHIR cohort

The manifest records a SHA-256 for every file in the zip so the website can
show, and ``tests/test_web_engine_bundle.py`` can check, that the browser
runs the same code that is in this repository.

Line endings are normalised to LF before hashing and zipping. Git hands a
Windows checkout CRLF and a Linux one LF, so without this the same commit
built on two machines produces two different bundles, and the check above
fails on whichever machine did not build it.

    python scripts/build_web_engine.py
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ROOT / "healthgraph"
OUT_DIR = ROOT / "frontend" / "public" / "engine"
FIXED_TIME = (2026, 1, 1, 0, 0, 0)


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def read_normalised(path: Path) -> bytes:
    """The file's bytes with CRLF line endings rewritten as LF."""
    return path.read_bytes().replace(b"\r\n", b"\n")


def bundle_files() -> list[Path]:
    files = [p for p in PACKAGE.rglob("*.py") if "__pycache__" not in p.parts]
    files.append(PACKAGE / "data" / "synthetic_bundle.json")
    return sorted(files)


def build() -> dict:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    hashes: dict[str, str] = {}
    with zipfile.ZipFile(OUT_DIR / "engine.zip", "w", zipfile.ZIP_DEFLATED) as bundle:
        for path in bundle_files():
            name = path.relative_to(ROOT).as_posix()
            data = read_normalised(path)
            info = zipfile.ZipInfo(name, FIXED_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            bundle.writestr(info, data)
            hashes[name] = sha256(data)

    cohort = json.loads((PACKAGE / "data" / "synthetic_bundle.json").read_text(encoding="utf-8"))
    resources = [e["resource"] for e in cohort.get("entry", []) if "resource" in e]
    manifest = {
        "package": "healthgraph",
        "entrypoint": "healthgraph.web_bridge.handle_request",
        "files": hashes,
        "sourceDigest": sha256("".join(f"{k}:{v}\n" for k, v in sorted(hashes.items())).encode()),
        "cohort": {
            "bundleEntries": len(resources),
            "uniqueResources": len({(r.get("resourceType"), r.get("id")) for r in resources}),
            "patients": sum(1 for r in resources if r.get("resourceType") == "Patient"),
            "synthetic": True,
        },
    }
    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest


if __name__ == "__main__":
    m = build()
    print(f"engine.zip: {len(m['files'])} files, {m['cohort']['uniqueResources']} unique resources, {m['cohort']['patients']} patients")
