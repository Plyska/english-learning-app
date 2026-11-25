ALTER TABLE flashcard_sessions
  ADD COLUMN mode text NOT NULL DEFAULT 'cards' CHECK (mode IN ('cards', 'written')),
  ADD COLUMN scope text NOT NULL DEFAULT 'all' CHECK (scope IN ('all', 'due')),
  ADD COLUMN ended_early boolean NOT NULL DEFAULT false;

ALTER TABLE flashcard_session_cards
  ADD COLUMN answer_text text,
  ADD COLUMN overridden boolean NOT NULL DEFAULT false,
  ADD COLUMN saved_alternative boolean NOT NULL DEFAULT false;
