CREATE SCHEMA decisionlab_tracking_v1;
CREATE TABLE decisionlab_tracking_v1.sessions (
 id uuid PRIMARY KEY, game_id text NOT NULL, server_id text NOT NULL,
 created_at timestamptz NOT NULL, ended_at timestamptz, status text NOT NULL, data jsonb NOT NULL
);
CREATE TABLE decisionlab_tracking_v1.participations (
 id uuid PRIMARY KEY, session_id uuid NOT NULL REFERENCES decisionlab_tracking_v1.sessions(id),
 participant_id uuid REFERENCES participants(id), is_bot boolean NOT NULL, joined_at timestamptz NOT NULL, data jsonb NOT NULL,
 CHECK ((is_bot AND participant_id IS NULL) OR (NOT is_bot AND participant_id IS NOT NULL)),
 UNIQUE(session_id, participant_id), UNIQUE(session_id,id)
);
CREATE TABLE decisionlab_tracking_v1.rounds (
 id uuid PRIMARY KEY, session_id uuid NOT NULL REFERENCES decisionlab_tracking_v1.sessions(id),
 sequence integer NOT NULL, status text NOT NULL, opened_at timestamptz NOT NULL, closed_at timestamptz, data jsonb NOT NULL,
 UNIQUE(session_id,sequence), UNIQUE(session_id,id)
);
CREATE TABLE decisionlab_tracking_v1.actions (
 id uuid PRIMARY KEY, session_id uuid NOT NULL, round_id uuid, participation_id uuid NOT NULL,
 received_at timestamptz NOT NULL, data jsonb NOT NULL,
 FOREIGN KEY(session_id,participation_id) REFERENCES decisionlab_tracking_v1.participations(session_id,id),
 FOREIGN KEY(session_id,round_id) REFERENCES decisionlab_tracking_v1.rounds(session_id,id)
);
CREATE TABLE decisionlab_tracking_v1.events (
 id uuid PRIMARY KEY, session_id uuid NOT NULL REFERENCES decisionlab_tracking_v1.sessions(id),
 round_id uuid, participation_id uuid, received_at timestamptz NOT NULL, data jsonb NOT NULL,
 FOREIGN KEY(session_id,participation_id) REFERENCES decisionlab_tracking_v1.participations(session_id,id),
 FOREIGN KEY(session_id,round_id) REFERENCES decisionlab_tracking_v1.rounds(session_id,id)
);
CREATE TABLE decisionlab_tracking_v1.outcomes (
 session_id uuid NOT NULL, round_id uuid NOT NULL, participation_id uuid NOT NULL, data jsonb NOT NULL,
 PRIMARY KEY(round_id,participation_id),
 FOREIGN KEY(session_id,participation_id) REFERENCES decisionlab_tracking_v1.participations(session_id,id),
 FOREIGN KEY(session_id,round_id) REFERENCES decisionlab_tracking_v1.rounds(session_id,id)
);
CREATE TABLE decisionlab_tracking_v1.operations (
 id uuid PRIMARY KEY, scope text NOT NULL, digest text NOT NULL, result jsonb NOT NULL,
 committed_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX platform_sessions_created ON decisionlab_tracking_v1.sessions(created_at DESC);
CREATE INDEX platform_participations_person ON decisionlab_tracking_v1.participations(participant_id);
CREATE INDEX platform_actions_session ON decisionlab_tracking_v1.actions(session_id,received_at);
CREATE INDEX platform_events_session ON decisionlab_tracking_v1.events(session_id,received_at);
