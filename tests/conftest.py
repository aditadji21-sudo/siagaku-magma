"""Test berjalan terpisah dari aplikasi:
- DB cache sementara (data contoh tidak pernah masuk ke cache aplikasi),
- kredensial MAGMA dikosongkan (test tidak memanggil MAGMA API),
- cache diisi contoh respons dari dokumentasi Postman (backend/fixtures)."""
import os
import tempfile

os.environ["SIAGAKU_DB"] = os.path.join(tempfile.mkdtemp(prefix="siagaku-test-"), "cache.db")
for k in ("MAGMA_BASE_URL", "MAGMA_APP_ID", "MAGMA_SECRET_KEY"):
    os.environ[k] = ""

from backend import magma, store  # noqa: E402

for key, nama in (("volcano_list", "volcano_list.json"), ("var_list", "var_list.json"),
                  ("vona_latest", "vona_latest.json"), ("press_release", "press_release.json")):
    store.put(key, magma.fixture(nama))
