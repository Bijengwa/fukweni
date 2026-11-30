/** Make a phone number a Fukweni platform admin: npm run make-admin -- 0712345678 */
import { db } from '../db.js';
import { audit } from '../lib/audit.js';
import { normalizePhone } from '../lib/phone.js';

const phone = normalizePhone(process.argv[2] ?? '');
if (!phone) {
  console.error('Usage: npm run make-admin -- <phone>');
  process.exit(1);
}
try {
  const existing = await db('users').where({ phone }).first();
  const user = existing
    ? (await db('users').where({ id: existing.id }).update({ is_platform_admin: true }).returning('*'))[0]
    : (await db('users').insert({ phone, is_platform_admin: true }).returning('*'))[0];
  await audit(db, { action: 'user.platform_admin_granted', targetType: 'user', targetId: user.id, details: { via: 'cli' } });
  console.log(`${phone} is now a platform admin.`);
} finally {
  await db.destroy();
}
