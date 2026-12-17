-- =====================================================================
-- PERPUSTAKAAN DIGITAL - SKEMA SUPABASE
-- Jalankan SELURUH isi file ini sekali di Supabase > SQL Editor.
-- Aman dijalankan ulang.
-- =====================================================================

-- ---------- TIPE ----------
do $$ begin
  create type public.user_role as enum ('admin', 'anggota');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.borrow_status as enum ('menunggu', 'dipinjam', 'ditolak', 'dikembalikan');
exception when duplicate_object then null; end $$;

-- ---------- TABEL ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text not null check (char_length(full_name) between 2 and 100),
  email       text,
  avatar_path text,
  role        public.user_role not null default 'anggota',
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint avatar_milik_sendiri check (avatar_path is null or avatar_path like id::text || '/%')
);

-- Hanya boleh ada SATU baris ber-role admin.
create unique index if not exists profiles_satu_admin on public.profiles (role) where role = 'admin';

-- Penanda permanen bahwa admin pertama sudah pernah dibuat.
-- Tetap ada walaupun akun admin dihapus, sehingga pendaftar berikutnya
-- TIDAK otomatis menjadi admin.
create table if not exists public.admin_claim (
  id         boolean primary key default true check (id),
  claimed_at timestamptz not null default now()
);

create table if not exists public.categories (
  id          bigint generated always as identity primary key,
  name        text not null unique check (char_length(name) between 2 and 60),
  description text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.books (
  id           bigint generated always as identity primary key,
  title        text not null check (char_length(title) between 1 and 200),
  author       text not null check (char_length(author) between 1 and 150),
  category_id  bigint references public.categories (id) on delete set null,
  year         int check (year between 0 and 2200),
  stock        int not null default 0 check (stock >= 0),
  description  text,
  cover_path   text,
  borrow_count int not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.borrowings (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  book_id      bigint references public.books (id) on delete set null,
  book_title   text not null,          -- salinan judul agar riwayat tetap utuh
  status       public.borrow_status not null default 'menunggu',
  requested_at timestamptz not null default now(),
  borrowed_at  timestamptz,            -- tanggal peminjaman (saat disetujui)
  due_date     date,                   -- batas pengembalian
  returned_at  timestamptz,            -- tanggal pengembalian
  rejected_at  timestamptz,
  note         text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists borrowings_user_idx on public.borrowings (user_id);
create index if not exists borrowings_status_idx on public.borrowings (status);
create index if not exists books_category_idx on public.books (category_id);
-- Satu anggota tidak bisa punya dua permintaan/pinjaman aktif untuk buku yang sama.
create unique index if not exists borrowings_aktif_unik
  on public.borrowings (user_id, book_id) where status in ('menunggu', 'dipinjam');

-- ---------- FUNGSI BANTU ----------
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists t_profiles_updated on public.profiles;
create trigger t_profiles_updated before update on public.profiles for each row execute function public.set_updated_at();
drop trigger if exists t_categories_updated on public.categories;
create trigger t_categories_updated before update on public.categories for each row execute function public.set_updated_at();
drop trigger if exists t_books_updated on public.books;
create trigger t_books_updated before update on public.books for each row execute function public.set_updated_at();
drop trigger if exists t_borrowings_updated on public.borrowings;
create trigger t_borrowings_updated before update on public.borrowings for each row execute function public.set_updated_at();

-- ---------- PENENTUAN ROLE (ADMIN PERTAMA) ----------
-- "insert ... on conflict do nothing" pada tabel satu baris bersifat atomik:
-- bila dua orang mendaftar bersamaan, hanya satu yang berhasil memasukkan baris.
create or replace function public.buat_profil(p_id uuid, p_email text, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_rows int;
  v_role public.user_role := 'anggota';
  v_name text := left(trim(coalesce(p_name, '')), 100);
begin
  if exists (select 1 from public.profiles where id = p_id) then return; end if;

  if char_length(v_name) < 2 then v_name := 'Pengguna Baru'; end if;

  insert into public.admin_claim (id) values (true) on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 1 then v_role := 'admin'; end if;

  insert into public.profiles (id, email, full_name, role) values (p_id, p_email, v_name, v_role);
end $$;

-- Metadata dari browser hanya dipakai untuk nama. Role TIDAK PERNAH dibaca dari klien.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.buat_profil(new.id, new.email, new.raw_user_meta_data ->> 'full_name');
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.handle_email_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end $$;

drop trigger if exists on_auth_user_email on auth.users;
create trigger on_auth_user_email after update of email on auth.users
  for each row execute function public.handle_email_change();

-- Akun yang sudah ada sebelum skema dipasang (urut dari yang paling lama).
do $$
declare u record;
begin
  for u in select id, email, raw_user_meta_data from auth.users order by created_at loop
    perform public.buat_profil(u.id, u.email, u.raw_user_meta_data ->> 'full_name');
  end loop;
end $$;

-- ---------- TRIGGER INTEGRITAS STOK ----------
-- Buku yang sedang dipinjam tidak boleh dihapus; permintaan yang menunggu ditolak.
create or replace function public.sebelum_hapus_buku()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.borrowings where book_id = old.id and status = 'dipinjam') then
    raise exception 'Buku masih dipinjam. Proses pengembaliannya terlebih dahulu.';
  end if;
  update public.borrowings
     set status = 'ditolak', rejected_at = now(), note = 'Buku dihapus dari katalog'
   where book_id = old.id and status = 'menunggu';
  return old;
end $$;

drop trigger if exists t_books_delete on public.books;
create trigger t_books_delete before delete on public.books
  for each row execute function public.sebelum_hapus_buku();

-- Jika akun anggota dihapus, stok buku yang sedang dipinjamnya dikembalikan.
create or replace function public.sebelum_hapus_profil()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.books b set stock = stock + 1
    from public.borrowings p
   where p.user_id = old.id and p.status = 'dipinjam' and p.book_id = b.id;
  return old;
end $$;

drop trigger if exists t_profiles_delete on public.profiles;
create trigger t_profiles_delete before delete on public.profiles
  for each row execute function public.sebelum_hapus_profil();

-- ---------- ALUR PEMINJAMAN (satu-satunya jalan mengubah borrowings) ----------
create or replace function public.request_borrow(p_book_id bigint)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_book public.books;
  v_id bigint;
begin
  if not exists (select 1 from public.profiles
                  where id = auth.uid() and role = 'anggota' and is_active) then
    raise exception 'Hanya anggota aktif yang dapat meminjam buku.';
  end if;
  select * into v_book from public.books where id = p_book_id;
  if not found then raise exception 'Buku tidak ditemukan.'; end if;
  if v_book.stock < 1 then raise exception 'Stok buku habis.'; end if;

  insert into public.borrowings (user_id, book_id, book_title)
  values (auth.uid(), v_book.id, v_book.title)
  returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'Anda sudah mengajukan atau sedang meminjam buku ini.';
end $$;

create or replace function public.approve_borrowing(p_id bigint, p_days int default 7)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.borrowings;
begin
  if not public.is_admin() then raise exception 'Akses ditolak.'; end if;
  if p_days is null or p_days not between 1 and 60 then
    raise exception 'Lama pinjam harus 1 sampai 60 hari.';
  end if;

  select * into v from public.borrowings where id = p_id for update;
  if not found or v.status <> 'menunggu' then raise exception 'Permintaan sudah diproses.'; end if;
  if not exists (select 1 from public.profiles where id = v.user_id and is_active) then
    raise exception 'Akun anggota sedang dinonaktifkan.';
  end if;

  update public.books set stock = stock - 1, borrow_count = borrow_count + 1
   where id = v.book_id and stock > 0;
  if not found then raise exception 'Stok buku habis.'; end if;

  update public.borrowings
     set status = 'dipinjam', borrowed_at = now(),
         due_date = (now() at time zone 'Asia/Jakarta')::date + p_days
   where id = p_id;
end $$;

create or replace function public.reject_borrowing(p_id bigint, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Akses ditolak.'; end if;
  update public.borrowings
     set status = 'ditolak', rejected_at = now(), note = nullif(left(trim(p_note), 300), '')
   where id = p_id and status = 'menunggu';
  if not found then raise exception 'Permintaan sudah diproses.'; end if;
end $$;

create or replace function public.return_borrowing(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_book bigint;
begin
  if not public.is_admin() then raise exception 'Akses ditolak.'; end if;
  update public.borrowings set status = 'dikembalikan', returned_at = now()
   where id = p_id and status = 'dipinjam'
   returning book_id into v_book;
  if not found then raise exception 'Pinjaman ini tidak sedang aktif.'; end if;
  update public.books set stock = stock + 1 where id = v_book;
end $$;

-- ---------- DATA ANGGOTA (tanpa data sensitif; admin tidak pernah ikut) ----------
-- Kolom email hanya terisi bila pemanggilnya admin.
create or replace function public.list_members(p_id uuid default null)
returns table (
  id uuid, full_name text, avatar_path text, email text, is_active boolean,
  joined_at timestamptz, total_borrowed bigint, active_count bigint
) language sql stable security definer set search_path = '' as $$
  select p.id, p.full_name, p.avatar_path,
         case when public.is_admin() then p.email end,
         p.is_active, p.created_at,
         count(b.id) filter (where b.status in ('dipinjam', 'dikembalikan')),
         count(b.id) filter (where b.status = 'dipinjam')
    from public.profiles p
    left join public.borrowings b on b.user_id = p.id
   where auth.uid() is not null
     and p.role = 'anggota'
     and (p.is_active or public.is_admin())
     and (p_id is null or p.id = p_id)
   group by p.id
   order by 7 desc, p.created_at;
$$;

-- Aktivitas publik: hanya judul, status, dan tanggal (tanpa penolakan/catatan).
create or replace function public.member_activity(p_id uuid)
returns table (book_title text, status public.borrow_status, borrowed_at timestamptz, returned_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select b.book_title, b.status, b.borrowed_at, b.returned_at
    from public.borrowings b
    join public.profiles p on p.id = b.user_id
   where auth.uid() is not null and b.user_id = p_id
     and p.role = 'anggota' and p.is_active
     and b.status in ('dipinjam', 'dikembalikan')
   order by b.borrowed_at desc
   limit 50;
$$;

-- Jumlah peminjaman disetujui per bulan, 6 bulan terakhir (khusus admin).
create or replace function public.borrow_chart()
returns table (bulan date, jumlah bigint)
language sql stable security definer set search_path = '' as $$
  select m::date, count(b.id)
    from generate_series(
           date_trunc('month', now() at time zone 'Asia/Jakarta') - interval '5 months',
           date_trunc('month', now() at time zone 'Asia/Jakarta'),
           interval '1 month') m
    left join public.borrowings b
      on date_trunc('month', b.borrowed_at at time zone 'Asia/Jakarta') = m
   where public.is_admin()
   group by m order by m;
$$;

-- ---------- VIEW KATALOG ----------
create or replace view public.books_view with (security_invoker = true) as
  select b.*, c.name as category_name
    from public.books b left join public.categories c on c.id = b.category_id;

-- ---------- HAK AKSES (GRANT) ----------
revoke all on public.profiles, public.admin_claim, public.categories, public.books,
              public.borrowings, public.books_view from anon, authenticated;

grant select on public.categories, public.books, public.books_view to anon, authenticated;
grant select on public.profiles, public.borrowings to authenticated;
-- Pengguna hanya boleh mengubah nama & foto. Kolom role tidak bisa disentuh.
grant update (full_name, avatar_path) on public.profiles to authenticated;
grant insert, delete on public.categories, public.books to authenticated;
grant update (name, description) on public.categories to authenticated;
grant update (title, author, category_id, year, stock, description, cover_path) on public.books to authenticated;

revoke execute on function
  public.is_admin(), public.set_updated_at(), public.buat_profil(uuid, text, text),
  public.handle_new_user(), public.handle_email_change(),
  public.sebelum_hapus_buku(), public.sebelum_hapus_profil(),
  public.request_borrow(bigint), public.approve_borrowing(bigint, int),
  public.reject_borrowing(bigint, text), public.return_borrowing(bigint),
  public.list_members(uuid), public.member_activity(uuid), public.borrow_chart()
from public, anon, authenticated;

grant execute on function
  public.is_admin(), public.request_borrow(bigint), public.approve_borrowing(bigint, int),
  public.reject_borrowing(bigint, text), public.return_borrowing(bigint),
  public.list_members(uuid), public.member_activity(uuid), public.borrow_chart()
to authenticated;

-- Admin mengaktifkan / menonaktifkan anggota.
create or replace function public.set_member_active(p_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Akses ditolak.'; end if;
  update public.profiles set is_active = p_active where id = p_id and role = 'anggota';
  if not found then raise exception 'Anggota tidak ditemukan.'; end if;
end $$;
revoke execute on function public.set_member_active(uuid, boolean) from public, anon;
grant execute on function public.set_member_active(uuid, boolean) to authenticated;

-- ---------- ROW LEVEL SECURITY ----------
alter table public.profiles    enable row level security;
alter table public.admin_claim enable row level security;   -- tanpa policy = tertutup total
alter table public.categories  enable row level security;
alter table public.books       enable row level security;
alter table public.borrowings  enable row level security;

drop policy if exists profiles_baca on public.profiles;
create policy profiles_baca on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());

drop policy if exists profiles_ubah on public.profiles;
create policy profiles_ubah on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists categories_baca on public.categories;
create policy categories_baca on public.categories for select using (true);
drop policy if exists categories_admin on public.categories;
create policy categories_admin on public.categories for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists books_baca on public.books;
create policy books_baca on public.books for select using (true);
drop policy if exists books_admin on public.books;
create policy books_admin on public.books for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists borrowings_baca on public.borrowings;
create policy borrowings_baca on public.borrowings for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- ---------- STORAGE ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp']),
  ('covers',  'covers',  true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists avatar_milik_sendiri on storage.objects;
create policy avatar_milik_sendiri on storage.objects for all to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists cover_admin on storage.objects;
create policy cover_admin on storage.objects for all to authenticated
  using (bucket_id = 'covers' and public.is_admin())
  with check (bucket_id = 'covers' and public.is_admin());

notify pgrst, 'reload schema';
