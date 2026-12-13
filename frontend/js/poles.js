/* SiagaKu — lapisan poles: kemunculan konten, umpan balik, toast, bayangan topbar.
   Berkas ini hanya menambah perilaku. Tanpa berkas ini tampilan tetap utuh dan terbaca. */
(() => {
  "use strict";
  const TANPA_GERAK = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!TANPA_GERAK) document.documentElement.classList.add("js-gerak");

  // ---------- toast (umpan balik singkat) ----------
  let toastEl = null, toastTimer = null;
  function toast(teks) {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.className = "toast";
      toastEl.setAttribute("role", "status");
      toastEl.setAttribute("aria-live", "polite");
      document.body.append(toastEl);
    }
    toastEl.textContent = teks;
    requestAnimationFrame(() => toastEl.classList.add("buka"));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("buka"), 2400);
  }
  window.siagakuToast = toast;

  // ---------- topbar: bayangan saat menggulir ----------
  const topbar = document.querySelector(".topbar");
  if (topbar) {
    const cek = () => topbar.classList.toggle("lekat", window.scrollY > 4);
    cek();
    window.addEventListener("scroll", cek, { passive: true });
  }

  // ---------- lembar (sheet): kelas .buka dipasang mengikuti atribut hidden ----------
  const sheet = document.querySelector("#sheet");
  if (sheet) {
    const pantau = () => {
      if (sheet.hidden) sheet.classList.remove("buka");
      else requestAnimationFrame(() => sheet.classList.add("buka"));
    };
    new MutationObserver(pantau).observe(sheet, { attributes: true, attributeFilter: ["hidden"] });
  }

  if (TANPA_GERAK) return;

  // ---------- kemunculan konten: sekali jalan, bertahap per batch ----------
  const SEL = ".sum, .blk, .row-item, .vchip, .mau, .crumb, .must, .grp, .today-card, .prakiraan, .geo-list2 > li, .side-top, .side-sec, .side-foot, .empty";
  const io = "IntersectionObserver" in window ? new IntersectionObserver((entries, obs) => {
    entries.filter((e) => e.isIntersecting)
      .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
      .forEach((e, i) => {
        e.target.style.setProperty("--d", `${Math.min(i, 7) * 42}ms`);
        e.target.classList.add("muncul");
        obs.unobserve(e.target);
      });
  }, { rootMargin: "0px 0px -6% 0px", threshold: 0.01 }) : null;

  function daftarkan(el) {
    if (!el.matches || !el.matches(SEL) || el.classList.contains("naik") || el.closest(".leaflet-container")) return;
    el.classList.add("naik");
    if (io) io.observe(el); else el.classList.add("muncul");
  }
  function hiasi(akar) {
    daftarkan(akar);
    if (akar.querySelectorAll) akar.querySelectorAll(SEL).forEach(daftarkan);
  }

  // elemen yang sudah ada saat berkas ini dimuat
  const app = document.querySelector("#app");
  if (app) hiasi(app);

  // elemen yang muncul setelah render/rute berikutnya
  const mo = new MutationObserver((daftar) => {
    for (const m of daftar) for (const n of m.addedNodes) if (n.nodeType === 1) hiasi(n);
  });
  if (app) mo.observe(app, { childList: true, subtree: true });
})();
