import React, { useState, useEffect } from 'react';
import { useReports } from '../hooks/useReports';
import { useAuthRole } from '../hooks/useAuthRole';
import { StateChip } from '../components/StateChip';
import { WasteReport, api } from '../lib/api';
import { Truck, Camera, CheckCircle2, AlertTriangle, RefreshCw, MapPin, Upload } from 'lucide-react';
import { InteractiveHoverButton } from '@/components/ui/interactive-hover-button';

export function AdminCollections({ embedded = false }: { embedded?: boolean } = {}) {
  const { reports, uploadProof } = useReports();
  const { userName } = useAuthRole();

  const allReports = reports;
  const assignedStops = allReports.filter((r) => r.ui_state === 'Assigned');
  const completedStops = allReports.filter((r) => r.ui_state === 'Proof uploaded' || r.ui_state === 'Verified');

  const [selectedReport, setSelectedReport] = useState<WasteReport | null>(assignedStops[0] || allReports[0] || null);

  useEffect(() => {
    if (!selectedReport) {
      const initial = assignedStops[0] || allReports[0] || null;
      if (initial) setSelectedReport(initial);
    } else {
      const fresh = allReports.find((r) => r.id === selectedReport.id);
      if (fresh && fresh !== selectedReport) {
        setSelectedReport(fresh);
      }
    }
  }, [allReports]);
  const [proofPhoto, setProofPhoto] = useState<string>('https://images.unsplash.com/photo-1532996122724-e3c354a0b15b?auto=format&fit=crop&w=600&q=80');
  const [proofNotes, setProofNotes] = useState<string>('Emptied 240L receptacle and swept perimeter pavement clean.');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [uploadingPhoto, setUploadingPhoto] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const sampleProofs = [
    'https://images.unsplash.com/photo-1532996122724-e3c354a0b15b?auto=format&fit=crop&w=600&q=80',
    'https://images.unsplash.com/photo-1584438784894-089d6a62b8fa?auto=format&fit=crop&w=600&q=80',
    'https://images.unsplash.com/photo-1503596476-1c12a8ba09a9?auto=format&fit=crop&w=600&q=80',
  ];

  const handleCycleSamplePhoto = () => {
    const currentIndex = sampleProofs.indexOf(proofPhoto);
    const nextIndex = (currentIndex + 1) % sampleProofs.length;
    setProofPhoto(sampleProofs[nextIndex]);
  };

  const handleCustomProofUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const url = await api.uploadPhotoFile(file);
      setProofPhoto(url);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleStartRoute = async () => {
    if (!selectedReport) return;
    setSubmitting(true);
    try {
      selectedReport.status = 'in_progress';
      selectedReport.ui_state = 'Assigned';
      setToastMessage('Route started! Dustbin status marked as IN_PROGRESS.');
      setTimeout(() => setToastMessage(null), 3500);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitProof = async () => {
    if (!selectedReport) return;
    if (!proofPhoto) {
      alert('Mandatory photo missing. You cannot complete a stop without photographic proof of work.');
      return;
    }

    setSubmitting(true);
    try {
      await uploadProof(selectedReport.id, proofPhoto, proofNotes);
      setToastMessage('Task COMPLETED! Dustbin cleaned. Completion notification dispatched to Citizen and Admin.');
      setTimeout(() => setToastMessage(null), 4500);
      setSelectedReport(null);
    } catch (err: any) {
      alert(err.message || 'Failed to submit proof.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={embedded ? "space-y-6 pointer-events-auto" : "relative z-10 min-h-screen min-h-[100dvh] pt-20 xs:pt-24 sm:pt-28 pb-[max(4rem,calc(env(safe-area-inset-bottom)+2rem))] px-3.5 xs:px-4 sm:px-6 max-w-7xl 3xl:max-w-[1440px] mx-auto space-y-6 pointer-events-auto"}>
      {/* Toast feedback */}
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
          <div className="p-2.5 rounded-lg bg-state-assigned/15 text-state-assigned shrink-0">
            <Truck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-headline font-extrabold text-lg sm:text-xl text-ink">
              Collection operations
            </h1>
            <p className="text-xs text-muted">
              {userName} — Global Municipal Collection Operations
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 text-xs">
          <div className="p-2 px-3 rounded-full border border-line bg-glass text-center flex-1 sm:flex-initial">
            <span className="block font-mono font-bold text-ink text-sm">{assignedStops.length}</span>
            <span className="text-[11px] text-muted">Pending stops</span>
          </div>
          <div className="p-2 px-3 rounded-full border border-line bg-glass text-center flex-1 sm:flex-initial">
            <span className="block font-mono font-bold text-state-proof text-sm">{completedStops.length}</span>
            <span className="text-[11px] text-muted">Submitted today</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
        {/* Left Column: Assigned Stops List (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          <h2 className="font-headline font-bold text-lg text-ink">
            Assigned collection stops
          </h2>

          {assignedStops.length === 0 ? (
            <div className="p-8 text-center rounded-panel border border-line glass-panel space-y-2">
              <CheckCircle2 className="w-8 h-8 text-state-proof mx-auto" />
              <h3 className="font-headline font-bold text-base text-ink">
                All assigned stops cleared
              </h3>
              <p className="text-xs text-muted">
                No outstanding collections. Assign a reported stop in Verification.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {assignedStops.map((stop) => {
                const isSelected = selectedReport?.id === stop.id;

                return (
                  <div
                    key={stop.id}
                    onClick={() => setSelectedReport(stop)}
                    className={`p-4 rounded-card glass-card cursor-pointer border transition-all ${
                      isSelected
                        ? 'border-state-assigned shadow-md'
                        : 'border-line hover:border-state-assigned/60'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-mono text-xs font-bold text-ink">
                        {stop.report_number}
                      </span>
                      <StateChip state={stop.ui_state} size="sm" />
                    </div>
                    <div className="flex items-start gap-2 mb-2">
                      <MapPin className="w-3.5 h-3.5 text-accent mt-0.5 flex-shrink-0" />
                      <p className="text-xs font-semibold text-ink">
                        {stop.address_description}
                      </p>
                    </div>
                    <p className="text-xs text-muted line-clamp-2">
                      {stop.description}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Column: Stop Detail & Photo Proof Upload (7 cols) */}
        <div className="lg:col-span-7">
          {selectedReport ? (
            <div className="p-4 sm:p-6 rounded-panel glass-panel space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-4">
                <div>
                  <span className="font-mono text-xs text-muted">Current stop</span>
                  <h3 className="font-headline font-bold text-xl text-ink">
                    {selectedReport.report_number}
                  </h3>
                </div>
                <StateChip state={selectedReport.ui_state} />
              </div>

              {/* Initial Citizen Photo vs Proof Requirement */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-muted">Initial citizen report photo</span>
                  <img
                    src={selectedReport.photo_url}
                    alt="Initial citizen report"
                    className="w-full h-44 object-cover rounded-xl border border-line"
                  />
                  <p className="text-[11px] text-muted italic">Before collection</p>
                </div>

                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ink flex items-center gap-1">
                      <Camera className="w-3.5 h-3.5 text-state-proof" />
                      <span>Collection proof photo</span>
                    </span>
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] text-accent font-medium hover:underline inline-flex items-center gap-1 cursor-pointer">
                        <Upload className="w-3 h-3" />
                        <span>{uploadingPhoto ? 'Uploading...' : 'Upload photo'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={handleCustomProofUpload}
                          disabled={uploadingPhoto}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={handleCycleSamplePhoto}
                        className="text-[11px] text-muted hover:text-ink font-medium inline-flex items-center gap-1"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Sample</span>
                      </button>
                    </div>
                  </div>
                  <img
                    src={proofPhoto}
                    alt="Proof of work preview"
                    className="w-full h-44 object-cover rounded-xl border-2 border-dashed border-state-proof/60"
                  />
                  <p className="text-[11px] text-state-proof font-medium">After collection (required)</p>
                </div>
              </div>

              {/* Driver Proof Notes */}
              <div>
                <label htmlFor="proofNotes" className="block text-xs font-semibold text-muted mb-1.5">
                  Collection notes & remarks
                </label>
                <textarea
                  id="proofNotes"
                  rows={2}
                  value={proofNotes}
                  onChange={(e) => setProofNotes(e.target.value)}
                  placeholder="E.g. Bin cleared, area swept, seal re-applied."
                  className="w-full p-2.5 rounded-xl border border-line bg-bg text-ink text-xs focus:border-accent"
                />
              </div>

              {/* Strict Proof Rule Banner */}
              <div className="p-3.5 rounded-xl border border-state-assigned/30 bg-state-assigned/10 text-xs space-y-1">
                <div className="flex items-center gap-1.5 text-state-assigned font-semibold">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Mandatory audit requirement</span>
                </div>
                <p className="text-ink/80 leading-relaxed">
                  No photo means this stop cannot move past Assigned. A pickup only counts as collected after verification.
                </p>
              </div>

              {/* Action Buttons: PENDING -> IN_PROGRESS -> COMPLETED */}
              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={handleStartRoute}
                  disabled={submitting}
                  className="flex-1 py-3 px-4 rounded-xl font-bold text-xs border border-state-assigned/50 bg-state-assigned/15 text-state-assigned hover:bg-state-assigned/25 transition-all cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Truck className="w-3.5 h-3.5" />
                  <span>Mark IN_PROGRESS</span>
                </button>

                <button
                  type="button"
                  onClick={handleSubmitProof}
                  disabled={submitting}
                  className="flex-1 py-3 px-4 rounded-xl font-bold text-xs bg-state-proof text-[#06140f] hover:brightness-110 shadow-md transition-all cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Mark COMPLETED & Notify</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="p-12 text-center rounded-panel border border-line glass-panel">
              <p className="text-sm text-muted">
                Select a stop from the left column to view details and upload photographic proof of collection.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
