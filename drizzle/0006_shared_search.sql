CREATE TABLE shared_search_results(normalized TEXT PRIMARY KEY,results TEXT NOT NULL,created INTEGER NOT NULL,expires INTEGER NOT NULL);
CREATE INDEX shared_search_expiry ON shared_search_results(expires);
INSERT INTO shared_search_results(normalized,results,created,expires) SELECT normalized,results,created,created+2505600000 FROM search_cache WHERE 1 ORDER BY created ON CONFLICT(normalized) DO UPDATE SET results=excluded.results,created=excluded.created,expires=excluded.expires WHERE excluded.created>shared_search_results.created;
