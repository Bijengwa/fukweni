// Makes the FIRST owner invite. Run once on the server: npm run owner:bootstrap -- --phone +2557XXXXXXXX
// Refuses if an active owner already exists. Prints the invite link (shown once; keep it private).
import 'dotenv/config';
import { loadConfig } from '../src/config.js';
import { createDeps } from '../src/lib/deps.js';
import { normalizePhone } from '../src/lib/phone.js';
import { createStaffInvite } from '../src/admin/routes.js';

const i = process.argv.indexOf('--phone');
const raw = i > 0 ? process.argv[i + 1] : undefined;
const config = loadConfig();
const phone = raw ? normalizePhone(raw, config.ALLOWED_COUNTRIES) : null;
if (!phone) {
  console.error('Give a valid mobile number: --phone +2557XXXXXXXX');
  process.exit(1);
}
const deps = await createDeps(config);
try {
  const owner = await deps.db('staff_members').where({ role: 'owner', status: 'active' }).first('user_id');
  if (owner) {
    console.error('An owner already exists. New staff are invited from the admin app.');
    process.exitCode = 1;
  } else {
    const out = await createStaffInvite(deps, { phone, role: 'owner', invitedBy: null, delayHours: 0 });
    await deps.db('audit_log').insert({ action: 'staff.owner_bootstrap', target_type: 'user', target_id: out.userId, details: {} });
    console.log('Open this link on the computer or phone that will hold your passkey (valid 7 days, works once):');
    console.log(out.link);
  }
} finally {
  await deps.db.destroy();
  deps.redis.disconnect();
}
