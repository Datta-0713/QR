import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { CSRF_COOKIE, OWNER_COOKIE } from '../utils/constants.js';
import { safeEqual } from '../utils/crypto.js';

const ISSUER = 'food-qr';
const OWNER_AUDIENCE = 'food-qr-owner';
const STAFF_AUDIENCE = 'food-qr-staff';

export const OWNER_SESSION_MS = 8 * 60 * 60 * 1000;
export const STAFF_SESSION_MS = 12 * 60 * 60 * 1000;

function sign(payload, audience, expiresIn) {
  // jwtid gives every session a unique jti; the CSRF token is an HMAC bound to it.
  return jwt.sign(payload, env.jwtSecret, {
    algorithm: 'HS256',
    issuer: ISSUER,
    audience,
    expiresIn,
    jwtid: crypto.randomUUID(),
  });
}

export function signOwnerToken(owner) {
  return sign({ sub: String(owner._id), role: 'OWNER', tv: owner.tokenVersion || 1, typ: 'owner' }, OWNER_AUDIENCE, '8h');
}

export function signStaffToken(staff) {
  return sign(
    { sub: String(staff._id), role: staff.role, tv: staff.tokenVersion || 1, typ: 'staff' },
    STAFF_AUDIENCE,
    '12h',
  );
}

export function verifyOwnerToken(token) {
  const payload = jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'], issuer: ISSUER, audience: OWNER_AUDIENCE });
  if (payload.typ !== 'owner' || payload.role !== 'OWNER') throw new Error('Invalid token type');
  return payload;
}

export function verifyStaffToken(token) {
  const payload = jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'], issuer: ISSUER, audience: STAFF_AUDIENCE });
  if (payload.typ !== 'staff' || !['CHEF', 'WAITER'].includes(payload.role)) throw new Error('Invalid token type');
  return payload;
}

export function makeCsrfToken(sessionJti) {
  const mac = crypto.createHmac('sha256', env.cookieSecret).update(`csrf:${sessionJti}`).digest('base64url');
  return `${sessionJti}.${mac}`;
}

export function verifyCsrfToken(token, sessionJti) {
  if (typeof token !== 'string' || !sessionJti) return false;
  return safeEqual(token, makeCsrfToken(sessionJti));
}

function baseCookieOptions() {
  return { secure: env.isProd, sameSite: 'lax', path: '/' };
}

export function setOwnerSessionCookies(res, token) {
  const decoded = jwt.decode(token);
  res.cookie(OWNER_COOKIE, token, { ...baseCookieOptions(), httpOnly: true, maxAge: OWNER_SESSION_MS });
  // CSRF cookie is intentionally readable by the same-origin web app (double-submit + session-bound HMAC).
  res.cookie(CSRF_COOKIE, makeCsrfToken(decoded.jti), { ...baseCookieOptions(), httpOnly: false, maxAge: OWNER_SESSION_MS });
}

export function refreshCsrfCookie(res, sessionJti) {
  res.cookie(CSRF_COOKIE, makeCsrfToken(sessionJti), { ...baseCookieOptions(), httpOnly: false, maxAge: OWNER_SESSION_MS });
}

export function clearOwnerSessionCookies(res) {
  res.clearCookie(OWNER_COOKIE, { ...baseCookieOptions(), httpOnly: true });
  res.clearCookie(CSRF_COOKIE, { ...baseCookieOptions(), httpOnly: false });
}
