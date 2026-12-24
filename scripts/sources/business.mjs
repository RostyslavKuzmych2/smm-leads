// LinkedIn тут немає навмисно: robots.txt і User Agreement 8.2 забороняють автоматичне читання.
import { pathToFileURL } from 'node:url';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»', ndash: '–', mdash: '—', rsquo: '’' };
const decode = (s = '') => s
  .replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n))
  .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
const strip = (html = '') => decode(decode(html.replace(/<(script|style|svg|noscript)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' '))).replace(/\s+/g, ' ').trim();
const fresh = (iso, days) => iso && Date.now() - Date.parse(iso) <= days * 864e5;
const uniq = (list, key) => [...new Map(list.map((item) => [key(item), item])).values()];

async function get(url, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'uk,en;q=0.7' }, signal: AbortSignal.timeout(25000) });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${url.slice(0, 90)}`);
      }
      return await res.text();
    } catch (error) {
      if (i >= tries || /HTTP 4/.test(error.message)) {
        throw error;
      }
      await sleep(3000 * i);
    }
  }
}

// ---------- 1. Новини: власник щойно відкрив або розширив справу ----------
const NEWS = [
  'підприємиця грант', 'підприємиця отримала грант', 'отримала грант бізнес', 'відкрила власну справу', 'започаткувала власну справу',
  'дружина ветерана бізнес', 'ветеран відкрив', 'ветеранка відкрила', 'переселенка відкрила', 'переселенка бізнес',
  '"Власна справа" кондитерська', '"Власна справа" кав\'ярня', '"Власна справа" відкрила', 'грант пекарня', 'грант салон краси',
  'грант масажний кабінет', 'грант студія', 'відкрили кав\'ярню', 'відкрила пекарню', 'відкрила студію', 'розвиває бренд одягу',
  'створила бренд', 'косметологиня відкрила', 'відкрила мовну школу', 'грант квітковий бізнес', 'крафтове виробництво',
];
const ACT = /відкри(?:ла|в|ли)(?!\S*\s+(?:провадження|кримінальн|вогонь))|започатк|створи(?:ла|в|ли)|розвива|розшир|отрима(?:ла|в|ли)|заснува|запусти(?:ла|в|ли)|перетвор|допом(?:іг|огли)|організува|власн\S+ справ|будує|історія|новий напрям/i;
const TRADE = /кав['’ʼ]?ярн|кав[аиу]\b|пекарн|кондитер|торт|десерт|випічк|ресторан|кафе|закла[дс] харчув|їдальн|салон|краси|б['’ʼ]?юті|космет|манікюр|перукар|барбер|масаж|реабілітац|клінік|медичн\S+ центр|стоматолог|студі|майстерн|квітк|квіт[иів]|флорист|одяг|вишив|швейн|ательє|взутт|прикрас|ювелір|кераміч|свічк|мил[оа]\b|іграшк|бренд|шоурум|магазин|весільн|прокат|мовн\S+ школ|школ\S+ оратор|дитяч\S+ (?:центр|простір|клуб)|фітнес|спортив|бокс|йог|турист|садиб|глемпінг|готел|розсадник|крафт|текстил|білизн|меблі|сироварн|пральн|груминг|грумінг|фотостуд|артстуд/i;
const OWNER = /підприєм|ветеран|військов\S+ відкрив|переселен|ВПО|дружин|родин|подруж|сім['’ʼ]|мешкан|волонтер|лікарк|косметолог|радіоведуч|грант|власн|як .{3,40}(?:створи|відкри|розвива|започатк|перетвор)|[А-ЯІЇЄ][а-яіїєґ'’ʼ]+(?:анка|янка|івка|ичанка|чанка)\b|істор/i;
const NOISE = /McDonald|макдональд|Nike|IKEA|My Jewellery|Alexander McQueen|Сільпо|Lviv Croissants|MasterZoo|Аврор[аи]|Rozetka|Нов\S+ пошт|повернути|зобов['’ʼ]яза|суд[уіа]?\b|змушують|штраф|шахра|провадж|обстріл|загину|поранен|атак|полон|збит[оі]|вибух|як отримати|отримати до|хто може|можна отримати|умови|стартува|оголошен\S* (?:конкурс|набір)|подати заявк|заяв[ок]{2} на|скільки (?:коштів|грошей|бізнес)|у світі|Китаї|Франції|Лондоні|Польщі|Vietnam|топ-\d|ідей?\b|добірк|дайджест|огляд|підсумк|закрива|продають|тариф|хірург|інфекційн|амбулатор|дитячий будинок|музе|пам['’ʼ]ят|вистав|релокаці|працевлаштув|росі|РФ\b|тимчасове житло|сертифікат|тисяч робочих місць/i;

async function newsOwners() {
  const found = [];
  let failed = 0;
  for (const q of NEWS) {
    try {
      const xml = await get(`https://news.google.com/rss/search?hl=uk&gl=UA&ceid=UA:uk&q=${encodeURIComponent(`${q} when:21d`)}`);
      for (const [, item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
        const tag = (name) => (item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)) || [])[1] || '';
        const media = strip(tag('source'));
        const title = strip(tag('title')).replace(new RegExp(` - ${media.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), '');
        const published = new Date(tag('pubDate')).toISOString();
        if (fresh(published, 21) && ACT.test(title) && TRADE.test(title) && OWNER.test(title) && !NOISE.test(title)) {
          found.push({ title, text: `${title}. Джерело: ${media}`, url: strip(tag('link')), published, source: 'Новини', author: media, kind: 'cold', lang: 'uk', country: 'UA' });
        }
      }
    } catch (error) {
      failed++;
      if (failed > 2) {
        console.error('Google News не відповідає, зупиняюся:', error.message);
        break;
      }
    }
    await sleep(2000);
  }
  return dedupeStories(uniq(found, (x) => x.title.toLowerCase()));
}

const words = (s) => new Set(s.toLowerCase().match(/[а-яіїєґ]{5,}/g)?.map((w) => w.slice(0, 5)) || []);

// Одну історію переказують кілька видань: лишаємо найсвіжішу.
function dedupeStories(list) {
  const kept = [];
  for (const item of list.sort((a, b) => b.published.localeCompare(a.published))) {
    const mine = words(item.title);
    const twin = kept.find(({ set }) => [...mine].filter((w) => set.has(w)).length >= Math.max(3, Math.min(mine.size, set.size) * 0.5));
    if (!twin) {
      kept.push({ item, set: mine });
    }
  }
  return kept.map(({ item }) => item);
}

// ---------- 2. The Village: нові заклади, у тексті є Instagram ----------
const NOT_SMALL = /макдональд|mcdonald|сільпо|lviv croissants|зачиня|закрива|паузу|мішлен|michelin|промо/i;

async function villageOpenings(days = 45) {
  const links = [];
  for (const page of ['new-place', 'food-news']) {
    const html = await get(`https://www.village.com.ua/village/food/${page}`);
    for (const [, url] of html.matchAll(/href="(https:\/\/www\.village\.com\.ua\/village\/food\/[^"/]+\/\d+-[^"]*)"/g)) {
      if (page === 'new-place' ? /\/new-place\//.test(url) : /vidkri|zapust|zapusk|noviy|nova-|rozpochala/.test(url)) {
        links.push(url);
      }
    }
    await sleep(1500);
  }
  const top = uniq(links, (x) => x).sort((a, b) => b.match(/\/(\d+)-/)[1] - a.match(/\/(\d+)-/)[1]).slice(0, 18);
  const out = [];
  for (const url of top) {
    const html = await get(url);
    const published = (html.match(/article:published_time" content="([^"]+)/) || [])[1];
    const title = strip((html.match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1]).replace(/ — The Village.*$/, '');
    const text = strip(html);
    const ig = (text.match(/Instagram:?\s*@?([a-z0-9_.]{3,30})/i) || [])[1];
    if (published && fresh(published, days) && !NOT_SMALL.test(title)) {
      const at = text.indexOf(title, 200);
      out.push({ title, text: text.slice(Math.max(0, at), at + 700), url, published: new Date(published).toISOString(), source: 'The Village', author: ig ? `https://www.instagram.com/${ig.replace(/\.$/, '')}/` : undefined, city: /львов/i.test(title) ? 'Львів' : /буковел/i.test(title) ? 'Буковель' : 'Київ', kind: 'cold', lang: 'uk', country: 'UA' });
    }
    await sleep(1200);
  }
  return out;
}

// ---------- 3. Український ветеранський фонд: таблиці переможців грантів ----------
const FUND = ['varto-biznes-z-kharakterom', 'varto-4-roky-pidtrymky'];
const FUND_NICHE = /барбер|цирюльн|салон|краси|космет|масаж|реабілітац|стоматолог|медичн|клінік|одяг|швейн|взутт|вишив|кав|кафе|ресторан|пекарн|кондитер|піц|заклад|м['’]ясн|магазин|майстерн|свіч|прикрас|іграш|квіт|студі|школ|освіт|курс|спорт|фітнес|клуб|турист|туризм|садиб|глемпінг|готел|парк|автосерв|детейл|бренд|крафт|сир|мед\b|ветеринар|грумінг|фото/i;

const FUND_NO = /НРК|агродрон|метал|будівництв|медіа|продакшн|постпродакш|відеостуд|рекламн|сантехн|годинник|риболовн|дрон|оборон|таксі|taxi|перевез|картриджів|друкарс|брендованої продукції|програма для ветеранів|безпілот|вчител|учител|Ремонтна майстерня|діагностики та ремонту/i;

async function veteranFund() {
  const out = [];
  for (const slug of FUND) {
    const url = `https://veteranfund.com.ua/contests/${slug}/`;
    const html = await get(url);
    const updated = (html.match(/"dateModified":"([^"]+)/) || [])[1];
    for (const [, row] of html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
      const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => strip(m[1]));
      if (cells.length >= 5 && /^\d+$/.test(cells[0]) && FUND_NICHE.test(cells[3]) && !FUND_NO.test(cells[3])) {
        out.push({ title: cells[3], text: `${cells[2]}. ${cells[3]}. Переможець конкурсу Ветеранського фонду, бал ${cells[4]}.`, url, published: null, updated, source: 'Ветеранський фонд', author: cells[2], kind: 'cold', lang: 'uk', country: 'UA' });
      }
    }
    await sleep(1500);
  }
  return out;
}

// ---------- 4. Каталог ветеранського бізнесу: телефони та Instagram ----------
async function veteranCatalog() {
  const html = await get('https://shlyahdodomu.com/veteranskyi-biznes/kataloh/');
  return html.split('<article class="sdp-business-card">').slice(1).map((card) => {
    const field = (cls) => strip((card.match(new RegExp(`class="${cls}"[^>]*>([\\s\\S]*?)</(?:p|h3|div)>`)) || [])[1]);
    const ig = (card.match(/https?:\/\/(?:www\.)?instagram\.com\/[^"?]+/) || [])[0];
    const text = field('sdp-business-description');
    const address = strip((card.match(/Адреса:<\/strong>([\s\S]*?)<\/p>/) || [])[1]);
    return { title: `${field('sdp-business-title')}: ${field('sdp-business-category')}`, text: `${text} ${address}`.trim(), url: ig || 'https://shlyahdodomu.com/veteranskyi-biznes/kataloh/', published: null, source: 'Каталог ветеранського бізнесу', city: (address.match(/(?:м\.|місто)\s*([А-ЯІЇЄҐ][а-яіїєґ'’-]+(?:\s[А-ЯІЇЄҐ][а-яіїєґ'’-]+)?)/) || [])[1], author: ig, kind: 'cold', lang: 'uk', country: 'UA' };
  }).filter((x) => x.author);
}

// ---------- 5. Vatra: українські бізнеси в Європі, нові картки ----------
const VATRA_SKIP = /маркетинг|smm|таргет|it-послуг|веброзроб|юридич|переклад|логістик|перевезен|рекрут|бухгалт/i;

async function vatra(days = 30) {
  const map = await get('https://vatra.biz/sitemap.xml');
  const cards = [...map.matchAll(/<loc>(https:\/\/vatra\.biz\/b\/[^<]+)<\/loc><lastmod>([^<]+)/g)]
    .map(([, url, published]) => ({ url, published })).filter((x) => fresh(x.published, days))
    .sort((a, b) => b.published.localeCompare(a.published)).slice(0, 40);
  const out = [];
  for (const card of cards) {
    try {
      const html = await get(card.url);
      const title = strip((html.match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1]).replace(/ · Vatra.*$/, '');
      const about = strip((html.match(/<meta name="description" content="([^"]*)/) || [])[1]);
      const ig = (html.match(/instagram\.com\/(?!vatra)([a-z0-9_.]{3,30})/i) || [])[1];
      if (!VATRA_SKIP.test(`${title} ${about}`)) {
        out.push({ title, text: about, url: card.url, published: card.published, source: 'Vatra', city: (title.match(/ у (.+)$/) || [])[1], author: ig ? `https://www.instagram.com/${ig}/` : undefined, kind: 'cold', lang: 'uk' });
      }
    } catch (error) {
      console.error(error.message);
    }
    await sleep(900);
  }
  return out;
}

// ---------- 6. «Наші в Польщі»: картки з Instagram, лише україномовні ----------
async function nashyPoland(days = 45) {
  const map = await get('https://nashy-w.pl/sitemap.xml');
  const cards = uniq([...map.matchAll(/<loc>(https:\/\/nashy-w\.pl\/business\/[^<]+)<\/loc>\s*<lastmod>([^<]+)/g)]
    .map(([, url, published]) => ({ url, published })), (x) => x.url).filter((x) => fresh(x.published, days))
    .sort((a, b) => b.published.localeCompare(a.published)).slice(0, 40);
  const out = [];
  for (const card of cards) {
    try {
      const html = await get(card.url);
      const text = strip(html);
      const title = strip((html.match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1]).replace(/ \| .*$/, '');
      const about = strip((html.match(/<meta name="description" content="([^"]*)/) || [])[1]);
      const ig = (html.match(/instagram\.com\/(?!nashiwpl)([a-z0-9_.]{3,30})/i) || [])[1];
      const languages = (text.match(/Мови\s+((?:[a-z]{2},? ?)+)/i) || [])[1] || '';
      if (ig && /ua|uk/.test(languages) && !VATRA_SKIP.test(title)) {
        out.push({ title, text: about, url: card.url, published: new Date(card.published).toISOString(), source: 'Наші в Польщі', author: `https://www.instagram.com/${ig}/`, kind: 'cold', lang: 'uk', country: 'PL' });
      }
    } catch (error) {
      console.error(error.message);
    }
    await sleep(900);
  }
  return out;
}

// ---------- 7. Bluesky: англомовні дописи «шукаю SMM» ----------
const BSKY = ['looking for a social media manager', 'need a social media manager', 'hiring a social media manager', 'looking for a freelance social media manager', 'recommend a social media manager', 'need help with social media for my business', 'looking for UGC creators', 'looking for someone to run our instagram', 'looking for social media freelancer', 'шукаю SMM', 'шукаємо SMM'];
const ASK = /(?:looking for|need|needs|seeking|hiring|hire|recommend|know (?:a|any)|searching for|in search of)[^.!?\n]{0,60}(?:social media (?:manager|freelancer|person|help|assistant|specialist|marketer|coordinator)|ugc creators?|instagram (?:manager|help)|(?:run|manage|handle) (?:our|my) (?:instagram|social))|шука(?:ю|ємо)[^.!?\n]{0,30}(?:smm|смм)/i;
const ASK_NO = /(?:i'?m|i am|as) (?:a |an )?(?:freelance |experienced )?social media (?:manager|specialist|marketer)|if you(?:'re| are)? (?:need|looking)|(?:do|does|are) you (?:need|looking)|need(?:s)? a (?:new|better) social media manager|(?:whoever|their|his|her|fire|fired|trump|white house|account|intern)\b.{0,60}social media manager|open to work|my (?:services|portfolio)|dm me for|hire me|on-?site|in[- ]office|must be (?:based|located)|(?:us|uk|usa|canada)[- ](?:only|based)|university|remote in the us|job alert|unpaid|volunteer|barter|found (?:[2-9]\d|\d{3,}) days ago|onlyfans|nsfw|casino|crypto/i;

async function bluesky(days = 21) {
  const out = [];
  for (const q of BSKY) {
    try {
      const data = JSON.parse(await get(`https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?sort=latest&limit=100&q=${encodeURIComponent(`"${q}"`)}`));
      for (const post of data.posts) {
        const text = post.record.text || '';
        const flat = text.replace(/\s+/g, ' ');
        if (fresh(post.record.createdAt, days) && !post.record.reply && ASK.test(flat) && !ASK_NO.test(flat)) {
          out.push({ title: flat.slice(0, 110), text, url: `https://bsky.app/profile/${post.author.handle}/post/${post.uri.split('/').pop()}`, published: new Date(post.record.createdAt).toISOString(), source: 'Bluesky', author: post.author.displayName || post.author.handle, kind: 'hot', lang: /[іїєґ]/i.test(text) ? 'uk' : 'en' });
        }
      }
    } catch (error) {
      console.error('Bluesky:', error.message);
    }
    await sleep(1500);
  }
  return uniq(out, (x) => x.title);
}

export const readers = { newsOwners, villageOpenings, veteranFund, veteranCatalog, vatra, nashyPoland, bluesky };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const only = process.argv.slice(2);
  for (const [name, read] of Object.entries(readers).filter(([key]) => !only.length || only.includes(key))) {
    try {
      const list = await read();
      const lines = list.map((x) => `  ${(x.published || '-').slice(0, 10)} ${x.title.slice(0, 150)} | ${x.city || x.country || ''} | ${x.author || ''} | ${x.url.slice(0, 110)}`);
      console.log([`## ${name}: ${list.length}`, ...lines].join('\n'));
    } catch (error) {
      console.log(`## ${name}: ПОМИЛКА ${error.message}`);
    }
  }
}
