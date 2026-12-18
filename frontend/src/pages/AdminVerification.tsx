import React, { useState, useEffect } from 'react';
import { useReports } from '../hooks/useReports';
import { useAuthRole } from '../hooks/useAuthRole';
import { StateChip } from '../components/StateChip';
import { AuditTrail } from '../components/AuditTrail';
import { WasteReport, api } from '../lib/api';
import { BinState } from '../lib/constants';
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  UserPlus,
  MapPin,
  Eye,
  FileText,
  ArrowRight,
  Trash2,
} from 'lucide-react';
import { InteractiveHoverButton } from '@/components/ui/interactive-hover-button';

export function AdminVerification({
  embedded = false,
  initialId,
}: { embedded?: boolean; initialId?: string } = {}) {
  const { reports, scheduleCollection, verifyCollection, rejectProof, deleteReport } = useReports();
  const { userName } = useAuthRole();

  const allReports = React.useMemo(() => reports.filter((r) => r.status !== 'rejected'), [reports]);
  const [options, setOptions] = useState<Awaited<ReturnType<typeof api.options>>>();
  const [beforeReady, setBeforeReady] = useState('');
  const [afterReady, setAfterReady] = useState('');
  const [operator, setOperator] = useState('');
  const [vehicle, setVehicle] = useState('');
  const [date, setDate] = useState('');
  useEffect(() => {
    api
      .options()
      .then(setOptions)
      .catch((e) => alert(String(e)));
  }, []);

  // Group by stage
  const reportedQueue = allReports.filter(
    (r) => (r.ui_state === 'Reported' && r.status !== 'rejected') || r.verification_status === 'rejected',
  );
  const assignedQueue = allReports.filter(
    (r) => r.ui_state === 'Assigned' && r.verification_status !== 'rejected',
  );
  const proofQueue = allReports.filter((r) => r.ui_state === 'Proof uploaded');
  const verifiedQueue = allReports.filter((r) => r.ui_state === 'Verified');

  const [selectedReport, setSelectedReport] = useState<WasteReport | null>(
    allReports.find((r) => r.id === initialId) || proofQueue[0] || reportedQueue[0] || allReports[0] || null,
  );

  useEffect(() => {
    if (initialId) setSelectedReport(allReports.find((r) => r.id === initialId) || null);
  }, [initialId]);
  // Sync selectedReport when reports load or update from Express
  useEffect(() => {
    if (!selectedReport) {
      const initial =
        allReports.find((r) => r.id === initialId) ||
        proofQueue[0] ||
        reportedQueue[0] ||
        assignedQueue[0] ||
        allReports[0] ||
        null;
      if (initial) setSelectedReport(initial);
    } else {
      const fresh = allReports.find((r) => r.id === selectedReport.id);
      if (!fresh) setSelectedReport(null);
      else if (fresh !== selectedReport) {
        setSelectedReport(fresh);
      }
    }
  }, [allReports]);

  const [rejectionReason, setRejectionReason] = useState<string>('');
  const [showRejectModal, setShowRejectModal] = useState<boolean>(false);
  const [processing, setProcessing] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    setRejectionReason('');
    setShowRejectModal(false);
    setDate('');
    setVehicle('');
    setOperator('');
  }, [selectedReport?.id]);
  async function rejectReport() {
    if (!selectedReport) return;
    const reason = prompt('Why should this report be rejected?');
    if (!reason?.trim()) return;
    setProcessing(true);
    try {
      await api.rejectReport(selectedReport.id, reason);
    } catch (e) {
      alert(String(e));
    } finally {
      setProcessing(false);
    }
  }
  const handleScheduleCollection = async () => {
    if (!selectedReport) return;
    setProcessing(true);
    try {
      if (selectedReport.status === 'assigned' && selectedReport.assignment_id) {
        const reason = prompt('Why are you changing this assignment?');
        if (!reason?.trim()) return;
        await api.reschedule(
          selectedReport.id,
          selectedReport.assignment_id,
          operator,
          vehicle,
          date,
          reason.trim(),
        );
      } else await scheduleCollection(selectedReport.id, operator, vehicle, date);
      setToastMessage('Collection scheduled.');
      setTimeout(() => setToastMessage(null), 4000);
    } catch (err: any) {
      alert(err.message || 'Failed to schedule collection.');
    } finally {
      setProcessing(false);
    }
  };

  const handleVerify = async () => {
    if (!selectedReport) return;
    setProcessing(true);
    try {
      await verifyCollection(selectedReport.id, undefined, selectedReport.record_id);
      // Consistent action name: "Verify collection" -> toast "Collection verified"
      setToastMessage('Collection verified. Recorded as completed in municipal audit ledger.');
      setTimeout(() => setToastMessage(null), 4000);
    } catch (err: any) {
      alert(err.message || 'Failed to verify collection.');
    } finally {
      setProcessing(false);
    }
  };

  const handleReject = async () => {
    if (!selectedReport || !rejectionReason.trim()) return;
    setProcessing(true);
    try {
      await rejectProof(selectedReport.id, rejectionReason, selectedReport.record_id);
      setShowRejectModal(false);
      // Consistent action name: "Reject proof" -> toast "Proof rejected"
      setToastMessage('Proof rejected. The collection needs a new proof photo.');
      setTimeout(() => setToastMessage(null), 4000);
    } catch (err: any) {
      alert(err.message || 'Failed to reject proof.');
    } finally {
      setProcessing(false);
    }
  };

  const handleDeleteReport = async (report: WasteReport) => {
    if (
      !confirm(
        `Are you sure you want to delete report ${report.report_number}? This archives it from municipal monitoring.`,
      )
    ) {
      return;
    }
    setProcessing(true);
    try {
      await deleteReport(report.id);
      if (selectedReport?.id === report.id) {
        setSelectedReport(null);
      }
      setToastMessage(`Report ${report.report_number} archived.`);
      setTimeout(() => setToastMessage(null), 3500);
    } catch (err: any) {
      alert(err.message || 'Failed to delete report.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div
      className={
        embedded
          ? 'space-y-6 pointer-events-auto'
          : 'relative z-10 min-h-screen min-h-[100dvh] pt-20 xs:pt-24 sm:pt-28 pb-[max(4rem,calc(env(safe-area-inset-bottom)+2rem))] px-3.5 xs:px-4 sm:px-6 max-w-7xl 3xl:max-w-[1440px] mx-auto space-y-6 pointer-events-auto'
      }
    >
      {/* Toast Feedback */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-3 right-3 sm:left-auto sm:right-8 sm:max-w-md z-50 p-4 rounded-2xl glass-panel text-ink shadow-2xl border border-state-proof/40 bg-panel/95 flex items-center gap-2 text-xs font-semibold animate-in fade-in slide-in-from-bottom-4 pointer-events-auto"
        >
          <CheckCircle2 className="w-4 h-4 text-state-proof shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Ward Isolation Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl glass-panel">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-accent/15 text-accent shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-headline font-extrabold text-lg sm:text-xl text-ink">
              Collection verification
            </h1>
            <p className="text-xs text-muted">{userName} — Global Municipal Audit & Verification</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="p-2 px-3 sm:px-3.5 rounded-full border border-line bg-glass text-center flex-1 sm:flex-initial">
            <span className="block font-mono font-bold text-state-reported text-sm">
              {reportedQueue.length}
            </span>
            <span className="text-[11px] text-muted whitespace-nowrap">To assign</span>
          </div>
          <div className="p-2 px-3 sm:px-3.5 rounded-full border border-line bg-glass text-center flex-1 sm:flex-initial">
            <span className="block font-mono font-bold text-state-proof text-sm">{proofQueue.length}</span>
            <span className="text-[11px] text-muted whitespace-nowrap">Needs verification</span>
          </div>
          <div className="p-2 px-3 sm:px-3.5 rounded-full border border-line bg-glass text-center flex-1 sm:flex-initial">
            <span className="block font-mono font-bold text-state-verified text-sm">
              {verifiedQueue.length}
            </span>
            <span className="text-[11px] text-muted whitespace-nowrap">Verified</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
        {/* Left Column: Verification Queue Grouped by Stage (5 cols) */}
        <div className="lg:col-span-5 space-y-5">
          <h2 className="font-headline font-bold text-lg text-ink">Verification queue by stage</h2>

          {/* Section: Needs Verification */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-muted">
              <span>Proof uploaded (Needs review)</span>
              <span className="font-mono">{proofQueue.length}</span>
            </div>
            {proofQueue.length === 0 ? (
              <p className="text-xs text-muted italic p-3.5 rounded-card border border-line bg-glass">
                No proofs waiting for verification.
              </p>
            ) : (
              <div className="space-y-2">
                {proofQueue.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => setSelectedReport(item)}
                    className={`p-3.5 rounded-card glass-card cursor-pointer border transition-all ${
                      selectedReport?.id === item.id
                        ? 'border-state-proof shadow-md ring-1 ring-state-proof'
                        : 'border-line hover:border-state-proof/60'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-mono text-xs font-bold text-ink">{item.report_number}</span>
                      <div className="flex items-center gap-1.5">
                        <StateChip state={item.ui_state} size="sm" />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteReport(item);
                          }}
                          className="p-1 rounded text-muted hover:text-state-reported hover:bg-state-reported/10 transition-colors"
                          title={`Delete ${item.report_number}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-xs font-medium text-ink">{item.address_description}</p>
                    <p className="text-[11px] text-muted">
                      Collection contact: {item.driver_name || 'Municipal Admin'}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section: Reported (Unassigned) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-muted">
              <span>Reported (Awaiting scheduling)</span>
              <span className="font-mono">{reportedQueue.length}</span>
            </div>
            {reportedQueue.map((item) => (
              <div
                key={item.id}
                onClick={() => setSelectedReport(item)}
                className={`p-3.5 rounded-card glass-card cursor-pointer border transition-all ${
                  selectedReport?.id === item.id
                    ? 'border-accent shadow-md ring-1 ring-accent'
                    : 'border-line hover:border-accent/60'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="font-mono text-xs font-bold text-ink">{item.report_number}</span>
                  <div className="flex items-center gap-1.5">
                    <StateChip state={item.ui_state} size="sm" />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteReport(item);
                      }}
                      className="p-1 rounded text-muted hover:text-state-reported hover:bg-state-reported/10 transition-colors"
                      title={`Delete ${item.report_number}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p className="text-xs font-medium text-ink">{item.address_description}</p>
              </div>
            ))}
          </div>

          {/* Section: Assigned (In Progress) */}
          {assignedQueue.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-muted">
                <span>Assigned (Collection in progress)</span>
                <span className="font-mono">{assignedQueue.length}</span>
              </div>
              {assignedQueue.map((item) => (
                <div
                  key={item.id}
                  onClick={() => setSelectedReport(item)}
                  className={`p-3.5 rounded-card glass-card cursor-pointer border transition-all ${
                    selectedReport?.id === item.id
                      ? 'border-state-assigned shadow-md ring-1 ring-state-assigned'
                      : 'border-line hover:border-state-assigned/60'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-mono text-xs font-bold text-ink">{item.report_number}</span>
                    <div className="flex items-center gap-1.5">
                      <StateChip state={item.ui_state} size="sm" />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteReport(item);
                        }}
                        className="p-1 rounded text-muted hover:text-state-reported hover:bg-state-reported/10 transition-colors"
                        title={`Delete ${item.report_number}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs font-medium text-ink">{item.address_description}</p>
                </div>
              ))}
            </div>
          )}

          {/* Section: In progress & Verified summary */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-muted">
              <span>Verified & closed</span>
              <span className="font-mono">{verifiedQueue.length}</span>
            </div>
            {verifiedQueue.map((item) => (
              <div
                key={item.id}
                onClick={() => setSelectedReport(item)}
                className={`p-3.5 rounded-card glass-card cursor-pointer border transition-all opacity-85 ${
                  selectedReport?.id === item.id
                    ? 'border-state-verified shadow-md ring-1 ring-state-verified'
                    : 'border-line hover:border-state-verified/60'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="font-mono text-xs font-bold text-ink">{item.report_number}</span>
                  <div className="flex items-center gap-1.5">
                    <StateChip state={item.ui_state} size="sm" />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteReport(item);
                      }}
                      className="p-1 rounded text-muted hover:text-state-reported hover:bg-state-reported/10 transition-colors"
                      title={`Delete ${item.report_number}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p className="text-xs text-muted">{item.address_description}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Right Column: Verification Screen with Side-by-Side Photos & Actions (7 cols) */}
        <div className="lg:col-span-7">
          {selectedReport ? (
            <div className="p-4 sm:p-6 rounded-panel glass-panel space-y-6">
              <div className="flex flex-col xs:flex-row xs:items-start justify-between gap-3 border-b border-line pb-4">
                <div>
                  <span className="font-mono text-xs text-muted">Verification inspection</span>
                  <h3 className="font-headline font-bold text-xl sm:text-2xl text-ink">
                    {selectedReport.report_number}
                  </h3>
                  <p className="text-xs text-muted mt-0.5">{selectedReport.address_description}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StateChip state={selectedReport.ui_state} />
                  <button
                    type="button"
                    onClick={() => handleDeleteReport(selectedReport)}
                    disabled={processing}
                    className="p-2 px-3 rounded-full border border-line text-muted hover:text-state-reported hover:border-state-reported hover:bg-state-reported/10 transition-colors flex items-center gap-1.5 text-xs font-semibold disabled:opacity-50"
                    title="Archive report from municipal registry"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Archive report</span>
                  </button>
                </div>
              </div>

              {/* SIDE-BY-SIDE PHOTOS */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-muted">Evidence comparison</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Left: Citizen Report Photo */}
                  <div className="space-y-1.5 p-3 rounded-card border border-line bg-glass">
                    <span className="text-xs font-semibold text-ink">1. Citizen report photo</span>
                    <img
                      onClick={(e) => window.open(e.currentTarget.src, '_blank', 'noopener,noreferrer')}
                      title="Open original photo"
                      src={selectedReport.photo_url}
                      onLoad={() => setBeforeReady(selectedReport.photo_url || '')}
                      onError={() => setBeforeReady('')}
                      alt="Citizen report"
                      className="w-full h-48 object-cover rounded-xl border border-line"
                    />
                    <p className="text-[11px] text-muted italic">Before collection</p>
                  </div>

                  {/* Right: Driver Proof Photo */}
                  <div className="space-y-1.5 p-3 rounded-card border border-line bg-glass">
                    <span className="text-xs font-semibold text-ink">2. Collection proof photo</span>
                    {selectedReport.proof_photo_url ? (
                      <img
                        onClick={(e) => window.open(e.currentTarget.src, '_blank', 'noopener,noreferrer')}
                        title="Open original proof"
                        src={selectedReport.proof_photo_url}
                        onLoad={() => setAfterReady(selectedReport.proof_photo_url || '')}
                        onError={() => setAfterReady('')}
                        alt="Collection proof"
                        className="w-full h-48 object-cover rounded-xl border border-line"
                      />
                    ) : (
                      <div className="w-full h-48 rounded-xl border-2 border-dashed border-line flex flex-col items-center justify-center p-4 text-center">
                        <FileText className="w-8 h-8 text-muted mb-1" />
                        <span className="text-xs text-muted">No proof photo uploaded yet.</span>
                        <span className="text-[10px] text-muted">
                          Collection proof has not been uploaded.
                        </span>
                      </div>
                    )}
                    <p className="text-[11px] text-muted italic">
                      {selectedReport.proof_notes || 'Awaiting collection proof.'}
                    </p>
                  </div>
                </div>
              </div>

              {/* ACTION PANELS DEPENDING ON STATE */}

              {/* Case 1: Needs Scheduling */}
              {(reportedQueue.includes(selectedReport) || selectedReport.status === 'assigned') && (
                <div className="p-4 rounded-card border border-accent/40 bg-accent/10 space-y-3">
                  <h4 className="text-xs font-bold text-accent flex items-center gap-1.5">
                    <UserPlus className="w-4 h-4" />
                    <span>
                      {selectedReport.verification_status === 'rejected'
                        ? 'Recollection required'
                        : 'Schedule collection'}
                    </span>
                  </h4>
                  {['submitted', 'verified'].includes(selectedReport.status) && (
                    <button disabled={processing} onClick={rejectReport} className="text-sm underline">
                      Reject invalid report
                    </button>
                  )}
                  {selectedReport.verification_notes && <p>{selectedReport.verification_notes}</p>}
                  <label className="block">
                    Operator
                    <select
                      className="block w-full bg-panel p-2"
                      value={operator}
                      onChange={(e) => {
                        setOperator(e.target.value);
                        setVehicle('');
                      }}
                    >
                      <option value="">Choose operator</option>
                      {options?.operators.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.full_name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    Vehicle
                    <select
                      className="block w-full bg-panel p-2"
                      value={vehicle}
                      onChange={(e) => setVehicle(e.target.value)}
                    >
                      <option value="">Choose available vehicle</option>
                      {options?.vehicles
                        .filter((v) => !v.assigned_driver_id || v.assigned_driver_id === operator)
                        .map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.vehicle_number}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="block">
                    Collection date{' '}
                    <input
                      className="bg-panel p-2"
                      type="date"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                    />
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <InteractiveHoverButton
                      type="button"
                      onClick={handleScheduleCollection}
                      disabled={processing || !operator || !vehicle || !date}
                      text={
                        processing
                          ? 'Scheduling...'
                          : selectedReport.status === 'assigned'
                            ? 'Reschedule collection'
                            : 'Schedule collection'
                      }
                      className="w-auto py-2.5 px-6 font-semibold text-xs disabled:opacity-50 shadow-sm"
                    />
                  </div>
                </div>
              )}

              {/* Case 2: Proof Uploaded -> Can Verify or Reject */}
              {selectedReport.ui_state === 'Proof uploaded' && (
                <div className="space-y-3 pt-2">
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                    <InteractiveHoverButton
                      type="button"
                      onClick={handleVerify}
                      disabled={
                        processing ||
                        !beforeReady ||
                        !afterReady ||
                        beforeReady !== selectedReport.photo_url ||
                        afterReady !== selectedReport.proof_photo_url
                      }
                      text={processing ? 'Verifying...' : 'Verify collection'}
                      className="flex-1 py-3 px-6 font-bold text-sm shadow-md"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRejectModal(true)}
                      disabled={processing}
                      className="py-3 px-6 rounded-full border border-line bg-glass hover:border-state-reported text-state-reported font-semibold text-sm transition-colors flex items-center justify-center gap-2"
                    >
                      <XCircle className="w-4 h-4" />
                      <span>Reject proof</span>
                    </button>
                  </div>

                  {showRejectModal && (
                    <div className="p-4 rounded-card border border-state-reported/40 bg-glass space-y-3">
                      <label className="block text-xs font-semibold text-state-reported">
                        Mandatory justification reason for proof rejection:
                      </label>
                      <textarea
                        rows={2}
                        value={rejectionReason}
                        onChange={(e) => setRejectionReason(e.target.value)}
                        className="w-full p-2.5 rounded-xl border border-line bg-bg text-ink text-xs focus:border-state-reported"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowRejectModal(false)}
                          className="px-4 py-1.5 rounded-full border border-line text-xs text-muted hover:text-ink"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={handleReject}
                          disabled={processing || !rejectionReason.trim()}
                          className="px-5 py-1.5 rounded-full bg-state-reported text-white text-xs font-semibold hover:opacity-90 transition-opacity"
                        >
                          Confirm rejection
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Case 3: Already Verified */}
              {selectedReport.ui_state === 'Verified' && (
                <div className="p-4 rounded-card border border-state-verified/40 bg-state-verified/10 text-xs text-ink space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-state-verified">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Collection verified & audit locked</span>
                  </div>
                  <p className="text-muted leading-relaxed">
                    This stop has been inspected and approved. The audit trail is permanently preserved.
                  </p>
                </div>
              )}

              {/* Full Audit Trail Component */}
              <div className="pt-4 border-t border-line">
                <AuditTrail entries={selectedReport.audit_trail} />
              </div>
            </div>
          ) : (
            <div className="p-12 text-center rounded-panel border border-line glass-panel">
              <p className="text-sm text-muted">
                Select a record from the queue to inspect before/after photos and audit trail.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
