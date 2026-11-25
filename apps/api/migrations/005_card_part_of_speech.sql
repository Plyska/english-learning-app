ALTER TABLE cards ADD COLUMN part_of_speech text
  CHECK (part_of_speech IN ('noun', 'adj', 'verb', 'phrase'));

-- Only classify existing cards when their old tags identify a single category.
UPDATE cards AS card
SET part_of_speech = inferred.part_of_speech
FROM (
  SELECT c.id, min(mapping.part_of_speech) AS part_of_speech
  FROM cards AS c
  CROSS JOIN LATERAL unnest(c.tags) AS tag(value)
  JOIN (VALUES
    ('noun', 'noun'),
    ('n.', 'noun'),
    ('adj', 'adj'),
    ('adj.', 'adj'),
    ('adjective', 'adj'),
    ('verb', 'verb'),
    ('v.', 'verb'),
    ('phrase', 'phrase'),
    ('expression', 'phrase'),
    ('linking phrase', 'phrase'),
    ('phrasal verb', 'phrase')
  ) AS mapping(tag, part_of_speech) ON lower(btrim(tag.value)) = mapping.tag
  GROUP BY c.id
  HAVING count(DISTINCT mapping.part_of_speech) = 1
) AS inferred
WHERE card.id = inferred.id;
