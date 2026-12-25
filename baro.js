// Baro Ki'Teer, the Void Trader: where he is, until when, and what he sells, from the same community feed as live.js.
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
const announce = () => dispatchEvent(new Event('live'));
const get = async url => {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15000);
  try { const r = await fetch(url, {signal: stop.signal}); if (!r.ok) throw Error(r.status); return await r.json(); } finally { clearTimeout(timer); }
};
const load = async () => {
  if (busy) return; busy = true; tried = Date.now();
  try {
    const v = read(await get(API)), old = now();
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
const ware = (i, own, owned) => {
  const has = own && owned.includes('baro:' + i.id), tag = own ? 'button' : 'div';
  return `<${tag} class="ware" data-key="${esc(i.uniqueName)}"${own ? ` data-own="${esc('baro:' + i.id)}" aria-pressed="${has}"` : ''}><span class="art" data-letter="${esc(i.name[0])}">${i.art && !broken.has(i.art) ? `<img src="${esc(i.art)}" alt="" loading="lazy" decoding="async">` : ''}</span>
    <span class="what">${esc(i.name)}${i.credits ? `<small>${i.credits.toLocaleString()} credits</small>` : ''}</span>${i.ducats ? `<b aria-label="${i.ducats} ducats" role="img">${i.ducats}<img src="img/ducat.webp" alt=""></b>` : ''}</${tag}>`;
};
const stock = owned => {
  const v = now(); if (!v || !here(v)) return '';
  if (!v.inventory.length) return '<div class="extra"><p>His stock is not listed yet. This page looks again every two minutes.</p></div>';
  const items = v.inventory.map(known).sort((a, b) => b.name.startsWith('Primed ') - a.name.startsWith('Primed ') || a.name.localeCompare(b.name));
  return `<div class="extra"><p>Prices are in <img class="ducat" src="img/ducat.webp" alt=""> ducats and credits. Tap what you own.</p>${GROUPS.map(([title, , short, own], n) => {
    const mine = items.filter(i => GROUPS.findIndex(g => g[1].test(i.path)) === n); if (!mine.length) return '';
    const list = `<div class="wares">${mine.map(i => ware(i, own, owned)).join('')}</div>`, has = own ? mine.filter(i => owned.includes('baro:' + i.id)).length : 0;
    return short && mine.length < 9 ? `<div id="baro-${n}"><h4>${title}</h4>${list}</div>` : `<details id="baro-${n}"><summary>${title} (${mine.length}${has ? `, ${has} owned` : ''})</summary>${list}</details>`;
  }).join('')}</div>`;
};
const note = () => {
  const v = now(); if (!v) return '';
  const [, relay, planet] = /^(.*?)(?: \((.*)\))?$/.exec(v.location) || [], place = relay ? `at ${relay}${planet ? `, ${planet}` : ''}` : '';
  return here(v) ? `Void Trader${place && `, now ${place}`}` : `Void Trader, back on ${new Date(v.from).toLocaleDateString([], {weekday: 'long', day: 'numeric', month: 'long'})}${place && ` ${place}`}`;
};

try { visit = read(JSON.parse(localStorage.getItem(STORE))); } catch {}
window.baro = {period: () => { const v = now(); return v ? here(v) ? [v.from, v.to] : [0, v.from] : undefined; }};
// Answers for him where the page asks live.js about a task.
const live = window.live ||= {}, {note: noteOf, extra: extraOf} = live;
live.note = id => id === 'baro' ? note() : noteOf?.(id);
live.extra = (id, owned) => id === 'baro' ? stock(owned) : extraOf?.(id, owned);
// A picture that will not load gives way to the item's first letter.
document.addEventListener('error', e => { const i = e.target; if (i.matches?.('.ware .art img')) { broken.add(i.getAttribute('src')); i.remove(); } }, true);
announce(); load(); // first show what the device still holds
setInterval(() => { if (!document.hidden && Date.now() - tried > wait()) load(); }, 1000);
})();
