CREATE TABLE password_collaborator_invite (
  token_hash TEXT PRIMARY KEY NOT NULL,
  collaborator_id INTEGER NOT NULL REFERENCES collaborator(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX password_collaborator_invite_collaborator_idx ON password_collaborator_invite(collaborator_id);
