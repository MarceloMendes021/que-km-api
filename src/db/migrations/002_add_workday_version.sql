ALTER TABLE workdays
  ADD COLUMN version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE workdays
  ADD CONSTRAINT workdays_version_positive CHECK (version >= 1);
