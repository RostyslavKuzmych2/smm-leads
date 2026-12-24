// Бізнеси, що щойно відкрилися або розширюються: їм можна запропонувати SMM (холодні контакти).
import { nicheOf } from './lib.mjs';
import { readers as news } from './sources/business.mjs';
import { readers as directories } from './sources/directories.mjs';

const readers = { ...news, ...directories };

const NOT_OWNER = /за скільки|купити готов|зобов|суд[іу]?\b|підозр|шахрай|загин|помер|пожеж|фудкорт|мережа|у Німеччині|бригад|волонтерк|famiglia|чорноморк|мережі|\$|млн|бджол|перепіл|від засновник/iu;
const NOT_CLIENT = /фото, відео|фінанс|кредит|програмуван/i;
const squash = (text) => text.replace(/\s+/g, ' ').trim();

function toLead(raw, name) {
  const title = squash(raw.title).replace(/\.? Читайте на .*$| — Новости .*$/i, '');
  const niche = nicheOf(title, raw.source === 'Новини' ? '' : `${raw.category || ''} ${raw.text}`);
  if (!niche || NOT_OWNER.test(title) || NOT_CLIENT.test(title) || !raw.published) {
    return null;
  }
  const instagram = /^https:\/\/www\.instagram\.com\//.test(raw.author || '') ? raw.author : '';
  // Каталог чи огляд без Instagram не дає, куди писати; новина хоча б називає власника й місто.
  if (!instagram && raw.source !== 'Новини') {
    return null;
  }
  const listed = raw.dated === false;
  const opened = raw.source !== 'Наші в Польщі' && !listed;
  const hello = !opened ? `Вітаю! Знайшла вас у каталозі «${raw.source}».`
    : raw.source === 'Новини' ? 'Вітаю! Прочитала новину про вашу справу.' : 'Вітаю з відкриттям!';
  return {
    url: instagram || raw.url, adUrl: instagram ? raw.url : undefined, name: title.slice(0, 140), kind: 'cold', lang: 'uk', tier: instagram && opened ? 1 : 2,
    source: opened ? 'Щойно відкрилися' : raw.source, published: raw.published, city: raw.city || '',
    need: raw.source === 'Новини' ? `Новина: ${raw.author}` : (raw.category && raw.category !== 'Головна' && !title.includes(raw.category) ? raw.category : ''), why: opened ? 'Нова справа: сторінку зараз треба наповнювати' : raw.source === 'EasyWeek' ? 'Малий бізнес з онлайн-записом: клієнти часто приходять з Instagram' : 'Українськомовний бізнес у Польщі',
    note: instagram ? 'Спершу глянути профіль: якщо контент уже сильний, пропустити.' : 'Спершу прочитати новину й знайти сторінку бізнесу в Instagram.',
    msg: `${hello} Я ${name}, SMM-спеціалістка, працювала з ${niche.proof}. Хто у вас зараз знімає і веде Instagram? Якщо поки все на вас, можу взяти це на себе: стратегію, Reels, Stories, тексти.`,
  };
}

export async function openings(name, known) {
  const stats = {};
  const lists = await Promise.all(Object.entries(readers).map(async ([key, read]) => {
    let timer;
    try {
      const list = await Promise.race([read(known), new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('понад 4 хв')), 240e3);
      })]);
      stats[key] = { read: list.length };
      return list;
    } catch (error) {
      stats[key] = { read: 0, error: String(error.message).slice(0, 140) };
      return [];
    } finally {
      clearTimeout(timer);
    }
  }));
  return { leads: lists.flat().map((raw) => toLead(raw, name)).filter(Boolean), stats };
}
