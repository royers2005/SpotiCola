ALTER TABLE rooms ADD COLUMN started_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rooms ADD COLUMN paused_pos INTEGER;
ALTER TABLE users ADD COLUMN kiosk_pin_salt TEXT;
ALTER TABLE users ADD COLUMN kiosk_pin_hash TEXT;
CREATE TABLE screens (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, code TEXT UNIQUE, role TEXT NOT NULL DEFAULT 'tv', user_id TEXT REFERENCES users(id), room_id TEXT REFERENCES rooms(id), name TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '', muted INTEGER NOT NULL DEFAULT 1, source TEXT NOT NULL DEFAULT 'room', media_id TEXT, seen INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, error_code TEXT, error_at INTEGER NOT NULL DEFAULT 0);
CREATE INDEX screens_user ON screens(user_id);
CREATE INDEX screens_room ON screens(room_id);
