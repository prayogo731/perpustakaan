import { db, logActivity } from './supabase.js';
import { $, escapeHtml, formatDate, debounce, skeleton, emptyState, errorState, formModal, confirmDialog, openModal, toast, icons } from './utils.js';

const MAX_MB = 10;
const MIME = {
  pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
};
const ACCEPT = ['.pdf', '.docx', '.png', '.jpg', '.jpeg', '.webp', ...Object.values(MIME)].join(',');
const formatSize = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.ceil(b / 1024))} KB`);
const typeLabel = (mime) => (mime === 'application/pdf' ? 'PDF' : mime?.startsWith('image/') ? 'Gambar' : 'DOCX');
const fileName = (path) => path.split('/').pop();

async function signedUrl(path, download) {
  const { data, error } = await db.storage.from('documents').createSignedUrl(path, 300, download ? { download: fileName(path) } : undefined);
  if (error) throw error;
  return data.signedUrl;
}

export async function renderDocuments(root) {
  const state = { folder: '', q: '', folders: [], rows: [] };
  root.innerHTML = `<div class="page-head"><h1>Sistem Berkas</h1><div class="actions">
      <button class="btn" data-newfolder><i data-lucide="folder-plus"></i>Folder baru</button>
      <button class="btn primary" data-upload><i data-lucide="upload"></i>Unggah dokumen</button></div></div>
    <div class="card"><div class="toolbar"><input class="input" id="q" placeholder="Cari judul dokumen…"></div>
    <div class="chips" id="chips"></div><div id="list"></div></div>`;
  icons();

  async function loadFolders() {
    const { data, error } = await db.from('document_folders').select('id,name').order('name');
    if (error) throw error;
    state.folders = data;
    $('#chips', root).innerHTML = [{ name: '' }, ...data].map((f) =>
      `<button class="chip ${state.folder === f.name ? 'active' : ''}" data-folder="${escapeHtml(f.name)}">${f.name ? escapeHtml(f.name) : 'Semua folder'}</button>`).join('')
      + (state.folder ? '<button class="btn sm danger" data-delfolder>Hapus folder ini</button>' : '');
  }

  async function loadDocs() {
    $('#list', root).innerHTML = skeleton();
    try {
      let query = db.from('documents').select('*').order('created_at', { ascending: false });
      if (state.folder) query = query.eq('folder', state.folder);
      if (state.q) query = query.ilike('title', `%${state.q}%`);
      const { data, error } = await query;
      if (error) throw error;
      state.rows = data;
      $('#list', root).innerHTML = !data.length ? emptyState(state.q || state.folder ? 'Tidak ada dokumen yang cocok.' : 'Belum ada dokumen. Klik "Unggah dokumen" untuk menambahkan.')
        : `<div class="table-wrap"><table><thead><tr><th>Judul</th><th>Folder</th><th>Jenis</th><th>Ukuran</th><th>Diunggah</th><th></th></tr></thead><tbody>${data.map((d) =>
          `<tr><td><b>${escapeHtml(d.title)}</b></td><td>${escapeHtml(d.folder)}</td><td>${typeLabel(d.mime_type)}</td><td>${formatSize(d.size_bytes || 0)}</td><td>${formatDate(d.created_at)}</td>
          <td class="actions"><button class="btn sm" data-view="${d.id}">Pratinjau</button><button class="btn sm" data-download="${d.id}">Unduh</button><button class="btn sm danger" data-del="${d.id}">Hapus</button></td></tr>`).join('')}</tbody></table></div>`;
    } catch (err) { $('#list', root).innerHTML = errorState(err); }
  }

  const refresh = async () => { await loadFolders(); await loadDocs(); };

  function uploadForm() {
    formModal({
      title: 'Unggah dokumen',
      fields: [
        { name: 'title', label: 'Judul dokumen', required: true, full: true },
        { name: 'folder', label: 'Folder', type: 'select', required: true, default: state.folder, options: state.folders.map((f) => ({ value: f.name, label: f.name })) },
        { name: 'file', label: 'File (PDF, DOCX, atau gambar, maks 10 MB)', type: 'file', required: true, full: true, maxMB: MAX_MB, accept: ACCEPT },
      ],
      onSubmit: async ({ title, folder, file }) => {
        const ext = file.name.split('.').pop().toLowerCase();
        const safeName = file.name.replace(/[^\w.\-]+/g, '_');
        const path = `${crypto.randomUUID()}/${safeName}`;
        const { error: upErr } = await db.storage.from('documents').upload(path, file, { contentType: MIME[ext] });
        if (upErr) throw upErr;
        const { error } = await db.from('documents').insert({ title, folder, storage_path: path, mime_type: MIME[ext], size_bytes: file.size });
        if (error) { await db.storage.from('documents').remove([path]); throw error; }
        await logActivity('Unggah', `Dokumen: ${title}`);
        toast('Dokumen berhasil diunggah');
        loadDocs();
      },
    });
  }

  async function preview(doc) {
    try {
      const url = await signedUrl(doc.storage_path);
      const body = doc.mime_type === 'application/pdf' ? `<iframe class="preview-frame" src="${url}" title="${escapeHtml(doc.title)}"></iframe>`
        : doc.mime_type.startsWith('image/') ? `<img class="preview-img" src="${url}" alt="${escapeHtml(doc.title)}">`
          : '<div class="empty">Pratinjau tidak tersedia untuk file DOCX. Gunakan tombol Unduh.</div>';
      const { modal, close } = openModal(`<h2>${escapeHtml(doc.title)}</h2>${body}<div class="modal-foot"><button class="btn" data-close>Tutup</button></div>`);
      modal.style.width = 'min(960px,100%)';
      modal.querySelector('[data-close]').onclick = close;
    } catch (err) { toast(err.message, 'err'); }
  }

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('button'); if (!t) return;
    const doc = state.rows.find((d) => d.id === (t.dataset.view || t.dataset.download || t.dataset.del));
    try {
      if (t.matches('[data-upload]')) uploadForm();
      else if (t.matches('[data-newfolder]')) {
        formModal({ title: 'Folder baru', fields: [{ name: 'name', label: 'Nama folder', required: true, full: true }], onSubmit: async ({ name }) => {
          const { error } = await db.from('document_folders').insert({ name });
          if (error) throw new Error(error.code === '23505' ? 'Folder dengan nama itu sudah ada' : error.message);
          toast('Folder dibuat'); await loadFolders();
        } });
      } else if (t.dataset.folder !== undefined) { state.folder = t.dataset.folder; await refresh(); }
      else if (t.matches('[data-delfolder]')) {
        if (state.rows.length) return toast('Folder masih berisi dokumen. Pindahkan atau hapus dokumennya dulu.', 'err');
        if (!(await confirmDialog(`Hapus folder "${state.folder}"?`))) return;
        const { error } = await db.from('document_folders').delete().eq('name', state.folder);
        if (error) throw error;
        state.folder = ''; toast('Folder dihapus'); await refresh();
      } else if (t.dataset.view) await preview(doc);
      else if (t.dataset.download) {
        const a = document.createElement('a'); a.href = await signedUrl(doc.storage_path, true); a.click();
      } else if (t.dataset.del) {
        if (!(await confirmDialog(`Hapus dokumen "${doc.title}"? Tindakan ini tidak dapat dibatalkan.`))) return;
        const { error: stErr } = await db.storage.from('documents').remove([doc.storage_path]);
        if (stErr) throw stErr;
        const { error } = await db.from('documents').delete().eq('id', doc.id);
        if (error) throw error;
        await logActivity('Hapus', `Dokumen: ${doc.title}`);
        toast('Dokumen dihapus'); loadDocs();
      }
    } catch (err) { toast(err.message, 'err'); }
  });
  $('#q', root).addEventListener('input', debounce((e) => { state.q = e.target.value.trim(); loadDocs(); }));
  try { await refresh(); } catch (err) { $('#list', root).innerHTML = errorState(err); }
}
