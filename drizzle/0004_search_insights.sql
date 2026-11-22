CREATE TABLE search_events (id TEXT PRIMARY KEY, at INTEGER NOT NULL, user_id TEXT REFERENCES users(id), room_id TEXT NOT NULL, query TEXT NOT NULL, normalized TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'pending', status_code INTEGER NOT NULL DEFAULT 0, error_code TEXT, api_id TEXT, api_slot TEXT, api_attempts INTEGER NOT NULL DEFAULT 0, result_count INTEGER NOT NULL DEFAULT 0, duration_ms INTEGER NOT NULL DEFAULT 0, cache_key TEXT);
CREATE INDEX search_events_at ON search_events(at);
CREATE INDEX search_events_client_api ON search_events(user_id,api_id,at);
CREATE INDEX search_events_term ON search_events(normalized,at);
CREATE TABLE search_cache (cache_key TEXT PRIMARY KEY, query TEXT NOT NULL, normalized TEXT NOT NULL, api_id TEXT NOT NULL, api_slot TEXT NOT NULL, project_label TEXT NOT NULL, results TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, last_used INTEGER NOT NULL, hits INTEGER NOT NULL DEFAULT 0);
CREATE INDEX search_cache_expires ON search_cache(expires);
ALTER TABLE api_usage ADD COLUMN search_id TEXT REFERENCES search_events(id);
CREATE INDEX api_usage_search ON api_usage(search_id,api_id);
