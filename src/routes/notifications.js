import { Router } from 'express';
import {
  getNotifications,
  markAsRead,
  markAllAsRead,
  streamNotifications,
} from '../controllers/notifications.js';

const router = Router();

router.get('/stream', streamNotifications);
router.get('/', getNotifications);
router.patch('/read-all', markAllAsRead);
router.patch('/:id/read', markAsRead);

export default router;
