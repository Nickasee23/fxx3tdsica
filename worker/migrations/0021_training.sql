-- Отметки обучения в личном кабинете машиниста (личное, как смены).
-- Перечень правит владелец в админке; отметки (галочка + дата) хранятся по периоду: месяц, квартал или год.
CREATE TABLE IF NOT EXISTS training_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  period TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS training_marks (
  user_id INTEGER NOT NULL,
  item_id INTEGER NOT NULL,
  period_key TEXT NOT NULL,
  date TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, item_id, period_key)
);
CREATE INDEX IF NOT EXISTS idx_training_marks_user ON training_marks(user_id);

INSERT OR IGNORE INTO training_items (key, title, period, sort) VALUES
  ('meeting', 'Совещание', 'quarter', 10),
  ('emergency', 'Аварийные игры', 'quarter', 20),
  ('theory', 'Техучёба', 'month', 30),
  ('coupling', 'Сцепление с неисправным составом', 'year', 40),
  ('shoes', 'Отжатие башмаков токоприёмника', 'year', 50),
  ('autoblock', 'Езда на автоблокировке', 'year', 60),
  ('slope', 'Уклон', 'year', 70),
  ('climb', 'Встать на подъём', 'year', 80);
