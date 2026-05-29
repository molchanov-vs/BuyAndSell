# Buy & Sell

Классная multiplayer-игра про сделки между покупателями и продавцами. Первый активный сценарий:
`Training Mode: Buyer and Seller` с открытыми данными внутри пары.

Ученики подключаются с телефонов или планшетов на `/`, ведущий управляет занятием через
`/teacher`, общий экран открывается на `/dashboard`.

## Запуск

```bash
npm install
npm run build
npm run dev
```

Или одной командой:

```bash
./run.sh
```

После запуска:

- ученики: `http://localhost:3000/`
- ведущий: `http://localhost:3000/teacher`
- общий экран: `http://localhost:3000/dashboard`
- код ведущего по умолчанию: `1357`

## Сценарий 1

Источник сценария:
`/Users/molchanov/Documents/MindLab/scripts/04-scenario-1-training-mode-open-data.md`

Что реализовано:

- автоматическое распределение учеников на цифровые пары;
- роли `Buyer` и `Seller`;
- открытые данные внутри пары: максимум Buyer и минимум Seller видят оба игрока;
- допустимый диапазон цены от минимума Seller до максимума Buyer;
- фиксированный порядок хода: Buyer первым предлагает одну цену, Seller принимает или отклоняет;
- расчет выгоды Buyer и Seller;
- визуальная полоска распределения общего выигрыша;
- аналитика по раундам: динамика сделок, средняя цена, выгода Buyer/Seller и ключевые решения пар;
- Training Mode без общего рейтинга и без начисления монет в счет;
- панель ведущего с парами, статусами, настройками и подсказками;
- dashboard с прогрессом сделок и итоговой таблицей.

## Структура

- `server/index.js` - Express, Socket.IO, статика клиента и API.
- `server/games/buy-and-sell/` - состояние, правила и Socket.IO handlers игры.
- `server/platform/` - платформенные помощники.
- `client/src/main.jsx` - React-приложение для ученика, ведущего и dashboard.
- `client/src/styles.css` - визуальный слой.
- `data/level-1.json` - методические данные и ссылка на источник сценария 1.
- `/Users/molchanov/Documents/MindLab/scripts` - основной каталог скриптов/сценариев для игр.
- `data/level-1-settings.json` - изменяемые параметры сценария 1 для ручной настройки перед занятием.

## Ручная настройка сценария

Параметры из блока ведущего берутся из `data/level-1-settings.json`:

- `defaultSettings.roundsTotal` - выбранное количество раундов.
- `defaultSettings.buyerMax` - максимум Buyer.
- `defaultSettings.sellerMin` - минимум Seller.
- `defaultSettings.dealSeconds` - таймер раунда.
- `options.roundsTotal` и `options.dealSeconds` - варианты в выпадающих списках.
- `ranges.buyerMax` и `ranges.sellerMin` - допустимые границы числовых полей.

Если поправить файл вручную и обновить страницу ведущего, сервер перечитает JSON и применит значения, когда раунд не идет. Уже введенные ведущим настройки текущей сессии сохраняются при обновлении страницы; JSON используется как стартовый сетап и после сброса сессии.

## Проверка

```bash
npm test
npm run build
```
