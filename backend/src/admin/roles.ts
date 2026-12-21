export const STAFF_ROLES = ['owner', 'admin', 'verifier', 'moderator', 'support', 'finance_viewer', 'auditor'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

/** Platform staff permissions. Separate from church roles. Only the owner manages staff. */
export const STAFF_PERMISSIONS: Record<StaffRole, readonly string[]> = {
  owner: ['*'],
  admin: ['staff.view', 'users.view', 'users.suspend', 'users.unlock', 'audit.view', 'verify.review', 'reports.handle'],
  verifier: ['verify.review'],
  moderator: ['reports.handle', 'users.suspend'],
  support: ['users.view', 'users.unlock'],
  finance_viewer: ['finance.view'],
  auditor: ['audit.view', 'staff.view'],
};

export function staffCan(role: StaffRole, permission: string): boolean {
  const perms = STAFF_PERMISSIONS[role];
  return perms.includes('*') || perms.includes(permission);
}
