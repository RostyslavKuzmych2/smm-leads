// Відбір і оформлення автоматичних лідів.
import { RULES } from './ai.mjs';
import { nicheOf, rejectReason } from './lib.mjs';
import { fit } from './sources/jobboards.mjs';
import { contactOf, inOffice, lowPay } from './wishes.mjs';

const MARKETS = new Set(['Freelance.ua', 'Freelancers.in.ua', 'Freelancehunt', 'Freelancer.com', 'PeoplePerHour', 'Громадський простір', 'Tender.in.ua']);
const langOf = (lead) => lead.lang || (/[а-яіїєґ]{4}/i.test(lead.text) ? 'uk' : 'en');
const squash = (text) => text.replace(/\s+/g, ' ').trim();
const cut = (text, max) => (text.length <= max ? text : `${text.slice(0, max).replace(/\s+\S*$/, '')}…`);
const reachable = (country) => !country || /весь світ|Україна|^UA\b|ukraine|worldwide|anywhere|europe|emea|не вказано/i.test(country);

function message(lead, niche, name) {
  if (lead.lang === 'en') {
    return `Hi! I'm ${name}, a freelance social media manager from Ukraine. I saw your post "${cut(lead.name, 80)}". I handle strategy, copy, Reels and Stories. Is it still open, and would a freelancer work for you? Happy to send my portfolio.`;
  }
  const proof = niche ? ` Уже працювала з ${niche.proof}.` : '';
  if (lead.source === 'Threads') {
    return `Вітаю! Я ${name}, SMM-спеціалістка. Побачила ваш допис у Threads, що шукаєте SMM.${proof} Роблю стратегію, тексти, Reels і Stories. Вам потрібне ведення повністю чи якась частина? Надішлю портфоліо.`;
  }
  return MARKETS.has(lead.source)
    ? `Вітаю! Я ${name}, SMM-спеціалістка. Пишу щодо вашого завдання «${cut(lead.name, 80)}».${proof} Роблю стратегію, тексти, Reels і Stories. Ще актуально? Надішлю портфоліо.`
    : `Добрий день! Я ${name}, SMM-спеціалістка. Пишу щодо оголошення «${cut(lead.name, 80)}».${proof} Можу взяти ведення сторінок як підрядниця, не в штат. Вам підходить такий формат? Надішлю портфоліо.`;
}

// Те, що правила помилково пропускають. Claude такі записи оцінює сам, без нього вони не показуються.
const STAFF = /повна зайнятість|повний день в офісі|соцпакет великої компанії|велика компанія/;
const HARD_STAFF = /повний день в офісі|соцпакет великої компанії|велика компанія/;
const FLEXIBLE = /часткова зайнятість|контракт або фриланс/;
// У цих каналах малий бізнес і ФОП пишуть «повна зайнятість» за шаблоном, хоча робота віддалена.
const REMOTE_CHANNEL = /@(?:workua_remote|robotaua_now_remote)$/;
const OFF_TOPIC = /reddit|\bugc\b|відеограф|content writer|заблокован|розблокув|\bPA\b|personal assistant|\bC2\b|модельної зовнішності|фармер|УБТ|актор|ведуч(?:ий|а)|дизайнер інтер|technical content/i;
const OTHER_JOB = /копірайтер(?!.*(?:threads|instagram))|продав(?:ець|ц)|з продажу|асистент керівника/i;
// Лише ведення соцмереж і таргет: зйомка, монтаж, тексти й загальний маркетинг без SMM не потрібні.
const SERVICE = /smm|смм|соц(?:іальн\S*|\.)?\s*мереж|соцмереж|social media|таргет|(?:meta|facebook|instagram) ads|(?:веденн|вести|веде|manag|setup)\S*.{0,40}(?:instagram|інстаграм|threads|tiktok|сторін)|(?:instagram|інстаграм|threads|tiktok).{0,30}(?:manag|setup|веденн|specialist|спеціаліст)/iu;
const offered = (lead) => SERVICE.test(lead.source === 'Threads' ? `${lead.name}\n${lead.need}` : lead.name);

// Ручні записи описані своїми словами, тому для них ознак більше.
export const offeredManual = (lead) => SERVICE.test(`${lead.name}\n${lead.need}`)
  || /instagram|facebook|threads|stories|контент|просуванн/iu.test(lead.need);

export const junk = (lead) => lead.kind !== 'cold' && (!offered(lead) || lead.source === 'Bluesky' || OFF_TOPIC.test(`${lead.name}\n${lead.need}`) || OTHER_JOB.test(lead.name)
  || (!FLEXIBLE.test(lead.why) && (REMOTE_CHANNEL.test(lead.source) ? HARD_STAFF : STAFF).test(lead.note)));

// null: не підходить за жорсткими правилами. rule: чи пропустили б його самі правила, без Claude.
export function select(raw, name, now = Date.now()) {
  if (raw.kind && raw.kind !== 'hot') {
    return null;
  }
  const source = { ...raw, title: squash(raw.title || ''), text: raw.text || '' };
  if (!/^https:\/\//.test(source.url || '') || !source.title || rejectReason(source, now) || !reachable(source.country)
    || inOffice(source) || lowPay(source)) {
    return null;
  }
  const { verdict, points, why } = fit(source);
  // Стоп-слово в заголовку: відмова одразу. Лише в тексті: вирішує ШІ, самі правила такий запис не показують.
  const stopped = ({ points: sum, why: reasons }) => sum === -9 && reasons.length === 1 && !/^[+-]/.test(reasons[0]);
  if (stopped(fit({ ...source, text: '' }))) {
    return null;
  }
  const doubtful = stopped({ points, why });
  if (!SERVICE.test(source.source === 'Threads' ? source.text : source.title)) {
    return null;
  }
  const niche = nicheOf(source.title, source.text.slice(0, 700));
  const labels = (sign) => why.filter((item) => item.startsWith(sign)).map((item) => item.replace(/^\S+ /, '')).join(', ');
  const market = MARKETS.has(source.source);
  const city = (source.city || '').replace(/^UA\s*/, '');
  const lead = {
    url: source.url, name: source.source === 'Threads' ? `@${source.author}` : cut(source.title, 120), source: source.source, published: source.published, lang: langOf(source), kind: 'hot', contact: contactOf(source),
    city, tier: verdict === 'писати' || source.source === 'Threads' ? 1 : 2, type: market || source.source === 'Threads' ? 'order' : 'job', need: cut(squash(source.text), 420), why: labels('+'),
    note: [labels('-') && `Зверніть увагу: ${labels('-')}.`, market && 'Для відповіді на біржі може бути потрібен акаунт.'].filter(Boolean).join(' '),
  };
  const ready = { ...lead, msg: message(lead, niche, name) };
  return {
    lead: ready, text: source.text, experience: niche ? `працювала з ${niche.proof}` : '',
    // На біржах замовляють проєкт, а не працівника, тому нуль балів там не означає відмову.
    rule: !doubtful && (source.source === 'Threads' || verdict !== 'ні' || (REMOTE_CHANNEL.test(source.source) && points === 0) || (market && points === 0)) && !junk(ready),
  };
}

export const applyVerdict = (lead, item) => ({
  ...lead, tier: item.verdict === 'yes' ? 1 : 2, type: item.type, name: item.name || lead.name, need: item.need || lead.need, why: item.why, note: item.note,
  msg: item.msg || lead.msg, ai: RULES,
});
