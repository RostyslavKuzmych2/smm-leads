#!/usr/bin/env node
// Для планувальника Windows: читає Threads через Chrome (із серверів GitHub це не працює),
// кладе зашифроване в гілку pc і запускає оновлення сторінки. Відбір і ключ Claude лишаються на GitHub.
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root } from './lib.mjs';
import { seal } from './crypto.mjs';
import { select } from './select.mjs';
import { readThreads } from './threads.mjs';

mkdirSync(join(root, 'state'), { recursive: true });
const log = (line) => appendFileSync(join(root, 'state', 'pc.log'), `${new Date().toISOString()} ${line}\n`);
const run = (file, args, cwd = root) => execFileSync(file, args, { cwd, encoding: 'utf8', windowsHide: true }).trim();
const dry = process.argv.includes('--dry');
const work = mkdtempSync(join(tmpdir(), 'smm-leads-'));
try {
  const { leads, stats } = await readThreads().catch((error) => {
    log(`Threads: ${String(error.message).split('\n')[0]}`);
    return { leads: [], stats: { threads: { read: 0 } } };
  });
  const useful = leads.filter((lead) => select(lead, '')).map((lead) => ({ ...lead, text: lead.text.slice(0, 4000) }));
  if (dry) {
    useful.forEach((lead) => console.log(lead.published.slice(0, 10), `@${lead.author}`, lead.text.replace(/\s+/g, ' ').slice(0, 160)));
    console.log(stats, useful.length);
    process.exit(0);
  }
  // Порожній результат не затирає попередній, але оновлення сторінки запускається завжди.
  if (useful.length) {
    writeFileSync(join(work, 'pc.json'), seal({ at: new Date().toISOString(), leads: useful, stats }, readFileSync(join(root, '.password'), 'utf8').trim()));
    const remote = run('git', ['remote', 'get-url', 'origin']);
    run('git', ['init', '-q', '-b', 'pc'], work);
    run('git', ['add', 'pc.json'], work);
    run('git', ['-c', 'user.name=bot', '-c', 'user.email=bot@users.noreply.github.com', 'commit', '-qm', 'update'], work);
    run('git', ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', 'push', '-qf', remote, 'pc'], work);
  }
  run('gh', ['workflow', 'run', 'update.yml']);
  log(`ok: прочитано ${stats.threads.read}, корисних ${useful.length}`);
} catch (error) {
  log(`збій: ${String(error.message).split('\n')[0]}`);
  process.exitCode = 1;
} finally {
  rmSync(work, { recursive: true, force: true });
}
