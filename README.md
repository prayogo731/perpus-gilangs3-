# Perpustakaan Digital

HTML, CSS, JavaScript Vanilla + Supabase (Auth, PostgreSQL, Storage). Tanpa build step.

## Pemasangan

1. **Buat project** di https://supabase.com.
2. **Buat database:** buka *SQL Editor*, tempel seluruh isi `sql/01_skema.sql`, lalu *Run*.
   Opsional: jalankan `sql/02_data_contoh.sql` untuk kategori dan buku contoh.
   Bucket Storage `avatars` dan `covers` dibuat otomatis oleh SQL.
3. **Konfirmasi email:** *Authentication > Sign In / Providers > Email*.
   - Untuk uji coba, matikan **Confirm email** (registrasi langsung masuk, foto profil langsung terunggah).
   - Jika tetap aktif, isi *Authentication > URL Configuration > Site URL* dengan alamat website Anda.
     Foto profil baru bisa diunggah setelah login. Email bawaan Supabase sangat dibatasi,
     jadi untuk pemakaian nyata pasang SMTP sendiri.
4. **Isi `js/config.js`** dengan Project URL dan *Publishable key* (atau `anon` key).
   Jangan pernah memakai *secret* / `service_role` key.
5. **Jalankan secara lokal** dari folder ini:
   ```
   python -m http.server 8000
   ```
   Buka http://localhost:8000 (atau gunakan ekstensi Live Server di VS Code).
6. **Segera daftarkan akun admin.** Orang PERTAMA yang mendaftar menjadi admin.
7. **Online-kan:** unggah folder ini ke Netlify, Vercel, Cloudflare Pages, atau GitHub Pages.
   Folder `sql/` tidak perlu diunggah.

## Aturan role

- Role ditentukan trigger database; data role dari browser diabaikan.
- Tabel satu baris `admin_claim` dan indeks unik menjamin hanya ada satu admin,
  termasuk saat registrasi bersamaan.
- Jika akun admin terhapus, pendaftar berikutnya **tidak** otomatis menjadi admin.
  Gunakan `sql/03_pemulihan_admin.sql` untuk memindahkan admin atau mereset password.
- Akun yang sudah ada sebelum SQL dijalankan ikut diproses: yang paling lama menjadi admin.
  Karena itu sebaiknya pakai project yang masih kosong.

## Keamanan

- RLS aktif di semua tabel; hak kolom dibatasi (anggota hanya bisa mengubah nama dan foto).
- Peminjaman hanya bisa diubah lewat fungsi database yang memeriksa role.
- Stok dikunci saat persetujuan sehingga tidak bisa minus.
- Semua teks dari pengguna di-escape (mencegah XSS).
- Upload dibatasi 2 MB, hanya JPG/PNG/WEBP; cover hanya bisa diunggah admin.
- Profil dan leaderboard hanya terlihat oleh pengguna yang login; email anggota hanya terlihat admin.
- Bucket gambar bersifat publik: siapa pun yang memiliki URL gambar bisa melihatnya.

## Batasan

- Anggota bisa dinonaktifkan, tetapi penghapusan akun dilakukan di *Authentication > Users*.
- Belum ada fitur "lupa password" di halaman web, notifikasi, atau denda.
- Daftar buku, anggota, dan antrean di dashboard admin belum berhalaman
  (Supabase membatasi 1.000 baris per permintaan secara bawaan).

## Struktur

```
index.html
css/style.css
js/config.js   konfigurasi
js/util.js     fungsi bantu
js/publik.js   beranda, katalog, login, registrasi
js/anggota.js  dashboard anggota, profil, leaderboard
js/admin.js    dashboard admin
js/app.js      sesi, navbar, router
sql/           skema, data contoh, pemulihan admin
```
