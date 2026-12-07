import { useState, useEffect, useMemo } from 'react';
import { api, WasteReport, Ward, WasteCategory } from '../lib/api';
import { BinState } from '../lib/constants';

export function useReports() {
  const [reports, setReports] = useState<WasteReport[]>([]);
  const [wards, setWards] = useState<Ward[]>([]);
  const [categories, setCategories] = useState<WasteCategory[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Initial fetch of wards and categories
    Promise.all([api.getWards(), api.getCategories()]).then(([w, c]) => {
      setWards(w);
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
    wards,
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
