import { useState, useEffect, useMemo } from 'react';
import { api, WasteReport } from '../lib/api';
import { BinState } from '../lib/constants';

export function useReports() {
  const [reports, setReports] = useState<WasteReport[]>([]);
  useEffect(()=>api.subscribe(setReports),[]);
  // Compute live stats for the 3D HUD & badges
  const stateCounts = useMemo(() => {
    const counts: Record<BinState, number> = {
      Reported: 0,
      Assigned: 0,
      'Proof uploaded': 0,
      Verified: 0,
    };
    reports.forEach((r) => {
      if (r.status!=='rejected' && counts[r.ui_state] !== undefined) {
        counts[r.ui_state]++;
      }
    });
    return counts;
  }, [reports]);

  return {
    reports,
    stateCounts,
    createReport: api.createReport.bind(api),
    scheduleCollection: api.scheduleCollection.bind(api),
    uploadProof: api.uploadProof.bind(api),
    verifyCollection: api.verifyCollection.bind(api),
    rejectProof: api.rejectProof.bind(api),
    deleteReport: api.deleteReport.bind(api),
  };
}
