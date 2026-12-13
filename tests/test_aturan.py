"""Test kepatuhan aturan (PRD v0.3 bagian 12). Jalankan: python -m pytest -q tests"""
from fastapi.testclient import TestClient

from backend import domain, magma, store
from backend.app import app

client = TestClient(app)


def _semua_gunung():
    with client:  # memicu lifespan -> cache terisi
        return client.get("/api/gunung").json()["data"]


def test_status_sama_dengan_sumber():
    """Status consistency check: level di aplikasi = level di data MAGMA (cache/fixture)."""
    sumber = {g["ga_code"]: g["ga_status"] for g in magma.fixture("volcano_list.json")}
    for g in _semua_gunung():
        assert g["level"] == sumber[g["kode"]], g["kode"]
        assert g["status"] == domain.LEVEL_LABEL[g["level"]]


def test_rekomendasi_utuh_di_naskah_dan_kartu():
    """Verbatim test: rekomendasi di kartu dan naskah toa identik dengan cache, karakter per karakter."""
    var, _ = domain._var_map()
    with client:
        for kode, v in var.items():
            if not v.get("rekomendasi"):
                continue
            d = client.get(f"/api/gunung/{kode}").json()
            assert d["rekomendasi"] == v["rekomendasi"]
            n = client.get(f"/api/naskah/{kode}").json()["teks"]
            assert n.count(v["rekomendasi"].strip()) == 2, kode  # DATA dibacakan dua kali
            assert "bukan peringatan resmi" in n


def test_atribusi_dan_badge():
    with client:
        d = client.get("/api/gunung/SMR").json()
        assert "MAGMA Indonesia, PVMBG" in d["atribusi"]
        assert d["badge"]["kode"] in {"hijau", "kuning", "merah"}


def test_cek_titik_tidak_menyatakan_aman():
    with client:
        r = client.get("/api/cek-titik", params={"lat": -8.205, "lon": 113.035}).json()
        assert "tidak menyatakan lokasi aman" in r["pesan_wajib"]
        assert "dihitung aplikasi" in r["jarak_label"]
        assert r["peta_krb_titik"], "titik Candipuro harus tercakup peta KRB Semeru"


def test_validasi_input():
    with client:
        assert client.get("/api/cek-titik", params={"lat": 40, "lon": 113}).status_code == 422
        assert client.get("/api/gunung/<script>").status_code in (400, 404)


def test_provenance_lengkap():
    for daftar in domain.PETA_KRB.values():
        for p in daftar:
            for k in ("judul", "penerbit", "tahun", "url_gambar", "diakses"):
                assert p.get(k), k
    for g in domain.GLOSARIUM:
        assert g["provenance"]["url"] and g["provenance"]["sumber"]


def test_simbol_pengungsian_hanya_dari_peta_resmi():
    """Setiap simbol punya provenance ke peta KRB resmi dan jenisnya ada di legenda peta itu."""
    legenda = {"lokasi", "arah", "arah_bersyarat", "puskesmas", "pos"}
    url_resmi = {p["url_gambar"] for d in domain.PETA_KRB.values() for p in d}
    for f in domain.ARAH_UNGSI["features"]:
        pr = f["properties"]
        assert pr["jenis"] in legenda
        assert pr["provenance"]["url"] in url_resmi
        assert pr["provenance"]["penerbit"] == "Badan Geologi"
        if pr["jenis"].startswith("arah"):
            assert 0 <= pr["arah_derajat"] < 360
        # titik harus di dalam cakupan peta asal
        lon, lat = f["geometry"]["coordinates"]
        asal = next(p for d in domain.PETA_KRB.values() for p in d if p["url_gambar"] == pr["provenance"]["url"])
        (s, w), (n, e) = asal["overlay"]["bounds"]
        assert s <= lat <= n and w <= lon <= e, pr["id"]


def test_lokasi_terdekat_urut_jarak():
    a = domain.arah_ungsi(-8.205, 113.035)
    j = [f["properties"]["jarak_km"] for f in a["lokasi_terdekat"]]
    assert j == sorted(j) and j
    assert "bukan jarak tempuh" in a["jarak_label"]


def test_urai_featureinfo_teks():
    from backend import wms
    teks = """Results for FeatureType 'pmbgi:prakiraan_2026_12':
--------------------------------------------
objectid = 112386
unsur = Menengah
keterangan = Daerah ... Gerakan tanah l*
zona = 003
zona_perki = Tinggi
tim = null
geom = [GEOMETRY (MultiPolygon) with 89390 points]
--------------------------------------------
"""
    p = wms._urai_teks(teks)
    assert p == [{"objectid": 112386, "unsur": "Menengah", "keterangan": "Daerah ... Gerakan tanah l*",
                  "zona": "003", "zona_perki": "Tinggi", "tim": None}]


def test_teks_terpotong_ditandai_tidak_dilengkapi():
    t, potong = domain._teks("Gerakan tanah l*")
    assert potong and t == "Gerakan tanah l…"
    assert domain._teks("lengkap.") == ("lengkap.", False)


def test_lewotobi_tercakup_dan_kawah_cocok():
    """Georeferensi peta Lewotobi: kawah dari data MAGMA harus di dalam cakupan, titik di sekitarnya dapat lokasi pengungsian."""
    lat, lon = -8.5389, 122.7682  # kawah Lewotobi Laki-laki (volcano_list)
    assert any(p["kode"] == "LWK" for p in domain.peta_krb_di_titik(lat, lon))
    a = domain.arah_ungsi(-8.56, 122.74)
    assert a["lokasi_terdekat"] and all(f["properties"]["id"].startswith("LWK") for f in a["lokasi_terdekat"])


def test_tanpa_data_magma_tidak_ada_status_palsu(monkeypatch):
    """Bila status belum pernah berhasil diambil: lokasi gunung tetap ada, level kosong, badge merah."""
    asli = store.get
    monkeypatch.setattr(store, "get", lambda k: (None, None) if k == "volcano_list" else asli(k))
    data, at = domain.daftar_gunung()
    assert data and at is None
    assert all(g["level"] is None and g["status"] == "Status belum tersedia" for g in data)
    assert domain.badge(at)["kode"] == "merah"
