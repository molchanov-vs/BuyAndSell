-- Short codes are separate from the high-entropy secret inside existing QR cards.
CREATE TABLE participant_manual_codes (
  code_hash char(64) PRIMARY KEY,
  participant_id uuid NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  encrypted_code text NOT NULL,
  revoked_at timestamptz
);
CREATE UNIQUE INDEX participant_manual_codes_active_idx
  ON participant_manual_codes(participant_id) WHERE revoked_at IS NULL;
-- Retain revoked hashes so a lost card's code is never assigned to someone else.
