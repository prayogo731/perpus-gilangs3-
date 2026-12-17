-- =====================================================================
-- PEMULIHAN / PEMINDAHAN AKSES ADMIN
-- Hanya bisa dijalankan pemilik project di Supabase > SQL Editor.
-- =====================================================================

-- 1) Lihat siapa admin saat ini.
select p.id, p.full_name, u.email, p.created_at
from public.profiles p join auth.users u on u.id = p.id
where p.role = 'admin';

-- 2) Pindahkan hak admin ke akun lain.
--    Akun tujuan harus sudah terdaftar. GANTI emailnya, lalu jalankan blok ini.
do $$
declare
  v_email text := 'ganti-dengan-email-admin@contoh.com';
  v_id uuid;
begin
  select id into v_id from auth.users where lower(email) = lower(v_email);
  if v_id is null then raise exception 'Akun % tidak ditemukan', v_email; end if;

  if exists (select 1 from public.borrowings where user_id = v_id and status = 'dipinjam') then
    raise exception 'Akun tujuan masih meminjam buku. Proses pengembaliannya dulu.';
  end if;
  update public.borrowings set status = 'ditolak', rejected_at = now(), note = 'Akun menjadi admin'
   where user_id = v_id and status = 'menunggu';

  update public.profiles set role = 'anggota' where role = 'admin';
  update public.profiles set role = 'admin', is_active = true where id = v_id;
  insert into public.admin_claim (id) values (true) on conflict do nothing;
end $$;

-- 3) Lupa password admin?
--    Hapus tanda "--" di bawah, ganti email & password, lalu jalankan.
-- update auth.users
--    set encrypted_password = extensions.crypt('PasswordBaru123!', extensions.gen_salt('bf')),
--        updated_at = now()
--  where email = 'ganti-dengan-email-admin@contoh.com';

-- 4) Mulai dari nol (pendaftar BERIKUTNYA menjadi admin).
--    Hanya untuk kasus akun admin sudah terhapus dan Anda paham risikonya.
-- delete from public.admin_claim
--  where not exists (select 1 from public.profiles where role = 'admin');
