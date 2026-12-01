-- LIBRIX database schema. Jalankan seluruhnya di Supabase SQL Editor.
create extension if not exists pgcrypto;

create table public.admins (user_id uuid primary key references auth.users(id) on delete cascade);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) > 0),
  created_at timestamptz not null default now()
);

create table public.books (
  id uuid primary key default gen_random_uuid(),
  isbn text unique,
  title text not null check (length(trim(title)) > 0),
  author text not null,
  publisher text,
  year int check (year between 1000 and 2100),
  category_id uuid references public.categories(id) on delete set null,
  description text,
  cover_url text,
  shelf text,
  stock int not null default 1 check (stock >= 0),
  available int not null default 1 check (available >= 0 and available <= stock),
  created_at timestamptz not null default now()
);

create table public.members (
  id uuid primary key default gen_random_uuid(),
  member_no text not null unique,
  full_name text not null,
  email text unique,
  phone text,
  address text,
  status text not null default 'active' check (status in ('active','inactive')),
  joined_at date not null default current_date
);

create table public.borrowings (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete restrict,
  borrow_date date not null default current_date,
  due_date date not null,
  return_date date,
  status text not null default 'borrowed' check (status in ('borrowed','returned')),
  created_at timestamptz not null default now(),
  check (due_date >= borrow_date)
);

create table public.borrowing_items (
  id uuid primary key default gen_random_uuid(),
  borrowing_id uuid not null references public.borrowings(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete restrict,
  quantity int not null check (quantity > 0),
  unique (borrowing_id, book_id)
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  folder text not null default 'Umum',
  storage_path text not null,
  mime_type text,
  size_bytes bigint,
  created_at timestamptz not null default now()
);

create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid default auth.uid(),
  action text not null,
  detail text,
  created_at timestamptz not null default now()
);

create index on public.books (category_id);
create index on public.books (title);
create index on public.borrowings (member_id);
create index on public.borrowings (status, due_date);
create index on public.borrowing_items (book_id);
create index on public.activity_logs (created_at desc);

-- Helper: apakah pengguna saat ini administrator?
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.admins where user_id = auth.uid()) $$;

-- Peminjaman atomik: cek stok, batas pinjam, dan kurangi stok dalam satu transaksi.
create or replace function public.create_borrowing(p_member uuid, p_borrow date, p_due date, p_items jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  max_loan constant int := 5;
  v_id uuid; v_item jsonb; v_book uuid; v_qty int; v_active int; v_new int;
begin
  if not is_admin() then raise exception 'Akses ditolak'; end if;
  if p_due < p_borrow then raise exception 'Tanggal jatuh tempo tidak valid'; end if;
  if not exists (select 1 from members where id = p_member and status = 'active') then
    raise exception 'Anggota tidak ditemukan atau tidak aktif';
  end if;
  select coalesce(sum(bi.quantity),0) into v_active from borrowing_items bi
    join borrowings b on b.id = bi.borrowing_id where b.member_id = p_member and b.status = 'borrowed';
  select coalesce(sum((i->>'quantity')::int),0) into v_new from jsonb_array_elements(p_items) i;
  if v_active + v_new > max_loan then
    raise exception 'Batas pinjam % buku terlampaui (sedang dipinjam: %)', max_loan, v_active;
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

-- Pengembalian atomik: status hanya bisa berubah sekali, sehingga stok tidak bertambah dua kali.
create or replace function public.return_borrowing(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Akses ditolak'; end if;
  update borrowings set status = 'returned', return_date = current_date where id = p_id and status = 'borrowed';
  if not found then raise exception 'Transaksi tidak ditemukan atau sudah dikembalikan'; end if;
  update books b set available = b.available + bi.quantity
    from borrowing_items bi where bi.borrowing_id = p_id and bi.book_id = b.id;
  insert into activity_logs (action, detail) values ('Pengembalian', 'Transaksi ' || p_id);
end $$;

-- Row Level Security: hanya administrator yang terdaftar di tabel admins.
do $$ declare t text; begin
  foreach t in array array['categories','books','members','borrowings','borrowing_items','documents','activity_logs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "admin_all" on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;
alter table public.admins enable row level security;
create policy "self_read" on public.admins for select to authenticated using (user_id = auth.uid());

revoke execute on function public.create_borrowing, public.return_borrowing from anon;

insert into public.categories (name) values
  ('Teknologi'),('Pendidikan'),('Fiksi'),('Sejarah'),('Agama'),('Sains'),('Ekonomi'),('Lainnya');
