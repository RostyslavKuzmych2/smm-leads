// Запускає обидва збирачі й повертає сирі ліди зі статистикою джерел.
import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { root } from './lib.mjs';

const run = promisify(execFile);

export async function collectAll() {
  mkdirSync(join(root, 'leads'), { recursive: true });
  const parts = await Promise.allSettled(['collect.mjs', 'gather.mjs'].map(async (script) => {
    const { stdout } = await run(process.execPath, [join(root, 'scripts', script)], {
      maxBuffer: 64 * 1024 * 1024, timeout: 6 * 60e3, windowsHide: true,
    });
    const report = JSON.parse(stdout);
    const saved = JSON.parse(readFileSync(report.path, 'utf8'));
    return { leads: Array.isArray(saved) ? saved : saved.leads, stats: report.stats, failures: report.failures || [] };
  }));
  const stats = {};
  const leads = [];
  parts.forEach((part) => {
    if (part.status === 'rejected') {
      console.error('збій збирача:', String(part.reason).slice(0, 300));
      return;
    }
    leads.push(...part.value.leads);
    Object.entries(part.value.stats).forEach(([name, item]) => {
      stats[name] = { read: item.read, error: item.error };
    });
    part.value.failures.forEach((line) => {
      stats[line.replace(/: .*$/s, '')] = { read: 0, error: line.replace(/^.*?: /s, '') };
    });
  });
  return { leads, stats };
}
