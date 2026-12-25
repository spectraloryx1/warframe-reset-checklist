// The Descendia: what its 21 floors (Infernums) give this week, for the panel under its task.
// The week's missions come from the same community feed as live.js. The rewards do not: the game draws one per reward floor
// each week, and no feed carries the draw. So PATHS holds what each floor can give, from the official drop tables and the wiki
// (https://wiki.warframe.com/w/The_Descendia#Rewards), added up over all floors.
// The panel shows only while the feed's week is running.
(() => {
const API = 'https://api.warframestat.us/pc/descendia?language=en', STORE = 'wf-descendia';
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
// [name, picture in img/, amount on each floor, one of several the floor can give, name in the list of floors]
const PATHS = [
  ['Steel Path', [
    ['Archon Shard, Omni Forma, Catalyst, Reactor or Eidolon Lens', 'cal/omni', {21: 1}, false],
    ['Descendia arcanes', 'desc/arcane-descendia', {6: 1, 13: 1, 20: 3}, false, 'Descendia arcane'],
    ['Riven, Forma, Arcane Adapter or 3-day booster', 'cal/riven', {4: 1, 11: 1}, false],
    ['Maphica', 'desc/maphica', {2: 15, 9: 15, 16: 15}, true],
    ['Ignia', 'desc/ignia', {2: 75, 9: 75, 16: 75}, true],
    ['Steel Essence', 'desc/steel-essence', {18: 25}, false]
  ]],
  ['Normal', [
    ['Eidolon arcanes', 'desc/arcane-eidolon', {6: 1, 13: 1, 20: 3}, false, 'Eidolon arcane'],
    ['Arcane Adapter or Forma', 'cal/arcane-primary', {21: 1}, false],
    ...[['Maphica', 'desc/maphica', 5], ['Ignia', 'desc/ignia', 25], ['Endo', 'desc/endo', 2500], ['Vosfor', 'cal/vosfor', 50], ['Credits', 'desc/credits', 30000]]
      .map(([name, picture, n]) => [name, picture, {2: n, 4: n, 9: n, 11: n, 16: n, 18: n}, true])
  ]]
];
// The feed's internal names, and the ones players know. Most were checked against three weeks written down
// on the wiki; the rest follow from what the feed says about the enemies and the wiki's description of each penance.
// What is not listed here is left out.
const MISSIONS = {
  DT_ALCHEMY: 'Alchemy', DT_BOSS: 'Assassination', DT_BREAK_TARGETS: 'Destroy Hologlobes', DT_CAPTURE: 'Legacyte Capture', DT_COLLECTION: 'Gather', DT_DEFENSE: 'Defense',
  DT_EXCAVATION: 'Excavation', DT_EXTERMINATE: 'Extermination', DT_INFESTED_SALVAGE: 'Purify', DT_INTERCEPTION: 'Mobile Interception', DT_LOOT: 'Plunder', DT_LOOT_CREATURES: 'Gruzzling Plunder',
  DT_MIMICS: 'Plunder Roulette', DT_NETRACELLS: 'Targeted Elimination', DT_PRESURE_GAUGE: 'Pressure Cooker', DT_RACE: 'Time Tribulation', DT_SABOTAGE_DEFENSE: 'Defense', DT_SABOTAGE_HIVE: 'Hive', DT_SHRINE_DEFENSE: 'Shrine Defense'
};
const PLACES = {Wisp: 'Marie’s Sanctuary', Harrow: 'Lyon’s Sanctuary', Devil: 'Roathe’s Oblivion', HorseCombatOnly: 'Battle Kaithes', RaceHorse: 'Kaithe Race'}; // these name the floor itself
const PENANCES = {
  ArbitrationDrones: 'Arbitration Drones', Darkness: 'Sol Banished', Escapist: 'Sneaky Retreats', FieryTrail: 'Fire Trails', FieryTrailRollers: 'Fireball Rollers', FireAndIce: 'Fire & Ice Eximus Cabal', FireChain: 'Chains of Fire',
  FreezeInShoot: 'Frozen Light Eximus Cabal', GiantRealm: 'Gigantism', GlassMaker: 'Glassmaker Cephalites', GrenadesOnly: 'Foes Vulnerable to Amphors', HardShell: 'Frozen Guardians Eximus Cabal', HeadShotsOnly: 'Only Weak Points Are Vulnerable',
  HordeWeakpoints: 'Weakpoint Horde', JadeGuardian: 'Jade Guardian Eximus Cabal', JumpSmash: 'Head Stompers', Manics: 'Manic Mania', MineField: 'Minefield', NarmerPhobia: 'Narmer Deacons', PowerHouse: 'Power Hungry Eximus Cabal',
  RangedArcadiaOnly: 'Bubble Blasters', SecuritySpin: 'Laser Limbo', Sentients: 'Tau’s Revenge', ShockingLeech: 'Shocking Leech Eximus Cabal', SlipAndSlide: 'Frictionless', SpicyKnife: 'Bomb Defusal', SpikeCeiling: 'Falling Debris',
  Sunlight: 'Sol’s Fury', ToxicFire: 'Toxic Flames Eximus Cabal', UnseenFoes: 'Hidden Threats', VeryToxic: 'Toxic Leech Eximus Cabal', VoidAberration: 'Vampyric Liminus',
  '99TankP1': 'H-09 Efervon Tank', Kullervo: 'Kullervo', Octopede: 'The Fragmented', Oraxia: 'Oraxia', Phorid: 'Phorid', StalkerParty: 'Stalkers' // bosses
};
const named = (list, key) => typeof key === 'string' && Object.hasOwn(list, key) ? list[key] : '';
let week = null, tried = 0, busy = false;
const broken = new Set();

// Checks an answer, from the feed or from the device. Null unless its week is running now.
const read = raw => {
  const from = Date.parse(raw?.activation), to = Date.parse(raw?.expiry), all = Array.isArray(raw?.challenges) ? raw.challenges : [];
  if (!(from > 0 && from <= Date.now() && to > Date.now()) || all.length !== 21 || !all.every((f, i) => f?.index === i + 1)) return null;
  return {activation: raw.activation, expiry: raw.expiry, challenges: all.map(({index, typeKey, challengeKey}) => ({index, typeKey, challengeKey})), to};
};
const now = () => week?.to > Date.now() ? week : null;
const load = async () => {
  if (busy) return; busy = true; tried = Date.now();
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15000);
  try {
    const r = await fetch(API, {signal: stop.signal}), w = r.ok ? read(await r.json()) : null;
    if (w) { week = w; try { localStorage.setItem(STORE, JSON.stringify(w)); } catch {} dispatchEvent(new Event('live')); }
  } catch {}
  clearTimeout(timer); busy = false;
};

const and = list => list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0];
const count = n => n.toLocaleString();
const ware = (key, letter, picture, name, small, much = '') => `<div class="ware" data-key="${esc(key)}"><span class="art" data-letter="${esc(letter)}">${picture && !broken.has(picture) ? `<img src="${esc(picture)}" alt="" loading="lazy" decoding="async">` : ''}</span>
  <span class="what">${esc(name)}${small.filter(Boolean).map(s => `<small>${esc(s)}</small>`).join('')}</span>${much && `<b>${esc(much)}</b>`}</div>`;
// One entry for all floors that give the same thing.
const total = ([name, picture, on, either]) => {
  const floors = Object.keys(on), each = Object.values(on), sum = each.reduce((a, b) => a + b, 0), same = each.every(n => n === each[0]);
  const where = same ? `Floor${floors.length > 1 ? 's' : ''} ${and(floors)}` : `Floors ${and(floors.slice(0, -1))}, then ${count(each.at(-1))} of a kind on ${floors.at(-1)}`;
  return ware(name, name[0], picture && `img/${picture}.webp`, name, [either ? count(each[0]) + ' each time' : where], (either ? 'up to ' : '×') + count(sum));
};
const gives = (list, n) => and(list.filter(r => r[2][n]).map(([name, , on, , one]) => (on[n] > 1 ? count(on[n]) + ' ' : '') + (on[n] > 1 ? name : one || name))).replace(' and ', ' or ');
const floor = f => {
  const place = named(PLACES, f.challengeKey), penance = named(PENANCES, String(f.challengeKey).replace(/^NC_/, ''));
  return ware('f' + f.index, f.index, '', place || named(MISSIONS, f.typeKey) || 'Not named yet', [place ? '' : penance, ...PATHS.map(([path, list]) => list.some(r => r[2][f.index]) ? `${path}: ${gives(list, f.index)}` : '')]);
};
const panel = () => {
  const w = now(); if (!w) return '';
  return `<div class="extra"><p>Each path gives 10 rewards a week, once each. The game draws them anew every Monday and no public feed shows the draw, so this is what the floors can give.</p>
    ${PATHS.map(([path, list], n) => `<div id="desc-${n}"><h4>${path}: each week</h4><div class="wares">${list.filter(r => !r[3]).map(total).join('')}</div>
      <p class="under">Floors ${and(Object.keys(list.find(r => r[3])[2]))} each give one of these:</p><div class="wares">${list.filter(r => r[3]).map(total).join('')}</div></div>`).join('')}
    <div id="desc-boss"><h4>Every win on floor 21, no weekly limit</h4><div class="wares">${ware('boss', 'U', 'img/desc/uriel.webp', 'Uriel or Vinquibus part', ['One of 8, equal chances'], '×1')}</div></div>
    <details id="desc-odds"><summary>What the mixed rewards can be</summary>
      <p><b>Descendia arcanes</b>, equal chances: Arcane Circumvent, Arcane Concentration, Arcane Expertise, Arcane Persistence, Melee Careen, Primary Bulwark, Primary Debilitate, Primary Overcharge, Secondary Irradiate.</p>
      <p><b>Steel Path floor 21</b>: Omni Forma, Orokin Catalyst, Orokin Reactor or Eidolon Lens Blueprint, 19% each. Crimson, Azure or Amber Archon Shard, 7.5% each.</p>
      <p><b>Steel Path floors 4 and 11</b>, equal chances: Forma Blueprint, a Melee, Pistol, Rifle, Shotgun, Zaw or Kitgun Riven Mod, a Primary, Secondary, Melee or Amp Arcane Adapter, or a 3-day Affinity, Resource Drop Chance or Mod Drop Chance Booster.</p>
      <p><b>Normal floor 21</b>: Forma Blueprint, or a Primary, Secondary, Melee or Amp Arcane Adapter.</p>
      <p><b>Eidolon arcanes</b>: the ones Eidolons drop, without the rarest such as Arcane Energize and Arcane Grace.</p></details>
    <details id="desc-floors"><summary>This week’s floors</summary><div class="wares">${w.challenges.map(floor).join('')}</div></details></div>`;
};

try { week = read(JSON.parse(localStorage.getItem(STORE))); } catch {}
// Answers for this task where the page asks live.js.
const live = window.live ||= {}, {extra: extraOf} = live;
live.extra = (id, owned) => id === 'descendia' ? panel() : extraOf?.(id, owned);
// A picture that will not load gives way to the first letter.
document.addEventListener('error', e => { const i = e.target; if (i.matches?.('li[data-key=descendia] .art img')) { broken.add(i.getAttribute('src')); i.remove(); } }, true);
if (now()) dispatchEvent(new Event('live')); else load(); // a week does not change, so one answer lasts until the reset
setInterval(() => { if (!document.hidden && !now() && Date.now() - tried > 12e4) load(); }, 1000);
})();
