#!/usr/bin/env node
// Запускає всі читачі scripts/sources паралельно -> leads/raw-<дата>.json. Лише публічні сторінки, без входу.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './lib.mjs';
import { readers as boards } from './sources/boards.mjs';
import { readers as freelance } from './sources/freelance.mjs';
import { readers as jobboards } from './sources/jobboards.mjs';
import { readers as remote } from './sources/remote.mjs';

const all = { ...freelance, ...jobboards, ...remote, ...boards };
const limit = 240e3;
const stats = {};
const leads = (await Promise.all(Object.entries(all).map(async ([name, read]) => {
  const started = Date.now();
  let timer;
  try {
    const list = await Promise.race([read(), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('понад 4 хв')), limit);
    })]);
    stats[name] = { read: list.length, sec: Math.round((Date.now() - started) / 1000) };
    return list.map((lead) => ({ ...lead, reader: name }));
  } catch (error) {
    stats[name] = { read: 0, error: String(error.message).split('\n')[0].slice(0, 140) };
    return [];
  } finally {
    clearTimeout(timer);
  }
}))).flat();
mkdirSync(join(root, 'leads'), { recursive: true });
const path = join(root, 'leads', `raw-${new Date().toISOString().slice(0, 10)}.json`);
writeFileSync(path, JSON.stringify({ stats, leads }, null, 1));
console.log(JSON.stringify({ path, total: leads.length, stats }, null, 1));
process.exit(0);
