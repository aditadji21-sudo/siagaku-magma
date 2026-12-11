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
- Arah pengungsian (Semeru Sektor Tenggara 2021):
  - gambar peta KRB resmi ditumpangkan memakai grid UTM yang tercetak di peta (backend/data/peta_krb.json), gambar tidak diubah;
  - 49 simbol legenda (Lokasi/Arah Pengungsian, arah bersyarat, Puskesmas, Pos Pengamatan) didigitasi dari peta itu
    dengan deteksi warna + koreksi manual tercatat (tools/digitasi/, hasil di backend/data/arah_ungsi.geojson);
  - STATUS: belum diperiksa tim. Sebelum submit, 2 orang mencocokkan tiap simbol dengan gambar asli, lalu isi `diperiksa_oleh`.
- Tidak memakai data peta buatan pihak lain (mis. Google My Maps relawan) karena lisensi dan status resminya tidak jelas.
