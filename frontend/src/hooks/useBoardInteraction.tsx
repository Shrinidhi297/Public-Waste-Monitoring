import { binStates } from '../lib/workflow';
import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { BinState, InteractiveTarget, generateDeterministicCity } from '../lib/constants';
import { api, WasteReport } from '../lib/api';

interface BoardInteractionContextType {
  selectedTarget: InteractiveTarget | null;
  hoveredTarget: InteractiveTarget | null;
  screenCoords: { x: number; y: number } | null;
  pausedTrucks: Record<string, boolean>;
  isKeyboardListOpen: boolean;
  selectTarget: (target: InteractiveTarget | null) => void;
  setHoveredTarget: (target: InteractiveTarget | null) => void;
  setScreenCoords: (coords: { x: number; y: number } | null) => void;
  toggleTruckPause: (truckId: string) => void;
  deletedBinIds: number[];
  deleteBin: (binId: number) => void;
  restoreAllBins: () => void;
  closeCard: () => void;
  setIsKeyboardListOpen: (open: boolean) => void;

  getLiveBinState: (binId: number, forcedState?: BinState | null) => BinState | null;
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
  const [isKeyboardListOpen, setIsKeyboardListOpen] = useState<boolean>(false);
  const [deletedBinIds, setDeletedBinIds] = useState<number[]>([]);
  const [realtimeReports, setRealtimeReports] = useState<WasteReport[]>([]);

  // Subscribe to real-time report updates
  useEffect(() => {
    const unsub = api.subscribe((reps) => {
      setRealtimeReports(reps.filter((r) => r.status !== 'rejected'));
    });
    return () => unsub();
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

  const deleteBin = (binId: number) => {
    setDeletedBinIds((prev) => (prev.includes(binId) ? prev : [...prev, binId]));
    if (selectedTarget?.type === 'bin' && selectedTarget.id === binId) {
      closeCard();
    }
  };

  const restoreAllBins = () => {
    setDeletedBinIds([]);
  };

  const states = useMemo(() => binStates(realtimeReports), [realtimeReports]);
  const getLiveBinState = (binId: number, forcedState: BinState | null = null) =>
    forcedState ?? states.get(binId) ?? null;
  const getLiveCounts = (forcedState: BinState | null = null): Record<BinState, number> => {
    const counts: Record<BinState, number> = {
      Reported: 0,
      Assigned: 0,
      'Proof uploaded': 0,
      Verified: 0,
    };

    if (!forcedState) {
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
      if (state) counts[state]++;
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
        isKeyboardListOpen,
        selectTarget,
        setHoveredTarget,
        setScreenCoords,
        toggleTruckPause,
        deletedBinIds,
        deleteBin,
        restoreAllBins,
        closeCard,
        setIsKeyboardListOpen,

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
