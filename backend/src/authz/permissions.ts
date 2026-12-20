import type { Request, RequestHandler } from 'express';
import { z } from 'zod';
import type { Deps } from '../lib/deps.js';
import { HttpError } from '../lib/errors.js';
import { isFresh } from '../auth/middleware.js';

const uuid = z.uuid();

/**
 * Church-scoped check: does the signed-in person hold `permission` on this unit (or a unit above it)?
 * Uses the has_permission() SQL function from migration 10. Unknown units and missing rights get the same
 * 403, so nobody can probe which churches exist. Dangerous permissions also need a fresh code.
 */
export function requireUnitPermission(
  deps: Deps,
  permission: string,
  unitIdOf: (req: Request) => unknown,
): RequestHandler {
  return async (req, _res, next) => {
    try {
      if (!req.auth) throw new HttpError(401, 'sign_in_required', 'Sign in to continue.');
      if (req.auth.stage !== 'active') throw new HttpError(403, 'account_not_active', 'Finish setting up your account.');
      const unitId = uuid.safeParse(unitIdOf(req));
      if (!unitId.success) throw new HttpError(403, 'forbidden', 'You cannot do this.');
      const row = await deps.db
        .select(
          deps.db.raw('has_permission(?, ?, ?) AS ok', [req.auth.userId, unitId.data, permission]),
          deps.db('permissions').where({ key: permission }).select('is_dangerous').as('dangerous'),
        )
        .first();
      if (row?.dangerous === undefined || row.dangerous === null) throw new Error(`Unknown permission ${permission}`);
      if (!row.ok) throw new HttpError(403, 'forbidden', 'You cannot do this.');
      if (row.dangerous && !(await isFresh(deps, req.auth.sessionId))) {
        throw new HttpError(403, 'step_up_required', 'Confirm with a new code to continue.');
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
