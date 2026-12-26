// This week's 1999 Calendar, for the panel under its task. live.js fetches the feed's calendar and calls:
//   read(raw)          keeps what the panel needs: missions, prizes and overrides, each with its day
//   ok(d)              whether that has the right shape
//   panel(d, monday)   HTML; monday is the start of the week, which the ticks are saved under
//   note(d, monday)    how far the week is, in a line
//   whole(d, monday)   whether all of it is done, which is what finishes the task
// index.html calls tap(done, monday, id, n) when a mission or a choice is tapped.
// As in the game, a week is a chain: a mission, then the choices up to the next mission. Saved like tasks, so they sync and clear
// themselves every week: done['cal-<i>'] a mission, done['cal-p<i>'] and done['cal-o<i>'] the choice on a prize or override day, n = 1, 2 or 3.
window.calendar = (() => {
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const text = s => typeof s === 'string' && !s.includes('/Lotus/') ? s.trim() : ''; // the feed gives a path when it has no name
const SHARDS = {Amar: 'Crimson', Boreal: 'Azure', Nira: 'Amber', Green: 'Emerald', Orange: 'Topaz', Violet: 'Violet'};
// Pictures in img/cal/, by the name of the prize. The first match counts.
const ART = [
  [/^Arcane Enhancements.*Double/, 'arcane-pack-2'], [/^Arcane Enhancements/, 'arcane-pack'], [/Resource Drop Chance Booster/, 'booster-resource'], [/Affinity Booster/, 'booster-affinity'], [/Mod Drop Chance Booster/, 'booster-mod'],
  [/^Primary Arcane Adapter/, 'arcane-primary'], [/^Secondary Arcane Adapter/, 'arcane-secondary'], [/^Melee Arcane Adapter/, 'arcane-melee'], [/^Exilus Weapon/, 'exilus-weapon'], [/^Exilus/, 'exilus'],
  [/Crimson Archon/, 'shard-amar'], [/Azure Archon/, 'shard-boreal'], [/Amber Archon/, 'shard-nira'], [/Emerald Archon/, 'shard-green'], [/Topaz Archon/, 'shard-orange'], [/Violet Archon/, 'shard-violet'],
  [/Omni Forma/, 'omni'], [/Forma/, 'forma'], [/Orokin Catalyst/, 'catalyst'], [/Orokin Reactor/, 'reactor'], [/Riven/, 'riven'], [/Vosfor/, 'vosfor'], [/Kuva/, 'kuva'], [/Endo/, '../desc/endo'], [/Argon Burger/, 'food']
];
// Some prizes come with an internal name; use the one in the game.
const prize = e => {
  const [, shard, tau] = /ArchonCrystal([A-Z][a-z]+)(Mythic)?$/.exec(e.uniqueName) || [];
  if (SHARDS[shard]) return `${tau ? 'Tauforged ' : ''}${SHARDS[shard]} Archon Shard`;
  return text(e.reward).replace(/^Weapon (\w+) Arcane Unlocker$/, '$1 Arcane Adapter').replace(/^Riven$/, 'Riven Mod') || 'Not named yet';
};
// Name and what it does. Only the first line: a second one repeats it.
const pair = x => [text(x?.title), text(x?.description).split('\n')[0]];

const read = raw => {
  const d = {season: text(raw.season), todo: [], prizes: [], overrides: []};
  for (const {date, events} of [...raw.days].sort((a, b) => Date.parse(a.date) - Date.parse(b.date))) {
    const at = Date.parse(date), of = type => events.filter(e => e.type === type);
    for (const e of of('To Do')) { const [name, what] = pair(e.challenge); d.todo.push([at, what || name || 'Not named yet', what && name]); }
    if (of('Big Prize!').length) d.prizes.push([at, of('Big Prize!').map(e => [prize(e), ''])]);
    if (of('Override').length) d.overrides.push([at, of('Override').map(e => { const [name, what] = pair(e.upgrade); return [name || 'Not named yet', what]; })]);
  }
  return d;
};
const words = (...xs) => xs.every(x => typeof x === 'string');
const days = list => Array.isArray(list) && list.every(([at, picks]) => at > 0 && picks.length > 0 && picks.every(p => Array.isArray(p) && words(p[0], p[1])));
const ok = d => words(d.season) && d.todo.length > 0 && d.todo.every(([at, what, name]) => at > 0 && words(what, name)) && days(d.prizes) && days(d.overrides);

// The chain: one step for each mission, with the choices that follow it.
const chain = d => {
  const steps = d.todo.map(([at, what, name], i) => ({id: 'cal-' + i, at, what, name, gives: []}));
  for (const [kind, list] of [['p', d.prizes], ['o', d.overrides]]) list.forEach(([at, picks], i) =>
    (steps.findLast(s => s.at <= at) || steps[0]).gives.push({id: `cal-${kind}${i}`, at, picks, prize: kind === 'p'}));
  for (const s of steps) s.gives.sort((a, b) => a.at - b.at);
  return steps;
};
let steps = []; // of the panel on the page
const tap = (done, monday, id, n) => {
  const has = x => done[x]?.p === monday, all = steps.flatMap(s => [s.id, ...s.gives.map(g => g.id)]), whole = () => all.every(has), was = whole();
  const at = steps.findIndex(s => s.id === id || s.gives.some(g => g.id === id)); if (at < 0) return;
  if (steps[at].id === id && has(id)) for (const s of steps.slice(at)) for (const x of [s.id, ...s.gives.map(g => g.id)]) delete done[x]; // what came after it cannot be done either
  else {
    for (const s of steps.slice(0, at + 1)) if (!has(s.id)) done[s.id] = {p: monday, n: 1}; // the game has you do them in order
    if (steps[at].id !== id) { if (has(id) && done[id].n === n) delete done[id]; else done[id] = {p: monday, n}; }
  }
  // The last choice finishes the task itself.
  if (whole()) done.calendar = {p: monday, n: 1}; else if (was) delete done.calendar;
};

const whole = (d, monday) => { const done = window.app.get().done; return chain(d).every(s => [s, ...s.gives].every(x => done[x.id]?.p === monday)); };
const note = (d, monday) => { const done = window.app.get().done, n = d.todo.filter((_, i) => done['cal-' + i]?.p === monday).length; return `${d.season ? `${d.season}: ` : ''}${n} of ${d.todo.length} missions done`; };
const day = at => new Date(at).toLocaleDateString([], {day: 'numeric', month: 'short', timeZone: 'UTC'});
const art = name => { const a = ART.find(([test]) => test.test(name)); return `<span class="art" data-letter="${esc(name[0])}">${a ? `<img src="img/cal/${a[1]}.webp" alt="">` : ''}</span>`; };
const panel = (d, monday) => {
  if (!d) return '';
  steps = chain(d);
  const done = window.app.get().done, pick = id => done[id]?.p === monday ? done[id].n : 0;
  const now = steps.findIndex(s => !pick(s.id)), count = steps.filter(s => pick(s.id)).length, owed = steps.flatMap(s => pick(s.id) ? s.gives.filter(g => !g.picks[pick(g.id) - 1]) : []).length;
  const give = (g, later) => {
    const mine = g.picks[pick(g.id) - 1], title = `${g.prize ? 'Reward' : 'Hex Override'}, ${day(g.at)}`;
    if (mine) return `<button class="got" data-key="got-${g.id}" data-cal="${g.id}" data-n="${pick(g.id)}" aria-label="${esc(mine[0])} chosen. Change">${g.prize ? art(mine[0]) : ''}<span>${esc(mine[0])}<small>${esc(!g.prize && mine[1] || title)}</small></span><em>Change</em></button>`;
    const label = `<h4>${title}: choose 1</h4>`;
    if (later) return `<div data-key="${g.id}">${label}<div class="soon">${g.picks.map(([name]) => `<span>${g.prize ? art(name) : ''}${esc(name)}</span>`).join('')}</div></div>`;
    return `<div role="group" data-key="${g.id}" aria-label="${title}">${label}<div class="${g.prize ? 'picks' : 'hexes'}">${g.picks.map(([name, what], n) => g.prize
      ? `<button class="pick" data-cal="${g.id}" data-n="${n + 1}">${art(name)}<span class="cap">${esc(name)}</span></button>`
      : `<button data-cal="${g.id}" data-n="${n + 1}">${esc(name)}${what ? `<small>${esc(what)}</small>` : ''}</button>`).join('')}</div></div>`;
  };
  return `<div class="extra"><p>${d.season ? `${esc(d.season)}: ` : ''}${count} of ${steps.length} missions done${owed ? `, ${owed} ${owed > 1 ? 'choices' : 'choice'} to make` : ''}. Each mission in Höllvania unlocks the choices below it, in this order.</p>
    <ol class="chain">${steps.map((s, i) => { const did = !!pick(s.id), later = !did && i !== now; return `<li class="${did ? 'did' : later ? 'later' : 'now'}" data-key="${s.id}">
      <button class="todo" data-cal="${s.id}" role="checkbox" aria-checked="${did}"><i aria-hidden="true"></i><span>${esc(s.what)}<small>${day(s.at)}${s.name ? `, ${esc(s.name)}` : ''}</small></span></button>
      ${s.gives.map(g => give(g, later)).join('')}</li>`; }).join('')}</ol>${d.overrides.length ? '<p>Hex Overrides work in Höllvania missions and last until the next Winter season.</p>' : ''}</div>`;
};
return {read, ok, panel, note, whole, tap};
})();
