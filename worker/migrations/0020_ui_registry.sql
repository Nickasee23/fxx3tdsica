-- 0020: единый реестр плиток и разделов (только добавление таблиц и индексов).
-- Начальные значения лежат в коде (worker/src/registry-defaults.js); здесь хранятся ТОЛЬКО правки владельца и новые плитки.
-- NULL в колонке = «как в коде по умолчанию». Мягкое удаление: deleted_at.
CREATE TABLE IF NOT EXISTS ui_tiles (
  id TEXT PRIMARY KEY,                 -- «группа/ключ», у своих плиток «custom/<код>»
  grp TEXT NOT NULL,
  custom INTEGER NOT NULL DEFAULT 0,
  title TEXT, caption TEXT, icon TEXT, icon_color TEXT, icon_bg TEXT,
  image_media_id INTEGER,
  to_path TEXT,                        -- адрес страницы (#/...) или https-ссылка
  items TEXT,                          -- JSON-массив пунктов карточки главной
  body TEXT,                           -- текст страницы раздела (Markdown)
  sort INTEGER,
  visible INTEGER,                     -- 1/0
  owner_only INTEGER,                  -- 1 = только главный администратор (проверяется на сервере)
  roles TEXT,                          -- JSON-массив id ролей; пусто = как по умолчанию
  deleted_at TEXT,
  updated_by INTEGER,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_ui_tiles_grp ON ui_tiles(grp);
CREATE TABLE IF NOT EXISTS ui_tiles_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tile_id TEXT NOT NULL,
  snapshot TEXT NOT NULL,              -- прежняя строка ui_tiles (JSON) или {"__none":1}, если строки не было
  action TEXT,
  saved_by INTEGER,
  saved_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_ui_tiles_history_tile ON ui_tiles_history(tile_id, id);
