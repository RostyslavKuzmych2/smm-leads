#!/usr/bin/env node
// Збирає гарячі запити (хтось уже шукає SMM) з відкритих джерел -> leads/hot-<дата>.json
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { root, config, rejectReason } from './lib.mjs';

const run = promisify(execFile);
const decode = (text) => (text || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))).replace(/&amp;/g, '&');
const strip = (html) => decode(decode(html)).replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]+>/g, ' ')
  .replace(/[ \t\u00a0]+/g, ' ').replace(/\n\s+/g, '\n').trim();
const iso = (value) => (Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null);
const get = async (url) => (await run('curl', ['-sfL', '-m', '25', '-A', 'Mozilla/5.0', url], {
  encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
})).stdout;
const tag = (item, name) => strip((item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)) || [])[1]);

const rss = async (url, source, titleOnly) => [...(await get(url)).matchAll(/<item>([\s\S]*?)<\/item>/g)]
  .map(([, item]) => ({
    title: tag(item, 'title'), text: tag(item, 'description'), url: tag(item, 'link').split('?')[0],
    published: iso(tag(item, 'pubDate')), source, titleOnly,
  }));

const readers = {
  freelancehunt: () => rss('https://freelancehunt.com/projects.rss', 'Freelancehunt', false),
  async dou() {
    const jobs = await rss('https://jobs.dou.ua/vacancies/feeds/?search=smm', 'DOU', true);
    return jobs.filter((job) => /віддалено/i.test(job.title) && !/за кордоном/i.test(job.title));
  },
  async olx({ q, pages }) {
    const leads = [];
    for (let page = 1; page <= pages; page++) {
      const url = `https://www.olx.ua/uk/rabota/q-${encodeURIComponent(q)}/?search%5Border%5D=created_at:desc&page=${page}`;
      const raw = ((await get(url)).match(/__PRERENDERED_STATE__\s*=\s*("(?:[^"\\]|\\.)*")/) || [])[1];
      if (!raw) {
        throw new Error('немає __PRERENDERED_STATE__ (змінилась розмітка або блокування)');
      }
      const listing = JSON.parse(JSON.parse(raw)).listing.listing;
      leads.push(...listing.ads.map((ad) => ({
        title: ad.title, text: strip(ad.description), url: ad.url, published: iso(ad.createdTime), source: 'OLX',
        city: ad.location?.cityName || '', author: ad.user?.name || '', titleOnly: true,
      })));
      if (page >= (listing.totalPages || 1)) {
        break;
      }
    }
    return leads;
  },
  async telegram({ channel, pages }) {
    const leads = [];
    let before = '';
    for (let page = 0; page < pages; page++) {
      const html = await get(`https://t.me/s/${channel}${before}`);
      const ids = [];
      html.split('tgme_widget_message_wrap').slice(1).forEach((block) => {
        const post = (block.match(/data-post="([^"]+)"/) || [])[1];
        const text = strip((block.match(/js-message_text[^>]*>([\s\S]*?)<\/div>/) || [])[1]);
        if (post) {
          ids.push(Number(post.split('/')[1]));
          const title = text.split('\n').find((line) => /\p{L}{3}/u.test(line)) || '';
          leads.push({
            title: title.slice(0, 140), text, links: [...block.matchAll(/href="(https?:[^"]+)"/g)].map(([, href]) => href), url: `https://t.me/${post}`, source: `Telegram @${channel}`,
            published: iso((block.match(/<time[^>]+datetime="([^"]+)"/) || [])[1]),
          });
        }
      });
      if (!ids.length) {
        break;
      }
      before = `?before=${Math.min(...ids)}`;
    }
    return leads;
  },
};

const failures = [];
const stats = {};
const rejected = {};
const found = (await Promise.all(config.sources.map(async (source) => {
  const name = [source.type, source.channel || source.q].filter(Boolean).join(':');
  try {
    const leads = await readers[source.type](source);
    stats[name] = { read: leads.length, kept: 0 };
    if (!leads.length) {
      failures.push(`${name}: 0 записів`);
    }
    return leads.map((lead) => ({ ...lead, from: name }));
  } catch (error) {
    failures.push(`${name}: ${String(error.message).split('\n')[0].slice(0, 120)}`);
    return [];
  }
}))).flat();

const unique = new Map();
const texts = new Set();
found.forEach((lead) => {
  const reason = rejectReason(lead);
  if (reason) {
    (rejected[reason] ||= []).push(`${lead.title} [${lead.from}]`);
    return;
  }
  const print = lead.text.toLowerCase().replace(/[^\p{L}]/gu, '').slice(0, 160);
  if (!unique.has(lead.url) && !texts.has(print)) {
    texts.add(print);
    unique.set(lead.url, lead);
    stats[lead.from].kept++;
  }
});

const date = new Date().toISOString().slice(0, 10);
const path = join(root, 'leads', `hot-${date}.json`);
writeFileSync(path, JSON.stringify([...unique.values()], null, 1));
const rejectedView = process.argv.includes('--explain') ? rejected
  : Object.fromEntries(Object.entries(rejected).map(([reason, list]) => [reason, list.length]));
console.log(JSON.stringify({ path, total: unique.size, stats, rejected: rejectedView, failures }, null, 1));
