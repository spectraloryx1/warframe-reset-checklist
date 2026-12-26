// Live game data. Void fissures, Void Storms and today's Sortie come from Tenno Tools (https://tenno.tools), which keeps up to the minute.
// It does not have this week's Archon Hunt, Circuit choices, Teshin offer and 1999 Calendar: those come from the Warframe community feed
// (https://github.com/WFCD/warframe-status), which can run an hour late or be down. Then the copy that .github/workflows/feed.yml
// makes from Warframe's own data every hour is used, or week.json, which holds one week, and last the rotations below, which say who the Archon is and what the Circuit and Teshin have.
// Tells the page with a 'live' event. The page then asks window.live for a task's:
//   note(id)          text under its name
//   art(id)           picture, as a file name in img/
//   complete(id)      whether it is done, for a task that nobody ticks
//   extra(id, owned)  HTML for the panel under it; owned lists the names marked as owned
(() => {
const TENNO = 'https://api.tenno.tools/worldstate/pc/', API = 'https://api.warframestat.us/pc/', $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const TIERS = ['Lith', 'Meso', 'Neo', 'Axi', 'Requiem', 'Omnia'];
const KEY = 'wf-fissure-kind', KINDS = [['normal', 'Normal'], ['hard', 'Steel Path'], ['storm', 'Void Storms']];
let kind = 'normal', list = null, failed = false, busy = false;
try { const k = localStorage.getItem(KEY); if (KINDS.some(([id]) => id === k)) kind = k; } catch {}

const get = async url => {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15000);
  try { const r = await fetch(url, {signal: stop.signal}); if (!r.ok) throw Error(r.status); return await r.json(); } finally { clearTimeout(timer); }
};
const words = s => { s = String(s || '').replace(/_/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); };
const ENEMIES = {Infestation: 'Infested', Murmur: 'The Murmur'}, OFF_MAP = ['Fornax', 'Perita', 'Veil'];
const text = s => typeof s === 'string' ? s : '';
const seconds = s => Number(s) * 1000;
// One fissure or storm. Its place reads "Mars/Ara". For the two places in Tau the feed puts the first word of the enemy's name
// after the mission's, as in "Perita/Coral Sump" and "Dazannah".
const read = (f, storm) => {
  let [, planet, node] = /^(?:(.*?)\/)?(.*)$/.exec(String(f.location || '')), enemy = text(f.faction);
  const mission = words(f.missionType), tau = ['Fornax', 'Perita'].includes(planet) && /^(.+) (Fornax|Sump)$/.exec(node);
  if (tau) { node = tau[1]; enemy = `${tau[2]} ${enemy}`; }
  return {
    mission, place: [node !== mission && node, planet].filter(Boolean).join(', '), enemy: ENEMIES[enemy] || enemy, planet: OFF_MAP.includes(planet) ? '' : planet || '',
    tier: words(f.tier), kind: storm ? 'storm' : f.hard ? 'hard' : 'normal', from: seconds(f.start), to: seconds(f.end)
  };
};
const open = () => { const now = Date.now(); return (list || []).filter(f => f.from <= now && f.to > now); };
const left = ms => { const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), two = n => String(n).padStart(2, '0'); return `${h ? h + 'h ' : ''}${two(Math.floor(s / 60) % 60)}m ${two(s % 60)}s`; };

const draw = () => {
  const now = open(), mine = now.filter(f => f.kind === kind).sort((a, b) => a.to - b.to);
  const tiers = [...TIERS, ...new Set(mine.map(f => f.tier).filter(t => !TIERS.includes(t)))];
  $('n-fissures').textContent = list ? now.length : '';
  patch($('fissures'), `<div class="top"><h2>Active now</h2><span>${mine.length} open</span></div>
    <div class="chips">${KINDS.map(([id, name]) => `<button class="btn" data-kind="${id}" aria-pressed="${id === kind}">${name}</button>`).join('')}</div>
    ${failed ? `<p>The live feed isn't answering${list ? ', so new fissures may be missing' : ''}. Trying again every two minutes.</p>` : ''}
    ${tiers.map(t => { const row = mine.filter(f => f.tier === t); return row.length ? `<h3 class="tier">${['Lith', 'Meso', 'Neo', 'Axi', 'Requiem'].includes(t) ? `<img src="img/relic-${t.toLowerCase()}.webp" alt="">` : ''}${esc(t)}</h3><ul>${row.map(f => `<li><button class="fis" data-planet="${esc(f.planet)}"><span class="nm">${esc(f.mission)}</span><small>${esc(f.place)}${f.enemy ? `, ${esc(f.enemy)}` : ''}</small><b data-to="${f.to}">${left(f.to - Date.now())}</b></button></li>`).join('')}</ul>` : ''; }).join('')}
    ${list && !mine.length ? '<p class="empty">None open right now.</p>' : ''}
    <p style="font-size:14px;color:#c3b1e6">Tap a fissure to find its planet on the map. Data: <a href="https://tenno.tools">Tenno Tools</a>.</p>`);
  shown = now.length; clock();
};
let shown = 0;
const clock = () => {
  const now = Date.now(), ends = open().filter(f => f.kind === kind).map(f => f.to);
  $('cd-fissures').textContent = ends.length ? left(Math.min(...ends) - now) : '';
  document.querySelectorAll('[data-to]').forEach(b => { b.textContent = left(b.dataset.to - now); });
};
const announce = () => dispatchEvent(new Event('live'));

const loadFissures = async () => {
  if (busy) return; busy = true;
  try { const {fissures, voidstorms} = await get(TENNO + 'fissures,voidstorms'); if (!Array.isArray(fissures?.data)) throw Error('not a list'); list = [...fissures.data.map(f => read(f, false)), ...(voidstorms?.data || []).map(f => read(f, true))].filter(f => f.to > 0); failed = false; } catch { failed = true; }
  busy = false;
  // claude.ai shows the page in a frame that blocks outside data: there, leave the tab out.
  const hide = !list && self !== top, tab = $('tab-fissures');
  draw(); if (tab.hidden !== hide) { tab.hidden = hide; announce(); }
};

// ---------- Sortie, Archon Hunt, Circuit, Teshin ----------

const WEEK = 7 * 864e5, STORE = 'wf-live-now';
const monday = () => Math.floor((Date.now() - 4 * 864e5) / WEEK) * WEEK + 4 * 864e5; // the last weekly reset; 1 Jan 1970 was a Thursday
// Rotation orders from the wiki. The feed says which week it is now; these say what comes after. The Circuit's are in state.js.
const hub = window.hub, {FRAMES, INCARNONS, mark, shows} = hub;
const ARCHONS = [['Boreal', 'Azure'], ['Amar', 'Crimson'], ['Nira', 'Amber']];

const TESHIN = [['Umbra Forma Blueprint', 150], ['50,000 Kuva', 55], ['Kitgun Riven Mod', 75], ['3x Forma', 75], ['Zaw Riven Mod', 75], ['30,000 Endo', 150], ['Rifle Riven Mod', 75], ['Shotgun Riven Mod', 75]];
// Where each rotation was in the week of 21 December 2026.
const START = Date.UTC(2026, 11, 21), turn = (table, at) => table[(((at + Math.round((monday() - START) / WEEK)) % table.length) + table.length) % table.length];
const ROTATION = {
  archon: () => ({boss: 'Archon ' + turn(ARCHONS, 1)[0], steps: []}), circuit: () => ({names: turn(FRAMES, 3)}), 'circuit-sp': () => ({names: turn(INCARNONS, 7)}),
  teshin: () => { const [item, cost] = turn(TESHIN, 6); return {item, cost}; }
};

const missions = s => ({boss: s.boss, steps: (s.variants?.length ? s.variants : s.missions || []).map(m => words(m.missionType || m.type)).filter(Boolean)});
const choices = category => d => ({names: d.choices.find(c => c.category === category).choices.map(String)});
// The Sortie from Tenno Tools, in the shape of the other feed.
const sortie = ({sorties}) => { const s = sorties.data.find(s => seconds(s.end) > Date.now() && seconds(s.start) <= Date.now()); return {boss: s.bossName, missions: s.missions, activation: new Date(seconds(s.start)), expiry: new Date(seconds(s.end))}; };
// task id: [address, reader, whether it holds for the whole week, check]
const SOURCES = {
  sortie: [TENNO + 'sorties', missions, false, d => d.boss && d.steps.length],
  archon: [API + 'archonHunt', missions, false, d => d.boss && d.steps.length],
  circuit: [API + 'duviriCycle', choices('normal'), true, d => d.names.length], // the feed's end time is that of the two-hour mood
  'circuit-sp': [API + 'duviriCycle', choices('hard'), true, d => d.names.length],
  teshin: [API + 'steelPath', s => ({item: s.currentReward.name, cost: s.currentReward.cost}), false, d => d.item && d.cost > 0],
  calendar: [API + 'calendar', d => window.calendar.read(d), true, d => window.calendar.ok(d)]
};
// Answers are kept on the device until they expire, so they survive a reload while the feed is down.
let held = {};
try { held = JSON.parse(localStorage.getItem(STORE)) || {}; } catch {}
for (const id in held) { try { if (!SOURCES[id][3](held[id])) delete held[id]; } catch { delete held[id]; } }
const fetched = id => held[id]?.end > Date.now() ? held[id] : null, now = id => fetched(id) || ROTATION[id]?.() || null;
const COPIES = ['https://raw.githubusercontent.com/spectraloryx1/warframe-reset-checklist/data/now.json', 'week.json?v=1'];
// The newer of the two copies of a part.
const copy = async (part, all) => (await all).map(d => d?.[part]).filter(Boolean).sort((a, b) => Date.parse(b.activation) - Date.parse(a.activation))[0];
const loadNow = async () => {
  const due = Object.keys(SOURCES).filter(id => !fetched(id)), paths = [...new Set(due.map(id => SOURCES[id][0]))];
  let copies;
  await Promise.all(paths.map(async path => {
    let raw; try { raw = await get(path.startsWith(API) ? path + '?language=en' : path); if (path.startsWith(TENNO)) raw = sortie(raw); } catch {
      if (!path.startsWith(API)) return;
      raw = await copy(path.slice(API.length), copies ||= Promise.all(COPIES.map(url => get(url).catch(() => null))));
    }
    const end = Date.parse(raw?.expiry), since = Date.parse(raw?.activation);
    for (const id of due) if (SOURCES[id][0] === path) try {
      const [, read, weekly, ok] = SOURCES[id];
      if (!(weekly ? since >= monday() || end > Date.now() : end > Date.now())) continue; // left over from before the reset
      const d = read(raw);
      if (ok(d)) held[id] = {...d, end: weekly ? monday() + WEEK : end};
    } catch {}
    try { localStorage.setItem(STORE, JSON.stringify(held)); } catch {}
    announce();
  }));
};

const slug = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const day = weeks => new Date(monday() + weeks * WEEK).toLocaleDateString([], {weekday: 'short', day: 'numeric', month: 'short'});
const ahead = n => n === 1 ? 'Next week' : `In ${n} weeks`;
const archon = () => { const d = now('archon'); return d ? ARCHONS.findIndex(([name]) => d.boss.includes(name)) : -1; };

const shards = () => {
  const at = archon(); if (at < 0) return '';
  return `<div class="extra"><div class="picks">${[0, 1, 2].map(n => {
    const [name, color] = ARCHONS[(at + n) % 3];
    return `<div class="pick${n ? '' : ' now'}"><span class="art"><img src="img/shard-${name.toLowerCase()}.webp" alt=""></span><span class="cap">${color}<small>${n ? ahead(n) : 'This week'}</small></span></div>`;
  }).join('')}</div><p>Each hunt gives one shard, with a 20% chance that it is Tauforged. The chance goes up by 20% for each hunt of that color without one.</p></div>`;
};
// Warframes show their mark from the Mastery page and lead to it. On the Steel Path a tick is for the Incarnon Genesis, and the weapon's own mark is only shown.
const circuit = (id, table, kind, owned) => {
  const d = now(id); if (!d) return '';
  const frames = kind === 'frames', items = window.app.get().items, has = name => frames ? items[name] > 1 : owned.includes(name);
  const at = table.findIndex(w => w.length === d.names.length && w.every(name => d.names.includes(name))), every = table.flat();
  const later = at < 0 ? [] : table.slice(1).map((_, i) => table[(at + i + 1) % table.length]);
  const link = (name, look, inside) => frames ? `<a class="${look}${has(name) ? ' has' : ''}" href="mastery.html?item=${encodeURIComponent(name)}">${inside}</a>`
    : `<button class="${look}${has(name) ? ' has' : ''}" data-own="${esc(name)}" aria-pressed="${has(name)}">${inside}</button>`;
  const badge = name => frames ? `<span class="own ${shows(items[name]) || 'none'}">${['Not checked', 'To get', 'Owned', 'Mastered', 'Mastered'][items[name] || 0]}</span>` : has(name) ? '<span class="own" aria-hidden="true">Owned</span>' : '';
  const weapon = name => { const n = items[name], text = n === 1 ? 'Weapon to get' : mark(n); return !frames && text ? `<small class="state ${shows(n)}">${text}</small>` : ''; };
  return `<div class="extra"><p>${frames ? 'Choose 1 Warframe. The last part comes at tier 10. The marks come from your <a href="mastery.html">Mastery page</a>: tap a Warframe to see or change its mark there.' : 'Choose 2, earned at tiers 5 and 10. Tap the Incarnon Geneses you own. Below each name is the weapon’s mark from your <a href="mastery.html">Mastery page</a>.'}</p><div class="picks ${kind}">${d.names.map(name =>
    link(name, 'pick', `<span class="art">${every.includes(name) ? `<img src="img/pick/${slug(name)}.webp" alt="">` : ''}</span><span class="cap">${esc(name)}${weapon(name)}</span>${badge(name)}`)).join('')}</div>
    ${later.length ? `<details id="weeks-${id}"><summary data-weeks="${id}">Coming weeks (${every.filter(has).length} of ${every.length} ${frames ? 'owned or mastered' : 'owned'})</summary>${later.map((w, i) =>
      `<div class="week"><h4>${ahead(i + 1)}, ${day(i + 1)}</h4><div>${w.map(name => link(name, '', esc(name))).join('')}</div></div>`).join('')}</details>` : ''}</div>`;
};
window.live = {
  note(id) {
    const d = now(id); if (!d) return id === 'calendar' ? 'This week’s missions are not available right now' : '';
    if (id === 'teshin') return `This week: ${d.item} for ${d.cost} Steel Essence. Also the Riven Cipher`;
    if (id === 'calendar') return window.calendar.note(d, monday());
    if (d.names) return `This week: ${d.names.join(', ')}`;
    return d.steps ? [d.boss, d.steps.join(', ')].filter(Boolean).join(': ') : '';
  },
  // Whether a task that is worked out from its own panel is done; undefined for tasks that people tick.
  complete: id => id === 'calendar' && now(id) ? window.calendar.whole(now(id), monday()) : undefined,
  art: id => id === 'archon' && archon() >= 0 ? 'shard-' + ARCHONS[archon()][0].toLowerCase() : '',
  extra: (id, owned) => id === 'archon' ? shards() : id === 'circuit' ? circuit(id, FRAMES, 'frames', owned) : id === 'circuit-sp' ? circuit(id, INCARNONS, 'weapons', owned) : id === 'calendar' ? window.calendar?.panel(now(id), monday()) || '<div class="extra"><p>This week’s missions and rewards can’t be loaded because the game data feed isn’t answering. This page tries again every two minutes.</p></div>' : ''
};
const load = () => { loadFissures(); loadNow(); };

$('fissures').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.kind) { kind = b.dataset.kind; try { localStorage.setItem(KEY, kind); } catch {} draw(); }
  else if (b.dataset.planet) { dispatchEvent(new CustomEvent('map-focus', {detail: b.dataset.planet})); if (innerWidth < 900) scrollTo({top: 0, behavior: 'smooth'}); }
});
let last = Date.now(); announce(); load(); // first show what the device still holds
setInterval(() => {
  if (document.hidden) return;
  if (Date.now() - last > 120000) { last = Date.now(); load(); }
  if (open().length !== shown) draw(); else clock();
}, 1000);
})();
