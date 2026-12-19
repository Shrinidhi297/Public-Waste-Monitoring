import { Router } from 'express';
import {
  getDriverDashboard,
  getDriverAssignmentById,
} from '../controllers/driver.js';

const router = Router();

// GET /api/v1/driver/dashboard
router.get('/dashboard', getDriverDashboard);

// GET /api/v1/driver/assignments/:assignmentId
router.get('/assignments/:assignmentId', getDriverAssignmentById);

export default router;
