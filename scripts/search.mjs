// Дописи Threads через вебпошук Claude: працює із серверів GitHub, без ноутбука й без входу в акаунт.
import Anthropic from '@anthropic-ai/sdk';
import { MODEL, MONTH_LIMIT, PRICE, connected, getClient, monthBudget } from './ai.mjs';
import { config } from './lib.mjs';
import { postLead } from './threads.mjs';

const SEARCH_PRICE = 0.01;
const EVERY = 6 * 36e5; // чотири рази на добу, приблизно 1,2 долара на місяць
const RESERVE = 0.5; // доларів на місяць лишаємо на відбір, пошук їх не чіпає
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

// Дата допису зашита в його адресі.
export const postDate = (code) => new Date(Number([...code]
  .reduce((sum, char) => sum * 64n + BigInt(ALPHABET.indexOf(char)), 0n) >> 23n) + 1314220021721).toISOString();

export function readResults(content) {
  return content.filter((block) => block.type === 'web_search_tool_result').flatMap((block) => {
    if (!Array.isArray(block.content)) {
      throw new Error(`пошук: ${block.content.error_code}`);
    }
    return block.content;
  }).map((item) => {
    const [, author, code] = item.url.match(/threads\.com\/@([\w.]+)\/post\/([\w-]{10,12})(?:[/?]|$)/) || [];
    return code ? postLead(`/@${author}/post/${code}`, postDate(code), item.title) : null;
  }).filter(Boolean);
}

// state: { at, turn } з попереднього запуску.
export async function searchThreads(state, spent, now = Date.now()) {
  const budget = monthBudget(spent, new Date(now));
  const skip = (error) => ({ leads: [], state, budget, stats: error ? { threads: { read: 0, error } } : state?.stats || {} });
  if (!connected()) {
    return skip('ШІ не підключено');
  }
  if (budget.usd >= MONTH_LIMIT - RESERVE || (state?.at && now - Date.parse(state.at) < EVERY)) {
    return skip();
  }
  const turn = state?.turn || 0;
  // Місяць і рік у запиті дають свіжіші й українські дописи замість казахстанських.
  const month = new Date(now).toLocaleDateString('uk-UA', { month: 'long', timeZone: 'Europe/Kyiv' });
  const query = config.threadsSearch[turn % config.threadsSearch.length].replace('{month}', `${month} ${new Date(now).getFullYear()}`);
  const next = { at: new Date(now).toISOString(), turn: turn + 1 };
  try {
    const response = await (await getClient()).messages.create({
      model: MODEL, max_tokens: 2000, output_config: { effort: 'low' },
      tools: [{
        type: 'web_search_20260318', name: 'web_search', max_uses: 1, allowed_domains: ['threads.com'], allowed_callers: ['direct'],
      }],
      messages: [{ role: 'user', content: `Зроби один вебпошук точно за цим запитом: ${query}\nПісля пошуку відповідай лише словом «готово».` }],
    });
    budget.usd += response.usage.input_tokens * PRICE.input + response.usage.output_tokens * PRICE.output
      + (response.usage.server_tool_use?.web_search_requests || 0) * SEARCH_PRICE;
    const leads = readResults(response.content);
    const found = response.content.flatMap((block) => (Array.isArray(block.content) ? block.content : [])).length;
    const fresh = leads.filter((lead) => now - Date.parse(lead.published) < config.days * 864e5).length;
    const stats = { threads: { read: leads.length, found, fresh } };
    return { leads, state: { ...next, stats }, budget, stats };
  } catch (error) {
    const problem = error instanceof Anthropic.APIError ? `помилка API ${error.status || 'мережі'}` : String(error.message).slice(0, 120);
    return { ...skip(problem), state: next };
  }
}
