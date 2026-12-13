"""Titik masuk Cloudflare Worker untuk SiagaKu.

- Permintaan HTTP diproses FastAPI lewat adaptor ASGI bawaan (`asgi.fetch`).
- Berkas frontend tidak lewat Python: dilayani binding ASSETS (lihat `wrangler.jsonc`).
- Pengambilan data MAGMA berkala dipegang Cron Trigger, bukan loop di dalam Worker,
  karena isolate Worker dibuat dan dimatikan sendiri oleh Cloudflare.

Uji lokal (uvicorn) tetap memakai `backend/app.py`; berkas ini hanya untuk deploy.
"""
import os

os.environ["SIAGAKU_RUNTIME"] = "worker"  # wajib sebelum modul backend diimpor

from workers import WorkerEntrypoint  # noqa: E402

from backend import runtime, sync  # noqa: E402
from backend.app import app  # noqa: E402


class Default(WorkerEntrypoint):
    async def fetch(self, request):
        import asgi  # adaptor ASGI bawaan runtime Python Workers

        return await asgi.fetch(app, request.js_object, self.env)

    async def scheduled(self, controller, env, ctx):
        """Cron Trigger: ambil data MAGMA sesuai jadwal di `wrangler.jsonc`."""
        import logging

        runtime.set_env(getattr(self, "env", None) or env, ctx)
        if not runtime.cfg("MAGMA_APP_ID"):
            # Jangan pernah catat nilainya; hanya nama binding untuk diagnosis.
            logging.getLogger("sync").error(
                "kredensial tidak terbaca dari binding; nama yang terlihat: %s", runtime.nama_binding()
            )
        await sync.run_due(getattr(controller, "cron", "") or "")
