import { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useBoardInteraction } from '../hooks/useBoardInteraction';
import { StateChip } from '../components/StateChip';
import { REPORT_STATES, ORDERED_STATES, BinState } from '../lib/constants';
import { X, Play, Pause, CheckCircle2, RotateCcw, AlertTriangle, ArrowRight, ShieldCheck, Home, Truck } from 'lucide-react';
import { useReports } from '../hooks/useReports';
import { InteractiveHoverButton } from '@/components/ui/interactive-hover-button';

export function AnchoredCard() {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    selectedTarget,
    screenCoords,
    closeCard,
    pausedTrucks,
    toggleTruckPause,
    advanceBinStage,
    reportMissedBin,
    verifyAllProofs,
    binOverrides,
  } = useBoardInteraction();

  // Close card on route changes
  useEffect(() => {
    closeCard();
  }, [location.pathname]);

  const { reports, verifyCollection } = useReports();
  const [verifyingAll, setVerifyingAll] = useState(false);
  const [verificationFeedback, setVerificationFeedback] = useState<string | null>(null);
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  useEffect(() => {
    const onResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Pending reports awaiting supervisor verification
  const pendingProofReports = reports.filter((r) => r.ui_state === 'Proof uploaded');
  const proofCount = pendingProofReports.length;

  const handleVerifyAllProofs = async () => {
    if (proofCount === 0 || verifyingAll) return;
    setVerifyingAll(true);
    try {
      for (const rep of pendingProofReports) {
        await verifyCollection(rep.id, 'Central depot sign-off: audited photo proof against report.');
      }
      verifyAllProofs();
      setVerificationFeedback('All collection proofs verified! Audit trail signed.');
      setTimeout(() => {
        setVerificationFeedback(null);
      }, 4000);
    } catch (err: any) {
      alert(err.message || 'Failed to verify all proofs.');
    } finally {
      setVerifyingAll(false);
    }
  };

  useEffect(() => {
    setVerificationFeedback(null);
  }, [selectedTarget]);

  if (!selectedTarget || location.pathname !== '/') return null;

  const isMobile = viewport.width < 768;

  // Clamp screen coordinates inside the viewport on tablet, desktop, and TV
  const cardWidth = Math.min(320, viewport.width - 32);
  const cardHeight = 290;
  const left = screenCoords
    ? Math.min(Math.max(16, screenCoords.x - cardWidth / 2), viewport.width - cardWidth - 16)
    : 20;
  const top = screenCoords
    ? Math.min(Math.max(84, screenCoords.y - cardHeight - 16), Math.max(84, viewport.height - cardHeight - 20))
    : 100;

  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label={`${selectedTarget.title} details`}
      className={
        isMobile
          ? 'fixed bottom-0 left-0 right-0 z-50 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] max-h-[80dvh] overflow-y-auto glass-panel rounded-t-panel border-t border-line shadow-2xl space-y-4 pointer-events-auto'
          : 'fixed z-50 p-5 glass-card pointer-events-auto w-[320px] max-w-[calc(100vw-2rem)] transition-all duration-75 space-y-4'
      }
      style={isMobile ? undefined : { left: `${left}px`, top: `${top}px` }}
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-line pb-2.5">
        <div className="flex items-center gap-2">
          {selectedTarget.type === 'bin' && <span className="w-2.5 h-2.5 rounded-full bg-accent" />}
          {selectedTarget.type === 'truck' && <Truck className="w-4 h-4 text-state-assigned" />}
          {selectedTarget.type === 'depot' && <ShieldCheck className="w-4 h-4 text-state-verified" />}
          {selectedTarget.type === 'home' && <Home className="w-4 h-4 text-accent" />}
          <span className="font-headline font-bold text-xs text-ink tracking-headline">
            {selectedTarget.title}
          </span>
        </div>
        <button
          onClick={closeCard}
          aria-label="Close card"
          className="p-1 rounded-full text-muted hover:text-ink hover:bg-glass transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* CONTENT BASED ON OBJECT TYPE */}

      {/* 1. BIN TARGET */}
      {selectedTarget.type === 'bin' && (() => {
        const binId = Number(selectedTarget.id);
        const currentState: BinState =
          binOverrides[binId] || selectedTarget.data?.state || 'Reported';
        const currentOrder = ORDERED_STATES.indexOf(currentState);

        return (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted">Ward 1 • Sector Perimeter</span>
              <StateChip state={currentState} size="sm" />
            </div>

            {/* 4-segment progress bar */}
            <div className="space-y-1">
              <div className="grid grid-cols-4 gap-1.5">
                {ORDERED_STATES.map((stageName, idx) => {
                  const isDone = idx <= currentOrder;
                  const isCurrent = idx === currentOrder;
                  const cfg = REPORT_STATES[stageName];

                  return (
                    <div
                      key={stageName}
                      className="h-2 rounded-full transition-all"
                      style={{
                        backgroundColor: isCurrent || isDone ? cfg.color : 'var(--line)',
                        opacity: isDone ? 1 : 0.3,
                      }}
                    />
                  );
                })}
              </div>
              <div className="flex justify-between text-[10px] text-muted font-mono">
                <span>Reported</span>
                <span>Verified</span>
              </div>
            </div>

            {/* Actions */}
            <div className="flex items-center gap-2 pt-1">
              <InteractiveHoverButton
                type="button"
                onClick={() => advanceBinStage(binId)}
                text="Advance stage"
                className="flex-1 py-2 px-3 font-semibold text-xs shadow-sm"
              />
              <button
                type="button"
                onClick={() => {
                  reportMissedBin(binId);
                  closeCard();
                  navigate(`/report?binId=${binId}`);
                }}
                className="py-2 px-3 rounded-full border border-line hover:border-accent text-xs text-muted hover:text-ink transition-colors flex items-center gap-1"
                title="Report missed and open report menu"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Report missed</span>
              </button>
            </div>
          </div>
        );
      })()}

      {/* 2. TRUCK TARGET */}
      {selectedTarget.type === 'truck' && (() => {
        const truckId = String(selectedTarget.id);
        const isPaused = pausedTrucks[truckId] || false;

        return (
          <div className="space-y-3">
            <div className="space-y-1 text-xs">
              <p className="text-muted">
                Driver: <strong className="text-ink">{selectedTarget.data?.driverName}</strong>
              </p>
              <p className="text-muted">
                Route: <strong className="text-ink">{selectedTarget.data?.route}</strong>
              </p>
              <p className="text-xs">
                Status:{' '}
                <span className={isPaused ? 'font-bold text-state-reported' : 'font-bold text-accent'}>
                  {isPaused ? 'Paused at stop' : 'En route (active)'}
                </span>
              </p>
            </div>

            {/* Pause / Resume toggle */}
            <button
              type="button"
              onClick={() => toggleTruckPause(truckId)}
              className={`w-full py-2.5 px-4 rounded-full font-semibold text-xs transition-all flex items-center justify-center gap-2 ${
                isPaused
                  ? 'bg-accent text-ink hover:opacity-90'
                  : 'bg-glass border border-line text-ink hover:border-accent'
              }`}
            >
              {isPaused ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5 fill-current" />}
              <span>{isPaused ? 'Resume route' : 'Pause truck'}</span>
            </button>
          </div>
        );
      })()}

      {/* 3. DEPOT TARGET */}
      {selectedTarget.type === 'depot' && (
        <div className="space-y-3">
          <div className="p-3.5 rounded-xl bg-glass border border-line space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-muted uppercase tracking-wider">Admin command desk</span>
              <span
                className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-bold ${
                  proofCount > 0 ? 'bg-state-verified text-[#06140f]' : 'bg-accent/20 text-accent'
                }`}
              >
                {proofCount > 0 ? `${proofCount} Pending` : 'All Verified ✓'}
              </span>
            </div>
            <p className="text-ink">
              Proofs awaiting sign-off:{' '}
              <strong
                className={proofCount > 0 ? 'text-state-verified font-mono text-sm' : 'text-accent font-mono text-sm'}
              >
                {proofCount}
              </strong>
            </p>
            {pendingProofReports.length > 0 ? (
              <p className="text-[11px] text-muted truncate">
                Pending: {pendingProofReports.map((p) => p.report_number).join(', ')}
              </p>
            ) : (
              <p className="text-[11px] text-accent flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>All collection proofs are signed & audited</span>
              </p>
            )}
          </div>

          {verificationFeedback && (
            <div className="p-2.5 rounded-xl bg-state-verified/15 border border-state-verified text-xs text-ink font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-state-verified shrink-0" />
              <span>{verificationFeedback}</span>
            </div>
          )}

          <div className="space-y-2">
            <InteractiveHoverButton
              type="button"
              onClick={handleVerifyAllProofs}
              disabled={proofCount === 0 || verifyingAll}
              text={
                verifyingAll
                  ? 'Verifying proofs...'
                  : proofCount === 0
                  ? 'All proofs verified ✓'
                  : 'Verify all proofs'
              }
              className="w-full py-2.5 px-4 font-semibold text-xs disabled:opacity-40"
            />

            <button
              type="button"
              onClick={() => {
                closeCard();
                navigate('/admin');
              }}
              className="w-full py-2 px-3 rounded-full border border-line bg-glass hover:border-accent text-xs text-muted hover:text-ink transition-colors flex items-center justify-center gap-1.5"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-accent" />
              <span>Open Admin Operations & Audit</span>
            </button>
          </div>
        </div>
      )}

      {/* 4. HOME (RESIDENTIAL BUILDING) TARGET - Pure informational display without report dustbin button */}
      {selectedTarget.type === 'home' && (() => {
        const nearestId = selectedTarget.data?.nearestBinId || 1;

        return (
          <div className="space-y-3">
            <p className="text-xs text-muted leading-relaxed">
              Assigned residential collection zone. Nearest curb receptacle:{' '}
              <strong className="text-ink">BIN-0{nearestId}</strong>.
            </p>
            <div className="p-3 rounded-xl bg-glass border border-line text-xs space-y-1.5 text-muted">
              <div className="flex items-center justify-between">
                <span>District Sector</span>
                <span className="font-mono font-semibold text-ink">Ward 1 • Block #{selectedTarget.id}</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Collection Schedule</span>
                <span className="font-mono font-semibold text-accent">Daily Municipal Route</span>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
