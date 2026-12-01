import { createCrud } from './crud.js';

export const renderCategories = createCrud({
  table: 'categories', title: 'Kategori Buku', noun: 'Kategori', labelKey: 'name',
  select: '*, books(count)', searchCols: ['name'],
  sorts: [{ value: 'name:asc', label: 'Nama A–Z' }, { value: 'created_at:desc', label: 'Terbaru' }],
  columns: [{ key: 'name', label: 'Nama kategori' }, { label: 'Jumlah buku', render: (r) => r.books?.[0]?.count ?? 0 }],
  fields: [{ name: 'name', label: 'Nama kategori', required: true, full: true }],
});
