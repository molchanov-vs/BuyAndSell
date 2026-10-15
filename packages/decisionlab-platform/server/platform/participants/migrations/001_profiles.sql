CREATE TABLE participants (
  id uuid PRIMARY KEY,
  nickname varchar(30) NOT NULL CHECK (char_length(nickname) >= 2),
  profile_version integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Private identity is never included in game state or public leaderboards.
CREATE TABLE participant_private (
  participant_id uuid PRIMARY KEY REFERENCES participants(id) ON DELETE CASCADE,
  first_name varchar(60) NOT NULL CHECK (char_length(first_name) > 0),
  last_name varchar(60) NOT NULL CHECK (char_length(last_name) > 0),
  birth_date date NOT NULL,
  sex varchar(20) NOT NULL CHECK (sex IN ('male', 'female', 'not_specified'))
);

-- Both credentials have high random entropy. Only SHA-256 digests are stored.
CREATE TABLE participant_access (
  participant_id uuid PRIMARY KEY REFERENCES participants(id) ON DELETE CASCADE,
  code_hash char(64) NOT NULL UNIQUE
);

CREATE TABLE participant_sessions (
  token_hash char(64) PRIMARY KEY,
  participant_id uuid NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at timestamptz NOT NULL
);
CREATE INDEX participant_sessions_participant_idx ON participant_sessions(participant_id);
CREATE INDEX participant_sessions_expiry_idx ON participant_sessions(expires_at);
