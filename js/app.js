// Sesi, navbar, footer, dan router
const keDashboard = () => {
  const tujuan = state.profile?.role === 'admin' ? '#/admin' : '#/anggota';
  if (location.hash === tujuan) rute(); else location.hash = tujuan;
};

async function muatProfil(session) {
  state.user = session?.user || null;
  state.profile = state.user
    ? await q(db.from('profiles').select('*').eq('id', state.user.id).maybeSingle())
    : null;
  if (state.user && !state.profile) {
    state.user = null;
    throw new Error('Profil tidak ditemukan. Pastikan sql/01_skema.sql sudah dijalankan.');
  }
  tampilkanHeader();
}

function tampilkanHeader() {
  const p = state.profile;
  const aktif = location.hash.split('?')[0] || '#/';
  const link = (href, label) => html`<a href="${href}" class="${aktif === href ? 'aktif' : ''}">${label}</a>`;
  render($('#header'), html`
    <nav class="wadah nav">
      <a class="logo" href="#/"><span aria-hidden="true">📚</span> ${CFG.NAMA}</a>
      <button class="menu" aria-label="Buka menu" aria-expanded="false">☰</button>
      <div class="nav-link">
        ${link('#/', 'Beranda')}
        ${link('#/katalog', 'Katalog Buku')}
        ${link('#/tentang', 'Tentang Perpustakaan')}
        ${p ? html`
          ${link(p.role === 'admin' ? '#/admin' : '#/anggota', 'Dashboard')}
          ${p.role !== 'admin' && link('#/leaderboard', 'Leaderboard')}
          <span class="siapa">${avatar(p)} ${p.full_name.split(' ')[0]}</span>
          <button class="btn garis kecil" data-keluar>Keluar</button>`
        : html`${link('#/login', 'Login')}<a class="btn kecil" href="#/daftar">Registrasi</a>`}
      </div>
    </nav>`);
  const tombol = $('.menu');
  tombol.onclick = () => tombol.setAttribute('aria-expanded', $('.nav-link').classList.toggle('buka'));
}

let nomorRute = 0;
async function rute() {
  const nomor = ++nomorRute;
  const el = $('#app');
  const [path, qs] = (location.hash.slice(1) || '/').split('?');
  const [, a = '', b] = path.split('/');
  const param = new URLSearchParams(qs);
  const role = state.profile?.role;

  const pindah = (h) => { location.replace(h); };
  let halaman, arg = b;
  if (a === '') halaman = halamanBeranda;
  else if (a === 'katalog') halaman = halamanKatalog;
  else if (a === 'tentang') halaman = halamanTentang;
  else if (a === 'login' || a === 'daftar') {
    if (role) return pindah(role === 'admin' ? '#/admin' : '#/anggota');
    halaman = a === 'login' ? halamanLogin : halamanDaftar;
  } else if (['anggota', 'profil', 'leaderboard'].includes(a)) {
    if (!role) return pindah('#/login');
    if (a === 'anggota' && role === 'admin') return pindah('#/admin');
    halaman = { anggota: halamanDashboard, profil: halamanProfil, leaderboard: halamanLeaderboard }[a];
  } else if (a === 'admin') {
    // Penjagaan tampilan saja; keamanan sebenarnya ada di RLS database.
    if (!role) return pindah('#/login');
    if (role !== 'admin') return pindah('#/anggota');
    halaman = HALAMAN_ADMIN[b || ''];
  }

  tampilkanHeader();
  tutupModal();
  $('#footer').hidden = a === 'admin';
  if (!halaman) return render(el, html`<section class="wadah seksi"><h1>Halaman tidak ditemukan</h1><a href="#/">Kembali ke Beranda</a></section>`);

  el.setAttribute('aria-busy', 'true');
  try {
    // Data diambil dulu; hasil dibuang bila pengguna sudah pindah halaman.
    const tampil = await halaman(el, arg, param);
    if (nomor === nomorRute) tampil();
  } catch (e) {
    console.error(e);
    if (nomor === nomorRute) render(el, html`<section class="wadah seksi"><p class="peringatan">${pesanError(e)}</p></section>`);
  }
  if (nomor === nomorRute) el.removeAttribute('aria-busy');
}

// Klik global: detail, pinjam, aksi peminjaman, keluar, tutup modal.
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-detail],[data-pinjam],[data-setuju],[data-tolak],[data-kembali],[data-keluar],[data-tutup]');
  if (!t) return;
  if ('tutup' in t.dataset) tutupModal();
  else if ('keluar' in t.dataset) aksi(t, async () => {
    await q(db.auth.signOut());
    await muatProfil(null);
    toast('Anda sudah keluar.');
    location.hash = '#/';
  });
  else if (t.dataset.detail) aksi(t, () => detailBuku(t.dataset.detail));
  else if (t.dataset.pinjam) aksi(t, () => pinjam(t.dataset.pinjam));
  else aksi(t, () => aksiPeminjaman(t));
});

async function mulai() {
  render($('#footer'), html`<div class="wadah"><b>📚 ${CFG.NAMA}</b><span>Perpustakaan digital · © ${new Date().getFullYear()}</span></div>`);
  document.title = CFG.NAMA;
  if (!db) {
    tampilkanHeader();
    render($('#app'), html`<section class="wadah seksi sempit">
      <h1>Hubungkan ke Supabase</h1>
      <p class="peringatan">${siapKonfigurasi ? 'Pustaka Supabase gagal dimuat. Periksa koneksi internet.' : 'Isi SUPABASE_URL dan SUPABASE_KEY di file js/config.js, lalu muat ulang halaman.'}</p>
      <p>Panduan lengkap ada di file <b>README.md</b>.</p></section>`);
    return;
  }
  try {
    const { data } = await db.auth.getSession();
    await muatProfil(data.session);
  } catch (e) {
    toast(pesanError(e), 'gagal');
    tampilkanHeader();
  }
  window.addEventListener('hashchange', () => {
    // Abaikan token konfirmasi email yang dibawa Supabase di URL.
    if (!location.hash || location.hash.startsWith('#/')) { window.scrollTo(0, 0); rute(); }
  });
  db.auth.onAuthStateChange((event) => {
    // Sesi berakhir (mis. logout di tab lain).
    if (event === 'SIGNED_OUT' && state.user) {
      state.user = state.profile = null;
      setTimeout(() => { tampilkanHeader(); rute(); }, 0);
    }
  });
  if (location.hash && !location.hash.startsWith('#/')) history.replaceState(null, '', location.pathname);
  rute();
}
mulai();
