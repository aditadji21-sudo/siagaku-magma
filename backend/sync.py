"""Scheduler: mengambil data MAGMA secara berkala lalu menyimpannya ke cache.

Interval (usulan PRD):
  status gunung  /api/v2/volcano/list        tiap 10 menit
  laporan VAR    /api/v2/volcano/var         tiap 30 menit (satu request = laporan terakhir semua gunung)
  VONA terkini   /api/v2/volcano/vona/latest tiap 30 menit
  siaran pers    /api/v2/press-release       tiap 6 jam
Total kira-kira 250 request/hari, jauh di bawah batas 5.000/hari.
"""
import asyncio
import logging
import time

from . import magma, store

log = logging.getLogger("sync")

JOBS = [
    # (cache key, path, params, interval detik)
    ("volcano_list", "/api/v2/volcano/list", None, 600),
    ("var_list", "/api/v2/volcano/var", None, 1800),
    ("vona_latest", "/api/v2/volcano/vona/latest", None, 1800),
    ("press_release", "/api/v2/press-release", {"page": 1, "limit": 10}, 21600),
]


# Pemetaan Cron Trigger Worker -> tugas yang dikerjakan. Interval terjauh tetap 10 menit,
# jauh di atas batas polling minimum 3 detik dari panitia.
CRON = {
    "*/10 * * * *": ["volcano_list"],
    "*/30 * * * *": ["var_list", "vona_latest"],
    "0 */6 * * *": ["press_release"],
}
_BY_KEY = {j[0]: j for j in JOBS}


async def run_job(key, path, params):
    try:
        data = await magma.get_v2(path, params)
        store.put(key, data)
        store.put("job:" + key, time.time())
        log.info("sync %s ok", key)
    except Exception as e:  # cache lama tetap dipakai, freshness badge yang memberi tahu pengguna
        log.warning("sync %s gagal: %s", key, e)


async def run_due(cron: str = ""):
    """Kerjakan tugas yang jatuh tempo. Dipanggil Cron Trigger Cloudflare (Worker) saja.

    Cache dihidrasi lebih dulu supaya token yang sudah ada dari isolate lain tetap dipakai
    (login tetap maksimal 1x/jam), lalu hasilnya ditulis ke Workers KV.
    """
    await store.prime()
    for key in CRON.get(cron.strip(), [j[0] for j in JOBS]):
        _, path, params, _ = _BY_KEY[key]
        await run_job(key, path, params)
    await store.persist()


async def loop_job(job):
    key, path, params, interval = job
    while True:
        await run_job(key, path, params)
        await asyncio.sleep(interval)


def start(loop_tasks: list):
    if not magma.is_live():
        log.warning("Kredensial MAGMA belum lengkap di .env: status gunung tidak diambil, aplikasi menampilkan 'belum tersedia'.")
        return
    for job in JOBS:
        loop_tasks.append(asyncio.create_task(loop_job(job)))
