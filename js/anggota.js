// Dashboard anggota, profil publik, leaderboard
const statistik = (daftar) => html`<div class="statistik">${daftar.map(([label, nilai]) => html`
  <div class="kartu stat"><b>${nilai}</b><span>${label}</span></div>`)}</div>`;

async function halamanDashboard(el) {
  const uid = state.user.id;
  const pinjaman = await q(db.from('borrowings').select('*').eq('user_id', uid).order('requested_at', { ascending: false }));
  return () => {
    const p = state.profile;
    const aktif = pinjaman.filter((x) => x.status === 'dipinjam');
    const tunggu = pinjaman.filter((x) => x.status === 'menunggu');
    const total = aktif.length + pinjaman.filter((x) => x.status === 'dikembalikan').length;
    const info = (x) => x.status === 'dipinjam'
      ? html`Batas: ${fmtTgl(x.due_date)} ${terlambat(x) && html`<span class="badge b-ditolak">TERLAMBAT</span>`}`
      : x.status === 'ditolak' ? (x.note || '—') : '—';
    const tabelPinjam = (list, kosong) => tabel(['Buku', 'Status', 'Diajukan', 'Dipinjam', 'Dikembalikan', 'Keterangan'],
      list.map((x) => html`<tr><td>${x.book_title}</td><td>${badge(x.status)}</td><td>${fmtTgl(x.requested_at)}</td>
        <td>${fmtTgl(x.borrowed_at)}</td><td>${fmtTgl(x.returned_at)}</td><td>${info(x)}</td></tr>`), kosong);

    render(el, html`
      <section class="wadah seksi">
        ${!p.is_active && html`<p class="peringatan">Akun Anda sedang dinonaktifkan sehingga tidak dapat meminjam buku.</p>`}
        <div class="kartu profil-kepala">
          ${avatar(p, 'besar')}
          <div><h1>${p.full_name}</h1><p class="redup">${p.email}</p><p class="redup">Bergabung ${fmtTgl(p.created_at)}</p></div>
          <div class="baris kanan">
            <a class="btn" href="#/katalog">Lihat Katalog</a>
            <button class="btn garis" id="ubah">Ubah Profil</button>
            <a class="btn garis" href="#/leaderboard">Leaderboard Anggota</a>
          </div>
        </div>
        ${statistik([['Total buku dipinjam', total], ['Sedang dipinjam', aktif.length], ['Menunggu persetujuan', tunggu.length]])}
        <h2>Sedang Dipinjam</h2>
        ${tabelPinjam(aktif, 'Tidak ada buku yang sedang dipinjam.')}
        <h2>Menunggu Persetujuan</h2>
        ${tabelPinjam(tunggu, 'Tidak ada permintaan yang menunggu.')}
        <h2>Riwayat Peminjaman</h2>
        ${tabelPinjam(pinjaman, 'Belum ada riwayat.')}
      </section>`);
    $('#ubah', el).onclick = formProfil;
  };
}

function formProfil() {
  const p = state.profile;
  const m = bukaModal(html`
    <form class="form">
      <h2>Ubah Profil</h2>
      <label>Nama lengkap<input name="nama" required minlength="2" maxlength="100" value="${p.full_name}"></label>
      <label>Foto profil baru <small>(maks. 2 MB)</small><input name="foto" type="file" accept="image/jpeg,image/png,image/webp"></label>
      <button class="btn">Simpan</button>
    </form>`);
  $('form', m).onsubmit = (e) => {
    e.preventDefault();
    const f = e.target;
    aksi($('button', f), async () => {
      const ubah = { full_name: f.nama.value.trim() };
      if (ubah.full_name.length < 2) throw new Error('Nama lengkap minimal 2 karakter.');
      const foto = f.foto.files[0];
      if (foto) ubah.avatar_path = await unggah('avatars', p.id, foto);
      await q(db.from('profiles').update(ubah).eq('id', p.id));
      if (foto) await hapusFile('avatars', p.avatar_path);
      Object.assign(p, ubah);
      tutupModal();
      toast('Profil diperbarui.');
      tampilkanHeader();
      rute();
    });
  };
}

async function halamanProfil(el, id) {
  const [anggota, aktivitas] = await Promise.all([
    q(db.rpc('list_members', { p_id: id })),
    q(db.rpc('member_activity', { p_id: id })),
  ]);
  const p = anggota[0];
  return () => render(el, !p ? html`<section class="wadah seksi"><p class="kosong-teks">Anggota tidak ditemukan.</p></section>` : html`
    <section class="wadah seksi">
      <div class="kartu profil-kepala">
        ${avatar(p, 'besar')}
        <div><h1>${p.full_name}</h1><p class="redup">Bergabung ${fmtTgl(p.joined_at)}</p>${p.email && html`<p class="redup">${p.email}</p>`}</div>
        <div class="baris kanan"><a class="btn garis" href="#/leaderboard">← Leaderboard</a></div>
      </div>
      ${statistik([['Total buku dipinjam', p.total_borrowed], ['Sedang dipinjam', p.active_count]])}
      <h2>Aktivitas Peminjaman</h2>
      ${tabel(['Buku', 'Status', 'Dipinjam', 'Dikembalikan'], aktivitas.map((a) => html`
        <tr><td>${a.book_title}</td><td>${badge(a.status)}</td><td>${fmtTgl(a.borrowed_at)}</td><td>${fmtTgl(a.returned_at)}</td></tr>`), 'Belum ada aktivitas.')}
    </section>`);
}

async function halamanLeaderboard(el) {
  const anggota = (await q(db.rpc('list_members'))).filter((a) => a.is_active);
  return () => render(el, html`
    <section class="wadah seksi">
      <h1>Leaderboard Anggota</h1>
      <p class="redup">Diurutkan berdasarkan jumlah peminjaman terbanyak.</p>
      ${tabel(['Peringkat', 'Anggota', 'Total dipinjam', 'Sedang dipinjam'], anggota.map((a, i) => html`
        <tr><td class="peringkat">${['🥇', '🥈', '🥉'][i] || i + 1}</td>
          <td><a class="orang" href="#/profil/${a.id}">${avatar(a)} <span>${a.full_name}${a.id === state.user.id && ' (Anda)'}</span></a></td>
          <td>${a.total_borrowed}</td><td>${a.active_count}</td></tr>`), 'Belum ada anggota.')}
    </section>`);
}
