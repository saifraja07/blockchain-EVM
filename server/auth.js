// Admin authentication: one password from the environment, JWT session.
import { createHash, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';

const TOKEN_TTL = '8h';
const sha256 = (s) => createHash('sha256').update(s).digest();

/** Read config lazily so dotenv (local) or Vercel env vars are already loaded. */
function readConfig() {
  const password = process.env.ADMIN_PASSWORD;
  const secret = process.env.JWT_SECRET;
  if (!password || !secret) {
    console.error('ADMIN_PASSWORD and JWT_SECRET must both be set');
    return null;
  }
  return { password, secret };
}

/** Constant-time password check (hashes first so lengths always match). */
function passwordMatches(input, expected) {
  return timingSafeEqual(sha256(String(input ?? '')), sha256(expected));
}

export function signAdminToken(secret = process.env.JWT_SECRET) {
  return jwt.sign({ role: 'admin' }, secret, { expiresIn: TOKEN_TTL, algorithm: 'HS256' });
}

/** Returns true for a valid, unexpired admin token. */
export function verifyAdminToken(token, secret = process.env.JWT_SECRET) {
  try {
    const payload = jwt.verify(token, secret, { algorithms: ['HS256'] });
    return payload.role === 'admin';
  } catch {
    return false;
  }
}

/** POST /api/admin/login  body: { password }  ->  { token } */
export function adminLogin(req, res) {
  const config = readConfig();
  if (!config) return res.status(500).json({ error: 'Server is not configured' });

  if (!passwordMatches(req.body?.password, config.password)) {
    return res.status(401).json({ error: 'Invalid password' });
  }
  return res.json({ token: signAdminToken(config.secret) });
}

/** Express middleware: requires "Authorization: Bearer <admin token>". */
export function requireAdmin(req, res, next) {
  const config = readConfig();
  if (!config) return res.status(500).json({ error: 'Server is not configured' });

  const header = req.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token || !verifyAdminToken(token, config.secret)) {
    return res.status(401).json({ error: 'Admin login required' });
  }
  return next();
}
