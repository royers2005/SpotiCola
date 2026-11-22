CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, salt TEXT NOT NULL, password_hash TEXT NOT NULL, created INTEGER NOT NULL, enabled INTEGER NOT NULL DEFAULT 1);
CREATE TABLE user_sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
CREATE INDEX user_sessions_user ON user_sessions(user_id,expires);
ALTER TABLE rooms ADD COLUMN user_id TEXT REFERENCES users(id);
ALTER TABLE rooms ADD COLUMN player_token_hash TEXT;
ALTER TABLE rooms ADD COLUMN player_seen INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rooms ADD COLUMN player_name TEXT;
CREATE INDEX rooms_user ON rooms(user_id,expires);
