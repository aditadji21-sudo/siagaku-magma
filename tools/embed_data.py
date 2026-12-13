"""Hasilkan `backend/data_embed.py` dari berkas di `backend/data/`.

Filesystem Cloudflare Worker selalu kosong, jadi berkas data (geojson, glosarium,
peta KRB, template naskah, koordinat gunung) ditanam sebagai base64 di modul Python
supaya ikut terbundel saat deploy. Jalankan setiap kali isi `backend/data/` berubah:

    python tools/embed_data.py
"""
import base64
import json
import sys
from pathlib import Path

AKAR = Path(__file__).resolve().parent.parent
DATA = AKAR / "backend" / "data"
TUJUAN = AKAR / "backend" / "data_embed.py"
LEWATI = {"cache.db"}  # cache runtime, bukan data aplikasi


def main() -> int:
    berkas = sorted(p for p in DATA.iterdir() if p.is_file() and p.name not in LEWATI)
    if not berkas:
        print("Tidak ada berkas data.", file=sys.stderr)
        return 1
    baris = [
        '"""Berkas `backend/data/*` yang ditanam sebagai base64 - HASIL GENERATE.',
        "",
        "Jangan diedit manual. Perbarui dengan: python tools/embed_data.py",
        '"""',
        "FILES = {",
    ]
    total = 0
    for p in berkas:
        raw = p.read_bytes()
        total += len(raw)
        b64 = base64.b64encode(raw).decode("ascii")
        potong = [b64[i:i + 120] for i in range(0, len(b64), 120)]
        isi = '    "%s": (' % p.name + "".join('\n        "%s"' % c for c in potong) + "\n    )," 
        baris.append(isi)
    baris.append("}")
    TUJUAN.write_text("\n".join(baris) + "\n", encoding="utf-8", newline="\n")
    print(f"{len(berkas)} berkas ({total:,} byte) -> {TUJUAN.relative_to(AKAR)}")
    for p in berkas:
        print("  ", p.name)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
