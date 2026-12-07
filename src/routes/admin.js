import { Router } from 'express';
import {
  listSupervisorWards,
  assignSupervisorWard,
  removeSupervisorWard,
  getWorkers,
  listUsers,
  updateUserRole,
  updateUserStatus,
  createWard,
  updateWard,
  createCategory,
  updateCategory,
  getSupervisorAuditHistory,
} from '../controllers/admin.js';

const router = Router();

router.get('/workers', getWorkers);
router.get('/users', listUsers);
router.patch('/users/:id/role', updateUserRole);
router.patch('/users/:id/status', updateUserStatus);
router.post('/wards', createWard);
router.patch('/wards/:id', updateWard);
router.post('/categories', createCategory);
router.patch('/categories/:id', updateCategory);
router.get('/audit/supervisors', getSupervisorAuditHistory);
router.get('/supervisors/:supervisorId/wards', listSupervisorWards);
router.post('/supervisors/:supervisorId/wards', assignSupervisorWard);
router.post('/supervisors/:supervisorId/wards/:wardId', assignSupervisorWard);
router.delete('/supervisors/:supervisorId/wards/:wardId', removeSupervisorWard);
router.delete('/supervisors/:supervisorId/wards', removeSupervisorWard);

export default router;
