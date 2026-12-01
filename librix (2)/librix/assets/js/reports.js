import { db } from './supabase.js';
import { $, escapeHtml, formatDate, todayISO, addDays, toast, skeleton, emptyState, errorState } from './utils.js';

const LIMIT = 5000;
const dayDiff = (from, to) => Math.max(0, Math.floor((new Date(to) - new Date(from)) / 864e5));
const LOAN_SELECT = 'id,borrow_date,due_date,return_date,status,members(member_no,full_name),borrowing_items(quantity,books(title,category_id,categories(name)))';

// Satu baris per buku dalam transaksi; filter kategori diterapkan pada buku.
function flattenLoans(data, category, extra = {}) {
  return data.flatMap((b) => b.borrowing_items
    .filter((i) => !category || i.books?.category_id === category)
    .map((i) => ({
      'No. anggota': b.members?.member_no, Anggota: b.members?.full_name, Buku: i.books?.title, Kategori: i.books?.categories?.name || '-',
      Jumlah: i.quantity, 'Tanggal pinjam': b.borrow_date, 'Jatuh tempo': b.due_date, 'Tanggal kembali': b.return_date || '-', ...extra.fn?.(b),
    })));
}

const REPORTS = {
  books: { label: 'Laporan buku', async load({ from, to, category }) {
    let q = db.from('books').select('isbn,title,author,publisher,year,shelf,stock,available,created_at,categories(name)').order('title').limit(LIMIT);
    if (category) q = q.eq('category_id', category);
    if (from) q = q.gte('created_at', from);
    if (to) q = q.lte('created_at', `${to}T23:59:59`);
    const { data, error } = await q; if (error) throw error;
    return data.map((b) => ({ ISBN: b.isbn, Judul: b.title, Penulis: b.author, Penerbit: b.publisher, Tahun: b.year, Kategori: b.categories?.name || '-',
      Rak: b.shelf, Stok: b.stock, Tersedia: b.available, 'Tanggal ditambahkan': b.created_at.slice(0, 10) }));
  } },
  members: { label: 'Laporan anggota', async load({ from, to }) {
    let q = db.from('members').select('*').order('full_name').limit(LIMIT);
    if (from) q = q.gte('joined_at', from);
    if (to) q = q.lte('joined_at', to);
    const { data, error } = await q; if (error) throw error;
    return data.map((m) => ({ 'No. anggota': m.member_no, Nama: m.full_name, Email: m.email, Telepon: m.phone, Alamat: m.address,
      Bergabung: m.joined_at, Status: m.status === 'active' ? 'Aktif' : 'Nonaktif' }));
  } },
  loans: { label: 'Laporan peminjaman', async load({ from, to, category }) {
    let q = db.from('borrowings').select(LOAN_SELECT).order('borrow_date', { ascending: false }).limit(LIMIT);
    if (from) q = q.gte('borrow_date', from);
    if (to) q = q.lte('borrow_date', to);
    const { data, error } = await q; if (error) throw error;
    return flattenLoans(data, category, { fn: (b) => ({ Status: b.status === 'returned' ? 'Dikembalikan' : 'Dipinjam' }) });
  } },
  returns: { label: 'Laporan pengembalian', async load({ from, to, category }) {
    let q = db.from('borrowings').select(LOAN_SELECT).eq('status', 'returned').order('return_date', { ascending: false }).limit(LIMIT);
    if (from) q = q.gte('return_date', from);
    if (to) q = q.lte('return_date', to);
    const { data, error } = await q; if (error) throw error;
    return flattenLoans(data, category, { fn: (b) => ({ 'Terlambat (hari)': dayDiff(b.due_date, b.return_date) }) });
  } },
  late: { label: 'Laporan keterlambatan', async load({ from, to, category }) {
    let q = db.from('borrowings').select(LOAN_SELECT).lt('due_date', todayISO()).order('due_date').limit(LIMIT);
    if (from) q = q.gte('due_date', from);
    if (to) q = q.lte('due_date', to);
    const { data, error } = await q; if (error) throw error;
    const late = data.filter((b) => (b.return_date || todayISO()) > b.due_date);
    return flattenLoans(late, category, { fn: (b) => ({ Status: b.status === 'returned' ? 'Dikembalikan terlambat' : 'Belum kembali',
      'Terlambat (hari)': dayDiff(b.due_date, b.return_date || todayISO()) }) });
  } },
};

// Sel yang diawali = + - @ diberi tanda kutip agar tidak dieksekusi sebagai rumus di Excel.
function toCsv(rows) {
  const heads = Object.keys(rows[0]);
  const esc = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '\ufeff' + [heads, ...rows.map((r) => heads.map((h) => r[h]))].map((r) => r.map(esc).join(',')).join('\r\n');
}

function download(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click(); URL.revokeObjectURL(url);
}

export async function renderReports(root) {
  let rows = [];
  const { data: cats } = await db.from('categories').select('id,name').order('name');
  root.innerHTML = `<div class="page-head"><h1>Laporan</h1><button class="btn primary" id="export" disabled>Ekspor CSV</button></div>
    <div class="card"><div class="toolbar">
      <select class="input" id="type">${Object.entries(REPORTS).map(([k, r]) => `<option value="${k}">${r.label}</option>`).join('')}</select>
      <label class="muted">Dari<input class="input" type="date" id="from" value="${addDays(todayISO(), -30)}"></label>
      <label class="muted">Sampai<input class="input" type="date" id="to" value="${todayISO()}"></label>
      <select class="input" id="cat"><option value="">Semua kategori</option>${(cats || []).map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')}</select>
      <button class="btn" id="run">Tampilkan</button></div>
      <p class="muted" id="hint" style="margin-bottom:8px"></p><div id="result"></div></div>`;

  async function run() {
    const type = $('#type', root).value;
    const from = $('#from', root).value; const to = $('#to', root).value;
    if (from && to && from > to) return toast('Tanggal awal tidak boleh setelah tanggal akhir', 'err');
    $('#result', root).innerHTML = skeleton();
    $('#export', root).disabled = true;
    try {
      rows = await REPORTS[type].load({ from, to, category: $('#cat', root).value });
      $('#hint', root).textContent = `${rows.length} baris${rows.length >= LIMIT ? ` (dibatasi ${LIMIT} baris pertama)` : ''}`;
      if (!rows.length) return ($('#result', root).innerHTML = emptyState('Tidak ada data pada rentang tanggal dan kategori ini.'));
      const heads = Object.keys(rows[0]);
      $('#result', root).innerHTML = `<div class="table-wrap"><table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.slice(0, 200).map((r) =>
        `<tr>${heads.map((h) => `<td>${escapeHtml(/^\d{4}-\d{2}-\d{2}$/.test(r[h]) ? formatDate(r[h]) : r[h])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
        + (rows.length > 200 ? '<p class="muted" style="margin-top:8px">Tabel menampilkan 200 baris pertama; file CSV memuat semua baris.</p>' : '');
      $('#export', root).disabled = false;
    } catch (err) { $('#result', root).innerHTML = errorState(err); }
  }

  $('#run', root).onclick = run;
  ['type', 'from', 'to', 'cat'].forEach((id) => $(`#${id}`, root).addEventListener('change', run));
  $('#export', root).onclick = () => {
    if (!rows.length) return;
    download(`librix-${$('#type', root).value}-${todayISO()}.csv`, toCsv(rows));
    toast('File CSV diunduh');
  };
  run();
}
