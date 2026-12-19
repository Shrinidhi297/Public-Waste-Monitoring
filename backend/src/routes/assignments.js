import { Router } from 'express';
import {
  createAssignment,
  getAssignments,
  getAssignmentById,
  startAssignment,
  completeAssignment,
} from '../controllers/assignments.js';

const router = Router();

router.post('/', createAssignment);
router.get('/', getAssignments);
router.get('/:id', getAssignmentById);
router.patch('/:id/start', startAssignment);
router.patch('/:id/complete', completeAssignment);

export default router;
