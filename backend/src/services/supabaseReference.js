// Only the public reference routes use PostgREST. Never proxy arbitrary SQL or grant writes.
export function usePublicReference(env = process.env) {
  return !env.DATABASE_URL && !!env.SUPABASE_URL && !!env.SUPABASE_ANON_KEY;
}

export async function referenceRows(table, id) {
  const wards = table === 'wards';
  if (!wards && table !== 'waste_categories') throw new Error('Unknown reference table');
  const url = new URL('/rest/v1/' + table, process.env.SUPABASE_URL);
  if (url.protocol !== 'https:') throw new Error('HTTPS required');
  url.searchParams.set('select', wards
    ? 'id,ward_number,name,zone_name,description,boundary_geojson'
    : 'id,code,name,description,color_code,name_kn,name_hi,is_active,created_at');
  url.searchParams.set('order', wards ? 'ward_number.asc' : 'name.asc');
  if (id) url.searchParams.set('id', 'eq.' + id);
  if (!wards) url.searchParams.set('is_active', 'eq.true');
  try {
    const response = await fetch(url, {
      headers: { apikey: process.env.SUPABASE_ANON_KEY },
      redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    if (response.ok) {
      const rows = await response.json();
      if (Array.isArray(rows)) return rows;
    }
  } catch {
    // Keep remote errors and credentials out of responses.
  }
  throw Object.assign(new Error('Reference data unavailable'), { code: 'REFERENCE_UNAVAILABLE' });
}
