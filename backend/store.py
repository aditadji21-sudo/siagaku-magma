"""Cache SQLite sederhana: setiap data disimpan bersama waktu ambil (fetched_at)."""
import json
import os
import sqlite3
import threading
import time
from pathlib import Path

DB_PATH = Path(os.getenv("SIAGAKU_DB") or Path(__file__).parent / "data" / "cache.db")
_lock = threading.Lock()


def _conn():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(DB_PATH, check_same_thread=False)
    c.execute(
        "CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, fetched_at REAL NOT NULL)"
    )
    return c


_db = _conn()


def put(key: str, value) -> float:
    now = time.time()
    with _lock:
        _db.execute(
            "INSERT OR REPLACE INTO cache (key, value, fetched_at) VALUES (?, ?, ?)",
            (key, json.dumps(value, ensure_ascii=False), now),
        )
        _db.commit()
    return now


def get(key: str):
    """Kembalikan (value, fetched_at) atau (None, None)."""
    with _lock:
        row = _db.execute("SELECT value, fetched_at FROM cache WHERE key = ?", (key,)).fetchone()
    if not row:
        return None, None
    return json.loads(row[0]), row[1]
