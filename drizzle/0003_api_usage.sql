CREATE TABLE api_usage (id TEXT PRIMARY KEY, at INTEGER NOT NULL, user_id TEXT REFERENCES users(id), room_id TEXT NOT NULL, api_id TEXT NOT NULL, api_slot TEXT NOT NULL, project_label TEXT NOT NULL, operation TEXT NOT NULL, actual_call INTEGER NOT NULL, cache_hit INTEGER NOT NULL, status_code INTEGER NOT NULL, error_code TEXT, duration_ms INTEGER NOT NULL DEFAULT 0);
CREATE INDEX api_usage_at ON api_usage(at);
CREATE INDEX api_usage_client_api ON api_usage(user_id,api_id,at);
