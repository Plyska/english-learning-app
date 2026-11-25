CREATE TABLE flashcard_sessions (
  id uuid PRIMARY KEY,
  collection_id uuid NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('en-to-uk', 'uk-to-en')),
  round integer NOT NULL DEFAULT 1 CHECK (round > 0),
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX flashcard_sessions_active_idx ON flashcard_sessions(collection_id, started_at DESC) WHERE completed_at IS NULL;

CREATE TABLE flashcard_session_cards (
  session_id uuid NOT NULL REFERENCES flashcard_sessions(id) ON DELETE CASCADE,
  card_id uuid NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  round integer NOT NULL CHECK (round > 0),
  position integer NOT NULL CHECK (position >= 0),
  result text CHECK (result IN ('known', 'unknown')),
  response_id uuid UNIQUE,
  PRIMARY KEY (session_id, round, card_id),
  UNIQUE (session_id, round, position),
  CHECK ((result IS NULL) = (response_id IS NULL))
);
