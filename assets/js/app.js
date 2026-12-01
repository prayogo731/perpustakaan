import { db } from './supabase.js';
import { $, formatDate, toast, icons } from './utils.js';
import { renderDashboard } from './dashboard.js';
import { renderBooks } from './books.js';
import { renderCategories } from './categories.js';
import { renderMembers } from './members.js';
import { renderBorrowings } from './borrowings.js';
import { renderReturns } from './returns.js';
import { renderDocuments } from './documents.js';
import { renderReports } from './reports.js';
import { renderSettings, applyBranding } from './settings.js';
import { renderCatalog, renderMyLoans, renderProfile } from './member.js';

// Menu hanya pembatas tampilan; keamanan sebenarnya dijaga oleh RLS di database.
const adminRoutes = {
  dashboard: { title: 'Dashboard', icon: 'layout-dashboard', render: renderDashboard },
  buku: { title: 'Data Buku', icon: 'book-open', render: renderBooks },
  kategori: { title: 'Kategori Buku', icon: 'tags', render: renderCategories },
  anggota: { title: 'Anggota', icon: 'users', render: renderMembers },
  peminjaman: { title: 'Peminjaman', icon: 'book-marked', render: renderBorrowings },
  pengembalian: { title: 'Pengembalian', icon: 'undo-2', render: renderReturns },
  dokumen: { title: 'Sistem Berkas', icon: 'folder-archive', render: renderDocuments },
  laporan: { title: 'Laporan', icon: 'bar-chart-3', render: renderReports },
  pengaturan: { title: 'Pengaturan', icon: 'settings', render: renderSettings },
};
const memberRoutes = {
  katalog: { title: 'Katalog Buku', icon: 'book-open', render: renderCatalog },
  saya: { title: 'Peminjaman Saya', icon: 'book-marked', render: renderMyLoans },
  profil: { title: 'Profil Saya', icon: 'user-round', render: renderProfile },
};
let routes = adminRoutes;
let defaultRoute = 'dashboard';

function navigate() {
  const [path, query] = (location.hash.slice(2) || defaultRoute).split('?');
  const key = routes[path] ? path : defaultRoute;
  $('#nav').querySelectorAll('.nav-item').forEach((a) => a.classList.toggle('active', a.dataset.route === key));
  $('#crumbs').innerHTML = `LIBRIX / <b>${routes[key].title}</b>`;
  const view = $('#view');
  const fresh = view.cloneNode(false); // lepaskan listener lama sebelum render ulang
  fresh.className = 'view';
  view.replaceWith(fresh);
  routes[key].render(fresh, new URLSearchParams(query || ''));
  document.body.classList.remove('open');
}

function setupShell(user) {
  const name = user.user_metadata?.full_name || user.email;
  $('#nav').innerHTML = Object.entries(routes).map(([k, r]) =>
    `<a class="nav-item" href="#/${k}" data-route="${k}" data-tip="${r.title}"><i data-lucide="${r.icon}"></i><span class="label">${r.title}</span></a>`).join('');
  $('#adminEmail').textContent = name;
  $('#avatar').textContent = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  $('#today').textContent = formatDate(new Date());
  applyBranding().catch(() => {});
  icons();
  navigate();
}

async function start() {
  const { data: { session } } = await db.auth.getSession();
  const show = (logged) => { $('#login').classList.toggle('hidden', logged); $('#shell').classList.toggle('hidden', !logged); };
  if (!session) return show(false);
  const { data: isAdmin } = await db.rpc('is_admin');
  routes = isAdmin ? adminRoutes : memberRoutes;
  defaultRoute = isAdmin ? 'dashboard' : 'katalog';
  document.body.dataset.role = isAdmin ? 'admin' : 'member';
  show(true);
  setupShell(session.user);
}

function switchAuth(mode) {
  $('#loginForm').classList.toggle('hidden', mode !== 'login');
  $('#registerForm').classList.toggle('hidden', mode !== 'register');
  document.querySelectorAll('[data-auth]').forEach((b) => b.classList.toggle('active', b.dataset.auth === mode));
}
document.querySelectorAll('[data-auth]').forEach((b) => b.addEventListener('click', () => switchAuth(b.dataset.auth)));

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const { email, password } = Object.fromEntries(new FormData(e.target));
  const { error } = await db.auth.signInWithPassword({ email: email.trim(), password });
  if (error) {
    const message = /not confirmed/i.test(error.message)
      ? 'Email belum dikonfirmasi. Periksa email Anda atau minta admin mengonfirmasi.'
      : /invalid login/i.test(error.message)
        ? 'Email atau kata sandi salah'
        : error.message;
    return toast(message, 'err');
  }
  e.target.reset();
  start();
});

$('#registerForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  if (!/^\d{7}$/.test(f.npm.trim())) return toast('NPM harus 7 digit angka', 'err');
  if (!f.full_name.trim()) return toast('Nama lengkap wajib diisi', 'err');
  if (f.password.length < 8) return toast('Kata sandi minimal 8 karakter', 'err');
  if (f.password !== f.confirm) return toast('Konfirmasi kata sandi tidak cocok', 'err');
  const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
  const { data, error } = await db.auth.signUp({
    email: f.email.trim(),
    password: f.password,
    options: {
      // Link konfirmasi email kembali ke alamat tempat orang mendaftar.
      emailRedirectTo: location.origin + location.pathname,
      data: { full_name: f.full_name.trim(), npm: f.npm.trim() },
    },
  });
  btn.disabled = false;
  if (error) return toast(/database error/i.test(error.message) ? 'Pendaftaran gagal: NPM sudah terdaftar atau tidak valid' : error.message, 'err');
  if (data.user?.identities?.length === 0) return toast('Email ini sudah terdaftar. Silakan masuk.', 'err');
  e.target.reset();
  if (data.session) { toast('Akun berhasil dibuat'); start(); }
  else { toast('Pendaftaran berhasil. Periksa email Anda untuk konfirmasi, lalu masuk.'); switchAuth('login'); }
});

$('#logoutBtn').onclick = async () => { await db.auth.signOut(); location.hash = ''; switchAuth('login'); start(); };
$('#collapseBtn').onclick = () => document.body.classList.toggle('collapsed');
$('#menuBtn').onclick = () => document.body.classList.add('open');
$('#scrim').onclick = () => document.body.classList.remove('open');
$('#globalSearch').addEventListener('submit', (e) => {
  e.preventDefault();
  const target = document.body.dataset.role === 'admin' ? 'buku' : 'katalog';
  location.hash = `#/${target}?q=${encodeURIComponent($('#globalQ').value.trim())}`;
});
$('#themeBtn').onclick = () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next; localStorage.setItem('librix-theme', next);
  if (location.hash.includes('dashboard') || !location.hash) navigate();
};
document.documentElement.dataset.theme = localStorage.getItem('librix-theme') || 'light';
window.addEventListener('hashchange', () => { if (!$('#shell').classList.contains('hidden')) navigate(); });
start();