ALTER TABLE participant_access ADD COLUMN encrypted_code text;

CREATE TABLE teacher_sessions (
  token_hash char(64) PRIMARY KEY,
  expires_at timestamptz NOT NULL
);
CREATE INDEX teacher_sessions_expiry_idx ON teacher_sessions (expires_at);
