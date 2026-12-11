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

from . import magma, store

log = logging.getLogger("sync")

JOBS = [
    # (cache key, path, params, interval detik, fixture mock)
    ("volcano_list", "/api/v2/volcano/list", None, 600, "volcano_list.json"),
    ("var_list", "/api/v2/volcano/var", None, 1800, "var_list.json"),
    ("vona_latest", "/api/v2/volcano/vona/latest", None, 1800, "vona_latest.json"),
    ("press_release", "/api/v2/press-release", {"page": 1, "limit": 10}, 21600, "press_release.json"),
]


async def run_job(key, path, params, fixture_name):
    if not magma.is_live():
        store.put(key, magma.fixture(fixture_name))
        return
    try:
        data = await magma.get_v2(path, params)
        store.put(key, data)
        log.info("sync %s ok", key)
    except Exception as e:  # cache lama tetap dipakai, freshness badge yang memberi tahu pengguna
        log.warning("sync %s gagal: %s", key, e)


async def loop_job(job):
    key, path, params, interval, fx = job
    while True:
        await run_job(key, path, params, fx)
        if not magma.is_live():
            return  # mode demo cukup dimuat sekali
        await asyncio.sleep(interval)


def start(loop_tasks: list):
    for job in JOBS:
        loop_tasks.append(asyncio.create_task(loop_job(job)))
