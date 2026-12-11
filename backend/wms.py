"""Proxy + cache tile WMS publik PVMBG (workspace pmbgi).

Aturan dari klinik panitia (grup WA Klinik MAGMA API, 11 Des 2026):
- endpoint publik, tanpa token; hanya layer workspace pmbgi yang tercantum;
- GetMap 256x256 EPSG:3857 boleh diambil lalu di-cache di server (Ket. Teknis 3.4);
- jangan ambil massal; tile tersimpan wajib berlabel sumber + waktu (8.1, 8.4).
Karena itu: tile hanya diambil saat diminta pengguna (tidak ada pre-fetch),
disimpan 24 jam, dan ada batas permintaan ke server PVMBG per jam.
"""
import asyncio
import math
import time
from collections import deque
from pathlib import Path

import httpx

URL = "https://vsi.esdm.go.id/data/api/public/geohazard/map-layer/wms"
LAYER = {  # nama di SiagaKu -> nama layer resmi (dikutip dari pesan panitia)
    "krb": ("pmbgi:KRB_GA_2023_KSP", "KRB Gunungapi 2023"),
    "rekomendasi": ("pmbgi:ga_rek", "Peta Zona Rekomendasi Gunungapi"),
    "gerakan-tanah": ("pmbgi:zkgt_indonesia", "Zona Kerentanan Gerakan Tanah"),
    "gempa": ("pmbgi:krb_gempa_bumi_indonesia", "KRB Gempa Bumi"),
    "tsunami": ("pmbgi:krb_tsunami_indonesia", "KRB Tsunami"),
}
ZMIN, ZMAX = 5, 15
TTL = 24 * 3600
BATAS_PER_JAM = 600
DIR = Path(__file__).resolve().parent.parent / "cache_tiles"
_riwayat: deque = deque()
_antre = asyncio.Semaphore(4)  # jangan membanjiri server PVMBG


def _bbox(z: int, x: int, y: int) -> str:
    s = 20037508.342789244
    w = 2 * s / (2**z)
    x0, y1 = -s + x * w, s - y * w
    return f"{x0},{y1 - w},{x0 + w},{y1}"


def _boleh_minta() -> bool:
    now = time.time()
    while _riwayat and now - _riwayat[0] > 3600:
        _riwayat.popleft()
    if len(_riwayat) >= BATAS_PER_JAM:
        return False
    _riwayat.append(now)
    return True


async def _ambil(path: Path, params: dict):
    """Kembalikan (bytes, fetched_at, basi). Basi=True bila server gagal dan tile lama dipakai."""
    if path.exists() and time.time() - path.stat().st_mtime < TTL:
        return path.read_bytes(), path.stat().st_mtime, False
    async with _antre:
        if path.exists() and time.time() - path.stat().st_mtime < TTL:  # mungkin sudah diambil permintaan lain
            return path.read_bytes(), path.stat().st_mtime, False
        hasil = await _minta(path, params)
    if hasil:
        return hasil
    if path.exists():
        return path.read_bytes(), path.stat().st_mtime, True
    return None, None, True


async def _minta(path: Path, params: dict):
    if _boleh_minta():
        try:
            async with httpx.AsyncClient(timeout=20, headers={"User-Agent": "SiagaKu-hackathon-prototype"}) as c:
                r = await c.get(URL, params=params)
            if r.status_code == 200 and r.headers.get("content-type", "").startswith("image/"):
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(r.content)
                return r.content, time.time(), False
        except httpx.HTTPError:
            pass
    return None


async def tile(nama: str, z: int, x: int, y: int):
    lyr = LAYER[nama][0]
    p = dict(service="WMS", request="GetMap", version="1.1.1", layers=lyr, styles="", format="image/png",
             transparent="true", width=256, height=256, srs="EPSG:3857", bbox=_bbox(z, x, y))
    return await _ambil(DIR / nama / str(z) / str(x) / f"{y}.png", p)


async def legenda(nama: str):
    p = dict(service="WMS", request="GetLegendGraphic", version="1.1.1", layer=LAYER[nama][0], format="image/png")
    return await _ambil(DIR / nama / "legenda.png", p)


def valid(nama: str, z: int, x: int, y: int) -> bool:
    return nama in LAYER and ZMIN <= z <= ZMAX and 0 <= x < 2**z and 0 <= y < 2**z


# ---- GetFeatureInfo: atribut zona di satu titik ----
# Disimpan di memori saja (bukan disk) agar koordinat pengguna tidak tersimpan permanen.
_info: dict = {}


def _piksel(lat: float, lon: float, z: int = 15):
    n = 2**z
    fx = (lon + 180) / 360 * n
    fy = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    tx, ty = int(fx), int(fy)
    return z, tx, ty, int((fx - tx) * 256), int((fy - ty) * 256)


async def info_titik(nama: str, lat: float, lon: float):
    """Kembalikan (daftar properties, fetched_at) atau (None, None) bila gagal."""
    kunci = (nama, round(lat, 4), round(lon, 4))
    if kunci in _info and time.time() - _info[kunci][1] < TTL:
        return _info[kunci]
    z, tx, ty, i, j = _piksel(lat, lon)
    lyr = LAYER[nama][0]
    p = dict(service="WMS", request="GetFeatureInfo", version="1.1.1", layers=lyr, query_layers=lyr, styles="",
             srs="EPSG:3857", bbox=_bbox(z, tx, ty), width=256, height=256, x=i, y=j,
             info_format="application/json", feature_count=10)
    async with _antre:
        if not _boleh_minta():
            return None, None
        try:
            async with httpx.AsyncClient(timeout=15, headers={"User-Agent": "SiagaKu-hackathon-prototype"}) as c:
                r = await c.get(URL, params=p)
            if r.status_code != 200:
                return None, None
            props = [f.get("properties") or {} for f in r.json().get("features", [])]
        except (httpx.HTTPError, ValueError):
            return None, None
    if len(_info) > 2000:
        _info.clear()
    _info[kunci] = (props, time.time())
    return _info[kunci]
