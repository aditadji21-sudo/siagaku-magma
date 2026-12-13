/* Baris kepala dari Taste Skill (motion.md): kata di kartu pertama menunggu motion.js, paling lama 700 ms.
   Dipisah dari HTML karena CSP aplikasi ini script-src 'self' (tanpa inline). */
document.documentElement.classList.add('m-enter');setTimeout(()=>document.documentElement.classList.add('m-enter-done'),700);
