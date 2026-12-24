import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const config = JSON.parse(readFileSync(join(root, 'config.json'), 'utf8'));
export const readJson = (path, fallback) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : fallback);
const re = (source) => new RegExp(source, 'iu');
const rules = Object.fromEntries(['wanted', 'seller', 'reject', 'russian'].map((key) => [key, re(config[key])]));
const niches = config.niches.map((niche) => ({ ...niche, re: re(niche.re) }));

export const nicheOf = (...texts) => {
  for (const text of texts) {
    const hit = niches.find((niche) => niche.re.test(text || ''));
    if (hit) {
      return hit;
    }
  }
  return null;
};

// Причина відсіву або null, якщо це справжній запит на SMM.
export function rejectReason(lead, now = Date.now()) {
  const head = `${lead.title}\n${lead.text.slice(0, lead.source === 'Threads' ? 600 : 250)}`;
  const all = `${lead.title}\n${lead.text}`;
  if (!rules.wanted.test(lead.titleOnly ? lead.title : head)) {
    return 'не про SMM';
  }
  if (!lead.published || now - Date.parse(lead.published) > config.days * 864e5) {
    return 'старе або без дати';
  }
  if (rules.seller.test(head)) {
    return 'сам пропонує послуги';
  }
  // Лише заголовок і початок: «підтримуємо ЗСУ» в кінці вакансії не робить її військовою.
  if (rules.reject.test(head)) {
    return 'небажана тема';
  }
  if (rules.russian.test(all) || (/[ыэъё]/i.test(all) && !/[іїєґ]/i.test(all))) {
    return 'не український ринок';
  }
  return null;
}

export function score(lead, now = Date.now()) {
  const all = `${lead.title}\n${lead.text}`;
  const age = (now - Date.parse(lead.published)) / 864e5;
  const why = [];
  let points = 0;
  const add = (value, label) => {
    points += value;
    why.push(label);
  };
  if (age <= 2) {
    add(3, 'свіже');
  } else if (age <= 7) {
    add(1, 'цього тижня');
  }
  if (lead.source === 'Threads' || lead.source === 'Freelancehunt') {
    add(2, 'шукають виконавця, а не працівника');
  }
  if (/віддален|дистанц|remote|фріланс|часткова|неповн|проєктн|підробіт/i.test(all)) {
    add(2, 'віддалено або часткова зайнятість');
  }
  if (/офіс|office|повна зайнятість|повний робочий/i.test(all)) {
    add(-2, 'схоже на роботу в штаті');
  }
  if (lead.niche) {
    add(1, `ніша з портфоліо: ${lead.niche.name}`);
  }
  return { points, why };
}
