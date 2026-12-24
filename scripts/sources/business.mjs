// LinkedIn тут немає навмисно: robots.txt і User Agreement 8.2 забороняють автоматичне читання.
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

async function villageOpenings(known, days = 45) {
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

// ---------- 6. «Наші в Польщі»: картки з Instagram, лише україномовні ----------
const VATRA_SKIP = /маркетинг|smm|таргет|it-послуг|веброзроб|юридич|переклад|логістик|перевезен|рекрут|бухгалт/i;

async function nashyPoland(known, days = 45) {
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

export const readers = { villageOpenings, newsOwners, nashyPoland };
