// Бізнеси, що щойно відкрилися або розширюються: їм можна запропонувати SMM (холодні контакти).
import { nicheOf } from './lib.mjs';
import { readers } from './sources/business.mjs';

const NOT_OWNER = /за скільки|купити готов|зобов|суд[іу]?\b|підозр|шахрай|загин|помер|пожеж|фудкорт|мережа|у Німеччині|бригад|волонтерк|famiglia|чорноморк|мережі|\$|млн|бджол|перепіл|від засновник/iu;
const NOT_CLIENT = /фото, відео|фінанс|кредит|програмуван/i;
const squash = (text) => text.replace(/\s+/g, ' ').trim();

function toLead(raw, name) {
  const title = squash(raw.title).replace(/\.? Читайте на .*$| — Новости .*$/i, '');
  const niche = nicheOf(title, raw.source === 'Новини' ? '' : raw.text);
  if (!niche || NOT_OWNER.test(title) || NOT_CLIENT.test(title) || !raw.published) {
    return null;
  }
  const instagram = /^https:\/\/www\.instagram\.com\//.test(raw.author || '') ? raw.author : '';
  // Каталог чи огляд без Instagram не дає, куди писати; новина хоча б називає власника й місто.
  if (!instagram && raw.source !== 'Новини') {
    return null;
  }
  const opened = raw.source !== 'Наші в Польщі';
  const hello = !opened ? 'Вітаю! Знайшла вас у каталозі «Наші в Польщі».'
    : raw.source === 'Новини' ? 'Вітаю! Прочитала новину про вашу справу.' : 'Вітаю з відкриттям!';
  return {
    url: instagram || raw.url, adUrl: instagram ? raw.url : undefined, name: title.slice(0, 140), kind: 'cold', lang: 'uk', tier: instagram && opened ? 1 : 2,
    source: opened ? 'Щойно відкрилися' : 'Наші в Польщі', published: raw.published, city: raw.city || '',
    need: raw.source === 'Новини' ? `Новина: ${raw.author}` : '', why: opened ? 'Нова справа: сторінку зараз треба наповнювати' : 'Українськомовний бізнес у Польщі',
    note: instagram ? 'Спершу глянути профіль: якщо контент уже сильний, пропустити.' : 'Спершу прочитати новину й знайти сторінку бізнесу в Instagram.',
    msg: `${hello} Я ${name}, SMM-спеціалістка, працювала з ${niche.proof}. Хто у вас зараз знімає і веде Instagram? Якщо поки все на вас, можу взяти це на себе: стратегію, Reels, Stories, тексти.`,
  };
}

export async function openings(name) {
  const stats = {};
  const lists = await Promise.all(Object.entries(readers).map(async ([key, read]) => {
    let timer;
    try {
      const list = await Promise.race([read(), new Promise((_, reject) => {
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
