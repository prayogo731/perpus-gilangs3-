// Dashboard admin
const MENU_ADMIN = [
  ['', 'Ringkasan'], ['buku', 'Buku'], ['kategori', 'Kategori'],
  ['anggota', 'Anggota'], ['peminjaman', 'Peminjaman'], ['riwayat', 'Riwayat'],
];

const kerangkaAdmin = (aktif, konten) => html`
  <div class="admin">
    <aside class="sidebar" aria-label="Menu admin">
      ${MENU_ADMIN.map(([k, label]) => html`<a href="#/admin${k && '/' + k}" class="${aktif === k ? 'aktif' : ''}">${label}</a>`)}
    </aside>
    <section class="konten">${konten}</section>
  </div>`;

const hitung = (tbl, filter) => {
  let query = db.from(tbl).select('*', { count: 'exact', head: true });
  if (filter) query = query.eq(...filter);
  return q(query);
};

const PINJAM_ADMIN = '*, profiles(id, full_name, avatar_path)';
const selPeminjam = (x) => html`<a class="orang" href="#/profil/${x.profiles.id}">${avatar(x.profiles)} <span>${x.profiles.full_name}</span></a>`;
const tombolPinjam = (x) => x.status === 'menunggu'
  ? html`<div class="baris"><button class="btn kecil" data-setuju="${x.id}">Setujui</button><button class="btn kecil bahaya" data-tolak="${x.id}">Tolak</button></div>`
  : x.status === 'dipinjam' ? html`<button class="btn kecil garis" data-kembali="${x.id}">Proses Pengembalian</button>` : '';

const tabelTransaksi = (list, kosong) => tabel(
  ['Anggota', 'Buku', 'Status', 'Diajukan', 'Dipinjam', 'Batas', 'Dikembalikan', 'Aksi'],
  list.map((x) => html`<tr><td>${selPeminjam(x)}</td><td>${x.book_title}</td>
    <td>${badge(x.status)} ${terlambat(x) && html`<span class="badge b-ditolak">TERLAMBAT</span>`}</td>
    <td>${fmtTgl(x.requested_at)}</td><td>${fmtTgl(x.borrowed_at)}</td><td>${fmtTgl(x.due_date)}</td>
    <td>${fmtTgl(x.returned_at)}</td><td>${tombolPinjam(x)}</td></tr>`), kosong);

// Aksi setujui / tolak / kembalikan (dipakai di beberapa halaman).
async function aksiPeminjaman(tombol) {
  const { setuju, tolak, kembali } = tombol.dataset;
  if (setuju) {
    const hari = prompt('Lama pinjam (hari):', CFG.LAMA_PINJAM_HARI);
    if (hari === null) return;
    await q(db.rpc('approve_borrowing', { p_id: Number(setuju), p_days: Number(hari) || CFG.LAMA_PINJAM_HARI }));
    toast('Disetujui. Status: DIPINJAM.');
  } else if (tolak) {
    const alasan = prompt('Alasan penolakan (opsional):', '');
    if (alasan === null) return;
    await q(db.rpc('reject_borrowing', { p_id: Number(tolak), p_note: alasan }));
    toast('Permintaan ditolak.');
  } else {
    if (!confirm('Buku sudah diterima kembali?')) return;
    await q(db.rpc('return_borrowing', { p_id: Number(kembali) }));
    toast('Pengembalian diproses. Stok bertambah.');
  }
  rute();
}

async function adminRingkasan(el) {
  const [buku, anggota, dipinjam, menunggu, grafik, antrean] = await Promise.all([
    hitung('books'),
    hitung('profiles', ['role', 'anggota']),
    hitung('borrowings', ['status', 'dipinjam']),
    hitung('borrowings', ['status', 'menunggu']),
    q(db.rpc('borrow_chart')),
    q(db.from('borrowings').select(PINJAM_ADMIN).eq('status', 'menunggu').order('requested_at').limit(10)),
  ]);
  return () => {
    const maks = Math.max(1, ...grafik.map((g) => Number(g.jumlah)));
    render(el, kerangkaAdmin('', html`
      <h1>Ringkasan</h1>
      ${statistik([['Jumlah buku (judul)', buku], ['Jumlah anggota', anggota], ['Buku sedang dipinjam', dipinjam], ['Menunggu persetujuan', menunggu]])}
      <div class="kartu">
        <h2>Grafik Peminjaman (6 bulan)</h2>
        <div class="grafik">${grafik.map((g) => html`
          <div class="batang"><b>${g.jumlah}</b><i style="height:${Math.round(Number(g.jumlah) / maks * 140) + 2}px"></i>
          <span>${new Date(g.bulan + 'T00:00:00').toLocaleDateString('id-ID', { month: 'short', year: '2-digit' })}</span></div>`)}</div>
      </div>
      <h2>Permintaan Menunggu Persetujuan</h2>
      ${tabelTransaksi(antrean, 'Tidak ada permintaan baru.')}`));
  };
}

async function adminBuku(el) {
  const [buku, kategori] = await Promise.all([
    q(db.from('books_view').select('*').order('created_at', { ascending: false })),
    q(db.from('categories').select('id,name').order('name')),
  ]);
  return () => {
    render(el, kerangkaAdmin('buku', html`
      <div class="judul-seksi"><h1>Manajemen Buku</h1><button class="btn" id="tambah">+ Tambah Buku</button></div>
      <input type="search" id="saring" placeholder="Saring judul, penulis, kategori…" aria-label="Saring buku">
      ${tabel(['Cover', 'Judul', 'Penulis', 'Kategori', 'Tahun', 'Stok', 'Aksi'], buku.map((b) => html`
        <tr data-cari="${[b.title, b.author, b.category_name].join(' ').toLowerCase()}">
          <td><div class="mini">${cover(b)}</div></td><td>${b.title}</td><td>${b.author}</td>
          <td>${b.category_name || '—'}</td><td>${b.year ?? '—'}</td><td>${b.stock}</td>
          <td><div class="baris"><button class="btn kecil garis" data-edit="${b.id}">Edit</button>
          <button class="btn kecil bahaya" data-hapus="${b.id}">Hapus</button></div></td></tr>`), 'Belum ada buku. Tekan "Tambah Buku".')}`));

    $('#saring', el).oninput = (e) => {
      const k = e.target.value.toLowerCase();
      $$('tr[data-cari]', el).forEach((tr) => { tr.hidden = !tr.dataset.cari.includes(k); });
    };
    $('#tambah', el).onclick = () => formBuku(null, kategori);
    $$('[data-edit]', el).forEach((t) => { t.onclick = () => formBuku(buku.find((b) => b.id == t.dataset.edit), kategori); });
    $$('[data-hapus]', el).forEach((t) => {
      t.onclick = () => aksi(t, async () => {
        const b = buku.find((x) => x.id == t.dataset.hapus);
        if (!confirm(`Hapus buku "${b.title}"?`)) return;
        await q(db.from('books').delete().eq('id', b.id));
        await hapusFile('covers', b.cover_path);
        toast('Buku dihapus.');
        rute();
      });
    });
  };
}

function formBuku(b, kategori) {
  const m = bukaModal(html`
    <form class="form">
      <h2>${b ? 'Edit' : 'Tambah'} Buku</h2>
      <label>Judul<input name="title" required maxlength="200" value="${b?.title}"></label>
      <label>Penulis<input name="author" required maxlength="150" value="${b?.author}"></label>
      <label>Kategori<select name="category_id"><option value="">Tanpa kategori</option>
        ${kategori.map((k) => html`<option value="${k.id}" ${b?.category_id === k.id ? 'selected' : ''}>${k.name}</option>`)}</select></label>
      <div class="dua">
        <label>Tahun terbit<input name="year" type="number" min="0" max="2200" value="${b?.year}"></label>
        <label>Stok tersedia<input name="stock" type="number" min="0" required value="${b?.stock ?? 1}"></label>
      </div>
      <label>Deskripsi<textarea name="description" rows="4" maxlength="3000">${b?.description}</textarea></label>
      <label>Cover buku <small>(JPG/PNG/WEBP, maks. 2 MB)</small><input name="cover" type="file" accept="image/jpeg,image/png,image/webp"></label>
      <button class="btn">Simpan</button>
    </form>`);
  $('form', m).onsubmit = (e) => {
    e.preventDefault();
    const f = e.target;
    aksi($('button', f), async () => {
      const data = {
        title: f.title.value.trim(),
        author: f.author.value.trim(),
        category_id: f.category_id.value ? Number(f.category_id.value) : null,
        year: f.year.value ? Number(f.year.value) : null,
        description: f.description.value.trim() || null,
      };
      // Stok hanya dikirim bila diubah, agar tidak menimpa perubahan dari peminjaman.
      if (!b || Number(f.stock.value) !== b.stock) data.stock = Number(f.stock.value);
      if (!data.title || !data.author) throw new Error('Judul dan penulis wajib diisi.');
      const file = f.cover.files[0];
      if (file) data.cover_path = await unggah('covers', 'buku', file);
      try {
        await q(b ? db.from('books').update(data).eq('id', b.id) : db.from('books').insert(data));
      } catch (err) {
        await hapusFile('covers', data.cover_path);
        throw err;
      }
      if (file && b) await hapusFile('covers', b.cover_path);
      tutupModal();
      toast('Buku disimpan.');
      rute();
    });
  };
}

async function adminKategori(el) {
  const kategori = await q(db.from('categories').select('*, books(count)').order('name'));
  return () => {
    render(el, kerangkaAdmin('kategori', html`
      <h1>Manajemen Kategori</h1>
      <form class="filter" id="form-kategori">
        <input name="name" required minlength="2" maxlength="60" placeholder="Nama kategori baru" aria-label="Nama kategori">
        <input name="description" maxlength="200" placeholder="Deskripsi (opsional)" aria-label="Deskripsi">
        <button class="btn">Tambah</button>
      </form>
      ${tabel(['Nama', 'Deskripsi', 'Jumlah buku', 'Aksi'], kategori.map((k) => html`
        <tr><td>${k.name}</td><td>${k.description || '—'}</td><td>${k.books[0]?.count ?? 0}</td>
          <td><div class="baris"><button class="btn kecil garis" data-edit="${k.id}">Edit</button>
          <button class="btn kecil bahaya" data-hapus="${k.id}">Hapus</button></div></td></tr>`), 'Belum ada kategori.')}`));

    const data = (f) => ({ name: f.name.value.trim(), description: f.description.value.trim() || null });
    $('#form-kategori', el).onsubmit = (e) => {
      e.preventDefault();
      aksi($('button', e.target), async () => {
        await q(db.from('categories').insert(data(e.target)));
        toast('Kategori ditambahkan.');
        rute();
      });
    };
    $$('[data-edit]', el).forEach((t) => {
      t.onclick = () => {
        const k = kategori.find((x) => x.id == t.dataset.edit);
        const m = bukaModal(html`<form class="form"><h2>Edit Kategori</h2>
          <label>Nama<input name="name" required minlength="2" maxlength="60" value="${k.name}"></label>
          <label>Deskripsi<input name="description" maxlength="200" value="${k.description}"></label>
          <button class="btn">Simpan</button></form>`);
        $('form', m).onsubmit = (e) => {
          e.preventDefault();
          aksi($('button', e.target), async () => {
            await q(db.from('categories').update(data(e.target)).eq('id', k.id));
            tutupModal();
            toast('Kategori diperbarui.');
            rute();
          });
        };
      };
    });
    $$('[data-hapus]', el).forEach((t) => {
      t.onclick = () => aksi(t, async () => {
        if (!confirm('Hapus kategori ini? Buku di dalamnya menjadi "Tanpa kategori".')) return;
        await q(db.from('categories').delete().eq('id', t.dataset.hapus));
        toast('Kategori dihapus.');
        rute();
      });
    });
  };
}

async function adminAnggota(el) {
  const anggota = await q(db.rpc('list_members'));
  return () => {
    render(el, kerangkaAdmin('anggota', html`
      <h1>Manajemen Anggota</h1>
      ${tabel(['Anggota', 'Email', 'Bergabung', 'Total pinjam', 'Sedang dipinjam', 'Status akun', 'Aksi'], anggota.map((a) => html`
        <tr><td><a class="orang" href="#/profil/${a.id}">${avatar(a)} <span>${a.full_name}</span></a></td>
          <td>${a.email}</td><td>${fmtTgl(a.joined_at)}</td><td>${a.total_borrowed}</td><td>${a.active_count}</td>
          <td><span class="badge ${a.is_active ? 'b-dikembalikan' : 'b-ditolak'}">${a.is_active ? 'AKTIF' : 'NONAKTIF'}</span></td>
          <td><div class="baris"><a class="btn kecil garis" href="#/profil/${a.id}">Profil</a>
          <button class="btn kecil ${a.is_active ? 'bahaya' : ''}" data-aktif="${a.id}">${a.is_active ? 'Nonaktifkan' : 'Aktifkan'}</button></div></td></tr>`), 'Belum ada anggota.')}`));
    $$('[data-aktif]', el).forEach((t) => {
      t.onclick = () => aksi(t, async () => {
        const a = anggota.find((x) => x.id === t.dataset.aktif);
        if (!confirm(`${a.is_active ? 'Nonaktifkan' : 'Aktifkan'} akun ${a.full_name}?`)) return;
        await q(db.rpc('set_member_active', { p_id: a.id, p_active: !a.is_active }));
        toast('Status anggota diperbarui.');
        rute();
      });
    });
  };
}

async function adminPeminjaman(el) {
  const ambil = (status) => q(db.from('borrowings').select(PINJAM_ADMIN).eq('status', status).order('requested_at'));
  const [menunggu, dipinjam] = await Promise.all([ambil('menunggu'), ambil('dipinjam')]);
  return () => render(el, kerangkaAdmin('peminjaman', html`
    <h1>Manajemen Peminjaman</h1>
    <h2>Menunggu Persetujuan (${menunggu.length})</h2>
    ${tabelTransaksi(menunggu, 'Tidak ada permintaan baru.')}
    <h2>Sedang Dipinjam (${dipinjam.length})</h2>
    ${tabelTransaksi(dipinjam, 'Tidak ada buku yang sedang dipinjam.')}`));
}

async function adminRiwayat(el, _arg, param) {
  const status = param.get('status') || '';
  const hal = Math.max(0, Number(param.get('hal')) || 0);
  let query = db.from('borrowings').select(PINJAM_ADMIN, { count: 'exact' })
    .order('requested_at', { ascending: false }).range(hal * 25, hal * 25 + 24);
  if (status) query = query.eq('status', status);
  const { data, count, error } = await query;
  if (error) throw error;
  const url = (h, s = status) => `#/admin/riwayat?status=${s}&hal=${h}`;
  return () => {
    render(el, kerangkaAdmin('riwayat', html`
      <h1>Riwayat Transaksi</h1>
      <select id="status" aria-label="Filter status"><option value="">Semua status</option>
        ${Object.entries(STATUS).map(([k, v]) => html`<option value="${k}" ${k === status ? 'selected' : ''}>${v}</option>`)}</select>
      ${tabelTransaksi(data, 'Belum ada transaksi.')}
      <div class="paginasi">
        ${hal > 0 && html`<a class="btn garis kecil" href="${url(hal - 1)}">← Sebelumnya</a>`}
        <span>${count} transaksi</span>
        ${(hal + 1) * 25 < count && html`<a class="btn garis kecil" href="${url(hal + 1)}">Berikutnya →</a>`}
      </div>`));
    $('#status', el).onchange = (e) => { location.hash = url(0, e.target.value); };
  };
}

const HALAMAN_ADMIN = {
  '': adminRingkasan, buku: adminBuku, kategori: adminKategori,
  anggota: adminAnggota, peminjaman: adminPeminjaman, riwayat: adminRiwayat,
};
