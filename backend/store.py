"""Cache data berlabel waktu (fetched_at).

API tetap sinkron (get/put) supaya pemanggil tidak berubah, tetapi penyimpanannya
menyesuaikan tempat jalan:
- Lokal  : SQLite `backend/data/cache.db`.
- Worker : dict di memori isolate + Workers KV sebagai penyimpan tetap. KV dihidrasi
  sekali per isolate saat permintaan pertama (`prime`) dan perubahan ditulis kembali di
  akhir permintaan (`persist`), supaya cache tetap hidup walau isolate Worker didaur ulang.

Hanya data MAGMA, token, dan penanda waktu tugas yang masuk sini. Koordinat yang dicek
pengguna tidak pernah disimpan permanen (Ket. Teknis 8.4, 8.5).
"""
import json
import logging
import os
import sqlite3
import threading
import time
from pathlib import Path

from . import runtime

log = logging.getLogger("store")

MODE = runtime.MODE
DB_PATH = Path(os.getenv("SIAGAKU_DB") or Path(__file__).parent / "data" / "cache.db")
KUNCI_KV = (
    "volcano_list",
    "var_list",
    "vona_latest",
    "press_release",
    "auth:token",
    "auth:last_login_attempt",
    "job:volcano_list",
    "job:var_list",
    "job:vona_latest",
    "job:press_release",
)
_lock = threading.Lock()
_mem: dict = {}
_kotor: set = set()
_primed_at = 0.0



def _conn():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(DB_PATH, check_same_thread=False)
    c.execute(
        "CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, fetched_at REAL NOT NULL)"
    )
    return c


_db = _conn() if MODE == "local" else None


def _sql():
    """Koneksi SQLite mode lokal; tidak pernah dipanggil di mode Worker."""
    assert _db is not None
    return _db


def put(key: str, value) -> float:
    now = time.time()
    if MODE == "local":
        with _lock:
            _sql().execute(
                "INSERT OR REPLACE INTO cache (key, value, fetched_at) VALUES (?, ?, ?)",
                (key, json.dumps(value, ensure_ascii=False), now),
            )
            _sql().commit()
        return now
    _mem[key] = (value, now)
    _kotor.add(key)
    return now


def get(key: str):
    """Kembalikan (value, fetched_at) atau (None, None)."""
    if MODE == "local":
        with _lock:
            row = _sql().execute("SELECT value, fetched_at FROM cache WHERE key = ?", (key,)).fetchone()

        if not row:
            return None, None
        return json.loads(row[0]), row[1]
    return _mem.get(key, (None, None))


async def prime(paksa: bool = False):
    """Hidrasi cache dari Workers KV: sekali per isolate, diulang tiap 60 detik."""
    global _primed_at
    if MODE != "worker":
        return
    if not paksa and _primed_at and time.time() - _primed_at < 60:
        return
    _primed_at = time.time()
    for kunci in KUNCI_KV:
        if kunci in _mem:
            continue
        raw = await runtime.kv_get(kunci)
        if not raw:
            continue
        try:
            isi = json.loads(raw)
            _mem[kunci] = (isi["v"], isi["t"])
        except (ValueError, KeyError, TypeError):
            log.warning("isi KV %s tidak terbaca, dilewati", kunci)


async def persist():
    """Tulis perubahan ke Workers KV (dipanggil di akhir permintaan)."""
    if MODE != "worker" or not _kotor:
        return
    kunci = list(_kotor)
    _kotor.clear()
    for k in kunci:
        v, t = _mem.get(k, (None, None))
        await runtime.kv_put(k, json.dumps({"v": v, "t": t}, ensure_ascii=False))

