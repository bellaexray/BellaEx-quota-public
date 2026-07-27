import crypto from 'node:crypto';

export const SESSION_TTL_SECONDS = 60 * 60 * 12;
const encode = (value: string) => Buffer.from(value).toString('base64url');
const decode = (value: string) => Buffer.from(value, 'base64url').toString('utf8');
const secret = () => import.meta.env.ADMIN_SESSION_SECRET || import.meta.env.ADMIN_PASSWORD || '';

export function isAdminPasswordValid(input: string) {
  const password = import.meta.env.ADMIN_PASSWORD || '';
  return Boolean(password) && input.length === password.length && crypto.timingSafeEqual(Buffer.from(input), Buffer.from(password));
}

export function createAdminSession() {
  const payload = encode(JSON.stringify({ exp: Date.now() + SESSION_TTL_SECONDS * 1000 }));
  return `${payload}.${crypto.createHmac('sha256', secret()).update(payload).digest('base64url')}`;
}

export function isAdminSessionValid(token?: string) {
  if (!token || !secret()) return false;
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return false;
  const expected = crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
  if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return false;
  try { return Number(JSON.parse(decode(payload)).exp) > Date.now(); } catch { return false; }
}
