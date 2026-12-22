-- How ready I am this morning, as a few 1 to 5 ratings (lib/readiness): {"focus":4,"calm":3,"patience":5}.
-- JSON, so a rating can be left out: not rated is missing, never a zero.
ALTER TABLE daily_reviews ADD COLUMN readiness TEXT CHECK (readiness IS NULL OR json_valid(readiness));
