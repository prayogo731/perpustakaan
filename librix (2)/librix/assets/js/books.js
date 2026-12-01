import { db } from './supabase.js';
import { createCrud } from './crud.js';
import { escapeHtml } from './utils.js';

async function categoryOptions() {
  const { data } = await db.from('categories').select('id,name').order('name');
  return (data || []).map((c) => ({ value: c.id, label: c.name }));
}

async function uploadCover(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  const path = `${crypto.randomUUID()}.${ext}`;
  const { error } = await db.storage.from('covers').upload(path, file, { contentType: file.type });
  if (error) throw error;
  return db.storage.from('covers').getPublicUrl(path).data.publicUrl;
}

async function removeCover(url) {
  const path = url?.split('/covers/')[1];
  if (path) await db.storage.from('covers').remove([path]);
}

export const renderBooks = createCrud({
  table: 'books', title: 'Data Buku', noun: 'Buku', labelKey: 'title',
  select: '*, categories(name)', searchCols: ['title', 'author', 'isbn'],
  sorts: [
    { value: 'created_at:desc', label: 'Terbaru' }, { value: 'title:asc', label: 'Judul A–Z' },
    { value: 'stock:asc', label: 'Stok terendah' }, { value: 'stock:desc', label: 'Stok tertinggi' },
  ],
  filters: [
    { name: 'category', label: 'Semua kategori', options: categoryOptions, apply: (q, v) => q.eq('category_id', v) },
    { name: 'availability', label: 'Ketersediaan', options: async () => [{ value: 'ready', label: 'Tersedia' }, { value: 'empty', label: 'Habis' }],
      apply: (q, v) => (v === 'ready' ? q.gt('available', 0) : q.eq('available', 0)) },
  ],
  columns: [
    { label: 'Cover', render: (r) => (r.cover_url
      ? `<img class="cover-thumb" src="${escapeHtml(r.cover_url)}" alt="Cover ${escapeHtml(r.title)}" loading="lazy">`
      : '<span class="cover-thumb"></span>') },
    { key: 'isbn', label: 'ISBN' }, { label: 'Judul', render: (r) => `<b>${escapeHtml(r.title)}</b>` },
    { key: 'author', label: 'Penulis' }, { label: 'Kategori', render: (r) => escapeHtml(r.categories?.name || '-') },
    { key: 'shelf', label: 'Rak' },
    { label: 'Tersedia', render: (r) => `<span class="badge ${r.available === 0 ? 'bad' : r.available <= 1 ? 'warn' : ''}">${r.available}/${r.stock}</span>` },
  ],
  fields: [
    { name: 'title', label: 'Judul', required: true, full: true },
    { name: 'author', label: 'Penulis', required: true }, { name: 'isbn', label: 'ISBN' },
    { name: 'publisher', label: 'Penerbit' }, { name: 'year', label: 'Tahun terbit', type: 'number', min: 1000 },
    { name: 'category_id', label: 'Kategori', type: 'select', options: categoryOptions }, { name: 'shelf', label: 'Lokasi rak' },
    { name: 'stock', label: 'Jumlah stok', type: 'number', min: 0, required: true, default: 1 },
    { name: 'cover_file', label: 'Cover buku (JPG, PNG, WebP, maks 2 MB)', type: 'file', full: true, maxMB: 2,
      accept: 'image/jpeg,image/png,image/webp', previewKey: 'cover_url' },
    { name: 'description', label: 'Deskripsi', type: 'textarea', full: true },
  ],
  // Stok tersedia mengikuti perubahan stok total; cover diunggah ke Storage bila ada file baru.
  async beforeSave(values, existing) {
    const { cover_file: coverFile, ...book } = values;
    if (coverFile) book.cover_url = await uploadCover(coverFile);
    if (!existing) return { ...book, available: book.stock };
    const available = existing.available + (book.stock - existing.stock);
    if (available < 0) throw new Error('Stok total tidak boleh lebih kecil dari jumlah buku yang sedang dipinjam');
    return { ...book, available };
  },
  afterSave: (payload, existing) => (existing?.cover_url && payload.cover_url && payload.cover_url !== existing.cover_url ? removeCover(existing.cover_url) : null),
  afterDelete: (book) => removeCover(book.cover_url),
});
