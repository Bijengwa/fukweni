import type { RequestHandler } from 'express';
import type { Deps } from '../lib/deps.js';
import { HttpError } from '../lib/errors.js';
import { ADMIN_COOKIE, readCookie } from '../auth/middleware.js';
import { findActiveSession } from '../auth/sessions.js';
import { staffCan, type StaffRole } from './roles.js';

export const ADMIN_FRESH_MINUTES = 5;

export interface StaffContext {
  userId: string;
  sessionId: string;
  role: StaffRole;
}

declare module 'express-serve-static-core' {
  interface Request {
    staff?: StaffContext;
  }
}

/** Admin pages need the admin cookie, a live admin session (30 min idle, 8 h total) and an active staff member. */
export function requireStaff(deps: Deps): RequestHandler {
  return async (req, _res, next) => {
    try {
      const token = readCookie(req, ADMIN_COOKIE);
      const session = token ? await findActiveSession(deps.db, token, 'admin') : null;
      if (!session) throw new HttpError(401, 'admin_sign_in_required', 'Sign in to the admin.');
      const staff = await deps.db('staff_members as s')
        .join('users as u', 'u.id', 's.user_id')
        .where({ 's.user_id': session.user_id, 's.status': 'active', 'u.status': 'active' })
        .first('s.role');
      if (!staff) throw new HttpError(401, 'admin_sign_in_required', 'Sign in to the admin.');
      req.staff = { userId: session.user_id, sessionId: session.id, role: staff.role };
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireStaffPermission(permission: string): RequestHandler {
  return (req, _res, next) => {
    if (!req.staff || !staffCan(req.staff.role, permission)) return next(new HttpError(403, 'forbidden', 'You cannot do this.'));
    next();
  };
}

/** Dangerous admin actions need a passkey touch in the last 5 minutes. */
export function requireAdminFresh(deps: Deps): RequestHandler {
  return async (req, _res, next) => {
    try {
      const s = await deps.db('sessions').where({ id: req.staff!.sessionId }).first('fresh_otp_at');
      const fresh = s?.fresh_otp_at && Date.now() - new Date(s.fresh_otp_at).getTime() < ADMIN_FRESH_MINUTES * 60_000;
      if (!fresh) throw new HttpError(403, 'step_up_required', 'Confirm with your passkey to continue.');
      next();
    } catch (err) {
      next(err);
    }
  };
}
