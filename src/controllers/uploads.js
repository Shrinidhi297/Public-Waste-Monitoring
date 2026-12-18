import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { query } from '../config/database.js';

const MAX = 5 * 1024 * 1024;
const types = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const fail = (statusCode, message) => {
  throw Object.assign(new Error(message), { statusCode });
};

function config() {
  const {
    SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: key,
    SUPABASE_STORAGE_BUCKET: bucket = 'waste-photos',
  } = process.env;
  if (!key || !SUPABASE_URL || !/^[a-zA-Z0-9_-]+$/.test(bucket))
    fail(503, 'Photo storage is not configured.');
  return { base: new URL('/storage/v1', SUPABASE_URL).href, bucket, key };
}

async function storage(route, body) {
  const { key, base } = config();
  const response = await fetch(base + route, {
    headers: { Authorization: 'Bearer ' + key, apikey: key, 'Content-Type': 'application/json' },
    method: body ? 'POST' : 'GET',
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
    redirect: 'error',
  }).catch(() => fail(503, 'Photo storage unavailable.'));
  if (!response.ok)
    fail(response.status === 404 ? 422 : 503, 'Storage request failed. Check the photo and retry.');
  return response;
}

export async function getPresignedUploadUrl(req, res) {
  if (!req.user) fail(401, 'Authentication required.');
  const { file_name, file_type, file_size, folder = 'reports', assignment_id } = req.body || {};
  if (!Object.hasOwn(types, file_type)) fail(400, 'Invalid file_type. Choose a JPEG, PNG or WebP image.');
  if (!Number.isInteger(file_size) || file_size < 1 || file_size > MAX)
    fail(400, 'File size must be between 1 byte and 5 MB.');
  if (!file_name || !['reports', 'evidence'].includes(folder))
    fail(400, 'Choose a JPEG, PNG or WebP image up to 5 MB.');
  if (folder === 'evidence') {
    if (req.user.role !== 'admin') fail(403, 'Admin required.');
    const task = await query(
      "SELECT id FROM collection_assignments WHERE id::text=$1 AND status='in_progress'",
      [assignment_id],
    );
    if (!task.rows.length) fail(409, 'Start this collection before uploading proof.');
  }
  const { base, bucket } = config();
  const path = [
    folder,
    req.user.id,
    ...(folder === 'evidence' ? [assignment_id] : []),
    randomUUID() + '.' + types[file_type],
  ].join('/');
  const { url } = await (await storage('/object/upload/sign/' + bucket + '/' + path, {})).json();
  const token = new URL(url, base).searchParams.get('token');
  if (!token) fail(503, 'Storage did not sign the upload.');
  res.json({
    status: 'success',
    data: {
      path,
      bucket,
      upload_url: base + '/object/upload/sign/' + bucket + '/' + path + '?token=' + encodeURIComponent(token),
    },
  });
}

// Accept only server-scoped object keys, never caller-supplied remote URLs.
export async function verifyObject(path, actor, assignment) {
  const prefix = assignment ? 'evidence/' + actor + '/' + assignment + '/' : 'reports/' + actor + '/';
  if (
    typeof path !== 'string' ||
    !path.startsWith(prefix) ||
    !/^[a-f0-9-]{36}\.(jpg|png|webp)$/.test(path.slice(prefix.length))
  )
    fail(422, 'Upload a photo for this request first.');
  const response = await storage('/object/authenticated/' + config().bucket + '/' + path);
  const size = Number(response.headers.get('content-length'));
  if (size > MAX) {
    await response.body.cancel();
    fail(413, 'Image exceeds 5 MB.');
  }
  let total = 0,
    head = Buffer.alloc(0);
  const chunks = [];
  for await (const chunk of response.body) {
    total += chunk.length;
    chunks.push(chunk);
    if (total > MAX) fail(413, 'Image exceeds 5 MB.');
    if (head.length < 12) head = Buffer.concat([head, chunk.subarray(0, 12)]);
  }
  const ext = types[response.headers.get('content-type')?.split(';')[0]];
  const magic = head.toString('hex');
  if (
    !ext ||
    !path.endsWith('.' + ext) ||
    total < 12 ||
    !(ext === 'jpg'
      ? magic.startsWith('ffd8ff')
      : ext === 'png'
        ? magic.startsWith('89504e470d0a1a0a')
        : magic.startsWith('52494646') && head.toString('ascii', 8, 12) === 'WEBP')
  )
    fail(422, 'Invalid image format.');
  const bytes = Buffer.concat(chunks);
  try {
    const image = sharp(bytes, { limitInputPixels: 16000000, failOn: 'warning' });
    const info = await image.metadata();
    if (
      info.format !== (ext === 'jpg' ? 'jpeg' : ext) ||
      (info.pages || 1) !== 1 ||
      info.width > 8192 ||
      info.height > 8192
    )
      throw Error();
    await image.raw().toBuffer();
  } catch {
    fail(422, 'Invalid or oversized image.');
  }
  return createHash('sha256').update(bytes).digest('hex');
}

export async function signPhotos(rows) {
  const fields = ['photo_url', 'proof_photo_url'];
  const paths = [
    ...new Set(
      rows
        .flatMap((r) => fields.map((f) => r[f]))
        .filter((p) => /^(reports|evidence)\/[a-f0-9/-]+\.(jpg|png|webp)$/.test(p)),
    ),
  ];
  if (!paths.length) return;
  if (paths.length > 100) {
    for (let offset = 0; offset < rows.length; offset += 50)
      await signPhotos(rows.slice(offset, offset + 50));
    return;
  }
  const { base, bucket } = config();
  const signed = await (await storage('/object/sign/' + bucket, { paths, expiresIn: 900 })).json();
  const links = new Map(signed.filter((s) => s.signedURL).map((s) => [s.path, base + s.signedURL]));
  for (const row of rows)
    for (const field of fields)
      if (paths.includes(row[field])) {
        row[field] = links.get(row[field]) || null;
        if (!row[field]) row.media_unavailable = true;
      }
}
