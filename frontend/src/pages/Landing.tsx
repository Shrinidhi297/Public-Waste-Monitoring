import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLenis } from 'lenis/react';
import { BinState, REPORT_STATES } from '../lib/constants';
import { StateChip } from '../components/StateChip';
import { InteractiveHoverButton } from '@/components/ui/interactive-hover-button';
import {
  MapPin,
  Camera,
  CheckCircle2,
  ShieldCheck,
  Truck,
  User,
  Server,
  Database,
  KeyRound,
  CheckSquare,
  ArrowRight,
  Sparkles,
} from 'lucide-react';

interface LandingProps {
  onStageChange: (stage: BinState | null) => void;
}

export function Landing({ onStageChange }: LandingProps) {
  const navigate = useNavigate();
  const lenis = useLenis();
  const [activeStage, setActiveStage] = useState<BinState>('Reported');

  const handleNavigate = (path: string) => {
    navigate(path);
  };

  const handleStageSelect = (stage: BinState) => {
    setActiveStage(stage);
    onStageChange(stage);
  };

  const stages: {
    state: BinState;
    title: string;
    description: string;
    ruleDetail: string;
    icon: any;
  }[] = [
    {
      state: 'Reported',
      title: 'Resident reports',
      description: 'Flags an unserviced bin with its location.',
      ruleDetail: 'Initiates immutable audit record with timestamp and ward assignment.',
      icon: MapPin,
    },
    {
      state: 'Assigned',
      title: 'Dispatched for collection',
      description: 'Collection stop scheduled in the ward.',
      ruleDetail: 'Ward allocation schedules collection vehicles to service reported dustbins.',
      icon: Truck,
    },
    {
      state: 'Proof uploaded',
      title: 'Collection proof uploaded',
      description: 'Photo of the emptied bin, no photo means no completion.',
      ruleDetail: 'Task cannot advance past Assigned without mandatory timestamped photographic evidence.',
      icon: Camera,
    },
    {
      state: 'Verified',
      title: 'Admin verifies & resolves',
      description: 'Compares the photo with the report, nothing is counted unchecked.',
      ruleDetail: 'A pickup only formally counts as collected after explicit administrative verification.',
      icon: CheckCircle2,
    },
  ];

  return (
    <div className="relative z-10 min-h-screen min-h-[100dvh] pt-20 xs:pt-24 sm:pt-28 pb-32 sm:pb-36 px-4 sm:px-8 lg:px-14 3xl:px-20 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pointer-events-none">
      {/* Left Column: 38rem wide text column with macro spatial rhythm */}
      <div className="w-full max-w-[38rem] 3xl:max-w-[44rem] space-y-12 sm:space-y-16">
        {/* HERO SECTION */}
        <section className="space-y-6 sm:space-y-7">
          {/* Eyebrow badge */}
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/[0.04] border border-white/[0.1] text-[10px] uppercase tracking-eyebrow font-semibold text-accent pointer-events-auto shadow-[inset_0_1px_1px_rgba(255,255,255,0.12)]">
            <span className="w-1.5 h-1.5 rounded-full bg-accent motion-safe:animate-pulse" aria-hidden="true" />
            <span>Civic Audit Infrastructure • Ward 1</span>
          </div>

          {/* Interactive Hint Pill with Pulsing Dot */}
          <div className="block">
            <div className="inline-flex items-center gap-2.5 px-3.5 sm:px-4 py-2 rounded-full glass-panel text-[11px] sm:text-xs font-medium text-ink pointer-events-auto border border-white/[0.1] shadow-lg max-w-full">
              <span className="w-2 h-2 rounded-full bg-accent motion-safe:animate-ping shrink-0" aria-hidden="true" />
              <span>Tap a bin, truck or the depot on the board</span>
            </div>
          </div>

          {/* Hero Headline */}
          <h1 className="hero-headline-rise font-headline font-bold text-[1.75rem] xs:text-3xl sm:text-4xl lg:text-5xl 3xl:text-[3.25rem] text-ink tracking-headline leading-[1.12] pointer-events-auto">
            Every bin picked up.{' '}
            <span className="text-accent underline decoration-accent/30 decoration-wavy decoration-2 underline-offset-8">
              Every pickup proven.
            </span>
          </h1>

          {/* Lead Copy */}
          <p className="text-base sm:text-lg text-muted leading-relaxed pointer-events-auto font-normal">
            A resident's report, collection proof photo, and admin certification sit in one unbroken record. A collection only counts once verified.
          </p>

          {/* Action Buttons: fully round with Button-in-Button architecture */}
          <div className="flex flex-wrap items-center gap-3.5 pt-2 pointer-events-auto">
            <InteractiveHoverButton
              text="See how a pickup is verified"
              className="w-auto px-7 py-3 text-xs font-bold shadow-lg border-line text-ink"
              onClick={() => {
                if (lenis) {
                  lenis.scrollTo('#stages', {
                    offset: -32,
                    duration: 1.4,
                    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
                  });
                } else {
                  document.getElementById('stages')?.scrollIntoView({ behavior: 'smooth' });
                }
              }}
            />

            {/* Button-in-Button Trailing Icon Architecture */}
            <button
              type="button"
              onClick={() => {
                if (lenis) {
                  lenis.scrollTo('#roles-and-wards', {
                    offset: -32,
                    duration: 1.4,
                    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
                  });
                } else {
                  document.getElementById('roles-and-wards')?.scrollIntoView({ behavior: 'smooth' });
                }
              }}
              className="group flex items-center gap-3 py-2 pl-5 pr-2.5 rounded-full glass-panel hover:border-accent text-ink font-semibold text-xs transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.98] shadow-md border border-white/[0.08] cursor-pointer"
            >
              <span>Roles and wards</span>
              <div className="w-7 h-7 rounded-full bg-white/[0.08] flex items-center justify-center text-ink transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:bg-accent group-hover:text-[#06140f]">
                <ArrowRight className="w-3.5 h-3.5" />
              </div>
            </button>
          </div>
        </section>

        {/* SECTION: ONE BIN, FOUR STAGES (DOUBLE-BEZEL ARCHITECTURE) */}
        <section id="stages" className="space-y-5 pt-4">
          <div className="space-y-1.5 pointer-events-auto">
            <span className="text-[10px] uppercase tracking-eyebrow font-bold text-accent">
              Chain of Custody
            </span>
            <h2 className="font-headline font-bold text-xl sm:text-2xl text-ink tracking-headline">
              One bin, four stages
            </h2>
            <p className="text-xs text-muted leading-relaxed">
              Select or center any stage below to inspect the verification rule and observe all 3D bins synchronize on the board.
            </p>
          </div>

          <div className="space-y-3 pointer-events-auto">
            {stages.map((st) => {
              const isSelected = activeStage === st.state;
              const cfg = REPORT_STATES[st.state];
              const Icon = st.icon;

              return (
                <div
                  key={st.state}
                  onClick={() => handleStageSelect(st.state)}
                  onMouseEnter={() => handleStageSelect(st.state)}
                  className={`rounded-[1.75rem] p-1.5 border transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] cursor-pointer ${
                    isSelected
                      ? 'bg-white/[0.07] border-accent shadow-xl scale-[1.01]'
                      : 'bg-white/[0.025] border-white/[0.08] hover:border-accent/40'
                  }`}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') handleStageSelect(st.state);
                  }}
                  aria-pressed={isSelected}
                >
                  <div className={`p-4 rounded-[calc(1.75rem-0.375rem)] transition-all duration-300 ${
                    isSelected ? 'bg-glass shadow-[inset_0_1px_1px_rgba(255,255,255,0.15)]' : 'bg-transparent'
                  }`}>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2.5">
                        <div
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-ink shadow-sm"
                          style={{ backgroundColor: cfg.color }}
                          aria-hidden="true"
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </div>
                        <h3 className="font-headline font-bold text-sm text-ink">
                          {st.title}
                        </h3>
                      </div>
                      <StateChip state={st.state} size="sm" />
                    </div>
                    <p className="text-xs text-muted leading-relaxed">
                      {st.description}
                    </p>
                    {isSelected && (
                      <p className="text-[11px] text-accent mt-2 pt-2 border-t border-line/60 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{st.ruleDetail}</span>
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* SECTION: ROLES & WARDS (ASYMMETRICAL BENTO + DOUBLE BEZEL) */}
        <section id="roles-and-wards" className="space-y-5 pt-4">
          <div className="space-y-1.5 pointer-events-auto">
            <span className="text-[10px] uppercase tracking-eyebrow font-bold text-accent">
              Spatial Boundaries
            </span>
            <h2 className="font-headline font-bold text-xl sm:text-2xl text-ink tracking-headline">
              Each person sees their own ward
            </h2>
            <p className="text-xs text-muted leading-relaxed">
              Spatial isolation prevents cross-ward leakage, dispatches remain accountable to the assigned municipal sector.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pointer-events-auto">
            {/* Bento Card 1: Citizens */}
            <div
              onClick={() => handleNavigate('/report')}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleNavigate('/report'); }}
              className="rounded-[1.75rem] p-1.5 bg-white/[0.03] border border-white/[0.08] hover:border-accent/60 transition-all duration-300 shadow-lg group cursor-pointer hover:scale-[1.02] active:scale-[0.98]"
            >
              <div className="p-4 rounded-[calc(1.75rem-0.375rem)] bg-glass/60 group-hover:bg-glass/90 h-full flex flex-col justify-between space-y-3">
                <div className="space-y-2">
                  <div className="w-8 h-8 rounded-full bg-accent/20 border border-accent/40 flex items-center justify-center text-accent group-hover:bg-accent group-hover:text-bg transition-colors">
                    <User className="w-4 h-4" />
                  </div>
                  <h3 className="font-headline font-bold text-sm text-ink flex items-center justify-between">
                    <span>Citizens</span>
                    <ArrowRight className="w-3.5 h-3.5 text-accent opacity-0 group-hover:opacity-100 transition-opacity transform group-hover:translate-x-1" />
                  </h3>
                  <p className="text-xs text-muted leading-relaxed">
                    Submit waste reports with GPS coordinates and photos. Track personal tickets in real time.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 text-[10px] font-mono font-bold text-accent uppercase tracking-wider group-hover:underline">
                  <span>Open Portal</span>
                  <span className="transition-transform duration-200 group-hover:translate-x-1">→</span>
                </div>
              </div>
            </div>

            {/* Bento Card 2: Admin Operations & Collections */}
            <div
              onClick={() => handleNavigate('/admin')}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleNavigate('/admin'); }}
              className="rounded-[1.75rem] p-1.5 bg-white/[0.03] border border-white/[0.08] hover:border-state-assigned/60 transition-all duration-300 shadow-lg group cursor-pointer hover:scale-[1.02] active:scale-[0.98]"
            >
              <div className="p-4 rounded-[calc(1.75rem-0.375rem)] bg-glass/60 group-hover:bg-glass/90 h-full flex flex-col justify-between space-y-3">
                <div className="space-y-2">
                  <div className="w-8 h-8 rounded-full bg-state-assigned/20 border border-state-assigned/40 flex items-center justify-center text-state-assigned group-hover:bg-state-assigned group-hover:text-[#06140f] transition-colors">
                    <Truck className="w-4 h-4" />
                  </div>
                  <h3 className="font-headline font-bold text-sm text-ink flex items-center justify-between">
                    <span>Admin Operations</span>
                    <ArrowRight className="w-3.5 h-3.5 text-state-assigned opacity-0 group-hover:opacity-100 transition-opacity transform group-hover:translate-x-1" />
                  </h3>
                  <p className="text-xs text-muted leading-relaxed">
                    Execute collection routes, submit proof photos, and govern municipal fleets across all sectors.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 text-[10px] font-mono font-bold text-state-assigned uppercase tracking-wider group-hover:underline">
                  <span>Collections Desk</span>
                  <span className="transition-transform duration-200 group-hover:translate-x-1">→</span>
                </div>
              </div>
            </div>

            {/* Bento Card 3: Verification & Audit */}
            <div
              onClick={() => handleNavigate('/admin')}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleNavigate('/admin'); }}
              className="rounded-[1.75rem] p-1.5 bg-white/[0.03] border border-white/[0.08] hover:border-state-verified/60 transition-all duration-300 shadow-lg group cursor-pointer hover:scale-[1.02] active:scale-[0.98]"
            >
              <div className="p-4 rounded-[calc(1.75rem-0.375rem)] bg-glass/60 group-hover:bg-glass/90 h-full flex flex-col justify-between space-y-3">
                <div className="space-y-2">
                  <div className="w-8 h-8 rounded-full bg-state-verified/20 border border-state-verified/40 flex items-center justify-center text-state-verified group-hover:bg-state-verified group-hover:text-[#06140f] transition-colors">
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                  <h3 className="font-headline font-bold text-sm text-ink flex items-center justify-between">
                    <span>Verification & Audit</span>
                    <ArrowRight className="w-3.5 h-3.5 text-state-verified opacity-0 group-hover:opacity-100 transition-opacity transform group-hover:translate-x-1" />
                  </h3>
                  <p className="text-xs text-muted leading-relaxed">
                    Audit proof photos against citizen reports. Approve completions or reject with mandatory justification.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 text-[10px] font-mono font-bold text-state-verified uppercase tracking-wider group-hover:underline">
                  <span>Audit Ledger</span>
                  <span className="transition-transform duration-200 group-hover:translate-x-1">→</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION: BUILT SO IT CAN BE AUDITED (DOUBLE BEZEL) */}
        <section className="space-y-5 pt-4">
          <div className="space-y-1.5 pointer-events-auto">
            <span className="text-[10px] uppercase tracking-eyebrow font-bold text-accent">
              Engineering Architecture
            </span>
            <h2 className="font-headline font-bold text-xl sm:text-2xl text-ink tracking-headline">
              Built so it can be audited
            </h2>
            <p className="text-xs text-muted leading-relaxed">
              Every transition is cryptographically verifiable, backed by dual gateways and transactional isolation.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pointer-events-auto">
            <div className="rounded-[1.5rem] p-1 bg-white/[0.03] border border-white/[0.08] shadow-md">
              <div className="p-3.5 rounded-[calc(1.5rem-0.25rem)] bg-glass/50 space-y-1.5">
                <div className="flex items-center gap-2 text-ink font-bold">
                  <Server className="w-4 h-4 text-accent" />
                  <span>Two gateways</span>
                </div>
                <p className="text-muted leading-relaxed text-[11px]">
                  Supabase Edge Functions on Deno paired with an Express 5 REST API for resilient failover.
                </p>
              </div>
            </div>

            <div className="rounded-[1.5rem] p-1 bg-white/[0.03] border border-white/[0.08] shadow-md">
              <div className="p-3.5 rounded-[calc(1.5rem-0.25rem)] bg-glass/50 space-y-1.5">
                <div className="flex items-center gap-2 text-ink font-bold">
                  <KeyRound className="w-4 h-4 text-accent" />
                  <span>Verified identity</span>
                </div>
                <p className="text-muted leading-relaxed text-[11px]">
                  Clerk JWT Bearer authentication decoupled from PostgreSQL authorization roles and active state.
                </p>
              </div>
            </div>

            <div className="rounded-[1.5rem] p-1 bg-white/[0.03] border border-white/[0.08] shadow-md">
              <div className="p-3.5 rounded-[calc(1.5rem-0.25rem)] bg-glass/50 space-y-1.5">
                <div className="flex items-center gap-2 text-ink font-bold">
                  <Database className="w-4 h-4 text-accent" />
                  <span>Fixed workflow</span>
                </div>
                <p className="text-muted leading-relaxed text-[11px]">
                  Check constraints in PostgreSQL guarantee reports and collections cannot skip proof steps.
                </p>
              </div>
            </div>

            <div className="rounded-[1.5rem] p-1 bg-white/[0.03] border border-white/[0.08] shadow-md">
              <div className="p-3.5 rounded-[calc(1.5rem-0.25rem)] bg-glass/50 space-y-1.5">
                <div className="flex items-center gap-2 text-ink font-bold">
                  <CheckSquare className="w-4 h-4 text-accent" />
                  <span>Native test suite</span>
                </div>
                <p className="text-muted leading-relaxed text-[11px]">
                  Over 400 test cases run natively on Node:test, ensuring compliance and strict deterministic output.
                </p>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
