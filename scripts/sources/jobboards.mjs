#!/usr/bin/env node
// Сайти вакансій як джерело гарячих клієнтів. Запуск: node jobboards.mjs [читач ...]
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const run = promisify(execFile);
const DAY = 864e5;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const decode = (text) => (text || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;|&rsquo;/g, "'")
  .replace(/&laquo;/g, '«').replace(/&raquo;/g, '»').replace(/&[mn]dash;/g, '-').replace(/&nbsp;/g, ' ')
  .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))).replace(/&amp;/g, '&');
const strip = (html) => decode(decode(html).replace(/<br\s*\/?>|<\/(?:p|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' '))
  .replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
const iso = (value) => {
  const time = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
};
const first = (text, re) => (text.match(re) || [])[1] || '';
const langOf = (text) => (/[а-яіїєґ]{4}/i.test(text) ? 'uk' : 'en');

// Повтор лише для збоїв мережі. Відповідь 4xx/5xx (curl 22) означає відмову сайту, її не повторюємо.
async function get(url, extra = []) {
  for (let attempt = 1; ; attempt++) {
    try {
      const { stdout } = await run('curl', ['-sfL', '-m', '30', '-A', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        '-H', 'Accept-Language: uk,en;q=0.8', ...extra, url], { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024 });
      return stdout;
    } catch (error) {
      if (error.code === 22 || attempt === 3) {
        throw new Error(`curl ${error.code}: ${url.slice(0, 110)}`);
      }
      await sleep(5000);
    }
  }
}

const rssItems = (xml) => [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) => {
  const tag = (name) => strip(first(item, new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)));
  return { tag, title: tag('title'), text: tag('description'), url: tag('link').split('?')[0], published: iso(tag('pubDate')) };
});
const jobPosting = (html) => {
  for (const [, block] of html.matchAll(/<script[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const data = [JSON.parse(block)].flat().find((item) => item['@type'] === 'JobPosting');
      if (data) {
        return data;
      }
    } catch { /* зіпсований блок пропускаємо */ }
  }
  return null;
};
const topic = /smm|смм|соц(?:іальн\S*|\.)?\s*мереж|соцмереж|instagram|інстаграм|reels|рілс|контент|таргет|мобілограф|social|content|ugc|tik ?tok|тік ?ток|community|influencer|short.form|paid media|meta ads/i;
const fresh = (lead, days = 21) => lead.published && Date.now() - Date.parse(lead.published) <= days * DAY;
const unique = (leads) => [...new Map(leads.map((lead) => [lead.url, lead])).values()];
const sequence = async (items, pause, worker) => {
  const result = [];
  for (const [index, item] of items.entries()) {
    if (index) {
      await sleep(pause);
    }
    result.push(...await worker(item));
  }
  return result;
};

export const readers = {
  // Рубрики SMM/контент + пошук. smm=смм та instagram=інстаграм OLX зводить сам, дублювати запити не треба.
  async olx() {
    const paths = ['rabota/marketing-reklama-dizayn/smm-menedzher', 'rabota/marketing-reklama-dizayn/kontent-menedzher',
      'rabota/q-smm', 'rabota/q-smm|2', 'rabota/q-smm|3', 'rabota/q-instagram', 'rabota/q-instagram|2',
      'rabota/q-reels', 'rabota/q-tiktok', 'rabota/q-контент-мейкер', 'rabota/q-таргетолог'];
    const leads = await sequence(paths, 2500, async (entry) => {
      const [path, page = 1] = entry.split('|');
      const html = await get(`https://www.olx.ua/uk/${encodeURI(path)}/?search%5Border%5D=created_at:desc&page=${page}`);
      const raw = first(html, /__PRERENDERED_STATE__\s*=\s*("(?:[^"\\]|\\.)*")/);
      if (!raw) {
        throw new Error('OLX: немає __PRERENDERED_STATE__');
      }
      return JSON.parse(JSON.parse(raw)).listing.listing.ads
        // isJob=false - рубрика «Послуги» (продавці SMM), 3677 - військова служба
        .filter((ad) => ad.isJob && ad.category?.id !== 3677 && topic.test(ad.title))
        .map((ad) => {
          const created = Date.parse(ad.createdTime);
          // Поновлене оголошення віком до 120 днів ще актуальне: беремо дату поновлення, створення лишаємо в created
          const revived = Date.now() - created <= 120 * DAY;
          return {
            title: ad.title, text: strip(ad.description), url: ad.url, source: 'OLX', kind: 'hot', lang: 'uk', country: 'UA',
            published: iso(revived ? ad.lastRefreshTime || ad.createdTime : ad.createdTime), created: iso(ad.createdTime),
            city: ad.location?.cityName || '', author: ad.user?.name || '',
          };
        });
    });
    return unique(leads);
  },

  async djinni() {
    const part = new Set((await rssItems(await get('https://djinni.co/jobs/rss/?all_keywords=smm&employment=parttime'))).map((item) => item.url));
    const queries = ['smm', 'instagram', 'контент-мейкер', 'reels'];
    const leads = await sequence(queries, 2000, async (query) => rssItems(
      await get(`https://djinni.co/jobs/rss/?all_keywords=${encodeURIComponent(query)}`)));
    return unique(leads.filter((item) => topic.test(item.title)).map(({ tag, ...item }) => ({
      ...item, source: 'Djinni', kind: 'hot', lang: langOf(item.text), partTime: part.has(item.url),
    })));
  },

  // Стрічка DOU обрізана на 25 записах, тому потрібен і окремий віддалений зріз.
  async dou() {
    const leads = await sequence(['smm', 'smm&remote', 'ugc', 'tiktok'], 1500, async (query) => rssItems(
      await get(`https://jobs.dou.ua/vacancies/feeds/?search=${query}`)));
    return unique(leads.filter((item) => topic.test(item.title)).map(({ tag, ...item }) => ({
      ...item, source: 'DOU', kind: 'hot', lang: langOf(item.text),
      author: first(item.title, / в ([^,]+?)(?:,|$)/), remote: /віддалено/i.test(item.title),
    })));
  },

  // У списку немає повного опису й дати: сторінку вакансії читаємо лише для записів про SMM.
  async happymonday() {
    const cards = await sequence([1, 2, 3, 4], 2500, async (page) => (
      await get(`https://happymonday.ua/jobs-search/search=smm${page > 1 ? `/page/${page}` : ''}`))
      .split(/<div class="job_card\s/).slice(1).map((card) => ({
        id: first(card, /data-post-id=['"](\d+)/), title: strip(first(card, /job_card__title">([\s\S]*?)<\/div>/)),
        author: strip(first(card, /job_card_company"[^>]*>([\s\S]*?)<\/a>/)),
        city: strip(first(card, /_joblocation">([\s\S]*?)<\/span>/)).replace(/\s+/g, ' '),
        mode: strip(first(card, /_jobremote">([\s\S]*?)<\/span>/)).replace(/\s+/g, ' '),
      })));
    const wanted = [...new Map(cards.filter((card) => card.id && topic.test(card.title)).map((card) => [card.id, card])).values()];
    return sequence(wanted, 1200, async ({ id, mode, ...card }) => {
      const url = `https://happymonday.ua/jobs/${id}`;
      const html = await get(url);
      const body = strip(html.slice(html.indexOf('<h1')).replace(/<(script|style|svg)[\s\S]*?<\/\1>/g, '')).slice(0, 6000);
      return [{
        ...card, text: `${mode}\n${body}`, url, source: 'Happy Monday', kind: 'hot', lang: 'uk',
        published: iso(first(html, /og:updated_time" content="([^"]+)/)), dateIsUpdate: true,
      }];
    });
  },

  // Той самий публічний запит, який робить сторінка пошуку grc.ua. created - вік у днях.
  async grc() {
    const leads = await sequence(['smm', 'instagram', 'reels', 'таргетолог'], 2000, async (keyword) => {
      const body = { guid: '', user_id: '', keyword, job_city: '', category_slug: '', subcategory_slug: '', positionFrom: 0, seo_slug: '' };
      const data = JSON.parse(await get('https://grc.ua/api/job/listing', ['-H', 'Content-Type: application/json', '-d', JSON.stringify(body)]));
      return data.response.jobs.map((job) => ({
        title: job.title, text: `${job.work_type || ''}\n${strip(job.description)}`, kind: 'hot', lang: 'uk', source: 'GRC',
        url: `https://grc.ua/jobdescription/${job.slug}/${job.cat_slug}`, city: job.job_city || '', author: job.company_name || '',
        published: new Date(Date.now() - Number(job.created) * DAY).toISOString(),
      }));
    });
    return unique(leads.filter((lead) => topic.test(lead.title)));
  },

  async jobsua() {
    const links = await sequence(['smm', 'targetolog', 'instagram'], 2500, async (query) => {
      const html = await get(`https://jobs.ua/vacancy/rabota-${query}?period=30`);
      return [...html.matchAll(/js-item_title" href="([^"]+)" title="(?:Робота )?([^"]+)"/g)].map(([, url, title]) => ({ url, title }));
    });
    return sequence(unique(links.filter((link) => topic.test(link.title))).slice(0, 12), 2000, async ({ url, title }) => {
      const job = jobPosting(await get(url));
      return job ? [{
        title, url, text: strip(job.description), published: iso(job.datePosted), source: 'Jobs.ua', kind: 'hot', lang: 'uk',
        city: job.jobLocation?.address?.addressLocality || '', author: job.hiringOrganization?.name || '',
      }] : [];
    });
  },

  async cases() {
    const html = await get('https://cases.media/vacancies/smm');
    const ids = [...new Set([...html.matchAll(/\/vacancies\/job\/(\d+)/g)].map(([, id]) => id))];
    return sequence(ids, 2000, async (id) => {
      const url = `https://cases.media/vacancies/job/${id}`;
      const job = jobPosting(await get(url));
      return job ? [{
        title: strip(job.title), text: `${job.employmentType || ''}\n${strip(job.description)}`, url, source: 'CASES', kind: 'hot',
        lang: langOf(job.description), published: iso(job.datePosted), author: job.hiringOrganization?.name || '',
      }] : [];
    });
  },

  // country=UA лишає тільки вакансії, відкриті для людини з України.
  async himalayas() {
    const queries = ['social media', 'instagram', 'content creator', 'tiktok', 'community manager', 'meta ads']
      .flatMap((q) => ['Contractor', 'Part Time'].map((type) => ({ q, type })));
    const leads = await sequence([...queries, { q: 'social media', type: '' }], 1500, async ({ q, type }) => {
      const params = new URLSearchParams({ q, country: 'UA', sort: 'recent', ai_training: 'hide', ...(type && { employment_type: type }) });
      return JSON.parse(await get(`https://himalayas.app/jobs/api/search?${params}`)).jobs.map((job) => ({
        title: strip(job.title), text: `${job.employmentType}\n${strip(job.description)}`, url: job.guid, source: 'Himalayas', kind: 'hot',
        author: strip(job.companyName), lang: langOf(job.description), published: iso(job.pubDate < 1e12 ? job.pubDate * 1000 : job.pubDate),
        country: job.locationRestrictions.length ? `обмежено: ${job.locationRestrictions.length} країн, Україна є` : 'весь світ',
        partTime: job.employmentType === 'Part Time', contract: job.employmentType === 'Contractor',
      }));
    });
    return unique(leads.filter((lead) => topic.test(lead.title)));
  },

  async jobicy() {
    const queries = ['geo=ukraine&tag=social%20media', 'geo=ukraine&industry=marketing', 'geo=europe&tag=social%20media'];
    const leads = await sequence(queries, 2000, async (query) => JSON.parse(
      await get(`https://jobicy.com/api/v2/remote-jobs?count=50&${query}`)).jobs.map((job) => ({
      title: strip(job.jobTitle), text: `${[job.jobType].flat().join(', ')}\n${strip(job.jobDescription || job.jobExcerpt)}`, url: job.url,
      published: iso(job.pubDate), source: 'Jobicy', kind: 'hot', lang: 'en', author: strip(job.companyName), country: strip(job.jobGeo),
      contract: /contract|freelance/i.test(String(job.jobType)), partTime: /part/i.test(String(job.jobType)),
    })));
    return unique(leads.filter((lead) => topic.test(lead.title) && /anywhere|worldwide|ukraine|europe|emea/i.test(lead.country)));
  },

  async dynamite() {
    const html = await get('https://dynamitejobs.com/remote-jobs/marketing');
    const links = [...new Set([...html.matchAll(/href="(\/company\/[^"]+\/remote-job\/[^"]+)"/g)].map(([, href]) => href))]
      .filter((href) => topic.test(href.replace(/-/g, ' ')));
    return sequence(links, 2000, async (href) => {
      const url = `https://dynamitejobs.com${href}`;
      const job = jobPosting(await get(url));
      if (!job) {
        return [];
      }
      const countries = [job.applicantLocationRequirements || []].flat().map((item) => item.name);
      return [{
        title: strip(job.title), text: `${job.employmentType}\n${strip(job.description)}`, url, source: 'Dynamite Jobs', kind: 'hot', lang: 'en',
        published: iso(job.datePosted), author: job.hiringOrganization?.name || '',
        country: !countries.length ? 'не вказано' : countries.includes('Ukraine') ? `обмежено: ${countries.length} країн, Україна є`
          : `лише: ${countries.slice(0, 4).join(', ')}`,
      }];
    });
  },

  async jobspresso() {
    const leads = await sequence(['social media', 'content creator'], 2000, async (query) => rssItems(
      await get(`https://jobspresso.co/?feed=job_feed&search_keywords=${encodeURIComponent(query)}`)).map(({ tag, ...item }) => {
      const [author, country] = tag('dc:creator').replace(/\]\]>/g, '').split('⚲').map((part) => part.trim());
      return {
        ...item, text: tag('content:encoded') || item.text, source: 'Jobspresso', kind: 'hot', lang: 'en', author, country: country || 'не вказано',
      };
    }));
    return unique(leads.filter((lead) => topic.test(lead.title)));
  },

  async weworkremotely() {
    const items = rssItems(await get('https://weworkremotely.com/categories/remote-sales-and-marketing-jobs.rss'));
    return items.filter((item) => topic.test(item.title)).map(({ tag, ...item }) => ({
      ...item, title: item.title.replace(/^[^:]+:\s*/, ''), author: first(item.title, /^([^:]+):/), text: `${tag('type')}\n${item.text}`,
      source: 'We Work Remotely', kind: 'hot', lang: 'en', country: [tag('region'), tag('country')].filter(Boolean).join('; '),
      contract: /contract|freelance|part/i.test(tag('type')),
    }));
  },
};

// Чи підійде роботодавцю підрядник замість штатної людини.
const STOP = [
  ['військова служба', /(?:^|[^\p{L}])(?:зсу|тро|обрмп|омбр)(?!\p{L})|військовослужбов|військов\S+ (?:частин|служб)|бригад[аиіу] |батальйон|(?:прикордонн|десантно)\S*|головне управління розвідки|army/iu],
  ['азарт, нутра, дейтинг, крипта', /igaming|gambling|betting|casino|казино|беттінг|гембл|nutra|нутра|onlyfans|nsfw|adult|dating|дейтинг|crypto|крипто|web3|forex|трейдинг|арбітраж|affiliate|poker/iu],
  ['не SMM: ефіри, накрутка, медіабаїнг', /стрімер|streamer|tiktok live|прям(?:их|і|ими) ефір|ведуч[аиу]\S* ефір|гнати трафік|акаунтів в інста|(?:сітк|ферм)\S+ акаунт|farm|media buyer|медіабаїн|user acquisition|мовний|linguist|\bintern\b|стажер/iu],
  ['підрядників не беруть', /фрілансер\S* (?:та агенці\S* )?не розгляда|агенці\S* (?:та|і|й) фрілансер\S* не розгляда|no (?:agencies|freelancers)|agencies need not apply/iu],
  ['сам пропонує послуги', /(?:^|\n|\. ?)я (?:професійн|smm|смм|шукаю проє?кт)|пропоную (?:вам )?(?:свої|послуг)|шукаю проє?кт|мої (?:послуги|переваги)|що можу зробити для вас|допомагаю показати/iu],
  ['обмеження: громадянство, резидентство, native', /authorized to work in|work authorization|(?:us|u\.s\.|uk|eu) citizens?|must (?:be based|reside|live) in|w-?2 (?:employee|position)|native[- ](?:level )?english|native english speaker|on-?site only/iu],
  ['без оплати', /unpaid|без оплати|волонтер/iu],
];
const SIGNALS = [
  [3, 'часткова зайнятість або проєкт', /частков\S* зайнят|неповн\S* (?:зайнят|робоч|день)|не повний робочий|part[- ]?time|fractional|\d ?(?:-|–)? ?\d? ?годин\S* на (?:день|тиждень)|на \d годин|hours (?:per|a) week|проєктн\S+ (?:робот|зайнят)|разов\S+ зйомк/iu],
  [3, 'контракт або фриланс', /фріланс|freelanc|contract(?:or)?\b|підрядник|аутсорс|за проє?кт/iu],
  [2, 'віддалено', /віддален|дистанц|remote|онлайн[ -]робот|робота онлайн/iu],
  [1, 'гнучкий графік', /(?:гнучк|вільн)\S* графік|flexible (?:hours|schedule)/iu],
  [2, 'пише сам власник', /(?:^|[\n.!?] ?)(?:шукаю|потрібен|потрібна|потребен|ищу|мені потріб)|i(?:'m| am) looking for|our founder|founder-led|small (?:founder|team)|невелик\S+ команд|(?:я|мене звати) .{0,25}(?:власни|засновни)/iu],
  [2, 'малий бізнес із портфельної ніші', /салон|студі[яїю] (?:крас|манік|масаж|краси)|манікюр|косметолог|стоматолог|клінік|магазин|шоурум|бренд\S* (?:жіночого |чоловічого |дитячого )?одяг|квітк|флорист|кав'?ярн|ресторан|кафе|пекарн|кондитер|готел|прокат|туристич|нерухом|рієлт|ріелт|забудов|будівництв|автосервіс|сто та|онлайн-школ|interior|architect|hotel|resort|boutique|restaurant|coach|salon|clinic|e-?commerce brand|wall panels/iu],
  [-3, 'повний день в офісі', /робот\S* в офісі|в офісі|обов.?язково бути в|пн.{0,3}пт|з 9[:.]00|office-based|in-office/iu],
  [-2, 'повна зайнятість', /повн\S+ (?:зайнят|робочий день)|full[-_ ]?time/iu],
  [-3, 'соцпакет великої компанії', /медичн\S+ страхув|health insurance|401\(?k|equity|parental leave|оплачуван\S+ відпустк|бронюванн|корпоративн\S+ (?:англ|навч|заход)|лікарнян|офіційн\S+ (?:працевлашт|оформл)|спортивн\S+ тренуван/iu],
  [-4, 'велика компанія', /холдинг|holding|корпораці|(?:[5-9]\d|\d{3,}|\d[ ,.]\d{3})\+? (?:\S+ )?(?:фахівц|співробітник|людей|спеціаліст|people|specialists|employees)|nyse|fortune 500|продуктов\S+ (?:it|іт)|екосистем|product (?:it )?company|multi-?product/iu],
  [-4, 'агенція або рекрутер', /агенці[яїю]|agency|рекрутинг|recruit|наш(?:ого|им) (?:клієнт|партнер)|our client|клієнтськ\S+ проє?кт|digital-студі/iu],
  [-4, 'громадський або державний сектор', /(?:^|[^\p{L}])(?:го|бф|гс|ку)(?!\p{L})|громадськ\S+ (?:організац|спілк)|благодійн|(?:^|[^\p{L}])фонд|фундаці|\bngo\b|foundation|міністер|державн\S+ (?:підприєм|установ)|міськ\S+ рад|university|університет/iu],
  [-2, 'керівна або старша роль', /head of|team lead|lead\b|senior|director|керівник (?:відділ|напрям)/iu],
];

export function fit(lead) {
  const head = `${lead.title}\n${lead.author || ''}\n${lead.text.slice(0, 700)}`;
  const all = `${lead.title}\n${lead.author || ''}\n${lead.text}`;
  const stop = STOP.find(([, re], index) => re.test(index < 3 ? head : all));
  if (stop) {
    return { verdict: 'ні', points: -9, why: [stop[0]] };
  }
  const why = [];
  let points = 0;
  for (const [value, label, re] of SIGNALS) {
    const structured = (label.startsWith('часткова') && lead.partTime) || (label.startsWith('контракт') && lead.contract)
      || (label === 'віддалено' && lead.remote);
    // Розмір компанії, сектор і роль видно з назви та першого абзацу; умови шукаємо в усьому тексті.
    const scope = /велика|агенція|громадський/.test(label) ? head : /керівна/.test(label) ? lead.title : all;
    if (structured || re.test(scope)) {
      points += value;
      why.push(`${value > 0 ? '+' : ''}${value} ${label}`);
    }
  }
  return { verdict: points >= 4 ? 'писати' : points >= 1 ? 'перевірити' : 'ні', points, why };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(readers);
  const failures = [];
  const all = (await Promise.all(names.map(async (name) => {
    try {
      const leads = await readers[name]();
      console.log(name.padEnd(16), 'усього', String(leads.length).padStart(3), ' за 21 день', leads.filter((lead) => fresh(lead)).length);
      return leads.map((lead) => ({ ...lead, reader: name, fit: fit(lead) }));
    } catch (error) {
      failures.push(`${name}: ${String(error.message).split('\n')[0]}`);
      return [];
    }
  }))).flat();
  writeFileSync(join(dirname(fileURLToPath(import.meta.url)), 'jobboards-raw', 'out.json'), JSON.stringify(all, null, 1));
  console.log('збої:', failures);
}
