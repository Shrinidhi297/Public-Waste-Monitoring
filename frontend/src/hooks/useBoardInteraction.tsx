import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { BinState, InteractiveTarget, ORDERED_STATES, generateDeterministicCity } from '../lib/constants';
import { api, WasteReport } from '../lib/api';

interface BoardInteractionContextType {
  selectedTarget: InteractiveTarget | null;
  hoveredTarget: InteractiveTarget | null;
  screenCoords: { x: number; y: number } | null;
  pausedTrucks: Record<string, boolean>;
  binOverrides: Record<number, BinState>;
  isKeyboardListOpen: boolean;
  selectTarget: (target: InteractiveTarget | null) => void;
  setHoveredTarget: (target: InteractiveTarget | null) => void;
  setScreenCoords: (coords: { x: number; y: number } | null) => void;
  toggleTruckPause: (truckId: string) => void;
  advanceBinStage: (binId: number) => void;
  reportMissedBin: (binId: number) => void;
  verifyAllProofs: () => void;
  deletedBinIds: number[];
  deleteBin: (binId: number) => void;
  restoreAllBins: () => void;
  closeCard: () => void;
  setIsKeyboardListOpen: (open: boolean) => void;
  timeSec: number;
  getLiveBinState: (binId: number, forcedState?: BinState | null) => BinState;
  getLiveCounts: (forcedState?: BinState | null) => Record<BinState, number>;
  totalActiveBins: number;
}

const BoardInteractionContext = createContext<BoardInteractionContextType | undefined>(undefined);

export function BoardInteractionProvider({ children }: { children: React.ReactNode }) {
  const [selectedTarget, setSelectedTarget] = useState<InteractiveTarget | null>(null);
  const [hoveredTarget, setHoveredTarget] = useState<InteractiveTarget | null>(null);
  const [screenCoords, setScreenCoords] = useState<{ x: number; y: number } | null>(null);
  const [pausedTrucks, setPausedTrucks] = useState<Record<string, boolean>>({
    'TRK-01': false,
    'TRK-02': false,
  });
  const [binOverrides, setBinOverrides] = useState<Record<number, BinState>>({});
  const [isKeyboardListOpen, setIsKeyboardListOpen] = useState<boolean>(false);
  const [deletedBinIds, setDeletedBinIds] = useState<number[]>([]);
  const [realtimeReports, setRealtimeReports] = useState<WasteReport[]>([]);

  // Subscribe to real-time report updates
  useEffect(() => {
    const unsub = api.subscribe((reps) => {
      setRealtimeReports(reps);
    });
    return () => unsub();
  }, []);

  // Telemetry clock for real-time live bin cycles
  const [timeSec, setTimeSec] = useState<number>(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const timer = setInterval(() => {
      setTimeSec((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const { bins } = useMemo(() => generateDeterministicCity(), []);

  // Close with Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedTarget(null);
        setIsKeyboardListOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const selectTarget = (target: InteractiveTarget | null) => {
    setSelectedTarget(target);
  };

  const closeCard = () => {
    setSelectedTarget(null);
    setScreenCoords(null);
  };

  const toggleTruckPause = (truckId: string) => {
    setPausedTrucks((prev) => ({
      ...prev,
      [truckId]: !prev[truckId],
    }));
  };

  const advanceBinStage = (binId: number) => {
    setBinOverrides((prev) => {
      const current = prev[binId] || getLiveBinState(binId);
      const currentIndex = ORDERED_STATES.indexOf(current);
      const nextIndex = (currentIndex + 1) % ORDERED_STATES.length;
      return {
        ...prev,
        [binId]: ORDERED_STATES[nextIndex],
      };
    });
  };

  const reportMissedBin = (binId: number) => {
    setBinOverrides((prev) => ({
      ...prev,
      [binId]: 'Reported',
    }));
  };

  const verifyAllProofs = () => {
    setBinOverrides((prev) => {
      const updated = { ...prev };
      for (let i = 1; i <= 12; i++) {
        if (updated[i] === 'Proof uploaded' || (!updated[i] && i === 3)) {
          updated[i] = 'Verified';
        }
      }
      return updated;
    });
  };

  const deleteBin = (binId: number) => {
    setDeletedBinIds((prev) => (prev.includes(binId) ? prev : [...prev, binId]));
    if (selectedTarget?.type === 'bin' && selectedTarget.id === binId) {
      closeCard();
    }
  };

  const restoreAllBins = () => {
    setDeletedBinIds([]);
  };

  const getLiveBinState = (binId: number, forcedState: BinState | null = null): BinState => {
    if (binOverrides[binId]) {
      return binOverrides[binId];
    }
    if (forcedState) {
      return forcedState;
    }
    if (selectedTarget?.type === 'bin' && selectedTarget.id === binId) {
      return binOverrides[binId] || bins.find((b) => b.id === binId)?.initialState || 'Reported';
    }
    // If real reports are present, bind bin state to real-time report status
    if (realtimeReports.length > 0) {
      const report =
        realtimeReports.find((r) => r.bin_id === `bin-${binId}` || r.bin_id === `BIN-${binId}`) ||
        realtimeReports[(binId - 1) % realtimeReports.length];
      if (report?.ui_state) {
        return report.ui_state;
      }
    }
    // Natural progression cycle every ~3.6s with deterministic offset per bin
    const cycleIndex = Math.floor((timeSec * 0.28 + binId * 0.4) % ORDERED_STATES.length);
    return ORDERED_STATES[cycleIndex];
  };

  const getLiveCounts = (forcedState: BinState | null = null): Record<BinState, number> => {
    const counts: Record<BinState, number> = {
      Reported: 0,
      Assigned: 0,
      'Proof uploaded': 0,
      Verified: 0,
    };

    if (realtimeReports.length > 0 && !forcedState) {
      realtimeReports.forEach((r) => {
        if (counts[r.ui_state] !== undefined) {
          counts[r.ui_state]++;
        }
      });
      return counts;
    }

    bins.forEach((b) => {
      if (deletedBinIds.includes(b.id)) return;
      const state = getLiveBinState(b.id, forcedState);
      counts[state]++;
    });

    return counts;
  };

  const totalActiveBins = Math.max(0, bins.length - deletedBinIds.length);

  return (
    <BoardInteractionContext.Provider
      value={{
        selectedTarget,
        hoveredTarget,
        screenCoords,
        pausedTrucks,
        binOverrides,
        isKeyboardListOpen,
        selectTarget,
        setHoveredTarget,
        setScreenCoords,
        toggleTruckPause,
        advanceBinStage,
        reportMissedBin,
        verifyAllProofs,
        deletedBinIds,
        deleteBin,
        restoreAllBins,
        closeCard,
        setIsKeyboardListOpen,
        timeSec,
        getLiveBinState,
        getLiveCounts,
        totalActiveBins,
      }}
    >
      {children}
    </BoardInteractionContext.Provider>
  );
}

export function useBoardInteraction() {
  const context = useContext(BoardInteractionContext);
  if (!context) throw new Error('useBoardInteraction must be used within BoardInteractionProvider');
  return context;
}
