// Единый реестр плиток и разделов: НАЧАЛЬНЫЕ значения (то, что раньше было записано прямо в коде страниц).
// Чистый модуль без зависимостей: его читают и воркер (слияние с изменениями владельца из D1), и сайт (запасной вариант, если API недоступен).
// Новый раздел в коде = новая строка здесь: он сам появится в админке («Плитки и разделы»), редактировать его можно сразу.
//
// Поля: id = «группа/ключ»; group; sub (подгруппа в админке); title; caption (подпись 2–3 слова); icon; to (адрес страницы, hash-маршрут);
// items (пункты на карточке главной); gate (кто видит по умолчанию): any | owner | section:<код> | perm:<право>|<право>
// owner_only — только владелец (проверяется и на сервере). protect — нельзя скрыть/удалить (чтобы не потерять доступ к админке).
export const GROUPS = [
  { id: 'home', title: 'Главная' },
  { id: 'metro', title: 'Метрополитен' },
  { id: 'volunteer', title: 'Волонтёрство' },
  { id: 'football', title: 'Футбол: плитки матча' },
  { id: 'safety', title: 'Охрана труда' },
  { id: 'admin', title: 'Администрирование' },
];

const t = (group, key, title, icon, caption, extra = {}) => ({ id: `${group}/${key}`, group, key, title, icon, caption, to: extra.to ?? null, ...extra });

export const REGISTRY_DEFAULTS = [
  // ---- Главная (карточки после входа) ----
  t('home', 'metro', 'Метрополитен', 'train', 'Рабочие материалы', { to: '/metro', gate: 'section:metro', items: ['Инструкции', 'Тесты', 'Билеты'] }),
  t('home', 'football', 'Волонтёрство', 'volunteer', 'Футбол, хоккей, баскетбол', { to: '/volunteer', gate: 'section:football', items: ['Футбол', 'Хоккей', 'Баскетбол'] }),
  t('home', 'dark', 'Проект Тьма', 'flashlight', 'Закрытый проект', { to: '/dark', gate: 'owner', owner_only: true, items: [] }),
  t('home', 'admin', 'Администрирование', 'gear', 'Настройки сайта', { to: '/admin', gate: 'section:admin', protect: true, items: ['Пользователи и доступ', 'Материалы и вопросы', 'Оформление'] }),

  // ---- Метрополитен ----
  t('metro', 'library', 'Инструкции', 'book', 'Документы и поиск', { to: '/metro/library' }),
  t('metro', 'testing', 'Тестирование', 'check', 'Проверка знаний', { to: '/metro/testing' }),
  t('metro', 'tickets', 'Билеты к экзамену', 'ticket', 'Подготовка к экзамену', { to: '/metro/tickets' }),
  t('metro', 'videos', 'Видеотека', 'play', 'Видео и ролики', { to: '/metro/videos' }),
  t('metro', 'memos', 'Памятки', 'note', 'Короткие правила', { to: '/metro/memos' }),
  t('metro', 'shifts', 'Расчёт смен', 'calendar', 'Сколько и когда я работал', { to: '/metro/shifts' }),
  t('metro', 'pay', 'Расчёт зарплаты', 'cash', 'Из чего сложилась сумма', { to: '/metro/pay' }),
  t('metro', 'explain', 'Разъяснения смен', 'route', 'План рабочего дня по коду', { to: '/metro/explain' }),
  t('metro', 'schedule', 'Схема и расписание', 'train', 'Поезда на линии и табло станций', { to: '/metro/schedule' }),
  t('metro', 'cabinet', 'Личный кабинет машиниста', 'user', 'Мои данные, статистика, квартал', { to: '/metro/cabinet' }),
  t('metro', 'extra', 'Дополнительная смена', 'calendar', 'Сколько добавит выход в выходной', { to: '/metro/extra' }),
  t('metro', 'about', 'О метрополитене', 'info', 'Линия, станции, подвижной состав', { to: '/metro/about' }),
  t('metro', 'safety', 'Охрана труда и первая помощь', 'shield2', 'Материалы по категориям', { to: '/metro/safety' }),
  t('metro', 'section/dispatcher', 'Нарядчик', 'list', 'Раздел готовится', { to: '/metro/section/dispatcher', page: true }),
  t('metro', 'section/union', 'Профсоюз', 'users', 'Раздел готовится', { to: '/metro/section/union', page: true }),
  t('metro', 'section/senior', 'Старший машинист', 'star', 'Раздел готовится', { to: '/metro/section/senior', page: true }),
  t('metro', 'section/instructor', 'Машинист-инструктор', 'book', 'Раздел готовится', { to: '/metro/section/instructor', page: true }),
  t('metro', 'section/contacts', 'Контакты и общение', 'chat', 'Раздел готовится', { to: '/metro/section/contacts', page: true }),
  t('metro', 'section/interactive', 'Интерактивная игра', 'qrcode', 'Раздел готовится', { to: '/metro/section/interactive', page: true }),
  t('metro', 'section/soon', 'Скоро', 'hourglass', 'Скоро', { to: '/metro/section/soon', page: true }),

  // ---- Волонтёрство ----
  t('volunteer', 'football', 'Футбол', 'ball', 'Матчи, обучение, тесты', { to: '/volunteer/football', gate: 'section:football' }),
  t('volunteer', 'hockey', 'Хоккей', 'hockey', 'Раздел готовится', { to: '/volunteer/hockey', page: true }),
  t('volunteer', 'basketball', 'Баскетбол', 'basket', 'Раздел готовится', { to: '/volunteer/basketball', page: true }),

  // ---- Футбол: плитки внутри матча (условия показа — в коде страницы матча: результаты видит супервайзер, готовность — тимлидер) ----
  t('football', 'info', 'Информация', 'info', 'Важное о матче'),
  t('football', 'lessons', 'Обучение', 'book', 'Уроки позиции'),
  t('football', 'videos', 'Видеотека', 'play', 'Видео и ролики'),
  t('football', 'tests', 'Тестирование', 'check', 'Проверка знаний'),
  t('football', 'faq', 'Вопросы и ответы', 'chat', 'Частые вопросы'),
  t('football', 'results', 'Результаты позиции', 'chart', 'Баллы и ответы'),
  t('football', 'forecast', 'Прогноз', 'chart', 'Прогноз по матчу'),
  t('football', 'handbook', 'Справочник позиции', 'book', 'Что и как делать'),
  t('football', 'myshift', 'Моя смена на Арене', 'pin', 'Время и место'),
  t('football', 'ready', 'Готовность', 'check', 'Отметка позиции'),

  // ---- Охрана труда ----
  t('safety', 'labor', 'Охрана труда', 'shield2', 'Правила и нормы', { to: '/metro/safety/labor' }),
  t('safety', 'electric', 'Электробезопасность', 'bulb', 'Допуски и правила', { to: '/metro/safety/electric' }),
  t('safety', 'firstaid', 'Первая помощь', 'heart', 'Помощь до врача', { to: '/metro/safety/firstaid' }),

  // ---- Администрирование (права на каждую плитку — как были) ----
  ...[
    ['Сайт', 'users', 'Пользователи и доступ', 'users', 'Люди и доступ', 'perm:admin.users|football.assign'],
    ['Сайт', 'roles', 'Роли и права', 'shield', 'Права ролей', 'perm:admin.users'],
    ['Сайт', 'password-requests', 'Запросы на восстановление', 'shield', 'Сброс пароля', 'owner'],
    ['Сайт', 'site', 'Название, главная, вход, значок', 'home', 'Главная и вход', 'perm:admin.design'],
    ['Сайт', 'design', 'Оформление', 'image', 'Тема и фоны', 'perm:admin.design'],
    ['Сайт', 'registry', 'Плитки и разделы', 'tree', 'Названия и картинки', 'perm:admin.design'],
    ['Сайт', 'settings-all', 'Тексты и справочники', 'list', 'Заголовки, футер, списки', 'perm:admin.design'],
    ['Сайт', 'holidays', 'Праздничные темы', 'spark', 'Праздничное оформление', 'perm:admin.design'],
    ['Сайт', 'music', 'Музыка', 'volume', 'Фоновая музыка', 'perm:admin.design'],
    ['Сайт', 'structure', 'Структура сайта', 'tree', 'Разделы и страницы', 'perm:site.structure|admin.design'],
    ['Сайт', 'media', 'Медиатека', 'image', 'Файлы и фото', 'perm:admin.media'],
    ['Сайт', 'results', 'Результаты и отчёты', 'chart', 'Отчёты и баллы', 'perm:metro.results|football.results'],
    ['Сайт', 'feedback', 'Сообщения о неточностях', 'msg', 'Замечания пользователей', 'perm:metro.edit|football.edit'],
    ['Сайт', 'ai', 'ИИ-помощник', 'spark', 'Помощник по текстам', 'perm:ai.use'],
    ['Сайт', 'help', 'Короткие инструкции', 'info', 'Подсказки по работе', 'any'],
    ['Метро', 'metro', 'Инструкции и материалы', 'train', 'Материалы и документы', 'perm:metro.edit'],
    ['Метро', 'metro/synonyms', 'Поиск инструкций: синонимы', 'search', 'Слова для поиска', 'perm:metro.edit'],
    ['Метро', 'metro/changes', 'Изменения инструкций', 'history', 'Что поменялось', 'perm:metro.edit'],
    ['Метро', 'topics', 'Темы, связи и покрытие', 'folder', 'Темы и связи', 'perm:metro.edit'],
    ['Метро', 'metro/tests', 'Тесты', 'check', 'Вопросы и тесты', 'perm:metro.edit'],
    ['Метро', 'metro/repeat', 'Повторение дня', 'calendar', 'Карточки повторения', 'perm:metro.edit'],
    ['Метро', 'metro/shifts', 'Справочник смен, переходы, разъяснения', 'calendar', 'Смены и раскладки', 'perm:metro.edit'],
    ['Метро', 'metro/shifts?tab=import', 'Исходные фото и «баранки»', 'image', 'Фото и баранки', 'perm:metro.edit'],
    ['Метро', 'metro/pay', 'Табель и параметры расчёта', 'cash', 'Табель и расчёт', 'perm:pay.view|metro.edit'],
    ['Метро', 'metro/schedule', 'Расписание: версии, сверка, тип дня', 'train', 'Версии расписания', 'perm:metro.edit'],
    ['Метро', 'metro/training', 'Обучение: перечень отметок', 'check', 'Совещание, техучёба, упражнения', 'perm:metro.edit'],
    ['Футбол', 'football', 'Матчи, позиции, команды, волонтёры', 'stadium', 'Матчи и команды', 'perm:football.edit|football.assign'],
    ['Футбол', 'football/loyalty', 'Система лояльности', 'trophy', 'Баллы волонтёров', 'perm:football.edit|loyalty.manage'],
    ['Футбол', 'football/handbook', 'База данных тимлидеров', 'users', 'Справочник тимлидеров', 'perm:football.edit|football.handbook'],
  ].map(([sub, key, title, icon, caption, gate]) => t('admin', key, title, icon, caption, { sub, to: '/admin/' + key, gate, ...(key === 'registry' ? { protect: true } : {}) })),
];

export const DEFAULT_BY_ID = Object.fromEntries(REGISTRY_DEFAULTS.map((d, i) => [d.id, { ...d, sort: (i + 1) * 10 }]));

/** Короткий хэш начального списка: меняется при правке кода, чтобы кэш registry:all не ждал bump KV «cv». */
export function registryCodeOf(list) {
  const s = JSON.stringify((list || []).map((d) => [d.id, d.title, d.caption, d.icon, d.to, d.gate, d.page, d.owner_only, d.protect, d.sub, d.items]));
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}
export const REGISTRY_CODE = registryCodeOf(REGISTRY_DEFAULTS);
