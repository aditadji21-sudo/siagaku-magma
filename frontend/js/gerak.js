/* SiagaKu: jembatan ke lapisan gerak Taste Skill (kit/motion/motion.js dan kit/moments).
   motion.js memberi hover, tekan, garis bawah, dan entrance kartu pertama sekali per kunjungan.
   Halaman ini SPA, jadi setelah tiap render app.js memanggil siagakuGerak.refresh(akar). */
import motion from "/kit/motion/motion.js";
import { mount } from "/kit/moments/moments.js";

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// toast: umpan balik singkat (simpan offline, salin naskah)
let toastEl = null, toastTimer = null;
function toast(teks) {
  if (!toastEl) {
    toastEl = document.createElement("div");
    toastEl.className = "toast";
    toastEl.setAttribute("role", "status");
    document.body.append(toastEl);
  }
  toastEl.textContent = teks;
  requestAnimationFrame(() => toastEl.classList.add("buka"));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("buka"), 2600);
}

// lembar (sheet): kelas .buka mengikuti atribut hidden, supaya bisa memudar masuk
const sheet = document.querySelector("#sheet");
if (sheet) new MutationObserver(() => {
  if (sheet.hidden) sheet.classList.remove("buka");
  else requestAnimationFrame(() => sheet.classList.add("buka"));
}).observe(sheet, { attributes: true, attributeFilter: ["hidden"] });

function refresh(akar = document) {
  try { motion.refresh(); } catch (e) { console.warn("gerak: motion", e); }
  akar.querySelectorAll("[data-moment]").forEach((el) => mount(el).catch(() => el.classList.add("mo-safe")));
}

window.siagakuGerak = { refresh, reduced };
window.siagakuToast = toast;
document.dispatchEvent(new Event("siagaku:gerak"));
