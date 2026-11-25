ALTER TABLE songs DROP CONSTRAINT songs_lyrics_check;
ALTER TABLE songs ADD CONSTRAINT songs_material_check CHECK (length(btrim(lyrics)) > 0 OR (spotify_url IS NOT NULL AND length(btrim(spotify_url)) > 0));
ALTER TABLE songs ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK (revision > 0);

ALTER TABLE song_analyses ADD COLUMN lyrics_snapshot text;
UPDATE song_analyses AS analysis
SET lyrics_snapshot = song.lyrics
FROM songs AS song
WHERE analysis.song_id = song.id AND analysis.lyrics_hash = song.lyrics_hash;
