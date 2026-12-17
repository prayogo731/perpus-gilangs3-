// Utilitas bersama
const CFG = window.CONFIG;
const siapKonfigurasi = !/PROJECT-ANDA|GANTI_DENGAN/.test(CFG.SUPABASE_URL + CFG.SUPABASE_KEY);
const db = siapKonfigurasi && window.supabase
  ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY)
  : null;

const state = { user: null, profile: null };

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

// Template HTML yang otomatis meng-escape semua nilai (mencegah XSS).
class Aman { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isi = (v) => Array.isArray(v) ? v.map(isi).join('')
  : v instanceof Aman ? v.s
  : v === false || v === null || v === undefined ? '' : esc(v);
const html = (str, ...val) => new Aman(str.reduce((a, s, i) => a + s + (i < val.length ? isi(val[i]) : ''), ''));
const render = (el, tpl) => { el.innerHTML = isi(tpl); };

const fmtTgl = (d) => d ? new Date(d).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const hariIni = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());

const STATUS = {
  menunggu: 'MENUNGGU PERSETUJUAN',
  dipinjam: 'DIPINJAM',
  ditolak: 'DITOLAK',
  dikembalikan: 'DIKEMBALIKAN',
};
const badge = (s) => html`<span class="badge b-${s}">${STATUS[s] || s}</span>`;
const terlambat = (p) => p.status === 'dipinjam' && p.due_date && p.due_date < hariIni();

const urlFile = (bucket, path) => path && db ? db.storage.from(bucket).getPublicUrl(path).data.publicUrl : '';

const avatar = (p, kelas = '') => p?.avatar_path
  ? html`<img class="avatar ${kelas}" src="${urlFile('avatars', p.avatar_path)}" alt="Foto ${p.full_name}" loading="lazy">`
  : html`<span class="avatar ${kelas}" aria-hidden="true">${(p?.full_name || '?').trim().charAt(0).toUpperCase()}</span>`;

const cover = (b) => b.cover_path
  ? html`<img class="cover" src="${urlFile('covers', b.cover_path)}" alt="Cover ${b.title}" loading="lazy">`
  : html`<div class="cover kosong c${b.id % 5}"><strong>${b.title}</strong><span>${b.author}</span></div>`;

function toast(pesan, jenis = 'ok') {
  const t = document.createElement('div');
  t.className = 'toast ' + jenis;
  t.textContent = pesan;
  const kotak = $('#toasts');
  kotak.append(t);
  // Tampilkan ulang agar notifikasi berada di atas modal.
  if (kotak.matches(':popover-open')) kotak.hidePopover();
  kotak.showPopover();
  setTimeout(() => t.remove(), 5000);
}

function pesanError(e) {
  const m = e?.message || String(e);
  const peta = [
    [/invalid login credentials/i, 'Email atau password salah.'],
    [/already registered|already been registered/i, 'Email sudah terdaftar.'],
    [/email not confirmed/i, 'Email belum dikonfirmasi. Cek kotak masuk Anda.'],
    [/failed to fetch|networkerror/i, 'Tidak dapat terhubung ke server. Periksa koneksi dan js/config.js.'],
    [/rate limit/i, 'Terlalu banyak percobaan. Coba lagi beberapa saat.'],
    [/duplicate key.*categories/i, 'Nama kategori sudah ada.'],
    [/row-level security|permission denied/i, 'Anda tidak memiliki izin untuk tindakan ini.'],
  ];
  return peta.find(([r]) => r.test(m))?.[1] || m;
}

// Jalankan query Supabase; lempar error agar ditangani di satu tempat.
async function q(permintaan) {
  const { data, error, count } = await permintaan;
  if (error) throw error;
  return count !== null && count !== undefined && data === null ? count : data;
}

// Cegah klik ganda dan tampilkan error sebagai notifikasi.
async function aksi(tombol, fn) {
  if (tombol) tombol.disabled = true;
  try { await fn(); }
  catch (e) { console.error(e); toast(pesanError(e), 'gagal'); }
  finally { if (tombol) tombol.disabled = false; }
}

function bukaModal(tpl) {
  const m = $('#modal');
  render(m, html`<button class="tutup" data-tutup aria-label="Tutup">×</button>${tpl}`);
  if (!m.open) m.showModal();
  return m;
}
const tutupModal = () => $('#modal').open && $('#modal').close();

function cekGambar(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Gambar harus JPG, PNG, atau WEBP.');
  if (file.size > 2 * 1024 * 1024) throw new Error('Ukuran gambar maksimal 2 MB.');
}

async function unggah(bucket, folder, file) {
  cekGambar(file);
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.type];
  const path = `${folder}/${crypto.randomUUID()}.${ext}`;
  await q(db.storage.from(bucket).upload(path, file, { contentType: file.type }));
  return path;
}

const hapusFile = async (bucket, path) => { if (path) await db.storage.from(bucket).remove([path]); };

const tabel = (kepala, baris, kosong = 'Belum ada data.') => baris.length
  ? html`<div class="tabel-wrap"><table><thead><tr>${kepala.map((k) => html`<th>${k}</th>`)}</tr></thead><tbody>${baris}</tbody></table></div>`
  : html`<p class="kosong-teks">${kosong}</p>`;
