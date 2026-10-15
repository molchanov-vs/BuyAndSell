export const PROFILE_VERSION = 2;
export const CYPRUS_NICKNAMES = [
  'Халлуми на каникулах', 'Кот из Лимассола', 'Пафосный пеликан',
  'Фламинго в тапочках', 'Муфлон на самокате', 'Сонный мандарин',
  'Капитан Фраппе', 'Оливка с характером', 'Ларнакский лимон',
  'Троодосский йети', 'Загорелый осьминог', 'Кипрский непоседа',
  'Инжир в панамке', 'Арбуз из Пафоса', 'Котик у моря',
  'Черепаха на чилле', 'Мандариновый ниндзя', 'Халлуми в космосе',
  'Пляжный профессор', 'Лимонный капитан', 'Персик из Полиса',
  'Муфлон в шляпе', 'Фламинго на серфе', 'Пеликан в отпуске',
  'Оливковый сыщик', 'Никосийский кот', 'Солнечный геккон',
  'Арбузный адмирал', 'Кипрский сырник', 'Пафосный кактус',
  'Фраппе без спешки', 'Лимассольский лев', 'Морской мандарин',
  'Хитрый рожок', 'Кактус в панамке', 'Мятный муфлон',
];

export function pickNicknames(count = 4, random = Math.random) {
  const names = [...CYPRUS_NICKNAMES];
  for (let i = names.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [names[i], names[j]] = [names[j], names[i]];
  }
  return names.slice(0, count);
}

export function cyprusDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Nicosia', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (type) => parts.find((part) => part.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

const clean = (value) => typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/g, ' ') : '';
const latinName = /^[\p{Script=Latin}][\p{Script=Latin}\p{M}]*(?:[ '\u2019-][\p{Script=Latin}][\p{Script=Latin}\p{M}]*)*$/u;
const russianNickname = /^[А-Яа-яЁё0-9]+(?:[ -][А-Яа-яЁё0-9]+)*$/u;

export function validateNickname(value) {
  const nickname = clean(value);
  const valid = nickname.length >= 2 && nickname.length <= 30
    && russianNickname.test(nickname) && /[А-Яа-яЁё]/u.test(nickname);
  return { nickname, error: valid ? null : 'От 2 до 30 символов: русские буквы, цифры, пробелы и дефис.' };
}

export function validateProfile(input, today = cyprusDate()) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const data = { firstName: clean(source.firstName), birthYear: Number(source.birthYear), nickname: validateNickname(source.nickname).nickname };
  const errors = {};
  if (Object.keys(source).some(key => !['firstName', 'birthYear', 'nickname', 'registrationId'].includes(key))) errors.form = 'Анкета содержит лишние поля. Обновите страницу.';
  if (!data.firstName || data.firstName.length > 60 || !latinName.test(data.firstName)) errors.firstName = 'Введите имя латиницей, до 60 символов.';
  const year = Number(today.slice(0, 4));
  if (!/^\d{4}$/.test(String(source.birthYear)) || !Number.isInteger(data.birthYear) || data.birthYear > year || data.birthYear < year - 120) errors.birthYear = 'Введите год рождения четырьмя цифрами, не позднее текущего.';
  const { error } = validateNickname(data.nickname);
  if (error) errors.nickname = error;
  return { data, errors, valid: Object.keys(errors).length === 0 };
}
