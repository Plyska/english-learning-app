ALTER TABLE song_analyses ALTER COLUMN mode DROP NOT NULL;
ALTER TABLE song_analyses ALTER COLUMN prompt_version DROP NOT NULL;
ALTER TABLE song_analyses ADD COLUMN rejected_quotes integer NOT NULL DEFAULT 0 CHECK (rejected_quotes >= 0);
ALTER TABLE song_analyses ADD COLUMN request_hash text;
ALTER TABLE song_analyses ADD COLUMN legacy_hash text UNIQUE;
