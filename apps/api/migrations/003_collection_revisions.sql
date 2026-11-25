ALTER TABLE collections ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK (revision > 0);
ALTER TABLE cards ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK (revision > 0);
