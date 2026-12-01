import { db, logActivity } from './supabase.js';
import { $, escapeHtml, debounce, skeleton, emptyState, errorState, formModal, confirmDialog, toast, icons } from './utils.js';

// Membuat halaman daftar + tambah/edit/hapus dari satu konfigurasi.
export function createCrud(cfg) {
  return async function render(root, params) {
    const state = { page: 1, size: 8, q: params.get('q') || '', sort: cfg.sorts[0].value, filters: {} };
    root.innerHTML = `
      <div class="page-head"><h1>${cfg.title}</h1><button class="btn primary" data-add><i data-lucide="plus"></i>Tambah</button></div>
      <div class="card">
        <div class="toolbar">
          <input class="input" id="q" placeholder="Cari…" value="${escapeHtml(state.q)}">
          ${(cfg.filters || []).map((f) => `<select class="input" data-filter="${f.name}"><option value="">${f.label}</option></select>`).join('')}
          <select class="input" id="sort">${cfg.sorts.map((s) => `<option value="${s.value}">${s.label}</option>`).join('')}</select>
        </div>
        <div id="table"></div><div class="pager" id="pager"></div>
      </div>`;

    for (const f of cfg.filters || []) {
      const opts = await f.options();
      $(`[data-filter="${f.name}"]`, root).insertAdjacentHTML('beforeend',
        opts.map((o) => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`).join(''));
    }

    async function load() {
      $('#table', root).innerHTML = skeleton();
      try {
        let query = db.from(cfg.table).select(cfg.select || '*', { count: 'exact' });
        if (state.q) query = query.or(cfg.searchCols.map((c) => `${c}.ilike.%${state.q}%`).join(','));
        for (const f of cfg.filters || []) if (state.filters[f.name]) query = f.apply(query, state.filters[f.name]);
        const [col, dir] = state.sort.split(':');
        const from = (state.page - 1) * state.size;
        const { data, count, error } = await query.order(col, { ascending: dir === 'asc' }).range(from, from + state.size - 1);
        if (error) throw error;
        state.rows = data;
        draw(count);
      } catch (err) { $('#table', root).innerHTML = errorState(err); }
    }

    function draw(count) {
      const table = $('#table', root);
      if (!state.rows.length) {
        table.innerHTML = emptyState(state.q ? 'Tidak ada hasil yang cocok.' : `Belum ada data. Klik "Tambah" untuk membuat ${cfg.noun} pertama.`);
        $('#pager', root).innerHTML = '';
        return;
      }
      table.innerHTML = `<div class="table-wrap"><table><thead><tr>${cfg.columns.map((c) => `<th>${c.label}</th>`).join('')}<th></th></tr></thead><tbody>
        ${state.rows.map((r) => `<tr>${cfg.columns.map((c) => `<td>${c.render ? c.render(r) : escapeHtml(r[c.key])}</td>`).join('')}
        <td class="actions"><button class="btn sm" data-edit="${r.id}">Edit</button><button class="btn sm danger" data-del="${r.id}">Hapus</button></td></tr>`).join('')}
        </tbody></table></div>`;
      const pages = Math.ceil(count / state.size);
      $('#pager', root).innerHTML = `<span>${count} data · halaman ${state.page} dari ${pages}</span>
        <span class="actions"><button class="btn sm" data-prev ${state.page <= 1 ? 'disabled' : ''}>Sebelumnya</button><button class="btn sm" data-next ${state.page >= pages ? 'disabled' : ''}>Berikutnya</button></span>`;
    }

    async function openForm(row) {
      const fields = [];
      for (const f of cfg.fields) fields.push(f.options && typeof f.options === 'function' ? { ...f, options: await f.options() } : f);
      formModal({
        title: row ? `Edit ${cfg.noun}` : `Tambah ${cfg.noun}`, fields, values: row || {},
        onSubmit: async (values) => {
          const payload = cfg.beforeSave ? await cfg.beforeSave(values, row) : values;
          const { error } = row ? await db.from(cfg.table).update(payload).eq('id', row.id) : await db.from(cfg.table).insert(payload);
          if (error) throw new Error(error.code === '23505' ? 'Data dengan nilai unik yang sama sudah ada' : error.message);
          await cfg.afterSave?.(payload, row);
          await logActivity(row ? 'Ubah' : 'Tambah', `${cfg.noun}: ${values[cfg.labelKey]}`);
          toast(`${cfg.noun} berhasil disimpan`);
          load();
        },
      });
    }

    root.addEventListener('click', async (e) => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.matches('[data-add]')) openForm();
      if (t.dataset.edit) openForm(state.rows.find((r) => r.id === t.dataset.edit));
      if (t.matches('[data-prev]')) { state.page--; load(); }
      if (t.matches('[data-next]')) { state.page++; load(); }
      if (t.dataset.del) {
        const row = state.rows.find((r) => r.id === t.dataset.del);
        if (!(await confirmDialog(`Hapus ${cfg.noun} "${row[cfg.labelKey]}"?`))) return;
        const { error } = await db.from(cfg.table).delete().eq('id', row.id);
        if (error) return toast(error.code === '23503' ? `${cfg.noun} masih dipakai data lain` : error.message, 'err');
        await cfg.afterDelete?.(row);
        await logActivity('Hapus', `${cfg.noun}: ${row[cfg.labelKey]}`);
        toast(`${cfg.noun} dihapus`); load();
      }
    });
    $('#q', root).addEventListener('input', debounce((e) => { state.q = e.target.value.trim(); state.page = 1; load(); }));
    $('#sort', root).addEventListener('change', (e) => { state.sort = e.target.value; load(); });
    root.querySelectorAll('[data-filter]').forEach((el) => el.addEventListener('change', () => { state.filters[el.dataset.filter] = el.value; state.page = 1; load(); }));
    icons(); load();
  };
}
