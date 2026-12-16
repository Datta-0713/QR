import { v2 as cloudinary } from 'cloudinary';
import { env, features } from '../config/env.js';
import { HttpError } from '../utils/http-error.js';

const FOLDER_PREFIX = 'food-qr';
const PURPOSES = Object.freeze({ menu: 'menu', branding: 'branding' });

function configuredClient() {
  if (!features.cloudinary) return null;
  cloudinary.config({
    cloud_name: env.cloudinary.cloudName,
    api_key: env.cloudinary.apiKey,
    api_secret: env.cloudinary.apiSecret,
    secure: true,
  });
  return cloudinary;
}

export function storageStatus() {
  return { configured: features.cloudinary, provider: 'cloudinary', demoPlaceholders: true };
}

/**
 * Server-generated signed upload parameters. The API secret stays server-side;
 * the browser/mobile app only receives cloud name, public API key, timestamp,
 * folder and signature, and can upload only into the folder chosen by the server.
 */
export function createUploadSignature({ purpose = 'menu' } = {}) {
  const client = configuredClient();
  if (!client) {
    throw new HttpError(503, 'STORAGE_NOT_CONFIGURED', 'Image uploads are unavailable in demo mode because Cloudinary credentials are not configured. You can still use a bundled placeholder or image URL.');
  }
  const folder = `${FOLDER_PREFIX}/${PURPOSES[purpose] || 'menu'}`;
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = client.utils.api_sign_request({ folder, timestamp }, env.cloudinary.apiSecret);
  return {
    configured: true,
    cloudName: env.cloudinary.cloudName,
    apiKey: env.cloudinary.apiKey,
    timestamp,
    folder,
    signature,
    uploadUrl: `https://api.cloudinary.com/v1_1/${env.cloudinary.cloudName}/image/upload`,
    allowedFormats: ['jpg', 'jpeg', 'png', 'webp'],
    maxFileSizeBytes: 5 * 1024 * 1024,
    expiresInSeconds: 600,
  };
}

/** Delete only assets inside this app's own Cloudinary folder prefix. */
export async function deleteOwnedImage(publicId) {
  if (!publicId) return { deleted: false };
  if (typeof publicId !== 'string' || !publicId.startsWith(`${FOLDER_PREFIX}/`)) {
    throw new HttpError(400, 'INVALID_PUBLIC_ID', 'That image does not belong to this application.');
  }
  const client = configuredClient();
  if (!client) return { deleted: false, demoMode: true };
  const result = await client.uploader.destroy(publicId, { invalidate: true });
  return { deleted: result.result === 'ok' || result.result === 'not found', result: result.result };
}
