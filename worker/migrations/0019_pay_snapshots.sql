-- Снимки закрытых месяцев зарплаты (ТЗ 06.12 / Ник): закрытый месяц показывается из снимка по правилам на момент закрытия.
-- Только добавление. Каждое закрытие = новая версия; повторное открытие меняет только статус последней версии, история остаётся.
CREATE TABLE IF NOT EXISTS pay_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month TEXT NOT NULL,                     -- YYYY-MM
  version INTEGER NOT NULL,                -- 1, 2, 3 … по сотруднику и месяцу
  status TEXT NOT NULL DEFAULT 'closed' CHECK (status IN ('closed','reopened')),
  formula_version TEXT,                    -- версия формул на момент закрытия
  data TEXT NOT NULL,                      -- {input, result, slip, profile}
  closed_by INTEGER, closed_at TEXT,
  reopened_by INTEGER, reopened_at TEXT, reopen_note TEXT,
  UNIQUE (user_id, month, version)
);
CREATE INDEX IF NOT EXISTS idx_pay_snapshots_user ON pay_snapshots(user_id, month, version);
