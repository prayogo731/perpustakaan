import { db } from './supabase.js';
import { $, escapeHtml, formatDate, todayISO, addDays, toast, skeleton, emptyState, errorState, icons } from './utils.js';
import { fetchSettings } from './settings.js';

export async function renderBorrowings(root) {
  root.innerHTML = `<div class="page-head"><h1>Peminjaman</h1></div>
    <div class="card" style="margin-bottom:16px"><h2 style="margin-bottom:14px">Transaksi baru</h2>
      <form id="loanForm" class="form-grid" novalidate>
        <label>Anggota *<select class="input" name="member" id="memberSel"></select></label>
        <label>Buku *<select class="input" name="book" id="bookSel"></select></label>
        <label>Jumlah *<input class="input" type="number" name="qty" min="1" value="1"></label>
        <label>Tanggal pinjam *<input class="input" type="date" name="borrow" value="${todayISO()}"></label>
        <label>Jatuh tempo *<input class="input" type="date" name="due" value="${addDays(todayISO(), 7)}"></label>
        <div style="align-self:end"><button class="btn primary" type="submit">Simpan peminjaman</button></div>
      </form></div>
    <div class="card"><h2 style="margin-bottom:8px">Riwayat terbaru</h2><div id="history">${skeleton()}</div></div>`;

  async function loadForm() {
    const [{ data: members }, { data: books }] = await Promise.all([
      db.from('members').select('id,full_name,member_no').eq('status', 'active').order('full_name'),
      db.from('books').select('id,title,available').gt('available', 0).order('title'),
    ]);
    $('#memberSel', root).innerHTML = '<option value="">Pilih anggota…</option>' + (members || []).map((m) => `<option value="${m.id}">${escapeHtml(m.member_no)} — ${escapeHtml(m.full_name)}</option>`).join('');
    $('#bookSel', root).innerHTML = '<option value="">Pilih buku…</option>' + (books || []).map((b) => `<option value="${b.id}">${escapeHtml(b.title)} (tersedia ${b.available})</option>`).join('');
  }

  async function loadHistory() {
    const { data, error } = await db.from('borrowings')
      .select('id,borrow_date,due_date,status,members(full_name),borrowing_items(quantity,books(title))')
      .order('created_at', { ascending: false }).limit(10);
    const box = $('#history', root);
    if (error) return (box.innerHTML = errorState(error));
    if (!data.length) return (box.innerHTML = emptyState('Belum ada transaksi peminjaman.'));
    box.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Anggota</th><th>Buku</th><th>Pinjam</th><th>Jatuh tempo</th><th>Status</th></tr></thead><tbody>${data.map((b) =>
      `<tr><td>${escapeHtml(b.members?.full_name)}</td><td>${b.borrowing_items.map((i) => `${escapeHtml(i.books?.title)} ×${i.quantity}`).join(', ')}</td>
      <td>${formatDate(b.borrow_date)}</td><td>${formatDate(b.due_date)}</td><td><span class="badge ${b.status === 'returned' ? '' : 'warn'}">${b.status === 'returned' ? 'Dikembalikan' : 'Dipinjam'}</span></td></tr>`).join('')}</tbody></table></div>`;
  }

  $('#loanForm', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    if (!f.member || !f.book) return toast('Pilih anggota dan buku terlebih dahulu', 'err');
    if (!(Number(f.qty) >= 1)) return toast('Jumlah minimal 1', 'err');
    if (f.due < f.borrow) return toast('Jatuh tempo tidak boleh sebelum tanggal pinjam', 'err');
    const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
    const { error } = await db.rpc('create_borrowing', {
      p_member: f.member, p_borrow: f.borrow, p_due: f.due, p_items: [{ book_id: f.book, quantity: Number(f.qty) }],
    });
    btn.disabled = false;
    if (error) return toast(error.message, 'err');
    toast('Peminjaman berhasil disimpan');
    e.target.reset(); await Promise.all([loadForm(), loadHistory()]);
  });
  fetchSettings().then((cfg) => {
    $('[name=due]', root).value = addDays(todayISO(), cfg.loan_days);
    $('#loanForm h2, .card h2', root).insertAdjacentHTML('afterend', `<p class="muted" style="margin-bottom:12px">Maksimal ${cfg.max_loan} buku per anggota, lama pinjam standar ${cfg.loan_days} hari.</p>`);
  }).catch(() => {});
  icons();
  try { await Promise.all([loadForm(), loadHistory()]); } catch (err) { $('#history', root).innerHTML = errorState(err); }
}
