import { Router } from 'express';
import { optimizeRoute } from '../controllers/routing.js';

const router = Router();

router.post('/optimize', optimizeRoute);

export default router;
