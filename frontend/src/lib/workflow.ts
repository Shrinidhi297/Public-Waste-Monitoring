import type { WasteReport } from './api';
export function progress(row: WasteReport) {
  if (row.status === 'rejected') return 'Rejected';
  if (row.status === 'resolved') return 'Verified';
  if (row.status === 'in_progress') {
    if (row.verification_status === 'rejected') return 'Re-collection required';
    return row.verification_status === 'pending' ? 'Proof uploaded' : 'Collection underway';
  }
  if (row.status === 'assigned') return 'Assigned';
  return row.reopened_count ? 'Reopened' : 'Reported';
}
export function summarize(rows: WasteReport[]) {
  const eligible = rows.filter((r) => r.status !== 'rejected');
  const resolved = eligible.filter((r) => r.status === 'resolved');
  const percent = (n: number, d: number) => (d ? Math.round((n * 100) / d) : 0);
  const ratings = resolved.filter((r) => r.rating);
  const times = resolved
    .map((r) => Date.parse(r.resolved_at || '') - Date.parse(r.created_at))
    .filter((n) => n >= 0);
  return {
    resolution: percent(resolved.length, eligible.length),
    overdue: eligible.filter((r) => r.overdue).length,
    reopened: eligible.filter((r) => r.reopened_count).length,
    satisfaction: ratings.length
      ? (ratings.reduce((n, r) => n + Number(r.rating), 0) / ratings.length).toFixed(1)
      : '—',
    hours: times.length ? (times.reduce((a, b) => a + b, 0) / times.length / 3600000).toFixed(1) : '—',
  };
}
export const defaults = {
  ward_name: '',
  category_name: '',
  priority: '',
  day: '',
  overdue: false,
  sort: 'newest',
};
export function queue(rows: WasteReport[], f: typeof defaults) {
  const rank = { low: 1, medium: 2, high: 3, urgent: 4 };
  return rows
    .filter(
      (r) =>
        (!f.ward_name || r.ward_name === f.ward_name) &&
        (!f.category_name || r.category_name === f.category_name) &&
        (!f.priority || r.priority === f.priority) &&
        (!f.overdue || r.overdue) &&
        (!f.day || r.created_at.slice(0, 10) === f.day),
    )
    .sort((a, b) =>
      f.sort === 'priority'
        ? rank[b.priority] - rank[a.priority]
        : f.sort === 'deadline'
          ? (a.sla_deadline || '9999').localeCompare(b.sla_deadline || '9999')
          : (f.sort === 'oldest' ? 1 : -1) * a.created_at.localeCompare(b.created_at),
    );
}

// Input is the authorized board, newest first. Unlinked reports still count in the HUD.
export function binStates(rows: WasteReport[]) {
  const states = new Map<number, WasteReport['ui_state']>();
  for (const row of rows) {
    const match = /^BIN-([0-9]+)$/i.exec(row.bin_code || '');
    if (!match || row.status === 'rejected') continue;
    const id = Number(match[1]);
    if (!Number.isSafeInteger(id) || id < 1) continue;
    if (!states.has(id) || (states.get(id) === 'Verified' && row.status !== 'resolved'))
      states.set(id, row.ui_state);
  }
  return states;
}
