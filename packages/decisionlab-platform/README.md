# @decisionlab/platform 0.1.0

Общие профиль, карточки, кабинет ведущего, устройства и постоянный журнал DecisionLab.
Первый адаптер — BuyAndSell. React 18, Express 4, Socket.IO 4, Node >=22.13.

## Подключение другой игры

Это один npm-пакет с серверным и клиентским входами. Он не импортирует BuyAndSell.
Из каталога новой игры можно установить `npm install ../BuyAndSell/packages/decisionlab-platform`
и добавить ту же зависимость в её клиент. Для фиксированного выпуска:

```sh
npm pack ./packages/decisionlab-platform --pack-destination /tmp
# В другой игре и её клиенте:
npm install /tmp/decisionlab-platform-0.1.0.tgz
```

React, React DOM и Socket.IO client предоставляет приложение. Для локальной file-зависимости
в Vite настройте `resolve.dedupe: ['react', 'react-dom']`.

```js
import { createPlatform, createCoordinator, getSessionToken } from '@decisionlab/platform';
const platform = await createPlatform({ gameId: 'my-game', serverId: 'classroom-1' });
const coordinator = createCoordinator({
  engine, adapter, store: platform.tracking,
  onState: publishCommittedState,
});
platform.install(app, io, {
  origin: () => 'http://192.168.1.10:3000',
  canReload: () => safePhase() && !coordinator.status().paused,
});
// На подключении и перед каждым действием:
const person = await platform.participants.authenticate(getSessionToken(socket.handshake.headers.cookie));
// actor берётся только из person.id. Дубли управляющих соединений запрещает адаптер.
// На остановке: await coordinator.idle(); await platform.close();
```

В React используйте `PlayerGate`, `TeacherGate`, `TrackingNotice`, `installGameCommands`
из `@decisionlab/platform/client`. Сокет создаётся с `autoConnect:false`.
`PlayerGate` передаёт подтверждённого `participant` через render callback. Только после этого
игра подключает сокет и запрашивает участие. `TeacherGate` сам выполняет серверный вход
и `join_as_teacher`. Показывайте `TrackingNotice` всем участникам и ведущему.
`installGameCommands` — клиентский транспорт команд BuyAndSell; для других названий событий
адаптируйте конфигурацию `actionEvents` / `teacherEvents` либо используйте такой же контракт.

## Контракт адаптера

- `engine.snapshot()` и `engine.restore(snapshot)` копируют всё авторитетное состояние.
- `adapter.prepare({before,after,command,result})` синхронно создаёт `{next,batch}` без побочных эффектов.
- `adapter.accept(projection)` принимает подготовленный контекст после коммита.
- `adapter.context(actor)` выдаёт `{session_id,round_id,step_id}` для отправки клиенту.
- `adapter.recover(pending)` при необходимости возвращает отдельные `{after,projection,batch}`
  для восстановления таймера после сбоя; повтор использует тот же подготовленный результат.
- Вызов `coordinator.execute(command, mutate, onCommit, authorize)` сериализован.
  `mutate` синхронный; `authorize` проверяет сессию при выполнении команды в очереди.
  Команда содержит UUID `id`, `type`, проверенного `actor`, `payload`, `context`.
- Клиент повторяет один `id` с тем же содержимым до подтверждения. Повтор с другим содержимым
  отклоняется. Проверку устаревшего контекста выполняйте внутри `mutate`, после проверки повтора.
- `batch` содержит массивы `sessions`, `participations`, `rounds`, `actions`, `events`, `outcomes`.
  Общая БД добавляет метаданные профиля, считает номер участия и создаёт экспорт.
  Формат объектов показан в `server/tracking/store.js` и адаптере BuyAndSell.
- Любой `data` — явный список разрешённых полей адаптера. Не передавайте туда сырые payload,
  снимок движка, имя, никнейм, UUID профиля или секреты. Взаимосвязи используют participation ID.
- Необязательные `privateObservations` содержат `actionId`, `sessionId`, `data`.
  Модуль шифрует их отдельно; стандартные экспорты эту таблицу не читают.
- Перед рассылкой состояния завершается одна транзакция. При ошибке сохраняются исходные
  batch и снимок, включается блокировка ввода. `retry()` повторяет прежнюю операцию.
  При утрате PostgreSQL lease нужен перезапуск. Таймеры/боты вызывают `coordinator.defer`.
- Перезапуск помечает открытые раунды `aborted`, занятия `interrupted` только для этой пары
  `gameId/serverId`. Восстановление активной партии после перезапуска в v0.1 не предусмотрено.

Транспорт BuyAndSell и его адаптер находятся в `server/games/buy-and-sell/` приложения.
Они показывают обработку карточной личности, ботов, переговоров, опросов и пауз.

## База и совместимость

Без `DATABASE_URL` используется постоянная PGlite в `PROFILE_DATA_DIR` (по умолчанию
`.local-data/participants` относительно каталога запуска). Открывать её может один процесс.
Ключ создаётся один раз в соседнем файле `participants.access-key` с правами 0600.
PGlite подходит для отдельной локальной установки; общая БД нескольких игр — PostgreSQL.

Для общего реестра у всех игр должны совпадать `DATABASE_URL` и **существующий**
`PARTICIPANT_ACCESS_KEY` (64 hex-символа = 32 байта). Подключение PostgreSQL без ключа запрещено.
Не создавайте новый ключ для существующих карточек. `TRACKING_SERVER_ID` должен оставаться
стабильным между перезапусками и отличаться у одновременно работающих экземпляров одной игры.
В production обязательны PostgreSQL, HTTPS и отдельный пароль ведущего длиной от 12 символов.

Миграции применяются при запуске одной транзакцией и используют общий журнал
`participant_migrations`. Миграция v2 извлекает год из прежней даты рождения, сохраняет UUID,
QR, короткие коды и сессии. Старые поля не удаляются автоматически; новые профили записывают
только имя, год рождения, никнейм. Новые журналы никогда не копируют старые приватные поля.

**До миграции рабочей общей БД обновите регистрацию остальных игр до profile_version=2.**
Старая регистрация v1 будет отклонена ограничением БД. Поддержка чтения старых карточек
не означает, что старые серверы и их CSV автоматически перешли на новый контракт.
Сделайте резервную копию БД и отдельно сохраните ключ. Миграцию рабочей инфраструктуры,
удаление прежних персональных полей и перенос исторических JSONL выполняют отдельно.

`research_id` совместим с Risk/Doroga: первые 32 hex HMAC-SHA256 с байтами общего ключа
и сообщением `research:risk:v1:<participant_uuid>`. Версия `decisionlab-v1`.
Слово `risk` в этом алгоритме нельзя менять. Это псевдонимизация, не анонимизация.

## HTTP и доступ

- `/api/participants`: register, login, me, me/nickname, logout; HttpOnly cookie 7 дней.
- `/api/teacher`: login, logout, session; серверная cookie 8 часов.
- `/api/teacher/participants`: список, поиск, `/:id/card`, `/:id/card/replace`.
- `/api/teacher/tablets`: состояние устройств; `/api/teacher/tablets/reload` — безопасное обновление.
- `/api/teacher/game-data?gameId=&status=&from=&to=&offset=`: архив, страницы по 50 занятий.
- `/api/teacher/game-data/:id`: записи участие × раунд.
- `/api/teacher/game-data/:id/export?table=rounds|actions|events`: CSV с BOM и защитой формул.
- `/api/teacher/game-data/:id/private-observations`: отдельный доступ ведущего к свободным ответам.

Пишущие HTTP-запросы используют `X-MindLab-Client: onboarding` либо `teacher`.
Регистрация принимает только firstName, birthYear, nickname, registrationId. registrationId —
32 случайных байта в hex; повтор с теми же данными в течение 15 минут возвращает ту же анкету.
Год проверяется по текущему году Asia/Nicosia. Имя — латиницей; никнейм — прежние русские правила
и четыре случайных предложения. Секреты карточек не попадают в URL query: QR использует fragment.

## Данные и проверка

В экспорт входят исследовательский ID, возраст в календарном году с точностью `year`, версии,
условия, действия, исходы, выбранное и применённое значения, источники и флаги качества.
Клиентское время — сообщение браузера от кадра показа; оно не измеряет внимание.
Открытые/прерванные раунды имеют статус, отсутствие ответа не подменяется нулём.

BuyAndSell сохраняет накопленную выгоду как `cumulative_benefit`; в тренировочном сценарии
`ranking_enabled=false`. После сбоя записи восстановленный активный раунд остаётся на обычной
паузе ведущего с прежним запасом времени. Имена и свободный текст доступны только в предусмотренных
частных интерфейсах; старый JSONL logger больше не подключён.

Тесты приложения проверяют миграцию v1, карточки, авторизацию, одинаковую личность при переподключении,
переговоры и рынок, частные опросы, повтор после потерянного коммита, таймер и изоляцию восстановления.
Реальные данные для тестирования не нужны. Перед занятием отдельно проверьте камеру, печать карточки
и повторный вход на целевых планшетах.
