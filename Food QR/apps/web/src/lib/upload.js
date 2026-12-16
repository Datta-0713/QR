import { api } from './api.js';

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Upload an image through Cloudinary's signed-upload flow.
 * The API secret never leaves the server: the browser asks the API for a
 * short-lived signature for the `food-qr/...` folder, then posts the file
 * straight to Cloudinary. Throws ApiError(503, STORAGE_NOT_CONFIGURED) in demo mode.
 */
export async function uploadImage(file, purpose = 'menu') {
  if (!file) throw new Error('Choose an image first.');
  if (!ALLOWED.includes(file.type)) throw new Error('Use a JPG, PNG or WebP image.');
  if (file.size > MAX_BYTES) throw new Error('Images must be 5 MB or smaller.');

  const sign = await api('/owner/uploads/sign', { method: 'POST', body: { purpose } });
  if (!sign.configured) throw new Error('Image uploads are not configured on this server.');

  const form = new FormData();
  form.append('file', file);
  form.append('api_key', sign.apiKey);
  form.append('timestamp', String(sign.timestamp));
  form.append('folder', sign.folder);
  form.append('signature', sign.signature);

  let response;
  try {
    response = await fetch(sign.uploadUrl, { method: 'POST', body: form });
  } catch {
    throw new Error('The upload could not reach Cloudinary. Check your connection and try again.');
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.secure_url) {
    throw new Error(payload?.error?.message || 'Cloudinary rejected the upload. Please try another image.');
  }
  return { secureUrl: payload.secure_url, publicId: payload.public_id || '' };
}
