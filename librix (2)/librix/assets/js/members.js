import { createCrud } from './crud.js';
import { formatDate } from './utils.js';

export const renderMembers = createCrud({
  table: 'members', title: 'Anggota', noun: 'Anggota', labelKey: 'full_name',
  searchCols: ['full_name', 'member_no', 'npm', 'email'],
  sorts: [{ value: 'full_name:asc', label: 'Nama A–Z' }, { value: 'joined_at:desc', label: 'Bergabung terbaru' }],
  columns: [
    { key: 'npm', label: 'NPM' }, { key: 'member_no', label: 'No. anggota' }, { key: 'full_name', label: 'Nama' }, { key: 'email', label: 'Email' },
    { key: 'phone', label: 'Telepon' }, { label: 'Akun', render: (r) => (r.user_id ? 'Terhubung' : '-') },
    { label: 'Bergabung', render: (r) => formatDate(r.joined_at) },
    { label: 'Status', render: (r) => `<span class="badge ${r.status === 'active' ? '' : 'bad'}">${r.status === 'active' ? 'Aktif' : 'Nonaktif'}</span>` },
  ],
  fields: [
    { name: 'npm', label: 'NPM (7 digit)', pattern: '^[0-9]{7}$', patternMsg: 'NPM harus 7 digit angka' },
    { name: 'member_no', label: 'Nomor anggota', required: true },
    { name: 'full_name', label: 'Nama lengkap', required: true },
    { name: 'email', label: 'Email', type: 'email' }, { name: 'phone', label: 'Telepon' },
    { name: 'status', label: 'Status', type: 'select', required: true, default: 'active',
      options: [{ value: 'active', label: 'Aktif' }, { value: 'inactive', label: 'Nonaktif' }] },
    { name: 'address', label: 'Alamat', type: 'textarea', full: true },
  ],
});
