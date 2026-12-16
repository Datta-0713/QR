import { describe, it, expect, vi, afterEach } from 'vitest';
import { api, ApiError, downloadPdf, errorMessage, fetchPdf, readCookie } from './api.js';
import { apiError, installFetchMock, jsonResponse } from '../test/mock-fetch.js';

afterEach(() => {
  vi.useRealTimers();
});

describe('readCookie', () => {
  it('reads a CSRF cookie value and decodes it', () => {
    document.cookie = 'fq_csrf=abc.def-123; path=/';
    document.cookie = 'other=1; path=/';
    expect(readCookie('fq_csrf')).toBe('abc.def-123');
    expect(readCookie('missing')).toBe('');
  });
});

describe('api client', () => {
  it('sends same-origin JSON GET requests without a CSRF header', async () => {
    const { calls } = installFetchMock([{ url: '/api/v1/owner/overview', reply: jsonResponse({ ok: true }) }]);
    const data = await api('/owner/overview');
    expect(data).toEqual({ ok: true });
    expect(calls[0].method).toBe('GET');
    expect(calls[0].init.credentials).toBe('include');
    expect(calls[0].headers.Accept).toBe('application/json');
    expect(calls[0].headers['X-CSRF-Token']).toBeUndefined();
    expect(calls[0].body).toBeUndefined();
  });

  it('attaches the CSRF cookie as a header and JSON-encodes unsafe requests', async () => {
    document.cookie = 'fq_csrf=session-jti.mac; path=/';
    const { calls } = installFetchMock([
      { method: 'POST', url: '/api/v1/owner/orders/mark-paid', reply: jsonResponse({ alreadyPaid: false }) },
    ]);
    await api('/owner/orders/mark-paid', { method: 'post', body: { orderIds: ['a'], paymentMethod: 'UPI' } });
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers['X-CSRF-Token']).toBe('session-jti.mac');
    expect(calls[0].headers['Content-Type']).toBe('application/json');
    expect(calls[0].body).toEqual({ orderIds: ['a'], paymentMethod: 'UPI' });
  });

  it('omits the CSRF header when no cookie is present', async () => {
    const { calls } = installFetchMock([{ method: 'POST', url: '/api/v1/auth/employee/login', reply: jsonResponse({ token: 't' }) }]);
    await api('/auth/employee/login', { method: 'POST', body: { employeeCode: 'X', pin: '123456', role: 'CHEF' } });
    expect(calls[0].headers['X-CSRF-Token']).toBeUndefined();
  });

  it('maps structured API errors onto ApiError with status, code, message and details', async () => {
    installFetchMock([
      { method: 'POST', url: '/api/v1/owner/orders/mark-paid', reply: apiError(409, 'ORDER_NOT_UNPAID', 'One ticket was already paid.', { orderId: 'x' }) },
    ]);
    const error = await api('/owner/orders/mark-paid', { method: 'POST', body: {} }).catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toBeInstanceOf(Error);
    expect(error.status).toBe(409);
    expect(error.code).toBe('ORDER_NOT_UNPAID');
    expect(error.message).toBe('One ticket was already paid.');
    expect(error.details).toEqual({ orderId: 'x' });
    expect(errorMessage(error)).toBe('One ticket was already paid.');
  });

  it('falls back to a generic code when the error body is not JSON', async () => {
    installFetchMock([
      {
        url: '/api/v1/owner/overview',
        reply: {
          ok: false,
          status: 502,
          headers: new Headers(),
          json: async () => {
            throw new SyntaxError('Unexpected token <');
          },
        },
      },
    ]);
    const error = await api('/owner/overview').catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(502);
    expect(error.code).toBe('REQUEST_FAILED');
    expect(error.message).toMatch(/Something went wrong/);
  });

  it('wraps network failures in a friendly ApiError', async () => {
    installFetchMock([{ url: '/api/v1/health', reply: new TypeError('Failed to fetch') }]);
    const error = await api('/health').catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(0);
    expect(error.code).toBe('NETWORK_ERROR');
    expect(error.message).toMatch(/Could not reach the restaurant server/);
  });

  it('rethrows aborts untouched and renders empty error text for them', async () => {
    const abort = new Error('aborted');
    abort.name = 'AbortError';
    installFetchMock([{ url: '/api/v1/health', reply: abort }]);
    const error = await api('/health').catch((caught) => caught);
    expect(error).toBe(abort);
    expect(error.name).toBe('AbortError');
    expect(errorMessage(error)).toBe('');
  });

  it('returns null for 204 and blobs when requested', async () => {
    const { calls } = installFetchMock([
      { method: 'DELETE', url: '/api/v1/owner/staff/1', reply: jsonResponse(null, { status: 204 }) },
      { url: '/api/v1/files/sample', reply: jsonResponse('binary', { headers: { 'content-type': 'application/octet-stream' } }) },
    ]);
    await expect(api('/owner/staff/1', { method: 'DELETE' })).resolves.toBeNull();
    const blob = await api('/files/sample', { responseType: 'blob' });
    expect(blob).toBeInstanceOf(Blob);
    expect(calls).toHaveLength(2);
  });
});

describe('PDF downloads', () => {
  it('fetches a PDF and reads the filename from Content-Disposition', async () => {
    const pdfBlob = new Blob(['%PDF-1.4'], { type: 'application/pdf' });
    installFetchMock([
      {
        url: '/api/v1/owner/sales/report.pdf?period=TODAY',
        reply: jsonResponse(null, {
          headers: { 'content-disposition': 'attachment; filename="food-qr-sales-today.pdf"', 'content-type': 'application/pdf' },
        }),
      },
    ]);
    // Replace the blob method with a real PDF blob.
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-disposition': 'attachment; filename="food-qr-sales-today.pdf"' }),
      blob: async () => pdfBlob,
    }));
    const result = await fetchPdf('/owner/sales/report.pdf?period=TODAY', 'fallback.pdf');
    expect(result.blob).toBe(pdfBlob);
    expect(result.filename).toBe('food-qr-sales-today.pdf');
  });

  it("decodes RFC 5987 UTF-8 filenames and falls back when the header is missing", async () => {
    const headers = new Headers({ 'content-disposition': "attachment; filename*=UTF-8''food-qr-receipt-FQ-1.pdf" });
    globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, headers, blob: async () => new Blob(['x']) }));
    expect((await fetchPdf('/x', 'fallback.pdf')).filename).toBe('food-qr-receipt-FQ-1.pdf');

    globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, headers: new Headers(), blob: async () => new Blob(['x']) }));
    expect((await fetchPdf('/x', 'fallback.pdf')).filename).toBe('fallback.pdf');
  });

  it('surfaces API errors raised while generating a PDF', async () => {
    installFetchMock([
      {
        url: '/api/v1/owner/orders/1/receipt.pdf',
        reply: apiError(409, 'RECEIPT_REQUIRES_PAYMENT', 'Only paid tickets have receipts.'),
      },
    ]);
    const error = await fetchPdf('/owner/orders/1/receipt.pdf', 'receipt.pdf').catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(409);
    expect(error.code).toBe('RECEIPT_REQUIRES_PAYMENT');
    expect(error.message).toBe('Only paid tickets have receipts.');
  });

  it('wraps network errors during a PDF download', async () => {
    installFetchMock([{ url: '/api/v1/owner/orders/1/receipt.pdf', reply: new TypeError('offline') }]);
    const error = await fetchPdf('/owner/orders/1/receipt.pdf', 'receipt.pdf').catch((caught) => caught);
    expect(error.code).toBe('NETWORK_ERROR');
    expect(error.message).toMatch(/Could not reach the server to download the PDF/);
  });

  it('downloads a PDF by creating and clicking a temporary link', async () => {
    const created = [];
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
      created.push({ href: this.href, download: this.download });
    });
    const createObjectURL = vi.fn(() => 'blob:mock-url');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-disposition': 'attachment; filename="food-qr-receipt-FQ-060001.pdf"' }),
      blob: async () => new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
    }));
    const filename = await downloadPdf('/owner/orders/1/receipt.pdf', 'fallback.pdf');
    expect(filename).toBe('food-qr-receipt-FQ-060001.pdf');
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(created).toEqual([{ href: 'blob:mock-url', download: 'food-qr-receipt-FQ-060001.pdf' }]);
    expect(document.querySelector('a[download]')).toBeNull();
  });
});
