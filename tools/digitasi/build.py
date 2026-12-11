"""Pixel simbol peta KRB Semeru Sektor Tenggara 2021 -> GeoJSON (WGS84) dengan provenance."""
import json, sys
from pyproj import Transformer
raw = json.load(open("raw.json"))
# koreksi manual setelah pemeriksaan visual (dicatat di properti 'catatan')
fix = []
for j, x, y, b in raw:
    if j == "puskesmas" and y < 145:  # simbol Lokasi Pengungsian terpotong bingkai atas
        fix.append(("lokasi", x, y, None, "simbol terpotong bingkai peta, dikoreksi manual"))
    elif j == "cek":  # panah menempel pada simbol lokasi
        fix.append(("lokasi", x - 10, y + 10, None, "dipisah manual dari panah yang menempel"))
        fix.append(("arah", x + 15, y - 15, 225, "dipisah manual dari simbol lokasi"))
    else:
        fix.append((j, x, y, b, None))
fix.append(("arah", 1653.5, 678.0, 0, "panah terpotong garis jalan, digabung manual"))

s = 5000 / 467.5
utm = Transformer.from_crs("EPSG:32749", "EPSG:4326", always_xy=True)
NAMA = {"lokasi": "Lokasi Pengungsian", "arah": "Arah Pengungsian", "puskesmas": "Puskesmas", "pos": "Pos Pengamatan",
        "arah_bersyarat": "Arah pengungsian ketika Jembatan Gladak Perak di Curah Kobokan belum berfungsi"}
prov = {"sumber": "Peta Kawasan Rawan Bencana Gunungapi Semeru Sektor Tenggara, Provinsi Jawa Timur", "penerbit": "Badan Geologi", "tahun": 2021,
        "url": "https://magma.esdm.go.id/storage/krb-gunungapi/large/jw2AA7ojDiuY8NddQuGaJgz3OoL9lYoff8qH5Vxb.jpg", "diakses": "2026-12-11",
        "metode": "deteksi warna simbol per piksel + georeferensi grid UTM WGS84 49S tercetak (467,5 px = 5 km); arah = sumbu utama simbol, sisi terlebar = kepala panah",
        "akurasi": "perkiraan ±30 m; arah dalam derajat dari utara grid (beda dengan utara sejati ±0,3°)", "diperiksa_oleh": []}
feats = []
for n, (j, x, y, b, cat) in enumerate(fix, 1):
    e, nn = 720000 + (x - 424) * s, 9095000 - (y - 507) * s
    lon, lat = utm.transform(e, nn)
    p = {"id": f"SMR-{n:02d}", "jenis": j, "nama": NAMA[j], "px": [round(x), round(y)], "provenance": prov}
    if b is not None: p["arah_derajat"] = b
    if cat: p["catatan"] = cat
    feats.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]}, "properties": p})
out = {"type": "FeatureCollection", "metadata": {"status": "HASIL DIGITASI OTOMATIS, BELUM DIPERIKSA TIM", "gunung": "SMR",
       "catatan": "Hanya simbol yang tercantum di peta resmi. Tidak ada titik tambahan. Wajib dicek 2 orang terhadap gambar asli sebelum submit."}, "features": feats}
json.dump(out, open(sys.argv[1], "w", encoding="utf-8"), ensure_ascii=False, indent=1)
from collections import Counter; print(Counter(f["properties"]["jenis"] for f in feats))
