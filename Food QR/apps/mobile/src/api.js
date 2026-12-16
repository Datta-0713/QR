import { Platform } from 'react-native';

const DEFAULT_BASE_URL = Platform.OS === 'android' ? 'http://10.0.2.2:4000' : 'http://localhost:4000';

/** Base URL of the Express API. Set EXPO_PUBLIC_API_URL in apps/mobile/.env (see .env.example). */
export const API_BASE_URL = String(process.env.EXPO_PUBLIC_API_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Bearer-authenticated JSON client for the employee API. */
export async function apiRequest(path, { method = 'GET', body, token, signal } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api/v1${path}`, {
      method: method.toUpperCase(),
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      `Could not reach the Food QR server at ${API_BASE_URL}. Check the server address and your connection, then try again.`,
    );
  }

  if (response.status === 204) return null;
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    // Non-JSON response (proxy/gateway error page).
  }
  if (!response.ok) {
    const error = payload?.error || {};
    throw new ApiError(
      response.status,
      error.code || 'REQUEST_FAILED',
      error.message || 'Something went wrong. Please try again.',
      error.details,
    );
  }
  return payload;
}

export function errorMessage(error) {
  if (error?.name === 'AbortError') return '';
  return error?.message || 'Something went wrong. Please try again.';
}

export function isSessionError(error) {
  return error?.status === 401;
}
