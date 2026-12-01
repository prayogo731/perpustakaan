-- Migration 004: NPM (7 digit) untuk anggota, peminjaman mandiri oleh anggota.
-- Jalankan setelah migration_003.sql. Aman dijalankan ulang.

alter table public.members add column if not exists npm text unique check (npm ~ '^[0-9]{7}$');

-- Pendaftaran: NPM wajib 7 digit dan unik; nomor anggota otomatis = NPM.
-- Akun tanpa NPM di metadata (mis. admin yang dibuat lewat dashboard) tidak dibuatkan data anggota.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_npm text := trim(coalesce(new.raw_user_meta_data->>'npm', ''));
  v_name text := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(new.email, '@', 1));
begin
  if v_npm = '' then return new; end if;
  if v_npm !~ '^[0-9]{7}$' then raise exception 'NPM harus 7 digit angka'; end if;
  if exists (select 1 from public.members where npm = v_npm or member_no = v_npm) then
    raise exception 'NPM sudah terdaftar';
  end if;
  begin
    insert into public.members (member_no, npm, full_name, email, user_id) values (v_npm, v_npm, v_name, new.email, new.id);
  exception when unique_violation then
    -- Email sudah dipakai data anggota lain: jangan menautkan ke data orang lain.
    insert into public.members (member_no, npm, full_name, user_id) values (v_npm, v_npm, v_name, new.id);
  end;
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Logika peminjaman tunggal (tanpa cek hak akses); hanya dipanggil oleh fungsi di bawah.
create or replace function public._borrow_core(p_member uuid, p_borrow date, p_due date, p_items jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_max int; v_id uuid; v_item jsonb; v_book uuid; v_qty int; v_active int; v_new int;
begin
  select max_loan into v_max from settings where id = 1;
  v_max := coalesce(v_max, 5);
  if p_due < p_borrow then raise exception 'Tanggal jatuh tempo tidak valid'; end if;
  if not exists (select 1 from members where id = p_member and status = 'active') then
    raise exception 'Anggota tidak ditemukan atau tidak aktif';
  end if;
  select coalesce(sum(bi.quantity),0) into v_active from borrowing_items bi
    join borrowings b on b.id = bi.borrowing_id where b.member_id = p_member and b.status = 'borrowed';
  select coalesce(sum((i->>'quantity')::int),0) into v_new from jsonb_array_elements(p_items) i;
  if v_active + v_new > v_max then
    raise exception 'Batas pinjam % buku terlampaui (sedang dipinjam: %)', v_max, v_active;
  end if;
  insert into borrowings (member_id, borrow_date, due_date) values (p_member, p_borrow, p_due) returning id into v_id;
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_book := (v_item->>'book_id')::uuid; v_qty := (v_item->>'quantity')::int;
    update books set available = available - v_qty where id = v_book and v_qty > 0 and available >= v_qty;
    if not found then raise exception 'Stok buku tidak mencukupi'; end if;
    insert into borrowing_items (borrowing_id, book_id, quantity) values (v_id, v_book, v_qty);
  end loop;
  insert into activity_logs (action, detail) values ('Peminjaman', 'Transaksi ' || v_id);
  return v_id;
end $$;
revoke execute on function public._borrow_core(uuid, date, date, jsonb) from public, anon, authenticated;

-- Admin: meminjamkan atas nama anggota mana pun (tanggal bebas).
create or replace function public.create_borrowing(p_member uuid, p_borrow date, p_due date, p_items jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Akses ditolak'; end if;
  return public._borrow_core(p_member, p_borrow, p_due, p_items);
end $$;

-- Anggota: hanya meminjam untuk dirinya sendiri; tanggal dan jatuh tempo ditentukan sistem.
create or replace function public.member_borrow(p_book uuid, p_qty int default 1)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_member uuid := public.my_member_id(); v_days int;
begin
  if auth.uid() is null then raise exception 'Silakan masuk terlebih dahulu'; end if;
  if v_member is null then raise exception 'Akun belum terhubung ke data anggota (NPM). Hubungi administrator.'; end if;
  if coalesce(p_qty, 0) < 1 then raise exception 'Jumlah minimal 1'; end if;
  if exists (select 1 from borrowings where member_id = v_member and status = 'borrowed' and due_date < current_date) then
    raise exception 'Anda masih memiliki buku yang terlambat dikembalikan';
  end if;
  select loan_days into v_days from settings where id = 1;
  return public._borrow_core(v_member, current_date, current_date + coalesce(v_days, 7),
    jsonb_build_array(jsonb_build_object('book_id', p_book, 'quantity', p_qty)));
end $$;
revoke execute on function public.member_borrow(uuid, int) from public, anon;
grant execute on function public.member_borrow(uuid, int) to authenticated;
-- Pengembalian, pengeditan data, berkas, laporan, dan pengaturan tetap khusus admin.
