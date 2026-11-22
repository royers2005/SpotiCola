ALTER TABLE rooms ADD COLUMN max_devices INTEGER NOT NULL DEFAULT 10;
CREATE TABLE devices (room TEXT NOT NULL REFERENCES rooms(id), token TEXT NOT NULL, seen INTEGER NOT NULL, PRIMARY KEY(room,token));
CREATE INDEX devices_room_seen ON devices(room,seen);
