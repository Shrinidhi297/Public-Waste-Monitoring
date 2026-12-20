import { wardless } from '../lib/api';
import { useSearchParams } from 'react-router-dom';
import { queue, defaults, summarize, progress } from '../lib/workflow';
import React, { useState } from 'react';
import { useReports } from '../hooks/useReports';
import { useAuthRole } from '../hooks/useAuthRole';
import { WasteReport, api } from '../lib/api';
import { StateChip } from '../components/StateChip';
import {
  ShieldAlert,
  ShieldCheck,
  Truck,
  User,
  Trash2,
  CheckCircle2,
  RefreshCw,
  Search,
  Filter,
  Database,
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Sparkles,
  ExternalLink,
} from 'lucide-react';
import { InteractiveHoverButton } from '@/components/ui/interactive-hover-button';
import { AdminVerification } from './AdminVerification';
import { AdminCollections } from './AdminCollections';

export function AdminPortal() {
  const { reports, deleteReport } = useReports();
  const { userName, userEmail, role } = useAuthRole();

  const [options, setOptions] = useState<Awaited<ReturnType<typeof api.options>>>();
  React.useEffect(() => {
    api
      .options()
      .then(setOptions)
      .catch((e) => alert(String(e)));
  }, []);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [activeTab, setActiveTab] = useState<
    'reports' | 'verification' | 'collections' | 'personnel' | 'fleet'
  >('reports');
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const handleRefreshReports = async () => {
    setRefreshing(true);
    try {
      await api.refreshReports().catch((e) => alert(String(e)));
      setOptions(await api.options().catch(() => undefined));
    } finally {
      setRefreshing(false);
    }
  };

  // Global filter across all reports (single unified Admin scope)
  const [filters, setFilters] = useState(defaults);
  const [page, setPage] = useState(0);
  React.useEffect(() => setPage(0), [filters, statusFilter, searchQuery]);
  const matches = reports.filter((report) => {
    const matchesStatus =
      statusFilter === 'all' ||
      (report.status === 'rejected' ? 'Rejected' : report.ui_state) === statusFilter;
    const matchesSearch =
      searchQuery === '' ||
      report.report_number.toLowerCase().includes(searchQuery.toLowerCase()) ||
      report.address_description.toLowerCase().includes(searchQuery.toLowerCase()) ||
      report.description.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  const result = queue(matches, filters);
  const pages = Math.max(1, Math.ceil(result.length / 15));
  const current = Math.min(page, pages - 1);
  const filteredReports = result.slice(current * 15, current * 15 + 15);
  const stats = summarize(reports);
  // KPI calculations
  const totalReports = reports.length;
  const verifiedCount = reports.filter((r) => r.ui_state === 'Verified').length;
  const proofCount = reports.filter((r) => r.ui_state === 'Proof uploaded').length;
  const assignedCount = reports.filter((r) => r.ui_state === 'Assigned').length;
  const reportedCount = reports.filter((r) => r.status !== 'rejected' && r.ui_state === 'Reported').length;
  const resolutionRate = stats.resolution;

  const [reviewId, setReviewId] = useState('');
  const [params] = useSearchParams();
  React.useEffect(() => {
    const id = params.get('report');
    if (id) {
      const target = reports.find((r) => r.id === id);
      if (target?.status === 'rejected') {
        setSearchQuery(target.report_number);
        setActiveTab('reports');
      } else {
        setReviewId(id);
        setActiveTab('verification');
      }
    }
  }, [params, reports.length]);
  const handleAdminVerify = (id: string) => {
    setReviewId(id);
    setActiveTab('verification');
  };
  const handleAdminDelete = async (reportId: string, reportNumber: string) => {
    if (
      !confirm(`Are you sure you want to archive report ${reportNumber}? It will leave the active board.`)
    ) {
      return;
    }
    setProcessingId(reportId);
    try {
      await deleteReport(reportId);
      setToastMessage(`Report ${reportNumber} archived.`);
      setTimeout(() => setToastMessage(null), 4000);
    } catch (err: any) {
      alert(err.message || 'Failed to delete report.');
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <div className="relative z-10 min-h-screen min-h-[100dvh] pt-20 xs:pt-24 sm:pt-28 pb-[max(4rem,calc(env(safe-area-inset-bottom)+2rem))] px-3.5 xs:px-4 sm:px-6 max-w-7xl 3xl:max-w-[1440px] mx-auto space-y-6 sm:space-y-8 pointer-events-auto">
      {/* Toast Feedback */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-3 right-3 sm:left-auto sm:right-8 sm:max-w-md z-50 p-4 rounded-2xl glass-panel text-ink shadow-2xl border border-amber-500/40 bg-panel/95 flex items-center gap-2.5 text-xs font-semibold animate-in fade-in slide-in-from-bottom-4 pointer-events-auto"
        >
          <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Header Banner */}
      <div className="p-4 sm:p-6 rounded-2xl sm:rounded-3xl glass-panel border border-amber-500/30 bg-panel/90 shadow-2xl space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3 sm:gap-3.5">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shadow-lg shrink-0">
              <ShieldAlert className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30 uppercase tracking-wider mb-1">
                <Sparkles className="w-3 h-3" />
                <span>Municipal Master Command</span>
              </div>
              <h1 className="font-headline font-extrabold text-xl sm:text-3xl text-ink tracking-tight">
                Admin Operations & Governance Portal
              </h1>
              <p className="text-xs sm:text-sm text-muted">
                Executive oversight across all municipal operations, driver fleet dispatches, and verification
                audits.
              </p>
            </div>
          </div>

          {/* Admin Identity Card */}
          <div className="p-3 px-4 rounded-2xl bg-glass border border-white/[0.08] flex items-center gap-3 self-start md:self-auto max-w-full">
            <div className="w-9 h-9 rounded-full bg-accent/20 border border-accent/40 flex items-center justify-center text-accent font-headline font-bold text-sm shrink-0">
              A
            </div>
            <div className="flex flex-col text-left min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-headline font-bold text-xs text-ink truncate">{userName}</span>
                <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold bg-amber-500/20 text-amber-400 border border-amber-500/40 shrink-0">
                  SUPER ADMIN
                </span>
              </div>
              <span className="text-[11px] text-muted truncate">{userEmail || 'sngangur123@gmail.com'}</span>
            </div>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-1.5 sm:gap-2 pt-2 border-t border-line/50 flex-wrap">
          <button
            onClick={() => setActiveTab('reports')}
            className={`px-3 sm:px-4 py-2 min-h-[40px] rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'reports'
                ? 'btn-accent font-bold shadow-sm'
                : 'text-muted hover:text-ink hover:bg-glass'
            }`}
          >
            All Reports ({reports.length})
          </button>
          <button
            onClick={() => setActiveTab('verification')}
            className={`px-3 sm:px-4 py-2 min-h-[40px] rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'verification'
                ? 'btn-accent font-bold shadow-sm'
                : 'text-muted hover:text-ink hover:bg-glass'
            }`}
          >
            Verification & Audit ({proofCount})
          </button>
          <button
            onClick={() => setActiveTab('collections')}
            className={`px-3 sm:px-4 py-2 min-h-[40px] rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'collections'
                ? 'btn-accent font-bold shadow-sm'
                : 'text-muted hover:text-ink hover:bg-glass'
            }`}
          >
            Collections & Proofs ({assignedCount})
          </button>
          <button
            onClick={() => setActiveTab('personnel')}
            className={`px-3 sm:px-4 py-2 min-h-[40px] rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'personnel'
                ? 'btn-accent font-bold shadow-sm'
                : 'text-muted hover:text-ink hover:bg-glass'
            }`}
          >
            RBAC & Roles
          </button>
          <button
            onClick={() => setActiveTab('fleet')}
            className={`px-3 sm:px-4 py-2 min-h-[40px] rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'fleet'
                ? 'btn-accent font-bold shadow-sm'
                : 'text-muted hover:text-ink hover:bg-glass'
            }`}
          >
            Telemetry & Fleet
          </button>
        </div>
      </div>

      {/* KPI Overview Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
        <div className="p-4 rounded-2xl glass-panel border border-line space-y-1">
          <span className="text-[11px] font-medium text-muted uppercase tracking-wider">Total Reports</span>
          <div className="font-headline font-extrabold text-2xl text-ink">{totalReports}</div>
          <span className="text-[10px] text-muted">All municipal reports</span>
        </div>
        <div className="p-4 rounded-2xl glass-panel border border-amber-500/30 bg-amber-500/5 space-y-1">
          <span className="text-[11px] font-medium text-amber-400 uppercase tracking-wider">
            Pending Pickup
          </span>
          <div className="font-headline font-extrabold text-2xl text-amber-400">{reportedCount}</div>
          <span className="text-[10px] text-muted">Awaiting driver dispatch</span>
        </div>
        <div className="p-4 rounded-2xl glass-panel border border-blue-500/30 bg-blue-500/5 space-y-1">
          <span className="text-[11px] font-medium text-blue-400 uppercase tracking-wider">In Progress</span>
          <div className="font-headline font-extrabold text-2xl text-blue-400">{assignedCount}</div>
          <span className="text-[10px] text-muted">Drivers on route</span>
        </div>
        <div className="p-4 rounded-2xl glass-panel border border-purple-500/30 bg-purple-500/5 space-y-1">
          <span className="text-[11px] font-medium text-purple-400 uppercase tracking-wider">
            Awaiting Audit
          </span>
          <div className="font-headline font-extrabold text-2xl text-purple-400">{proofCount}</div>
          <span className="text-[10px] text-muted">Photo proof submitted</span>
        </div>
        <div className="p-4 rounded-2xl glass-panel border border-emerald-500/30 bg-emerald-500/5 space-y-1">
          <span className="text-[11px] font-medium text-emerald-400 uppercase tracking-wider">
            Verified Clean
          </span>
          <div className="font-headline font-extrabold text-2xl text-emerald-400">{verifiedCount}</div>
          <span className="text-[10px] text-muted">Audited & certified</span>
        </div>
        <div className="p-4 rounded-2xl glass-panel border border-accent/40 bg-accent/5 space-y-1">
          <span className="text-[11px] font-medium text-accent uppercase tracking-wider">Clean Rate</span>
          <div className="font-headline font-extrabold text-2xl text-accent">{resolutionRate}%</div>
          <span className="text-[10px] text-muted">Completion efficiency</span>
        </div>
      </div>

      {/* TAB 1: ALL REPORTS MASTER TABLE */}
      {activeTab === 'reports' && (
        <div className="p-4 sm:p-6 rounded-2xl sm:rounded-3xl glass-panel border border-line shadow-xl space-y-5">
          {/* Controls: Search & Status Filter */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-1 w-full sm:max-w-md">
              <div className="relative w-full">
                <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search by ticket #, location, or notes..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 sm:py-2 rounded-xl border border-line bg-panel text-ink text-xs focus:border-accent"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Status Filter */}
              <div className="flex items-center gap-1.5 flex-1 sm:flex-initial">
                <Filter className="w-3.5 h-3.5 text-muted shrink-0" />
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="w-full sm:w-auto p-2 rounded-xl border border-line bg-panel text-ink text-xs focus:border-accent"
                >
                  <option value="all">All Stages</option>
                  <option value="Reported">Reported</option>
                  <option value="Assigned">Assigned</option>
                  <option value="Proof uploaded">Proof Uploaded</option>
                  <option value="Verified">Verified</option>
                  <option value="Rejected">Rejected</option>
                </select>
              </div>

              <button
                type="button"
                onClick={handleRefreshReports}
                disabled={refreshing}
                className="p-2 px-3 rounded-xl border border-line bg-panel hover:border-accent text-ink text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
                title="Sync latest reports"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Refresh</span>
              </button>
            </div>
          </div>

          <section aria-label="Collection queue" className="mb-4 space-y-3 text-xs text-ink">
            <div className="flex flex-wrap gap-3 text-muted">
              <span>{stats.overdue} overdue</span>
              <span>{stats.reopened} reopened</span>
              <span>{stats.hours} h average resolution</span>
              <span>{stats.satisfaction} / 5 satisfaction</span>
            </div>
            <div className="flex flex-wrap gap-2 items-center">
              {(['ward_name', 'category_name', 'priority', 'sort'] as const).map((key, i) => wardless && key === 'ward_name' ? null : (
                <select
                  key={key}
                  className="p-2 bg-panel rounded-xl border border-line"
                  aria-label={['Ward', 'Category', 'Priority', 'Sort'][i]}
                  value={filters[key]}
                  onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}
                >
                  {key !== 'sort' && <option value="">All {['wards', 'categories', 'priorities'][i]}</option>}
                  {(key === 'sort'
                    ? ['newest', 'oldest', 'priority', 'deadline']
                    : [...new Set(reports.map((row) => row[key]).filter(Boolean))]
                  ).map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              ))}
              <input
                type="date"
                aria-label="Submission date UTC"
                className="p-2 bg-panel rounded-xl border border-line"
                value={filters.day}
                onChange={(e) => setFilters({ ...filters, day: e.target.value })}
              />
              <label>
                <input
                  type="checkbox"
                  checked={filters.overdue}
                  onChange={(e) => setFilters({ ...filters, overdue: e.target.checked })}
                />{' '}
                Overdue only
              </label>
              <button
                className="text-accent underline"
                onClick={async () => {
                  try {
                    await api.downloadCsv(filters.day);
                  } catch (e) {
                    setToastMessage(String(e));
                    setTimeout(() => setToastMessage(null), 5500);
                  }
                }}
              >
                {filters.day ? 'Export full UTC day' : 'Export all reports'} (CSV)
              </button>
              <button
                onClick={() => {
                  setFilters(defaults);
                  setSearchQuery('');
                  setStatusFilter('all');
                }}
              >
                Reset filters
              </button>
            </div>
            <div className="flex items-center gap-3">
              <span aria-live="polite">
                {result.length} reports · Page {current + 1} of {pages}
              </span>
              <button
                disabled={!current}
                className="disabled:opacity-40"
                onClick={() => setPage(current - 1)}
              >
                Previous
              </button>
              <button
                disabled={current + 1 >= pages}
                className="disabled:opacity-40"
                onClick={() => setPage(current + 1)}
              >
                Next
              </button>
            </div>
          </section>
          {/* Mobile Card List (< md: iPhone / Android) */}
          <div className="md:hidden space-y-3">
            {filteredReports.length === 0 ? (
              <div className="py-8 text-center text-muted text-xs rounded-2xl border border-line bg-glass/30">
                No reports match the selected filters.
              </div>
            ) : (
              filteredReports.map((report) => (
                <div key={report.id} className="p-4 rounded-2xl border border-line bg-glass/40 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-xs text-ink">{report.report_number}</span>
                    <div className="text-xs text-muted">
                      {progress(report) !== report.ui_state && report.status !== 'rejected'
                        ? progress(report)
                        : ''}{' '}
                      {report.priority} {report.overdue ? ' · Overdue' : ''}{' '}
                      {report.is_escalated ? ' · Escalated' : ''}{' '}
                      {report.sla_deadline && !['rejected', 'resolved'].includes(report.status)
                        ? ' · Due ' + new Date(report.sla_deadline).toLocaleString()
                        : ''}
                    </div>
                    {report.status === 'rejected' ? (
                      'Rejected'
                    ) : (
                      <StateChip state={report.ui_state} size="sm" />
                    )}
                  </div>

                  <div className="space-y-0.5">
                    <div className="font-semibold text-xs text-ink">{report.address_description}</div>
                    <div className="text-[11px] text-muted line-clamp-2">{report.description}</div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-line/50">
                    <div className="flex items-center gap-1.5 text-[11px] text-muted">
                      <Truck className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{report.driver_name || 'Unassigned'}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {report.ui_state === 'Proof uploaded' && (
                        <button
                          onClick={() => handleAdminVerify(report.id)}
                          disabled={processingId === report.id}
                          className="px-3 py-1.5 min-h-[34px] rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/25 text-[11px] font-semibold transition-colors disabled:opacity-50"
                          title="Review cleanup evidence"
                        >
                          Review
                        </button>
                      )}
                      <button
                        onClick={() => handleAdminDelete(report.id, report.report_number)}
                        disabled={processingId === report.id}
                        className="px-3 py-1.5 min-h-[34px] rounded-lg bg-red-500/15 border border-red-500/30 text-red-400 hover:bg-red-500/25 text-[11px] font-semibold transition-colors disabled:opacity-50"
                        title="Archive report"
                      >
                        Archive
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Desktop / Tablet / TV Table */}
          <div className="hidden md:block overflow-x-auto rounded-2xl border border-line">
            <table className="w-full text-left text-xs">
              <thead className="bg-glass border-b border-line text-muted uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="py-3 px-4">Ticket</th>
                  <th className="py-3 px-4">Location & Details</th>
                  <th className="py-3 px-4">Current Stage</th>
                  <th className="py-3 px-4">Assigned Collector</th>
                  <th className="py-3 px-4 text-right">Admin Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/40 font-normal">
                {filteredReports.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-muted text-xs">
                      No reports match the selected filters.
                    </td>
                  </tr>
                ) : (
                  filteredReports.map((report) => (
                    <tr key={report.id} className="hover:bg-glass/50 transition-colors">
                      <td className="py-3 px-4 font-mono font-bold text-ink">{report.report_number}</td>
                      <td className="py-3 px-4 max-w-xs">
                        <div className="font-semibold text-ink truncate">{report.address_description}</div>
                        <div className="text-[11px] text-muted truncate">{report.description}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-xs text-muted">
                          {progress(report) !== report.ui_state && report.status !== 'rejected'
                            ? progress(report)
                            : ''}{' '}
                          {report.priority} {report.overdue ? ' · Overdue' : ''}{' '}
                          {report.is_escalated ? ' · Escalated' : ''}{' '}
                          {report.sla_deadline && !['rejected', 'resolved'].includes(report.status)
                            ? ' · Due ' + new Date(report.sla_deadline).toLocaleString()
                            : ''}
                        </div>
                        {report.status === 'rejected' ? 'Rejected' : <StateChip state={report.ui_state} />}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5 text-muted">
                          <Truck className="w-3.5 h-3.5" />
                          <span>{report.driver_name || 'Unassigned'}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                        {report.ui_state === 'Proof uploaded' && (
                          <button
                            onClick={() => handleAdminVerify(report.id)}
                            disabled={processingId === report.id}
                            className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/25 text-[11px] font-semibold transition-colors disabled:opacity-50"
                            title="Review cleanup evidence"
                          >
                            Review
                          </button>
                        )}
                        <button
                          onClick={() => handleAdminDelete(report.id, report.report_number)}
                          disabled={processingId === report.id}
                          className="px-2.5 py-1 rounded-lg bg-red-500/15 border border-red-500/30 text-red-400 hover:bg-red-500/25 text-[11px] font-semibold transition-colors disabled:opacity-50"
                          title="Archive report"
                        >
                          Archive
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: VERIFICATION & AUDIT QUEUE (MERGED FROM SUPERVISOR) */}
      {activeTab === 'verification' && (
        <div className="p-4 sm:p-6 rounded-2xl sm:rounded-3xl glass-panel border border-line shadow-xl">
          <AdminVerification embedded initialId={reviewId} />
        </div>
      )}

      {/* TAB 3: COLLECTIONS & FLEET PROOF (MERGED FROM DRIVER) */}
      {activeTab === 'collections' && (
        <div className="p-4 sm:p-6 rounded-2xl sm:rounded-3xl glass-panel border border-line shadow-xl">
          <AdminCollections embedded />
        </div>
      )}

      {/* TAB 4: RBAC & USER ROLES */}
      {(activeTab === 'personnel' || activeTab === 'fleet') && (
        <section className="glass-panel rounded-2xl p-6 space-y-3">
          <h2 className="font-bold">
            {activeTab === 'personnel' ? 'Active collection operators' : 'Available vehicles'}
          </h2>
          {!options
            ? 'Loading…'
            : activeTab === 'personnel'
              ? options.operators.map((o) => <p key={o.id}>{o.full_name}</p>)
              : options.vehicles.length
                ? options.vehicles.map((v) => <p key={v.id}>{v.vehicle_number}</p>)
                : 'No vehicles available.'}
        </section>
      )}
    </div>
  );
}
