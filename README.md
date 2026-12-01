# LIBRIX — Library Archive System

Aplikasi web perpustakaan (HTML, CSS, JavaScript vanilla, Supabase). Tanpa build step.

## Fitur
Dashboard, Data Buku (dengan cover), Kategori, Anggota, Peminjaman, Pengembalian, Sistem Berkas (Supabase Storage), Laporan + ekspor CSV, dan Pengaturan.

## 1. Siapkan Supabase
1. Buat project di https://supabase.com/dashboard.
2. **SQL Editor → New query**: jalankan seluruh `supabase/database.sql`, lalu query baru berisi `supabase/migration_002.sql`, kemudian `supabase/migration_003.sql` (pendaftaran anggota) dan `supabase/migration_004.sql` (NPM dan peminjaman mandiri). (Migration aman dijalankan ulang dan tidak mengubah tabel lama.)
3. **Project Settings → API**: salin **Project URL** dan **anon public key** ke `assets/js/supabase.js`. Jangan pernah memakai `service_role` key di frontend.
4. Periksa **Storage**: bucket `covers` (publik, hanya untuk cover) dan `documents` (privat) harus sudah ada setelah migration.

## 2. Akun administrator
1. **Authentication → Providers → Email**: biarkan *Allow new users to sign up* aktif (untuk pendaftaran anggota). Disarankan mengaktifkan *Confirm email* dan CAPTCHA di **Authentication → Attack Protection** agar tidak dibanjiri akun palsu.
2. **Authentication → Users → Add user** (centang auto-confirm).
3. Daftarkan sebagai admin:
   ```sql
   insert into public.admins (user_id) select id from auth.users where email = 'admin@contoh.com';
   ```
Hanya akun di tabel `admins` yang dapat membaca/menulis tabel maupun file Storage.

## Peran pengguna
- **Anggota biasa**: mendaftar sendiri lewat tab *Daftar anggota* di halaman login. Pendaftaran **wajib mengisi NPM 7 digit angka** yang unik (satu NPM = satu akun); NPM otomatis menjadi nomor anggota. Anggota dapat melihat katalog dan **daftar buku baru 7 hari terakhir**, **meminjam buku sendiri** (jatuh tempo dan batas pinjam mengikuti Pengaturan; tidak bisa meminjam bila masih ada buku terlambat), melihat riwayatnya, dan mengubah nama/telepon/alamat/kata sandi miliknya. Anggota tidak dapat mengubah NPM, mengembalikan buku, atau mengedit data apa pun.
- **Administrator**: satu-satunya peran yang dapat mengelola buku, kategori, anggota, peminjaman, pengembalian, berkas, laporan, dan pengaturan. Admin tidak dapat dibuat lewat pendaftaran; jadikan sebuah akun admin hanya dengan SQL `insert into public.admins ...` di atas. Mencabut akses: `delete from public.admins where user_id = '<uuid>';`.
- Akun yang dibuat lewat dashboard Supabase tanpa NPM tidak dibuatkan data anggota (cocok untuk akun admin). Anggota lama yang belum punya NPM dapat diisi NPM-nya oleh admin di halaman Anggota. Pengembalian buku tetap dilakukan admin.
- Pembatasan dijaga oleh RLS di database, bukan hanya oleh tampilan menu.

## 3. Jalankan lokal
Buka folder `librix` di VS Code → **Go Live**, atau `python3 -m http.server 5500` lalu buka http://localhost:5500.

## 4. Keamanan
- RLS aktif di semua tabel; semua policy memakai `is_admin()`. Pengguna anonim tidak dapat membaca data.
- Fungsi `create_borrowing` / `return_borrowing` memeriksa `is_admin()` dan tidak dapat dipanggil oleh `anon`.
- `documents` privat: file dibuka lewat signed URL yang kedaluwarsa dalam 5 menit.
- `covers` publik karena hanya berisi gambar sampul; penulisan dan penghapusan tetap hanya untuk admin.
- Batas ukuran dan tipe file dijaga di UI **dan** di konfigurasi bucket (2 MB cover, 10 MB dokumen).

## 5. Cara menguji
0. **Anggota**: daftar akun baru di tab *Daftar anggota* (konfirmasi email bila diaktifkan), masuk, dan pastikan hanya menu Katalog, Peminjaman Saya, dan Profil yang muncul. Buka sebuah buku di Katalog → **Pinjam buku ini**; stok berkurang dan transaksi muncul di Peminjaman Saya. Tambahkan buku baru sebagai admin dan pastikan muncul di *Buku terbaru (7 hari terakhir)*. Coba daftar dengan NPM yang sama dua kali: harus ditolak.
1. **Kategori/Anggota/Buku**: tambah, edit, hapus. Pada buku, pilih gambar cover: pratinjau tampil sebelum disimpan, lalu muncul sebagai thumbnail di tabel.
2. **Pengaturan → Aturan peminjaman**: ubah maksimal buku menjadi 2. Di **Peminjaman**, pinjam 3 buku untuk satu anggota: harus ditolak.
3. **Peminjaman → Pengembalian**: stok berkurang lalu kembali; transaksi yang sama tidak dapat dikembalikan dua kali.
4. **Sistem Berkas**: buat folder, unggah PDF/DOCX/gambar, cari, filter folder, pratinjau PDF, unduh, hapus.
5. **Laporan**: pilih jenis, rentang tanggal, kategori, lalu **Ekspor CSV** dan buka di Excel/Sheets.
6. **Pengaturan**: ubah nama perpustakaan (sidebar ikut berubah), profil, dan tema.

## Struktur
`assets/js/` — `app.js` (router, login), `crud.js` (tabel CRUD bersama), `books.js`, `categories.js`, `members.js`, `borrowings.js`, `returns.js`, `documents.js`, `reports.js`, `settings.js`, `member.js` (portal anggota), `dashboard.js`, `utils.js`, `supabase.js`.
