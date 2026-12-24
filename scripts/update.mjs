#!/usr/bin/env node
// Збирає ліди, відбирає нові, додає до попереднього списку, шифрує й готує site/.
// Вхід: state/data.json (попередній список), state/pc.json (зібране з домашнього комп'ютера), manual.json (ручні ліди).
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config, root } from './lib.mjs';
import { judge } from './ai.mjs';
import { collectAll } from './collected.mjs';
import { open, password, seal } from './crypto.mjs';
import { applyVerdict, junk, select } from './select.mjs';
import { readThreads } from './threads.mjs';

const DAY = 864e5;
const secret = password();
const now = Date.now();
const load = (...path) => (existsSync(join(root, ...path)) ? open(readFileSync(join(root, ...path), 'utf8'), secret) : null);
// Зіпсований файл або не той пароль зупиняє роботу тут, тож старий список не буде затерто.
const previous = load('state', 'data.json');
const pc = load('state', 'pc.json')?.value;
const manual = load('manual.json')?.value || { name: "{ім'я}", texts: {}, leads: [] };

const [{ leads: here, stats }, threads] = await Promise.all([collectAll(), readThreads().catch((error) => ({
  leads: [], stats: { threads: { read: 0, error: String(error.message).split('\n')[0].slice(0, 140) } },
}))]);
here.push(...threads.leads);
Object.assign(stats, threads.stats);
if (!Object.values(stats).some((item) => item.read > 0) && !pc) {
  throw new Error('жодне джерело не відповіло, список лишається попереднім');
}
const fromPc = pc && now - Date.parse(pc.at) < 3 * DAY ? pc : { leads: [], stats: {} };
Object.entries(fromPc.stats).filter(([name, item]) => item.read && !stats[name]?.read).forEach(([name, item]) => {
  stats[name] = { read: item.read, pc: true };
});

const young = (date) => now - Date.parse(date) < config.days * DAY;
const manualUrls = new Set(manual.leads.map((lead) => lead.url));
// rejected: адреси, які Claude уже відхилив, щоб не платити за них удруге.
const rejected = Object.fromEntries(Object.entries(previous?.value.rejected || {}).filter(([, date]) => young(date)));
const kept = new Map((previous?.value.leads || [])
  .filter((lead) => !lead.manual && !manualUrls.has(lead.url) && young(lead.published) && (lead.ai || !junk(lead))).map((lead) => [lead.url, lead]));
const print = (lead) => `${lead.source}${lead.name}`.toLowerCase().replace(/[^\p{L}]/gu, '');
const seen = new Set();
const candidates = [];
[...here, ...fromPc.leads].forEach((raw) => {
  const item = select(raw, manual.name, now);
  if (!item || manualUrls.has(item.lead.url) || rejected[item.lead.url] || kept.get(item.lead.url)?.ai) {
    return;
  }
  if (!seen.has(item.lead.url) && !seen.has(print(item.lead))) {
    seen.add(item.lead.url).add(print(item.lead));
    candidates.push(item);
  }
});
candidates.sort((a, b) => Number(b.rule) - Number(a.rule) || b.lead.published.localeCompare(a.lead.published));

const { results, budget, problem } = await judge(candidates, previous?.value.budget, manual.name, new Date(now));
let added = 0;
candidates.forEach(({ lead, rule }) => {
  const verdict = results.get(lead.url);
  if (verdict?.verdict === 'no') {
    rejected[lead.url] = lead.published;
    kept.delete(lead.url);
  } else if (verdict || rule) {
    const firstSeen = kept.get(lead.url)?.firstSeen || new Date(now).toISOString();
    added += kept.has(lead.url) ? 0 : 1;
    kept.set(lead.url, { ...(verdict ? applyVerdict(lead, verdict) : lead), firstSeen });
  }
});

const handmade = manual.leads.filter((lead) => now - Date.parse(lead.firstSeen) < 45 * DAY);
const data = { ...manual.texts, updated: new Date(now).toISOString(), stats, budget, rejected, leads: [...handmade, ...kept.values()] };
mkdirSync(join(root, 'site'), { recursive: true });
writeFileSync(join(root, 'site', 'data.json'), seal(data, secret, previous?.salt));
copyFileSync(join(root, 'scripts', 'page.html'), join(root, 'site', 'index.html'));
writeFileSync(join(root, 'site', 'robots.txt'), 'User-agent: *\nDisallow: /\n');
// Журнал GitHub публічний: лише кількості, без назв і текстів.
console.log(JSON.stringify({
  total: data.leads.length, added, manual: handmade.length, candidates: candidates.length, judged: results.size,
  rejected: Object.keys(rejected).length, usdThisMonth: Number(budget.usd.toFixed(4)), ai: problem || 'ok',
}));
console.table(Object.fromEntries(Object.entries(stats).map(([name, item]) => [name, { read: item.read, note: item.pc ? 'з комп\'ютера' : item.error || '' }])));
