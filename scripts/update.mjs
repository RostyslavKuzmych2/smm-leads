#!/usr/bin/env node
// Збирає ліди, відбирає нові, додає до попереднього списку, шифрує й готує site/.
// Вхід: state/data.json (попередній список), state/pc.json (зібране з домашнього комп'ютера), manual.json (ручні ліди).
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config, root } from './lib.mjs';
import { RULES, judge } from './ai.mjs';
import { collectAll } from './collected.mjs';
import { open, password, seal } from './crypto.mjs';
import { openings } from './openings.mjs';
import { applyVerdict, junk, offeredManual, select } from './select.mjs';
import { searchThreads } from './search.mjs';
import { contactOf, inOffice, lowPay } from './wishes.mjs';

const DAY = 864e5;
const secret = password();
const now = Date.now();
const load = (...path) => (existsSync(join(root, ...path)) ? open(readFileSync(join(root, ...path), 'utf8'), secret) : null);
// Зіпсований файл або не той пароль зупиняє роботу тут, тож старий список не буде затерто.
const previous = load('state', 'data.json');
const pc = load('state', 'pc.json')?.value;
const manual = load('manual.json')?.value || { name: "{ім'я}", texts: {}, leads: [] };

// Новини про відкриття й каталоги змінюються повільно: читаємо їх раз на 3 години.
const openingsAt = previous?.value.openingsAt;
const openingsDue = !openingsAt || !previous.value.openingsStats?.easyweek || now - Date.parse(openingsAt) > 3 * 36e5;
const [{ leads: here, stats }, cold, threads] = await Promise.all([collectAll(), openingsDue ? openings(manual.name, new Set((previous?.value.leads || []).map((lead) => lead.adUrl))) : null, searchThreads(previous?.value.threadsState, previous?.value.budget, now)]);
here.push(...threads.leads);
Object.assign(stats, threads.stats, cold?.stats || previous?.value.openingsStats);
if (!Object.values(stats).some((item) => item.read > 0) && !pc) {
  throw new Error('жодне джерело не відповіло, список лишається попереднім');
}
const fromPc = pc && now - Date.parse(pc.at) < 3 * DAY ? pc : { leads: [], stats: {} };
Object.entries(fromPc.stats).filter(([name, item]) => item.read && !stats[name]?.read).forEach(([name, item]) => {
  stats[name] = { read: item.read, pc: true };
});

// Вакансії показуємо 10 днів, новини про відкриття 21 день.
const young = (date, days = config.days) => now - Date.parse(date) < days * DAY;
const current = (lead) => young(lead.published, lead.kind === 'cold' ? 21 : config.days);
const manualUrls = new Set(manual.leads.map((lead) => lead.url));
// rejected: адреси, які Claude уже відхилив, щоб не платити за них удруге.
const rejected = Object.fromEntries(Object.entries((previous?.value.rules === RULES && previous.value.rejected) || {}).filter(([, date]) => young(date)));
const kept = new Map((previous?.value.leads || [])
  .filter((lead) => !lead.manual && !manualUrls.has(lead.url) && current(lead)
    && (lead.kind === 'cold' || 'contact' in lead) && (lead.ai || !junk(lead))).map((lead) => [lead.url, lead]));
const print = (lead) => `${lead.source}${lead.name}`.toLowerCase().replace(/[^\p{L}]/gu, '');
const seen = new Set();
const candidates = [];
[...here, ...fromPc.leads].forEach((raw) => {
  const item = select(raw, manual.name, now);
  if (!item || manualUrls.has(item.lead.url) || rejected[item.lead.url] || kept.get(item.lead.url)?.ai === RULES) {
    return;
  }
  if (!seen.has(item.lead.url) && !seen.has(print(item.lead))) {
    seen.add(item.lead.url).add(print(item.lead));
    candidates.push(item);
  }
});
candidates.sort((a, b) => Number(b.rule) - Number(a.rule) || b.lead.published.localeCompare(a.lead.published));

const { results, budget, problem } = await judge(candidates, threads.budget, manual.name, new Date(now));
let added = 0;
candidates.forEach(({ lead, rule }) => {
  const verdict = results.get(lead.url);
  if (verdict?.verdict === 'no') {
    rejected[lead.url] = lead.published;
    kept.delete(lead.url);
  } else if (verdict || (rule && !kept.get(lead.url)?.ai)) {
    const firstSeen = kept.get(lead.url)?.firstSeen || new Date(now).toISOString();
    added += kept.has(lead.url) ? 0 : 1;
    kept.set(lead.url, { ...(verdict ? applyVerdict(lead, verdict) : lead), firstSeen });
  }
});

(cold?.leads || []).filter((lead) => !kept.has(lead.url) && !manualUrls.has(lead.url) && current(lead)).forEach((lead) => {
  added++;
  kept.set(lead.url, { ...lead, firstSeen: new Date(now).toISOString() });
});

const handmade = manual.leads.filter((lead) => (lead.kind === 'cold' ? young(lead.firstSeen, 45)
  : young(lead.published) && offeredManual(lead) && !inOffice({ ...lead, title: lead.name, text: `${lead.need}\n${lead.note}\n${lead.why}` })
    && !lowPay({ title: lead.name, text: lead.need })))
  .map((lead) => (lead.kind === 'cold' ? lead : { ...lead, contact: contactOf({ ...lead, text: lead.need }) }));
const data = { ...manual.texts, updated: new Date(now).toISOString(), stats, budget, rejected, rules: RULES,
  name: manual.name, niches: config.niches.map(({ name, proof, ads }) => ({ name, proof, ads })),
  threadsState: threads.state,
  openingsAt: cold ? new Date(now).toISOString() : openingsAt, openingsStats: cold?.stats || previous?.value.openingsStats,
  leads: [...handmade, ...kept.values()] };
mkdirSync(join(root, 'site'), { recursive: true });
writeFileSync(join(root, 'site', 'data.json'), seal(data, secret, previous?.salt));
copyFileSync(join(root, 'scripts', 'page.html'), join(root, 'site', 'index.html'));
writeFileSync(join(root, 'site', 'robots.txt'), 'User-agent: *\nDisallow: /\n');
// Журнал GitHub публічний: лише кількості, без назв і текстів.
console.log(JSON.stringify({
  total: data.leads.length, added, manual: handmade.length, candidates: candidates.length, judged: results.size,
  rejected: Object.keys(rejected).length, usdThisMonth: Number(budget.usd.toFixed(4)), ai: problem || 'ok',
}));
console.table(Object.fromEntries(Object.entries(stats).map(([name, item]) => [name, { read: item.read, note: item.pc ? 'з комп\'ютера' : item.error || (item.found === undefined ? '' : `знайдено ${item.found}, свіжих ${item.fresh}`) }])));
