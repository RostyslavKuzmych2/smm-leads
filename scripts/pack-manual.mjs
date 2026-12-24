#!/usr/bin/env node
// Ручні ліди зі скіла (curated-*.json) і тексти відповідей -> зашифрований manual.json.
// node scripts/pack-manual.mjs <папка скіла> <ім'я в повідомленнях>
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './lib.mjs';
import { open, password, seal } from './crypto.mjs';

const [skill, name] = process.argv.slice(2);
const target = join(root, 'manual.json');
const secret = password();
const old = existsSync(target) ? open(readFileSync(target, 'utf8'), secret) : null;
const { replies, remind, brief, enReplies } = JSON.parse(readFileSync(join(skill, 'texts.json'), 'utf8'));
const leads = new Map((old?.value.leads || []).map((lead) => [lead.url, lead]));
readdirSync(join(skill, 'leads')).filter((file) => /^curated-.*\.json$/.test(file)).sort().forEach((file) => {
  const { date, leads: list } = JSON.parse(readFileSync(join(skill, 'leads', file), 'utf8'));
  list.forEach((lead) => leads.set(lead.url, { ...lead, manual: true, firstSeen: leads.get(lead.url)?.firstSeen || `${date}T00:00:00.000Z` }));
});
const value = { name: name || old?.value.name || "{ім'я}", texts: { replies, remind, brief, enReplies }, leads: [...leads.values()] };
writeFileSync(target, seal(value, secret, old?.salt));
console.log(`${value.leads.length} ручних лідів -> ${target}`);
