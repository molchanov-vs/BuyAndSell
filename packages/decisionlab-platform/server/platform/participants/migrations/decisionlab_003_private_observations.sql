-- Deliberately outside the research schema and all CSV projections.
CREATE TABLE platform_private_observations (
 action_id uuid PRIMARY KEY REFERENCES decisionlab_tracking_v1.actions(id),
 session_id uuid NOT NULL REFERENCES decisionlab_tracking_v1.sessions(id),
 encrypted_content text NOT NULL
);
CREATE INDEX platform_private_observations_session ON platform_private_observations(session_id);
