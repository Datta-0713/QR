import { vi } from 'vitest';

/** Minimal Response-like object for the fields web/src/lib/api.js reads. */
export function jsonResponse(body, { status = 200, headers = {} } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    json: async () => body,
    blob: async () => new Blob([typeof body === 'string' ? body : JSON.stringify(body ?? '')]),
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

export function apiError(status, code, message, details) {
  return jsonResponse({ error: { code, message, ...(details === undefined ? {} : { details }) } }, { status });
}

/**
 * Router-style fetch stub. Each handler: { method = 'GET', url: string | RegExp | (url) => boolean,
 * reply: response | (call, calls) => response | Promise<response> }.
 * A thrown Error from reply simulates a network failure.
 */
export function installFetchMock(handlers) {
  const calls = [];
  let index = 0;
  const fetchMock = vi.fn(async (input, init = {}) => {
    const url = typeof input === 'string' ? input : String(input?.url ?? input);
    const method = String(init.method || 'GET').toUpperCase();
    let parsedBody;
    if (typeof init.body === 'string') {
      try {
        parsedBody = JSON.parse(init.body);
      } catch {
        parsedBody = init.body;
      }
    }
    const call = { index: index++, url, method, headers: init.headers || {}, body: parsedBody, init };
    calls.push(call);
    for (const handler of handlers) {
      const methodMatches = String(handler.method || 'GET').toUpperCase() === method;
      const urlMatches =
        typeof handler.url === 'function'
          ? handler.url(url)
          : handler.url instanceof RegExp
            ? handler.url.test(url)
            : handler.url === url;
      if (!methodMatches || !urlMatches) continue;
      const result = typeof handler.reply === 'function' ? await handler.reply(call, calls) : handler.reply;
      if (result instanceof Error) throw result;
      return result;
    }
    throw new Error(`Unexpected fetch: ${method} ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetch: fetchMock, calls };
}

export const findCalls = (calls, method, pattern) =>
  calls.filter((call) => call.method === method.toUpperCase() && (pattern instanceof RegExp ? pattern.test(call.url) : call.url === pattern));
