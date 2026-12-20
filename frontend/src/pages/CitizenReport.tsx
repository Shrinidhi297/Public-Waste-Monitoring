import { ReportCamera } from '../components/ReportCamera';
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

const ISSUE_TYPES: { id: IssueType; label: string; icon: string; desc: string; priority: 'low' | 'medium' | 'high' | 'urgent'; category: string }[] = [
  {
    id: 'full',
    label: 'Full Bin',
    icon: '🗑️',
    desc: 'At capacity, needs regular pickup',
    priority: 'medium',
    category: 'cat-01',
  },
  {
    id: 'overflowing',
    label: 'Overflowing',
    icon: '⚠️',
    desc: 'Garbage spilling onto the street',
    priority: 'high',
    category: 'cat-01',
  },
  {
    id: 'damaged',
    label: 'Damaged Bin',
    icon: '🛠️',
    desc: 'Broken lid, cracked, or overturned',
    priority: 'urgent',
    category: 'cat-01',
  },
];

const SAMPLE_PHOTOS = [
  { label: 'Overflowing curb bin', url: 'https://images.unsplash.com/photo-1530587191325-3db32d826c18?auto=format&fit=crop&w=600&q=80' },
  { label: 'Full street container', url: 'https://images.unsplash.com/photo-1532996122724-e3c354a0b15b?auto=format&fit=crop&w=600&q=80' },
  { label: 'Damaged receptacle', url: 'https://images.unsplash.com/photo-1584438784894-089d6a62b8fa?auto=format&fit=crop&w=600&q=80' },
];

export function CitizenReport() {
  const [searchParams] = useSearchParams();
  const targetedBinId = searchParams.get('binId');

  const { reports, categories, createReport } = useReports();
  const { userId } = useAuthRole();

  // Simple Form State
  const [selectedIssue, setSelectedIssue] = useState<IssueType>('overflowing');
  const [address, setAddress] = useState('Market Square, East Promenade');
  const [latitude, setLatitude] = useState(12.9716);
  const [longitude, setLongitude] = useState(77.5946);
  const [description, setDescription] = useState('');
  const [photoUrl, setPhotoUrl] = useState(SAMPLE_PHOTOS[0].url);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [capture, setCapture] = useState<File>();
  const [preview, setPreview] = useState('');
  useEffect(() => {
    if (!capture) return;
    const url = URL.createObjectURL(capture);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [capture]);

  const [showMap, setShowMap] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationStatus, setLocationStatus] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const handleCustomPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const publicUrl = await api.uploadPhotoFile(file);
      setCapture(undefined);
      setPhotoUrl(publicUrl);
    } finally {
      setUploadingPhoto(false);
    }
  };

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
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setLatitude(lat);
        setLongitude(lng);

        try {
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
            { headers: { Accept: 'application/json' } }
          );
          if (res.ok) {
            const data = await res.json();
            if (data?.display_name) {
              setAddress(data.display_name);
              const road = data.address?.road || data.address?.neighbourhood || 'Current location';
              setLocationStatus(`Location locked at ${road}`);
            } else {
              setAddress(`Location (${lat.toFixed(4)}, ${lng.toFixed(4)})`);
              setLocationStatus('Location locked');
            }
          }
        } catch {
          setAddress(`Location (${lat.toFixed(4)}, ${lng.toFixed(4)})`);
          setLocationStatus('Location locked');
        } finally {
          setLocating(false);
        }
      },
      () => {
        setLocating(false);
        setLocationStatus('Could not access device location. Please enter street address.');
      },
      { timeout: 10000, enableHighAccuracy: true }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cameraOpen || submitting || uploadingPhoto) return;
    setSubmitting(true);

    const issueConfig = ISSUE_TYPES.find((i) => i.id === selectedIssue) || ISSUE_TYPES[0];
    const finalDescription = description.trim() || `${issueConfig.label}: ${issueConfig.desc} at ${address}`;

    try {
      const reportPhoto = capture ? await api.uploadPhotoFile(capture) : photoUrl;
      if (capture && reportPhoto.startsWith('blob:')) {
        URL.revokeObjectURL(reportPhoto);
        throw new Error('Camera photo upload failed. Your photo is still attached. Please retry.');
      }
      await createReport({
        category_id: categories[0]?.id || 'cat-01',
        latitude,
        longitude,
        address_description: address,
        description: finalDescription,
        photo_url: reportPhoto,
        priority: issueConfig.priority,
        reporter_id: userId,
      });

      setCapture(undefined);
      setDescription('');
      playDongSound();
      setToastMessage(PREDEFINED_MESSAGES.reportSubmitted);
      setTimeout(() => setToastMessage(null), 4500);
    } catch (err: any) {
      alert(err.message || 'Failed to submit report. Please check your connection.');
    } finally {
      setSubmitting(false);
    }
  };

  // Helper for human-friendly report status
  const getStatusDisplay = (report: any) => {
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
                <label htmlFor="addressInput" className="text-xs font-bold uppercase tracking-wider text-muted">
                  Step 2: Where is the dustbin?
                </label>
                <button
                  type="button"
                  onClick={handleDetectLocation}
                  disabled={locating}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-full text-xs font-bold bg-accent/20 hover:bg-accent/30 text-accent border border-accent/40 transition-colors cursor-pointer"
                >
                  {locating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Navigation className="w-3.5 h-3.5" />}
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

            {/* Step 3: Photo & Notes (Optional) */}
            <div className="space-y-3 pt-2 border-t border-line/60">
              <label className="block text-xs font-bold uppercase tracking-wider text-muted">
                Step 3: Photo & Details (Optional)
              </label>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={submitting || uploadingPhoto}
                  onClick={() => setCameraOpen(true)}
                  className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-accent bg-accent/10 px-4 text-sm font-bold text-ink hover:bg-accent/20 disabled:opacity-50"
                >
                  <Camera size={18} />
                  {capture ? 'Retake photo' : 'Take photo'}
                </button>
                {capture && (
                  <button type="button" disabled={submitting} className="min-h-11 text-xs underline"
                    onClick={() => setCapture(undefined)}>
                    Remove camera photo
                  </button>
                )}
              </div>
              {cameraOpen && (
                <ReportCamera
                  onCancel={() => setCameraOpen(false)}
                  onCapture={(file) => {
                    setCapture(file);
                    setCameraOpen(false);
                  }}
                />
              )}

              {/* Sample Photo selector */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <span className="text-[11px] text-muted font-medium">Quick sample or upload your own:</span>
                  <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent hover:underline cursor-pointer py-1">
                    <Upload className="w-3 h-3" />
                    <span>{uploadingPhoto ? 'Uploading to Supabase...' : 'Upload device photo'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleCustomPhotoUpload}
                      disabled={uploadingPhoto || submitting}
                    />
                  </label>
                </div>
                <div className="flex flex-wrap gap-2">
                  {SAMPLE_PHOTOS.map((photo, idx) => (
                    <button
                      type="button"
                      key={idx}
                      disabled={submitting || uploadingPhoto}
                      onClick={() => { setCapture(undefined); setPhotoUrl(photo.url); }}
                      className={`text-xs px-3 py-2 sm:py-1.5 rounded-xl border transition-all cursor-pointer ${
                        !capture && photoUrl === photo.url
                          ? 'border-accent bg-accent/20 text-accent font-bold'
                          : 'border-line bg-glass text-muted hover:text-ink'
                      }`}
                    >
                      {photo.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Photo preview */}
              {(capture ? preview : photoUrl) && (
                <div className="relative w-full h-36 rounded-2xl overflow-hidden border border-line bg-bg/50">
                  <img src={capture ? preview : photoUrl} alt="Dustbin Preview" className={capture ? "w-full h-full object-contain" : "w-full h-full object-cover"} />
                  <span className="absolute bottom-2 right-2 px-2.5 py-1 rounded-lg bg-bg/85 backdrop-blur-md text-[10px] font-mono text-ink">
                    Photo attached
                  </span>
                </div>
              )}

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
              disabled={submitting || uploadingPhoto || cameraOpen}
              className="w-full py-3.5 min-h-[48px] px-6 rounded-2xl font-headline font-bold text-sm bg-accent hover:bg-accent/90 text-bg shadow-lg hover:shadow-[0_0_25px_rgba(20,184,138,0.4)] transition-all cursor-pointer flex items-center justify-center gap-2"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Submitting report...</span>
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
        <div className="lg:col-span-5 space-y-4">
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
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${status.color}`}>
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

                  {/* Expanded Details */}
                  {isExpanded && (
                    <div className="mt-4 pt-3 border-t border-line/60 space-y-3 text-xs animate-in fade-in duration-200">
                      <p className="text-muted leading-relaxed">
                        <strong className="text-ink">Status details:</strong> {status.desc}
                      </p>

                      {report.photo_url && (
                        <div>
                          <span className="text-[11px] font-semibold text-muted block mb-1">Citizen photo proof:</span>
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
                            Cleaned pickup photo (from Driver):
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
        </div>
      </div>
    </div>
  );
}
