import { randomBytes } from 'node:crypto';

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_FOLDERS = new Set(['reports', 'evidence']);

/**
 * POST /api/v1/uploads/presigned-url
 * Generate a validated, isolated upload path and presigned storage metadata.
 * Enforces image-only MIME types, maximum 5MB size limit, and user folder isolation.
 */
export async function getPresignedUploadUrl(req, res, next) {
  try {
    const actor = req.user;
    if (!actor || !actor.id) {
      const err = new Error('Authentication required.');
      err.statusCode = 401;
      return next(err);
    }

    const { file_name, file_type, file_size, folder = 'reports' } = req.body || {};

    if (!file_name || typeof file_name !== 'string') {
      const err = new Error('file_name is required.');
      err.statusCode = 400;
      return next(err);
    }

    if (!file_type || !ALLOWED_MIME_TYPES.has(file_type.toLowerCase())) {
      const err = new Error(
        `Invalid file_type: "${file_type}". Only image/jpeg, image/png, and image/webp are allowed.`
      );
      err.statusCode = 400;
      return next(err);
    }

    const size = parseInt(file_size, 10);
    if (isNaN(size) || size <= 0 || size > MAX_FILE_SIZE_BYTES) {
      const err = new Error(
        `Invalid file_size. File size must be between 1 byte and 5MB (${MAX_FILE_SIZE_BYTES} bytes).`
      );
      err.statusCode = 400;
      return next(err);
    }

    if (!ALLOWED_FOLDERS.has(folder)) {
      const err = new Error('Invalid folder. Allowed values: "reports", "evidence".');
      err.statusCode = 400;
      return next(err);
    }

    if (folder === 'evidence' && !['driver', 'supervisor', 'admin'].includes(actor.role)) {
      const err = new Error('Forbidden. Only drivers, supervisors, and admins can upload collection evidence.');
      err.statusCode = 403;
      return next(err);
    }

    // Sanitize filename to prevent directory traversal or unsafe characters
    const sanitizedName = file_name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);
    const uniqueToken = randomBytes(8).toString('hex');
    const objectPath = `${folder}/${actor.id}/${Date.now()}_${uniqueToken}_${sanitizedName}`;
    const bucket = 'waste-media';

    const supabaseUrl = (process.env.SUPABASE_URL || 'https://supabase.local').replace(/\/+$/, '');
    const uploadUrl = `${supabaseUrl}/storage/v1/object/${bucket}/${objectPath}`;
    const publicUrl = `${supabaseUrl}/storage/v1/object/public/${bucket}/${objectPath}`;

    res.status(200).json({
      status: 'success',
      data: {
        bucket,
        path: objectPath,
        upload_url: uploadUrl,
        public_url: publicUrl,
        file_type: file_type.toLowerCase(),
        max_bytes: MAX_FILE_SIZE_BYTES,
      },
    });
  } catch (err) {
    next(err);
  }
}
