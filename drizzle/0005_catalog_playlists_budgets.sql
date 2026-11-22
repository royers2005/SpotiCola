ALTER TABLE users ADD COLUMN daily_search_limit INTEGER;
CREATE TABLE catalog_videos (video_id TEXT PRIMARY KEY, title TEXT, channel TEXT, search_text TEXT NOT NULL DEFAULT '', duration TEXT, available INTEGER NOT NULL DEFAULT 1, embeddable INTEGER, metadata_at INTEGER NOT NULL DEFAULT 0, verified_at INTEGER NOT NULL DEFAULT 0);
CREATE TABLE catalog_items (user_id TEXT NOT NULL REFERENCES users(id), video_id TEXT NOT NULL REFERENCES catalog_videos(video_id), label TEXT, label_search TEXT NOT NULL DEFAULT '', added INTEGER NOT NULL, source TEXT NOT NULL, PRIMARY KEY(user_id,video_id));
CREATE INDEX catalog_items_user ON catalog_items(user_id,added);
CREATE TABLE user_playlists (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), youtube_id TEXT NOT NULL, name TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL, next_token TEXT, done INTEGER NOT NULL DEFAULT 0, pages INTEGER NOT NULL DEFAULT 0, skipped INTEGER NOT NULL DEFAULT 0, busy_until INTEGER NOT NULL DEFAULT 0, UNIQUE(user_id,youtube_id));
CREATE TABLE saved_playlist_items (playlist_id TEXT NOT NULL REFERENCES user_playlists(id), position INTEGER NOT NULL, video_id TEXT NOT NULL REFERENCES catalog_videos(video_id), PRIMARY KEY(playlist_id,position));
CREATE INDEX saved_playlist_video ON saved_playlist_items(video_id);
