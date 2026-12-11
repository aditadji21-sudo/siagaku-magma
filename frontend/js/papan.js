/* Papan Siaga Desa: kiosk mode. Membaca cache backend tiap 5 menit (bukan MAGMA langsung).
   Panel bergantian: status -> rekomendasi -> arah pengungsian (jika ?titik=lat,lon tercakup peta KRB). */
(() => {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const kode = (location.pathname.split("/").pop() || "").toUpperCase();
  const titik = (new URLSearchParams(location.search).get("titik") || "").split(",").map(Number);
  const adaTitik = titik.length === 2 && titik.every(Number.isFinite);
  const REFRESH_MS = 5 * 60 * 1000;
  const SVGNS = "http://www.w3.org/2000/svg";
  let terakhirOk = null, naskah = null, scrollTimer = null, rotTimer = null, idx = 0;

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

  function setBadge(k, teks) { const b = $("#badge"); b.className = "badge " + (k || ""); b.textContent = teks; }

  function tampil(d) {
    $("#demo").hidden = d.badge?.kode !== "demo";
    $("#nama").textContent = `Gunung ${d.nama}`;
    $("#level").textContent = d.status;
    $("#level").className = `lv l${d.level}`;
    $("#sejak").textContent = d.sejak ? `berlaku sejak ${d.sejak}` : "";
    $("#rek").textContent = d.rekomendasi ? `"${d.rekomendasi.trim()}"` : "Rekomendasi belum tersedia.";
    $("#laporan").textContent = d.tanggal_laporan ? `laporan ${d.tanggal_laporan}` : "";
  }

  // ---- panel arah pengungsian: potongan peta KRB resmi di sekitar titik desa ----
  function panelUngsi(peta) {
    if (!adaTitik) return;
    const [lat, lon] = titik;
    const p = peta.find((x) => { const [[s, w], [n, e]] = x.overlay.bounds; return lat >= s && lat <= n && lon >= w && lon <= e; });
    if (!p) return;
    const [[s, w], [n, e]] = p.overlay.bounds;
    const [cx, cy, cw, ch] = p.overlay.crop_px;
    const px = cx + ((lon - w) / (e - w)) * cw, py = cy + ((n - lat) / (n - s)) * ch;
    const W = 560, H = 380;
    const vx = Math.max(cx, Math.min(cx + cw - W, px - W / 2)), vy = Math.max(cy, Math.min(cy + ch - H, py - H / 2));
    const svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("viewBox", `${vx} ${vy} ${W} ${H}`);
    svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
    const im = document.createElementNS(SVGNS, "image");
    im.setAttribute("href", p.url_gambar); im.setAttribute("width", p.ukuran_px[0]); im.setAttribute("height", p.ukuran_px[1]);
    const c = document.createElementNS(SVGNS, "circle");
    c.setAttribute("cx", px); c.setAttribute("cy", py); c.setAttribute("r", 14);
    c.setAttribute("fill", "none"); c.setAttribute("stroke", "#111"); c.setAttribute("stroke-width", 4);
    const c2 = c.cloneNode(); c2.setAttribute("r", 3); c2.setAttribute("fill", "#111");
    svg.append(im, c, c2);
    $("#ungsi-peta").replaceChildren(svg);
    $("#ungsi-judul").textContent = `${p.judul} (${p.penerbit}, ${p.tahun})`;
    $("#ungsi-leg").replaceChildren(...p.legenda_pengungsian.slice(0, 3).map((t) => Object.assign(document.createElement("li"), { textContent: t })));
    $("#p-ungsi").hidden = false;
    fetch(`/api/arah-ungsi?lat=${lat}&lon=${lon}`).then((r) => r.json()).then((a) => {
      const f = a.lokasi_terdekat?.[0];
      if (f) $("#ungsi-dekat").textContent = `Lokasi Pengungsian tercantum terdekat: ${String(f.properties.jarak_km).replace(".", ",")} km dari balai desa (garis lurus, bukan jarak tempuh).`;
    }).catch(() => {});
  }

  // ---- rotasi panel ----
  const panels = () => [...document.querySelectorAll(".panel")].filter((x) => !x.hidden);
  function durasi(el) {
    if (el.id !== "p-rek") return el.id === "p-ungsi" ? 20000 : 12000;
    const box = $(".rek-box"), lebih = $("#rek").scrollHeight - box.clientHeight;
    return Math.max(20000, 12000 + Math.max(0, lebih) * 50);
  }
  function autoScroll() {
    clearInterval(scrollTimer);
    const box = $(".rek-box"), rek = $("#rek");
    let y = 0, jeda = 80;
    rek.style.transform = "translateY(0)";
    scrollTimer = setInterval(() => {
      const maks = rek.scrollHeight - box.clientHeight;
      if (maks <= 0 || jeda-- > 0) return;
      if (y < maks) { y += 1; rek.style.transform = `translateY(${-y}px)`; }
    }, 50);
  }
  function tunjukkan(i) {
    const ps = panels();
    idx = i % ps.length;
    ps.forEach((p, k) => p.classList.toggle("on", k === idx));
    $("#dots").replaceChildren(...ps.map((_, k) => Object.assign(document.createElement("i"), { className: k === idx ? "on" : "" })));
    if (ps[idx].id === "p-rek") autoScroll();
    clearTimeout(rotTimer);
    rotTimer = setTimeout(() => tunjukkan(idx + 1), durasi(ps[idx]));
  }

  async function muat() {
    try {
      const r = await fetch(`/api/gunung/${kode}`, { cache: "no-store" });
      if (!r.ok) throw new Error(r.status);
      const d = await r.json();
      terakhirOk = Date.now();
      tampil(d);
      setBadge(d.badge?.kode, d.badge?.teks);
      localStorage.setItem(`papan:${kode}`, JSON.stringify({ d, at: terakhirOk }));
      try { naskah = (await (await fetch(`/api/naskah/${kode}`)).json()).teks; } catch (_) {}
    } catch (_) {
      // Offline / server mati: tampilkan data terakhir dengan badge merah
      if (!terakhirOk) {
        const s = JSON.parse(localStorage.getItem(`papan:${kode}`) || "null");
        if (s) { terakhirOk = s.at; tampil(s.d); } else $("#nama").textContent = "Data belum tersedia";
      }
      const jam = terakhirOk ? new Date(terakhirOk).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "-";
      setBadge("merah", `Tidak terhubung · data terakhir diambil ${jam}. Cek magma.esdm.go.id`);
    }
  }

  // ---- suara ----
  let suara = null;
  function cariSuara() {
    if (!("speechSynthesis" in window)) return;
    suara = speechSynthesis.getVoices().find((v) => v.lang && v.lang.toLowerCase().startsWith("id")) || null;
    $("#btn-baca").hidden = !suara;
  }
  if ("speechSynthesis" in window) { cariSuara(); speechSynthesis.onvoiceschanged = cariSuara; }
  $("#btn-baca").addEventListener("click", () => {
    if (!suara || !naskah) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(naskah);
    u.voice = suara; u.lang = suara.lang; u.rate = 0.92;
    speechSynthesis.speak(u);
  });

  // ---- layar penuh + cegah layar tidur ----
  let wake = null;
  async function jagaLayar() { try { if ("wakeLock" in navigator) wake = await navigator.wakeLock.request("screen"); } catch (_) {} }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && wake) jagaLayar(); });
  $("#btn-mulai").addEventListener("click", async () => {
    try { await document.documentElement.requestFullscreen(); } catch (_) {}
    document.body.classList.add("kiosk");
    jagaLayar();
  });

  if (!/^[A-Z]{2,4}$/.test(kode)) { $("#nama").textContent = "Kode gunung tidak valid"; return; }
  (async () => {
    await muat();
    try { panelUngsi(await (await fetch("/api/peta-krb")).json()); } catch (_) {}
    tunjukkan(0);
    setInterval(muat, REFRESH_MS);
  })();
})();
