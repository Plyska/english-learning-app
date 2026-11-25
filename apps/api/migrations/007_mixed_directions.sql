ALTER TABLE flashcard_sessions ADD COLUMN direction_mode text NOT NULL DEFAULT 'single'
  CHECK (direction_mode IN ('single', 'mixed'));

ALTER TABLE flashcard_session_cards ADD COLUMN direction text;
UPDATE flashcard_session_cards AS entry
SET direction = COALESCE(
  (SELECT event.direction FROM review_events AS event WHERE event.id = entry.response_id),
  session.direction
)
FROM flashcard_sessions AS session WHERE session.id = entry.session_id;
ALTER TABLE flashcard_session_cards ALTER COLUMN direction SET NOT NULL;
ALTER TABLE flashcard_session_cards ADD CONSTRAINT flashcard_session_cards_direction_check
  CHECK (direction IN ('en-to-uk', 'uk-to-en'));
ALTER TABLE flashcard_session_cards DROP CONSTRAINT flashcard_session_cards_pkey;
ALTER TABLE flashcard_session_cards ADD PRIMARY KEY (session_id, round, card_id, direction);
