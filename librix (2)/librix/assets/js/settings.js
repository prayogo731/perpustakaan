import { db } from './supabase.js';
import { $, escapeHtml, toast, errorState, skeleton } from './utils.js';

const DEFAULTS = { library_name: 'LIBRIX', address: '', phone: '', email: '', max_loan: 5, loan_days: 7 };

export async function fetchSettings() {
  const { data, error } = await db.from('settings').select('*').eq('id', 1).maybeSingle();
  if (error) throw error;
  return { ...DEFAULTS, ...data };
}

export async function applyBranding() {
  const s = await fetchSettings();
  $('.brand .label').textContent = s.library_name;
  document.title = `${s.library_name} — Library Archive System`;
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('librix-theme', theme);
}

const field = (label, name, value = '', attrs = '') => `<label>${label}<input class="input" name="${name}" value="${escapeHtml(value)}" ${attrs}></label>`;

export async function renderSettings(root) {
  root.innerHTML = `<div class="page-head"><h1>Pengaturan</h1></div>${skeleton(6)}`;
  let settings; let user;
  try {
    settings = await fetchSettings();
    user = (await db.auth.getUser()).data.user;
  } catch (err) { root.innerHTML = `<div class="card">${errorState(err)}</div>`; return; }

  const theme = document.documentElement.dataset.theme;
  root.innerHTML = `<div class="page-head"><h1>Pengaturan</h1></div><div class="settings-grid">
    <form class="card stack" data-form="profile" novalidate><h2>Profil administrator</h2>
      ${field('Email', 'email', user.email, 'disabled')}
      ${field('Nama lengkap', 'full_name', user.user_metadata?.full_name || '')}
      ${field('Kata sandi baru (kosongkan jika tidak diganti)', 'password', '', 'type="password" autocomplete="new-password"')}
      <button class="btn primary" type="submit">Simpan profil</button></form>
    <form class="card stack" data-form="library" novalidate><h2>Informasi perpustakaan</h2>
      ${field('Nama perpustakaan *', 'library_name', settings.library_name)}
      ${field('Alamat', 'address', settings.address)}${field('Telepon', 'phone', settings.phone)}${field('Email', 'email', settings.email, 'type="email"')}
      <button class="btn primary" type="submit">Simpan informasi</button></form>
    <form class="card stack" data-form="loan" novalidate><h2>Aturan peminjaman</h2>
      ${field('Maksimal buku per anggota (1–50)', 'max_loan', settings.max_loan, 'type="number" min="1" max="50"')}
      ${field('Lama pinjam standar, hari (1–90)', 'loan_days', settings.loan_days, 'type="number" min="1" max="90"')}
      <button class="btn primary" type="submit">Simpan aturan</button></form>
    <form class="card stack" data-form="theme"><h2>Tema</h2>
      <label>Tampilan<select class="input" name="theme"><option value="light" ${theme === 'light' ? 'selected' : ''}>Terang</option><option value="dark" ${theme === 'dark' ? 'selected' : ''}>Gelap</option></select></label>
      <button class="btn primary" type="submit">Terapkan tema</button></form></div>`;

  const handlers = {
    async profile(f) {
      if (f.password && f.password.length < 8) throw new Error('Kata sandi minimal 8 karakter');
      const update = { data: { full_name: f.full_name.trim() } };
      if (f.password) update.password = f.password;
      const { error } = await db.auth.updateUser(update);
      if (error) throw error;
      $('#adminEmail').textContent = f.full_name.trim() || user.email;
    },
    async library(f) {
      if (!f.library_name.trim()) throw new Error('Nama perpustakaan wajib diisi');
      if (f.email && !/^\S+@\S+\.\S+$/.test(f.email)) throw new Error('Format email tidak valid');
      const { error } = await db.from('settings').upsert({ id: 1, library_name: f.library_name.trim(), address: f.address, phone: f.phone, email: f.email, updated_at: new Date().toISOString() });
      if (error) throw error;
      await applyBranding();
    },
    async loan(f) {
      const maxLoan = Number(f.max_loan); const loanDays = Number(f.loan_days);
      if (!Number.isInteger(maxLoan) || maxLoan < 1 || maxLoan > 50) throw new Error('Maksimal buku harus 1–50');
      if (!Number.isInteger(loanDays) || loanDays < 1 || loanDays > 90) throw new Error('Lama pinjam harus 1–90 hari');
      const { error } = await db.from('settings').upsert({ id: 1, max_loan: maxLoan, loan_days: loanDays, updated_at: new Date().toISOString() });
      if (error) throw error;
    },
    async theme(f) { applyTheme(f.theme); },
  };

  root.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target; const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      await handlers[form.dataset.form](Object.fromEntries(new FormData(form)));
      toast('Pengaturan disimpan');
      if (form.dataset.form === 'profile') form.password.value = '';
    } catch (err) { toast(err.message, 'err'); }
    btn.disabled = false;
  });
}
