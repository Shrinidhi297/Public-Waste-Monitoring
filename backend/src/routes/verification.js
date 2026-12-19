import { Router } from 'express';
import {
  getPendingVerifications,
  approveVerification,
  rejectVerification,
} from '../controllers/verification.js';

const router = Router();

router.get('/pending', getPendingVerifications);
router.patch('/:recordId/approve', approveVerification);
router.patch('/:recordId/reject', rejectVerification);

export default router;
