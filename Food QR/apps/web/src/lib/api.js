export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function readCookie(name) {
  if (typeof document === 'undefined') return '';
  const part = document.cookie.split('; ').find((entry) => entry.startsWith(`${name}=`));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : '';
}

/**
 * Same-origin API client. Owner auth lives in HttpOnly cookies; the browser only
 * reads the CSRF cookie and sends it as a header on unsafe methods.
 */
export async function api(path, { method = 'GET', body, signal, headers = {}, responseType = 'json' } = {}) {
  const upper = method.toUpperCase();
  const unsafe = !['GET', 'HEAD', 'OPTIONS'].includes(upper);
  const finalHeaders = { Accept: 'application/json', ...headers };
  if (body !== undefined) finalHeaders['Content-Type'] = 'application/json';
  if (unsafe) {
    const csrf = readCookie('fq_csrf');
    if (csrf) finalHeaders['X-CSRF-Token'] = csrf;
  }
  let response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method: upper,
      credentials: 'include',
      headers: finalHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the restaurant server. Check your connection and try again.');
  }
  if (!response.ok) {
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      // Non-JSON error page (for example a proxy/gateway error).
    }
    const error = payload?.error || {};
    throw new ApiError(
      response.status,
      error.code || 'REQUEST_FAILED',
      error.message || 'Something went wrong. Please try again.',
      error.details,
    );
  }
  if (response.status === 204) return null;
  if (responseType === 'blob') return response.blob();
  return response.json();
}

export function errorMessage(error) {
  if (error?.name === 'AbortError') return '';
  if (error instanceof ApiError) return error.message;
  return error?.message || 'Something went wrong. Please try again.';
}

function filenameFromDisposition(header, fallback) {
  if (!header) return fallback;
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8) {
    try {
      return decodeURIComponent(utf8[1]);
    } catch {
      // fall through
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain ? plain[1] : fallback;
}

/** Download an authenticated PDF and return its filename + blob. */
export async function fetchPdf(path, fallbackName) {
  let response;
  try {
    response = await fetch(`/api/v1${path}`, { method: 'GET', credentials: 'include' });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server to download the PDF. Check your connection and try again.');
  }
  if (!response.ok) {
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      // ignore
    }
    throw new ApiError(response.status, payload?.error?.code || 'DOWNLOAD_FAILED', payload?.error?.message || 'The PDF could not be generated.');
  }
  const blob = await response.blob();
  return { blob, filename: filenameFromDisposition(response.headers.get('content-disposition'), fallbackName) };
}

export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function downloadPdf(path, fallbackName) {
  const { blob, filename } = await fetchPdf(path, fallbackName);
  saveBlob(blob, filename);
  return filename;
}
