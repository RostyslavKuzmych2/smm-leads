// Умови роботи: віддалено (виїзд на зйомки можна), без низької зарплати, бажано з прямим контактом.
import { config } from './lib.mjs';

const REMOTE = /віддал|дистанц|remote|фриланс|фріланс|freelance|з дому|онлайн[ -]робот|(?:без|не в|не потрібно в) офіс/iu;
const OFFICE = /офіс|на місці|гібрид|hybrid|on-?site|in-office|office-based|робота в (?:салоні|магазині|студії|закладі)/iu;
// Міські канали сайтів вакансій: без слова «віддалено» це робота на місці.
const LOCAL_CHANNEL = /@(?:workua|robotaua_now)_(?!remote)/;
const PART = /неповн|частков|part-time|підробіт|проєкт|на годину|\/год|за (?:пост|рілс|reels|відео|допис)/iu;
const OWN = /^(?:(?:workua|robotaua|robota|work_ua|happymonday|joblist)\w*|share|joinchat|iv|s|p|reel|reels|explore|stories|gmail|ukr|telegram|instagram|threads|jobforukrainians|\w+_vacancies_ua)$/i;

export const inOffice = ({ source = '', title = '', text = '' }) => !REMOTE.test(`${title}\n${text}\n${source}`)
  && (OFFICE.test(`${title}\n${text}`) || LOCAL_CHANNEL.test(source));

// Найвища сума в гривнях, якщо вона схожа на місячну оплату.
export function lowPay({ title = '', text = '' }) {
  const all = `${title}\n${text}`;
  const sums = [...all.matchAll(/(\d{1,3}(?:[ \u00a0.,]\d{3})+|\d{4,6}|\d{1,3}(?=\s*(?:тис|к\b|k\b)))\s*(тис\.?|к\b|k\b)?\s*(?:грн|uah|₴|гривень)/giu)]
    .map(([, number, thousand]) => Number(number.replace(/\D/g, '')) * (thousand ? 1000 : 1)).filter((sum) => sum >= 3000);
  return sums.length > 0 && Math.max(...sums) < config.minSalary && !PART.test(all);
}

// Куди написати без акаунта на сайті вакансій: Instagram, Threads або Telegram.
export function contactOf({ source = '', url = '', text = '', links = [] }) {
  if (/^https:\/\/www\.(?:threads|instagram)\.com\/@?[\w.]+/.test(url)) {
    return url;
  }
  const channel = (source.match(/@(\w+)/) || [])[1]?.toLowerCase();
  // У цьому каналі контакт у дописі належить власниці каналу, а не клієнту.
  if (channel === 'smmjobsua') {
    return '';
  }
  const all = [...links, text].join('\n');
  const found = [
    ...[...all.matchAll(/instagram\.com\/([\w.]{3,30})/gi)].map(([, name]) => ['https://www.instagram.com/', name]),
    ...[...all.matchAll(/(?:t|telegram)\.me\/([a-z]\w{4,31})(?![\w/])/gi)].map(([, name]) => ['https://t.me/', name]),
    ...[...text.matchAll(/(?<![\w.@/])@([a-z]\w{4,31})(?![\w.]*\.\w)/gi)].map(([, name]) => ['https://t.me/', name]),
  ].find(([, name]) => name.toLowerCase() !== channel && !OWN.test(name) && !/bot$/i.test(name));
  return found ? found.join('') : '';
}
