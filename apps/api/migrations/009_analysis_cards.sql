-- Keep a context snapshot even if the original song or analysis is deleted.
CREATE TABLE card_song_sources (
  card_id uuid NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  analysis_id uuid NOT NULL,
  item_id text NOT NULL,
  source jsonb NOT NULL CHECK (jsonb_typeof(source) = 'object'),
  PRIMARY KEY (card_id, analysis_id, item_id)
);

-- A committed batch can be replayed after a lost response without writing again.
CREATE TABLE analysis_card_batches (
  id uuid PRIMARY KEY,
  request_hash text NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE flashcard_sessions ADD COLUMN selected_card_ids uuid[];
