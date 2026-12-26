// Reads Warframe's own public world state and writes the parts that the site shows to a file, in the shape of https://api.warframestat.us.
// .github/workflows/feed.yml runs it every hour and puts the file on the branch "data", where live.js reads it when that feed is down.
// Usage: node update.mjs <file to write> [saved world state, for a test]
import {readFile, writeFile} from 'node:fs/promises';
import 'reflect-metadata';
import {Calendar, DuviriChoice, DuviriCycle, Sortie, SteelPathOfferings} from 'warframe-worldstate-parser';

const SOURCES = ['https://api.warframe.com/cdn/worldState.php', 'https://content.warframe.com/dynamic/worldState.php'];
const [, , out, saved] = process.argv;

const download = async () => {
  for (const url of SOURCES) for (let turn = 0; turn < 3; turn++) {
    try {
      const r = await fetch(url, {signal: AbortSignal.timeout(30000)}), text = await r.text();
      if (r.ok && JSON.parse(text).WorldSeed) return text;
      console.log(`${url}: ${r.status}, no world state`);
    } catch (e) { console.log(`${url}: ${e.message}`); }
    await new Promise(next => setTimeout(next, 5000 * (turn + 1)));
  }
};
const text = saved ? await readFile(saved, 'utf8') : await download();
if (!text) { console.log('::warning::Warframe did not answer. The last file stays.'); process.exit(0); }

// The parser takes the first of each list, so keep only what is running now, or comes next.
// What is running now or comes next, one entry of each list.
const all = JSON.parse(text), time = d => Number(d?.$date?.$numberLong ?? 0), now = Date.now();
const first = list => {
  const [x] = (all[list] || []).filter(x => !x.Expiry || time(x.Expiry) > now).sort((a, b) => time(a.Activation) - time(b.Activation));
  if (!x) throw Error(`nothing in ${list}`); return x;
};
const some = list => { if (!list?.length) throw Error('it is empty'); return list; };

const parts = {
  archonHunt() { const {activation, expiry, boss, missions} = new Sortie(first('LiteSorties')); return {activation, expiry, boss, missions: some(missions).map(m => ({type: m.type}))}; },
  duviriCycle() { const {activation, expiry, choices} = new DuviriCycle(some(first('EndlessXpSchedule').CategoryChoices).map(c => new DuviriChoice(c))); return {activation, expiry, choices: choices.map(c => ({category: c.category, choices: c.choices}))}; },
  steelPath() { const {activation, expiry, currentReward} = new SteelPathOfferings({locale: 'en'}); return {activation, expiry, currentReward}; },
  calendar() { const {activation, expiry, season, days} = new Calendar(first('KnownCalendarSeasons')); return {activation, expiry, season, days: some(days)}; }
};
const data = {updated: new Date(all.Time * 1000 || now).toISOString()};
for (const [name, read] of Object.entries(parts)) try { data[name] = read(); } catch (e) { console.log(`::warning::${name} is missing: ${e.message}`); }
await writeFile(out, JSON.stringify(data));
console.log(`Wrote ${Object.keys(data).join(', ')}`);
