CREATE TABLE subtitle_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  collection_id uuid REFERENCES collections(id) ON DELETE SET NULL,
  include_cue boolean NOT NULL DEFAULT true
);
