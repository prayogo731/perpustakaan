import { db } from './supabase.js';
import { $, escapeHtml, formatDate, daysLate, debounce, toast, skeleton, emptyState, errorState, openModal, confirmDialog } from './utils.js';
import { fetchSettings } from './settings.js';

const cover = (b, cls = '') => (b.cover_url ? `<img class="book-cover ${cls}" src="${escapeHtml(b.cover_url)}" alt="Cover ${escapeHtml(b.title)}" loading="lazy">` : `<div class="book-cover ph ${cls}"></div>`);
const availBadge = (b) => `<span class="badge ${b.available === 0 ? 'bad' : ''}">${b.available === 0 ? 'Sedang dipinjam semua' : `Tersedia ${b.available}`}</span>`;

const WEEK_MS = 7 * 864e5;
const isNew = (b) => Date.now() - new Date(b.created_at).getTime() <= WEEK_MS;
const BOOK_COLS = 'id,title,author,publisher,year,shelf,available,stock,cover_url,description,isbn,created_at,categories(name)';
const bookCard = (b) => `<button class="book-card" data-book="${b.id}">${cover(b)}<b>${escapeHtml(b.title)}</b><span class="muted">${escapeHtml(b.author)}</span>
  <span>${isNew(b) ? '<span class="badge warn">Baru</span> ' : ''}${availBadge(b)}</span></button>`;

export async function renderCatalog(root, params) {
  const state = { page: 1, size: 12, q: params.get('q') || '', category: '', avail: '', rows: [], fresh: [] };
  const cfg = await fetchSettings().catch(() => ({ loan_days: 7, max_loan: 5 }));
  const { data: cats } = await db.from('categories').select('id,name').order('name');
  root.innerHTML = `<div class="page-head"><h1>Katalog Buku</h1></div>
    <div class="card" style="margin-bottom:16px"><h2 style="margin-bottom:12px">Buku terbaru (7 hari terakhir)</h2><div id="fresh">${skeleton(2)}</div></div>
    <div class="card"><div class="toolbar"><input class="input" id="q" placeholder="Cari judul, penulis, atau ISBN…" value="${escapeHtml(state.q)}">
      <select class="input" id="cat"><option value="">Semua kategori</option>${(cats || []).map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')}</select>
      <select class="input" id="avail"><option value="">Semua ketersediaan</option><option value="1">Tersedia</option></select></div>
    <div id="grid">${skeleton()}</div><div class="pager" id="pager"></div></div>`;

  async function loadFresh() {
    const since = new Date(Date.now() - WEEK_MS).toISOString();
    const { data, error } = await db.from('books').select(BOOK_COLS).gte('created_at', since).order('created_at', { ascending: false }).limit(12);
    if (error) return ($('#fresh', root).innerHTML = errorState(error));
    state.fresh = data;
    $('#fresh', root).innerHTML = data.length ? `<div class="book-strip">${data.map(bookCard).join('')}</div>` : emptyState('Belum ada buku baru dalam 7 hari terakhir.');
  }

  async function load() {
    $('#grid', root).innerHTML = skeleton();
    try {
      let q = db.from('books').select(BOOK_COLS, { count: 'exact' });
      if (state.q) q = q.or(['title', 'author', 'isbn'].map((c) => `${c}.ilike.%${state.q}%`).join(','));
      if (state.category) q = q.eq('category_id', state.category);
      if (state.avail) q = q.gt('available', 0);
      const from = (state.page - 1) * state.size;
      const { data, count, error } = await q.order('title').range(from, from + state.size - 1);
      if (error) throw error;
      state.rows = data;
      $('#grid', root).innerHTML = data.length ? `<div class="book-grid">${data.map(bookCard).join('')}</div>` : emptyState('Tidak ada buku yang cocok.');
      const pages = Math.max(1, Math.ceil(count / state.size));
      $('#pager', root).innerHTML = `<span>${count} buku · halaman ${state.page} dari ${pages}</span><span class="actions">
        <button class="btn sm" data-prev ${state.page <= 1 ? 'disabled' : ''}>Sebelumnya</button><button class="btn sm" data-next ${state.page >= pages ? 'disabled' : ''}>Berikutnya</button></span>`;
    } catch (err) { $('#grid', root).innerHTML = errorState(err); }
  }

  function showBook(b) {
    const { modal, close } = openModal(`<h2>${escapeHtml(b.title)}</h2><div style="display:flex;gap:16px;flex-wrap:wrap">${cover(b, 'lg')}
      <div class="stack" style="flex:1;min-width:200px"><span>${escapeHtml(b.author)}</span>
      <span class="muted">${escapeHtml(b.publisher || '-')} · ${b.year || '-'} · ${escapeHtml(b.categories?.name || 'Tanpa kategori')}</span>
      <span class="muted">ISBN ${escapeHtml(b.isbn || '-')} · Rak ${escapeHtml(b.shelf || '-')}</span>${availBadge(b)}
      <p>${escapeHtml(b.description || 'Belum ada deskripsi.')}</p></div></div>
      <p class="muted" style="margin-top:12px">Pinjam 1 eksemplar, jatuh tempo ${cfg.loan_days} hari. Maksimal ${cfg.max_loan} buku sekaligus.</p>
      <div class="modal-foot"><button class="btn" data-close>Tutup</button><button class="btn primary" data-borrow ${b.available === 0 ? 'disabled' : ''}>Pinjam buku ini</button></div>`);
    modal.querySelector('[data-close]').onclick = close;
    modal.querySelector('[data-borrow]').onclick = async (e) => {
      if (!(await confirmDialog(`Pinjam "${b.title}" selama ${cfg.loan_days} hari?`))) return;
      e.target.disabled = true;
      const { error } = await db.rpc('member_borrow', { p_book: b.id, p_qty: 1 });
      if (error) { toast(error.message, 'err'); e.target.disabled = false; return; }
      toast('Peminjaman berhasil. Lihat di menu Peminjaman Saya.');
      close(); load(); loadFresh();
    };
  }

  root.addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.matches('[data-prev]')) { state.page--; load(); }
    if (t.matches('[data-next]')) { state.page++; load(); }
    if (t.dataset.book) showBook([...state.rows, ...state.fresh].find((r) => r.id === t.dataset.book));
  });
  $('#q', root).addEventListener('input', debounce((e) => { state.q = e.target.value.trim(); state.page = 1; load(); }));
  $('#cat', root).addEventListener('change', (e) => { state.category = e.target.value; state.page = 1; load(); });
  $('#avail', root).addEventListener('change', (e) => { state.avail = e.target.value; state.page = 1; load(); });
  loadFresh(); load();
}

export async function renderMyLoans(root) {
  root.innerHTML = `<div class="page-head"><h1>Peminjaman Saya</h1></div><div class="card">${skeleton()}</div>`;
  const { data, error } = await db.from('borrowings')
    .select('id,borrow_date,due_date,return_date,status,borrowing_items(quantity,books(title))').order('borrow_date', { ascending: false });
  const card = $('.card', root);
  if (error) return (card.innerHTML = errorState(error));
  if (!data.length) return (card.innerHTML = emptyState('Anda belum pernah meminjam buku.'));
  const active = data.filter((b) => b.status === 'borrowed');
  const late = active.filter((b) => daysLate(b.due_date) > 0).length;
  card.innerHTML = `<p class="muted" style="margin-bottom:12px">${active.length} transaksi aktif${late ? `, ${late} terlambat` : ''}.</p>
    <div class="table-wrap"><table><thead><tr><th>Buku</th><th>Dipinjam</th><th>Jatuh tempo</th><th>Dikembalikan</th><th>Status</th></tr></thead><tbody>${data.map((b) => {
    const days = daysLate(b.due_date);
    const badge = b.status === 'returned' ? '<span class="badge">Dikembalikan</span>' : days ? `<span class="badge bad">Terlambat ${days} hari</span>` : '<span class="badge warn">Dipinjam</span>';
    return `<tr><td>${b.borrowing_items.map((i) => `${escapeHtml(i.books?.title)} ×${i.quantity}`).join(', ')}</td><td>${formatDate(b.borrow_date)}</td><td>${formatDate(b.due_date)}</td><td>${formatDate(b.return_date)}</td><td>${badge}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}

export async function renderProfile(root) {
  const { data: { user } } = await db.auth.getUser();
  const { data: m, error } = await db.from('members').select('*').eq('user_id', user.id).maybeSingle();
  if (error || !m) return (root.innerHTML = `<div class="page-head"><h1>Profil Saya</h1></div><div class="card">${error ? errorState(error) : emptyState('Akun Anda belum terhubung ke data anggota. Hubungi administrator.')}</div>`);
  root.innerHTML = `<div class="page-head"><h1>Profil Saya</h1></div><form class="card stack" id="profileForm" style="max-width:560px" novalidate>
    <p class="muted">NPM <b>${escapeHtml(m.npm || 'belum diisi (hubungi admin)')}</b> · Bergabung ${formatDate(m.joined_at)}</p>
    <label>Email<input class="input" value="${escapeHtml(user.email)}" disabled></label>
    <label>Nama lengkap *<input class="input" name="full_name" value="${escapeHtml(m.full_name)}"></label>
    <label>Telepon<input class="input" name="phone" value="${escapeHtml(m.phone || '')}"></label>
    <label>Alamat<textarea class="input" name="address" rows="3">${escapeHtml(m.address || '')}</textarea></label>
    <label>Kata sandi baru (kosongkan jika tidak diganti)<input class="input" type="password" name="password" autocomplete="new-password"></label>
    <button class="btn primary" type="submit">Simpan profil</button></form>`;
  $('#profileForm', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target)); const btn = e.target.querySelector('[type=submit]');
    if (!f.full_name.trim()) return toast('Nama wajib diisi', 'err');
    if (f.password && f.password.length < 8) return toast('Kata sandi minimal 8 karakter', 'err');
    btn.disabled = true;
    try {
      const { error: rpcErr } = await db.rpc('update_my_profile', { p_name: f.full_name, p_phone: f.phone, p_address: f.address });
      if (rpcErr) throw rpcErr;
      const upd = { data: { full_name: f.full_name.trim() } }; if (f.password) upd.password = f.password;
      const { error: authErr } = await db.auth.updateUser(upd);
      if (authErr) throw authErr;
      $('#adminEmail').textContent = f.full_name.trim(); e.target.password.value = '';
      toast('Profil disimpan');
    } catch (err) { toast(err.message, 'err'); }
    btn.disabled = false;
  });
}
