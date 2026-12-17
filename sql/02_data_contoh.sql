-- OPSIONAL: kategori dan buku contoh. Jalankan setelah 01_skema.sql.
insert into public.categories (name, description) values
  ('Fiksi', 'Novel dan cerita'),
  ('Teknologi', 'Komputer dan pemrograman'),
  ('Sejarah', 'Peristiwa dan tokoh'),
  ('Sains', 'Ilmu pengetahuan'),
  ('Pengembangan Diri', 'Motivasi dan kebiasaan')
on conflict (name) do nothing;

insert into public.books (title, author, category_id, year, stock, description)
select v.title, v.author, c.id, v.year, v.stock, v.description
from (values
  ('Laskar Pelangi', 'Andrea Hirata', 'Fiksi', 2005, 4, 'Kisah sepuluh anak Belitung yang berjuang untuk tetap bersekolah.'),
  ('Bumi Manusia', 'Pramoedya Ananta Toer', 'Fiksi', 1980, 3, 'Kisah Minke di Hindia Belanda pada pergantian abad ke-20.'),
  ('Clean Code', 'Robert C. Martin', 'Teknologi', 2008, 2, 'Panduan menulis kode yang mudah dibaca dan dirawat.'),
  ('Sapiens', 'Yuval Noah Harari', 'Sejarah', 2011, 3, 'Riwayat singkat umat manusia.'),
  ('A Brief History of Time', 'Stephen Hawking', 'Sains', 1988, 2, 'Pengantar tentang alam semesta, waktu, dan lubang hitam.'),
  ('Atomic Habits', 'James Clear', 'Pengembangan Diri', 2018, 5, 'Membangun kebiasaan baik lewat perubahan kecil.')
) as v(title, author, category, year, stock, description)
join public.categories c on c.name = v.category
where not exists (select 1 from public.books b where b.title = v.title);
