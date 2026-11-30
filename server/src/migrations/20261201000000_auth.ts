import type { Knex } from 'knex';

/**
 * Accounts and login (see docs/Fukweni-Design-Document.md, "Accounts and login").
 * Only people log in. Churches and organizations are units, run through roles.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw('CREATE EXTENSION IF NOT EXISTS ltree');
  await knex.raw('CREATE EXTENSION IF NOT EXISTS pgcrypto');

  await knex.schema.createTable('users', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    // E.164, e.g. +255712345678. Null after the number was given to a new owner (recycled).
    t.string('phone', 20).unique();
    t.string('previous_phone', 20);
    t.string('name', 120);
    t.string('language', 2).notNullable().defaultTo('sw');
    t.boolean('is_platform_admin').notNullable().defaultTo(false); // Fukweni staff
    t.timestamp('last_login_at', { useTz: true }); // last login or token refresh (last activity)
    t.timestamp('locked_at', { useTz: true }); // blocked from login (e.g. number recycled to someone else)
    t.timestamps(true, true);
  });

  await knex.schema.createTable('otp_codes', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.string('phone', 20).notNullable();
    t.string('purpose', 20).notNullable().defaultTo('login'); // login | phone_change
    t.string('code_hash', 64).notNullable();
    t.timestamp('expires_at', { useTz: true }).notNullable();
    t.integer('attempts').notNullable().defaultTo(0);
    t.timestamp('consumed_at', { useTz: true });
    t.string('device_id', 100).notNullable();
    t.string('ip', 64);
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.index(['phone', 'created_at']);
    t.index(['device_id', 'created_at']);
    t.index(['ip', 'created_at']);
  });

  await knex.schema.createTable('sessions', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('user_id').notNullable().references('users.id').onDelete('CASCADE');
    t.string('device_id', 100).notNullable();
    t.string('device_name', 120);
    t.string('refresh_token_hash', 64).notNullable();
    t.timestamp('expires_at', { useTz: true }).notNullable();
    t.timestamp('last_seen_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.timestamp('revoked_at', { useTz: true });
    t.string('revoked_reason', 40);
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.index(['user_id']);
  });

  /** Short-lived check for numbers that were dormant (possibly recycled by the carrier). */
  await knex.schema.createTable('identity_challenges', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('user_id').notNullable().references('users.id').onDelete('CASCADE');
    t.string('token_hash', 64).notNullable();
    t.string('device_id', 100).notNullable();
    t.string('device_name', 120);
    t.integer('attempts').notNullable().defaultTo(0);
    t.timestamp('expires_at', { useTz: true }).notNullable();
    t.timestamp('consumed_at', { useTz: true });
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });

  /** Organizations, middle levels and churches: one tree per organization. */
  await knex.schema.createTable('units', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.string('kind', 20).notNullable(); // organization | level | church
    t.uuid('parent_id').references('units.id').onDelete('RESTRICT');
    t.specificType('path', 'ltree').notNullable();
    t.uuid('organization_id').references('units.id');
    t.string('name', 160).notNullable();
    t.string('level_name', 60);
    t.string('status', 20).notNullable().defaultTo('pending'); // pending | verified | rejected
    t.uuid('created_by').references('users.id');
    t.timestamps(true, true);
  });
  await knex.raw(`ALTER TABLE units ADD CONSTRAINT units_kind_check CHECK (kind IN ('organization','level','church'))`);
  await knex.raw(`ALTER TABLE units ADD CONSTRAINT units_status_check CHECK (status IN ('pending','verified','rejected'))`);
  await knex.raw('CREATE INDEX units_path_gist ON units USING GIST (path)');

  await knex.schema.createTable('roles', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('user_id').notNullable().references('users.id').onDelete('CASCADE');
    t.uuid('unit_id').notNullable().references('units.id').onDelete('CASCADE');
    t.string('role', 20).notNullable();
    t.uuid('granted_by').references('users.id');
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.timestamp('revoked_at', { useTz: true });
    t.index(['user_id']);
    t.index(['unit_id']);
  });
  await knex.raw(
    `ALTER TABLE roles ADD CONSTRAINT roles_role_check CHECK (role IN ('org_admin','supervisor','church_admin','editor','usher','leader'))`,
  );
  await knex.raw('CREATE UNIQUE INDEX roles_active_unique ON roles (user_id, unit_id, role) WHERE revoked_at IS NULL');

  await knex.schema.createTable('invites', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.string('phone', 20).notNullable();
    t.uuid('unit_id').notNullable().references('units.id').onDelete('CASCADE');
    t.string('role', 20).notNullable();
    t.uuid('invited_by').notNullable().references('users.id');
    t.timestamp('expires_at', { useTz: true }).notNullable();
    t.timestamp('cancelled_at', { useTz: true });
    t.uuid('cancelled_by').references('users.id');
    t.timestamp('accepted_at', { useTz: true });
    t.uuid('accepted_user_id').references('users.id');
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.index(['phone']);
  });

  /** Who did what, as which church or organization, and when. Never updated or deleted. */
  await knex.schema.createTable('audit_log', (t) => {
    t.bigIncrements('id');
    t.uuid('actor_user_id').references('users.id');
    t.uuid('as_unit_id').references('units.id');
    t.string('action', 60).notNullable();
    t.string('target_type', 30);
    t.string('target_id', 64);
    t.jsonb('details').notNullable().defaultTo('{}');
    t.string('ip', 64);
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.index(['actor_user_id', 'created_at']);
    t.index(['as_unit_id', 'created_at']);
  });
  await knex.raw(`
    CREATE FUNCTION audit_log_no_change() RETURNS trigger AS $$
    BEGIN RAISE EXCEPTION 'audit_log is append-only'; END; $$ LANGUAGE plpgsql;
    CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON audit_log
      FOR EACH ROW EXECUTE FUNCTION audit_log_no_change();
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw('DROP TRIGGER IF EXISTS audit_log_append_only ON audit_log');
  await knex.raw('DROP FUNCTION IF EXISTS audit_log_no_change()');
  for (const t of ['audit_log', 'invites', 'roles', 'units', 'identity_challenges', 'sessions', 'otp_codes', 'users']) {
    await knex.schema.dropTableIfExists(t);
  }
}
