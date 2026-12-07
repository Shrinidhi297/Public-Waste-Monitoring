import { Router } from 'express';
import { getWards, getWardById } from '../controllers/wards.js';

const router = Router();

router.get('/', getWards);
router.get('/:id', getWardById);

export default router;