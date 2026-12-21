// Run every few minutes: scans files that were waiting because the antivirus could not be reached.
import { loadConfig } from '../src/config.js';
import { createDeps } from '../src/lib/deps.js';
import { rescanAll } from '../src/uploads/process.js';

const deps = await createDeps(loadConfig());
console.log(await rescanAll(deps));
await deps.db.destroy();
deps.redis.disconnect();
