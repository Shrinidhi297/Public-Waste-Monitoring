import { BinState, UserRole } from './constants';
export interface Ward {
  id: string;
  ward_number: number;
  name: string;
  zone_name: string;
  description: string;
  supervisor_id?: string;
}

export interface WasteCategory {
  id: string;
  code: string;
  name: string;
  description: string;
  color_code: string;
}

export interface WasteReport {
  id: string;
  report_number: string;
  ward_id?: string;
  ward_name?: string;
  category_id?: string;
  category_name?: string;
  bin_id?: string;
  bin_code?: string;
  latitude: number;
  longitude: number;
  address_description: string;
  description: string;
  photo_url?: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: 'submitted' | 'assigned' | 'in_progress' | 'resolved' | 'verified' | 'rejected';
  ui_state: BinState;
  sla_deadline?: string;
  scheduled_date?: string;
  reopened_count?: number;
  resolved_at?: string;
  overdue?: boolean;
  is_escalated?: boolean;
  rating?: number;
  rejection_reason?: string;
  assignment_id?: string;
  assignment_status?: string;
  verification_status?: string;
  record_id?: string;
  media_unavailable?: boolean;
  created_at: string;
  updated_at: string;
  reporter_id?: string;
  driver_id?: string;
  driver_name?: string;
  proof_photo_url?: string;
  proof_notes?: string;
  proof_submitted_at?: string;
  verified_at?: string;
  verification_notes?: string;
  audit_trail: AuditEntry[];
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  action: string;
  actor_name: string;
  actor_role: UserRole | string;
  notes?: string;
}

export interface DriverAssignment {
  id: string;
  report_id: string;
  report_number: string;
  ward_id: string;
  ward_name: string;
  bin_id?: string;
  bin_label?: string;
  scheduled_date: string;
  vehicle_registration: string;
  status: 'assigned' | 'in_progress' | 'completed';
  address_description: string;
  latitude: number;
  longitude: number;
  notes?: string;
  category_name: string;
  initial_photo_url?: string;
  proof_photo_url?: string;
}

export interface AppNotification {
  id: string;
  recipient_id: string;
  recipient_role?: 'citizen' | 'admin' | string;
  report_id?: string;
  title: string;
  message: string;
  type: 'NEW_REPORT' | 'TASK_ASSIGNED' | 'TASK_COMPLETED' | 'report_update' | string;
  is_read: boolean;
  read_at?: string | null;
  created_at: string;
}

type Profile = { id: string; role: UserRole; full_name: string; ward_id?: string };
type Options = {
  operators: { id: string; full_name: string }[];
  vehicles: { id: string; vehicle_number: string; assigned_driver_id?: string }[];
};
type Inbox = { notifications: AppNotification[]; unread_count: number };
export const wardless = import.meta.env?.VITE_WARDLESS === 'true';
const base = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '');
let token: () => Promise<string | null> = async () => null;
let account = '',
  generation = 0,
  revision = 0;
let reports: WasteReport[] = [];
const listeners = new Set<(items: WasteReport[]) => void>();
function publish(items: WasteReport[]) {
  reports = items;
  listeners.forEach((fn) => fn(items));
}
function fault(message: string) {
  window.dispatchEvent(new CustomEvent('portal-status', { detail: message }));
}
async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const current = generation;
  const publicLookup = (method === 'GET' && (path === '/wards' || path === '/categories')) ||
    (wardless && method === 'POST' && path === '/guest/reports');
  const jwt = publicLookup ? null : await token();
  if (!publicLookup && !jwt && current === generation) window.dispatchEvent(new CustomEvent('portal-revoked'));
  if ((!publicLookup && !jwt) || current !== generation) throw new Error('Sign in again to continue.');
  const res = await fetch(base + path, {
    method,
    headers: publicLookup ? { 'Content-Type': 'application/json' } : { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(25000),
  }).catch(() => {
    throw new Error('Service unavailable. Check the connection and retry.');
  });
  const payload = await res.json().catch(() => {
    throw new Error('Unexpected API response. Check the API address.');
  });
  if (current !== generation) throw new Error('Session changed.');
  if (res.status === 401 || res.status === 403) {
    if (
      res.status === 401 ||
      payload.code === 'MFA_REQUIRED' ||
      path === '/session' ||
      /inactive|role unavailable/i.test(payload.message || '')
    ) {
      publish([]);
      window.dispatchEvent(new CustomEvent('portal-revoked'));
    }
    fault(payload.message || 'Session unavailable. Sign in again.');
  }
  if (!res.ok) throw new Error(payload.message || 'Request failed.');
  return payload.data;
}
async function refreshReports() {
  if (!account) return [];
  const rev = ++revision;
  try {
    const items = await request<WasteReport[]>('/reports/board');
    if (rev === revision) {
      publish(items);
      fault(
        items.some((r) => r.media_unavailable)
          ? 'Some photographs are unavailable. Refresh before reviewing proof.'
          : '',
      );
    }
    return items;
  } catch (e) {
    if (rev === revision) fault('Report updates unavailable. Displayed data may be out of date.');
    throw e;
  }
}
const refresh = () => refreshReports().catch(() => undefined);
async function mutate<T = unknown>(path: string, method: string, body?: unknown) {
  const value = await request<T>(path, method, body).catch((error) => {
    void refresh();
    throw error;
  });
  await refresh();
  return value;
}
function item(id: string) {
  const row = reports.find((r) => r.id === id);
  if (!row) throw new Error('Report no longer available. Refresh and retry.');
  return row;
}
function review(id: string, decision: string, body: unknown, expectedId?: string) {
  const row = item(id);
  if (expectedId && expectedId !== row.record_id)
    throw new Error('Evidence changed. Review the latest photo.');
  if (
    !row.record_id ||
    row.verification_status !== 'pending' ||
    (decision === 'approve' && (!row.proof_photo_url || !row.photo_url))
  )
    throw new Error('No pending evidence available.');
  return mutate('/verification/' + row.record_id + '/' + decision, 'PATCH', body);
}
export function isNotificationForUser(n: AppNotification, userId: string, _role: string) {
  return n.recipient_id === userId;
}
export const api = {
  async connect(getToken: typeof token, fullName: string) {
    const gen = ++generation;
    token = getToken;
    const profile = await request<Profile>('/reports/sync-profile', 'POST', { fullName });
    if (gen !== generation) throw new Error('Session changed.');
    account = profile.id;
    void refresh();
    return profile;
  },
  async checkSession() {
    return request<Pick<Profile, 'id' | 'role'>>('/session');
  },
  disconnect() {
    generation++;
    revision++;
    account = '';
    token = async () => null;
    publish([]);
  },
  subscribe(fn: (rows: WasteReport[]) => void) {
    listeners.add(fn);
    fn(reports);
    return () => {
      listeners.delete(fn);
    };
  },
  refreshReports,
  getCategories: () => request<WasteCategory[]>('/categories'),
  getWards: () => request<Ward[]>('/wards'),
  options: () => request<Options>('/assignments/options'),
  duplicate: (data: unknown) => request<{ is_duplicate: boolean }>('/reports/check-duplicate', 'POST', data),
  async submitGuest(data: object, photo: File) {
    const image = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Unable to read the photo. Please select it again.'));
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.readAsDataURL(photo);
    });
    return request<{report_number:string}>('/guest/reports', 'POST', { ...data, image });
  },
  createReport: (data: unknown) => mutate<WasteReport>('/reports', 'POST', data),
  scheduleCollection: (id: string, driver_id: string, vehicle_id: string, scheduled_date: string) =>
    mutate('/assignments', 'POST', {
      report_id: id,
      driver_id,
      vehicle_id,
      scheduled_date,
      validate_report: true,
      rejected_record_id: item(id).verification_status === 'rejected' ? item(id).record_id : undefined,
    }),
  reschedule: (
    report_id: string,
    replace_assignment_id: string,
    driver_id: string,
    vehicle_id: string,
    scheduled_date: string,
    notes: string,
  ) =>
    mutate('/assignments', 'POST', {
      report_id,
      replace_assignment_id,
      driver_id,
      vehicle_id,
      scheduled_date,
      notes,
    }),
  start: (id: string) => mutate('/assignments/' + item(id).assignment_id + '/start', 'PATCH', {}),
  uploadProof: (id: string, path: string, notes: string) =>
    mutate('/assignments/' + item(id).assignment_id + '/complete', 'PATCH', {
      after_photo_url: path,
      driver_notes: notes,
    }),
  verifyCollection: (id: string, notes?: string, expectedId?: string) =>
    review(id, 'approve', { notes }, expectedId),
  rejectProof: (id: string, reason: string, expectedId?: string) =>
    review(id, 'reject', { reason }, expectedId),
  rejectReport: (id: string, reason: string) =>
    mutate('/reports/' + id + '/status', 'PATCH', { status: 'rejected', reason }),
  deleteReport: (id: string) => mutate('/reports/' + id, 'DELETE'),
  reopen: (id: string, reason: string) => mutate('/reports/' + id + '/reopen', 'POST', { reason }),
  feedback: (id: string, rating: number, comments?: string) =>
    mutate('/reports/' + id + '/feedback', 'POST', { rating, comments }),
  async downloadCsv(day: string) {
    const current = generation;
    const jwt = await token();
    if (!jwt || current !== generation) throw Error('Sign in again.');
    const query = day ? '?date_from=' + encodeURIComponent(day) + '&date_to=' + encodeURIComponent(day) : '';
    const response = await fetch(base + '/reports/export/csv' + query, {
      headers: { Authorization: 'Bearer ' + jwt },
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok || !response.headers.get('content-type')?.includes('text/csv'))
      throw Error(
        response.status === 403
          ? 'Sign in again with a second factor before export.'
          : 'Report export unavailable.',
      );
    const blob = await response.blob();
    if (current !== generation) throw Error('Account changed.');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'reports-' + (day || 'all') + '.csv';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  },
  async uploadPhotoFile(file: File, assignment_id?: string) {
    const ticket = await request<{ upload_url: string; path: string }>('/uploads/presigned-url', 'POST', {
      file_name: file.name,
      file_size: file.size,
      file_type: file.type,
      folder: assignment_id ? 'evidence' : 'reports',
      assignment_id,
    });
    const res = await fetch(ticket.upload_url, {
      method: 'PUT',
      headers: { 'Content-Type': file.type },
      body: file,
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) throw new Error('Upload failed. Select the photo again.');
    return ticket.path;
  },
  getNotifications: (_role: string, _unread: boolean, _id: string) => request<Inbox>('/notifications'),
  markNotificationRead: (id: string, _user: string, _role: string) =>
    request('/notifications/' + id + '/read', 'PATCH', {}),
  markAllNotificationsRead: (_role: string, _user: string) => request('/notifications/read-all', 'PATCH', {}),
  watch(onSync: (inbox: Inbox) => void, onLive?: (live: boolean) => void) {
    const controller = new AbortController();
    const { signal } = controller;
    let sequence = 0;
    const sync = async () => {
      if (signal.aborted || !account) return;
      const n = ++sequence;
      void refresh();
      try {
        const inbox = await request<Inbox>('/notifications');
        if (!signal.aborted && n === sequence) onSync(inbox);
      } catch {
        if (!signal.aborted) fault('Updates interrupted. Retrying automatically.');
      }
    };
    const stream = async () => {
      try {
        const jwt = await token();
        if (!jwt || signal.aborted) return;
        const res = await fetch(base + '/notifications/stream', {
          headers: { Authorization: 'Bearer ' + jwt },
          signal,
        });
        if (!signal.aborted && (res.status === 401 || res.status === 403))
          window.dispatchEvent(new CustomEvent('portal-revoked'));
        if (!res.ok || !res.body) return;
        onLive?.(true);
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = '';
        while (!signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += value;
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';
          if (frames.some((frame) => frame.startsWith('event:'))) void sync();
        }
      } catch {
        /* Recover with a fresh JWT below. */
      } finally {
        if (!signal.aborted) {
          onLive?.(false);
          retry = window.setTimeout(stream, 5000);
        }
      }
    };
    let retry = 0;
    void sync();
    if (!wardless) void stream();
    const timer = window.setInterval(sync, 30000);
    window.addEventListener('focus', sync);
    window.addEventListener('online', sync);
    return () => {
      controller.abort();
      clearInterval(timer);
      clearTimeout(retry);
      window.removeEventListener('focus', sync);
      window.removeEventListener('online', sync);
    };
  },
};
