export const $ = (sel, root = document) => root.querySelector(sel);

export const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const formatDate = (value) =>
  value ? new Date(value).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-';

export const todayISO = () => new Date().toISOString().slice(0, 10);

export const addDays = (iso, days) => {
  const d = new Date(iso);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

export const daysLate = (dueISO) => Math.max(0, Math.floor((new Date(todayISO()) - new Date(dueISO)) / 864e5));

export const debounce = (fn, wait = 300) => {
  let timer;
  return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), wait); };
};

export const icons = () => window.lucide?.createIcons();

export function toast(message, type = 'ok') {
  const node = document.createElement('div');
  node.className = `toast ${type === 'ok' ? '' : 'err'}`;
  node.textContent = message;
  $('#toasts').append(node);
  setTimeout(() => node.remove(), 3500);
}

export const skeleton = (rows = 5) => '<div>' + '<div class="skeleton"></div>'.repeat(rows) + '</div>';
export const emptyState = (text) => `<div class="empty">${escapeHtml(text)}</div>`;
export const errorState = (err) => `<div class="error">Gagal memuat data: ${escapeHtml(err.message)}</div>`;

// Membuka modal; mengembalikan elemen modal dan fungsi untuk menutupnya.
export function openModal(html) {
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  const close = () => back.remove();
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  $('#modalRoot').append(back);
  icons();
  return { modal: back.firstElementChild, close };
}

export function confirmDialog(message) {
  return new Promise((resolve) => {
    const { modal, close } = openModal(`<h2>Konfirmasi</h2><p>${escapeHtml(message)}</p>
      <div class="modal-foot"><button class="btn" data-no>Batal</button><button class="btn primary" data-yes>Ya, lanjutkan</button></div>`);
    modal.addEventListener('click', (e) => {
      if (e.target.closest('[data-yes]')) { close(); resolve(true); }
      if (e.target.closest('[data-no]')) { close(); resolve(false); }
    });
  });
}

// Menampilkan form di modal. Memvalidasi bidang wajib lalu memanggil onSubmit(values).
export function formModal({ title, fields, values = {}, onSubmit }) {
  const inputs = fields.map((f) => {
    const v = values[f.name] ?? f.default ?? '';
    let control;
    if (f.type === 'select') {
      control = `<select class="input" name="${f.name}"><option value="">Pilih…</option>${(f.options || [])
        .map((o) => `<option value="${escapeHtml(o.value)}" ${String(o.value) === String(v) ? 'selected' : ''}>${escapeHtml(o.label)}</option>`).join('')}</select>`;
    } else if (f.type === 'file') {
      const current = escapeHtml(values[f.previewKey || f.name] || '');
      control = `<input class="input" type="file" name="${f.name}" accept="${f.accept || ''}"><img class="preview ${current ? '' : 'hidden'}" src="${current}" alt="Pratinjau">`;
    } else if (f.type === 'textarea') {
      control = `<textarea class="input" name="${f.name}" rows="3">${escapeHtml(v)}</textarea>`;
    } else {
      control = `<input class="input" name="${f.name}" type="${f.type || 'text'}" value="${escapeHtml(v)}" ${f.min != null ? `min="${f.min}"` : ''}>`;
    }
    return `<label class="${f.full ? 'full' : ''}">${f.label}${f.required ? ' *' : ''}${control}<div class="field-error" data-err="${f.name}"></div></label>`;
  }).join('');

  const { modal, close } = openModal(`<h2>${title}</h2><form novalidate><div class="form-grid">${inputs}</div>
    <div class="modal-foot"><button type="button" class="btn" data-cancel>Batal</button><button class="btn primary" type="submit">Simpan</button></div></form>`);

  modal.querySelector('[data-cancel]').onclick = close;
  modal.querySelectorAll('input[type=file]').forEach((input) => input.addEventListener('change', () => {
    const img = input.nextElementSibling;
    const file = input.files[0];
    if (img && file && file.type.startsWith('image/')) { img.src = URL.createObjectURL(file); img.classList.remove('hidden'); }
  }));
  modal.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    let valid = true;
    fields.forEach((f) => {
      if (f.type === 'file') {
        const file = data[f.name] && data[f.name].size > 0 ? data[f.name] : null;
        const ext = file ? '.' + file.name.split('.').pop().toLowerCase() : '';
        let fileMsg = '';
        if (f.required && !file) fileMsg = `${f.label} wajib diisi`;
        else if (file && f.maxMB && file.size > f.maxMB * 1048576) fileMsg = `Ukuran maksimal ${f.maxMB} MB`;
        else if (file && f.accept && !f.accept.split(',').some((a) => a === file.type || a === ext)) fileMsg = 'Format file tidak didukung';
        modal.querySelector(`[data-err="${f.name}"]`).textContent = fileMsg;
        if (fileMsg) valid = false;
        data[f.name] = file;
        return;
      }
      const raw = String(data[f.name] ?? '').trim();
      let msg = '';
      if (f.required && !raw) msg = `${f.label} wajib diisi`;
      else if (raw && f.type === 'number' && (Number.isNaN(Number(raw)) || (f.min != null && Number(raw) < f.min))) msg = `${f.label} tidak valid`;
      else if (raw && f.type === 'email' && !/^\S+@\S+\.\S+$/.test(raw)) msg = 'Format email tidak valid';
      else if (raw && f.pattern && !new RegExp(f.pattern).test(raw)) msg = f.patternMsg || `${f.label} tidak valid`;
      modal.querySelector(`[data-err="${f.name}"]`).textContent = msg;
      if (msg) valid = false;
      data[f.name] = f.type === 'number' && raw !== '' ? Number(raw) : (raw === '' ? null : raw);
    });
    if (!valid) return;
    const submit = e.target.querySelector('[type=submit]');
    submit.disabled = true;
    try { await onSubmit(data); close(); }
    catch (err) { toast(err.message, 'err'); submit.disabled = false; }
  });
}
