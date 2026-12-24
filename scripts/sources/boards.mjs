// Додаткові гарячі джерела. Лише публічні стрічки й сторінки, дозволені robots.txt. Відмова сайту (4xx/5xx) зупиняє читача.
import { foreignReject } from './freelance.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const PAUSE = 3500; // ці сайти водночас читають і наявні читачі: разом виходить менше ніж 1 запит за секунду
const decode = (text) => String(text || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&laquo;/g, '«').replace(/&raquo;/g, '»')
  .replace(/&[nm]dash;/g, '-').replace(/&[rl]squo;|&apos;/g, "'").replace(/&hellip;/g, '...').replace(/&nbsp;/g, ' ')
  .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
  .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))).replace(/&amp;/g, '&');
const strip = (html) => decode(decode(html).replace(/<br\s*\/?>|<\/(?:p|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' '))
  .replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
const first = (text, re) => (text.match(re) || [])[1] || '';
const iso = (value) => (Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null);
const unique = (leads) => [...new Map(leads.map((lead) => [lead.url, lead])).values()];

// Повтор лише для збою мережі. Відповідь 4xx/5xx означає відмову сайту: читач зупиняється.
async function get(url) {
  for (let attempt = 1; ; attempt++) {
    let response;
    try {
      response = await fetch(url, {
        headers: { 'user-agent': 'job-feed-reader/1.0', 'accept-language': 'uk,en;q=0.8' }, signal: AbortSignal.timeout(20e3),
      });
      if (response.ok) {
        return await response.text();
      }
    } catch (error) {
      if (attempt === 3) {
        throw new Error(`${error.cause?.code || error.name}: ${url.slice(0, 100)}`);
      }
      await sleep(4000);
      continue;
    }
    throw new Error(`HTTP ${response.status}: ${url.slice(0, 100)}`);
  }
}
const each = async (items, worker) => {
  const result = [];
  for (const [index, item] of items.entries()) {
    if (index) {
      await sleep(PAUSE);
    }
    result.push(...await worker(item));
  }
  return result;
};
const rss = (xml) => [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) => {
  const tag = (name) => strip(first(item, new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)));
  return { title: tag('title'), text: tag('description'), url: tag('link').split('?')[0], published: iso(tag('pubDate')), category: tag('category') };
});

const TOPIC = /smm|смм|соц(?:іальн\S*|\.)?\s*мереж|соцмереж|instagram|інстаграм|threads|tik ?tok|таргет|social media|paid social|(?:meta|facebook|instagram) ads/iu;
// Монтаж, дизайн, контекст і навчання мають у назві «Meta Ads», але це інша робота.
const OTHER = /\bedit(?:or|ing)\b|монтаж|designer|дизайнер|creative strategist|google ads|\bppc\b|media buy|user acquisition|website|shopify|training|research|\bindia\b|outreach|engineer|architect|automation|operations|acquisition|copywriter|head of|\bintern\b/iu;
const onTopic = (leads) => unique(leads).filter((lead) => TOPIC.test(lead.title) && !OTHER.test(lead.title));

export const readers = {
  // Без /ua/ стрічка приходить російською (автопереклад), і правило «не український ринок» відкидає її всю.
  async freelancehuntua() {
    return rss(await get('https://freelancehunt.com/ua/projects.rss')).map(({ category, ...lead }) => ({
      ...lead, text: `${lead.text}\nРозділ: ${category}`, source: 'Freelancehunt', kind: 'hot', lang: 'uk', country: 'UA',
    })).filter((lead) => TOPIC.test(lead.title));
  },

  async djinniads() {
    return onTopic(await each(['таргетолог', 'meta ads', 'facebook ads', 'social media'], async (query) => rss(
      await get(`https://djinni.co/jobs/rss/?all_keywords=${encodeURIComponent(query)}`)))).map(({ category, ...lead }) => ({
      ...lead, source: 'Djinni', kind: 'hot', lang: /[а-яіїєґ]{4}/i.test(lead.text) ? 'uk' : 'en',
    }));
  },

  async douads() {
    return onTopic(await each(['таргетолог', 'meta ads', 'facebook ads', 'social media', 'соцмережі'], async (query) => rss(
      await get(`https://jobs.dou.ua/vacancies/feeds/?search=${encodeURIComponent(query)}`)))).map(({ category, ...lead }) => ({
      ...lead, source: 'DOU', kind: 'hot', lang: /[а-яіїєґ]{4}/i.test(lead.text) ? 'uk' : 'en',
      author: first(lead.title, / в ([^,]+?)(?:,|$)/), remote: /віддалено/i.test(lead.title),
    }));
  },

  // Ті самі стрічки, що вже читає freelancercom, з іншими словами: кожна віддає лише 20 останніх замовлень.
  async freelancercomads() {
    const queries = ['meta ads campaign', 'social media strategy', 'social media marketing', 'instagram marketing', 'instagram growth', 'community manager', 'facebook page', 'pinterest'];
    return onTopic(await each(queries, async (query) => rss(
      await get(`https://www.freelancer.com/rss.xml?keyword=${encodeURIComponent(query).replace(/%20/g, '+')}`)))).map(({ category, ...lead }) => ({
      ...lead, source: 'Freelancer.com', kind: 'hot', lang: 'en', country: null, currency: first(lead.text, /Budget:[^,]*?([A-Z]{3})\b/) || null,
    })).filter((lead) => !foreignReject(lead));
  },
};
