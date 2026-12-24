// Міжнародні сайти віддаленої роботи з відкритим API.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const TOPIC = /social media|\bsmm\b|instagram|reels|content creator|community manager/i;
const strip = (html) => String(html || '').replace(/<br\s*\/?>|<\/(?:p|li|h\d|div)>/gi, '\n').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&#0?39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')
  .replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
const json = async (url) => JSON.parse((await run('curl', ['-sfL', '-m', '30', '-A', 'Mozilla/5.0', url], {
  encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
})).stdout);
const iso = (value) => (Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null);
const lead = (source, title, company, text, url, date, country, type = '') => ({
  title: strip(title), author: strip(company), text: `${type}\n${strip(text)}`, url, published: iso(date), source, kind: 'hot', lang: 'en',
  country: strip(country) || 'не вказано', contract: /contract|freelance/i.test(type), partTime: /part/i.test(type), remote: true,
});
const onTopic = (leads) => leads.filter((item) => TOPIC.test(item.title));

export const readers = {
  // Remotive просить не читати його API частіше ніж кілька разів на день.
  async remotive() {
    if (process.env.GITHUB_ACTIONS && new Date().getUTCHours() % 6 !== 0) {
      return [];
    }
    const { jobs } = await json('https://remotive.com/api/remote-jobs?category=marketing');
    return onTopic(jobs.map((job) => lead('Remotive', job.title, job.company_name, job.description, job.url, job.publication_date,
      job.candidate_required_location, job.job_type)));
  },
  async workingnomads() {
    const jobs = await json('https://www.workingnomads.com/api/exposed_jobs/');
    return onTopic(jobs.map((job) => lead('Working Nomads', job.title, job.company_name, job.description, job.url, job.pub_date, job.location)));
  },
};
