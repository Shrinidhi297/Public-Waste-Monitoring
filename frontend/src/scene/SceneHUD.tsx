import { useEffect, useState, useRef, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { BinState, REPORT_STATES } from '../lib/constants';
import { AlertCircle, Truck, Camera, CheckCircle2 } from 'lucide-react';
import { useAuthRole } from '../hooks/useAuthRole';
import { useReports } from '../hooks/useReports';
import { useBoardInteraction } from '../hooks/useBoardInteraction';

interface SceneHUDProps {
  counts?: Record<BinState, number>;
  activeForcedState?: BinState | null;
  totalActiveBins?: number;
}

export function SceneHUD({ counts: fallbackCounts, activeForcedState = null, totalActiveBins }: SceneHUDProps) {
  const location = useLocation();
  const { role } = useAuthRole();
  const { reports } = useReports();
  const { selectedTarget } = useBoardInteraction();

  // All reports are monitored uniformly across the unified municipal system
  const roleFilteredReports = useMemo(() => reports.filter(r=>r.status!=='rejected'), [reports]);

  // Compute live state counts from the real-time reports
  const realtimeCounts = useMemo<Record<BinState, number>>(() => {
    const counts: Record<BinState, number> = {
      Reported: 0,
      Assigned: 0,
      'Proof uploaded': 0,
      Verified: 0,
    };

    if (roleFilteredReports.length > 0) {
      roleFilteredReports.forEach((r) => {
        if (counts[r.ui_state] !== undefined) {
          counts[r.ui_state]++;
        }
      });
      return counts;
    }

    // Fallback if reports not yet populated
    return counts;
  }, [roleFilteredReports, fallbackCounts]);

  const activeCount = roleFilteredReports.length;

  // Track previous counts to flash/pulse real-time telemetry changes
  const prevCountsRef = useRef<Record<BinState, number>>(realtimeCounts);
  const [pulseState, setPulseState] = useState<BinState | null>(null);

  useEffect(() => {
    const states: BinState[] = ['Reported', 'Assigned', 'Proof uploaded', 'Verified'];
    for (const s of states) {
      if (realtimeCounts[s] !== prevCountsRef.current[s]) {
        setPulseState(s);
        const timer = setTimeout(() => setPulseState(null), 800);
        prevCountsRef.current = { ...realtimeCounts };
        return () => clearTimeout(timer);
      }
    }
    prevCountsRef.current = { ...realtimeCounts };
  }, [realtimeCounts]);

  // Only render floating 3D HUD on the overview landing page (checked after all hooks)
  if (location.pathname !== '/') {
    return null;
  }

  const items: { state: BinState; label: string; icon: any }[] = [
    { state: 'Reported', label: 'Reported', icon: AlertCircle },
    { state: 'Assigned', label: 'Assigned', icon: Truck },
    { state: 'Proof uploaded', label: 'Proof uploaded', icon: Camera },
    { state: 'Verified', label: 'Verified', icon: CheckCircle2 },
  ];

  return (
    <>
      {/* Screen-reader live summary for status telemetry changes */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {`${role === 'admin' ? 'Municipal Live' : 'My reports'}: ${realtimeCounts.Reported} Reported, ${realtimeCounts.Assigned} Assigned, ${realtimeCounts['Proof uploaded']} Proof uploaded, ${realtimeCounts.Verified} Verified.`}
      </div>

      {/* Compact Mobile Telemetry Bar (iPhone / Android) — hides when bottom sheet is open */}
      {!selectedTarget && (
        <aside
          aria-label="Real-time municipal bin status telemetry"
          className="flex md:hidden fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-3 right-3 z-20 justify-center pointer-events-none"
        >
          <div className="pointer-events-auto max-w-full rounded-full p-1 bg-white/[0.04] border border-white/[0.09] shadow-[0_12px_36px_rgba(0,0,0,0.45)] ring-1 ring-white/[0.06] backdrop-blur-xl">
            <div className="glass-panel rounded-full px-3 py-1.5 flex items-center gap-2 text-[11px] border-0 overflow-x-auto">
              <div className="flex items-center gap-1.5 pr-2 border-r border-line/80 shrink-0">
                <span className="w-2 h-2 rounded-full bg-accent motion-safe:animate-pulse" aria-hidden="true" />
                <span className="font-headline font-bold text-ink text-[10px] whitespace-nowrap">
                  {role === 'admin' ? 'Live' : 'My reports'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {items.map(({ state, label, icon: Icon }) => {
                  const cfg = REPORT_STATES[state];
                  const count = realtimeCounts[state] ?? 0;
                  const isHighlighted = activeForcedState === state;
                  const isPulsing = pulseState === state;

                  return (
                    <div
                      key={state}
                      title={`${label}: ${count}`}
                      className={`flex items-center gap-1 py-0.5 px-1.5 rounded-full transition-all ${
                        isHighlighted
                          ? 'bg-glass font-bold ring-1 ring-accent/60'
                          : isPulsing
                          ? 'bg-accent/20 ring-1 ring-accent'
                          : ''
                      }`}
                    >
                      <Icon className="w-3 h-3" style={{ color: cfg.color }} />
                      <span className="font-mono font-bold text-[11px] text-ink">{count}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </aside>
      )}

      {/* Tablet / Desktop / TV Telemetry HUD */}
      <aside
        aria-label="Real-time municipal bin status telemetry"
        className="hidden md:flex fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-[max(1.25rem,env(safe-area-inset-right))] z-20 pointer-events-auto"
      >
        {/* High-End Double-Bezel Architecture */}
        <div className="rounded-full p-1 bg-white/[0.04] border border-white/[0.09] shadow-[0_20px_50px_rgba(0,0,0,0.55)] ring-1 ring-white/[0.06] backdrop-blur-xl">
          <div className="glass-panel rounded-full px-3.5 py-1.5 flex items-center gap-3 text-xs border-0">
            {/* Real-time Live Telemetry Header */}
            <div className="flex items-center gap-2 pr-3 border-r border-line/80 font-headline font-bold text-ink">
              <div className="relative flex items-center justify-center w-2.5 h-2.5" aria-hidden="true">
                <span className="w-2.5 h-2.5 rounded-full bg-accent motion-safe:animate-ping absolute opacity-70" />
                <span className="w-2 h-2 rounded-full bg-accent relative" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="tracking-tight text-ink font-extrabold whitespace-nowrap">
                  {role === 'admin' ? 'Municipal Live' : 'My reports'}
                </span>
                <span
                  className={`text-[9px] px-1.5 py-0.5 rounded-full border font-mono font-bold uppercase tracking-wider ${
                    role === 'admin'
                      ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                      : 'bg-accent/15 text-accent border-accent/30'
                  }`}
                >
                  {role}
                </span>
                <span className="text-[10px] text-muted font-mono font-medium hidden lg:inline">
                  ({activeCount} reports)
                </span>
              </div>
            </div>

            {/* Real-time State Telemetry Pills */}
            <div className="flex items-center gap-1.5 sm:gap-2">
              {items.map(({ state, label, icon: Icon }) => {
                const cfg = REPORT_STATES[state];
                const count = realtimeCounts[state] ?? 0;
                const isHighlighted = activeForcedState === state;
                const isPulsing = pulseState === state;

                return (
                  <div
                    key={state}
                    title={`Live real-time ${role} telemetry: ${count} in ${label}`}
                    className={`flex items-center gap-1.5 py-1 px-2.5 rounded-full transition-all duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                      isHighlighted
                        ? 'bg-glass font-bold shadow-md ring-1 ring-accent/60 scale-[1.04]'
                        : isPulsing
                        ? 'bg-accent/20 scale-[1.08] shadow-[0_0_12px_rgba(20,184,138,0.35)] ring-1 ring-accent'
                        : 'hover:bg-glass/60'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full flex-shrink-0 transition-transform duration-300 ${
                        isPulsing ? 'scale-150 animate-pulse' : 'scale-100'
                      }`}
                      style={{ backgroundColor: cfg.color }}
                    />
                    <Icon className="w-3.5 h-3.5" style={{ color: cfg.color }} />
                    <span className="text-muted hidden xl:inline text-[11px] font-medium">{label}</span>
                    <span
                      key={`${state}-${count}`}
                      className={`font-mono font-bold text-xs ml-0.5 transition-all duration-300 ${
                        isPulsing ? 'text-accent scale-110 font-extrabold' : 'text-ink'
                      }`}
                    >
                      {count}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
