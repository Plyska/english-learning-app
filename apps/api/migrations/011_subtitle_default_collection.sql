ALTER TABLE subtitle_settings
  ADD COLUMN default_collection_id uuid REFERENCES collections(id) ON DELETE SET NULL;
