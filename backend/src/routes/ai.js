import { Router } from 'express';
import { classifyWasteImage } from '../controllers/ai.js';

const router = Router();

router.post('/classify-waste', classifyWasteImage);

export default router;
