"""SiagaKu: server FastAPI (backend + menyajikan frontend statis).

Jalankan dari folder siagaku/:
    python -m uvicorn backend.app:app --port 8000
"""
import logging
import mimetypes
import os
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from pathlib import Path

if os.getenv("SIAGAKU_RUNTIME") != "worker":  # kredensial lokal dari .env; di Worker dari binding
    import importlib

    importlib.import_module("dotenv").load_dotenv(Path(__file__).parent.parent / ".env")

from fastapi import FastAPI, HTTPException, Query, Request  # noqa: E402
from fastapi.responses import FileResponse, JSONResponse, Response  # noqa: E402
from fastapi.staticfiles import StaticFiles  # noqa: E402

from . import domain, magma, runtime, store, sync, wms  # noqa: E402

mimetypes.add_type("application/manifest+json", ".webmanifest")

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
ROOT = Path(__file__).parent.parent
FRONTEND = ROOT / "frontend"

_tasks: list = []


@asynccontextmanager
async def lifespan(_app):
    if runtime.MODE == "local":  # di Worker penjadwalan dipegang Cron Trigger
        sync.start(_tasks)
    yield
    for t in _tasks:
        t.cancel()


app = FastAPI(title="SiagaKu", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)

# ---------- keamanan ----------
CSP = (
    "default-src 'self'; "
    "img-src 'self' data: https://*.tile.openstreetmap.org https://magma.esdm.go.id https://vsi.esdm.go.id; "
    "style-src 'self' 'unsafe-inline'; script-src 'self'; "
    "connect-src 'self' https://*.tile.openstreetmap.org https://magma.esdm.go.id https://vsi.esdm.go.id; "
    "frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
)
RATE = defaultdict(deque)
RATE_LIMITED = ("/api/cek-titik", "/api/arah-ungsi", "/api/geologi-titik")
RATE_PER_MIN = int(os.getenv("RATE_PER_MIN", "30"))


@app.middleware("http")
async def security(request: Request, call_next):
    path = request.url.path
    if runtime.MODE == "worker":
        runtime.set_env(request.scope.get("env"), request.scope.get("ctx"))
        runtime.set_origin(str(request.base_url).rstrip("/"))  # Cache API hanya menerima URL zona sendiri
        await store.prime()  # hidrasi cache dari KV (isian bertahan lintas isolate)
    if path.startswith(RATE_LIMITED):
        ip = request.headers.get("CF-Connecting-IP") or (request.client.host if request.client else "?")
        q, now = RATE[ip], time.time()
        while q and now - q[0] > 60:
            q.popleft()
        if len(q) >= RATE_PER_MIN:
            return JSONResponse({"detail": "Terlalu banyak permintaan. Coba lagi sebentar."}, status_code=429)
        q.append(now)
    resp = await call_next(request)
    resp.headers["Content-Security-Policy"] = CSP
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["Referrer-Policy"] = "no-referrer"
    resp.headers["Permissions-Policy"] = "geolocation=(self), camera=(), microphone=()"
    if path.startswith("/api/") and not path.startswith("/api/wms/"):
        resp.headers["Cache-Control"] = "no-store"
    if runtime.MODE == "worker":
        await store.persist()  # simpan perubahan cache ke KV sebelum isolate didaur ulang
    return resp


def _kode(kode: str) -> str:
    k = kode.strip().upper()
    if not (2 <= len(k) <= 4 and k.isalpha()):
        raise HTTPException(400, "Kode gunung tidak valid")
    return k


LAT = dict(ge=-11.5, le=6.5, description="Lintang (wilayah Indonesia)")
LON = dict(ge=94.5, le=141.5, description="Bujur (wilayah Indonesia)")

# ---------- API internal ----------


@app.get("/api/meta")
async def meta():
    return {"terhubung": magma.is_live(), "atribusi": domain.ATRIBUSI}


@app.get("/api/gunung")
async def api_gunung():
    data, at = domain.daftar_gunung()
    return {"data": data, "badge": domain.badge(at), "atribusi": domain.ATRIBUSI}


@app.get("/api/gunung/{kode}")
async def api_gunung_detail(kode: str):
    d = domain.detail_gunung(_kode(kode))
    if not d:
        raise HTTPException(404, "Gunung tidak ditemukan")
    return d


@app.get("/api/cek-titik")
async def api_cek_titik(lat: float = Query(..., **LAT), lon: float = Query(..., **LON)):
    try:
        return await domain.cek_titik(lat, lon)
    except magma.MagmaError as e:
        raise HTTPException(503, f"Data zona belum bisa diambil: {e}")
    except Exception:
        raise HTTPException(503, "Data zona belum bisa diambil. Coba lagi nanti atau buka magma.esdm.go.id")


@app.get("/api/geologi-titik")
async def api_geologi_titik(lat: float = Query(..., **LAT), lon: float = Query(..., **LON)):
    return await domain.geologi_resmi(lat, lon)


@app.get("/api/arah-ungsi")
async def api_arah_ungsi(lat: float = Query(..., **LAT), lon: float = Query(..., **LON)):
    return domain.arah_ungsi(lat, lon)


@app.get("/api/naskah/{kode}")
async def api_naskah(kode: str):
    n = domain.naskah(_kode(kode))
    if not n:
        raise HTTPException(404, "Gunung tidak ditemukan")
    return n


@app.get("/api/peta-krb")
async def api_peta_krb():
    return domain.semua_overlay()


@app.get("/api/lapisan/radius")
async def api_lapisan_radius():
    return domain.lapisan_radius()


@app.get("/api/lapisan/pengungsian")
async def api_lapisan_pengungsian():
    return domain.ARAH_UNGSI


def _png(data, fetched, basi):
    if data is None:
        raise HTTPException(502, "Tile PVMBG tidak tersedia saat ini")
    return Response(data, media_type="image/png", headers={
        "Cache-Control": "public, max-age=3600",
        "X-Sumber": "MAGMA Indonesia, PVMBG (WMS pmbgi)",
        "X-Diambil": time.strftime("%Y-%m-%dT%H:%M:%S%z", time.localtime(fetched)),
        "X-Basi": "1" if basi else "0"})


@app.get("/api/wms/info")
async def api_wms_info():
    return {"sumber": "MAGMA Indonesia, PVMBG", "layanan": "WMS publik workspace pmbgi",
            "simpan_jam": wms.TTL // 3600, "zoom": [wms.ZMIN, wms.ZMAX],
            "layer": [{"id": k, "nama_resmi": v[0], "judul": v[1]} for k, v in wms.LAYER.items()]}


@app.get("/api/wms/{nama}/legenda.png")
async def api_wms_legenda(nama: str):
    if nama not in wms.LAYER:
        raise HTTPException(404)
    return _png(*(await wms.legenda(nama)))


@app.get("/api/wms/{nama}/{z}/{x}/{y}.png")
async def api_wms_tile(nama: str, z: int, x: int, y: int):
    if not wms.valid(nama, z, x, y):
        raise HTTPException(404)
    return _png(*(await wms.tile(nama, z, x, y)))


@app.get("/api/glosarium")
async def api_glosarium():
    return domain.GLOSARIUM


@app.get("/health")
async def health():
    _, at = store.get("volcano_list")
    return {"ok": True, "magma_terhubung": magma.is_live(),
            "cache_age_s": round(time.time() - at) if at else None}


# ---------- halaman ----------


@app.get("/papan/{kode}")
async def papan(kode: str, _request: Request):
    _kode(kode)
    if runtime.MODE == "worker":  # berkas frontend dilayani binding ASSETS
        return await _aset("papan.html")
    return FileResponse(FRONTEND / "papan.html")


async def _aset(path: str):
    data, status, tipe = await runtime.aset_ambil(path)
    if data is None:
        raise HTTPException(404, "Berkas tidak ditemukan")
    return Response(data, media_type=tipe)


if runtime.MODE == "local":  # di Worker berkas statis disajikan binding ASSETS
    app.mount("/", StaticFiles(directory=FRONTEND, html=True), name="frontend")
