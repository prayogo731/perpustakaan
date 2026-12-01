import { db } from './supabase.js';
import { $, escapeHtml, formatDate, daysLate, debounce, toast, skeleton, emptyState, errorState, confirmDialog } from './utils.js';

export async function renderReturns(root) {
  root.innerHTML = `<div class="page-head"><h1>Pengembalian</h1></div>
    <div class="card"><div class="toolbar"><input class="input" id="q" placeholder="Cari nama anggota atau judul buku…"></div><div id="list">${skeleton()}</div></div>`;
  let rows = [];

  function draw() {
    const q = $('#q', root).value.trim().toLowerCase();
    const shown = rows.filter((b) => !q || `${b.members?.full_name} ${b.borrowing_items.map((i) => i.books?.title).join(' ')}`.toLowerCase().includes(q));
    $('#list', root).innerHTML = !shown.length ? emptyState(rows.length ? 'Tidak ada hasil yang cocok.' : 'Tidak ada buku yang sedang dipinjam.')
      : `<div class="table-wrap"><table><thead><tr><th>Anggota</th><th>Buku</th><th>Jatuh tempo</th><th>Keterlambatan</th><th></th></tr></thead><tbody>${shown.map((b) => {
        const late = daysLate(b.due_date);
        return `<tr><td>${escapeHtml(b.members?.full_name)}</td><td>${b.borrowing_items.map((i) => `${escapeHtml(i.books?.title)} ×${i.quantity}`).join(', ')}</td>
        <td>${formatDate(b.due_date)}</td><td>${late ? `<span class="badge bad">${late} hari</span>` : '<span class="badge">Tepat waktu</span>'}</td>
        <td><button class="btn sm primary" data-return="${b.id}">Kembalikan</button></td></tr>`;
      }).join('')}</tbody></table></div>`;
  }

  async function load() {
    const { data, error } = await db.from('borrowings')
      .select('id,due_date,members(full_name),borrowing_items(quantity,books(title))').eq('status', 'borrowed').order('due_date');
    if (error) return ($('#list', root).innerHTML = errorState(error));
    rows = data; draw();
  }

  root.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-return]'); if (!btn) return;
    if (!(await confirmDialog('Tandai transaksi ini sebagai sudah dikembalikan?'))) return;
    btn.disabled = true;
    const { error } = await db.rpc('return_borrowing', { p_id: btn.dataset.return });
    if (error) { toast(error.message, 'err'); btn.disabled = false; return; }
    toast('Buku berhasil dikembalikan'); load();
  });
  $('#q', root).addEventListener('input', debounce(draw, 200));
  load();
}
