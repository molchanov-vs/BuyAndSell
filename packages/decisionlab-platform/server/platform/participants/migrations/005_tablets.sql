CREATE TABLE tablets (
  id uuid PRIMARY KEY,
  number varchar(3) NOT NULL UNIQUE,
  token_hash char(64) NOT NULL UNIQUE,
  api_key text NOT NULL,
  ip varchar(45),
  participant_id uuid REFERENCES participants(id) ON DELETE SET NULL,
  last_seen timestamptz,
  battery_level integer CHECK (battery_level BETWEEN 0 AND 100),
  battery_charging boolean,
  battery_at timestamptz,
  battery_error varchar(40),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
