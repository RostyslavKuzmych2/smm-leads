// Пошук у Threads звичайним Chrome без входу в акаунт. Без входу Threads віддає лише кілька видач поспіль,
// тому за запуск до двох запитів, а порожня видача означає: зупинитися до наступного разу.
import { chromium } from 'playwright-core';
import { config } from './lib.mjs';

const PER_RUN = 2;
const SELLER = /шукаю (?:\S+ )?(?:smm|смм)?[- ]?(?:про[єе]кт|клієнт|робот|сторінк|замовлен)|шукаю (?:бренд|бізнес|експерт)|поч[аи]тк\S+ (?:smm|смм)|починаюч|новачк|помічник\S* .{0,25}агенці|в агенці|вільн\S+ місц|візьму|беру на веденн|моє портфоліо|навчу|курс/iu;

// Допис, автор якого сам шукає SMM; дописи тих, хто пропонує послуги, відкидаємо.
export function postLead(href, published, text) {
  const author = (href.match(/^\/@([\w.]+)\/post\//) || [])[1];
  return author && text && !SELLER.test(text) ? {
    title: text.split('\n')[0].slice(0, 140), text, url: `https://www.threads.com${href}`, published, source: 'Threads', author, kind: 'hot', lang: 'uk',
  } : null;
}

export async function readThreads(now = new Date()) {
  const all = config.threadsQueries;
  const start = (Math.floor(now.getTime() / 36e5) * PER_RUN) % all.length;
  const queries = Array.from({ length: Math.min(PER_RUN, all.length) }, (_, i) => all[(start + i) % all.length]);
  const browser = await chromium.launch({ channel: 'chrome' });
  const found = new Map();
  let read = 0;
  try {
    const page = await (await browser.newContext({ locale: 'uk-UA', viewport: { width: 1280, height: 900 } })).newPage();
    for (const query of queries) {
      const response = await page.goto(`https://www.threads.com/search?q=${encodeURIComponent(query)}&serp_type=default`, {
        waitUntil: 'domcontentloaded', timeout: 30e3,
      });
      if (!response?.ok()) {
        throw new Error(`Threads відповів ${response?.status()}`);
      }
      await page.waitForTimeout(6000);
      const posts = await page.evaluate(() => [...document.querySelectorAll('a[href*="/post/"] time')].map((time) => {
        let card = time.closest('a');
        const href = card.getAttribute('href').split('?')[0];
        while (card.parentElement && card.parentElement.querySelectorAll('a[href*="/post/"] time').length === 1) {
          card = card.parentElement;
        }
        return { href, date: time.dateTime, lines: card.innerText.split('\n').map((line) => line.trim()).filter(Boolean) };
      }));
      read += posts.length;
      posts.forEach((post) => {
        const dateAt = post.lines.findIndex((line) => /^\d+\s*(?:хв|год|дн|тиж|с)\.?$|^\d\d\.\d\d\.\d{4}$/i.test(line));
        const text = post.lines.slice(dateAt + 1).filter((line) => !/^[\d\s.,]+$|^(?:Перекласти|Перевести|Translate)$/.test(line)).join('\n');
        const lead = postLead(post.href, post.date, text);
        if (lead) {
          found.set(post.href, lead);
        }
      });
      if (!posts.length) {
        break;
      }
      await page.waitForTimeout(15000 + Math.random() * 10000);
    }
  } finally {
    await browser.close();
  }
  return { leads: [...found.values()], stats: { threads: { read } } };
}
