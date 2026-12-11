# SiagaKu (prototype lokal)

Info gunung api per lokasi dari MAGMA API (PVMBG). Bukan kanal peringatan resmi.

## Jalankan
    pip install -r requirements.txt
    npm install            # Leaflet (BSD-2) disajikan lokal, tanpa CDN
    copy .env.example .env # lalu isi (lihat bawah)
    python -m uvicorn backend.app:app --port 8000 --no-access-log   # tanpa access log: koordinat tidak tercatat
    python -m pytest -q tests                                     # test kepatuhan aturan
Buka http://localhost:8000 · Papan desa: http://localhost:8000/papan/SMR

## .env
- MAGMA_MODE=mock  -> contoh data dari dokumentasi Postman (banner MODE DEMO)
- MAGMA_MODE=live  -> isi MAGMA_BASE_URL, MAGMA_APP_ID, MAGMA_SECRET_KEY
Kredensial hanya di .env (sudah di .gitignore). Jangan commit, jangan kirim ke grup.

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
