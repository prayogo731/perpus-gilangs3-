// Halaman publik: beranda, katalog, tentang, detail buku, login, registrasi
const kartuBuku = (b) => html`
  <article class="kartu buku">
    <button class="cover-btn" data-detail="${b.id}" aria-label="Detail ${b.title}">${cover(b)}</button>
    <div class="buku-isi">
      <span class="kategori">${b.category_name || 'Tanpa kategori'}</span>
      <h3>${b.title}</h3>
      <p class="redup">${b.author} · ${b.year ?? '—'}</p>
      <p class="deskripsi">${b.description || 'Belum ada deskripsi.'}</p>
      <p class="stok ${b.stock > 0 ? 'ada' : 'habis'}">${b.stock > 0 ? `Stok: ${b.stock}` : 'Stok habis'}</p>
      <div class="baris">
        <button class="btn garis kecil" data-detail="${b.id}">Detail</button>
        ${state.profile?.role !== 'admin' && html`<button class="btn kecil" data-pinjam="${b.id}" ${b.stock < 1 ? 'disabled' : ''}>Pinjam</button>`}
      </div>
    </div>
  </article>`;

const gridBuku = (list, kosong = 'Belum ada buku.') => list.length
  ? html`<div class="grid">${list.map(kartuBuku)}</div>`
  : html`<p class="kosong-teks">${kosong}</p>`;

async function detailBuku(id) {
  const b = await q(db.from('books_view').select('*').eq('id', id).single());
  bukaModal(html`
    <div class="detail">
      ${cover(b)}
      <div>
        <span class="kategori">${b.category_name || 'Tanpa kategori'}</span>
        <h2>${b.title}</h2>
        <p class="redup">${b.author} · Terbit ${b.year ?? '—'}</p>
        <p class="stok ${b.stock > 0 ? 'ada' : 'habis'}">${b.stock > 0 ? `Stok tersedia: ${b.stock}` : 'Stok habis'}</p>
        <p class="pra">${b.description || 'Belum ada deskripsi.'}</p>
        ${state.profile?.role !== 'admin' && html`<button class="btn" data-pinjam="${b.id}" ${b.stock < 1 ? 'disabled' : ''}>Pinjam Buku</button>`}
      </div>
    </div>`);
}

async function pinjam(id) {
  if (!state.user) {
    tutupModal();
    toast('Silakan login untuk meminjam buku.', 'info');
    location.hash = '#/login';
    return;
  }
  await q(db.rpc('request_borrow', { p_book_id: Number(id) }));
  tutupModal();
  toast('Permintaan terkirim. Status: MENUNGGU PERSETUJUAN.');
}

async function halamanBeranda(el) {
  const [terbaru, populer, kategori] = await Promise.all([
    q(db.from('books_view').select('*').order('created_at', { ascending: false }).limit(4)),
    q(db.from('books_view').select('*').gt('borrow_count', 0).order('borrow_count', { ascending: false }).limit(4)),
    q(db.from('categories').select('id,name,books(count)').order('name')),
  ]);
  return () => {
    render(el, html`
      <section class="hero">
        <div class="wadah">
          <h1>Baca lebih banyak,<br>pinjam lebih mudah.</h1>
          <p>Cari koleksi ${CFG.NAMA}, ajukan peminjaman, dan pantau statusnya dari mana saja.</p>
          <form class="cari" id="cari-hero" role="search">
            <input name="q" type="search" placeholder="Cari judul, penulis, atau kategori…" aria-label="Cari buku">
            <button class="btn aksen">Cari</button>
          </form>
        </div>
      </section>
      <section class="wadah seksi">
        <div class="judul-seksi"><h2>Buku Terbaru</h2><a href="#/katalog">Lihat semua →</a></div>
        ${gridBuku(terbaru)}
      </section>
      <section class="wadah seksi">
        <div class="judul-seksi"><h2>Buku Populer</h2></div>
        ${gridBuku(populer, 'Buku populer muncul setelah ada peminjaman.')}
      </section>
      <section class="wadah seksi">
        <div class="judul-seksi"><h2>Kategori Buku</h2></div>
        ${kategori.length ? html`<div class="chips">${kategori.map((k) => html`
          <a class="chip" href="#/katalog?kategori=${k.id}">${k.name} <small>${k.books[0]?.count ?? 0}</small></a>`)}</div>`
          : html`<p class="kosong-teks">Belum ada kategori.</p>`}
      </section>`);
    $('#cari-hero', el).onsubmit = (e) => {
      e.preventDefault();
      location.hash = '#/katalog?q=' + encodeURIComponent(e.target.q.value.trim());
    };
  };
}

const PER_HALAMAN = 12;

async function halamanKatalog(el, _arg, param) {
  const kategori = await q(db.from('categories').select('id,name').order('name'));
  return () => {
    render(el, html`
      <section class="wadah seksi">
        <h1>Katalog Buku</h1>
        <form class="filter" role="search">
          <input name="q" type="search" value="${param.get('q') || ''}" placeholder="Cari judul, penulis, atau kategori…" aria-label="Cari buku">
          <select name="kategori" aria-label="Filter kategori">
            <option value="">Semua kategori</option>
            ${kategori.map((k) => html`<option value="${k.id}" ${param.get('kategori') === String(k.id) ? 'selected' : ''}>${k.name}</option>`)}
          </select>
        </form>
        <div id="hasil"><p class="loading">Memuat…</p></div>
        <div class="paginasi" id="paginasi"></div>
      </section>`);

    const form = $('.filter', el);
    let halaman = 0, urutan = 0, jeda;
    async function muat() {
      const nomor = ++urutan;
      const kata = form.q.value.replace(/["\\%_*]/g, ' ').trim();
      let query = db.from('books_view').select('*', { count: 'exact' }).order('title')
        .range(halaman * PER_HALAMAN, halaman * PER_HALAMAN + PER_HALAMAN - 1);
      if (kata) query = query.or(['title', 'author', 'category_name'].map((k) => `${k}.ilike."%${kata}%"`).join(','));
      if (form.kategori.value) query = query.eq('category_id', form.kategori.value);
      const { data, count, error } = await query;
      if (nomor !== urutan || !el.contains(form)) return;
      if (error) return toast(pesanError(error), 'gagal');
      render($('#hasil', el), gridBuku(data, 'Tidak ada buku yang cocok.'));
      const total = Math.max(1, Math.ceil(count / PER_HALAMAN));
      render($('#paginasi', el), total > 1 ? html`
        <button class="btn garis kecil" data-hal="-1" ${halaman === 0 ? 'disabled' : ''}>← Sebelumnya</button>
        <span>Halaman ${halaman + 1} / ${total}</span>
        <button class="btn garis kecil" data-hal="1" ${halaman + 1 >= total ? 'disabled' : ''}>Berikutnya →</button>` : '');
    }
    form.oninput = () => { clearTimeout(jeda); jeda = setTimeout(() => { halaman = 0; muat(); }, 300); };
    form.onsubmit = (e) => { e.preventDefault(); clearTimeout(jeda); halaman = 0; muat(); };
    $('#paginasi', el).onclick = (e) => {
      const d = e.target.dataset.hal;
      if (d) { halaman += Number(d); muat(); }
    };
    muat();
  };
}

async function halamanTentang(el) {
  return () => render(el, html`
    <section class="wadah seksi sempit">
      <h1>Tentang Perpustakaan</h1>
      <p>${CFG.NAMA} adalah layanan perpustakaan online untuk mencari koleksi dan meminjam buku tanpa antre.</p>
      <h2>Cara meminjam</h2>
      <ol>
        <li>Daftar dan login sebagai anggota.</li>
        <li>Pilih buku di katalog, lalu tekan <b>Pinjam</b>.</li>
        <li>Tunggu persetujuan admin.</li>
        <li>Ambil buku dan kembalikan sebelum batas waktu (standar ${CFG.LAMA_PINJAM_HARI} hari).</li>
      </ol>
    </section>`);
}

async function halamanLogin(el) {
  return () => {
    render(el, html`
      <section class="auth">
        <form class="kartu form">
          <h1>Login</h1>
          <label>Email<input name="email" type="email" required autocomplete="email"></label>
          <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
          <button class="btn">Masuk</button>
          <p class="redup">Belum punya akun? <a href="#/daftar">Registrasi</a></p>
        </form>
      </section>`);
    $('form', el).onsubmit = (e) => {
      e.preventDefault();
      const f = e.target;
      aksi($('button', f), async () => {
        const data = await q(db.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value }));
        await muatProfil(data.session);
        toast('Login berhasil. Selamat datang!');
        keDashboard();
      });
    };
  };
}

async function halamanDaftar(el) {
  return () => {
    render(el, html`
      <section class="auth">
        <form class="kartu form">
          <h1>Registrasi</h1>
          <label>Nama lengkap<input name="nama" required minlength="2" maxlength="100" autocomplete="name"></label>
          <label>Email<input name="email" type="email" required autocomplete="email"></label>
          <label>Password <small>(minimal 8 karakter)</small><input name="password" type="password" required minlength="8" maxlength="72" autocomplete="new-password"></label>
          <label>Konfirmasi password<input name="ulang" type="password" required autocomplete="new-password"></label>
          <label>Foto profil <small>(opsional, maks. 2 MB)</small><input name="foto" type="file" accept="image/jpeg,image/png,image/webp"></label>
          <button class="btn">Daftar</button>
          <p class="redup">Sudah punya akun? <a href="#/login">Login</a></p>
        </form>
      </section>`);
    $('form', el).onsubmit = (e) => {
      e.preventDefault();
      const f = e.target;
      aksi($('button', f), async () => {
        const nama = f.nama.value.trim();
        const foto = f.foto.files[0];
        if (nama.length < 2) throw new Error('Nama lengkap minimal 2 karakter.');
        if (f.password.value !== f.ulang.value) throw new Error('Konfirmasi password tidak sama.');
        if (foto) cekGambar(foto);

        const data = await q(db.auth.signUp({
          email: f.email.value.trim(),
          password: f.password.value,
          options: { data: { full_name: nama }, emailRedirectTo: location.origin + location.pathname },
        }));

        if (!data.session) {
          toast('Registrasi berhasil. Cek email untuk konfirmasi, lalu login.' + (foto ? ' Foto bisa diunggah setelah login.' : ''), 'info');
          location.hash = '#/login';
          return;
        }
        if (foto) {
          try {
            const path = await unggah('avatars', data.user.id, foto);
            await q(db.from('profiles').update({ avatar_path: path }).eq('id', data.user.id));
          } catch (err) {
            toast('Akun dibuat, tetapi foto gagal diunggah: ' + pesanError(err), 'gagal');
          }
        }
        await muatProfil(data.session);
        toast('Registrasi berhasil!');
        keDashboard();
      });
    };
  };
}
