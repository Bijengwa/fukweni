// Uploads: a file starts as "quarantined" and only becomes "ready" after it passes our checks and the antivirus scan.
exports.up = async (knex) => {
  await knex.raw(`
    ALTER TABLE media_assets DROP CONSTRAINT IF EXISTS media_assets_status_check;
    ALTER TABLE media_assets ADD CONSTRAINT media_assets_status_check
      CHECK (status IN ('uploading','processing','ready','failed','removed','quarantined','rejected'));
    ALTER TABLE media_assets DROP CONSTRAINT IF EXISTS media_assets_storage_check;
    ALTER TABLE media_assets ADD CONSTRAINT media_assets_storage_check
      CHECK (storage IN ('r2','youtube','stream','external','local'));
    ALTER TABLE media_assets
      ADD COLUMN IF NOT EXISTS sha256 text,
      ADD COLUMN IF NOT EXISTS scan_engine text,
      ADD COLUMN IF NOT EXISTS scan_detail text,
      ADD COLUMN IF NOT EXISTS scanned_at timestamptz,
      ADD COLUMN IF NOT EXISTS reject_reason text;
    CREATE INDEX IF NOT EXISTS media_assets_quarantine_idx ON media_assets(created_at) WHERE status = 'quarantined';
  `);
};
exports.down = async (knex) => {
  await knex.raw(`
    DELETE FROM media_assets WHERE status IN ('quarantined','rejected');
    ALTER TABLE media_assets DROP COLUMN IF EXISTS sha256, DROP COLUMN IF EXISTS scan_engine, DROP COLUMN IF EXISTS scan_detail, DROP COLUMN IF EXISTS scanned_at, DROP COLUMN IF EXISTS reject_reason;
    ALTER TABLE media_assets DROP CONSTRAINT IF EXISTS media_assets_status_check;
    ALTER TABLE media_assets ADD CONSTRAINT media_assets_status_check CHECK (status IN ('uploading','processing','ready','failed','removed'));
    DELETE FROM media_assets WHERE storage = 'local';
    ALTER TABLE media_assets DROP CONSTRAINT IF EXISTS media_assets_storage_check;
    ALTER TABLE media_assets ADD CONSTRAINT media_assets_storage_check CHECK (storage IN ('r2','youtube','stream','external'));
  `);
};
