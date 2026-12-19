import {query as securityQuery} from '../config/database.js';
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

router.get('/audit/security',async(req,res)=>{
 const {rows}=await securityQuery('SELECT request_id,actor_id,event_type,resource_id,http_status,created_at FROM security_audit_events ORDER BY created_at DESC LIMIT 100');
 res.json({data:rows});
});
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
