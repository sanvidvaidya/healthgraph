"""
In-browser bridge for the HealthGraph engine.

The public website runs this package inside Pyodide (CPython compiled to
WebAssembly) in a Web Worker. Instead of sending HTTP requests to a server,
the website hands each request to ``handle_request``, which builds an ASGI
scope and passes it to the same Starlette route table that ``python app.py``
serves locally and that the pytest suite exercises. No handler is rewritten
for the browser; only the transport changes.

Two differences from the local server, both by design:

* Middleware (CORS and security headers) is skipped. The worker talks to
  the page directly, so there is no cross-origin request to police.
* Python has no sockets in a browser. The worker installs ``pyodide-http``,
  which sends ``urllib`` calls through the browser's XMLHttpRequest, so SMART
  discovery against a public FHIR server works only when that server allows
  cross-origin requests. Otherwise the handler returns its normal error.
"""

from __future__ import annotations

import json
from typing import Any, Dict, List, Tuple
from urllib.parse import urlsplit

from healthgraph.app import app, service

__all__ = ["handle_request", "app", "service"]


def _build_scope(method: str, target: str, body: bytes, headers: Dict[str, str]) -> Dict[str, Any]:
    parts = urlsplit(target)
    path = parts.path or "/"
    raw_headers: List[Tuple[bytes, bytes]] = []
    for key, value in headers.items():
        raw_headers.append((key.lower().encode("latin-1"), str(value).encode("latin-1")))
    names = {k for k, _ in raw_headers}
    if body and b"content-type" not in names:
        raw_headers.append((b"content-type", b"application/json"))
    raw_headers.append((b"content-length", str(len(body)).encode("latin-1")))
    if b"host" not in names:
        raw_headers.append((b"host", b"healthgraph.browser"))
    return {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": "2.3"},
        "http_version": "1.1",
        "method": method.upper(),
        "scheme": "https",
        "path": path,
        "raw_path": path.encode("utf-8"),
        "root_path": "",
        "query_string": parts.query.encode("latin-1"),
        "headers": raw_headers,
        "client": ("browser", 0),
        "server": ("healthgraph.browser", 443),
        "state": {},
    }


async def handle_request(method: str, target: str, body_text: str = "", headers_json: str = "{}") -> str:
    """Run one request through the real route table.

    Returns a JSON string ``{"status": int, "headers": {...}, "body": str}`` so
    the JavaScript side receives a plain value instead of Python proxies.
    """
    body = (body_text or "").encode("utf-8")
    headers = json.loads(headers_json or "{}")
    scope = _build_scope(method, target, body, headers)

    delivered = False

    async def receive() -> Dict[str, Any]:
        nonlocal delivered
        if not delivered:
            delivered = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    status = 500
    response_headers: Dict[str, str] = {}
    chunks: List[bytes] = []

    async def send(message: Dict[str, Any]) -> None:
        nonlocal status
        if message["type"] == "http.response.start":
            status = int(message["status"])
            for key, value in message.get("headers", []):
                response_headers[key.decode("latin-1")] = value.decode("latin-1")
        elif message["type"] == "http.response.body":
            chunks.append(message.get("body", b""))

    await app.router(scope, receive, send)
    return json.dumps(
        {
            "status": status,
            "headers": response_headers,
            "body": b"".join(chunks).decode("utf-8", errors="replace"),
        }
    )

