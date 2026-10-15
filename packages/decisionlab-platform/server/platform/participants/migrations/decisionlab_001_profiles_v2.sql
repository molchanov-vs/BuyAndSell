ALTER TABLE participant_private ADD COLUMN IF NOT EXISTS birth_year integer;
UPDATE participant_private SET birth_year=EXTRACT(YEAR FROM birth_date)::integer WHERE birth_year IS NULL AND birth_date IS NOT NULL;
ALTER TABLE participant_private ALTER COLUMN last_name DROP NOT NULL;
ALTER TABLE participant_private ALTER COLUMN birth_date DROP NOT NULL;
ALTER TABLE participant_private ALTER COLUMN sex DROP NOT NULL;
ALTER TABLE participant_private ADD CONSTRAINT platform_birth_year CHECK (birth_year BETWEEN 1000 AND 9999);
UPDATE participants SET profile_version=2 WHERE profile_version<2;
-- Old readers can still read IDs/cards; old registration must be upgraded before use.
ALTER TABLE participants ADD CONSTRAINT platform_profile_version CHECK (profile_version>=2);
CREATE TABLE platform_registration_operations (
 id text PRIMARY KEY, digest text NOT NULL, result text,
 expires_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP + INTERVAL '15 minutes'
);
