"""Klien MAGMA API.

Dua mode (lihat .env):
- MAGMA_MODE=mock : memakai contoh respons dari dokumentasi Postman resmi (folder fixtures/).
                    Bukan status terkini. UI menampilkan banner MODE DEMO.
- MAGMA_MODE=live : memanggil MAGMA API asli dengan app_id/secret_key dari .env (hanya di server).

Aturan yang dijaga di sini:
- Token hanya di server, login maksimal 1x/jam (token disimpan dan dipakai ulang).
- Batas aman < 60 request/menit, < 5.000/hari (dicatat).
- Pengguna tidak pernah memicu panggilan langsung ke /api/v2; semua lewat cache (lihat sync.py).
"""
import json
import logging
import os
import time
from collections import deque
from pathlib import Path

import httpx

from . import store

log = logging.getLogger("magma")
FIXTURES = Path(__file__).parent / "fixtures"

MODE = os.getenv("MAGMA_MODE", "mock").strip().lower()
BASE = os.getenv("MAGMA_BASE_URL", "").rstrip("/")
APP_ID = os.getenv("MAGMA_APP_ID", "")
SECRET = os.getenv("MAGMA_SECRET_KEY", "")

PER_MINUTE_SAFE = 50
PER_DAY_SAFE = 4500
_calls_minute: deque = deque()
_calls_day: deque = deque()


class MagmaError(Exception):
    pass


def is_live() -> bool:
    return MODE == "live"


def fixture(name: str):
    with open(FIXTURES / name, encoding="utf-8") as f:
        return json.load(f)


def _budget_ok() -> bool:
    now = time.time()
    while _calls_minute and now - _calls_minute[0] > 60:
        _calls_minute.popleft()
    while _calls_day and now - _calls_day[0] > 86400:
        _calls_day.popleft()
    return len(_calls_minute) < PER_MINUTE_SAFE and len(_calls_day) < PER_DAY_SAFE


def _count():
    now = time.time()
    _calls_minute.append(now)
    _calls_day.append(now)


async def _token(client: httpx.AsyncClient) -> str:
    tok, _ = store.get("auth:token")
    if tok and tok.get("token"):
        return tok["token"]
    last_try, _ = store.get("auth:last_login_attempt")
    if last_try and time.time() - last_try < 3600:
        raise MagmaError("Login dibatasi 1x/jam; menunggu jendela berikutnya.")
    if not (BASE and APP_ID and SECRET):
        raise MagmaError("MAGMA_BASE_URL / MAGMA_APP_ID / MAGMA_SECRET_KEY belum diisi di .env")
    store.put("auth:last_login_attempt", time.time())
    r = await client.post(f"{BASE}/api/login/stakeholder", params={"app_id": APP_ID, "secret_key": SECRET})
    _count()
    if r.status_code != 200:
        raise MagmaError(f"Login gagal ({r.status_code})")
    data = r.json()
    store.put("auth:token", {"token": data["token"], "expired_at": data.get("expired_at")})
    log.info("Login MAGMA berhasil, token disimpan (expired_at=%s)", data.get("expired_at"))
    return data["token"]


async def get_v2(path: str, params: dict | None = None):
    """GET ke /api/v2/** dengan Bearer token. Hanya dipanggil oleh scheduler."""
    if not _budget_ok():
        raise MagmaError("Batas aman request tercapai, dilewati.")
    async with httpx.AsyncClient(timeout=20) as client:
        token = await _token(client)
        r = await client.get(f"{BASE}{path}", params=params, headers={"Authorization": f"Bearer {token}"})
        _count()
        if r.status_code == 401:
            store.put("auth:token", {})  # token dicabut; login ulang mengikuti batas 1x/jam
            raise MagmaError("Token ditolak (401)")
        if r.status_code == 429:
            raise MagmaError(f"Rate limit MAGMA (Retry-After={r.headers.get('Retry-After')})")
        r.raise_for_status()
        return r.json()


async def my_location(lat: float, lng: float):
    """Geospatial API (tanpa token). Live: dipanggil per titik lalu di-cache 24 jam."""
    if not is_live():
        return fixture("my_location.json"), True
    if not BASE:
        raise MagmaError("MAGMA_BASE_URL belum diisi")
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.get(f"{BASE}/api/public/geohazard/my-location", params={"lat": lat, "lng": lng})
        r.raise_for_status()
        return r.json(), False
