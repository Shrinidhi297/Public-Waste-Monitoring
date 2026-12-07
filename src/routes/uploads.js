import { Router } from 'express';
import { getPresignedUploadUrl } from '../controllers/uploads.js';

const router = Router();

router.post('/presigned-url', getPresignedUploadUrl);

export default router;
