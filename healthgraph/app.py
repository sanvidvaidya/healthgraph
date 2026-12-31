"""
HealthGraph Application Server & Entrypoint.

Starts the Starlette ASGI application serving the educational UI and FHIR R4 API.
"""

import os
import sys
from starlette.applications import Starlette
from starlette.responses import HTMLResponse, FileResponse, PlainTextResponse, Response
from starlette.routing import Route, Mount
from starlette.staticfiles import StaticFiles
from starlette.middleware import Middleware
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.middleware.cors import CORSMiddleware

# Ensure healthgraph is on sys.path
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PARENT_DIR = os.path.dirname(BASE_DIR)
if PARENT_DIR not in sys.path:
    sys.path.insert(0, PARENT_DIR)

from healthgraph.api.routes import HealthGraphService

BUNDLE_PATH = os.path.join(BASE_DIR, "data", "synthetic_bundle.json")
DIST_DIR = os.path.join(PARENT_DIR, "frontend", "dist")
DIST_ASSETS = os.path.join(DIST_DIR, "assets")

service = HealthGraphService(BUNDLE_PATH)


async def serve_index(request):
    """Serves the single-page HealthGraph React application shell."""
    dist_index = os.path.join(DIST_DIR, "index.html")
    if os.path.exists(dist_index):
        with open(dist_index, "r", encoding="utf-8") as f:
            return HTMLResponse(f.read())
    return HTMLResponse("<h1>HealthGraph API Server</h1><p>Frontend assets not found. Build frontend/dist to view SPA.</p>", status_code=200)


async def serve_robots(request):
    """Serves robots.txt for search engine crawlers."""
    dist_robots = os.path.join(DIST_DIR, "robots.txt")
    if os.path.exists(dist_robots):
        return FileResponse(dist_robots, media_type="text/plain")
    return PlainTextResponse("User-agent: *\nAllow: /\nSitemap: https://healthgraph-8exr.vercel.app/sitemap.xml\n")


async def serve_sitemap(request):
    """Serves sitemap.xml for search engine indexing."""
    dist_sitemap = os.path.join(DIST_DIR, "sitemap.xml")
    if os.path.exists(dist_sitemap):
        return FileResponse(dist_sitemap, media_type="application/xml")
    return Response("<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\"><url><loc>https://healthgraph-8exr.vercel.app/</loc></url></urlset>", media_type="application/xml")


routes = [
    # UI Shell & Assets & SEO Metadata
    Route("/", endpoint=serve_index),
    Route("/robots.txt", endpoint=serve_robots, methods=["GET"]),
    Route("/sitemap.xml", endpoint=serve_sitemap, methods=["GET"]),
]

if os.path.exists(DIST_ASSETS):
    routes.append(Mount("/assets", app=StaticFiles(directory=DIST_ASSETS), name="assets"))

routes.extend([

    # FHIR Standard Endpoints
        # FHIR R4 Subscription & REST Hook Endpoints
    Route("/fhir/Subscription", endpoint=service.get_fhir_subscriptions, methods=["GET", "POST"]),
    Route("/fhir/Subscription/{id}", endpoint=service.get_fhir_subscription_instance, methods=["GET"]),
    Route("/fhir/Subscription/{id}", endpoint=service.put_fhir_subscription, methods=["PUT"]),
    Route("/fhir/Subscription/{id}", endpoint=service.delete_fhir_subscription, methods=["DELETE"]),
    Route("/api/subscriptions/notify", endpoint=service.api_post_subscription_notify, methods=["POST"]),
    Route("/api/subscriptions/audit-log", endpoint=service.api_get_subscription_audit_log, methods=["GET"]),
    Route("/api/subscriptions/simulate", endpoint=service.api_post_subscription_simulate, methods=["POST"]),
    Route("/api/pgx/guidelines", endpoint=service.api_get_pgx_guidelines, methods=["GET"]),
    Route("/api/pgx/profile/{id}", endpoint=service.api_get_patient_pgx_profile, methods=["GET"]),
    Route("/api/pgx/evaluate", endpoint=service.api_post_pgx_evaluate, methods=["POST"]),
    Route("/api/pgx/pre-order-check", endpoint=service.api_post_pgx_pre_order_check, methods=["POST"]),
    # SMART-on-FHIR Standard Discovery & OAuth2 Emulation
    Route("/.well-known/smart-configuration", endpoint=service.get_well_known_smart, methods=["GET"]),
    Route("/oauth/authorize", endpoint=service.oauth_authorize, methods=["GET", "POST"]),
    Route("/oauth/token", endpoint=service.oauth_token, methods=["POST"]),

    # ONC Cures Act § 170.315(g)(10) FHIR Bulk Data Access ($export)
    Route("/fhir/Patient/$export", endpoint=service.fhir_bulk_export_patient, methods=["GET", "POST"]),
    Route("/fhir/$export", endpoint=service.fhir_bulk_export_system, methods=["GET", "POST"]),
    Route("/fhir/Group/{id}/$export", endpoint=service.fhir_bulk_export_group, methods=["GET", "POST"]),
    Route("/fhir/bulk-status/{id}", endpoint=service.fhir_bulk_status, methods=["GET"]),
    Route("/fhir/bulk-download/{id}/{resource_file}", endpoint=service.fhir_bulk_download, methods=["GET"]),

    # Social Determinants of Health (SDOH) & Gravity Project
    Route("/api/sdoh/catalogs", endpoint=service.api_get_sdoh_catalogs, methods=["GET"]),
    Route("/api/sdoh/patient/{id}", endpoint=service.api_get_patient_sdoh, methods=["GET"]),
    Route("/api/sdoh/screen", endpoint=service.api_post_sdoh_screen, methods=["POST"]),

    Route("/fhir/metadata", endpoint=service.get_capability_statement, methods=["GET"]),
    Route("/fhir/{resource_type}", endpoint=service.get_fhir_resource_list, methods=["GET"]),
    Route("/fhir/{resource_type}/{id}", endpoint=service.get_fhir_resource_instance, methods=["GET"]),

    # Application Explorer Endpoints
    Route("/api/stats", endpoint=service.api_get_system_stats, methods=["GET"]),
    Route("/api/patients", endpoint=service.api_list_patients, methods=["GET"]),
    Route("/api/patient/{id}/dossier", endpoint=service.api_get_patient_dossier, methods=["GET"]),
    Route("/api/patient/{id}/cds-alerts", endpoint=service.api_get_patient_cds_alerts, methods=["GET"]),
    Route("/api/patients/{id}/cds-alerts", endpoint=service.api_get_patient_cds_alerts, methods=["GET"]),
    Route("/api/patient/{id}/prior-auth-readiness", endpoint=service.api_get_patient_prior_auth_readiness, methods=["GET"]),
    Route("/api/patient/{id}/hcc-gaps", endpoint=service.api_get_patient_hcc_gaps, methods=["GET"]),
    Route("/api/patient/{id}/medication-rec", endpoint=service.api_get_patient_medication_rec, methods=["GET"]),
    Route("/api/patient/{id}/transfer-readiness", endpoint=service.api_get_patient_transfer_readiness, methods=["GET"]),
    Route("/api/resources", endpoint=service.api_list_resources, methods=["GET"]),
    Route("/api/resource/{resource_type}/{id}", endpoint=service.api_get_resource_detail, methods=["GET"]),
    Route("/api/graph", endpoint=service.api_get_graph, methods=["GET"]),
    Route("/api/graph/patient/{id}", endpoint=service.api_get_patient_graph, methods=["GET"]),
    Route("/api/timeline/patient/{id}", endpoint=service.api_get_patient_timeline, methods=["GET"]),
    Route("/api/quality/audit", endpoint=service.api_get_quality_audit, methods=["GET"]),
    Route("/api/validate", endpoint=service.api_post_validate, methods=["POST"]),
    Route("/api/interop/pipeline", endpoint=service.api_get_interop_pipeline, methods=["GET"]),
    Route("/api/chaos/scenarios", endpoint=service.api_get_chaos_scenarios, methods=["GET"]),
    Route("/api/chaos/check", endpoint=service.api_post_chaos_check, methods=["POST"]),
    Route("/api/trials/screen", endpoint=service.api_get_trials_screen, methods=["GET"]),
    Route("/api/terminology", endpoint=service.api_get_terminology, methods=["GET"]),
    Route("/api/search", endpoint=service.api_get_search, methods=["GET"]),
    Route("/api/benchmark/run", endpoint=service.api_post_benchmark_run, methods=["POST"]),
    Route("/api/whatif/apply", endpoint=service.api_post_whatif_apply, methods=["POST"]),
    Route("/api/bundle/import", endpoint=service.api_post_bundle_import, methods=["POST"]),
    Route("/api/bundle/reset", endpoint=service.api_post_bundle_reset, methods=["POST"]),
    Route("/api/bundle/export", endpoint=service.api_get_bundle_export, methods=["GET"]),
    # SMART-on-FHIR Launch & Integration
    Route("/api/smart/presets", endpoint=service.api_get_smart_presets, methods=["GET"]),
    Route("/api/smart/discover", endpoint=service.api_smart_discover, methods=["GET"]),
    Route("/api/smart/exchange", endpoint=service.api_smart_exchange_token, methods=["POST"]),
    Route("/api/smart/ingest", endpoint=service.api_smart_ingest_patient, methods=["POST"]),

    # HL7 CDS Hooks Standard Routes
    Route("/cds-services", endpoint=service.api_cds_discovery, methods=["GET"]),
    Route("/cds-services/patient-view", endpoint=service.api_cds_patient_view, methods=["POST"]),
    Route("/cds-services/order-select", endpoint=service.api_cds_order_select, methods=["POST"]),
    Route("/cds-services/order-sign", endpoint=service.api_cds_order_sign, methods=["POST"]),

    # Legacy-to-FHIR Rosetta Stone Route
    Route("/api/rosetta/convert", endpoint=service.api_rosetta_convert, methods=["POST"]),

    # Deterministic Graph-RAG Clinical Copilot Routes
    Route("/api/copilot/query", endpoint=service.api_copilot_query, methods=["POST"]),
    Route("/api/copilot/patient/{id}", endpoint=service.api_copilot_patient, methods=["GET"]),

    # HIPAA Safe Harbor De-ID & Synthetic Twin Routes
    Route("/api/privacy/deidentify", endpoint=service.api_privacy_deidentify, methods=["POST"]),
    Route("/api/privacy/synthetic-twin", endpoint=service.api_privacy_synthetic_twin, methods=["POST"]),

    # Value-Based Care Actuarial Risk Sandbox Route
    Route("/api/actuarial/simulate", endpoint=service.api_actuarial_simulate, methods=["GET", "POST"]),
])

DEBUG_MODE = os.environ.get("HEALTHGRAPH_DEBUG", "false").lower() in ("true", "1")
allowed_origins_env = os.environ.get("HEALTHGRAPH_ALLOWED_ORIGINS")
ALLOWED_ORIGINS = (
    [o.strip() for o in allowed_origins_env.split(",") if o.strip()]
    if allowed_origins_env
    else ["http://localhost:3000", "http://localhost:5173", "http://127.0.0.1:8000", "http://localhost:8000"]
)

class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Enforces defense-in-depth HTTP security headers on all responses."""
    async def dispatch(self, request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        return response


middleware = [
    Middleware(SecurityHeadersMiddleware),
    Middleware(
        CORSMiddleware,
        allow_origins=ALLOWED_ORIGINS,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["*"],
    )
]

app = Starlette(debug=DEBUG_MODE, routes=routes, middleware=middleware)


def run(host: str = "127.0.0.1", port: int = 8000):
    import uvicorn
    print("=" * 70)
    print("  HEALTHGRAPH: FHIR-Based Healthcare Information System Explorer")
    print("  Authoritative clinical data modeling, reference graph and timelines")
    print(f"  Server URL: http://{host}:{port}")
    print("=" * 70)
    uvicorn.run("healthgraph.app:app", host=host, port=port, log_level="info", reload=False)


if __name__ == "__main__":
    run()
