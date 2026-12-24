// Біржі фрілансу й тендерні майданчики: лише публічні сторінки та RSS, без входу.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';

const run = promisify(execFile);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const decode = (text) => (text || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&laquo;/g, '«').replace(/&raquo;/g, '»')
  .replace(/&[nm]dash;/g, '-').replace(/&[rl]squo;|&apos;/g, "'").replace(/&hellip;/g, '...').replace(/&nbsp;/g, ' ')
  .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
  .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))).replace(/&amp;/g, '&');
const strip = (html) => decode(decode(html).replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]+>/g, ' '))
  .replace(/[ \t\u00a0]+/g, ' ').replace(/\n\s+/g, '\n').trim();
const get = async (url) => (await run('curl', ['-sfL', '-g', '-m', '25', '-A', 'Mozilla/5.0', url], {
  encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
})).stdout;
const first = (text, re) => (text.match(re) || [])[1] || '';
const iso = (value) => (Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null);
const dmy = (value) => iso(value.split('.').reverse().join('-'));
const need = (list, name) => {
  if (!list.length) {
    throw new Error(`${name}: 0 карток (змінилась розмітка або блокування)`);
  }
  return list;
};
const unique = (list) => [...new Map(list.map((lead) => [lead.url, lead])).values()];
const items = (xml) => [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((match) => match[1]);
const tag = (item, name) => strip(first(item, new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)));

const TOPIC_UK = /smm|смм|соц(?:іальн\S*|\.)?\s*мереж|соцмереж|instagram|інстаграм|tiktok|тікток|reels|рілс|таргет|контент|ugc|комунікац/iu;
const TOPIC_EN = /social[- ]media|instagram|tiktok|\breels?\b|(?:meta|facebook) ads|\bugc\b|content (?:creat|calendar|strateg|manag)|influencer/i;
const TITLE_EN = /social|instagram|tiktok|\breels?\b|meta\b|facebook|content|\bugc\b|influencer|marketing|audience|brand|videos?\b|\bads?\b|campaign/i;
// Чому запит не підходить виконавиці з України або не за профілем: [причина, вираз, шукати лише в заголовку].
const FOREIGN_REJECT = [
  ['лише певна країна', /\b(?:uk|us|usa|u\.s\.|canada|australia|india|london|eu|philippines|nigeria|pakistan|chile)\)?[- ]*(?:based )?(?:freelancers? |candidates? )?only\b|must (?:be|reside|live) (?:based |located )?in\b|(?:citizens|residents) only|only (?:from|in) (?:the )?(?:uk|us|usa|india|canada)|\b(?:uk|us)\\?-based|not based in the|based in the (?:philippines|uk|us)\b/i],
  ['присутність на місці', /\bon[- ]?site\b|in[- ]person|in[- ]office|\bhybrid\b|event (?:photo|content|coverage)|photographer|videographer|photography|presenter|location: (?!.{0,12}(?:remote|worldwide|anywhere))/i],
  ['мова не за профілем', /native[- ](?:level )?(?:english|spanish|german|french)|(?:english|spanish|german|french) native|native \w* ?speaker|(?:russian|arabic|spanish|hindi|chinese|german|french|dutch|italian)[- ]speaking|\bbilingual\b|\barabic\b|belarus/i],
  ['доросла або сумнівна тема', /onlyfans|\badult\b|chatters?\b|escort|companion|casino|betting|gambling|forex|crypto|\biptv\b|streaming (?:subscription|service)|weight loss pen|\bpeps\b|peptide/i],
  ['накрутка чи механічна робота', /buy (?:followers|likes)|upvote|data entry|scrap(?:e|ing)|copy[- ]paste|sales outreach|cold (?:call|dm)|leave thoughtful comments|google sheets/i],
  ['сайт або застосунок', /(?:build|develop|create|redesign)\w* (?:a |an |my |our )?(?:\w+ ){0,3}(?:website|web app|mobile app|application|bot|plugin)|woocommerce|wordpress|shopify (?:dev|store)|web design/i],
  ['лише монтаж, лого чи відновлення доступу', /\bedit(?:or|ing|s)?\b|\blogo\b|recovery|dispute|tracer|linkedin profile|academic|chemistry/i, true],
];
const ENGLISH = /\b(?:the|and|for|with|my|our|need|looking|of|to)\b/gi;
export const foreignReject = (lead) => {
  const all = `${lead.title}\n${lead.text}`;
  if (!TOPIC_EN.test(all) || !TITLE_EN.test(lead.title)) {
    return 'не про соцмережі';
  }
  if ((all.match(ENGLISH) || []).length < 3) {
    return 'не англійською';
  }
  if (lead.currency === 'INR') {
    return 'бюджет в INR';
  }
  return (FOREIGN_REJECT.find(([, re, titleOnly]) => re.test(titleOnly ? lead.title : all)) || [])[0] || null;
};
export const rejected = [];
const foreign = (list) => list.filter((lead) => {
  const reason = foreignReject(lead);
  if (reason) {
    rejected.push({ reason, title: lead.title, source: lead.source, published: lead.published });
  }
  return !reason;
});

const RELATIVE = [[/хвилин/, 6e4], [/годин/, 36e5], [/дн|день/, 864e5], [/тиж/, 7 * 864e5], [/міс/, 30 * 864e5], [/р[оі]к/, 365 * 864e5]];
const relative = (text) => {
  if (/щойно|сьогодні/.test(text)) {
    return new Date().toISOString();
  }
  if (/вчора/.test(text)) {
    return new Date(Date.now() - 864e5).toISOString();
  }
  const unit = RELATIVE.find(([re]) => re.test(text));
  return unit ? new Date(Date.now() - Number(first(text, /(\d+)/) || 1) * unit[1]).toISOString() : null;
};

export const readers = {
  // Дата відносна («2 дні тому»), точність до доби. Відповідь на замовлення потребує акаунта START або PRO.
  async freelanceua() {
    const html = await get('https://freelance.ua/orders/smm/');
    const cards = html.split(/<li class="j-order/).slice(1).map((card) => ({
      title: strip(first(card, /<header[\s\S]*?<a href="[^"]+"[^>]*>([\s\S]*?)<\/a>/)),
      text: `${strip(first(card, /<article>([\s\S]*?)<\/article>/))}\nБюджет: ${strip(first(card, /l-price">([\s\S]*?)<\/span>/)) || 'не вказано'}`,
      url: first(card, /<a href="(https:\/\/freelance\.ua\/orders\/[^"]+)"/),
      published: relative(strip(first(card, /fa-clock-o"><\/i>([^<]*)/))),
      source: 'Freelance.ua', kind: 'hot', lang: 'uk', country: 'UA',
    }));
    return need(cards.filter((lead) => lead.url), 'freelance.ua').filter((lead) => !/онлиф|онліф|onlyfans/i.test(lead.title));
  },

  async freelancersinua() {
    const html = await get('https://freelancers.in.ua/jobs?category=smm');
    const cards = html.split('<article').slice(1).map((card) => ({
      title: strip(first(card, /<h2[^>]*>([\s\S]*?)<\/h2>/)),
      text: strip(card.slice(card.indexOf('</h2>'))).slice(0, 2500),
      url: `https://freelancers.in.ua${first(card, /<h2[^>]*><a href="([^"]+)"/)}`,
      published: dmy(first(card, /Опубліковано:\s*(?:<!-- -->)?\s*(\d\d\.\d\d\.\d{4})/)),
      source: 'Freelancers.in.ua', kind: 'hot', lang: 'uk', country: 'UA',
    }));
    return need(cards.filter((lead) => /\/job\//.test(lead.url)), 'freelancers.in.ua');
  },

  // Тендери й конкурси громадських організацій. Новини та навчальні курси відсіює назва.
  async prostir() {
    const leads = [];
    for (const query of ['smm', 'соціальних мереж', 'комунікаційні послуги']) {
      const xml = await get(`https://www.prostir.ua/feed/?s=${encodeURIComponent(query)}`);
      leads.push(...items(xml).map((item) => ({
        title: tag(item, 'title'), text: tag(item, 'content:encoded') || tag(item, 'description'), url: tag(item, 'link'),
        published: iso(tag(item, 'pubDate')), source: 'Громадський простір', kind: 'hot', lang: 'uk', country: 'UA',
      })));
      await sleep(1500);
    }
    return need(unique(leads), 'prostir.ua')
      .filter((lead) => /\?(?:grants|job)=/.test(lead.url) && TOPIC_UK.test(lead.title));
  },

  async tenderinua() {
    const html = await get('https://tender.in.ua/tender/');
    const cards = html.split('<li><a class="ti-title"').slice(1).map((card) => ({
      title: strip(first(card, /^[^>]*>([\s\S]*?)<\/a>/)),
      text: `${strip(first(card, /ti-meta">([\s\S]*?)<\/div>/))}. Подача ${strip(first(card, /ti-end">([\s\S]*?)<\/div>/))}`,
      url: `https://tender.in.ua${first(card, /href="([^"]+)"/)}`,
      published: dmy(first(card, /Опубліковано (\d\d\.\d\d\.\d{4})/)),
      city: strip(first(card, /ti-meta">([^·<]*)/)), open: card.includes('class="st open"'),
      source: 'Tender.in.ua', kind: 'hot', lang: 'uk', country: 'UA',
    }));
    return need(cards, 'tender.in.ua').filter((lead) => lead.open && TOPIC_UK.test(lead.title));
  },

  // RSS віддає 20 останніх на кожен запит, тож запускати щодня. Країни замовника в RSS немає, підказка - валюта.
  async freelancercom() {
    const leads = [];
    for (const query of ['social media management', 'social media manager', 'instagram', 'reels', 'meta ads', 'facebook ads', 'content creation', 'content creator', 'tiktok', 'ugc', 'ukrainian']) {
      const xml = await get(`https://www.freelancer.com/rss.xml?keyword=${encodeURIComponent(query).replace(/%20/g, '+')}`);
      leads.push(...items(xml).map((item) => {
        const text = tag(item, 'description');
        return {
          title: tag(item, 'title'), text, url: tag(item, 'link'), published: iso(tag(item, 'pubDate')),
          source: 'Freelancer.com', kind: 'hot', lang: 'en', country: null, currency: first(text, /Budget:[^,]*?([A-Z]{3})\b/) || null,
        };
      }));
      await sleep(2000);
    }
    return foreign(need(unique(leads), 'freelancer.com'));
  },

  async peopleperhour() {
    const leads = [];
    for (const page of ['freelance-social-media-jobs', 'freelance-social-media-jobs?page=2', 'freelance-jobs/digital-marketing']) {
      const html = await get(`https://www.peopleperhour.com/${page}`);
      const start = html.indexOf('window.PPHReact.initialState=');
      if (start < 0) {
        throw new Error('peopleperhour: немає initialState (змінилась розмітка або блокування)');
      }
      const state = html.slice(start + 'window.PPHReact.initialState='.length);
      const end = state.search(/;?\s*(?:window\.|<\/script>)/);
      const projects = Object.values(JSON.parse(state.slice(0, end).replace(/;\s*$/, '')).entities.projects || {});
      leads.push(...projects.map(({ attributes: job }) => ({
        title: job.title, text: `${strip(job.proj_desc)}\nBudget: ${job.budget} ${job.currency} (${job.project_type})`, url: job.url,
        published: iso(`${String(job.posted_dt).replace(' ', 'T')}Z`), source: 'PeoplePerHour', kind: 'hot', lang: 'en',
        country: null, currency: job.currency, open: job.item_state === 'open' && job.location_type === 'remote' && job.where_can_bid === 'ALL',
      })));
      await sleep(2000);
    }
    return foreign(need(unique(leads), 'peopleperhour').filter((lead) => lead.open));
  },
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = {};
  for (const [name, read] of Object.entries(readers)) {
    try {
      result[name] = await read();
    } catch (error) {
      result[name] = { error: String(error.message).split('\n')[0] };
    }
  }
  console.log(JSON.stringify({ ...result, rejected }, null, 1));
}
