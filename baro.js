// Baro Ki'Teer, the Void Trader: where he is, until when, and what he sells, from the same community feed as live.js,
// or from Tenno Tools (https://tenno.tools) while that feed is down.
// He is a task only during a visit. index.html asks window.baro.period(time) for it:
//   [arrival, departure] while he is here, [0, arrival] while he is away, undefined if the feed has not said.
// The arrival is the feed's own, so a tick means the same visit on every device.
// baro-items.json gives proper names and pictures (in warframe-items) for what he is known to sell.
(() => {
const API = 'https://api.warframestat.us/pc/voidTrader?language=en', ART = 'https://raw.githubusercontent.com/WFCD/warframe-items/master/data/img/', STORE = 'wf-baro';
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
// [heading, how the game's own item path tells, unfolded if short, can be marked as owned]
const GROUPS = [
  ['Weapons', /^\/Lotus\/Weapons\/|\/SentinelWeapons\//, true, true],
  ['Mods', /\/Upgrades\/Mods\//, true, true],
  ['Skins, glyphs and other cosmetics', /\/Upgrades\/Skins\/|\/SuitCustomizations\/|\/AvatarImages\//, false, true],
  ['Decorations, scenes and music', /\/ShipDecos\/|\/SongItems\/|\/PhotoboothTile/, false, true],
  ['Relics, consumables and the rest', /./, false, false]
];
let visit = null, names = {}, tried = 0, busy = false;
const broken = new Set();

const price = n => Number.isFinite(n) && n > 0 ? n : 0;
// Checks an answer, from the feed or from the device. Null once the visit is over.
const read = raw => {
  const from = Date.parse(raw?.activation), to = Date.parse(raw?.expiry); if (!(from > 0 && to > from && to > Date.now())) return null;
  const seen = new Set(), inventory = (Array.isArray(raw.inventory) ? raw.inventory : [])
    .filter(i => i && typeof i.uniqueName === 'string' && i.uniqueName && typeof i.item === 'string' && i.item && !seen.has(i.uniqueName) && seen.add(i.uniqueName))
    .map(({uniqueName, item, ducats, credits}) => ({uniqueName, item, ducats: price(ducats), credits: price(credits)}));
  return {activation: raw.activation, expiry: raw.expiry, location: typeof raw.location === 'string' ? raw.location : '', inventory, from, to};
};
const now = () => visit?.to > Date.now() ? visit : null;
const here = v => v.from <= Date.now();
const announce = () => { dispatchEvent(new Event('live')); tellMap(); };
const get = async url => {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15000);
  try { const r = await fetch(url, {signal: stop.signal}); if (!r.ok) throw Error(r.status); return await r.json(); } finally { clearTimeout(timer); }
};
// The answer of Tenno Tools in the shape of the other feed. It has names but not the game's own item paths, so those are put together from
// baro-items.json: only the end of a path and the kind of item count here.
const other = async () => {
  const {voidtraders} = await get('https://api.tenno.tools/worldstate/pc/voidtraders'), t = voidtraders.data.find(t => t.end * 1000 > Date.now());
  if (!names.BaroTreasureBox) names = await get('baro-items.json?v=1');
  const ids = new Map(Object.entries(names).map(([id, [name]]) => [name.toLowerCase(), id])), kinds = {Weapon: '/Lotus/Weapons/', Mod: '/Lotus/Upgrades/Mods/', Cosmetic: '/Lotus/Upgrades/Skins/'};
  const [, planet = '', relay = ''] = /^(?:(.*?)\/)?(.*)$/.exec(t.location || '');
  return {activation: new Date(t.start * 1000).toISOString(), expiry: new Date(t.end * 1000).toISOString(), location: planet ? `${relay} (${planet})` : relay,
    inventory: (t.items || []).map(i => { const id = ids.get(String(i.name).toLowerCase()) || String(i.name).replace(/[^a-z0-9]/gi, ''); return {uniqueName: (kinds[i.type] || '/Lotus/Types/') + (i.type === 'Mod' && !id.includes('/') ? 'Other/' : '') + id, item: i.name, ducats: i.ducats, credits: i.credits}; })};
};
const load = async () => {
  if (busy) return; busy = true; tried = Date.now();
  try {
    const old = now(), v = await get(API).then(read).catch(() => null) || read(await other());
    if (v) {
      if (old?.from === v.from && !v.inventory.length) v.inventory = old.inventory;
      visit = v; try { localStorage.setItem(STORE, JSON.stringify(v)); } catch {}
      announce();
    }
  } catch {}
  const v = now();
  if (v?.inventory.length && !names.BaroTreasureBox) try { names = await get('baro-items.json?v=1'); announce(); } catch {}
  busy = false;
};
// Ask again soon while something is missing: no visit known, or he is here and his stock is not listed yet.
const wait = () => { const v = now(); return !v || here(v) && !v.inventory.length ? 12e4 : 18e5; };

const known = i => {
  const path = i.uniqueName.replace('/StoreItems', ''), mod = /\/Upgrades\/Mods\/([^/]+)\//.exec(path), id = (mod ? mod[1] + '/' : '') + path.split('/').pop();
  const [name, file] = Object.hasOwn(names, id) ? names[id] : [i.item.replace(/ \(Intact\)$/, '').replace(/Ki'teer/g, "Ki'Teer"), ''];
  const relic = /^(Lith|Meso|Neo|Axi) \S+ Relic/.exec(name);
  return {...i, path, id, name, art: relic ? `img/relic-${relic[1].toLowerCase()}.webp` : file ? ART + encodeURIComponent(file) : ''};
};
// Whether he sells something that is already owned. Weapons and companions that give mastery share their mark with the Mastery page.
const state = (i, owned) => window.app.get().items[i.name] || (owned.includes('baro:' + i.id) ? 2 : 0);
const has = (i, owned) => hub.MASTERY.has(i.name) ? hub.isOwned(state(i, owned)) : owned.includes('baro:' + i.id);
const ware = (i, own, owned) => {
  const got = own && has(i, owned), tag = own ? 'button' : 'div', gives = hub.MASTERY.has(i.name), n = gives ? state(i, owned) : 0;
  return `<${tag} class="ware" data-key="${esc(i.uniqueName)}"${own ? ` data-${gives ? 'item' : 'own'}="${esc(gives ? i.name : 'baro:' + i.id)}" aria-pressed="${got}"` : ''}><span class="art" data-letter="${esc(i.name[0])}">${i.art && !broken.has(i.art) ? `<img src="${esc(i.art)}" alt="" loading="lazy" decoding="async">` : ''}</span>
    <span class="what">${esc(i.name)}${i.credits ? `<small>${i.credits.toLocaleString()} credits</small>` : ''}${gives ? `<small class="state ${hub.shows(n)}">${hub.mark(n) || 'Gives mastery'}</small>` : ''}</span>${i.ducats ? `<b aria-label="${i.ducats} ducats" role="img">${i.ducats}<img src="img/ducat.webp" alt=""></b>` : ''}</${tag}>`;
};
const stock = owned => {
  const v = now(); if (!v || !here(v)) return '';
  if (!v.inventory.length) return '<div class="extra"><p>His stock is not listed yet. This page looks again every two minutes.</p></div>';
  const items = v.inventory.map(known).sort((a, b) => b.name.startsWith('Primed ') - a.name.startsWith('Primed ') || a.name.localeCompare(b.name));
  return `<div class="extra"><p>Prices are in <img class="ducat" src="img/ducat.webp" alt=""> ducats and credits. Tap what you own.</p>${GROUPS.map(([title, , short, own], n) => {
    const mine = items.filter(i => GROUPS.findIndex(g => g[1].test(i.path)) === n); if (!mine.length) return '';
    const list = `<div class="wares">${mine.map(i => ware(i, own, owned)).join('')}</div>`, mineNow = own ? mine.filter(i => has(i, owned)).length : 0;
    return short && mine.length < 9 ? `<div id="baro-${n}"><h4>${title}</h4>${list}</div>` : `<details id="baro-${n}"><summary>${title} (${mine.length}${mineNow ? `, ${mineNow} owned` : ''})</summary>${list}</details>`;
  }).join('')}</div>`;
};
const where = v => { const [, relay = '', planet = ''] = /^(.*?)(?: \((.*)\))?$/.exec(v.location) || []; return {relay, planet}; };
// Tells the star map where he is or will be, so that it can mark the relay.
const tellMap = () => {
  const v = now(), at = v && where(v);
  dispatchEvent(new CustomEvent('map-baro', {detail: at?.relay ? {relay: at.relay, here: here(v), when: `Baro Ki'Teer, ${new Date(v.from).toLocaleDateString([], {weekday: 'short', day: 'numeric', month: 'short'})}`} : null}));
};
const mapButton = () => {
  const v = now(), {relay, planet} = v ? where(v) : {}; if (!planet || document.documentElement.classList.contains('no3d')) return '';
  return `<div class="extra"><button class="btn" data-planet="${esc(planet)}">Show ${esc(relay)} on the map</button></div>`;
};
const note = () => {
  const v = now(); if (!v) return '';
  const {relay, planet} = where(v), place = relay ? `at ${relay}${planet ? `, ${planet}` : ''}` : '';
  return here(v) ? `Void Trader${place && `, now ${place}`}` : `Void Trader, back on ${new Date(v.from).toLocaleDateString([], {weekday: 'long', day: 'numeric', month: 'long'})}${place && ` ${place}`}`;
};

try { visit = read(JSON.parse(localStorage.getItem(STORE))); } catch {}
window.baro = {period: () => { const v = now(); return v ? here(v) ? [v.from, v.to] : [0, v.from] : undefined; }};
// Answers for him where the page asks live.js about a task.
const live = window.live ||= {}, {note: noteOf, extra: extraOf} = live;
live.note = id => id === 'baro' ? note() : noteOf?.(id);
live.extra = (id, owned) => id === 'baro' ? mapButton() + stock(owned) : extraOf?.(id, owned);
// A picture that will not load gives way to the item's first letter.
document.addEventListener('error', e => { const i = e.target; if (i.matches?.('.ware .art img')) { broken.add(i.getAttribute('src')); i.remove(); } }, true);
// From his card to the map, and from his relay on the map back to the card.
document.addEventListener('click', e => {
  const b = e.target.closest?.('[data-planet]'); if (!b) return;
  dispatchEvent(new CustomEvent('map-focus', {detail: b.dataset.planet}));
  if (innerWidth < 900) scrollTo({top: 0, behavior: 'smooth'}); // on a phone the map is above the list
});
addEventListener('map-relay', e => {
  const v = now(); if (!v || where(v).relay !== e.detail) return;
  document.getElementById('tab-weekly')?.click();
  document.querySelector('li[data-key=baro] [data-open][aria-expanded=false]')?.click();
  document.querySelector('li[data-key=baro]')?.scrollIntoView({block: 'start', behavior: 'smooth'});
});
let was = null; // his arrival changes the mark even when no new answer comes
setInterval(() => { const v = now(), is = v && here(v); if (is !== was) { was = is; tellMap(); } }, 1000);
announce(); load(); // first show what the device still holds
setInterval(() => { if (!document.hidden && Date.now() - tried > wait()) load(); }, 1000);
})();
