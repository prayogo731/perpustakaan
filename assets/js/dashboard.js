import { db } from './supabase.js';
import { $, escapeHtml, formatDate, todayISO, errorState, emptyState, skeleton, icons } from './utils.js';

const count = (q) => q.then(({ count: c, error }) => { if (error) throw error; return c ?? 0; });
const charts = [];

function animateNumber(el, target) {
  const start = performance.now();
  const tick = (now) => {
    const p = Math.min((now - start) / 700, 1);
    el.textContent = Math.round(target * p).toLocaleString('id-ID');
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

const listCard = (title, items, render) =>
  `<div class="card"><h2 style="margin-bottom:8px">${title}</h2>${items.length ? `<ul class="list">${items.map(render).join('')}</ul>` : emptyState('Belum ada data.')}</div>`;

export async function renderDashboard(root) {
  charts.splice(0).forEach((c) => c.destroy());
  root.innerHTML = `<div class="page-head"><h1>Dashboard</h1></div>${skeleton(8)}`;
  try {
    const monthStart = todayISO().slice(0, 8) + '01';
    const head = { count: 'exact', head: true };
    const [books, members, borrowed, month, late, booksAll, loans, logs, cats] = await Promise.all([
      count(db.from('books').select('id', head)),
      count(db.from('members').select('id', head)),
      count(db.from('borrowings').select('id', head).eq('status', 'borrowed')),
      count(db.from('borrowings').select('id', head).gte('borrow_date', monthStart)),
      count(db.from('borrowings').select('id', head).eq('status', 'borrowed').lt('due_date', todayISO())),
      db.from('books').select('title,stock,available,created_at,categories(name)').order('created_at', { ascending: false }),
      db.from('borrowings').select('borrow_date,status,members(full_name),borrowing_items(quantity,books(title))').order('created_at', { ascending: false }).limit(200),
      db.from('activity_logs').select('action,detail,created_at').order('created_at', { ascending: false }).limit(6),
      Promise.resolve(),
    ]);
    for (const r of [booksAll, loans, logs]) if (r.error) throw r.error;

    const available = booksAll.data.reduce((s, b) => s + b.available, 0);
    const stats = [['Total buku', books, 'book-open'], ['Buku tersedia', available, 'library'], ['Sedang dipinjam', borrowed, 'book-marked'],
      ['Anggota', members, 'users'], ['Peminjaman bulan ini', month, 'calendar-check'], ['Terlambat', late, 'alarm-clock']];
    const lowStock = booksAll.data.filter((b) => b.available <= 1).slice(0, 5);

    root.innerHTML = `<div class="page-head"><h1>Dashboard</h1></div>
      <div class="grid stats">${stats.map(([l, , i]) => `<div class="card stat"><span class="ico"><i data-lucide="${i}"></i></span><div><b data-n>0</b><span class="muted">${l}</span></div></div>`).join('')}</div>
      <div class="grid cols-2"><div class="card"><h2>Peminjaman per bulan</h2><div class="chart-box"><canvas id="cMonthly"></canvas></div></div>
        <div class="card"><h2>Distribusi kategori</h2><div class="chart-box"><canvas id="cCats"></canvas></div></div></div>
      <div class="grid cols-2">
        ${listCard('Buku terbaru', booksAll.data.slice(0, 5), (b) => `<li><span>${escapeHtml(b.title)}</span><span class="muted">${formatDate(b.created_at)}</span></li>`)}
        ${listCard('Peminjaman terbaru', loans.data.slice(0, 5), (b) => `<li><span>${escapeHtml(b.members?.full_name)}</span><span class="muted">${escapeHtml(b.borrowing_items[0]?.books?.title || '')}</span></li>`)}
        ${listCard('Stok hampir habis', lowStock, (b) => `<li><span>${escapeHtml(b.title)}</span><span class="badge ${b.available === 0 ? 'bad' : 'warn'}">${b.available}/${b.stock}</span></li>`)}
        ${listCard('Aktivitas administrator', logs.data, (l) => `<li><span>${escapeHtml(l.action)}: ${escapeHtml(l.detail)}</span><span class="muted">${formatDate(l.created_at)}</span></li>`)}
      </div>`;
    root.querySelectorAll('[data-n]').forEach((el, i) => animateNumber(el, stats[i][1]));

    // Peminjaman 6 bulan terakhir dan buku populer dihitung dari 200 transaksi terakhir.
    const months = [...Array(6)].map((_, i) => { const d = new Date(); d.setMonth(d.getMonth() - 5 + i); return d.toISOString().slice(0, 7); });
    const perMonth = months.map((m) => loans.data.filter((l) => l.borrow_date.startsWith(m)).length);
    const catMap = {};
    booksAll.data.forEach((b) => { const n = b.categories?.name || 'Tanpa kategori'; catMap[n] = (catMap[n] || 0) + 1; });
    const text = getComputedStyle(document.body).color;
    charts.push(new Chart($('#cMonthly'), { type: 'bar', data: { labels: months, datasets: [{ data: perMonth, backgroundColor: '#6c5ce7', borderRadius: 6 }] },
      options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0, color: text } }, x: { ticks: { color: text } } } } }));
    charts.push(new Chart($('#cCats'), { type: 'doughnut', data: { labels: Object.keys(catMap), datasets: [{ data: Object.values(catMap), backgroundColor: ['#6c5ce7', '#3b82f6', '#22c1c3', '#f59e0b', '#ef4444', '#10b981', '#ec4899', '#94a3b8'] }] },
      options: { maintainAspectRatio: false, plugins: { legend: { position: 'right', labels: { color: text } } } } }));
    icons();
  } catch (err) { root.innerHTML = `<div class="page-head"><h1>Dashboard</h1></div><div class="card">${errorState(err)}</div>`; }
}
