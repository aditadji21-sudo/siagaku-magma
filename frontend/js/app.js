/* SiagaKu frontend. Semua teks dari API dimasukkan sebagai textContent (anti-XSS). */
(() => {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const APP = $("#top");
  const tampil = (...n) => { APP.replaceChildren(...n); window.siagakuGerak?.refresh(APP); };
  const LEVEL_WARNA = { 1: "#4E8A3E", 2: "#D9A21B", 3: "#D9661B", 4: "#B3261E" };
  const KRB_ROMAWI = { 1: "I", 2: "II", 3: "III" };
  const state = { gunung: [], glos: [], meta: null, badge: null, maps: [] };
  const MAGMA_PROV = {
    sumber: "MAGMA Indonesia (MAGMA API v2 dan Geospatial API)",
    penerbit: "PVMBG, Badan Geologi",
    url: "https://magma.esdm.go.id",
    metode: "dikutip apa adanya dari cache server SiagaKu",
  };

  // ---------- util ----------
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k.nodeType ? k : String(k));
    return el;
  }
  // Ikon: sprite SVG lokal dari Phosphor Icons (MIT), bukan emoji (rendering emoji beda di tiap HP)
  function ikon(nama) {
    const NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg"), u = document.createElementNS(NS, "use");
    s.setAttribute("class", "ik"); s.setAttribute("aria-hidden", "true"); s.setAttribute("focusable", "false");
    u.setAttribute("href", `/ikon/ikon.svg#${nama}`); s.append(u);
    return s;
  }
  // Tanggal ISO dari data → "13 Des 2026 15:59" (lebih mudah dibaca warga)
  const BLN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  function tgl(x) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}))?/.exec(String(x || ""));
    // Jam dari backend sudah dalam WIB (lihat domain.jam_wib); labelnya ditulis supaya tidak dikira jam HP.
    return m ? `${+m[3]} ${BLN[+m[2] - 1]} ${m[1]}${m[4] ? " " + m[4].replace(":", ".") + " WIB" : ""}` : (x || "");
  }

  // Epoch detik (waktu data diambil dari MAGMA) → "13 Des 16.05 WIB"
  function jamWib(epoch) {
    if (!epoch) return "";
    const d = new Date(epoch * 1000), p = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(d);
    const v = (t) => p.find((x) => x.type === t)?.value || "";
    return `${v("day")} ${BLN[d.toLocaleString("en-US", { timeZone: "Asia/Jakarta", month: "numeric" }) - 1]} ${v("hour")}.${v("minute")} WIB`;
  }
  // "Cara membaca level": definisi Level I–IV dikutip utuh dari glosarium MAGMA (bukan tulisan aplikasi).
  function bukaCaraLevel() {
    const lv = [1, 2, 3, 4].map((l) => ({ l, g: state.glos.find((x) => x.kunci === `Level ${["", "I", "II", "III", "IV"][l]} (${["", "Normal", "Waspada", "Siaga", "Awas"][l]})`) }));
    openSheet(h("h3", {}, "Cara membaca level gunung api"),
      h("ol", { class: "lv-guide" }, lv.map(({ l, g }) => h("li", { class: `l${l}` },
        h("b", {}, h("i", { class: `dot l${l}`, "aria-hidden": "true" }), `Level ${["", "I", "II", "III", "IV"][l]} · ${["", "Normal", "Waspada", "Siaga", "Awas"][l]}`),
        h("p", {}, g ? g.definisi : "Definisi belum tersedia dari glosarium MAGMA.")))),
      h("p", { class: "calc" }, "Definisi dikutip utuh dari glosarium MAGMA. Level ditetapkan PVMBG, bukan oleh aplikasi ini."));
  }
  // Swatch lapisan: warna dan bentuk sama dengan simbologi di peta.
  // poly = poligon (isi), line = garis, point = penanda. Warna kelas WMS diambil dari gambar legenda resmi server PVMBG
  // (urutan baris legenda); tile dipasang opacity 0.7, swatch ikut 0.7 supaya sama dengan yang terlihat di peta.
  const SW_WMS = { krb: ["#FF8497", "#FFCDDE", "#FFFF66"], rekomendasi: ["#0000FF"], prakiraan: ["#0700C8", "#FFFF00", "#00FF00"],
    "gerakan-tanah": ["#00FFFF", "#00FF00", "#FFFF00"], gempa: ["#FF00FF", "#FFFF00", "#00FF00"], tsunami: ["#FFFF00", "#00FF00", "#FF00FF"] };
  function swatch(jenis, warna = [], alpha = 1) {
    const s = h("span", { class: `sw sw-${jenis}`, "aria-hidden": "true" });
    if (jenis === "poly") warna.forEach((c) => s.append(h("i", { style: `background:${c};opacity:${alpha}` })));
    else if (jenis === "line") s.append(h("i", { style: `border-top-color:${warna[0]}` }));
    else if (jenis === "point") warna.forEach((c) => s.append(h("i", { style: `background:${c}` })));
    return s;
  }
  function pasangSwatch(baris, sw) { const lb = baris.querySelector("label"); lb.insertBefore(sw, lb.querySelector("span")); return baris; }

  // Ilustrasi jenis bahaya: gambar animasi buatan tim (skematis, bukan skala, bukan prakiraan).
  // Definisi resmi diambil dari glosarium MAGMA bila ada; kalimat singkat di bawah gambar dari SiagaKu.
  const BAHAYA = {
    "awan-panas": { judul: "Awan panas", singkat: "Abu dan gas sangat panas meluncur cepat lewat lembah.", glos: "Awan panas guguran" },
    "aliran-lava": { judul: "Aliran lava", singkat: "Batuan cair menyala mengalir menuruni lereng.", glos: null },
    "lahar": { judul: "Lahar", singkat: "Lumpur dari air hujan dan material gunung, deras lewat sungai.", glos: "Lahar hujan" },
    "lontaran-batu-pijar": { judul: "Lontaran batu pijar", singkat: "Batu panas menyala dilempar dari kawah saat meletus.", glos: "Lontaran batu" },
    "hujan-abu": { judul: "Hujan abu", singkat: "Abu halus terbawa angin, lalu turun di permukiman.", glos: "Hujan abu" },
  };
  const BAHAYA_KODE = { "0703": ["awan-panas", "aliran-lava", "lahar"], "0702": ["awan-panas", "aliran-lava", "lahar"], "0701": ["lahar"],
    "0603": ["lontaran-batu-pijar", "hujan-abu"], "0602": ["lontaran-batu-pijar", "hujan-abu"], "0601": ["hujan-abu", "lontaran-batu-pijar"] };
  const gambarBahaya = (k, alt = "") => h("img", { src: `/ilustrasi/${k}.svg`, alt, width: "160", height: "100", loading: "lazy", decoding: "async" });
  function bukaBahaya(k) {
    const b = BAHAYA[k], g = b.glos && state.glos.find((x) => x.kunci === b.glos);
    openSheet(h("h3", { id: "sheet-h" }, b.judul),
      h("div", { class: "ilus-besar" }, gambarBahaya(k, `Ilustrasi ${b.judul.toLowerCase()}`)),
      h("p", { style: "margin:0;font-size:17px" }, b.singkat),
      g ? h("div", { class: "kutip-glos" }, h("p", { class: "qlabel" }, "Definisi resmi (glosarium MAGMA)"), h("p", { style: "margin:0" }, g.definisi)) : null,
      h("p", { class: "calc" }, "Gambar ilustrasi SiagaKu: bukan skala, bukan peta, bukan prakiraan."));
  }
  function kartuBahaya(k) {
    const b = BAHAYA[k];
    return h("button", { class: "bahaya", type: "button", onclick: () => bukaBahaya(k), "aria-label": `${b.judul}: ${b.singkat} Ketuk untuk penjelasan.` },
      gambarBahaya(k), h("b", {}, b.judul), h("span", {}, b.singkat));
  }
  // Tangga tingkat: KRB (I–III) dan Level status (I–IV). Visual saja; teksnya tetap ada di sebelahnya.
  function tangga(n, aktif, kelas) {
    return h("div", { class: `tangga ${kelas}`, "aria-hidden": "true" },
      Array.from({ length: n }, (_, i) => h("span", { class: i + 1 <= aktif ? `on t${i + 1}` : `t${i + 1}` })));
  }

  // ---------- offline ----------
  const fmtWaktu = (iso) => { const d = new Date(iso); return isNaN(d) ? "waktu tidak diketahui" : d.toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) + " WIB"; };
  function tandaiOffline(sejak) {
    const b = $("#offline-banner");
    if (!b) return;
    if (sejak) {
      if (!state.offlineSejak || sejak < state.offlineSejak) state.offlineSejak = sejak;
      b.replaceChildren(h("b", {}, "Tidak ada sinyal. "), `Menampilkan data tersimpan per ${fmtWaktu(state.offlineSejak)}. Status gunung bisa sudah berubah; cek lagi saat ada sinyal.`);
      b.hidden = false;
    } else if (navigator.onLine) { state.offlineSejak = null; b.hidden = true; }
  }
  window.addEventListener("online", () => tandaiOffline(null));
  window.addEventListener("offline", () => { const b = $("#offline-banner"); b.replaceChildren(h("b", {}, "Tidak ada sinyal. "), "Halaman yang pernah dibuka dan titik yang disimpan tetap bisa dilihat."); b.hidden = false; });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

  const KUNCI_SIMPAN = "siagaku:titik-tersimpan";
  const titikTersimpan = () => { try { return JSON.parse(localStorage.getItem(KUNCI_SIMPAN) || "[]"); } catch (_) { return []; } };
  async function simpanOffline(lat, lon, judul, kode, tombol) {
    tombol.disabled = true; tombol.textContent = "Menyimpan…";
    const q = `lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}`;
    const url = [`/api/cek-titik?${q}`, `/api/geologi-titik?${q}`, `/api/arah-ungsi?${q}`, "/api/peta-krb", "/api/lapisan/pengungsian",
      "/api/meta", "/api/gunung", "/api/glosarium", "/api/wms/krb/legenda.png"];
    if (kode) url.push(`/api/gunung/${kode}`, `/api/naskah/${kode}`);
    // tile zona KRB resmi di sekitar titik: 3x3 di zoom 12 + 4x4 di zoom 13 = 25 tile (batas wajar menurut panitia)
    for (const [z, n] of [[12, 3], [13, 4]]) {
      const N = 2 ** z, fx = (lon + 180) / 360 * N, fy = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * N;
      const x0 = Math.floor(fx - (n - 1) / 2), y0 = Math.floor(fy - (n - 1) / 2);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) url.push(`/api/wms/krb/${z}/${x0 + i}/${y0 + j}.png`);
    }
    const hasil = await Promise.allSettled(url.map((u) => fetch(u).then((r) => { if (!r.ok) throw 0; })));
    const gagal = hasil.filter((x) => x.status === "rejected").length;
    const daftar = titikTersimpan().filter((t) => !(t.lat === +lat.toFixed(5) && t.lon === +lon.toFixed(5)));
    daftar.unshift({ lat: +lat.toFixed(5), lon: +lon.toFixed(5), judul, waktu: new Date().toISOString() });
    localStorage.setItem(KUNCI_SIMPAN, JSON.stringify(daftar.slice(0, 5)));
    tombol.disabled = false;
    if (gagal) tombol.textContent = `Tersimpan sebagian (${gagal} gagal)`; else tombol.replaceChildren(ikon("check"), "Tersimpan di HP ini");
    window.siagakuToast?.(gagal ? `${gagal} berkas gagal disimpan — coba lagi saat sinyal membaik.` : "Data titik ini tersimpan di HP, bisa dibuka tanpa sinyal.");
  }

  async function api(path) {
    let r;
    try { r = await fetch(path, { headers: { Accept: "application/json" } }); }
    catch (_) { throw new Error(navigator.onLine ? "Server SiagaKu tidak menjawab." : "Tidak ada sinyal, dan data ini belum pernah disimpan di HP ini."); }
    const sejak = r.headers.get("X-Offline-Sejak");
    if (sejak !== null) tandaiOffline(sejak || "?"); else if (navigator.onLine && state.offlineSejak) tandaiOffline(null);
    if (!r.ok) {
      let msg = "Gagal memuat data.";
      try { msg = (await r.json()).detail || msg; } catch (_) {}
      throw new Error(msg);
    }
    return r.json();
  }
  const fmtKm = (km) => `${String(km).replace(".", ",")} km`;
  const badgeEl = (b) => h("span", { class: `badge ${b?.kode || ""}` }, b?.teks || "");
  const lv = (level, teks) => h("span", { class: `lv l${level || 0}` }, istilah(teks));

  // ---------- sheet: glosarium & provenance ----------
  let fokusSebelum = null, tundaTutup = null;
  const gerakHidup = () => !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function openSheet(...nodes) {
    clearTimeout(tundaTutup);
    if ($("#sheet").hidden) fokusSebelum = document.activeElement;
    $("#sheet-body").replaceChildren(...nodes.filter(Boolean));
    const hj = $("#sheet-body h3"); if (hj) hj.id = "sheet-h";
    $("#sheet").hidden = false;
    $(".sheet-x").focus();
  }
  function closeSheet() {
    const s = $("#sheet");
    if (!s || s.hidden) return;
    s.classList.remove("buka");
    clearTimeout(tundaTutup);
    tundaTutup = setTimeout(() => {
      s.hidden = true;
      if (fokusSebelum && fokusSebelum.isConnected) fokusSebelum.focus();  // kembalikan fokus ke tombol asal
      fokusSebelum = null;
    }, gerakHidup() ? 120 : 0);
  }
  $(".sheet-x").addEventListener("click", closeSheet);
  $("#sheet").addEventListener("click", (e) => { if (e.target.id === "sheet") closeSheet(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSheet(); });

  function provList(p) {
    const label = { sumber: "Sumber", penerbit: "Penerbit", tahun: "Tahun", url: "Alamat", diakses: "Diakses", metode: "Metode", akurasi: "Akurasi", diperiksa_oleh: "Diperiksa oleh", laporan: "Waktu laporan" };
    return h("dl", { class: "prov" }, Object.entries(label).filter(([k]) => p[k] != null && p[k] !== "").map(([k, l]) => [
      h("dt", {}, l),
      h("dd", {}, k === "url" ? h("a", { href: p[k], target: "_blank", rel: "noopener" }, p[k])
        : Array.isArray(p[k]) ? (p[k].length ? p[k].join(", ") : "belum diperiksa") : String(p[k])),
    ]));
  }
  function infoBtn(judul, prov, ket) {
    return h("button", { class: "info", type: "button", "aria-label": `Sumber data: ${judul}`, title: "Dari mana data ini?",
      onclick: () => openSheet(h("h3", {}, judul), ket ? h("p", { class: "muted", style: "margin:0" }, ket) : null, provList(prov)) }, ikon("info"));
  }
  function istilah(teks) {
    const g = state.glos.find((x) => x.kunci === teks);
    if (!g) return document.createTextNode(teks);
    return h("button", { class: "term", type: "button", onclick: () => openSheet(
      h("h3", {}, g.istilah), h("p", { style: "margin:0" }, g.definisi),
      h("p", { class: "calc", style: "margin-top:10px" }, "Definisi dikutip utuh dari glosarium MAGMA."), provList(g.provenance)) }, teks);
  }
  function sumberFooter(d) {
    return h("div", { class: "src" }, badgeEl(d?.badge || state.badge),
      h("span", {}, "Sumber: MAGMA Indonesia, PVMBG", d?.tanggal_laporan ? ` · laporan ${tgl(d.tanggal_laporan)}` : "", ". Bukan kanal peringatan resmi."),
      infoBtn("Data status dan rekomendasi", { ...MAGMA_PROV, laporan: d?.tanggal_laporan }));
  }

  // ---------- suara (Web Speech API) ----------
  let suaraId = null;
  function cariSuara() {
    if (!("speechSynthesis" in window)) return;
    suaraId = speechSynthesis.getVoices().find((v) => v.lang && v.lang.toLowerCase().startsWith("id")) || null;
    document.querySelectorAll("[data-tts]").forEach((b) => (b.hidden = !suaraId));
  }
  if ("speechSynthesis" in window) { cariSuara(); speechSynthesis.onvoiceschanged = cariSuara; }
  function bacakan(teks) {
    if (!suaraId) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(teks);
    u.voice = suaraId; u.lang = suaraId.lang; u.rate = 0.92;
    speechSynthesis.speak(u);
  }
  function tombolBacakan(kode, label = "Bacakan") {
    const b = h("button", { class: "btn btn--secondary", type: "button", "data-tts": "1",
      onclick: async () => bacakan((await api(`/api/naskah/${kode}`)).teks) }, ikon("speaker-high"), label);
    b.hidden = !suaraId;
    return b;
  }

  // ---------- peta ----------
  function buatPeta(el, center, zoom) {
    const m = L.map(el, { scrollWheelZoom: false }).setView(center, zoom);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap contributors" }).addTo(m);
    state.maps.push(m);
    return m;
  }
  function markerGunung(m, g, popup = true) {
    const mk = L.circleMarker([g.lat, g.lon], { radius: g.level >= 3 ? 10 : g.level === 2 ? 8 : 5, weight: g.level >= 3 ? 3 : 2, color: "#fff", fillColor: LEVEL_WARNA[g.level] || "#888", fillOpacity: 0.95 });
    if (popup) {
      mk.bindPopup(() => h("div", {}, h("b", {}, g.nama), h("br"), g.status, h("br"),
        h("a", { class: "btn btn--primary", href: `#/gunung/${g.kode}` }, "Lihat info lengkap")));
      mk.on("click", (e) => L.DomEvent.stopPropagation(e));
    } else mk.bindTooltip(`${g.nama} · ${g.status}`);
    return mk.addTo(m);
  }
  function gambarRadius(m, d) {
    (d.radius_km || []).forEach((km) => L.circle([d.lat, d.lon], { radius: km * 1000, color: "#B5441B", weight: 2, fill: false, dashArray: "6 6" })
      .bindTooltip(`radius ${km} km (digambar aplikasi dari teks rekomendasi)`).addTo(m));
  }
  const SVGNS = "http://www.w3.org/2000/svg";
  function svgCrop(url, size, crop) {
    const svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("viewBox", crop.join(" "));
    svg.setAttribute("preserveAspectRatio", "none");
    const im = document.createElementNS(SVGNS, "image");
    im.setAttribute("href", url); im.setAttribute("width", size[0]); im.setAttribute("height", size[1]);
    svg.append(im);
    return svg;
  }
  const namaPeta = (p) => p.judul.replace(/^Peta Kawasan Rawan Bencana Gunungapi /, "").replace(/, Provinsi.*$/, "");
  const overlayKrb = (m, p, opacity = 0.8) =>
    L.svgOverlay(svgCrop(p.url_gambar, p.ukuran_px, p.overlay.crop_px), p.overlay.bounds, { opacity, interactive: false }).addTo(m);
  function provPeta(p) {
    return { sumber: p.judul, penerbit: p.penerbit, tahun: p.tahun, url: p.url_gambar, diakses: p.diakses,
      metode: p.overlay?.metode, akurasi: p.overlay?.akurasi, diperiksa_oleh: p.overlay?.diperiksa_oleh };
  }

  // ---- simbol pengungsian hasil digitasi peta KRB resmi ----
  const WARNA_SIMBOL = { lokasi: "#14C814", arah: "#14C814", arah_bersyarat: "#1A2BE0", puskesmas: "#14C814", pos: "#22D3EE" };
  function svgSimbol(j, deg) {
    const c = WARNA_SIMBOL[j] || "#14C814";
    const panah = `<path d="M12 2 L21 12 H15.5 V22 H8.5 V12 H3 Z" fill="${c}" stroke="#111" stroke-width="1.2"/>`;
    const isi = j === "puskesmas" ? `<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z" fill="${c}" stroke="#111" stroke-width="1.2"/>`
      : j === "lokasi" ? `<circle cx="12" cy="12" r="11.5" fill="#fff" stroke="#111"/><path d="M12 3 L20 11 H16 V20 H8 V11 H4 Z" fill="${c}" stroke="#111" stroke-width="1"/>`
      : panah;
    const rot = deg != null ? ` style="transform:rotate(${Number(deg) || 0}deg)"` : "";
    return `<svg viewBox="0 0 24 24" width="100%" height="100%"${rot}>${isi}</svg>`;
  }
  function markerSimbol(m, f, opts = {}) {
    const p = f.properties, [lon, la] = f.geometry.coordinates;
    const ukuran = p.jenis === "lokasi" ? 30 : p.jenis.startsWith("arah") ? 26 : 22;
    const mk = L.marker([la, lon], { icon: L.divIcon({ className: "simbol", html: svgSimbol(p.jenis, p.arah_derajat), iconSize: [ukuran, ukuran] }), keyboard: false });
    mk.bindPopup(() => h("div", { class: "pop" }, h("b", {}, p.nama),
      p.jarak_km != null ? h("div", {}, `${fmtKm(p.jarak_km)} dari titik Anda (garis lurus)`) : null,
      h("div", { class: "calc" }, `Menurut ${p.provenance.sumber} (${p.provenance.penerbit}, ${p.provenance.tahun}). Hasil digitasi, belum diperiksa tim.`),
      p.catatan ? h("div", { class: "calc" }, `Catatan: ${p.catatan}`) : null,
      h("div", { style: "margin-top:6px" }, infoBtn(`${p.id} · ${p.nama}`, p.provenance, "Simbol ini disalin posisinya dari peta resmi. Tidak ada simbol yang ditambahkan.")) ));
    return mk.addTo(opts.layer || m);
  }
  function catatanDigitasi() {
    return h("div", { class: "note" }, h("b", {}, "Simbol pengungsian di peta digital ini hasil digitasi tim dari peta KRB resmi"),
      " dan belum diperiksa ulang. Jika ada beda, ikuti gambar asli dan arahan BPBD.");
  }

  // ---------- visual tanpa tafsir baru ----------
  function sv(tag, attrs = {}, ...kids) {
    const el = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
    for (const c of kids.flat()) if (c != null) el.append(c);
    return el;
  }

  // Skema posisi titik terhadap cincin KRB. Bukan peta berskala: hanya urutan zona (III paling dekat puncak)
  // dan fakta bahwa titik tidak masuk poligon mana pun. Butir abu bergerak ke titik karena hujan abu bisa
  // melewati batas KRB; tidak ada kata "aman" (guidebook 10.6, pesan wajib aplikasi).
  function skemaLuarKrb(jarakKm, namaGunung) {
    const cx = 78, cy = 78;
    const cincin = [[64, "#FFFF66", "I"], [44, "#FFCDDE", "II"], [24, "#FF8497", "III"]];
    const abu = Array.from({ length: 7 }, (_, i) => sv("circle", { class: "abu", cx, cy: cy - 10, r: 2.4 + (i % 3) * 0.6,
      style: `--dy:${[-14, 6, -4, 14, -10, 2, 10][i]}px;animation-delay:${i * 0.38}s` }));
    const label = `Skema: titik Anda di luar cincin KRB I, II, dan III${namaGunung ? ` Gunung ${namaGunung}` : ""}` +
      `${jarakKm != null ? `, sekitar ${fmtKm(jarakKm)} dari puncak (garis lurus)` : ""}. Hujan abu tetap bisa sampai.`;
    return h("figure", { class: "skema-luar", role: "img", "aria-label": label },
      sv("svg", { viewBox: "0 0 340 156", width: "100%", "aria-hidden": "true", focusable: "false" },
        cincin.map(([r, w]) => sv("circle", { cx, cy, r, fill: w, "fill-opacity": "0.75", stroke: "#151412", "stroke-opacity": "0.18" })),
        sv("path", { d: `M${cx - 9} ${cy + 6} L${cx} ${cy - 8} L${cx + 9} ${cy + 6} Z`, fill: "#151412" }),
        cincin.map(([r, , t]) => sv("text", { x: cx, y: cy - r + (r > 30 ? 14 : 11), "text-anchor": "middle", class: "sk-t" }, t)),
        sv("line", { x1: cx + 70, y1: cy, x2: 276, y2: cy, stroke: "#151412", "stroke-opacity": "0.45", "stroke-dasharray": "3 4" }),
        jarakKm != null ? sv("text", { x: 212, y: cy - 8, "text-anchor": "middle", class: "sk-t" }, `${fmtKm(jarakKm)} dari puncak`) : null,
        sv("g", { class: "abu-g" }, abu),
        sv("g", { class: "pin-luar" },
          sv("path", { d: "M290 60c-8 0-14 6-14 14 0 10 14 24 14 24s14-14 14-24c0-8-6-14-14-14z", fill: "var(--action)" }),
          sv("circle", { cx: 290, cy: 74, r: 5, fill: "#fff" })),
        sv("text", { x: 290, y: 116, "text-anchor": "middle", class: "sk-t sk-b" }, "Titik Anda"),
        sv("text", { x: 6, y: 150, class: "sk-t sk-m" }, "Skema, bukan skala peta")));
  }

  // Skala bertingkat untuk kelas resmi PVMBG. Urutan kelas = urutan legenda resmi; nilai yang tidak dikenal
  // tidak diberi skala (tidak menebak). Nilai kosong = semua ruas kosong ("di luar kawasan pada peta ini").
  function meterKelas(nilai, kelas) {
    const norm = (x) => (x || "").toLowerCase().replace(/\s+/g, " ").trim();
    const urut = kelas.map((k, i) => [norm(k), i]).sort((a, b) => b[0].length - a[0].length);
    const idx = nilai ? (urut.find(([k]) => norm(nilai).endsWith(k)) || [, -2])[1] : -1;
    if (idx === -2) return null;
    return h("div", { class: "mtr", "aria-hidden": "true", style: `--n:${kelas.length}` },
      h("div", { class: "mtr-r" }, kelas.map((_, i) => h("span", { class: i <= idx ? "on" : "", style: `--i:${i}` }))),
      h("div", { class: "mtr-l" }, kelas.map((k, i) => h("span", { class: i === idx ? "aktif" : "" }, k))));
  }

  // Blok bahaya geologi lain: dimuat terpisah karena layanan peta PVMBG bisa lambat
  function blokGeologi(lat, lon) {
    const box = h("div", { class: "geo", "aria-live": "polite" }, h("p", { class: "calc" }, "Mengambil data dari peta resmi PVMBG… (bisa beberapa detik)"));
    const baris = (judul, nilai, kelas, ket, catatan) => h("li", {},
      h("div", { class: "geo-h" }, h("span", {}, judul), h("b", {}, nilai || "Di luar kawasan pada peta ini")),
      meterKelas(nilai, kelas),
      ket || catatan ? h("details", { class: "kutip geo-kutip" }, h("summary", {}, "Kutipan PVMBG"),
        ket ? h("p", {}, ket) : null, catatan ? h("p", { class: "calc" }, catatan) : null) : null);
    api(`/api/geologi-titik?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}`).then((d) => {
      if (!d.tersedia) return box.replaceChildren(h("p", { class: "warn" }, "Layanan peta PVMBG tidak dapat dihubungi saat ini. Coba lagi nanti."));
      const potong = (x) => x?.terpotong ? "Kalimat di data sumber terpotong; teks lengkap ada di peta resmi PVMBG." : null;
      box.replaceChildren(...[
        d.prakiraan ? h("div", { class: `prakiraan t-${(d.prakiraan.tingkat || "").toLowerCase().replace(/\s+/g, "-")}` },
          h("div", { class: "calc" }, `Prakiraan gerakan tanah · ${d.prakiraan.bulan}${d.prakiraan.bulan_ini ? "" : " (data bulan ini belum tersedia)"}`),
          h("div", { class: "prak-v" }, h("b", {}, d.prakiraan.tingkat)),
          meterKelas(d.prakiraan.tingkat, ["Rendah", "Menengah", "Tinggi"]),
          h("div", { class: "calc" }, "Dikutip apa adanya dari PVMBG, bukan prakiraan buatan aplikasi.")) : null,
        h("ul", { class: "geo-list2" },
          baris("Kerentanan gerakan tanah", d.gerakan_tanah?.tingkat, ["Sangat rendah", "Rendah", "Menengah", "Tinggi"], d.gerakan_tanah?.keterangan,
            [d.gerakan_tanah?.tahun_peta ? `Peta zona kerentanan, ${d.gerakan_tanah.tahun_peta}.` : null, potong(d.gerakan_tanah)].filter(Boolean).join(" ") || null),
          baris("Gempa bumi", d.gempa?.kelas, ["Rendah", "Menengah", "Tinggi"], d.gempa?.keterangan, potong(d.gempa)),
          baris("Tsunami", d.tsunami?.kelas, ["Rendah", "Menengah", "Tinggi"], d.tsunami?.keterangan,
            [d.tsunami?.tahun_peta ? `Peta KRB tsunami, ${d.tsunami.tahun_peta}.` : null, potong(d.tsunami)].filter(Boolean).join(" ") || null)),
        d.gagal.length ? h("p", { class: "warn" }, `Sebagian data belum bisa diambil: ${d.gagal.join(", ")}.`) : null,
        h("p", { class: "calc" }, "\"Di luar kawasan pada peta ini\" bukan berarti bebas bahaya. ", `Sumber: MAGMA Indonesia, PVMBG, diambil ${tgl(d.diambil)}. `,
          infoBtn("Bahaya geologi di titik ini", { sumber: d.sumber, penerbit: "MAGMA Indonesia, PVMBG", diambil: d.diambil, metode: "atribut di titik ini (GetFeatureInfo), dikutip apa adanya" }))].filter(Boolean));
    }).catch((e) => box.replaceChildren(h("p", { class: "warn" }, e.message)));
    return box;
  }

  // Blok "Kalau harus mengungsi" (dipakai di Kartu Saya)
  function blokUngsi(r, lat, lon, after) {
    const p = r.peta_krb_titik?.[0];
    const g = r.gunung;
    if (!p) {
      const peta = g?.peta_krb || [];
      return [
        h("p", { style: "margin:0 0 8px" }, "Jalur dan tempat mengungsi ada di peta KRB resmi gunung ini:"),
        h("div", { class: "btn-row" },
          peta.map((x) => h("a", { class: "btn btn--secondary", href: x.url_gambar, target: "_blank", rel: "noopener" }, ikon("map-trifold"), `Peta KRB ${x.judul.replace(/^Peta Kawasan Rawan Bencana Gunung ?[Aa]pi /, "").split(",")[0]} (${x.tahun})`)),
          h("a", { class: "btn btn--secondary", href: g?.peta_krb_halaman || "https://magma.esdm.go.id/volcano/krb-map-download", target: "_blank", rel: "noopener" }, "Semua peta KRB di MAGMA")),
        h("p", { class: "calc" }, "Perintah dan tempat mengungsi ditetapkan pemerintah daerah/BPBD."),
      ];
    }
    const box = h("div", { class: "minimap", role: "img", "aria-label": "Peta KRB resmi di sekitar titik Anda" });
    let ov;
    after.push(() => {
      const m = buatPeta(box, [lat, lon], 14);
      ov = overlayKrb(m, p);
      (r.arah_ungsi?.fitur || []).forEach((f) => markerSimbol(m, f));
      L.marker([lat, lon]).addTo(m).bindTooltip("Titik Anda", { permanent: true, direction: "top", offset: [-15, -12] });
      if (g) markerGunung(m, g, false);
      box._map = m;
    });
    return [
      h("p", { style: "margin:0" }, "Menurut ", h("b", {}, `${p.judul} (${p.penerbit}, ${p.tahun})`), " ",
        infoBtn("Peta KRB resmi", provPeta(p), "Gambar asli tidak diubah, hanya ditempatkan di peta digital memakai grid koordinat yang tercetak di peta itu.")),
      p.catatan ? h("p", { class: "warn", style: "margin:8px 0 0" }, p.catatan) : null,
      box,
      (r.arah_ungsi?.lokasi_terdekat || []).length ? h("div", { class: "near" },
        h("p", { class: "qlabel", style: "margin:0 0 6px" }, "Lokasi Pengungsian tercantum di peta, terdekat dari titik Anda (garis lurus, bukan jarak tempuh):"),
        h("ol", {}, r.arah_ungsi.lokasi_terdekat.map((f) => h("li", {},
          h("button", { class: "linkbtn", type: "button", onclick: () => { const [lo, la] = f.geometry.coordinates; box._map?.setView([la, lo], 15); } },
            `Lokasi Pengungsian ${f.properties.id}`), ` · ${fmtKm(f.properties.jarak_km)}`)))) : null,
      catatanDigitasi(),
      h("label", { class: "slider no-print" }, "Tampilan peta KRB ",
        h("input", { type: "range", min: "0", max: "100", value: "80", "aria-label": "Transparansi peta KRB", oninput: (e) => ov?.setOpacity(e.target.value / 100) })),
      h("p", { class: "qlabel", style: "margin-top:10px" }, "Arti simbol (legenda peta, dikutip utuh):"),
      h("div", { class: "legenda-krb" }, svgCrop(p.url_gambar, p.ukuran_px, p.legenda_crop_px)),
      h("ul", { class: "leg-list" }, p.legenda_pengungsian.map((t) => h("li", {}, t))),
      h("div", { class: "btn-row no-print" },
        h("button", { class: "btn btn--secondary", type: "button", onclick: () => box._map?.setView([lat, lon], 15) }, ikon("magnifying-glass-plus"), "Dekatkan ke titik saya"),
        h("button", { class: "btn btn--secondary", type: "button", onclick: () => box._map?.fitBounds(p.overlay.bounds) }, ikon("map-trifold"), "Seluruh peta"),
        h("a", { class: "btn btn--secondary", href: p.url_gambar, target: "_blank", rel: "noopener" }, "Gambar asli")),
      h("p", { class: "calc" }, `Posisi ${p.overlay.akurasi}. Selalu cocokkan dengan gambar asli. Perintah dan tempat mengungsi ditetapkan pemerintah daerah/BPBD.`),
    ];
  }

  // Pita status: satu-satunya bidang berwarna di kartu, warnanya warna level resmi
  const LEVEL_NAMA = { 1: "Level I · Normal", 2: "Level II · Waspada", 3: "Level III · Siaga", 4: "Level IV · Awas" };
  function pitaStatus(g, halamanGunung) {
    const l = g?.level || 0;
    return h("div", { class: `pita l${l}` },
      h("span", { class: "pita-k" }, !g ? "Gunung api" : halamanGunung ? "Status hari ini" : `Gunung ${g.nama}`),
      h("span", { class: "pita-v" }, !g ? "Tidak ada gunung api di dekat titik ini" : l ? istilah(g.status) : "Status belum bisa diambil dari MAGMA"),
      l ? tangga(4, l, "tangga-lv") : null,
      g?.sejak ? h("span", { class: "pita-s" }, `berlaku sejak ${tgl(g.sejak)}`) : null);
  }
  function blokRekomendasi(d) {
    return h("section", { class: "blk", id: "rek" },
      h("h2", {}, "Yang diminta PVMBG"),
      h("p", { class: "qlabel" }, `Dikutip utuh dari PVMBG${d.tanggal_laporan ? `, laporan ${tgl(d.tanggal_laporan)}` : ""}`),
      // Kutipan tetap utuh kata per kata; hanya dipecah per baris/nomor agar mudah dibaca.
      h("div", { class: "quote" }, d.rekomendasi ? d.rekomendasi.trim().split(/\n+/).map((t) => {
        const m = /^(\d+)\.\s*(.*)$/.exec(t.trim());
        return m ? h("p", { class: "rek-i" }, h("span", { class: "rek-n" }, m[1]), h("span", {}, m[2])) : h("p", { class: "rek-h" }, t.trim());
      }) : "Rekomendasi belum tersedia."),
      h("div", { class: "btn-row" }, tombolBacakan(d.kode, "Bacakan rekomendasi"),
        d.url_laporan ? h("a", { class: "btn btn--secondary", href: d.url_laporan, target: "_blank", rel: "noopener" }, "Laporan lengkap di MAGMA") : null));
  }
  const pesan = (teks, cls = "warn") => tampil(h("div", { class: "wrap view" }, h("div", { class: cls }, teks), h("p", {}, h("a", { href: "#/" }, "← Beranda"))));
  // Kerangka muat: siluetnya menyerupai isi sebenarnya supaya tata letak tidak melompat.
  const memuat = (teks = "Memuat data…") => {
    const k = (cls) => h("div", { class: `sk ${cls}`, "aria-hidden": "true" });
    tampil(h("div", { class: "sk-wrap", "aria-busy": "true" },
      h("p", { class: "sk-sr", role: "status" }, teks), k("sk-h"), k("sk-card"), k("sk-row"), k("sk-row"), k("sk-row")));
  };

  // ---------- halaman: Kartu Saya (hasil cek titik) ----------
  async function pageTitik(lat, lon, fokus) {
    if (!(lat >= -11.5 && lat <= 6.5 && lon >= 94.5 && lon <= 141.5)) return pesan("Koordinat harus berada di wilayah Indonesia.");
    memuat("Mengumpulkan info untuk titik Anda…");
    let r;
    try { r = await api(`/api/cek-titik?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}`); }
    catch (e) { return pesan(e.message); }
    const g = r.gunung;
    const after = [];
    const zr = r.zona_resmi?.tersedia ? r.zona_resmi : null;
    // Zona utama: peta vektor resmi PVMBG (WMS) bila tersedia; jika tidak, Geospatial API (live).
    const zUtama = zr ? (zr.krb[0] ? { level: zr.krb[0].tingkat, gunung: zr.krb[0].gunung, keterangan: zr.krb[0].keterangan } : null)
      : r.krb;
    const zSumber = zr ? `peta vektor PVMBG${zr.krb[0]?.tahun_peta ? ", terbit " + zr.krb[0].tahun_peta : ""}` : r.krb ? "Geospatial API MAGMA" : "belum bisa dicek";
    const zonaTeks = zUtama ? `KRB ${KRB_ROMAWI[zUtama.level] || zUtama.level}` : null;
    // Nama kab/kota dari Geospatial API MAGMA tidak ditampilkan: uji 13 Des 2026 memberi nama salah
    // (Kota Malang -> Gresik, Kota Batu -> Kota Surabaya), dan warga mengira GPS-nya yang salah (10.6).
    const tahuZona = !!(zr || r.krb);
    const judul = zUtama ? ["Titik ini di ", istilah(zonaTeks)]
      : tahuZona ? ["Titik ini di luar ", istilah("KRB"), " pada peta PVMBG"] : (g ? `Dekat Gunung ${g.nama}` : "Info untuk titik Anda");
    // Di luar poligon KRB: tangga tetap tampil tapi kosong, supaya posisi titik terbaca tanpa kalimat panjang.
    const skalaLuar = tahuZona && !zUtama ? skemaLuarKrb(r.jarak_km, g?.nama) : null;
    const jenis = zr ? [...new Set(zr.krb.flatMap((z) => BAHAYA_KODE[z.kode] || []))] : [];
    const rincianZona = zr && (zr.krb.length || zr.zona_rekomendasi.length) ? h("div", { class: "zona-rinci" },
      zUtama ? h("div", { class: "krb-skala" }, tangga(3, zUtama.level, "tangga-krb"),
        h("div", { class: "krb-skala-l", "aria-hidden": "true" }, h("span", {}, "KRB I"), h("span", {}, "II"), h("span", {}, "III · paling rawan"))) : null,
      jenis.length ? [h("p", { class: "qlabel", style: "margin:var(--s-3) 0 0" }, "Bahaya yang mungkin sampai ke sini"),
        h("div", { class: "bahaya-grid" }, jenis.map(kartuBahaya))] : null,
      zr.zona_rekomendasi.map((z) => h("a", { class: "rek-pill", href: "#rek", onclick: (e) => { e.preventDefault(); $("#rek")?.scrollIntoView({ behavior: "smooth" }); } },
        ikon("megaphone"), `Di dalam zona rekomendasi ${z.gunung}: baca arahan PVMBG`)),
      zr.krb.length ? h("details", { class: "kutip" }, h("summary", {}, "Kutipan resmi PVMBG untuk titik ini"),
        zr.krb.map((z) => h("p", {}, h("b", {}, `KRB ${KRB_ROMAWI[z.tingkat] || z.tingkat}`, KRB_JENIS[z.kode] ? ` (bahaya ${KRB_JENIS[z.kode]})` : ""), `: ${z.keterangan}`))) : null,
      h("p", { class: "calc", style: "margin:0" }, `Sumber: MAGMA Indonesia, PVMBG, diambil ${tgl(zr.diambil)}. `, infoBtn("Zona resmi di titik ini", { sumber: zr.sumber, penerbit: "MAGMA Indonesia, PVMBG", diambil: zr.diambil, metode: "atribut zona di titik ini (GetFeatureInfo), dikutip apa adanya" }))) : null;

    // Peta vektor bisa tidak memuat semua kawasan yang tercetak di peta KRB (mis. lingkaran lontaran batu/hujan abu Lewotobi).
    const catatanVektor = zr && !zr.krb.length ? h("p", { class: "warn", style: "margin:10px 0 0" },
      "Peta vektor PVMBG tidak selalu memuat semua kawasan yang tercetak di peta KRB, misalnya lingkaran lontaran batu dan hujan abu. ",
      r.peta_krb_titik?.length ? "Cocokkan dengan peta KRB resmi di bagian 2." : h("a", { href: g?.peta_krb_halaman || "https://magma.esdm.go.id/volcano/krb-map-download", target: "_blank", rel: "noopener" }, "Lihat peta KRB gunung ini di MAGMA")) : null;

    tampil(h("div", { class: "wrap view" },
      h("div", { class: "print-only" }, h("b", {}, "Laporan Titik SiagaKu"), " · laporan rujukan, bukan dokumen resmi · dicetak ", new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }) + " WIB"),
      h("div", { class: "crumb" }, h("a", { class: "link-back", href: "#/" }, "← Kembali ke peta")),
      g && g.level == null ? h("div", { class: "warn" }, "Status dan rekomendasi gunung belum bisa diambil dari MAGMA saat ini. Cek magma.esdm.go.id. Zona dan bahaya geologi di bawah tetap diambil dari peta resmi PVMBG.") : null,
      h("div", { class: "kartu" },
        h("aside", { class: "kartu-side" },
          h("section", { class: "sum hero", "data-enter": "", "aria-labelledby": "sum-h" },
            pitaStatus(g),
            h("div", { class: "sum-body" },
              h("p", { class: "loc" }, ikon("map-pin"), h("span", {}, "Titik pilihan Anda", h("small", {}, `${lat.toFixed(4)}, ${lon.toFixed(4)}`))),
              h("h1", { id: "sum-h" }, judul),
              rincianZona ? null : h("p", { class: "sum-ket" }, zUtama ? (zUtama.keterangan || "") : tahuZona ? "Titik ini tidak masuk kawasan KRB I, II, atau III yang tergambar di peta PVMBG. Ini bukan berarti aman: hujan abu bisa sampai jauh, dan arahan BPBD tetap berlaku." : "Layanan peta PVMBG tidak dapat dihubungi; zona belum bisa dicek."),
              rincianZona ? null : skalaLuar, rincianZona, catatanVektor),
            h("dl", { class: "facts" },
              h("div", { class: "fact" }, h("dt", {}, "Peta zona"), h("dd", { class: "v" }, zUtama ? zonaTeks : tahuZona ? "Di luar KRB" : "-"), h("dd", { class: "s" }, zSumber)),
              h("div", { class: "fact" }, h("dt", {}, "Jarak ke puncak"), h("dd", { class: "v" }, r.jarak_km != null ? fmtKm(r.jarak_km) : "-"), h("dd", { class: "s" }, "dihitung aplikasi, garis lurus")))),
          h("p", { class: "must" }, r.pesan_wajib),
          h("div", { class: "aksi no-print" },
            h("button", { class: "btn btn--primary", type: "button", onclick: (e) => simpanOffline(lat, lon, zonaTeks ? `${zonaTeks}${zUtama?.gunung ? " · " + zUtama.gunung : ""}` : (g ? `Dekat ${g.nama}` : "Titik saya"), g?.kode, e.currentTarget) }, ikon("download-simple"), "Simpan untuk offline"),
            h("p", { class: "calc" }, "Tersimpan hanya di HP ini. Bisa dibuka tanpa sinyal."),
            g ? h("div", { class: "btn-row" },
              tombolBacakan(g.kode),
              h("button", { class: "btn btn--secondary", type: "button", onclick: () => window.print() }, ikon("printer"), "Cetak"),
              h("a", { class: "btn btn--secondary", href: `/papan/${g.kode}?titik=${lat.toFixed(5)},${lon.toFixed(5)}`, target: "_blank" }, ikon("television-simple"), "Papan desa")) : null)),
        h("div", { class: "kartu-main" },
          g ? blokRekomendasi(g) : null,
          h("section", { class: "blk", id: "ungsi" }, h("h2", {}, "Kalau harus mengungsi"), blokUngsi(r, lat, lon, after)),
          h("section", { class: "blk" },
            h("h2", {}, "Gerakan tanah, gempa bumi, tsunami"),
            blokGeologi(lat, lon),
            r.volcano_advisory ? h("div", { class: "note" }, h("b", {}, "Lapisan pemodelan (bukan KRB): "), r.volcano_advisory.keterangan || "") : null),
          sumberFooter(g)))));
    after.forEach((f) => f());
    cariSuara();
    if (fokus === "ungsi") setTimeout(() => $("#ungsi")?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
  }

  // ---------- halaman: gunung ----------
  async function pageGunung(kode) {
    memuat();
    let d;
    try { d = await api(`/api/gunung/${encodeURIComponent(kode || "")}`); }
    catch (e) { return pesan(e.message); }
    const box = h("div", { class: "minimap", role: "img", "aria-label": `Peta Gunung ${d.nama}` });
    const pk = (d.peta_krb || []).find((p) => p.overlay);
    let ov = null;
    const tombolKrb = pk ? h("button", { class: "btn btn--primary", type: "button", onclick: (e) => {
      if (!ov) { ov = overlayKrb(box._map, pk); box._map.fitBounds(pk.overlay.bounds); e.currentTarget.textContent = "Sembunyikan peta KRB"; }
      else { ov.remove(); ov = null; box._map.setView([d.lat, d.lon], 10); e.currentTarget.replaceChildren(ikon("map-trifold"), "Tampilkan peta KRB & arah pengungsian"); }
    } }, ikon("compass"), "Tampilkan peta KRB & arah pengungsian") : null;

    tampil(h("div", { class: "wrap view" },
      h("div", { class: "crumb" }, h("a", { class: "link-back", href: "#/status" }, "← Status semua gunung")),
      h("div", { class: "kartu" },
        h("aside", { class: "kartu-side" },
          h("section", { class: "sum hero", "data-enter": "", "aria-labelledby": "sum-h" },
            pitaStatus(d, true),
            h("div", { class: "sum-body" },
              h("p", { class: "loc" }, [d.kabupaten, d.provinsi].filter(Boolean).join(", ")),
              h("h1", { id: "sum-h" }, `Gunung ${d.nama}`)),
            h("dl", { class: "facts" },
              h("div", { class: "fact" }, h("dt", {}, "Laporan terakhir"), h("dd", { class: "v" }, (d.tanggal_laporan || "-").slice(0, 10)), h("dd", { class: "s" }, d.noticenumber ? `no. ${d.noticenumber}` : "")),
              h("div", { class: "fact" }, h("dt", {}, "Tinggi"), h("dd", { class: "v" }, d.elevasi ? `${d.elevasi} m` : "-"), h("dd", { class: "s" }, "di atas permukaan laut")))),
          h("p", { class: "must" }, "Mau tahu info untuk tempat Anda? ", h("a", { href: "#/" }, "Pilih titik di peta"), " atau ",
            h("button", { class: "linkbtn", type: "button", onclick: () => lokasiSaya() }, "pakai lokasi saya"), "."),
          h("div", { class: "aksi no-print" },
            h("div", { class: "btn-row" }, tombolBacakan(d.kode), h("a", { class: "btn btn--secondary", href: `/papan/${d.kode}`, target: "_blank" }, ikon("television-simple"), "Papan desa"),
              h("a", { class: "btn btn--secondary", href: `#/desa/${d.kode}` }, ikon("megaphone"), "Naskah toa")))),
        h("div", { class: "kartu-main" },
          blokRekomendasi(d),
          h("section", { class: "blk" },
            h("h2", {}, "Peta gunung dan zona"),
            box,
            d.radius_km?.length ? h("p", { class: "calc" }, `Lingkaran ${d.radius_km.join(" km, ")} km digambar aplikasi dari teks rekomendasi. Ketentuan sektor tetap mengikuti kalimat asli.`) : null,
            pk ? h("div", { class: "btn-row" }, tombolKrb, infoBtn("Peta KRB resmi", provPeta(pk))) : null,
            (d.peta_krb || []).length ? null : h("p", { class: "calc" }, "Peta KRB gunung ini: ", h("a", { href: d.peta_krb_halaman, target: "_blank", rel: "noopener" }, "Daftar Peta KRB di MAGMA"))),
          d.vona ? h("section", { class: "blk" }, h("h2", {}, `VONA terbaru · kode warna ${d.vona.kode_warna}`),
            h("div", { class: "quote" }, d.vona.isi || ""), h("p", { class: "calc" }, `Terbit ${d.vona.terbit}. VONA adalah info abu vulkanik untuk penerbangan.`)) : null,
          d.siaran_pers?.length ? h("section", { class: "blk" }, h("h2", {}, "Siaran pers PVMBG"),
            h("ul", { class: "list-press" }, d.siaran_pers.map((p) => h("li", {}, h("a", { href: p.url, target: "_blank", rel: "noopener" }, p.judul), h("small", {}, (p.tanggal || "").slice(0, 10)))))) : null,
          sumberFooter(d)))));
    const m = buatPeta(box, [d.lat, d.lon], 10);
    markerGunung(m, d, false);
    gambarRadius(m, d);
    box._map = m;
    cariSuara();
  }

  // ---------- pasang sebagai aplikasi (PWA) ----------
  // Android/Windows/ChromeOS (Chrome, Edge): pakai dialog pasang bawaan browser. iPhone/iPad dan Safari Mac
  // tidak punya dialog itu, jadi tampilkan langkah manual. Tidak ada toko aplikasi; yang dipasang tetap web ini.
  let ajakPasang = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); ajakPasang = e; });
  window.addEventListener("appinstalled", () => { ajakPasang = null; window.siagakuToast?.("SiagaKu sudah terpasang. Buka dari ikon di layar utama."); });
  const sudahTerpasang = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  function bukaPasang() {
    if (ajakPasang) { const e = ajakPasang; ajakPasang = null; return e.prompt(); }
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const safariMac = !ios && /Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|Edg|Firefox/.test(ua);
    const langkah = ios ? [["Buka halaman ini di ", h("b", {}, "Safari"), "."], ["Ketuk tombol ", h("b", {}, "Bagikan"), " (kotak dengan panah ke atas)."],
      ["Pilih ", h("b", {}, "Tambah ke Layar Utama"), ", lalu ", h("b", {}, "Tambah"), "."]]
      : safariMac ? [["Di menu ", h("b", {}, "File"), ", pilih ", h("b", {}, "Tambahkan ke Dock"), "."]]
      : [["Buka menu browser (", h("b", {}, "⋮"), " atau ", h("b", {}, "…"), ")."],
        ["Pilih ", h("b", {}, "Instal aplikasi"), " atau ", h("b", {}, "Tambahkan ke layar utama"), ". Di Edge Windows: ", h("b", {}, "Aplikasi › Instal situs ini sebagai aplikasi"), "."]];
    openSheet(h("h3", {}, "Pasang SiagaKu"),
      h("ol", { class: "pasang-l" }, langkah.map((l) => h("li", {}, ...l))),
      h("p", { class: "calc" }, "Yang dipasang adalah web ini, bukan aplikasi dari toko. Halaman dan data yang pernah dibuka tetap bisa dilihat tanpa sinyal, dengan label waktu datanya."));
  }

  function lokasiSaya(fokus) {
    if (!navigator.geolocation) return pilihManual("Perangkat ini tidak mendukung lokasi.");
    navigator.geolocation.getCurrentPosition(
      (p) => { location.hash = `#/titik/${p.coords.latitude.toFixed(5)},${p.coords.longitude.toFixed(5)}${fokus ? "?f=" + fokus : ""}`; },
      () => pilihManual("Izin lokasi tidak diberikan."),
      { enableHighAccuracy: true, timeout: 10000 });
  }
  function pilihManual(alasan) {
    openSheet(h("h3", {}, "Pilih titik secara manual"), h("p", {}, `${alasan} Anda tetap bisa memilih titik di peta.`),
      h("a", { class: "btn btn--primary", href: "#/", onclick: closeSheet }, ikon("map-trifold"), "Pilih di peta"));
  }

  // ---------- halaman awal: peta berlapis + sidebar (pola Google My Maps) ----------
  function kotakCari() {
    const inp = h("input", { type: "search", id: "cari-gunung", maxlength: "60", placeholder: "mis. Semeru", autocomplete: "off" });
    const saran = h("ul", { class: "saran", hidden: true });
    const jml = h("span", { class: "cari-n", "aria-live": "polite" }, "");
    const hapus = h("button", { class: "cari-x", type: "button", hidden: true, "aria-label": "Hapus pencarian", onclick: () => { inp.value = ""; inp.dispatchEvent(new Event("input")); inp.focus(); } }, ikon("x"));
    inp.addEventListener("input", () => {
      const q = inp.value.trim().toLowerCase();
      const semua = q ? state.gunung.filter((g) => g.nama.toLowerCase().includes(q)) : [];
      const hs = semua.slice(0, 8);
      saran.replaceChildren(...(hs.length ? hs.map((g) => h("li", {}, h("a", { href: `#/gunung/${g.kode}` }, h("span", {}, g.nama), h("small", { class: "muted" }, g.status))))
        // Keadaan kosong: sebut apa yang dicari dan beri contoh nama yang ada di data.
        : q ? [h("li", { class: "saran-kosong" }, h("b", {}, `Tidak ada gunung bernama "${inp.value.trim()}".`),
          h("span", {}, `Coba nama lain, mis. ${state.gunung.filter((g) => g.level >= 3).map((g) => g.nama).slice(0, 2).join(" atau ") || "Semeru"}.`))] : []));
      saran.hidden = !q;
      hapus.hidden = !q;
      jml.textContent = q ? `${semua.length} cocok` : "";
    });
    inp.addEventListener("keydown", (e) => { if (e.key === "Escape" && inp.value) { e.stopPropagation(); hapus.click(); } });
    return h("form", { class: "search", role: "search", onsubmit: (e) => { e.preventDefault(); const x = saran.querySelector("a"); if (x) location.hash = x.getAttribute("href"); } },
      h("label", { class: "field-l", for: "cari-gunung" }, "Cari gunung", jml),
      h("div", { class: "cari-box" }, h("span", { class: "cari-ik", "aria-hidden": "true" }, ikon("magnifying-glass")), inp, hapus), saran);
  }
  function formKoordinat() {
    return h("form", { class: "coord", hidden: true, onsubmit: (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const lat = parseFloat(String(f.get("lat")).replace(",", ".")), lon = parseFloat(String(f.get("lon")).replace(",", "."));
      location.hash = `#/titik/${lat},${lon}`;
    } },
      h("div", { class: "coord-f" }, h("label", { class: "field-l", for: "k-lat" }, "Lintang"), h("input", { id: "k-lat", name: "lat", inputmode: "decimal", placeholder: "-8.205", required: true })),
      h("div", { class: "coord-f" }, h("label", { class: "field-l", for: "k-lon" }, "Bujur"), h("input", { id: "k-lon", name: "lon", inputmode: "decimal", placeholder: "113.035", required: true })),
      h("button", { class: "btn btn--secondary", type: "submit" }, "Cek titik"));
  }

  // Lapisan WMS publik PVMBG (workspace pmbgi), lewat proxy + cache backend
  const WMS_PROV = { sumber: "Layanan peta WMS publik PVMBG (workspace pmbgi)", penerbit: "MAGMA Indonesia, PVMBG",
    metode: "gambar tile asli dari server PVMBG, disimpan di server SiagaKu paling lama 24 jam; tidak diubah", diambil: "per tile, saat dibuka" };
  // Legenda KRB: warna diambil dari legenda resmi server PVMBG, label dari atribut data (tingkat KRB + jenis bahaya)
  const KRB_LEG = [
    ["0703", "KRB III", "aliran awan panas, lava, lahar", "#FF8497", false],
    ["0702", "KRB II", "aliran awan panas, lava, lahar", "#FFCDDE", false],
    ["0701", "KRB I", "aliran lahar", "#FFFF66", false],
    ["0603", "KRB III", "lontaran batu pijar, hujan abu", "#FF7086", true],
    ["0602", "KRB II", "lontaran batu pijar, hujan abu", "#FF9BBE", true],
    ["0601", "KRB I", "hujan abu, lontaran batu pijar", "#FFE600", true],
  ];
  const KRB_JENIS = Object.fromEntries(KRB_LEG.map(([k, , j]) => [k, j]));
  function legendaKrb() {
    return h("ul", { class: "krb-leg" }, KRB_LEG.map(([, t, j, c, garis]) => h("li", {},
      h("i", { style: garis ? `border:2px dashed ${c}` : `background:${c}` }), h("b", {}, t), ` · ${j}`)),
      h("li", { class: "calc" }, "Isi = bahaya aliran · garis putus = bahaya lontaran & abu. Ketuk titik di peta untuk keterangan resminya."));
  }
  function lapisanWms(m) {
    const daftar = [
      ["krb", "Zona KRB gunung api 2023", "semua gunung · resmi PVMBG", true],
      ["rekomendasi", "Zona rekomendasi gunung api", "resmi PVMBG", false],
      ["prakiraan", `Prakiraan gerakan tanah ${["", "Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"][new Date().getMonth() + 1]}`, "prakiraan bulanan resmi PVMBG", false],
      ["gerakan-tanah", "Kerentanan gerakan tanah", "resmi PVMBG", false],
      ["gempa", "Rawan bencana gempa bumi", "resmi PVMBG", false],
      ["tsunami", "Rawan bencana tsunami", "resmi PVMBG", false],
    ];
    return daftar.map(([id, judul, ket, on]) => {
      const lyr = L.tileLayer(`/api/wms/${id}/{z}/{x}/{y}.png`, { minZoom: 5, maxZoom: 18, maxNativeZoom: 15, opacity: 0.7,
        attribution: "Lapisan: MAGMA Indonesia, PVMBG (tile disimpan ≤24 jam)" });
      const img = h("img", { src: `/api/wms/${id}/legenda.png`, alt: `Legenda ${judul}`, class: "wms-leg", loading: "lazy" });
      const leg = h("div", { hidden: !on }, id === "krb" ? legendaKrb()
        : id === "rekomendasi" ? h("small", {}, "Area berwarna = zona rekomendasi resmi. Isi rekomendasinya dibaca di halaman gunung.") : img);
      const cb = h("input", { type: "checkbox", checked: on, onchange: () => { cb.checked ? lyr.addTo(m) : lyr.remove(); leg.hidden = !cb.checked; } });
      if (on) lyr.addTo(m);
      const baris = h("div", { class: "layer" }, h("label", {}, cb, h("span", {}, h("b", {}, judul), h("small", {}, ket), leg)),
        infoBtn(judul, WMS_PROV, "Kode warna mengikuti legenda resmi dari server PVMBG. Arti tiap kode belum kami terjemahkan; lihat legenda dan dokumentasi PVMBG."));
      return SW_WMS[id] ? pasangSwatch(baris, swatch("poly", SW_WMS[id], 0.7)) : baris;
    });
  }

  async function pagePeta() {
    const el = h("div", { id: "bigmap", "aria-label": "Peta gunung api berlapis. Ketuk peta untuk memilih titik." });
    const side = h("aside", { class: "side", "aria-label": "Info dan lapisan peta" });
    tampil(h("div", { class: "view-map" }, el, side,
      h("div", { class: "map-hint" }, "Ketuk peta untuk cek titik mana saja")));
    const m = buatPeta(el, [-2.2, 117.5], 5);
    m.scrollWheelZoom.enable();
    // Padding fitBounds mengikuti tata letak rail: >= 1024px rail di kiri selebar --rail-w; di bawahnya rail jadi sheet di bawah peta.
    const railKiri = () => matchMedia("(min-width: 1024px)").matches;
    const lebar = () => (railKiri() ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--rail-w")) || 340 : 0);
    const bawah = () => (railKiri() ? 0 : side.offsetHeight && !side.classList.contains("open") ? side.offsetHeight : 220);
    m.fitBounds([[-10.5, 95], [5.5, 141]], { paddingTopLeft: [lebar(), 0], paddingBottomRight: [0, bawah()] });
    const cekZoom = () => el.classList.toggle("jauh", m.getZoom() < 10);
    m.on("zoomend", cekZoom); cekZoom();

    const L_gunung = L.layerGroup(), L_radius = L.layerGroup(), L_krb = L.layerGroup(), L_simbol = L.layerGroup();
    state.gunung.filter((g) => g.lat != null).forEach((g) => markerGunung(m, g).removeFrom(m).addTo(L_gunung));
    L_gunung.addTo(m);

    const atas = state.gunung.filter((g) => g.level >= 3).sort((a, b) => b.level - a.level || a.nama.localeCompare(b.nama));
    const lv2 = state.gunung.filter((g) => g.level === 2).length;
    const adaStatus = state.gunung.some((g) => g.level != null);
    const fk = formKoordinat();
    const lapisanBox = h("div", {}, h("p", { class: "calc" }, "Memuat lapisan…"));
    // Header seksi: nomor urut (dihitung saat render), judul, dan hitungan dari isi seksi itu sendiri.
    let noSec = 0;
    const sec = (judul, hitung, ...isi) => {
      const n = String(++noSec).padStart(2, "0");
      return h("section", { class: "side-sec", "aria-labelledby": `sec-${n}` },
        h("header", { class: "sec-h" }, h("span", { class: "sec-no", "aria-hidden": "true" }, n), h("h2", { id: `sec-${n}` }, judul),
          hitung ? h("span", { class: "sec-c" }, hitung) : null), ...isi);
    };
    const NAMA_LV = ["", "Normal", "Waspada", "Siaga", "Awas"], ROM = ["", "I", "II", "III", "IV"];
    const tertinggi = Math.max(0, ...state.gunung.map((g) => g.level || 0));
    const nTertinggi = state.gunung.filter((g) => g.level === tertinggi).length;
    const hitungAktif = h("span", {}, "");
    const menuSaya = h("nav", { class: "side-menu" },
      h("button", { type: "button", onclick: () => lokasiSaya("ungsi") }, ikon("compass"), "Kalau harus mengungsi, ke mana?"),
      h("a", { href: "#/status" }, ikon("mountains"), "Status gunung hari ini"),
      h("a", { href: "#/kabar" }, ikon("chat-circle-text"), "Ada kabar beredar, benar nggak?"),
      h("a", { href: "#/desa" }, ikon("megaphone"), "Saya perangkat desa / takmir"),
      sudahTerpasang() ? null : h("button", { type: "button", onclick: bukaPasang }, ikon("download-simple"), "Pasang di HP / laptop (bisa tanpa sinyal)"));
    const tglSide = h("button", { class: "side-grip", type: "button", "aria-expanded": "false", onclick: () => {
      const o = side.classList.toggle("open"); tglSide.setAttribute("aria-expanded", String(o)); tglSide.replaceChildren(ikon(o ? "caret-down" : "caret-up"), o ? "Tutup" : "Status, lapisan & menu");
    } }, ikon("caret-up"), "Status, lapisan & menu");

    side.replaceChildren(
      // Pita instrumen: tiga angka dari data MAGMA yang sudah dimuat (tanpa angka karangan).
      h("div", { class: "rail-pita", role: "group", "aria-label": "Ringkasan hari ini" },
        h("div", { class: "rp" }, h("b", { class: "rp-v" }, String(state.gunung.length)), h("span", { class: "rp-k" }, "gunung dipantau")),
        h("div", { class: "rp" }, h("b", { class: "rp-v" }, tertinggi ? [h("i", { class: `dot l${tertinggi}`, "aria-hidden": "true" }), ROM[tertinggi]] : "-"),
          h("span", { class: "rp-k" }, tertinggi ? `tertinggi · ${nTertinggi} ${NAMA_LV[tertinggi]}` : "status belum ada")),
        h("div", { class: "rp" }, h("b", { class: "rp-v rp-t" }, jamWib(state.badge?.waktu).split(" ").slice(2).join(" ") || "-"),
          h("span", { class: "rp-k" }, state.badge?.waktu ? `data ${jamWib(state.badge.waktu).split(" ").slice(0, 2).join(" ")}` : "waktu data belum ada"))),
      h("div", { class: "side-top hero", "data-enter": "" },
        h("h1", {}, "Cek bahaya gunung api di tempat Anda"),
        h("p", {}, "Zona rawan, status gunung, dan arahan resmi PVMBG untuk satu titik."),
        h("button", { class: "btn btn--primary side-cta", type: "button", onclick: () => lokasiSaya() }, ikon("map-pin"), "Cek lokasi saya"),
        h("p", { class: "side-or" }, "atau ketuk titik di peta · ", h("button", { class: "linkbtn", type: "button", onclick: () => { fk.hidden = !fk.hidden; } }, "masukkan koordinat")),
        fk, tglSide),
      h("div", { class: "side-more" },
        sec("Saya mau…", `${menuSaya.children.length} pilihan`, menuSaya),
        sec("Status gunung api hari ini", !adaStatus ? "belum ada data" : atas.length ? [4, 3].map((l) => [l, atas.filter((g) => g.level === l).length]).filter(([, n]) => n).map(([l, n]) => `${n} ${NAMA_LV[l]}`).join(" · ") : "0 Siaga/Awas",
          h("div", { class: "st-badge" }, badgeEl(state.badge)),
          // Baris status: bar kiri + chip (titik + angka romawi + nama level), jadi level tidak dibaca dari warna saja.
          !adaStatus ? null : atas.length ? h("ul", { class: "st-list" }, atas.map((g) => h("li", {}, h("a", { class: `st-row l${g.level}`, href: `#/gunung/${g.kode}` },
            h("span", { class: "st-n" }, g.nama),
            h("span", { class: "st-lv" }, h("i", { class: `dot l${g.level}`, "aria-hidden": "true" }), `${ROM[g.level]} · ${NAMA_LV[g.level]}`)))))
            : h("p", { class: "muted" }, "Tidak ada gunung api Level III atau IV hari ini."),
          adaStatus ? h("p", { class: "side-small" }, `${lv2} gunung Level II (Waspada). `, h("a", { href: "#/status" }, "Lihat semua status")) : null,
          kotakCari()),
        titikTersimpan().length ? sec("Tersimpan di HP ini", `${titikTersimpan().length} titik`, h("nav", { class: "side-menu" }, titikTersimpan().map((t) =>
          h("a", { href: `#/titik/${t.lat},${t.lon}` }, ikon("download-simple"), `${t.judul}`, h("small", { class: "muted", style: "margin-left:auto;font-weight:400" }, fmtWaktu(t.waktu)))))) : null,
        sec("Kenali bahaya gunung api", `${Object.keys(BAHAYA).length} jenis`, h("div", { class: "bahaya-grid kecil" }, Object.keys(BAHAYA).map(kartuBahaya))),
        sec("Lapisan peta", hitungAktif, h("p", { class: "calc", style: "margin:0 0 4px" }, "Hanya data resmi. Ketuk i untuk melihat sumbernya."), lapisanBox),
        // Kaki rail: atribusi wajib (Ket. Teknis 8.1) + jam data + cara membaca level dari glosarium MAGMA.
        h("div", { class: "side-foot" },
          h("p", {}, "Sumber: MAGMA Indonesia, PVMBG · Badan Geologi", state.badge?.waktu ? ` · data ${jamWib(state.badge.waktu)}` : "", ". ", infoBtn("Data status dan rekomendasi", MAGMA_PROV)),
          h("p", {}, h("b", {}, "Bukan kanal peringatan resmi."), " Ikuti arahan BPBD setempat."),
          h("button", { class: "linkbtn", type: "button", onclick: bukaCaraLevel }, "Cara membaca level"))));
    // Hitungan "N lapisan aktif" mengikuti checkbox yang benar-benar tercentang.
    const segarkanAktif = () => { const n = lapisanBox.querySelectorAll(".layer input[type=checkbox]:checked").length; hitungAktif.textContent = `${n} lapisan aktif`; };
    lapisanBox.addEventListener("change", segarkanAktif);
    // Esc menutup sheet di layar < 1024px (tombol pembuka yang sama).
    const escSheet = (e) => { if (!side.isConnected) return document.removeEventListener("keydown", escSheet); if (e.key === "Escape" && side.classList.contains("open") && document.getElementById("sheet")?.hidden !== false) { tglSide.click(); tglSide.focus(); } };
    document.addEventListener("keydown", escSheet);

    m.on("click", (e) => {
      const { lat, lng } = e.latlng;
      L.popup().setLatLng(e.latlng).setContent(h("div", { class: "pop" }, h("b", {}, `${lat.toFixed(4)}, ${lng.toFixed(4)}`), h("br"),
        h("a", { class: "btn btn--primary", href: `#/titik/${lat.toFixed(5)},${lng.toFixed(5)}` }, "Cek info titik ini →"))).openOn(m);
    });

    const [radius, peta, simbol] = await Promise.all([api("/api/lapisan/radius"), api("/api/peta-krb"), api("/api/lapisan/pengungsian")]).catch(() => [[], [], { features: [] }]);
    if (!el.isConnected) return;
    radius.forEach((d) => gambarRadius(L_radius, d));
    peta.forEach((p) => L.svgOverlay(svgCrop(p.url_gambar, p.ukuran_px, p.overlay.crop_px), p.overlay.bounds, { opacity: 0.8, interactive: false }).addTo(L_krb));
    simbol.features.forEach((f) => markerSimbol(m, f, { layer: L_simbol }));
    const pk = peta[0];
    const fokusSmr = () => pk && m.fitBounds(pk.overlay.bounds, { paddingTopLeft: [lebar(), 0], paddingBottomRight: [0, bawah()] });
    const fokus = new URLSearchParams(location.hash.split("?")[1] || "").get("fokus") === "smr";
    const item = (judul, ket, layer, on, prov, aksi) => {
      const cb = h("input", { type: "checkbox", checked: on, onchange: () => { cb.checked ? layer.addTo(m) : layer.remove(); if (cb.checked && aksi) aksi(); } });
      if (on) layer.addTo(m);
      return h("div", { class: "layer" }, h("label", {}, cb, h("span", {}, h("b", {}, judul), h("small", {}, ket))), prov);
    };
    // Gambar peta KRB dan simbol pengungsian baru ada untuk gunung yang petanya sudah didigitasi tim; namanya ditulis di judul
    // supaya warga tidak mengira gunung lain tidak punya jalur pengungsian (poligon KRB semua gunung tetap dari WMS PVMBG).
    const baruUntuk = peta.length ? ` · baru ${peta.map((p) => namaPeta(p).split(" ")[0]).join(" & ")}` : "";
    const krbItem = item(`Peta KRB resmi (gambar)${baruUntuk}`, peta.length ? peta.map((p) => `${namaPeta(p)} (${p.tahun})`).join(" · ") : "belum ada", L_krb, fokus, pk ? infoBtn("Peta KRB resmi", provPeta(pk)) : null);
    const swGunung = h("span", { class: "sw sw-point", "aria-hidden": "true" }, [1, 2, 3, 4].map((l) => h("i", { class: `dot l${l}` })));
    const swSimbol = h("span", { class: "sw sw-img", "aria-hidden": "true" }); swSimbol.innerHTML = svgSimbol("lokasi", null);
    const [wKrb, wRek, wPrak, wGt, wGempa, wTsu] = lapisanWms(m);
    // Tiga klaster; jumlah aktif per grup ikut checkbox. Grup ketiga tertutup awal supaya seksi tidak memanjang 3 layar.
    const grup = (judul, buka, ...baris) => {
      const c = h("span", { class: "grp-c" }, "");
      const d = h("details", { class: "lgrp", open: buka }, h("summary", {}, h("span", {}, judul), c), ...baris);
      const hitung = () => { const cb = d.querySelectorAll(".layer input[type=checkbox]"); c.textContent = `${[...cb].filter((x) => x.checked).length}/${cb.length} aktif`; };
      d.addEventListener("change", hitung); queueMicrotask(hitung);
      return d;
    };
    lapisanBox.replaceChildren(
      grup("Gunung api", true,
      pasangSwatch(h("div", { class: "layer" }, h("label", {}, h("input", { type: "checkbox", checked: true, onchange: (e) => { e.target.checked ? L_gunung.addTo(m) : L_gunung.remove(); } }),
        h("span", {}, h("b", {}, "Gunung api & status hari ini"), h("small", { class: "legend-mini" }, [1, 2, 3, 4].map((l) => h("span", {}, h("i", { class: `dot l${l}` }), ["", "Normal", "Waspada", "Siaga", "Awas"][l]))))),
        infoBtn("Status gunung api", MAGMA_PROV)), swGunung),
      pasangSwatch(item("Radius dari rekomendasi", `${radius.length} gunung · digambar aplikasi dari teks rekomendasi`, L_radius, false,
        infoBtn("Radius dari rekomendasi", { ...MAGMA_PROV, metode: "angka 'radius N km' diambil dari teks rekomendasi resmi; ketentuan sektor tidak digambar, baca kalimat aslinya" })), swatch("line", ["#B5441B"])),
      wRek),
      grup("Zona KRB & pengungsian", true,
      wKrb,
      pasangSwatch(krbItem, h("span", { class: "sw sw-img", "aria-hidden": "true" }, ikon("map-trifold"))),
      pasangSwatch(item(`Simbol pengungsian${baruUntuk}`, `${simbol.features.length} simbol dari peta KRB ${peta.map((p) => namaPeta(p).split(" ")[0]).join(" dan ")} · belum diperiksa tim`, L_simbol, true,
        simbol.features[0] ? infoBtn("Simbol pengungsian", simbol.features[0].properties.provenance, "Hasil digitasi otomatis dari peta resmi, lalu dicek visual. Belum diperiksa dua anggota tim.") : null), swSimbol),
      h("div", { class: "simbol-leg" }, [["lokasi", "Lokasi Pengungsian"], ["arah", "Arah Pengungsian"], ["arah_bersyarat", "Arah bersyarat (Jembatan Gladak Perak)"], ["puskesmas", "Puskesmas"], ["pos", "Pos Pengamatan"]]
        .map(([j, t]) => { const i = h("i", {}); i.innerHTML = svgSimbol(j, j.startsWith("arah") ? 90 : null); return h("span", {}, i, t); })),
      ...peta.map((p) => h("button", { class: "btn btn--secondary", type: "button", onclick: () => { side.classList.remove("open"); if (!m.hasLayer(L_krb)) { L_krb.addTo(m); krbItem.querySelector("input").checked = true; } m.fitBounds(p.overlay.bounds, { paddingTopLeft: [lebar(), 0], paddingBottomRight: [0, bawah()] }); }, style: "margin-top:8px;width:100%" }, ikon("compass"), `Lihat peta KRB ${namaPeta(p)}`))),
      grup("Bahaya geologi lain", false, wPrak, wGt, wGempa, wTsu));
    segarkanAktif();
    // Tombol "Lihat peta KRB" mencentang checkbox lewat kode (tanpa event change): hitungan disegarkan setelah klik apa pun.
    lapisanBox.addEventListener("click", () => setTimeout(() => { segarkanAktif(); lapisanBox.querySelectorAll("details.lgrp").forEach((d) => d.dispatchEvent(new Event("change"))); }, 0));
    if (fokus) fokusSmr();
  }

  // ---------- halaman: status ----------
  function pageStatus() {
    const adaStatus = state.gunung.some((g) => g.level != null);
    const kepala = h("header", { class: "page-head hero", "data-enter": "" },
      h("h1", { class: "page-h" }, "Status gunung api hari ini"),
      h("p", { class: "page-lead" }, "Status resmi dari MAGMA Indonesia, PVMBG. Ketuk sebuah gunung untuk membaca rekomendasinya. ", badgeEl(state.badge)));
    const wrap = h("div", { class: "wrap view" }, kepala);
    if (!adaStatus) {
      wrap.append(h("p", { class: "warn" }, "Status gunung belum bisa diambil dari MAGMA saat ini. ", h("a", { href: "https://magma.esdm.go.id", target: "_blank", rel: "noopener" }, "Buka magma.esdm.go.id")), sumberFooter(null));
      return tampil(wrap);
    }
    const jumlah = (l) => state.gunung.filter((x) => x.level === l).length;
    // momen counter-rolls (Taste Skill): angka asli dari data MAGMA, berputar sekali lalu diam
    wrap.append(h("div", { class: "stats", "data-moment": "counter-rolls" },
      [4, 3, 2, 1].map((l) => h("div", { class: `stat st${l}` }, h("p", { class: "t-stat" }, String(jumlah(l))), h("p", { class: "t-small" }, `gunung ${["", "Normal", "Waspada", "Siaga", "Awas"][l]} (Level ${["", "I", "II", "III", "IV"][l]})`)))));
    for (const l of [4, 3, 2]) {
      const g = state.gunung.filter((x) => x.level === l).sort((a, b) => a.nama.localeCompare(b.nama));
      const sec = h("section", { class: "grp-sec", "aria-labelledby": `grp-${l}` },
        h("h2", { class: "grp", id: `grp-${l}` }, h("span", { class: `dot l${l}`, "aria-hidden": "true" }), LEVEL_NAMA[l], h("span", { class: "muted" }, `${g.length} gunung`)));
      if (!g.length) sec.append(h("p", { class: "muted" }, "Tidak ada gunung pada level ini."));
      else sec.append(h("ul", { class: "rows-st" }, g.map((x) => h("li", {}, h("a", { class: "row-item", href: `#/gunung/${x.kode}` },
        h("span", { class: "row-n" }, x.nama), h("span", { class: "row-p" }, [x.kabupaten, x.provinsi].filter(Boolean).join(", ")),
        h("span", { class: "row-s" }, x.sejak ? `sejak ${x.sejak}` : ""))))));
      wrap.append(sec);
    }
    wrap.append(h("p", { class: "muted" }, `${jumlah(1)} gunung lain berstatus Level I (Normal).`), sumberFooter(null));
    tampil(wrap);
  }

  function pilihGunung(onPilih, terpilih) {
    const sel = h("select", { class: "pick", id: "pilih-gunung" }, h("option", { value: "" }, "Pilih gunung…"),
      [...state.gunung].sort((a, b) => (b.level || 0) - (a.level || 0) || a.nama.localeCompare(b.nama))
        .map((g) => h("option", { value: g.kode, selected: g.kode === terpilih }, `${g.nama} · ${g.status}`)));
    sel.addEventListener("change", () => sel.value && onPilih(sel.value));
    return sel;
  }

  // ---------- halaman: kabar ----------
  function pageKabar(kode) {
    const body = h("div", {});
    tampil(h("div", { class: "wrap view" },
      h("header", { class: "page-head hero", "data-enter": "" }, h("h1", { class: "page-h" }, "Cek kabar gunung api dengan info resmi"),
        h("p", { class: "page-lead" }, "Pilih gunung yang dibicarakan. Kami tampilkan info resmi terbaru berdampingan, supaya Anda bisa membandingkan sendiri.")),
      h("label", { class: "field-l", for: "pilih-gunung" }, "Gunung yang dibicarakan"),
      pilihGunung((k) => { location.hash = `#/kabar/${k}`; }, kode), body));
    if (!kode) return;
    body.replaceChildren(h("p", { class: "empty" }, "Memuat…"));
    api(`/api/gunung/${encodeURIComponent(kode)}`).then((d) => body.replaceChildren(
      h("div", { class: "two" },
        h("section", { class: "blk" },
          h("h2", {}, `Status resmi Gunung ${d.nama}`), lv(d.level, d.status),
          h("p", { class: "calc" }, d.sejak ? `berlaku sejak ${d.sejak}` : ""),
          h("p", { class: "qlabel" }, "Rekomendasi PVMBG (dikutip utuh)"), h("div", { class: "quote" }, d.rekomendasi ? `"${d.rekomendasi.trim()}"` : "Belum tersedia.")),
        h("section", { class: "blk" }, h("h2", {}, "Siaran pers & klarifikasi PVMBG terbaru"),
          d.siaran_pers.length ? h("ul", { class: "list-press" }, d.siaran_pers.map((p) => h("li", {}, h("a", { href: p.url, target: "_blank", rel: "noopener" }, p.judul), h("small", {}, (p.tanggal || "").slice(0, 10)))))
            : h("p", { class: "muted" }, "Tidak ada siaran pers terkait gunung ini di data terbaru."),
          d.vona ? h("div", { style: "margin-top:12px" }, h("p", { class: "qlabel" }, `VONA terbaru (${d.vona.kode_warna})`), h("div", { class: "quote" }, d.vona.isi || "")) : null)),
      h("div", { class: "note" }, "Kami tidak menilai benar atau salahnya sebuah pesan. Bandingkan kabar yang Anda terima dengan info resmi di atas. Jika ragu, ikuti arahan BPBD setempat."),
      sumberFooter(d))).catch((e) => body.replaceChildren(h("div", { class: "warn" }, e.message)));
  }

  // ---------- halaman: desa ----------
  function pageDesa(kode) {
    const body = h("div", {});
    tampil(h("div", { class: "wrap view" },
      h("header", { class: "page-head hero", "data-enter": "" }, h("h1", { class: "page-h" }, "Papan dan naskah toa untuk desa"),
        h("p", { class: "page-lead" }, "Untuk perangkat desa dan takmir. Pasang papan di TV balai desa, atau bacakan naskah pengumuman yang memuat rekomendasi PVMBG apa adanya.")),
      h("label", { class: "field-l", for: "pilih-gunung" }, "Pilih gunung"),
      pilihGunung((k) => { location.hash = `#/desa/${k}`; }, kode), body));
    if (!kode) return;
    body.replaceChildren(h("p", { class: "empty" }, "Memuat…"));
    api(`/api/naskah/${encodeURIComponent(kode)}`).then((n) => {
      const linkPapan = h("a", { class: "btn btn--primary", href: `/papan/${kode}`, target: "_blank" }, ikon("television-simple"), "Buka papan");
      const ketTitik = h("span", { class: "calc" }, "Belum ada titik desa.");
      body.replaceChildren(
        h("section", { class: "blk" }, h("h2", {}, "Papan Siaga Desa"),
          h("p", { style: "margin-top:0" }, "Buka di TV pintar, laptop, atau HP yang tersambung ke monitor. Papan memperbarui data sendiri tiap 5 menit dan tetap tampil saat internet putus (dengan tanda data lama)."),
          h("p", {}, "Tambahkan titik balai desa agar papan juga menampilkan peta arah pengungsian (jika tersedia). ",
            h("button", { class: "linkbtn", type: "button", onclick: () => navigator.geolocation?.getCurrentPosition((p) => {
              const titik = `${p.coords.latitude.toFixed(5)},${p.coords.longitude.toFixed(5)}`;
              linkPapan.href = `/papan/${kode}?titik=${titik}`; ketTitik.textContent = `Titik desa: ${titik}`;
            }) }, "Pakai lokasi saya sekarang"), " ", ketTitik),
          h("div", { class: "btn-row" }, linkPapan)),
        h("section", { class: "blk" }, h("h2", {}, "Naskah pengumuman (toa)"),
          h("p", { class: "muted", style: "margin-top:0" }, "Rekomendasi dibacakan utuh dan diulang. Hanya kalimat pembuka dan penutup yang tetap dari kami. Jangan dipotong atau diringkas."),
          h("div", { class: "naskah" }, n.teks),
          h("div", { class: "btn-row", style: "margin-top:12px" }, tombolBacakan(kode),
            h("button", { class: "btn btn--secondary", type: "button", onclick: (e) => { const b = e.currentTarget; navigator.clipboard?.writeText(n.teks).then(() => { b.replaceChildren(ikon("check"), "Tersalin"); window.siagakuToast?.("Naskah disalin ke papan klip"); setTimeout(() => { b.replaceChildren(ikon("copy"), "Salin"); }, 2400); }); } }, ikon("copy"), "Salin"),
            h("button", { class: "btn btn--secondary", type: "button", onclick: () => window.print() }, ikon("printer"), "Cetak"))),
        h("p", { class: "calc" }, "Ini bukan sirine atau peringatan resmi. Gunakan bersama arahan pemerintah desa dan BPBD."),
        sumberFooter({ badge: n.badge }));
      cariSuara();
    }).catch((e) => body.replaceChildren(h("div", { class: "warn" }, e.message)));
  }

  // ---------- router ----------
  function route() {
    state.maps.forEach((m) => m.remove());
    state.maps = [];
    closeSheet();
    const [path, qs] = (location.hash.slice(1) || "/").split("?");
    const q = new URLSearchParams(qs || "");
    const seg = path.split("/").filter(Boolean);
    const nav = { undefined: "#/", peta: "#/", status: "#/status", gunung: "#/status", desa: "#/desa", kabar: "#/kabar" }[seg[0]];
    document.querySelectorAll(".nav__link").forEach((a) => { if (a.getAttribute("href") === nav) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    $(".foot").hidden = !seg[0] || seg[0] === "peta";
    window.scrollTo(0, 0);
    if (!seg[0] && q.get("cek") === "1") {  // pintasan "Cek lokasi saya" dari ikon aplikasi
      history.replaceState(null, "", "#/");
      setTimeout(() => lokasiSaya(), 0);
    }
    switch (seg[0]) {
      case "peta": return pagePeta();
      case "status": return pageStatus();
      case "gunung": return pageGunung(seg[1]);
      case "kabar": return pageKabar(seg[1]);
      case "desa": return pageDesa(seg[1]);
      case "titik": {
        const [la, lo] = (seg[1] || "").split(",").map(Number);
        return pageTitik(la, lo, q.get("f"));
      }
      default: return pagePeta();
    }
  }

  async function init() {
    try {
      const [meta, g, glos] = await Promise.all([api("/api/meta"), api("/api/gunung"), api("/api/glosarium")]);
      state.meta = meta; state.gunung = g.data; state.glos = glos; state.badge = g.badge;
      $("#foot-badge").replaceWith(Object.assign(badgeEl(g.badge), { id: "foot-badge" }));
    } catch (e) {
      document.body.prepend(h("div", { class: "warn", role: "status" }, h("b", {}, "Status gunung belum bisa dimuat. "), e.message, " Buka lagi saat ada sinyal; setelah itu data tersimpan di HP ini."));
    }
    window.addEventListener("hashchange", route);
    document.querySelector("[data-lokasi]")?.addEventListener("click", () => lokasiSaya());
    route();
  }
  init();
})();
