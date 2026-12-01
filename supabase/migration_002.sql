-- Migration 002: pengaturan, folder dokumen, bucket Storage, dan batas pinjam dinamis.
-- Aman dijalankan ulang (idempotent) dan tidak mengubah tabel yang sudah ada.

create table if not exists public.settings (
  id int primary key default 1 check (id = 1),
  library_name text not null default 'LIBRIX Library',
  address text, phone text, email text,
  max_loan int not null default 5 check (max_loan between 1 and 50),
  loan_days int not null default 7 check (loan_days between 1 and 90),
  updated_at timestamptz not null default now()
);
insert into public.settings (id) values (1) on conflict do nothing;

create table if not exists public.document_folders (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) > 0),
  created_at timestamptz not null default now()
);
insert into public.document_folders (name) values ('Umum') on conflict do nothing;
insert into public.document_folders (name) select distinct folder from public.documents on conflict do nothing;

create index if not exists documents_folder_idx on public.documents (folder);

do $$ declare t text; begin
  foreach t in array array['settings','document_folders'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists admin_all on public.%I', t);
    execute format('create policy admin_all on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- Batas pinjam kini dibaca dari tabel settings.
create or replace function public.create_borrowing(p_member uuid, p_borrow date, p_due date, p_items jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_max int; v_id uuid; v_item jsonb; v_book uuid; v_qty int; v_active int; v_new int;
begin
  if not is_admin() then raise exception 'Akses ditolak'; end if;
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

-- Storage: cover publik (hanya baca), dokumen privat. Tulis/hapus hanya untuk administrator.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('covers', 'covers', true, 2097152, array['image/jpeg','image/png','image/webp']),
  ('documents', 'documents', false, 10485760, array['application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists librix_covers_admin on storage.objects;
create policy librix_covers_admin on storage.objects for all to authenticated
  using (bucket_id = 'covers' and public.is_admin()) with check (bucket_id = 'covers' and public.is_admin());
drop policy if exists librix_documents_admin on storage.objects;
create policy librix_documents_admin on storage.objects for all to authenticated
  using (bucket_id = 'documents' and public.is_admin()) with check (bucket_id = 'documents' and public.is_admin());
