// This week's 1999 Calendar, for the panel under its task. live.js fetches the feed's calendar and calls:
//   read(raw)          keeps what the panel needs: to-dos, prizes and overrides, each with its day, and birthdays
//   ok(d)              whether that has the right shape
//   panel(d, monday)   HTML; monday is the start of the week, which the ticks are saved under
// A ticked to-do is saved like a task, as done['cal-<n>'], so it syncs and clears itself every week.
window.calendar = (() => {
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const text = s => typeof s === 'string' && !s.includes('/Lotus/') ? s.trim() : ''; // the feed gives a path when it has no name
const SHARDS = {Amar: 'Crimson', Boreal: 'Azure', Nira: 'Amber', Green: 'Emerald', Orange: 'Topaz', Violet: 'Violet'};
// Birthdays from the wiki. The feed only has an empty day for them.
const BORN = {'01-01': 'Kaya', '02-14': 'Leticia', '03-15': 'Minerva', '05-23': 'Amir', '06-15': 'Flare', '07-10': 'Aoi', '11-02': 'Eleanor', '11-03': 'Arthur', '12-04': 'Quincy', '12-21': 'Velimir'};
// Some prizes come with an internal name; use the one in the game.
const prize = e => {
  const [, shard, tau] = /ArchonCrystal([A-Z][a-z]+)(Mythic)?$/.exec(e.uniqueName) || [];
  if (SHARDS[shard]) return `${tau ? 'Tauforged ' : ''}${SHARDS[shard]} Archon Shard`;
  return text(e.reward).replace(/^Weapon (\w+) Arcane Unlocker$/, '$1 Arcane Adapter').replace(/^Riven$/, 'Riven Mod') || 'Not named yet';
};
// Name and what it does. Only the first line: a second one repeats it.
const pair = x => [text(x?.title), text(x?.description).split('\n')[0]];

const read = raw => {
  const d = {season: text(raw.season), todo: [], prizes: [], overrides: [], born: []};
  for (const {date, events} of [...raw.days].sort((a, b) => Date.parse(a.date) - Date.parse(b.date))) {
    const at = Date.parse(date), of = type => events.filter(e => e.type === type);
    for (const e of of('To Do')) { const [name, what] = pair(e.challenge); d.todo.push([at, what || name || 'Not named yet', what && name]); }
    if (of('Big Prize!').length) d.prizes.push([at, of('Big Prize!').map(prize)]);
    if (of('Override').length) d.overrides.push([at, of('Override').map(e => { const [name, what] = pair(e.upgrade); return [name || 'Not named yet', what]; })]);
    const who = events.length ? '' : BORN[new Date(at).toISOString().slice(5, 10)];
    if (who) d.born.push([at, who]);
  }
  return d;
};
const words = (...xs) => xs.every(x => typeof x === 'string');
const days = (list, good) => Array.isArray(list) && list.every(([at, picks]) => at > 0 && picks.length > 0 && picks.every(good));
const ok = d => words(d.season) && d.todo.length > 0 && d.todo.every(([at, what, name]) => at > 0 && words(what, name)) && days(d.prizes, p => words(p)) && days(d.overrides, p => words(p[0], p[1])) && Array.isArray(d.born) && d.born.every(([at, who]) => at > 0 && words(who));

const day = at => new Date(at).toLocaleDateString([], {day: 'numeric', month: 'short', timeZone: 'UTC'});
const more = (id, title, list, each) => list.length ? `<details id="cal-${id}"><summary>${title}</summary>${list.map(([at, picks]) => `<div class="when"><b>${day(at)}</b><div>${each(picks)}</div></div>`).join('')}</details>` : '';
const panel = (d, monday) => {
  if (!d) return '';
  const done = window.app.get().done, on = d.todo.map((_, i) => done['cal-' + i]?.p === monday);
  return `<div class="extra"><p>${d.season ? `${esc(d.season)} to-dos` : 'To-dos'}: ${on.filter(Boolean).length} of ${on.length} done. Do them in this order, in Höllvania missions.</p><div class="todos">${d.todo.map(([at, what, name], i) =>
    `<button data-cal="cal-${i}" role="checkbox" aria-checked="${on[i]}"><i aria-hidden="true"></i><span>${esc(what)}<small>${day(at)}${name ? `, ${esc(name)}` : ''}</small></span></button>`).join('')}</div>
    <div>${more('prizes', 'Prizes: choose 1 each day', d.prizes, picks => picks.map(name => `<b>${esc(name)}</b>`).join(' or '))}${more('overrides', 'Hex Overrides: choose 1 each day', d.overrides, picks => picks.map(([name, what]) => `<p><b>${esc(name)}</b>${what ? `: ${esc(what)}` : ''}</p>`).join(''))}</div>${d.overrides.length ? '<p>Overrides work in Höllvania missions and last until the next Winter season.</p>' : ''}${d.born.length ? `<p>Birthdays: ${d.born.map(([at, who]) => `${esc(who)}, ${day(at)}`).join('; ')}</p>` : ''}</div>`;
};
return {read, ok, panel};
})();
