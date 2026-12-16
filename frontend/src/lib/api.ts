/**
 * Unified Typed API Client for Public Waste Collection Monitoring
 * Powered by Supabase PostgreSQL, Storage, and Realtime WebSocket Engine.
 * Features automatic resilient fallback to local storage if remote tables are not yet initialized.
 */

import { BinState, UserRole } from './constants';
import { supabase } from './supabaseClient';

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
  latitude: number;
  longitude: number;
  address_description: string;
  description: string;
  photo_url?: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: 'submitted' | 'assigned' | 'in_progress' | 'completed' | 'verified' | 'rejected';
  ui_state: BinState;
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

// Initial fallback seeds
export const INITIAL_WARDS: Ward[] = [
  { id: 'ward-01', ward_number: 1, name: 'Ward 1 — North Quarter', zone_name: 'North', description: 'Commercial core & municipal market' },
  { id: 'ward-02', ward_number: 2, name: 'Ward 2 — Central Promenade', zone_name: 'Central', description: 'Pedestrian plaza & transit corridor' },
  { id: 'ward-03', ward_number: 3, name: 'Ward 3 — South Harbor', zone_name: 'South', description: 'Residential waterfront & public parks' },
];

export const INITIAL_CATEGORIES: WasteCategory[] = [
  { id: 'cat-01', code: 'GENERAL', name: 'General Municipal', description: 'Mixed non-recyclable solid waste', color_code: '#46636c' },
  { id: 'cat-02', code: 'ORGANIC', name: 'Organic & Green Waste', description: 'Compostable food and botanical waste', color_code: '#14b88a' },
  { id: 'cat-03', code: 'RECYCLABLE', name: 'Dry Recyclables', description: 'Plastic, paper, card, and metal', color_code: '#2f5bff' },
  { id: 'cat-04', code: 'HAZARDOUS', name: 'Sanitary / Hazardous', description: 'Requires certified protective handling', color_code: '#ff5a2c' },
];

const STORAGE_KEY = 'pwm_municipal_reports_v2';
const PENDING_REPORTS_STORAGE_KEY = 'pwm_pending_sync_reports_v1';
const NOTIFICATIONS_STORAGE_KEY = 'pwm_notifications_v4';
const LEGACY_SHARED_RECIPIENTS = new Set(['citizen-01', 'all', 'broadcast', 'legacy-unscoped', '']);

function loadPendingSyncReports(): WasteReport[] {
  try {
    const raw = localStorage.getItem(PENDING_REPORTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch {
    // ignore storage read error
  }
  return [];
}

function savePendingSyncReports(reports: WasteReport[]) {
  try {
    if (reports.length === 0) {
      localStorage.removeItem(PENDING_REPORTS_STORAGE_KEY);
    } else {
      localStorage.setItem(PENDING_REPORTS_STORAGE_KEY, JSON.stringify(reports));
    }
  } catch {
    // ignore storage write error
  }
}

async function insertReportToSupabase(newReport: WasteReport): Promise<boolean> {
  try {
    let { data, error } = await supabase
      .from('waste_reports')
      .insert({
        id: newReport.id,
        report_number: newReport.report_number,
        reporter_id: newReport.reporter_id || null,
        category_id: newReport.category_id || null,
        category_name: newReport.category_name || null,
        latitude: newReport.latitude,
        longitude: newReport.longitude,
        address_description: newReport.address_description,
        description: newReport.description,
        photo_url: newReport.photo_url,
        priority: newReport.priority,
        status: newReport.status,
        ui_state: newReport.ui_state,
        audit_trail: newReport.audit_trail,
        created_at: newReport.created_at,
        updated_at: newReport.updated_at,
      })
      .select()
      .single();

    if (error) {
      console.warn('[Supabase] Full waste_reports insert failed, retrying core columns:', error.message);
      const corePayload = {
        id: newReport.id,
        report_number: newReport.report_number,
        reporter_id: newReport.reporter_id || null,
        category_id: newReport.category_id || null,
        latitude: newReport.latitude,
        longitude: newReport.longitude,
        address_description: newReport.address_description,
        description: newReport.description,
        photo_url: newReport.photo_url,
        priority: newReport.priority,
        status: newReport.status,
        created_at: newReport.created_at,
        updated_at: newReport.updated_at,
      };
      const retryCore = await supabase.from('waste_reports').insert(corePayload).select().single();
      data = retryCore.data;
      error = retryCore.error;

      if (error) {
        console.warn('[Supabase] Core waste_reports insert failed, retrying without optional FKs:', error.message);
        const retryNoRefs = await supabase
          .from('waste_reports')
          .insert({
            ...corePayload,
            category_id: null,
          })
          .select()
          .single();
        data = retryNoRefs.data;
        error = retryNoRefs.error;

        if (error) {
          console.warn('[Supabase] Retry without category FK failed, retrying minimal required columns:', error.message);
          const retryMinimal = await supabase
            .from('waste_reports')
            .insert({
              id: newReport.id,
              report_number: newReport.report_number,
              latitude: newReport.latitude,
              longitude: newReport.longitude,
              address_description: newReport.address_description,
              description: newReport.description,
              photo_url: newReport.photo_url,
              priority: newReport.priority,
              status: newReport.status,
              created_at: newReport.created_at,
              updated_at: newReport.updated_at,
            })
            .select()
            .single();
          data = retryMinimal.data;
          error = retryMinimal.error;
        }
      }
    }

    if (error) {
      console.error('[Supabase] waste_reports insert failed:', error.message, error.details);
      return false;
    }

    if (data) {
      const { error: histErr } = await supabase.from('report_status_history').insert({
        report_id: newReport.id,
        previous_status: null,
        new_status: 'submitted',
        reason: 'Initial citizen submission',
      });
      if (histErr) {
        console.warn('[Supabase] report_status_history insert warning:', histErr.message);
      }
      return true;
    }
  } catch (e) {
    console.warn('[Supabase] Failed inserting report remotely, keeping pending local copy', e);
  }
  return false;
}

export function isNotificationForUser(
  notif: Partial<AppNotification> | null | undefined,
  userId?: string | null,
  role?: string | null
): boolean {
  if (!notif || !notif.recipient_id) return false;
  const recipientId = String(notif.recipient_id).trim();
  if (!recipientId || LEGACY_SHARED_RECIPIENTS.has(recipientId)) {
    return false;
  }
  if (notif.recipient_role === 'legacy_unscoped') {
    return false;
  }

  const normalizedRole = (role || 'citizen').toLowerCase();
  if (normalizedRole === 'admin') {
    return notif.recipient_role === 'admin' || (Boolean(userId) && recipientId === userId);
  }

  if (!userId) return false;
  return (
    recipientId === userId &&
    (!notif.recipient_role || notif.recipient_role === 'citizen')
  );
}

function loadStoredNotifications(): AppNotification[] {
  try {
    const raw = localStorage.getItem(NOTIFICATIONS_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.error('Failed reading notifications storage', e);
  }

  return [];
}

function saveStoredNotifications(notifs: AppNotification[]) {
  try {
    localStorage.setItem(NOTIFICATIONS_STORAGE_KEY, JSON.stringify(notifs));
  } catch (e) {
    console.error('Failed saving notifications to storage', e);
  }
}

function loadStoredReports(): WasteReport[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.error('Failed reading reports storage', e);
  }

  const now = new Date();
  const seed: WasteReport[] = [
    {
      id: 'rep-101',
      report_number: 'REP-202610-0101',
      category_id: 'cat-01',
      category_name: 'General Municipal',
      bin_id: 'bin-01',
      latitude: 12.9716,
      longitude: 77.5946,
      address_description: 'Plaza West, near Civic Fountain',
      description: 'Public receptacle overflowing after weekend street fair.',
      photo_url: 'https://images.unsplash.com/photo-1530587191325-3db32d826c18?auto=format&fit=crop&w=600&q=80',
      priority: 'high',
      status: 'submitted',
      ui_state: 'Reported',
      created_at: new Date(now.getTime() - 42 * 60 * 1000).toISOString(),
      updated_at: new Date(now.getTime() - 42 * 60 * 1000).toISOString(),
      audit_trail: [
        {
          id: 'aud-1',
          timestamp: new Date(now.getTime() - 42 * 60 * 1000).toISOString(),
          action: 'Citizen report filed',
          actor_name: 'Resident Anita K.',
          actor_role: 'citizen',
          notes: 'Flagged with on-site GPS coordinates and photo.',
        },
      ],
    },
    {
      id: 'rep-102',
      report_number: 'REP-202610-0102',
      category_id: 'cat-02',
      category_name: 'Organic & Green Waste',
      bin_id: 'bin-02',
      latitude: 12.9734,
      longitude: 77.5962,
      address_description: 'Market Lane, stall 14 rear bay',
      description: 'Vegetable trimmings bin reached capacity.',
      photo_url: 'https://images.unsplash.com/photo-1605600659908-0ef719419d41?auto=format&fit=crop&w=600&q=80',
      priority: 'medium',
      status: 'assigned',
      ui_state: 'Assigned',
      created_at: new Date(now.getTime() - 110 * 60 * 1000).toISOString(),
      updated_at: new Date(now.getTime() - 75 * 60 * 1000).toISOString(),
      driver_id: 'driver-01',
      driver_name: 'Rajesh M. (Truck #04)',
      audit_trail: [
        {
          id: 'aud-2a',
          timestamp: new Date(now.getTime() - 110 * 60 * 1000).toISOString(),
          action: 'Citizen report filed',
          actor_name: 'Shopkeeper Tariq',
          actor_role: 'citizen',
        },
        {
          id: 'aud-2b',
          timestamp: new Date(now.getTime() - 75 * 60 * 1000).toISOString(),
          action: 'Dispatched to route driver',
          actor_name: 'Municipal Admin',
          actor_role: 'admin',
          notes: 'Assigned to Ward 1 compaction vehicle KA-01-EA-1234.',
        },
      ],
    },
    {
      id: 'rep-103',
      report_number: 'REP-202610-0103',
      category_id: 'cat-03',
      category_name: 'Dry Recyclables',
      bin_id: 'bin-03',
      latitude: 12.9688,
      longitude: 77.5912,
      address_description: 'Transit Station gate 3 recycling bank',
      description: 'Cardboard baling area stacked outside bin perimeter.',
      photo_url: 'https://images.unsplash.com/photo-1528323273322-d81458248d40?auto=format&fit=crop&w=600&q=80',
      proof_photo_url: 'https://images.unsplash.com/photo-1532996122724-e3c354a0b15b?auto=format&fit=crop&w=600&q=80',
      proof_notes: 'Bin emptied, loose boxes flattened and loaded into compaction unit. Pavement swept.',
      proof_submitted_at: new Date(now.getTime() - 15 * 60 * 1000).toISOString(),
      priority: 'high',
      status: 'completed',
      ui_state: 'Proof uploaded',
      created_at: new Date(now.getTime() - 180 * 60 * 1000).toISOString(),
      updated_at: new Date(now.getTime() - 15 * 60 * 1000).toISOString(),
      driver_id: 'driver-02',
      driver_name: 'Kiran P. (Truck #07)',
      audit_trail: [
        {
          id: 'aud-3a',
          timestamp: new Date(now.getTime() - 180 * 60 * 1000).toISOString(),
          action: 'Citizen report filed',
          actor_name: 'Commuter David L.',
          actor_role: 'citizen',
        },
        {
          id: 'aud-3b',
          timestamp: new Date(now.getTime() - 130 * 60 * 1000).toISOString(),
          action: 'Dispatched to route driver',
          actor_name: 'Municipal Admin',
          actor_role: 'admin',
        },
        {
          id: 'aud-3c',
          timestamp: new Date(now.getTime() - 15 * 60 * 1000).toISOString(),
          action: 'Proof of collection uploaded',
          actor_name: 'Admin Collector',
          actor_role: 'admin',
          notes: 'Uploaded photographic proof. Awaiting supervisor sign-off.',
        },
      ],
    },
    {
      id: 'rep-104',
      report_number: 'REP-202610-0104',
      category_id: 'cat-01',
      category_name: 'General Municipal',
      bin_id: 'bin-04',
      latitude: 12.965,
      longitude: 77.588,
      address_description: 'Harbor Promenade, fishing dock entrance',
      description: 'Fish market disposal barrel cleared.',
      photo_url: 'https://images.unsplash.com/photo-1530587191325-3db32d826c18?auto=format&fit=crop&w=600&q=80',
      proof_photo_url: 'https://images.unsplash.com/photo-1584438784894-089d6a62b8fa?auto=format&fit=crop&w=600&q=80',
      proof_notes: 'Dockside receptacle washed and relined.',
      proof_submitted_at: new Date(now.getTime() - 95 * 60 * 1000).toISOString(),
      verified_at: new Date(now.getTime() - 50 * 60 * 1000).toISOString(),
      verification_notes: 'Audited photographic proof against GPS metadata. Collection verified complete.',
      priority: 'low',
      status: 'verified',
      ui_state: 'Verified',
      created_at: new Date(now.getTime() - 300 * 60 * 1000).toISOString(),
      updated_at: new Date(now.getTime() - 50 * 60 * 1000).toISOString(),
      driver_id: 'driver-01',
      driver_name: 'Rajesh M.',
      audit_trail: [
        {
          id: 'aud-4a',
          timestamp: new Date(now.getTime() - 300 * 60 * 1000).toISOString(),
          action: 'Citizen report filed',
          actor_name: 'Fisherman Joseph',
          actor_role: 'citizen',
        },
        {
          id: 'aud-4b',
          timestamp: new Date(now.getTime() - 210 * 60 * 1000).toISOString(),
          action: 'Dispatched to route driver',
          actor_name: 'Municipal Admin',
          actor_role: 'admin',
        },
        {
          id: 'aud-4c',
          timestamp: new Date(now.getTime() - 95 * 60 * 1000).toISOString(),
          action: 'Proof of collection uploaded',
          actor_name: 'Admin Collector',
          actor_role: 'admin',
        },
        {
          id: 'aud-4d',
          timestamp: new Date(now.getTime() - 50 * 60 * 1000).toISOString(),
          action: 'Supervisor verified & approved',
          actor_name: 'Municipal Admin',
          actor_role: 'admin',
          notes: 'Collection formally marked complete in municipal ledger.',
        },
      ],
    },
  ];

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
  } catch (e) {
    // ignore
  }
  return seed;
}

function saveStoredReports(reports: WasteReport[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(reports));
  } catch (e) {
    console.error('Failed saving reports to storage', e);
  }
}

type RealtimeCallback = (reports: WasteReport[]) => void;
const subscribers: Set<RealtimeCallback> = new Set();

function notifySubscribers(reports: WasteReport[]) {
  subscribers.forEach((cb) => {
    try {
      cb(reports);
    } catch (err) {
      console.error('Realtime notification error', err);
    }
  });
}

type NotificationListener = (notification: AppNotification) => void;
interface ScopedNotificationSubscriber {
  listener: NotificationListener;
  userId?: string;
  role?: string;
}
const notificationListeners: Set<ScopedNotificationSubscriber> = new Set();

// Active realtime channel tracking
let reportsChannel: any = null;
let reportsPollTimer: ReturnType<typeof setInterval> | null = null;
let reportsVisibilityHandler: (() => void) | null = null;
let notifsChannel: any = null;
let notifsChannelScopeKey: string | null = null;

function mapSupabaseReport(r: any): WasteReport {
  return {
    id: r.id,
    report_number: r.report_number,
    ward_id: r.ward_id,
    ward_name: r.ward_name,
    category_id: r.category_id,
    category_name: r.category_name,
    bin_id: r.bin_id,
    latitude: Number(r.latitude),
    longitude: Number(r.longitude),
    address_description: r.address_description,
    description: r.description,
    photo_url: r.photo_url,
    priority: r.priority || 'medium',
    status: r.status,
    ui_state:
      r.ui_state ||
      (r.status === 'completed'
        ? 'Proof uploaded'
        : r.status === 'verified' || r.status === 'resolved'
        ? 'Verified'
        : r.status === 'assigned' || r.status === 'in_progress'
        ? 'Assigned'
        : 'Reported'),
    created_at: r.created_at,
    updated_at: r.updated_at,
    reporter_id: r.reporter_id,
    driver_id: r.driver_id,
    driver_name: r.driver_name,
    proof_photo_url: r.proof_photo_url,
    proof_notes: r.proof_notes,
    proof_submitted_at: r.proof_submitted_at,
    verified_at: r.verified_at,
    verification_notes: r.verification_notes,
    audit_trail: Array.isArray(r.audit_trail) ? r.audit_trail : [],
  };
}

async function getReportForMutation(reportId: string): Promise<{ reports: WasteReport[]; target: WasteReport }> {
  let reports = loadStoredReports();
  let target = reports.find((r) => r.id === reportId);
  if (!target) {
    reports = await api.getReports();
    target = reports.find((r) => r.id === reportId);
  }
  if (!target) throw new Error('Report not found');
  return { reports, target };
}

async function resolveReportReporterId(reportId: string, localTarget?: WasteReport): Promise<string | undefined> {
  if (localTarget?.reporter_id && !LEGACY_SHARED_RECIPIENTS.has(localTarget.reporter_id)) {
    return localTarget.reporter_id;
  }
  try {
    const { data } = await supabase
      .from('waste_reports')
      .select('reporter_id')
      .eq('id', reportId)
      .maybeSingle();
    const remoteReporterId = data?.reporter_id;
    if (typeof remoteReporterId === 'string' && !LEGACY_SHARED_RECIPIENTS.has(remoteReporterId.trim())) {
      return remoteReporterId.trim();
    }
  } catch {
    // ignore fallback lookup failure
  }
  return undefined;
}

async function notifyReportStatusRecipients(opts: {
  reportId: string;
  reporterId?: string;
  titleForReporter: string;
  messageForReporter: string;
  titleForAdmin: string;
  messageForAdmin: string;
  type: AppNotification['type'];
}) {
  const {
    reportId,
    reporterId,
    titleForReporter,
    messageForReporter,
    titleForAdmin,
    messageForAdmin,
    type,
  } = opts;

  // Notify ONLY the user who created this report (if known and not a legacy placeholder)
  if (reporterId && !LEGACY_SHARED_RECIPIENTS.has(reporterId.trim())) {
    await api.dispatchNotification({
      recipient_id: reporterId.trim(),
      recipient_role: 'citizen',
      report_id: reportId,
      title: titleForReporter,
      message: messageForReporter,
      type,
      is_read: false,
    });
  }

  // Always notify Admin(s)
  await api.dispatchNotification({
    recipient_id: 'admin-01',
    recipient_role: 'admin',
    report_id: reportId,
    title: titleForAdmin,
    message: messageForAdmin,
    type,
    is_read: false,
  });
}

export const api = {
  // Subscribe to real-time report & assignment updates via Supabase
  subscribe(callback: RealtimeCallback) {
    subscribers.add(callback);

    // Initial broadcast with current data
    api.getReports().then((reps) => callback(reps));

    // Connect Supabase Realtime channel if not already established
    if (!reportsChannel) {
      try {
        reportsChannel = supabase
          .channel('public:waste_reports')
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'waste_reports' },
            async () => {
              const freshReports = await api.getReports();
              notifySubscribers(freshReports);
            }
          )
          .subscribe();
      } catch (err) {
        console.warn('[Supabase Realtime] Could not connect channel, using fallback', err);
      }
    }

    // Background sync (handles WebSocket drops/sleep across mobile & desktop)
    if (!reportsPollTimer) {
      reportsPollTimer = setInterval(() => {
        api.getReports().then((fresh) => notifySubscribers(fresh));
      }, 10000);
    }

    if (typeof window !== 'undefined' && !reportsVisibilityHandler) {
      reportsVisibilityHandler = () => {
        if (typeof document === 'undefined' || document.visibilityState === 'visible') {
          api.getReports().then((fresh) => notifySubscribers(fresh));
        }
      };
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', reportsVisibilityHandler);
      }
      window.addEventListener('focus', reportsVisibilityHandler);
    }

    return () => {
      subscribers.delete(callback);
      if (subscribers.size === 0) {
        if (reportsPollTimer) {
          clearInterval(reportsPollTimer);
          reportsPollTimer = null;
        }
        if (typeof window !== 'undefined' && reportsVisibilityHandler) {
          if (typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', reportsVisibilityHandler);
          }
          window.removeEventListener('focus', reportsVisibilityHandler);
          reportsVisibilityHandler = null;
        }
        if (reportsChannel) {
          supabase.removeChannel(reportsChannel);
          reportsChannel = null;
        }
      }
    };
  },

  async getWards(): Promise<Ward[]> {
    // Wards removed — unified global municipal model
    return [];
  },

  async getCategories(): Promise<WasteCategory[]> {
    try {
      const { data, error } = await supabase
        .from('waste_categories')
        .select('*')
        .order('name', { ascending: true });

      if (!error && data && data.length > 0) {
        return data as WasteCategory[];
      }
    } catch (e) {
      console.warn('[Supabase] Falling back to default categories', e);
    }
    return INITIAL_CATEGORIES;
  },

  async getReports(_wardId?: string): Promise<WasteReport[]> {
    // First flush any locally created reports that haven't synced to Supabase yet
    const pendingBefore = loadPendingSyncReports();
    const stillPending: WasteReport[] = [];
    for (const pendingRep of pendingBefore) {
      const synced = await insertReportToSupabase(pendingRep);
      if (!synced) {
        stillPending.push(pendingRep);
      }
    }
    savePendingSyncReports(stillPending);

    try {
      let { data, error } = await supabase
        .from('waste_reports')
        .select('*')
        .is('deleted_at', null)
        .order('created_at', { ascending: false });

      // Fallback if deleted_at column doesn't exist yet on an older Supabase table
      if (error) {
        console.warn('[Supabase] getReports primary query failed, retrying without deleted_at filter:', error.message);
        const retryRes = await supabase
          .from('waste_reports')
          .select('*')
          .order('created_at', { ascending: false });
        data = retryRes.data;
        error = retryRes.error;
      }

      if (error) {
        console.error('[Supabase] getReports query failed:', error.message);
      } else if (Array.isArray(data)) {
        const remoteFormatted: WasteReport[] = data
          .filter((r: any) => !r.deleted_at)
          .map(mapSupabaseReport);

        const remoteIds = new Set(remoteFormatted.map((r) => r.id));
        const remainingPending = stillPending.filter((p) => !remoteIds.has(p.id));
        if (remainingPending.length !== stillPending.length) {
          savePendingSyncReports(remainingPending);
        }

        const merged = [...remainingPending, ...remoteFormatted];
        saveStoredReports(merged);
        return merged;
      }
    } catch (e) {
      console.warn('[Supabase] getReports error, using local fallback', e);
    }

    return loadStoredReports();
  },

  async refreshReports(): Promise<WasteReport[]> {
    const fresh = await this.getReports();
    notifySubscribers(fresh);
    return fresh;
  },

  async createReport(payload: {
    ward_id?: string;
    category_id?: string;
    latitude: number;
    longitude: number;
    address_description: string;
    description: string;
    photo_url?: string;
    priority?: 'low' | 'medium' | 'high' | 'urgent';
    reporter_id?: string;
  }): Promise<WasteReport> {
    const categories = await this.getCategories();
    const category = categories.find((c) => c.id === payload.category_id) || categories[0];

    const newReport: WasteReport = {
      id: `rep-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      report_number: `REP-202610-${Math.floor(1000 + Math.random() * 9000)}`,
      category_id: category?.id || 'cat-01',
      category_name: category?.name || 'General Municipal',
      reporter_id: payload.reporter_id || undefined,
      latitude: payload.latitude,
      longitude: payload.longitude,
      address_description: payload.address_description,
      description: payload.description,
      photo_url: payload.photo_url || 'https://images.unsplash.com/photo-1530587191325-3db32d826c18?auto=format&fit=crop&w=600&q=80',
      priority: payload.priority || 'medium',
      status: 'submitted',
      ui_state: 'Reported',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      audit_trail: [
        {
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: 'Citizen report filed',
          actor_name: 'Civic Reporter',
          actor_role: 'citizen',
          notes: 'Submitted via Civic Web Portal with GPS location.',
        },
      ],
    };

    const synced = await insertReportToSupabase(newReport);
    if (!synced) {
      const pending = loadPendingSyncReports();
      savePendingSyncReports([newReport, ...pending.filter((p) => p.id !== newReport.id)]);
    }

    // Local state & notification update
    const current = loadStoredReports();
    const updated = [newReport, ...current.filter((r) => r.id !== newReport.id)];
    saveStoredReports(updated);
    notifySubscribers(updated);

    // Notify ONLY Admin(s) when a report is created — never notify other regular users
    await api.dispatchNotification({
      recipient_id: 'admin-01',
      recipient_role: 'admin',
      report_id: newReport.id,
      title: 'New Dustbin Report',
      message: `New dustbin report at ${newReport.address_description}`,
      type: 'NEW_REPORT',
      is_read: false,
    });

    return newReport;
  },

  async scheduleCollection(reportId: string): Promise<WasteReport> {
    return this.assignToDriver(reportId, 'Municipal Admin Collection Fleet');
  },

  async assignToDriver(reportId: string, driverName: string): Promise<WasteReport> {
    const { reports, target } = await getReportForMutation(reportId);

    target.status = 'assigned';
    target.ui_state = 'Assigned';
    target.driver_name = driverName;
    target.driver_id = 'driver-01';
    target.updated_at = new Date().toISOString();
    target.audit_trail.push({
      id: `aud-${Date.now()}`,
      timestamp: new Date().toISOString(),
      action: 'Dispatched to route driver',
      actor_name: 'Municipal Admin',
      actor_role: 'admin',
      notes: `Assigned to driver ${driverName} for scheduled collection.`,
    });

    // Update Supabase
    try {
      await supabase
        .from('waste_reports')
        .update({
          status: 'assigned',
          ui_state: 'Assigned',
          driver_name: driverName,
          driver_id: 'driver-01',
          audit_trail: target.audit_trail,
          updated_at: target.updated_at,
        })
        .eq('id', reportId);

      await supabase.from('report_status_history').insert({
        report_id: reportId,
        previous_status: 'submitted',
        new_status: 'assigned',
        reason: `Assigned to ${driverName}`,
      });

      // Insert collection assignment
      await supabase.from('collection_assignments').insert({
        assignment_code: `ASN-${Date.now().toString(36).toUpperCase()}`,
        report_id: reportId,
        driver_id: 'driver-01',
        scheduled_date: new Date().toISOString().split('T')[0],
        status: 'assigned',
        notes: `Assigned to driver ${driverName}`,
      });
    } catch (e) {
      console.warn('[Supabase] assignToDriver remote error', e);
    }

    saveStoredReports(reports);
    notifySubscribers(reports);

    const reporterId = await resolveReportReporterId(reportId, target);
    await notifyReportStatusRecipients({
      reportId: target.id,
      reporterId,
      titleForReporter: 'Pickup Scheduled',
      messageForReporter: `A collection crew has been assigned to your report at ${target.address_description}.`,
      titleForAdmin: 'Pickup Task Assigned',
      messageForAdmin: `Report ${target.report_number} at ${target.address_description} assigned to ${driverName}.`,
      type: 'TASK_ASSIGNED',
    });

    return target;
  },

  async uploadProof(
    reportId: string,
    proofPhotoUrl: string,
    proofNotes: string
  ): Promise<WasteReport> {
    if (!proofPhotoUrl) {
      throw new Error('Mandatory photographic evidence missing. A stop cannot advance without proof.');
    }

    const { reports, target } = await getReportForMutation(reportId);

    target.status = 'completed';
    target.ui_state = 'Proof uploaded';
    target.proof_photo_url = proofPhotoUrl;
    target.proof_notes = proofNotes;
    target.proof_submitted_at = new Date().toISOString();
    target.updated_at = new Date().toISOString();
    target.audit_trail.push({
      id: `aud-${Date.now()}`,
      timestamp: new Date().toISOString(),
      action: 'Proof of collection uploaded',
      actor_name: target.driver_name || 'Admin Collector',
      actor_role: 'admin',
      notes: proofNotes || 'Photographic proof submitted for verification.',
    });

    // Update Supabase
    try {
      await supabase
        .from('waste_reports')
        .update({
          status: 'completed',
          ui_state: 'Proof uploaded',
          proof_photo_url: proofPhotoUrl,
          proof_notes: proofNotes,
          proof_submitted_at: target.proof_submitted_at,
          audit_trail: target.audit_trail,
          updated_at: target.updated_at,
        })
        .eq('id', reportId);

      await supabase.from('report_status_history').insert({
        report_id: reportId,
        previous_status: 'assigned',
        new_status: 'completed',
        reason: proofNotes,
      });
    } catch (e) {
      console.warn('[Supabase] uploadProof remote error', e);
    }

    saveStoredReports(reports);
    notifySubscribers(reports);

    const reporterId = await resolveReportReporterId(reportId, target);
    await notifyReportStatusRecipients({
      reportId: target.id,
      reporterId,
      titleForReporter: 'Collection Proof Uploaded',
      messageForReporter: `Collection proof was uploaded for your report at ${target.address_description} and awaits verification.`,
      titleForAdmin: 'Proof Uploaded — Needs Audit',
      messageForAdmin: `Collection proof submitted for ${target.report_number} at ${target.address_description}.`,
      type: 'report_update',
    });

    return target;
  },

  async verifyCollection(
    reportId: string,
    notes: string = 'Audited photographic proof against initial report. Verified clean.'
  ): Promise<WasteReport> {
    const { reports, target } = await getReportForMutation(reportId);

    if (!target.proof_photo_url) {
      throw new Error('Cannot verify collection without photographic proof of work.');
    }

    target.status = 'verified';
    target.ui_state = 'Verified';
    target.verified_at = new Date().toISOString();
    target.verification_notes = notes;
    target.updated_at = new Date().toISOString();
    target.audit_trail.push({
      id: `aud-${Date.now()}`,
      timestamp: new Date().toISOString(),
      action: 'Admin verified & approved',
      actor_name: 'Municipal Admin',
      actor_role: 'admin',
      notes,
    });

    // Update Supabase
    try {
      await supabase
        .from('waste_reports')
        .update({
          status: 'verified',
          ui_state: 'Verified',
          verified_at: target.verified_at,
          verification_notes: notes,
          audit_trail: target.audit_trail,
          updated_at: target.updated_at,
        })
        .eq('id', reportId);

      await supabase.from('report_status_history').insert({
        report_id: reportId,
        previous_status: 'completed',
        new_status: 'verified',
        reason: notes,
      });
    } catch (e) {
      console.warn('[Supabase] verifyCollection remote error', e);
    }

    // Dispatch completion notification ONLY to the report creator (if known) and Admin
    const reporterId = await resolveReportReporterId(reportId, target);
    await notifyReportStatusRecipients({
      reportId: target.id,
      reporterId,
      titleForReporter: 'Dustbin Cleaned',
      messageForReporter: `Your reported dustbin at ${target.address_description} has been cleaned.`,
      titleForAdmin: 'Pickup Task Completed',
      messageForAdmin: `Dustbin at ${target.address_description} has been cleaned and verified.`,
      type: 'TASK_COMPLETED',
    });

    saveStoredReports(reports);
    notifySubscribers(reports);
    return target;
  },

  async rejectProof(reportId: string, reason: string): Promise<WasteReport> {
    if (!reason || reason.trim().length === 0) {
      throw new Error('Please specify a rejection reason for the audit trail.');
    }

    const { reports, target } = await getReportForMutation(reportId);

    target.status = 'assigned';
    target.ui_state = 'Assigned';
    target.proof_photo_url = undefined;
    target.proof_notes = undefined;
    target.updated_at = new Date().toISOString();
    target.audit_trail.push({
      id: `aud-${Date.now()}`,
      timestamp: new Date().toISOString(),
      action: 'Admin rejected proof — reassigned for remediation',
      actor_name: 'Municipal Admin',
      actor_role: 'admin',
      notes: reason,
    });

    // Update Supabase
    try {
      await supabase
        .from('waste_reports')
        .update({
          status: 'assigned',
          ui_state: 'Assigned',
          proof_photo_url: null,
          proof_notes: null,
          audit_trail: target.audit_trail,
          updated_at: target.updated_at,
        })
        .eq('id', reportId);

      await supabase.from('report_status_history').insert({
        report_id: reportId,
        previous_status: 'completed',
        new_status: 'assigned',
        reason,
      });
    } catch (e) {
      console.warn('[Supabase] rejectProof remote error', e);
    }

    saveStoredReports(reports);
    notifySubscribers(reports);

    const reporterId = await resolveReportReporterId(reportId, target);
    await notifyReportStatusRecipients({
      reportId: target.id,
      reporterId,
      titleForReporter: 'Collection Proof Rejected',
      messageForReporter: `Collection proof for ${target.address_description} was rejected and reassigned for cleanup.`,
      titleForAdmin: 'Proof Rejected — Reassigned',
      messageForAdmin: `Proof rejected for ${target.report_number} (${reason.trim()}).`,
      type: 'report_update',
    });

    return target;
  },

  async deleteReport(reportId: string): Promise<boolean> {
    const reports = loadStoredReports();
    const updated = reports.filter((r) => r.id !== reportId);

    const pending = loadPendingSyncReports();
    if (pending.some((p) => p.id === reportId)) {
      savePendingSyncReports(pending.filter((p) => p.id !== reportId));
    }

    try {
      await supabase
        .from('waste_reports')
        .update({ deleted_at: new Date().toISOString() })
        .eq('id', reportId);
    } catch (e) {
      console.warn('[Supabase] deleteReport remote error', e);
    }

    saveStoredReports(updated);
    notifySubscribers(updated);
    return true;
  },

  // Storage photo upload to Supabase bucket 'waste-photos'
  async uploadPhotoFile(file: File): Promise<string> {
    try {
      const ext = file.name.split('.').pop() || 'jpg';
      const fileName = `${Date.now()}-${Math.random().toString(36).substring(2, 8)}.${ext}`;
      const filePath = `uploads/${fileName}`;

      const { data, error } = await supabase.storage
        .from('waste-photos')
        .upload(filePath, file, { cacheControl: '3600', upsert: true });

      if (error) {
        console.warn('[Supabase Storage] Upload error, using object URL', error);
        return URL.createObjectURL(file);
      }

      const { data: urlData } = supabase.storage
        .from('waste-photos')
        .getPublicUrl(data.path);

      return urlData.publicUrl;
    } catch (err) {
      console.error('[Supabase Storage] Exception uploading photo', err);
      return URL.createObjectURL(file);
    }
  },

  // Resets data to initial demo state
  resetDemoData() {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(NOTIFICATIONS_STORAGE_KEY);
    const fresh = loadStoredReports();
    notifySubscribers(fresh);
    return fresh;
  },

  // --- Role-Based & Recipient-Scoped Notifications with Supabase ---
  async getNotifications(
    role?: string,
    unreadOnly: boolean = false,
    userId?: string
  ): Promise<{ notifications: AppNotification[]; unread_count: number }> {
    const normalizedRole = (role || 'citizen').toLowerCase();

    // Non-admin users MUST have a userId; otherwise return empty (never leak unscoped rows)
    if (normalizedRole !== 'admin' && !userId) {
      return { notifications: [], unread_count: 0 };
    }

    // 1. Prefer database-enforced RPC when available
    try {
      const { data: rpcData, error: rpcError } = await supabase.rpc('get_scoped_notifications', {
        p_user_id: userId || '',
        p_role: normalizedRole,
        p_unread_only: unreadOnly,
      });

      if (!rpcError && Array.isArray(rpcData)) {
        const scoped = rpcData
          .map((n: any) => ({
            id: n.id,
            recipient_id: n.recipient_id,
            recipient_role: n.recipient_role,
            report_id: n.report_id,
            title: n.title,
            message: n.message,
            type: n.type,
            is_read: Boolean(n.is_read),
            read_at: n.read_at,
            created_at: n.created_at,
          }))
          .filter((n) => isNotificationForUser(n, userId, normalizedRole));
        const unreadCount = scoped.filter((n) => !n.is_read).length;
        return { notifications: scoped, unread_count: unreadCount };
      }
    } catch {
      // RPC not yet deployed on database — fall through to scoped table query
    }

    // 2. Scoped Supabase table query (strictly filtered by recipient_id for regular users)
    try {
      let query = supabase
        .from('notifications')
        .select('*')
        .order('created_at', { ascending: false });

      if (normalizedRole === 'admin') {
        if (userId) {
          query = query.or(`recipient_role.eq.admin,recipient_id.eq.${userId}`);
        } else {
          query = query.eq('recipient_role', 'admin');
        }
      } else {
        query = query.eq('recipient_id', userId as string);
      }

      if (unreadOnly) {
        query = query.eq('is_read', false);
      }

      const { data, error } = await query;
      if (!error && Array.isArray(data)) {
        const notifs: AppNotification[] = data
          .map((n: any) => ({
            id: n.id,
            recipient_id: n.recipient_id,
            recipient_role: n.recipient_role,
            report_id: n.report_id,
            title: n.title,
            message: n.message,
            type: n.type,
            is_read: Boolean(n.is_read),
            read_at: n.read_at,
            created_at: n.created_at,
          }))
          .filter((n) => isNotificationForUser(n, userId, normalizedRole));
        const unreadCount = notifs.filter((n) => !n.is_read).length;
        return { notifications: notifs, unread_count: unreadCount };
      }
    } catch (e) {
      console.warn('[Supabase] getNotifications fallback', e);
    }

    // 3. Offline local fallback — still strictly scoped to current userId / role
    const all = loadStoredNotifications();
    const filtered = all.filter((n) => isNotificationForUser(n, userId, normalizedRole));
    const finalNotifs = unreadOnly ? filtered.filter((n) => !n.is_read) : filtered;
    const unreadCount = filtered.filter((n) => !n.is_read).length;

    return {
      notifications: finalNotifs,
      unread_count: unreadCount,
    };
  },

  async markNotificationRead(id: string, userId?: string, role?: string): Promise<void> {
    const normalizedRole = (role || 'citizen').toLowerCase();
    if (normalizedRole !== 'admin' && !userId) return;

    try {
      const { error: rpcError } = await supabase.rpc('mark_scoped_notification_read', {
        p_notif_id: id,
        p_user_id: userId || '',
        p_role: normalizedRole,
      });

      if (rpcError) {
        let query = supabase
          .from('notifications')
          .update({ is_read: true, read_at: new Date().toISOString() })
          .eq('id', id);

        if (normalizedRole === 'admin') {
          if (userId) {
            query = query.or(`recipient_role.eq.admin,recipient_id.eq.${userId}`);
          } else {
            query = query.eq('recipient_role', 'admin');
          }
        } else {
          query = query.eq('recipient_id', userId as string);
        }
        await query;
      }
    } catch (e) {
      console.warn('[Supabase] markNotificationRead error', e);
    }

    const all = loadStoredNotifications();
    const updated = all.map((n) =>
      n.id === id && isNotificationForUser(n, userId, normalizedRole)
        ? { ...n, is_read: true, read_at: new Date().toISOString() }
        : n
    );
    saveStoredNotifications(updated);
  },

  async markAllNotificationsRead(role?: string, userId?: string): Promise<void> {
    const normalizedRole = (role || 'citizen').toLowerCase();
    if (normalizedRole !== 'admin' && !userId) return;

    try {
      const { error: rpcError } = await supabase.rpc('mark_all_scoped_notifications_read', {
        p_user_id: userId || '',
        p_role: normalizedRole,
      });

      if (rpcError) {
        let query = supabase
          .from('notifications')
          .update({ is_read: true, read_at: new Date().toISOString() })
          .eq('is_read', false);

        if (normalizedRole === 'admin') {
          if (userId) {
            query = query.or(`recipient_role.eq.admin,recipient_id.eq.${userId}`);
          } else {
            query = query.eq('recipient_role', 'admin');
          }
        } else {
          query = query.eq('recipient_id', userId as string);
        }
        await query;
      }
    } catch (e) {
      console.warn('[Supabase] markAllNotificationsRead error', e);
    }

    const all = loadStoredNotifications();
    const updated = all.map((n) => {
      if (isNotificationForUser(n, userId, normalizedRole)) {
        return { ...n, is_read: true, read_at: new Date().toISOString() };
      }
      return n;
    });
    saveStoredNotifications(updated);
  },

  async dispatchNotification(notif: Omit<AppNotification, 'id' | 'created_at'>): Promise<AppNotification> {
    if (!notif.recipient_id || LEGACY_SHARED_RECIPIENTS.has(String(notif.recipient_id).trim())) {
      throw new Error('Cannot dispatch notification without an explicit recipient_id.');
    }

    const created: AppNotification = {
      ...notif,
      recipient_role: notif.recipient_role || 'citizen',
      id: `notif-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      created_at: new Date().toISOString(),
    };

    try {
      const { error } = await supabase.from('notifications').insert({
        id: created.id,
        recipient_id: created.recipient_id,
        recipient_role: created.recipient_role,
        report_id: created.report_id,
        title: created.title,
        message: created.message,
        type: created.type,
        is_read: false,
        created_at: created.created_at,
      });
      if (error) {
        console.error('[Supabase] dispatchNotification insert failed:', error.message, error.details);
      }
    } catch (e) {
      console.warn('[Supabase] dispatchNotification remote insert error', e);
    }

    const all = loadStoredNotifications();
    const updated = [created, ...all];
    saveStoredNotifications(updated);

    notificationListeners.forEach((entry) => {
      try {
        if (isNotificationForUser(created, entry.userId, entry.role)) {
          entry.listener(created);
        }
      } catch (e) {
        console.error('Notification listener error', e);
      }
    });

    return created;
  },

  subscribeNotifications(
    listener: NotificationListener,
    scope?: { userId?: string; role?: string }
  ): () => void {
    const entry: ScopedNotificationSubscriber = {
      listener,
      userId: scope?.userId,
      role: (scope?.role || 'citizen').toLowerCase(),
    };
    notificationListeners.add(entry);

    const scopeKey = `${entry.role}:${entry.userId || ''}`;
    if (notifsChannel && notifsChannelScopeKey !== scopeKey) {
      supabase.removeChannel(notifsChannel);
      notifsChannel = null;
      notifsChannelScopeKey = null;
    }

    if (!notifsChannel && (entry.role === 'admin' || entry.userId)) {
      try {
        const filter =
          entry.role === 'admin'
            ? 'recipient_role=eq.admin'
            : `recipient_id=eq.${entry.userId}`;

        notifsChannelScopeKey = scopeKey;
        notifsChannel = supabase
          .channel(`public:notifications:${scopeKey}:${Date.now()}`)
          .on(
            'postgres_changes',
            { event: 'INSERT', schema: 'public', table: 'notifications', filter },
            (payload) => {
              if (payload.new) {
                const incoming = payload.new as AppNotification;
                notificationListeners.forEach((sub) => {
                  if (isNotificationForUser(incoming, sub.userId, sub.role)) {
                    sub.listener(incoming);
                  }
                });
              }
            }
          )
          .subscribe();
      } catch (e) {
        console.warn('[Supabase Realtime] notifications subscription failed', e);
      }
    }

    return () => {
      notificationListeners.delete(entry);
      if (notificationListeners.size === 0 && notifsChannel) {
        supabase.removeChannel(notifsChannel);
        notifsChannel = null;
        notifsChannelScopeKey = null;
      }
    };
  },

  initNotificationStream(token?: string) {
    // Supabase Realtime handles push notifications natively
    return () => {};
  },
};
