ALTER TABLE rooms ADD COLUMN invite_token TEXT;
ALTER TABLE rooms ADD COLUMN invite_expires INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rooms ADD COLUMN invite_gen INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rooms ADD COLUMN guest_perms TEXT;
ALTER TABLE rooms ADD COLUMN kiosk_perms TEXT;
ALTER TABLE devices ADD COLUMN invite_gen INTEGER NOT NULL DEFAULT 0;
UPDATE rooms SET invite_token=lower(hex(randomblob(16))),invite_expires=expires,expires=253402300799999,guest_perms='{"skip":true,"select":true,"remove":true,"playback":true,"volume":true,"playlist":true}' WHERE expires>CAST(strftime('%s','now') AS INTEGER)*1000;
