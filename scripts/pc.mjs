#!/usr/bin/env node
// Для планувальника Windows: збирає джерела з домашньої адреси (деякі сайти не пускають сервери GitHub),
// кладе зашифроване в гілку pc і запускає оновлення сторінки. Відбір і ключ Claude лишаються на GitHub.
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root } from './lib.mjs';
import { collectAll } from './collected.mjs';
import { seal } from './crypto.mjs';
import { select } from './select.mjs';

mkdirSync(join(root, 'state'), { recursive: true });
const log = (line) => appendFileSync(join(root, 'state', 'pc.log'), `${new Date().toISOString()} ${line}\n`);
const run = (file, args, cwd = root) => execFileSync(file, args, { cwd, encoding: 'utf8', windowsHide: true }).trim();
const work = mkdtempSync(join(tmpdir(), 'smm-leads-'));
try {
  const { leads, stats } = await collectAll();
  const useful = leads.filter((lead) => select(lead, '')).map((lead) => ({ ...lead, text: lead.text.slice(0, 4000) }));
  writeFileSync(join(work, 'pc.json'), seal({ at: new Date().toISOString(), leads: useful, stats }, readFileSync(join(root, '.password'), 'utf8').trim()));
  const remote = run('git', ['remote', 'get-url', 'origin']);
  run('git', ['init', '-q', '-b', 'pc'], work);
  run('git', ['add', 'pc.json'], work);
  run('git', ['-c', 'user.name=bot', '-c', 'user.email=bot@users.noreply.github.com', 'commit', '-qm', 'update'], work);
  run('git', ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', 'push', '-qf', remote, 'pc'], work);
  run('gh', ['workflow', 'run', 'update.yml']);
  log(`ok: ${useful.length}`);
} catch (error) {
  log(`збій: ${String(error.message).split('\n')[0]}`);
  process.exitCode = 1;
} finally {
  rmSync(work, { recursive: true, force: true });
}
