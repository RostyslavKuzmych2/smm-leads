// Каталоги малого бізнесу послуг з Instagram. Форма запису та сама, що в scripts/sources/business.mjs.
// Дві властивості додано: dated (чи справжня дата) і category (рубрика каталогу).
const UA = 'Mozilla/5.0 (compatible; DirectoryReader/1.0)';
const DAY = 864e5;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»', ndash: '–', mdash: '—', rsquo: '’' };
const decode = (s = '') => s
  .replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n))
  .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
const strip = (html = '') => decode(decode(html.replace(/<(script|style|svg|noscript)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' '))).replace(/\s+/g, ' ').trim();

class Refused extends Error {}

// 401, 403 і 429 означають відмову: читач зупиняється одразу, без повторів.
async function get(url, tries = 2) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'uk,en;q=0.7' }, signal: AbortSignal.timeout(25000) });
      if ([401, 403, 429].includes(res.status)) {
        throw new Refused(`відмова ${res.status} ${new URL(url).host}`);
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${url.slice(0, 90)}`);
      }
      return await res.text();
    } catch (error) {
      if (error instanceof Refused || i >= tries || /HTTP 4/.test(error.message)) {
        throw error;
      }
      await sleep(4000 * i);
    }
  }
}

// Читає картки по одній до 170 с. Відмова або чотири збої поспіль зупиняють джерело, зібране лишається.
async function each(cards, pause, read) {
  const until = Date.now() + 170e3;
  const out = [];
  let failed = 0;
  for (const card of cards) {
    if (Date.now() > until) {
      break;
    }
    try {
      const lead = read(await get(card.url), card);
      failed = 0;
      if (lead) {
        out.push(lead);
      }
    } catch (error) {
      failed++;
      if (error instanceof Refused || failed >= 4) {
        console.error('каталог зупинено:', error.message);
        break;
      }
    }
    await sleep(pause);
  }
  return out;
}

// ---------- Ротація каталогу без дат ----------
// Адреса завжди дає те саме число, тож картка має свій постійний день у циклі. Нові картки не зсувають інших.
function slot(url, cycle) {
  let h = 2166136261;
  for (const char of url) {
    h = Math.imul(h ^ char.codePointAt(0), 16777619) >>> 0;
  }
  return h % cycle;
}

// Картки, чий день припав на сьогодні або на попередні back-1 днів. published це день показу, а не дата відкриття.
function rotation(cards, cycle, back, now = Date.now()) {
  const today = Math.floor(now / DAY);
  return cards
    .map((card) => ({ ...card, age: (((today - slot(card.url, cycle)) % cycle) + cycle) % cycle }))
    .filter((card) => card.age < back)
    .sort((a, b) => a.age - b.age)
    .map(({ age, ...card }) => ({ ...card, published: new Date((today - age) * DAY).toISOString(), dated: false }));
}

const jsonLd = (html) => [...html.matchAll(/<script[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/g)].flatMap(([, body]) => {
  try {
    return [JSON.parse(body)].flat();
  } catch {
    return [];
  }
});

const NOT_PROFILE = /^(?:p|reel|reels|explore|stories|accounts|tv|share|direct)$/i;
// Лише сторінка бізнесу: без дописів, без параметрів, які додає сам Instagram.
function instagram(links = []) {
  for (const link of links) {
    const name = (String(link).match(/instagram\.com\/@?([\w.]{3,30})/i) || [])[1]?.replace(/\.$/, '').toLowerCase();
    if (name && !NOT_PROFILE.test(name)) {
      return `https://www.instagram.com/${name}/`;
    }
  }
  return '';
}

const OCCUPIED = /крим|crimea|севастополь|sevastopol|сімферополь|донецьк$|луганськ$/i;
const TEST = /^(?:test|тест|demo|демо|приклад)\b|herbalife|\bmlm\b/i;

// ---------- 1. EasyWeek: салони й студії з онлайн-записом ----------
const EASY = 'https://easyweek.com.ua';
// Рубрики, які збігаються з нішами config.json. Агенції, юристи, СТО й ремонт сюди не входять.
const EASY_KEEP = /салон|крас|косметолог|манікюр|педикюр|масаж|барбершоп|перукар|епіляц|макіяж|брів|брови|вій|спа|фотостуд|фітнес|пілатес|йог|тренажер|тренер|танц|школ|курс|репетитор|медичний центр|стоматолог|клінік|кафе|ресторан|кав|кондитер|детейлінг|психолог|дитяч/i;
const EASY_DROP = /маркетинг|seo|дизайн|нотаріус|адвокат|юрист|автошкол|оренд|прокат/i;
const EASY_CYCLE = 200;

async function easyweek(known = new Set(), { back = 10, pause = 1100 } = {}) {
  const index = await get(`${EASY}/sitemap-marketplace.xml`);
  const maps = [...index.matchAll(/<loc>([^<]*sitemap-providers-\d+\.xml)<\/loc>/g)].map(([, url]) => url);
  const cards = [];
  for (const map of maps) {
    await sleep(pause);
    try {
      const xml = await get(map);
      cards.push(...[...xml.matchAll(/<url><loc>([^<]+)<\/loc>/g)].map(([, url]) => ({ url })).filter(({ url }) => /\.ua\/p\/[^/]+\/$/.test(url)));
    } catch (error) {
      if (error instanceof Refused) {
        throw error;
      }
      console.error('EasyWeek, мапу пропущено:', error.message);
    }
  }
  return each(rotation(cards, EASY_CYCLE, back).filter(({ url }) => !known.has(url)), pause, (html, card) => {
    const blocks = jsonLd(html);
    const shop = blocks.find((item) => /#business$/.test(item['@id'] || ''));
    const crumbs = blocks.find((item) => item['@type'] === 'BreadcrumbList')?.itemListElement || [];
    const category = crumbs.length > 2 ? strip(crumbs[1].name).replace(/ поблизу$/, '') : '';
    const author = instagram(shop?.sameAs);
    const { addressLocality: city = '', addressRegion: region = '', addressCountry: country = 'UA' } = shop?.address || {};
    if (!author || !EASY_KEEP.test(category) || EASY_DROP.test(category) || TEST.test(shop.name) || country !== 'UA' || OCCUPIED.test(`${city} ${region}`)) {
      return null;
    }
    const name = strip(shop.name);
    return { title: `${name} (${category}${city ? `, ${city}` : ''})`, text: `${category}. ${strip(shop.description || '').slice(0, 500)}`.trim(), url: card.url, published: card.published, dated: false, category, source: 'EasyWeek', author, city, kind: 'cold', lang: 'uk', country: 'UA' };
  });
}

// ---------- 2. «Наші в Польщі»: увесь каталог, а не лише останні 45 днів ----------
const NASHY_CYCLE = 200;
const NASHY_DROP = /маркетинг|smm|таргет|реклам|it-послуг|веброзроб|сайт|юрид|юрист|адвокат|переклад|логіст|перевез|рекрут|бухгалт|кредит|іпотек|страхув|фінанс|ремонт|будів|електрик|сантех|клінінг|прибиранн|переїзд|вантаж|легалізац|карт[аи] побиту|нотар|ветеринар/i;

async function nashyCatalog(known = new Set(), { back = 10, pause = 1100 } = {}) {
  const xml = await get('https://nashy-w.pl/sitemap.xml');
  const cards = [...xml.matchAll(/<loc>(https:\/\/nashy-w\.pl\/business\/[^<]+)<\/loc>/g)].map(([, url]) => ({ url }));
  return each(rotation(cards, NASHY_CYCLE, back).filter(({ url }) => !known.has(url)), pause, (html, card) => {
    const blocks = jsonLd(html);
    const shop = blocks.find((item) => item['@type'] === 'LocalBusiness' || /\/business\//.test(item['@id'] || ''));
    const crumbs = blocks.find((item) => item['@type'] === 'BreadcrumbList')?.itemListElement || [];
    const category = strip(crumbs.at(-2)?.name || '');
    const services = (shop?.knowsAbout || []).join(', ');
    const author = instagram(shop?.sameAs);
    if (!author || /nashiwpl/i.test(author) || !(shop.knowsLanguage || []).some((x) => /^u[ka]$/i.test(x)) || NASHY_DROP.test(`${shop.name} ${category} ${services}`)) {
      return null;
    }
    return { title: strip(shop.name), text: `${strip(shop.description || '')} ${services}`.trim().slice(0, 500), url: card.url, published: card.published, dated: false, category, source: 'Наші в Польщі', author, city: shop.address?.addressLocality || '', kind: 'cold', lang: 'uk', country: 'PL' };
  });
}

export const readers = { easyweek, nashyCatalog };
