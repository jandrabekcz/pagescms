CREATE TABLE password_collaborator_reset (
  token_hash TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  collaborator_id INTEGER NOT NULL REFERENCES collaborator(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX password_collaborator_reset_user_idx ON password_collaborator_reset(user_id);
