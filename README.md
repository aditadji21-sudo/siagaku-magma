# SiagaKu

Info gunung api per lokasi dari MAGMA API (PVMBG). Bukan kanal peringatan resmi.

## Jalankan (lokal)
    uv sync --extra lokal
    uv run --extra lokal python -m uvicorn backend.app:app --port 8000 --no-access-log   # tanpa access log: koordinat tidak tercatat
    uv run --with pytest --with fastapi --with httpx --with python-dotenv pytest -q tests # test kepatuhan aturan (DB sementara, tanpa memanggil MAGMA)
Buka http://localhost:8000 · Papan desa: http://localhost:8000/papan/SMR
Leaflet (BSD-2) sudah disertakan di frontend/vendor/leaflet, tanpa CDN dan tanpa npm.

## Kredensial MAGMA
Isi di .env (lokal) atau environment variable platform (deploy): MAGMA_BASE_URL, MAGMA_APP_ID, MAGMA_SECRET_KEY.
Jangan commit, jangan kirim ke grup. Tidak ada mode demo: bila kredensial kosong atau MAGMA tidak bisa dihubungi,
web menulis "Status belum bisa diambil dari MAGMA" dan Papan tidak membacakan naskah. Zona, bahaya geologi,
peta KRB, dan arah pengungsian tetap jalan (dari WMS publik PVMBG dan peta KRB resmi).
Cek: GET /health -> magma_terhubung, cache_age_s.

## Deploy (Docker)
    docker build -t siagaku .
    docker run -p 8000:8000 -e MAGMA_BASE_URL=... -e MAGMA_APP_ID=... -e MAGMA_SECRET_KEY=... siagaku
Platform yang membaca Dockerfile (Render, Railway, Fly.io, dll.) cukup diarahkan ke repo ini; isi tiga variabel di atas
di menu environment platform. Wajib HTTPS (service worker/offline dan "Pakai lokasi saya" hanya jalan di HTTPS).
Cache (backend/data/cache.db, cache_tiles/) dibuat otomatis; di platform tanpa disk tetap, cache kosong lagi setiap restart.

## Deploy (Cloudflare Workers, Python) — dipakai untuk demo lomba
Live: https://siagaku-magma.guygeothermal.workers.dev
Satu kode, dua runtime: `backend/runtime.py` memilih jalur `local` (uvicorn, SQLite, httpx) atau `worker`
(Cloudflare, Workers KV, fetch Workers, Cron Trigger). Jalur dipilih lewat environment variable `SIAGAKU_RUNTIME=worker`
(di-set `worker_entry.py` sebelum modul backend diimpor).

    # 1) vendor dependensi Python untuk runtime Pyodide/Python Workers (wajib: platform tag wasm32)
    uv pip install --target python_modules --python-platform wasm32-pyodide2025 --python-version 3.13 \
        --only-binary :all: "fastapi>=0.115,<1"
    # 2) deploy (kredensial NANTI dulu, lihat bagian Kredensial)
    npx wrangler deploy
    # atau: uv run pywrangler deploy

Catatan implementasi (kenapa begini):
- Direktori `python_modules/` dibundel wrangler apa adanya; itu cara resmi memasukkan paket Python
  (docs Cloudflare: Python packages). Dependensi di-resolve untuk tag `wasm32-pyodide2025`, bukan Windows/Linux.
- `wrangler deploy` biasa GAGAL dengan `ModuleNotFoundError: fastapi` bila `python_modules/` belum ada.
- Handler rute FastAPI ditulis `async def`. Di Python Workers tidak ada thread, jadi handler sinkron
  (dijalankan FastAPI di threadpool) gagal dengan `RuntimeError: can't start new thread`.
- Berkas statis TIDAK lewat Python: binding `ASSETS` (`frontend/`). Rute `/papan/{kode}` mengambil
  `papan.html` lewat binding yang sama (`runtime.aset_ambil`).
- Data statis (peta KRB, geojson, glosarium) ditanam ke `backend/data_embed.py` (base64) oleh
  `python tools/embed_data.py`, karena filesystem Worker kosong. Jalankan ulang skrip itu bila isi
  `backend/data/` berubah.
- Cache: Workers KV (`SIAGAKU_KV`, id di `wrangler.jsonc`) + Cache API untuk tile WMS (24 jam,
  stale-on-error, maks 4 paralel). Pengambilan data MAGMA berkala memakai Cron Trigger
  (`*/10`, `*/30`, `0 */6`) → `sync.run_due`, bukan loop di dalam isolate.
- `worker_entry.py` = titik masuk; `backend/app.py` tetap dipakai apa adanya di uvicorn lokal.
- Jangan tulis kredensial di `wrangler.jsonc`. Pakai `npx wrangler secret put MAGMA_APP_ID` dan
  `npx wrangler secret put MAGMA_SECRET_KEY` (secret terenkripsi, tidak terlihat di dashboard).
  Daftar variable non-rahasia ada di `wrangler.jsonc` (`vars`) dan contoh lengkap di `.env.example`.

## Kepatuhan Ketentuan Teknis & Keamanan
- 7.1 Berkas contoh konfigurasi: `.env.example` (nilai kosong, hanya nama variable + komentar
  perintah `wrangler secret put`). `.env` asli TIDAK pernah masuk repo (ada di `.gitignore`).
- 7.2 Hasil pemindaian kerentanan dependensi (Desember 2026):
  - Python (34 paket runtime: fastapi, starlette, pydantic, anyio, dll.):
    `uv export --frozen --no-dev --no-hashes --format requirements-txt -o req.txt && uvx pip-audit -r req.txt`
    → **No known vulnerabilities found**.
  - JavaScript (`npm audit`, 137 paket termasuk dev/toolchain wrangler): **0 vulnerabilities**
    (info 0, low 0, moderate 0, high 0, critical 0).
  - Pemindaian dijalankan ulang otomatis tiap push dan tiap Senin oleh
    `.github/workflows/uji.yml` (job `audit`), supaya pemantauan kerentanan berjalan terus.
- 10.5 Layanan runtime proprietary: demo ini memakai **Cloudflare Workers** (termasuk KV + Cron Trigger).
  Ini dicatat terbuka di sini dan dilaporkan ke panitia lewat kanal resmi lomba; kalau panitia meminta
  izin tertulis/klarifikasi, permintaan itu ditindaklanjuti sebelum submit. Tidak ada layanan proprietary
  lain yang dipakai: peta Leaflet, font Barlow (SIL OFL 1.1), dan seluruh data dari sumber publik
  (MAGMA/PVMBG WMS) — semuanya tanpa API berbayar.
- 8.1–8.5 Tampilan: setiap kartu/layar memuat "Sumber: MAGMA Indonesia, PVMBG", waktu terbit/perbarui,
  dan pernyataan bukan kanal peringatan resmi; status dikutip identik dengan sumber; data cache diberi
  label umur; tidak memakai logo PVMBG/Badan Geologi/ESDM.

## Aturan yang dijaga
- Status & rekomendasi dikutip utuh; atribusi "MAGMA Indonesia, PVMBG" + tanggal laporan di setiap kartu.
- Freshness badge (hijau/kuning/merah/demo); data lama tetap tampil dengan label.
- Cache SQLite + scheduler (10/30/30 menit, 6 jam) ~250 request/hari; login maks 1x/jam, token dipakai ulang.
- Tidak ada logo instansi, sirine, prediksi, atau kata "aman".
- Jarak & lingkaran radius diberi label "dihitung aplikasi".
- Arah pengungsian dari 2 peta KRB resmi (backend/data/peta_krb.json, backend/data/arah_ungsi.geojson):
  - Semeru Sektor Tenggara (2021): ditumpangkan memakai grid UTM tercetak; 49 simbol (SMR-xx).
  - Lewotobi Laki-laki - Perempuan (2009): ditumpangkan memakai koordinat sudut bingkai tercetak; 24 simbol (LWK-xx:
    6 Lokasi Pengungsian, 16 Arah Penyelamatan Diri, 1 Puskesmas, 1 Pos Pengamatan). Cek: kawah MAGMA ±120 m dari kawah di peta.
    Peta ini terbit sebelum erupsi 2024; ditampilkan dengan catatan itu.
  - Gambar tidak diubah. Simbol didigitasi dengan deteksi warna, arah panah dicek visual satu per satu.
  - STATUS: belum diperiksa tim. Sebelum submit, 2 orang mencocokkan tiap simbol dengan gambar asli, lalu isi `diperiksa_oleh`.
- Zona & bahaya geologi per titik dari WMS publik PVMBG (workspace pmbgi), lewat proxy backend:
  - KRB gunung api 2023, zona rekomendasi, kerentanan gerakan tanah, prakiraan gerakan tanah bulanan, KRB gempa bumi, KRB tsunami.
  - GetFeatureInfo memakai format teks (±1 KB, tanpa geometri). Hasil per titik hanya di memori, tidak ditulis ke disk.
  - Tile GetMap 256×256 di-cache 24 jam (backend/wms.py), dibatasi 4 request paralel dan 600/jam.
  - Peta vektor KRB tidak selalu memuat lingkaran lontaran batu/hujan abu (contoh: Lewotobi). Kartu menulis
    "Tidak tercantum di peta vektor", bukan "di luar KRB", dan merujuk ke peta KRB gambar.
- PWA offline: manifest + service worker (frontend/sw.js). Tombol "Simpan untuk offline" di Kartu Saya menyimpan data titik,
  25 tile zona KRB, dan tile peta dasar yang sudah dilihat (tidak ada prefetch massal OSM). Saat offline, banner menulis
  "data tersimpan per <tanggal>" (Ket. Teknis 8.4).
- Tidak memakai data peta buatan pihak lain (mis. Google My Maps relawan) karena lisensi dan status resminya tidak jelas.
