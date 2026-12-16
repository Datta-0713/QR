import { Owner } from '../models/Owner.js';
import { Staff } from '../models/Staff.js';
import { OWNER_COOKIE } from '../utils/constants.js';
import { forbidden, unauthorized } from '../utils/http-error.js';
import { refreshCsrfCookie, verifyCsrfToken, verifyOwnerToken, verifyStaffToken } from '../services/token.service.js';

/** Owner cookie session, re-checked against the database on every call. */
export async function requireOwner(req, res, next) {
  try {
    const token = req.cookies?.[OWNER_COOKIE];
    if (!token) throw unauthorized('Please sign in as the owner.');
    let payload;
    try {
      payload = verifyOwnerToken(token);
    } catch {
      throw unauthorized('Your session has expired. Please sign in again.');
    }
    const owner = await Owner.findById(payload.sub);
    if (!owner || !owner.active || (owner.tokenVersion || 1) !== payload.tv) {
      throw unauthorized('Your session is no longer valid. Please sign in again.');
    }
    req.owner = owner;
    req.auth = payload;
    refreshCsrfCookie(res, payload.jti);
    next();
  } catch (error) {
    next(error);
  }
}

/**
 * CSRF defence for cookie-authenticated owner mutations: same-site cookies plus a
 * session-bound HMAC token sent in the X-CSRF-Token header. Safe methods pass through.
 */
export function requireOwnerCsrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const headerToken = req.get('x-csrf-token');
  if (!req.auth?.jti || !verifyCsrfToken(headerToken, req.auth.jti)) {
    return next(forbidden('Security check failed. Refresh the page and try again.'));
  }
  // Origin check when the browser supplies one (defence in depth; same-origin in production).
  const origin = req.get('origin');
  if (origin) {
    const allowedOrigins = new Set([req.protocol + '://' + req.get('host')]);
    if (process.env.WEB_ORIGIN) {
      try {
        allowedOrigins.add(new URL(process.env.WEB_ORIGIN).origin);
      } catch {
        // ignore malformed env; the host match still applies
      }
    }
    let originOk = allowedOrigins.has(origin);
    if (!originOk) {
      try {
        originOk = new URL(origin).host === req.get('host');
      } catch {
        originOk = false;
      }
    }
    if (!originOk) return next(forbidden('Request origin is not allowed.'));
  }
  return next();
}

function extractBearer(req) {
  const header = req.get('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1] : null;
}

/** Employee bearer session; role comes from the database row, not the client. */
export async function requireStaff(req, res, next) {
  try {
    const token = extractBearer(req);
    if (!token) throw unauthorized('Please sign in to the employee app.');
    let payload;
    try {
      payload = verifyStaffToken(token);
    } catch {
      throw unauthorized('Your session has expired. Please sign in again.');
    }
    const staff = await Staff.findById(payload.sub);
    if (!staff || !staff.active || (staff.tokenVersion || 1) !== payload.tv || staff.role !== payload.role) {
      throw unauthorized('Your session is no longer valid. Please sign in again.');
    }
    req.staff = { id: String(staff._id), name: staff.name, employeeCode: staff.employeeCode, role: staff.role, active: staff.active };
    req.auth = payload;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.staff) return next(unauthorized());
    if (!roles.includes(req.staff.role)) return next(forbidden('Your employee role cannot access this action.'));
    return next();
  };
}

/**
 * Resolve the caller from either an employee bearer token or an owner cookie.
 * Used only by the realtime token endpoint to decide the verified role/channel.
 */
export async function resolveRealtimeActor(req, res, next) {
  try {
    const bearer = extractBearer(req);
    if (bearer) {
      const payload = verifyStaffToken(bearer);
      const staff = await Staff.findById(payload.sub);
      if (!staff || !staff.active || (staff.tokenVersion || 1) !== payload.tv || staff.role !== payload.role) {
        throw unauthorized('Your session is no longer valid. Please sign in again.');
      }
      req.realtimeActor = { role: staff.role, id: String(staff._id) };
      return next();
    }
    const cookie = req.cookies?.[OWNER_COOKIE];
    if (cookie) {
      const payload = verifyOwnerToken(cookie);
      const owner = await Owner.findById(payload.sub);
      if (!owner || !owner.active || (owner.tokenVersion || 1) !== payload.tv) throw unauthorized('Your session is no longer valid.');
      req.realtimeActor = { role: 'OWNER', id: String(owner._id) };
      return next();
    }
    throw unauthorized('Sign in before requesting a realtime token.');
  } catch (error) {
    next(error?.status ? error : unauthorized('Sign in before requesting a realtime token.'));
  }
}
