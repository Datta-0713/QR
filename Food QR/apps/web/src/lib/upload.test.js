import { describe, it, expect } from 'vitest';
import { uploadImage } from './upload.js';
import { ApiError } from './api.js';
import { apiError, installFetchMock, jsonResponse } from '../test/mock-fetch.js';

function imageFile({ type = 'image/png', size = 1024 } = {}) {
  const file = new File(['x'], 'dish.png', { type });
  if (size !== 1024) Object.defineProperty(file, 'size', { value: size });
  return file;
}

describe('uploadImage', () => {
  it('requires a file of an accepted type and size', async () => {
    await expect(uploadImage(null)).rejects.toThrow('Choose an image first.');
    await expect(uploadImage(imageFile({ type: 'image/gif' }))).rejects.toThrow('Use a JPG, PNG or WebP image.');
    await expect(uploadImage(imageFile({ size: 6 * 1024 * 1024 }))).rejects.toThrow('Images must be 5 MB or smaller.');
  });

  it('propagates the 503 demo-mode error from the signing endpoint', async () => {
    installFetchMock([{ method: 'POST', url: '/api/v1/owner/uploads/sign', reply: apiError(503, 'STORAGE_NOT_CONFIGURED', 'Image uploads are not configured on this server.') }]);
    const error = await uploadImage(imageFile()).catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(503);
    expect(error.code).toBe('STORAGE_NOT_CONFIGURED');
  });

  it('explains when uploads are not configured', async () => {
    installFetchMock([{ method: 'POST', url: '/api/v1/owner/uploads/sign', reply: jsonResponse({ configured: false }) }]);
    await expect(uploadImage(imageFile())).rejects.toThrow('Image uploads are not configured on this server.');
  });

  it('posts a signed multipart form to Cloudinary and returns the uploaded image', async () => {
    const cloudinaryResponse = jsonResponse({ secure_url: 'https://res.cloudinary.com/demo/image/upload/food-qr/menu/dish.png', public_id: 'food-qr/menu/dish' });
    const { calls } = installFetchMock([
      {
        method: 'POST',
        url: '/api/v1/owner/uploads/sign',
        reply: jsonResponse({ configured: true, apiKey: 'public-key', timestamp: 1700000000, folder: 'food-qr/menu', signature: 'signed-hash', uploadUrl: 'https://api.cloudinary.com/v1_1/demo/image/upload' }),
      },
      { method: 'POST', url: 'https://api.cloudinary.com/v1_1/demo/image/upload', reply: cloudinaryResponse },
    ]);

    document.cookie = 'fq_csrf=csrf-token; path=/';
    const result = await uploadImage(imageFile(), 'menu');
    expect(result).toEqual({
      secureUrl: 'https://res.cloudinary.com/demo/image/upload/food-qr/menu/dish.png',
      publicId: 'food-qr/menu/dish',
    });
    expect(calls).toHaveLength(2);
    expect(calls[0].body).toEqual({ purpose: 'menu' });
    expect(calls[0].headers['X-CSRF-Token']).toBe('csrf-token');
    expect(calls[1].init.body).toBeInstanceOf(FormData);
    const form = calls[1].init.body;
    expect(form.get('api_key')).toBe('public-key');
    expect(form.get('timestamp')).toBe('1700000000');
    expect(form.get('folder')).toBe('food-qr/menu');
    expect(form.get('signature')).toBe('signed-hash');
    expect(form.get('file')).toBeInstanceOf(File);
  });

  it('reports a Cloudinary rejection or network failure', async () => {
    installFetchMock([
      {
        method: 'POST',
        url: '/api/v1/owner/uploads/sign',
        reply: jsonResponse({ configured: true, apiKey: 'k', timestamp: 1, folder: 'food-qr/menu', signature: 's', uploadUrl: 'https://api.cloudinary.com/upload' }),
      },
      {
        method: 'POST',
        url: 'https://api.cloudinary.com/upload',
        reply: jsonResponse({ error: { message: 'Invalid signature' } }, { status: 401 }),
      },
    ]);
    await expect(uploadImage(imageFile())).rejects.toThrow('Invalid signature');

    installFetchMock([
      {
        method: 'POST',
        url: '/api/v1/owner/uploads/sign',
        reply: jsonResponse({ configured: true, apiKey: 'k', timestamp: 1, folder: 'food-qr/menu', signature: 's', uploadUrl: 'https://api.cloudinary.com/upload' }),
      },
      { method: 'POST', url: 'https://api.cloudinary.com/upload', reply: new TypeError('Failed to fetch') },
    ]);
    await expect(uploadImage(imageFile())).rejects.toThrow('The upload could not reach Cloudinary');
  });
});
