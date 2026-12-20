import { ReportCamera } from '../components/ReportCamera';
import { wardless } from '../lib/api';
import { readDraft, storeDraft, discardDraft } from '../lib/drafts';
import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useReports } from '../hooks/useReports';
import { useAuthRole } from '../hooks/useAuthRole';
import { api } from '../lib/api';
import { playDongSound } from '../lib/sound';
import { PREDEFINED_MESSAGES } from '../lib/constants';
import {
  MapPin,
  Camera,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Wrench,
  Navigation,
  Loader2,
  ChevronRight,
  Eye,
  Map as MapIcon,
  Sparkles,
  Upload,
} from 'lucide-react';
import { LocationPickerMap } from '../components/LocationPickerMap';

type IssueType = 'full' | 'overflowing' | 'damaged';

const ISSUE_TYPES: {
  id: IssueType;
  label: string;
  icon: string;
  desc: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
}[] = [
  {
    id: 'full',
    label: 'Full Bin',
    icon: '🗑️',
    desc: 'At capacity, needs regular pickup',
    priority: 'medium',
  },
  {
    id: 'overflowing',
    label: 'Overflowing',
    icon: '⚠️',
    desc: 'Garbage spilling onto the street',
    priority: 'high',
  },
  {
    id: 'damaged',
    label: 'Damaged Bin',
    icon: '🛠️',
    desc: 'Broken lid, cracked, or overturned',
    priority: 'urgent',
  },
];

export function CitizenReport() {
  const [searchParams] = useSearchParams();
  const targetedBinId = searchParams.get('binId');

  const { reports: authorizedReports, createReport } = useReports();
  const { userId } = useAuthRole();

  const guest = wardless && !userId;
  const [guestReceipt, setGuestReceipt] = useState('');
  const reports = authorizedReports.filter((r) => r.reporter_id === userId);
  const [draft] = useState(() => readDraft(userId));
  const [wards, setWards] = useState<Awaited<ReturnType<typeof api.getWards>>>([]);
  const [categories, setCategories] = useState<Awaited<ReturnType<typeof api.getCategories>>>([]);
  const [ward, setWard] = useState<string>(draft.ward || '');
  const [category, setCategory] = useState<string>(draft.category || '');
  const [cameraOpen, setCameraOpen] = useState(false);
  const fileInput = React.useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<File>();
  const [requestKey, setRequestKey] = useState<string>(draft.key || crypto.randomUUID());
  const [saved, setSaved] = useState(!!draft.key);
  useEffect(() => {
    Promise.allSettled([wardless ? Promise.resolve([]) : api.getWards(), api.getCategories()]).then(([w, c]) => {
      if (w.status === 'fulfilled') setWards(w.value);
      if (c.status === 'fulfilled') setCategories(c.value);
      if (w.status === 'rejected' || c.status === 'rejected') {
        const missing = w.status === 'fulfilled' ? 'Categories' : c.status === 'fulfilled' ? 'Wards' : 'Wards and categories';
        setNotice(missing + ' unavailable. Reload to retry.');
      }
    });
  }, []);
  // Simple Form State
  const [selectedIssue, setSelectedIssue] = useState<IssueType>(draft.issue || 'overflowing');
  const [address, setAddress] = useState<string>(draft.address || '');
  const [pinned, setPinned] = useState<boolean>(!!draft.pinned);
  const [latitude, setLatitude] = useState<number>(draft.latitude ?? 12.9716);
  const [longitude, setLongitude] = useState<number>(draft.longitude ?? 77.5946);
  const [description, setDescription] = useState<string>(draft.description || '');
  const pendingUpload = React.useRef<{ file: File; path: string } | null>(null);
  useEffect(() => {
    pendingUpload.current = null;
  }, [photo]);
  const [photoUrl, setPhotoUrl] = useState('');

  const [showMap, setShowMap] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationStatus, setLocationStatus] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  useEffect(() => {
    const id = searchParams.get('report');
    if (id) setSelectedReportId(id);
  }, [searchParams]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  useEffect(() => {
    if (!photo) {
      setPhotoUrl('');
      return;
    }
    const url = URL.createObjectURL(photo);
    setPhotoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  function saveDraft() {
    try {
      storeDraft(userId, {
        ward,
        category,
        description,
        pinned,
        latitude,
        longitude,
        address,
        issue: selectedIssue,
        key: requestKey,
      });
      setSaved(true);
    } catch {
      setNotice('Unable to save a draft on this device.');
    }
  }
  // If redirected from 3D board with a specific bin
  useEffect(() => {
    if (targetedBinId) {
      setDescription(`Curb receptacle BIN-0${targetedBinId} needs attention.`);
      setSelectedIssue('overflowing');
    }
  }, [targetedBinId]);

  // Fast 1-click GPS detection with reverse geocoding
  const handleDetectLocation = () => {
    if (!navigator.geolocation) {
      setLocationStatus('Geolocation is not supported by your browser.');
      return;
    }

    setLocating(true);
    setLocationStatus('Detecting GPS location...');

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        if (pos.coords.accuracy > 150) setNotice('GPS accuracy is low. Check the map pin before submitting.');
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setPinned(true);
        setLatitude(lat);
        setLongitude(lng);

        try {
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
            { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' } },
          );
          if (res.ok) {
            const data = await res.json();
            if (data?.display_name) {
              setAddress((old) => (old.trim() ? old : data.display_name));
              const road = data.address?.road || data.address?.neighbourhood || 'Current location';
              setLocationStatus(`Location locked at ${road}`);
            } else {
              setAddress((old) => (old.trim() ? old : `Location (${lat.toFixed(4)}, ${lng.toFixed(4)})`));
              setLocationStatus('Location locked');
            }
          }
        } catch {
          setAddress((old) => (old.trim() ? old : `Location (${lat.toFixed(4)}, ${lng.toFixed(4)})`));
          setLocationStatus('Location locked');
        } finally {
          setLocating(false);
        }
      },
      () => {
        setLocating(false);
        setLocationStatus('Could not access device location. Select a point on the map.');
      },
      { timeout: 10000, enableHighAccuracy: true },
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || locating || cameraOpen) return;
    setNotice('');
    if (!pinned) {
      setShowMap(true);
      setNotice('Select the location on the map or use GPS.');
      return;
    }
    if (
      photo &&
      (!['image/jpeg', 'image/png', 'image/webp'].includes(photo.type) || photo.size > 5242880 || !photo.size)
    ) {
      setNotice('Choose a JPEG, PNG or WebP photo up to 5 MB.');
      return;
    }
    if (!photo || (!wardless && !ward) || !category || !address.trim()) {
      setNotice(wardless ? 'Choose a category, address and photo.' : 'Choose a ward, category, address and photo.');
      return;
    }
    if (!guest) saveDraft();
    if (!navigator.onLine) {
      setNotice('Offline. Your report has not been submitted. Retry when connected.');
      return;
    }
    setSubmitting(true);

    const issueConfig = ISSUE_TYPES.find((i) => i.id === selectedIssue) || ISSUE_TYPES[0];
    const finalDescription = description.trim() || `${issueConfig.label}: ${issueConfig.desc} at ${address}`;

    try {
      const fields = { idempotency_key: requestKey, category_id: category, latitude, longitude,
        address_description: address, description: finalDescription, priority: issueConfig.priority };
      let receipt: {report_number: string};
      if (guest) {
        setUploadingPhoto(true);
        receipt = await api.submitGuest(fields, photo);
        setGuestReceipt(receipt.report_number);
      } else {
        const duplicate = await api.duplicate({ latitude, longitude, category_id: category });
        if (
          duplicate.is_duplicate &&
          !confirm('There is already a nearby report. Continue with this submission?')
        )
          return;
        setUploadingPhoto(true);
        const path =
          pendingUpload.current?.file === photo ? pendingUpload.current.path : await api.uploadPhotoFile(photo);
        pendingUpload.current = { file: photo, path };
        setUploadingPhoto(false);
        receipt = await createReport({ ...fields, ...(wardless ? {} : {ward_id: ward}), photo_url: path });
        discardDraft(userId);
      }
      setSaved(false);
      setPhoto(undefined);
      setRequestKey(crypto.randomUUID());
      setDescription('');
      playDongSound();
      setToastMessage(PREDEFINED_MESSAGES.reportSubmitted + ' · ' + receipt.report_number);
      setTimeout(() => setToastMessage(null), 4500);
    } catch (err: any) {
      if (/photo|storage|upload/i.test(err.message || '')) pendingUpload.current = null;
      setNotice(err.message || 'Failed to submit report. Please check your connection.');
    } finally {
      setSubmitting(false);
      setUploadingPhoto(false);
    }
  };

  // Helper for human-friendly report status
  const getStatusDisplay = (report: any) => {
    if (report.status === 'rejected' || report.verification_status === 'rejected')
      return {
        label: report.status === 'rejected' ? 'Report rejected' : 'Recollection required',
        desc: report.verification_notes || 'See report history.',
        color: 'text-red-500',
        dot: 'bg-red-500',
      };
    if (report.status === 'submitted' && report.reopened_count)
      return {
        label: 'Reopened',
        desc: 'Waiting for re-collection',
        color: 'text-amber-600',
        dot: 'bg-amber-500',
      };
    if (report.assignment_status === 'in_progress')
      return {
        label: 'Collection underway',
        desc: 'Collection has started',
        color: 'text-blue-500',
        dot: 'bg-blue-500',
      };
    switch (report.ui_state) {
      case 'Reported':
        return {
          label: 'Pending Pickup',
          desc: 'Report received. Awaiting collector dispatch.',
          color: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
          dot: 'bg-amber-400',
        };
      case 'Assigned':
        return {
          label: 'Collector En Route',
          desc: `${report.driver_name || 'Collector'} has been assigned.`,
          color: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
          dot: 'bg-blue-400',
        };
      case 'Proof uploaded':
        return {
          label: 'Cleaned — Awaiting Audit',
          desc: 'Proof uploaded by driver. Supervisor verifying.',
          color: 'bg-purple-500/15 text-purple-400 border-purple-500/30',
          dot: 'bg-purple-400',
        };
      case 'Verified':
        return {
          label: 'Cleaned & Verified',
          desc: 'Waste cleared and audited clean by supervisor.',
          color: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
          dot: 'bg-emerald-400',
        };
      default:
        return {
          label: 'Pending',
          desc: 'Processing report',
          color: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30',
          dot: 'bg-zinc-400',
        };
    }
  };

  return (
    <div className="relative z-10 min-h-screen min-h-[100dvh] pt-20 xs:pt-24 sm:pt-28 pb-[max(4rem,calc(env(safe-area-inset-bottom)+2rem))] px-3.5 xs:px-4 sm:px-6 max-w-7xl 3xl:max-w-[1440px] mx-auto pointer-events-auto">
      {notice && (
        <div
          role="alert"
          className="fixed bottom-5 inset-x-4 z-[200] mx-auto max-w-lg rounded-xl bg-panel text-ink border border-line p-4 shadow-lg"
        >
          {notice}
          <button type="button" className="ml-3 underline" onClick={() => setNotice('')}>
            Dismiss
          </button>
        </div>
      )}
      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-3 right-3 sm:left-auto sm:right-8 sm:max-w-md z-50 p-4 rounded-2xl glass-panel text-ink shadow-2xl border border-accent/40 bg-panel/95 flex items-center gap-2 text-xs font-semibold animate-in fade-in slide-in-from-bottom-4 pointer-events-auto"
        >
          <CheckCircle2 className="w-4 h-4 text-accent shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Page Title */}
      <div className="mb-6 space-y-1">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-accent/15 text-accent border border-accent/30 mb-2">
          <Sparkles className="w-3.5 h-3.5" />
          <span>Citizen Waste Portal</span>
        </div>
        <h1 className="font-headline font-extrabold text-2xl sm:text-3xl text-ink tracking-tight">
          Report a Dustbin Issue
        </h1>
        <p className="text-xs sm:text-sm text-muted">
          Quickly alert municipal collectors about full, overflowing, or broken dustbins in your area.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
        {/* Left Column: Simplified 3-Step Reporting Form (7 cols) */}
        <div className="lg:col-span-7">
          <form
            onSubmit={handleSubmit}
            className="p-4 xs:p-5 sm:p-7 rounded-2xl sm:rounded-3xl glass-panel border border-line shadow-xl bg-panel/90 space-y-5 sm:space-y-6"
          >
            {saved && (
              <p role="status">
                Draft saved in this tab for up to 24 hours. Submission unconfirmed. Reattach the photo after
                reloading.
                <button
                  type="button"
                  className="ml-2 underline"
                  onClick={() => {
                    discardDraft(userId);
                    setSaved(false);
                  }}
                >
                  Delete saved draft
                </button>
              </p>
            )}
            <div className={wardless ? "grid gap-3" : "grid grid-cols-2 gap-3"}>
              {!wardless && <label>
                Ward
                <select
                  required
                  className="block w-full bg-panel p-2"
                  value={ward}
                  onChange={(e) => setWard(e.target.value)}
                >
                  <option value="">Choose ward</option>
                  {wards.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </label>}
              <label>
                Category
                <select
                  required
                  className="block w-full bg-panel p-2"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="">Choose category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {/* Step 1: Issue Type */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold uppercase tracking-wider text-muted">
                  Step 1: What is the issue?
                </label>
                <span className="text-[11px] text-accent font-semibold">Select one</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {ISSUE_TYPES.map((type) => {
                  const isSelected = selectedIssue === type.id;
                  return (
                    <button
                      type="button"
                      key={type.id}
                      onClick={() => setSelectedIssue(type.id)}
                      className={`p-4 rounded-2xl text-left border transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                        isSelected
                          ? 'border-accent bg-accent/10 shadow-[0_0_20px_rgba(20,184,138,0.15)] ring-1 ring-accent'
                          : 'border-line bg-glass hover:bg-glass/80 hover:border-accent/40'
                      }`}
                    >
                      <span className="text-3xl select-none">{type.icon}</span>
                      <div>
                        <h4 className="font-headline font-bold text-sm text-ink">{type.label}</h4>
                        <p className="text-[11px] text-muted mt-0.5 leading-snug">{type.desc}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Location */}
            <div className="space-y-3 pt-2 border-t border-line/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="addressInput"
                  className="text-xs font-bold uppercase tracking-wider text-muted"
                >
                  Step 2: Where is the dustbin?
                </label>
                <button
                  type="button"
                  onClick={handleDetectLocation}
                  disabled={locating}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-full text-xs font-bold bg-accent/20 hover:bg-accent/30 text-accent border border-accent/40 transition-colors cursor-pointer"
                >
                  {locating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Navigation className="w-3.5 h-3.5" />
                  )}
                  <span>Detect My Location</span>
                </button>
              </div>

              <div className="relative">
                <MapPin className="absolute left-3.5 top-3.5 w-4 h-4 text-muted" />
                <input
                  id="addressInput"
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Street name, landmark, or area (e.g. Market Square, North Lane)"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-line bg-bg/80 text-ink text-sm focus:outline-none focus:border-accent"
                  required
                />
              </div>

              {locationStatus && (
                <p className="text-[11px] text-muted flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-accent" />
                  <span>{locationStatus}</span>
                </p>
              )}

              {/* Map Toggle */}
              <div>
                <button
                  type="button"
                  onClick={() => setShowMap(!showMap)}
                  className="inline-flex items-center gap-1.5 text-xs text-accent hover:underline font-semibold cursor-pointer"
                >
                  <MapIcon className="w-3.5 h-3.5" />
                  <span>{showMap ? 'Hide interactive map' : 'Pinpoint or adjust exact spot on map'}</span>
                </button>

                {showMap && (
                  <div className="mt-3 rounded-2xl overflow-hidden border border-line">
                    <LocationPickerMap
                      latitude={latitude}
                      longitude={longitude}
                      onLocationChange={(newLat, newLng) => {
                        setPinned(true);
                        setLocationStatus('Map location selected');
                        setLatitude(newLat);
                        setLongitude(newLng);
                      }}
                      onLocateMe={handleDetectLocation}
                      isLocating={locating}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Step 3: Photo and notes */}
            <div className="space-y-3 pt-2 border-t border-line/60">
              <label className="block text-xs font-bold uppercase tracking-wider text-muted">
                Step 3: Photo and details
              </label>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setCameraOpen(true)}
                  className="flex items-center justify-center gap-2 rounded-xl border border-accent bg-accent/10 px-2 min-h-12 text-sm font-bold text-ink hover:bg-accent/20 disabled:opacity-50"
                >
                  <Camera size={18} />
                  {photo ? 'Retake photo' : 'Take photo'}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => fileInput.current?.click()}
                  className="flex items-center justify-center gap-2 rounded-xl border border-line min-h-12 px-2 text-sm font-bold text-ink hover:bg-ink/5 disabled:opacity-50"
                >
                  <Upload size={18} />
                  Choose file
                </button>
                <input
                  ref={fileInput}
                  type="file"
                  hidden
                  accept="image/jpeg,image/png,image/webp"
                  disabled={submitting}
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    if (file) setPhoto(file);
                    event.currentTarget.value = '';
                  }}
                />
              </div>
              {cameraOpen && (
                <ReportCamera
                  onCancel={() => setCameraOpen(false)}
                  onCapture={(file) => {
                    setPhoto(file);
                    setCameraOpen(false);
                  }}
                />
              )}
              {photoUrl ? (
                <div className="overflow-hidden rounded-2xl border border-line bg-bg/50">
                  <img src={photoUrl} alt="Waste report photo preview" className="w-full max-h-64 object-contain" />
                  <div className="flex items-center justify-between px-3 text-xs">
                    <span role="status" className="flex items-center gap-2">
                      <CheckCircle2 size={16} className="text-accent" /> Photo attached
                    </span>
                    <button type="button" disabled={submitting} onClick={() => setPhoto(undefined)}
                      className="min-h-11 font-semibold underline">Remove photo</button>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-muted">Take a photo or choose a JPEG, PNG or WebP up to 5 MB.</p>
              )}
              {!guest && <button type="button" className="text-accent underline" onClick={saveDraft}>
                Save draft
              </button>}

              {/* Description Input */}
              <div>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Additional notes (e.g., near Gate 2, recycling compartment full)..."
                  className="w-full px-4 py-2.5 rounded-xl border border-line bg-bg/80 text-ink text-sm focus:outline-none focus:border-accent"
                />
              </div>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={submitting || locating || cameraOpen}
              className="w-full py-3.5 min-h-[48px] px-6 rounded-2xl font-headline font-bold text-sm bg-accent hover:bg-accent/90 text-bg shadow-lg hover:shadow-[0_0_25px_rgba(20,184,138,0.4)] transition-all cursor-pointer flex items-center justify-center gap-2"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{uploadingPhoto ? 'Uploading photo…' : 'Submitting report…'}</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Submit Dustbin Report</span>
                </>
              )}
            </button>
          </form>
        </div>

        {/* Right Column: "My Dustbin Reports" Tracking (5 cols) */}
        {guest ? (
          <aside className="lg:col-span-5 glass-panel rounded-2xl p-5 self-start space-y-3">
            <h3 className="font-bold">Report as a guest</h3>
            <p className="text-sm">No account needed. Save your report number after submitting. Guest reports won’t appear in an account history.</p>
            {guestReceipt && <p role="status" className="font-semibold break-all">Report received · {guestReceipt}</p>}
            <a className="text-accent underline" href="/sign-in">Sign in before submitting to track progress</a>
          </aside>
        ) : <div className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-headline font-bold text-lg text-ink">My Reported Dustbins</h3>
            <span className="text-xs font-mono text-muted">{reports.length} total</span>
          </div>

          <div className="space-y-3">
            {reports.slice(0, 6).map((report) => {
              const status = getStatusDisplay(report);
              const isExpanded = selectedReportId === report.id;

              return (
                <div
                  key={report.id}
                  onClick={() => setSelectedReportId(isExpanded ? null : report.id)}
                  className={`p-4 rounded-2xl glass-panel border transition-all cursor-pointer ${
                    isExpanded
                      ? 'border-accent bg-accent/5 shadow-md'
                      : 'border-line hover:border-line/80 hover:bg-glass/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${status.dot}`} />
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${status.color}`}
                        >
                          {status.label}
                        </span>
                        <span className="text-[10px] font-mono text-muted">{report.report_number}</span>
                      </div>

                      <h4 className="font-bold text-sm text-ink mt-1.5 truncate">
                        {report.address_description}
                      </h4>
                      <p className="text-xs text-muted mt-0.5 line-clamp-1">{report.description}</p>
                    </div>

                    <ChevronRight
                      className={`w-4 h-4 text-muted transition-transform mt-1 shrink-0 ${
                        isExpanded ? 'rotate-90 text-accent' : ''
                      }`}
                    />
                  </div>

                  {report.rejection_reason && (
                    <p className="text-sm text-amber-600">Reason · {report.rejection_reason}</p>
                  )}
                  {report.rating && <p className="text-xs text-muted">Your rating · {report.rating}/5</p>}
                  {report.overdue && <p className="text-xs text-amber-600">Past the collection deadline</p>}
                  {/* Expanded Details */}
                  {isExpanded && (
                    <div className="mt-4 pt-3 border-t border-line/60 space-y-3 text-xs animate-in fade-in duration-200">
                      <p className="text-muted leading-relaxed">
                        <strong className="text-ink">Status details:</strong> {status.desc}
                      </p>

                      {report.status === 'resolved' && (
                        <div className="flex gap-4" onClick={(e) => e.stopPropagation()}>
                          <button
                            className="underline"
                            onClick={async () => {
                              const rating = prompt('Rate this collection from 1 to 5');
                              if (rating)
                                try {
                                  if (!/^[1-5]$/.test(rating))
                                    throw Error('Choose a whole number from 1 to 5.');
                                  const comments = prompt('Optional feedback', '');
                                  if (comments === null) return;
                                  await api.feedback(report.id, Number(rating), comments);
                                  setNotice('Feedback saved.');
                                } catch (e) {
                                  setNotice(String(e));
                                }
                            }}
                          >
                            Rate collection
                          </button>
                          <button
                            className="underline"
                            onClick={async () => {
                              const reason = prompt('Why does this report need reopening?');
                              if (reason?.trim())
                                try {
                                  await api.reopen(report.id, reason);
                                } catch (e) {
                                  setNotice(String(e));
                                }
                            }}
                          >
                            Reopen report
                          </button>
                        </div>
                      )}
                      {report.photo_url && (
                        <div>
                          <span className="text-[11px] font-semibold text-muted block mb-1">
                            Citizen photo proof:
                          </span>
                          <img
                            src={report.photo_url}
                            alt="Report Proof"
                            className="w-full h-32 rounded-xl object-cover border border-line"
                          />
                        </div>
                      )}

                      {report.proof_photo_url && (
                        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
                          <span className="text-[11px] font-bold text-emerald-400 block mb-1">
                            {report.verification_status === 'rejected'
                              ? 'Rejected evidence'
                              : 'Cleanup photo'}
                          </span>
                          <img
                            src={report.proof_photo_url}
                            alt="Cleaned Proof"
                            className="w-full h-32 rounded-xl object-cover border border-emerald-500/30"
                          />
                          {report.proof_notes && (
                            <p className="text-[11px] text-ink mt-1.5 italic">"{report.proof_notes}"</p>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>}
      </div>
    </div>
  );
}
