-- Migration 003: pendaftaran anggota mandiri dan akses baca terbatas untuk anggota.
-- Jalankan setelah migration_002.sql. Aman dijalankan ulang.

alter table public.members add column if not exists user_id uuid unique references auth.users(id) on delete set null;
create sequence if not exists public.member_no_seq;

-- ID anggota milik pengguna yang sedang login (null jika admin/bukan anggota).
create or replace function public.my_member_id() returns uuid
language sql stable security definer set search_path = public as
$$ select id from public.members where user_id = auth.uid() $$;

-- Setiap akun baru otomatis menjadi anggota biasa. Akun TIDAK pernah otomatis menjadi admin.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_no text := 'M' || to_char(now(), 'YYMM') || lpad(nextval('public.member_no_seq')::text, 4, '0');
  v_name text := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(new.email, '@', 1));
begin
  begin
    insert into public.members (member_no, full_name, email, user_id) values (v_no, v_name, new.email, new.id);
  exception when unique_violation then
    -- Email sudah dipakai data anggota lain: buat anggota baru tanpa email, jangan menautkan ke data orang lain.
    insert into public.members (member_no, full_name, user_id) values (v_no, v_name, new.id);
  end;
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Anggota hanya boleh mengubah nama, telepon, dan alamat miliknya (bukan status atau nomor anggota).
create or replace function public.update_my_profile(p_name text, p_phone text, p_address text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if length(trim(coalesce(p_name, ''))) = 0 then raise exception 'Nama wajib diisi'; end if;
  update public.members set full_name = trim(p_name), phone = nullif(trim(p_phone), ''), address = nullif(trim(p_address), '')
    where user_id = auth.uid();
  if not found then raise exception 'Akun belum terhubung ke data anggota. Hubungi administrator.'; end if;
end $$;
revoke execute on function public.update_my_profile(text, text, text) from public, anon;
grant execute on function public.update_my_profile(text, text, text) to authenticated;

-- Policy tambahan (digabung OR dengan policy admin_all): anggota hanya membaca.
drop policy if exists member_read_books on public.books;
create policy member_read_books on public.books for select to authenticated using (true);
drop policy if exists member_read_categories on public.categories;
create policy member_read_categories on public.categories for select to authenticated using (true);
drop policy if exists member_read_settings on public.settings;
create policy member_read_settings on public.settings for select to authenticated using (true);
drop policy if exists member_read_self on public.members;
create policy member_read_self on public.members for select to authenticated using (user_id = auth.uid());
drop policy if exists member_read_own_borrowings on public.borrowings;
create policy member_read_own_borrowings on public.borrowings for select to authenticated using (member_id = public.my_member_id());
drop policy if exists member_read_own_items on public.borrowing_items;
create policy member_read_own_items on public.borrowing_items for select to authenticated
  using (borrowing_id in (select id from public.borrowings where member_id = public.my_member_id()));
-- documents, activity_logs, admins, dan semua operasi tulis tetap khusus admin.
