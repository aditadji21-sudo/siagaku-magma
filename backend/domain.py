"""Merangkai data dari cache menjadi respons untuk frontend.

Prinsip: data MAGMA dikutip apa adanya. Yang dihitung aplikasi (jarak, lingkaran radius)
selalu diberi label 'dihitung_aplikasi'. Tidak ada skor, prediksi, atau penilaian "aman".
"""
import json
import math
import re
import time
from pathlib import Path

from . import magma, runtime, store


# Server (Cloudflare Workers) berjalan di UTC; time.localtime() di sana = UTC, bukan WIB.
# Semua jam yang ditampilkan ke warga dihitung eksplisit di WIB (UTC+7, tanpa musim panas).
WIB_DETIK = 7 * 3600


def wib(t: float) -> time.struct_time:
    return time.gmtime(t + WIB_DETIK)


def jam_wib(t: float) -> str:
    """Epoch detik -> "2026-12-13 17:20" dalam WIB (frontend menambahkan label "WIB")."""
    return time.strftime("%Y-%m-%d %H:%M", wib(t))

DATA = Path(__file__).parent / "data"
ATRIBUSI = "Sumber: MAGMA Indonesia, PVMBG. Bukan kanal peringatan resmi."
LEVEL_LABEL = {1: "Level I (Normal)", 2: "Level II (Waspada)", 3: "Level III (Siaga)", 4: "Level IV (Awas)"}
PETA_KRB_HALAMAN = "https://magma.esdm.go.id/volcano/krb-map-download"


def _load(name):
    """Baca berkas data: dari disk (lokal) atau yang tertanam di modul (Cloudflare Worker)."""
    return json.loads(runtime.load_data(name))


GLOSARIUM = _load("glosarium.json")
PETA_KRB = _load("peta_krb.json")
ARAH_UNGSI = _load("arah_ungsi.geojson")
TEMPLATE_NASKAH = runtime.load_data("template_naskah.txt")


def badge(fetched_at):
    if fetched_at is None:
        return {"kode": "merah", "teks": "Status belum bisa diambil dari MAGMA. Buka magma.esdm.go.id"}
    menit = (time.time() - fetched_at) / 60
    waktu = int(fetched_at)  # epoch detik saat data diambil dari MAGMA; dipakai UI untuk "Diperbarui 13 Des 16.05 WIB"
    if menit <= 30:
        return {"kode": "hijau", "teks": "Diperbarui baru saja" if menit < 1 else f"Diperbarui {int(menit)} menit lalu", "waktu": waktu}
    if menit <= 360:
        return {"kode": "kuning", "teks": f"Data {int(menit // 60)} jam lalu. Cek juga magma.esdm.go.id", "waktu": waktu}
    return {"kode": "merah", "teks": "Data mungkin sudah berubah. Buka magma.esdm.go.id", "waktu": waktu}


def haversine_km(lat1, lon1, lat2, lon2):
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def _var_map():
    var_list, var_at = store.get("var_list")
    items = var_list.get("data", var_list) if isinstance(var_list, dict) else (var_list or [])
    out = {}
    for it in items:
        ga, lap = it.get("gunung_api", {}), it.get("laporan_terakhir", {})
        out[ga.get("code")] = {
            "noticenumber": lap.get("noticenumber"),
            "tanggal_laporan": lap.get("tanggal"),
            "rekomendasi": lap.get("rekomendasi"),
            "url_laporan": (it.get("share") or {}).get("url"),
        }
    return out, var_at


GUNUNG_KOORDINAT = _load("gunung_koordinat.json")["data"]


def daftar_gunung():
    """Status dari cache MAGMA API. Bila belum pernah berhasil diambil, hanya nama dan lokasi (level None)."""
    vl, at = store.get("volcano_list")
    vl = vl.get("data", vl) if isinstance(vl, dict) else (vl or [])
    if not vl:
        vl, at = GUNUNG_KOORDINAT, None
    out = []
    for g in vl:
        lvl = g.get("ga_status")
        out.append({
            "kode": g.get("ga_code"),
            "nama": g.get("ga_nama_gapi"),
            "lat": g.get("ga_lat_gapi"),
            "lon": g.get("ga_lon_gapi"),
            "elevasi": g.get("ga_elev_gapi"),
            "kabupaten": g.get("ga_kab_gapi"),
            "provinsi": g.get("ga_prov_gapi"),
            "level": lvl,
            "status": LEVEL_LABEL.get(lvl, "Status belum tersedia"),
            "sejak": (g.get("since") or {}).get("date"),
            "has_vona": g.get("has_vona"),
        })
    return out, at


def radius_dari_rekomendasi(teks: str | None):
    """Ambil 'radius N km' HANYA jika berlaku melingkar (tidak menyebut sektor di klausa yang sama).

    Lingkaran ini digambar aplikasi dari teks rekomendasi; kalimat asli selalu ditampilkan.
    """
    if not teks:
        return []
    hasil = []
    for m in re.finditer(r"radius\s+(\d+(?:[.,]\d+)?)\s*(km|kilometer)", teks, flags=re.I):
        klausa = teks[m.start(): m.end() + 70].lower()
        if "sektor" in klausa:
            continue
        km = float(m.group(1).replace(",", "."))
        if km not in hasil:
            hasil.append(km)
    return sorted(hasil, reverse=True)


def detail_gunung(kode: str):
    gunung, at = daftar_gunung()
    g = next((x for x in gunung if x["kode"] == kode), None)
    if not g:
        return None
    var, var_at = _var_map()
    v = var.get(kode, {})
    vona, vona_at = store.get("vona_latest")
    vona_d = (vona or {}).get("data") or {}
    pr, _ = store.get("press_release")
    pr_items = [p for p in (pr or {}).get("data", []) if (p.get("volcano") or {}).get("code") == kode]
    return {
        **g,
        "rekomendasi": v.get("rekomendasi"),
        "tanggal_laporan": v.get("tanggal_laporan"),
        "noticenumber": v.get("noticenumber"),
        "url_laporan": v.get("url_laporan"),
        "radius_km": radius_dari_rekomendasi(v.get("rekomendasi")),
        "vona": {
            "kode_warna": vona_d.get("cu_code"),
            "terbit": vona_d.get("issued"),
            "isi": vona_d.get("description"),
            "url": (vona_d.get("share") or {}).get("url"),
        } if vona_d.get("code_id") == kode else None,
        "siaran_pers": [
            {"judul": p.get("title"), "tanggal": p.get("date"), "url": p.get("detail_url")} for p in pr_items[:3]
        ],
        "peta_krb": PETA_KRB.get(kode, []),
        "peta_krb_halaman": PETA_KRB_HALAMAN,
        "badge": badge(min(x for x in (at, var_at) if x) if (at or var_at) else None),
        "atribusi": ATRIBUSI,
    }


async def zona_resmi(lat: float, lon: float):
    """Zona KRB & zona rekomendasi dari WMS publik PVMBG. Atribut dikutip apa adanya."""
    from . import wms
    krb, t1 = await wms.info_titik("krb", lat, lon)
    rek, t2 = await wms.info_titik("rekomendasi", lat, lon)
    if krb is None and rek is None:
        return {"tersedia": False, "pesan": "Layanan peta PVMBG tidak dapat dihubungi saat ini."}
    zona = sorted(({
        "kode": p.get("lcode"), "tingkat": p.get("indga"), "gunung": (p.get("namobj") or "").title(),
        "keterangan": p.get("remark"), "tahun_peta": p.get("thterbit"),
    } for p in (krb or []) if p.get("indga")), key=lambda z: -(z["tingkat"] or 0))
    zrek = [{"gunung": (p.get("NAMOBJ") or "").title(), "tahun": p.get("THNREK")} for p in (rek or [])]
    return {
        "tersedia": True,
        "krb": zona,
        "zona_rekomendasi": zrek,
        "sumber": "MAGMA Indonesia, PVMBG — layanan peta WMS publik (pmbgi:KRB_GA_2023_KSP, pmbgi:ga_rek)",
        "diambil": jam_wib(max(t for t in (t1, t2) if t)),
    }


BULAN = ["", "Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"]


def _teks(t):
    """Keterangan di data sumber kadang terpotong dan diakhiri '*'. Tandai, jangan dilengkapi."""
    if not t:
        return None, False
    t = str(t).strip()
    return (t[:-1].rstrip() + "…", True) if t.endswith("*") else (t, False)


async def geologi_resmi(lat: float, lon: float):
    """Gerakan tanah (ZKGT + prakiraan bulan ini), KRB gempa bumi, KRB tsunami di satu titik,
    dari WMS publik PVMBG. Atribut dikutip apa adanya; tidak ada skor atau gabungan buatan aplikasi."""
    import asyncio
    from . import wms
    y, m = wms.bulan_ini()
    (zk, t1), (pk, t2), (gb, t3), (ts, t4) = await asyncio.gather(
        wms.info_titik("gerakan-tanah", lat, lon), wms.info_titik("prakiraan", lat, lon, (y, m)),
        wms.info_titik("gempa", lat, lon), wms.info_titik("tsunami", lat, lon))
    bulan_dipakai = (y, m)
    if pk is not None and not pk:  # layer bulan ini kosong/belum terbit: coba bulan lalu, dan katakan begitu
        py, pm = (y, m - 1) if m > 1 else (y - 1, 12)
        pk2, t2b = await wms.info_titik("prakiraan", lat, lon, (py, pm))
        if pk2:
            pk, t2, bulan_dipakai = pk2, t2b, (py, pm)

    def satu(lst):
        return lst[0] if lst else None

    z, p, g, t = satu(zk), satu(pk), satu(gb), satu(ts)
    def ket(x, k="keterangan"):
        teks, potong = _teks(x.get(k)) if x else (None, False)
        return {"keterangan": teks, "terpotong": potong}
    waktu = [x for x in (t1, t2, t3, t4) if x]
    return {
        "tersedia": any(x is not None for x in (zk, pk, gb, ts)),
        "prakiraan": {"bulan": f"{BULAN[bulan_dipakai[1]]} {bulan_dipakai[0]}", "bulan_ini": bulan_dipakai == (y, m),
                      "tingkat": p.get("zona_perki"), "wilayah": p.get("wilayah")} if p and p.get("zona_perki") else None,
        "gerakan_tanah": {"tingkat": z.get("unsur"), "tahun_peta": z.get("tahun"), **ket(z)} if z else None,
        "gempa": {"kelas": g.get("kelas"), **ket(g, "namobj")} if g else None,
        "tsunami": {"kelas": t.get("unsur"), "tahun_peta": t.get("tahun"), **ket(t)} if t else None,
        "gagal": [n for n, v in (("gerakan tanah", zk), ("prakiraan", pk), ("gempa", gb), ("tsunami", ts)) if v is None],
        "sumber": "MAGMA Indonesia, PVMBG — layanan peta WMS publik (zkgt_indonesia, prakiraan bulanan, krb_gempa_bumi_indonesia, krb_tsunami_indonesia)",
        "diambil": jam_wib(max(waktu)) if waktu else None,
    }


_LOC: dict = {}


async def cek_titik(lat: float, lon: float):
    # Hasil per titik hanya di memori (koordinat warga tidak ditulis ke disk), berlaku 24 jam.
    key = (round(lat, 3), round(lon, 3))
    cached, cat = _LOC.get(key, (None, None))
    if cached and time.time() - cat < 86400:
        loc = cached
    else:
        try:
            loc = await magma.my_location(round(lat, 5), round(lon, 5))
            if len(_LOC) > 5000:
                _LOC.clear()
            _LOC[key] = (loc, time.time())
        except Exception:  # zona utama tetap dari peta vektor PVMBG (WMS)
            loc = cached
    d = (loc or {}).get("data") or {}
    vol = d.get("volcano")
    gunung, _ = daftar_gunung()
    # Pilih gunung: jika titik di KRB, pakai gunung KRB tsb; jika tidak, gunung terdekat.
    target = None
    if vol and vol.get("namobj"):
        nm = vol["namobj"].strip().lower()
        target = next((g for g in gunung if (g["nama"] or "").lower() == nm), None)
    jarak_semua = sorted(
        ((haversine_km(lat, lon, g["lat"], g["lon"]), g) for g in gunung if g["lat"] is not None),
        key=lambda x: x[0],
    )
    if not target and jarak_semua:
        target = jarak_semua[0][1]
    jarak = haversine_km(lat, lon, target["lat"], target["lon"]) if target else None
    detail = detail_gunung(target["kode"]) if target else None
    adv = d.get("volcano_advisory")
    zr = await zona_resmi(lat, lon)
    return {
        "zona_resmi": zr,
        "provinsi": d.get("provinsi"),
        "kab_kota": d.get("kab_kota"),
        "krb": {
            "level": vol.get("indga"),
            "gunung": vol.get("namobj"),
            "keterangan": vol.get("remark"),
        } if vol else None,
        "volcano_advisory": {"keterangan": adv.get("remark")} if adv else None,
        "gerakan_tanah": {"tingkat": d["ground_movement"].get("unsur"), "keterangan": d["ground_movement"].get("keterangan")}
        if d.get("ground_movement") else None,
        "gempa": {"kelas": d["earthquake"].get("kelas"), "keterangan": d["earthquake"].get("namobj")}
        if d.get("earthquake") else None,
        "tsunami": {"tingkat": d["tsunami"].get("unsur"), "wilayah": d["tsunami"].get("wilayah")}
        if d.get("tsunami") else None,
        "gunung": detail,
        "jarak_km": round(jarak, 1) if jarak is not None else None,
        "jarak_label": "dihitung aplikasi (garis lurus ke koordinat puncak dari MAGMA)",
        "arah_ungsi": arah_ungsi(lat, lon),
        "peta_krb_titik": peta_krb_di_titik(lat, lon),
        "pesan_wajib": "Ikuti arahan BPBD setempat. Aplikasi ini tidak menyatakan lokasi aman.",
        "atribusi": ATRIBUSI,
    }


def peta_krb_di_titik(lat: float, lon: float):
    """Peta KRB resmi (yang sudah digeoreferensi) yang cakupannya memuat titik ini."""
    out = []
    for kode, daftar in PETA_KRB.items():
        for p in daftar:
            ov = p.get("overlay")
            if not ov:
                continue
            (s, w), (n, e) = ov["bounds"]
            if s <= lat <= n and w <= lon <= e:
                out.append({"kode": kode, **p})
    return out


def semua_overlay():
    return [{"kode": k, **p} for k, d in PETA_KRB.items() for p in d if p.get("overlay")]


def arah_ungsi(lat: float, lon: float, radius_km: float = 15):
    """Simbol pengungsian (hasil digitasi peta KRB resmi) di sekitar titik, urut jarak garis lurus."""
    fitur = []
    for f in ARAH_UNGSI.get("features", []):
        lo, la = f["geometry"]["coordinates"]
        d = haversine_km(lat, lon, la, lo)
        if d <= radius_km:
            fitur.append({**f, "properties": {**f["properties"], "jarak_km": round(d, 1)}})
    fitur.sort(key=lambda f: f["properties"]["jarak_km"])
    lokasi = [f for f in fitur if f["properties"]["jenis"] == "lokasi"][:3]
    return {
        "fitur": fitur,
        "lokasi_terdekat": lokasi,
        "status_data": ARAH_UNGSI.get("metadata", {}).get("status"),
        "label": "Menurut peta KRB resmi. Hasil digitasi tim. Perintah dan tempat mengungsi ditetapkan pemerintah daerah/BPBD.",
        "jarak_label": "jarak garis lurus, dihitung aplikasi, bukan jarak tempuh",
    }


def lapisan_radius():
    out = []
    gunung, _ = daftar_gunung()
    var, _ = _var_map()
    for g in gunung:
        r = radius_dari_rekomendasi(var.get(g["kode"], {}).get("rekomendasi"))
        if r and g["lat"] is not None:
            out.append({"kode": g["kode"], "nama": g["nama"], "lat": g["lat"], "lon": g["lon"], "radius_km": r})
    return out


def naskah(kode: str):
    d = detail_gunung(kode)
    if not d:
        return None
    if d["level"] is None:  # jangan membacakan naskah tanpa data resmi
        return {"teks": f"Status Gunung {d['nama']} belum bisa diambil dari MAGMA saat ini. "
                        "Cek magma.esdm.go.id atau tanyakan ke BPBD setempat. Ini bukan peringatan resmi.",
                "rekomendasi_asli": None, "badge": d["badge"]}
    teks = TEMPLATE_NASKAH.format(
        nama=d["nama"],
        status=d["status"],
        sejak=d["sejak"] or "-",
        rekomendasi=(d["rekomendasi"] or "belum tersedia").strip(),
        tanggal_laporan=d["tanggal_laporan"] or "-",
    )
    return {"teks": teks, "rekomendasi_asli": d["rekomendasi"], "badge": d["badge"]}
