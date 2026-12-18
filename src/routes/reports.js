import {requireAuth,requireRole} from '../middlewares/auth.js';
import { Router } from 'express';
import {
  createReport,
  getReports,
  getReportById,
  updateReportStatus,
  getCurrentProfile,
  syncProfile,
  getReportHistory,
  updateProfile,
  exportReportsCsv,
  checkDuplicateReport,
  getEscalatedReports,
  submitReportFeedback,
  reopenReport,
} from '../controllers/reports.js';

const router = Router();

router.post('/sync-profile',syncProfile);
router.use(requireAuth);
router.get('/me', getCurrentProfile);
router.patch('/me', updateProfile);

router.get('/export/csv', exportReportsCsv);
router.post('/check-duplicate', checkDuplicateReport);
router.get('/escalations', getEscalatedReports);
router.post('/', createReport);
router.get('/', getReports);
router.get('/:id', getReportById);
router.get('/:id/history', getReportHistory);
router.patch('/:id/status',requireRole('admin'),updateReportStatus);
router.post('/:id/feedback', submitReportFeedback);
router.post('/:id/reopen', reopenReport);

export default router;
