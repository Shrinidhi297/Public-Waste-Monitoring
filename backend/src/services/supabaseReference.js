// Only the public reference routes use PostgREST. Never proxy arbitrary SQL or grant writes.
export function usePublicReference(env = process.env) {
  return !env.DATABASE_URL && !!env.SUPABASE_URL && !!env.SUPABASE_ANON_KEY;
}

export async function referenceRows(table, id, probe = false) {
  const wards = table === 'wards';
  if (!wards && table !== 'waste_categories') throw new Error('Unknown reference table');
  const url = new URL('/rest/v1/' + table, process.env.SUPABASE_URL);
  if (url.protocol !== 'https:') throw new Error('HTTPS required');
  url.searchParams.set('select', wards
    ? 'id,ward_number,name,zone_name,description,boundary_geojson'
    : 'id,code,name,description,color_code');
  url.searchParams.set('order', wards ? 'ward_number.asc' : 'name.asc');
  if (probe) url.searchParams.set('limit', '0');
  if (id) url.searchParams.set('id', 'eq.' + id);
  if (!wards) url.searchParams.set('is_active', 'eq.true');
  try {
    const response = await fetch(url, {
      headers: { apikey: process.env.SUPABASE_ANON_KEY },
      redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    if (response.status === 404 && (await response.json()).code === 'PGRST205') {
      throw Object.assign(new Error('Missing reference table'), { code: 'REFERENCE_MISSING' });
    }
    if (response.ok) {
      const rows = await response.json();
      if (Array.isArray(rows)) return rows;
    }
  } catch (error) {
    if (error.code === 'REFERENCE_MISSING') throw error;
    // Keep remote errors and credentials out of responses.
  }
  throw Object.assign(new Error('Reference data unavailable'), { code: 'REFERENCE_UNAVAILABLE' });
}

let pending, expires = 0;
export function referenceHealth() {
  if (!pending || Date.now() >= expires) {
    expires = Date.now() + 30000;
    pending = Promise.all((process.env.WARDLESS === 'true' ? ['waste_categories'] : ['wards', 'waste_categories']).map(async table => {
      try {
        await referenceRows(table, undefined, true);
        return [table, 'available'];
      } catch (error) {
        return [table, error.code === 'REFERENCE_MISSING' ? 'not_exposed' : 'unavailable'];
      }
    })).then(Object.fromEntries);
  }
  return pending;
}
