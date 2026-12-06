-- ТЗ 06.12 (п. 3): ручная правка отправлений главным администратором — черновик от версии, журнал правок, откат.
ALTER TABLE schedule_versions ADD COLUMN parent_id INTEGER;
CREATE TABLE IF NOT EXISTS schedule_edits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version_id INTEGER NOT NULL,
  day TEXT NOT NULL, track TEXT NOT NULL, station TEXT NOT NULL,
  old_sec INTEGER, new_sec INTEGER, note TEXT,
  author_id INTEGER, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_schedule_edits_version ON schedule_edits(version_id, id);
