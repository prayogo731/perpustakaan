// Isi dengan Project URL dan anon key dari Supabase (Project Settings > API).
// Jangan pernah memasukkan service_role key di sini.
const SUPABASE_URL = 'https://trqyuihqsjotvqfjymcx.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_DxfpbqAdLr_mrRcEoJe9dw_bq4pukXy';

export const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export async function logActivity(action, detail) {
  await db.from('activity_logs').insert({ action, detail });
}
