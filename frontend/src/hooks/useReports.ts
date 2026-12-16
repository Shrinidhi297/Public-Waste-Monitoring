import { useState, useEffect, useMemo } from 'react';
import { api, WasteReport, WasteCategory } from '../lib/api';
import { BinState } from '../lib/constants';

export function useReports() {
  const [reports, setReports] = useState<WasteReport[]>([]);
  const [categories, setCategories] = useState<WasteCategory[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Initial fetch of categories
    api.getCategories().then((c) => {
      setCategories(c);
      setLoading(false);
    });

    // Realtime subscription
    const unsubscribe = api.subscribe((updated) => {
      setReports(updated);
    });

    return () => {
      unsubscribe();
    };
  }, []);

  // Compute live stats for the 3D HUD & badges
  const stateCounts = useMemo(() => {
    const counts: Record<BinState, number> = {
      Reported: 0,
      Assigned: 0,
      'Proof uploaded': 0,
      Verified: 0,
    };
    reports.forEach((r) => {
      if (counts[r.ui_state] !== undefined) {
        counts[r.ui_state]++;
      }
    });
    return counts;
  }, [reports]);

  return {
    reports,
    categories,
    loading,
    stateCounts,
    createReport: api.createReport.bind(api),
    assignToDriver: api.assignToDriver.bind(api),
    scheduleCollection: api.scheduleCollection.bind(api),
    uploadProof: api.uploadProof.bind(api),
    verifyCollection: api.verifyCollection.bind(api),
    rejectProof: api.rejectProof.bind(api),
    deleteReport: api.deleteReport.bind(api),
    resetDemoData: api.resetDemoData.bind(api),
  };
}
