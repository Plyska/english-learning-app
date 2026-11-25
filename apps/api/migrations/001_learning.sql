CREATE TABLE collections (
  id uuid PRIMARY KEY,
  title text NOT NULL CHECK (length(btrim(title)) > 0),
  description text NOT NULL DEFAULT '',
  enabled_directions text[] NOT NULL CHECK (cardinality(enabled_directions) > 0 AND enabled_directions <@ ARRAY['en-to-uk', 'uk-to-en']::text[]),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE vocabulary_words (
  id uuid PRIMARY KEY,
  english text NOT NULL CHECK (length(btrim(english)) > 0),
  ukrainian text NOT NULL CHECK (length(btrim(ukrainian)) > 0),
  example_en text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE word_sources (
  id uuid PRIMARY KEY,
  word_id uuid NOT NULL REFERENCES vocabulary_words(id) ON DELETE CASCADE,
  source jsonb NOT NULL CHECK (jsonb_typeof(source) = 'object'),
  UNIQUE (word_id, source)
);

CREATE TABLE vocabulary_progress (
  word_id uuid PRIMARY KEY REFERENCES vocabulary_words(id) ON DELETE CASCADE,
  stage smallint NOT NULL CHECK (stage BETWEEN 0 AND 5),
  due_at timestamptz,
  last_reviewed_at timestamptz,
  review_count integer NOT NULL CHECK (review_count >= 0),
  lapses integer NOT NULL CHECK (lapses >= 0)
);

CREATE TABLE cards (
  id uuid PRIMARY KEY,
  collection_id uuid NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  word_id uuid REFERENCES vocabulary_words(id) ON DELETE SET NULL,
  english text NOT NULL CHECK (length(btrim(english)) > 0),
  ukrainian text NOT NULL CHECK (length(btrim(ukrainian)) > 0),
  accepted_answers jsonb NOT NULL CHECK (jsonb_typeof(accepted_answers) = 'object'),
  example_en text,
  example_uk text,
  note text,
  tags text[] NOT NULL DEFAULT '{}',
  content_version integer NOT NULL CHECK (content_version > 0),
  source jsonb CHECK (source IS NULL OR jsonb_typeof(source) = 'object')
);
CREATE INDEX cards_collection_id_idx ON cards(collection_id);

CREATE TABLE card_progress (
  card_id uuid NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('en-to-uk', 'uk-to-en')),
  stage smallint NOT NULL CHECK (stage BETWEEN 0 AND 5),
  due_at timestamptz,
  last_reviewed_at timestamptz,
  review_count integer NOT NULL CHECK (review_count >= 0),
  lapses integer NOT NULL CHECK (lapses >= 0),
  content_version integer NOT NULL CHECK (content_version > 0),
  PRIMARY KEY (card_id, direction)
);
CREATE INDEX card_progress_due_at_idx ON card_progress(due_at) WHERE due_at IS NOT NULL;

CREATE TABLE study_sessions (
  id uuid PRIMARY KEY,
  collection_id uuid REFERENCES collections(id) ON DELETE SET NULL,
  queue jsonb NOT NULL CHECK (jsonb_typeof(queue) = 'array'),
  current_index integer NOT NULL CHECK (current_index >= 0 AND current_index <= jsonb_array_length(queue)),
  mode text NOT NULL CHECK (mode IN ('browse', 'review', 'written')),
  started_at timestamptz NOT NULL,
  completed_at timestamptz
);

-- Keep historical IDs after cards or collections are deleted.
CREATE TABLE review_events (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL,
  card_id uuid NOT NULL,
  collection_id uuid NOT NULL,
  direction text NOT NULL CHECK (direction IN ('en-to-uk', 'uk-to-en')),
  mode text NOT NULL CHECK (mode IN ('review', 'written')),
  result text NOT NULL CHECK (result IN ('correct', 'incorrect')),
  reviewed_at timestamptz NOT NULL,
  local_date date NOT NULL,
  time_zone text NOT NULL,
  duration_ms integer NOT NULL CHECK (duration_ms >= 0),
  schedule_changed boolean NOT NULL
);
CREATE INDEX review_events_local_date_idx ON review_events(local_date);

CREATE TABLE songs (
  id uuid PRIMARY KEY,
  title text NOT NULL DEFAULT '',
  artist text NOT NULL DEFAULT '',
  spotify_url text,
  lyrics text NOT NULL CHECK (length(btrim(lyrics)) > 0),
  lyrics_hash text NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE song_analyses (
  id uuid PRIMARY KEY,
  song_id uuid NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  lyrics_hash text NOT NULL,
  level text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('standard', 'deep')),
  model text NOT NULL,
  prompt_version text NOT NULL,
  schema_version integer NOT NULL CHECK (schema_version > 0),
  created_at timestamptz NOT NULL,
  analysis jsonb NOT NULL CHECK (jsonb_typeof(analysis) = 'object')
);
CREATE INDEX song_analyses_song_id_idx ON song_analyses(song_id);

CREATE TABLE song_chat_messages (
  id uuid PRIMARY KEY,
  analysis_id uuid NOT NULL REFERENCES song_analyses(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  message text NOT NULL CHECK (length(btrim(message)) > 0),
  created_at timestamptz NOT NULL
);

CREATE TABLE preferences (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  theme text NOT NULL CHECK (theme IN ('light', 'dark')),
  level text NOT NULL,
  daily_goal integer NOT NULL CHECK (daily_goal > 0),
  time_zone text NOT NULL,
  default_direction text NOT NULL CHECK (default_direction IN ('en-to-uk', 'uk-to-en', 'both'))
);
