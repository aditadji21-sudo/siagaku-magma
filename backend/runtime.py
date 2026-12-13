"""Lapisan runtime: satu kode, dua tempat jalan (lokal dan Cloudflare Worker).

Lokal  : httpx untuk HTTP, berkas di disk untuk cache tile, SQLite untuk cache data.
Worker : js.fetch (binding Workers) untuk HTTP, Cache API untuk cache tile, Workers KV
         untuk cache data. Berkas `backend/data/*` dibaca dari `data_embed.py` karena
         filesystem Worker selalu kosong (ephemeral).

Mode uji lokal (uvicorn) tidak berubah perilakunya: semua percabangan hanya aktif bila
`SIAGAKU_RUNTIME=worker`, yang dipasang oleh `src/worker_entry.py` sebelum modul backend
diimpor.

Catatan kepatuhan: kredensial hanya dibaca di server (binding/variable lingkungan) dan
tidak pernah dikirim ke frontend (Ket. Teknis 7.1, 8.5).
"""
import base64
import importlib
import json
import logging
import os
import time
from pathlib import Path
from urllib.parse import urlencode

try:  # pyodide/js hanya ada di dalam Worker
    from js import Object as _Object
    from pyodide.ffi import to_js as _to_js
except ImportError:  # pragma: no cover - jalur lokal
    _Object = None
    _to_js = None

log = logging.getLogger("runtime")

MODE = "worker" if os.getenv("SIAGAKU_RUNTIME") == "worker" else "local"
DATA = Path(__file__).parent / "data"
_DIR_CACHE = Path(__file__).resolve().parent.parent / "cache_tiles"
_URL_CACHE = "https://siagaku.internal/cache/"

_URL_ASET = "https://siagaku.internal/"

_origin = "https://siagaku.internal"  # origin Worker sebenarnya, dipasang entrypoint/middleware

_env = None  # binding Worker (env), diisi oleh entrypoint
_ctx = None  # ExecutionContext


def set_env(env, ctx=None):
    """Simpan binding Worker supaya kredensial & KV bisa dibaca modul lain."""
    global _env, _ctx
    _env, _ctx = env, ctx


def cfg(nama: str, bawaan: str = "") -> str:
    """Konfigurasi: binding Worker (vars/secret) lebih dulu, lalu environment lokal.

    Binding bisa datang sebagai objek Python (skill-nya sudah diconvert) atau sebagai
    JsProxy mentah pada Cron Trigger, jadi akses atribut dicoba dulu lalu akses indeks.
    """
    if _env is not None:
        nilai = None
        try:
            nilai = getattr(_env, nama)
        except Exception:
            nilai = None
        if nilai in (None, ""):
            try:  # JsProxy mentah (env pada scheduled event)
                nilai = _env[nama]
            except Exception:
                nilai = None
        if nilai not in (None, ""):
            return str(nilai)
    return os.getenv(nama, bawaan)


def nama_binding() -> list:
    """Nama binding yang terlihat dari Worker (untuk diagnosis; tanpa nilainya)."""
    if _env is None:
        return []
    try:
        from js import Object

        return [str(k) for k in Object.keys(_env)]
    except Exception:
        try:
            return [str(k) for k in vars(_env)]
        except Exception:
            return ["<tidak terbaca>"]


def load_data(nama: str) -> str:
    """Isi `backend/data/<nama>` sebagai teks: dari disk (lokal) atau modul tertanam (Worker)."""
    try:
        return (DATA / nama).read_text(encoding="utf-8")
    except (FileNotFoundError, NotADirectoryError, OSError):
        from . import data_embed

        if nama not in data_embed.FILES:
            raise
        return base64.b64decode(data_embed.FILES[nama]).decode("utf-8")


class HttpError(Exception):
    """Kegagalan jaringan/HTTP pada jalur keluar (bukan kesalahan pengguna)."""


class Hasil:
    """Hasil satu permintaan HTTP keluar, bentuknya sama di lokal maupun di Worker."""

    __slots__ = ("status", "content_type", "retry_after", "body")

    def __init__(self, status: int, content_type: str, body: bytes, retry_after: str | None = None):
        self.status = status
        self.content_type = content_type or ""
        self.body = body or b""
        self.retry_after = retry_after

    @property
    def text(self) -> str:
        return self.body.decode("utf-8", "replace")

    def json(self):
        return json.loads(self.body.decode("utf-8"))


def _headers_js(headers: dict):
    return _to_js(headers, dict_converter=_Object.fromEntries)


async def _worker_get(url: str, params: dict | None, headers: dict, timeout: float,
                      method: str = "GET") -> Hasil:
    from js import AbortController, Uint8Array, clearTimeout, fetch
    from pyodide.ffi import create_once_callable
    from js import setTimeout as js_set_timeout

    if params:
        url = url + ("&" if "?" in url else "?") + urlencode(params)
    ctl = AbortController.new()
    timer = js_set_timeout(create_once_callable(lambda: ctl.abort()), int(timeout * 1000))
    try:
        r = await fetch(url, _headers_js({"method": method, "headers": headers, "signal": ctl.signal}))
        buf = await r.arrayBuffer()
        body = bytes(Uint8Array.new(buf).to_py())
        return Hasil(int(r.status), r.headers.get("content-type") or "", body, r.headers.get("retry-after"))
    except Exception as e:  # AbortError (timeout) atau kegagalan jaringan
        raise HttpError(str(e)) from None
    finally:
        clearTimeout(timer)


async def http_get(url: str, params: dict | None = None, headers: dict | None = None,
                   timeout: float = 20, user_agent: str | None = None) -> Hasil:
    """GET keluar. Lokal memakai httpx, Worker memakai fetch (subrequest ke server lain)."""
    h = dict(headers or {})
    if user_agent:
        h.setdefault("User-Agent", user_agent)
    if MODE == "local":
        # Impor dinamis: paket ini hanya untuk lokal; analisis statis bundler Worker
        # tidak perlu ikut mencoba memasangnya.
        httpx = importlib.import_module("httpx")

        try:
            async with httpx.AsyncClient(timeout=timeout) as c:
                r = await c.get(url, params=params, headers=h)
        except httpx.HTTPError as e:
            raise HttpError(str(e)) from None
        return Hasil(r.status_code, r.headers.get("content-type", ""), r.content, r.headers.get("retry-after"))
    return await _worker_get(url, params, h, timeout)


async def http_post(url: str, params: dict | None = None, headers: dict | None = None,
                    timeout: float = 20, user_agent: str | None = None) -> Hasil:
    """POST keluar tanpa badan (MAGMA login memakai query param).

    Dokumentasi MAGMA: `POST /api/login/stakeholder?app_id=..&secret_key=..`.
    Lokal memakai httpx, Worker memakai fetch.
    """
    h = dict(headers or {})
    if user_agent:
        h.setdefault("User-Agent", user_agent)
    if MODE == "local":
        httpx = importlib.import_module("httpx")

        try:
            async with httpx.AsyncClient(timeout=timeout) as c:
                r = await c.post(url, params=params, headers=h)
        except httpx.HTTPError as e:
            raise HttpError(str(e)) from None
        return Hasil(r.status_code, r.headers.get("content-type", ""), r.content, r.headers.get("retry-after"))
    return await _worker_get(url, params, h, timeout, "POST")


# ---------- cache tile (Cache API di Worker, berkas di lokal) ----------


async def cache_ada(kunci: str):
    """Kembalikan (bytes, fetched_at) atau (None, None)."""
    if MODE == "local":
        p = _DIR_CACHE / kunci
        if p.exists():
            st = p.stat()
            return p.read_bytes(), st.st_mtime
        return None, None
    from js import Uint8Array, caches

    r = await caches.default.match(cache_url(kunci))
    if r is None:
        return None, None
    buf = await r.arrayBuffer()
    try:
        t = float(r.headers.get("x-diambil") or 0)
    except (TypeError, ValueError):
        t = 0.0
    return bytes(Uint8Array.new(buf).to_py()), t


async def cache_simpan(kunci: str, data: bytes):
    """Simpan bytes tile. Kembalikan waktu simpan (epoch detik)."""
    now = time.time()
    if MODE == "local":
        p = _DIR_CACHE / kunci
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)
        return now
    from js import Response, Uint8Array, caches

    u8 = Uint8Array.new(len(data))
    u8.assign(data)
    r = Response.new(u8, _headers_js({"headers": {"content-type": "image/png", "x-diambil": str(now)}}))
    await caches.default.put(_URL_CACHE + kunci, r)
    return now


# ---------- cache data (Workers KV di Worker, SQLite di lokal) ----------


async def kv_get(kunci: str):
    if MODE != "worker" or _env is None:
        return None
    try:
        return await _env.SIAGAKU_KV.get(kunci)
    except Exception as e:  # binding belum dipasang / KV galat
        log.warning("kv_get %s gagal: %s", kunci, e)
        return None


async def kv_put(kunci: str, nilai: str):
    if MODE != "worker" or _env is None:
        return False
    try:
        await _env.SIAGAKU_KV.put(kunci, nilai)
        return True
    except Exception as e:
        log.warning("kv_put %s gagal: %s", kunci, e)
        return False

def set_origin(url: str):
    """Simpan origin permintaan (Cache API hanya menerima URL pada zona yang sama)."""
    global _origin
    if url:
        _origin = url.rstrip("/")


def cache_url(kunci: str) -> str:
    return _origin + "/__cache/" + kunci.lstrip("/")


async def aset_ambil(nama: str):
    """Berkas frontend: dari binding ASSETS (Worker) atau folder `frontend/` (lokal).

    Kembalikan (bytes|None, status, content_type).
    """
    bersih = nama.lstrip("/")
    if MODE == "local":
        p = Path(__file__).resolve().parent.parent / "frontend" / bersih
        if not p.is_file():
            return None, 404, ""
        import mimetypes

        return p.read_bytes(), 200, mimetypes.guess_type(str(p))[0] or "application/octet-stream"
    if _env is None:
        return None, 500, ""
    r = await _env.ASSETS.fetch(_URL_ASET + bersih)
    status = int(r.status)
    if status >= 400:
        return None, status, ""
    data = await r.bytes()
    if hasattr(data, "to_py"):  # JsProxy -> bytes (versi SDK tertentu)
        data = data.to_py()
    return bytes(data), 200, r.headers.get("content-type") or "application/octet-stream"
