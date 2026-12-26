// The Mastery page: every item that gives mastery, and whether it is owned and mastered. The marks are part of the saved state
// (see state.js), so the Circuit and Baro panels on the checklist use the same ones and sync.js carries them between devices.
//
// A link can bring marks along: mastery.html#import=1<letters>&incarnon=<names>. After the format number, each letter holds two items in the
// order of mastery-items.js: a to y is 5 x the first + the second, with 0 for not known. Browsers never send this part of a link to the site.
(() => {
const {KEY, INCARNONS, MASTERY, esc, blank, parse, code, isOwned, isMastered, mark, shows, patch, slug} = window.hub, $ = id => document.getElementById(id);
const ITEMS = [...MASTERY.values()], GROUPS = [...new Set(ITEMS.map(i => i.group))];
const VIEW = 'wf-mastery-view';
const at = name => S.items[name] || 0;
const FILTERS = [['all', 'All', () => true], ['get', 'To get', n => n === 1], ['level', 'To level', n => n === 2], ['won', 'Mastered', isMastered], ['none', 'Not checked', n => !n]];

let S = blank(), undo = null, timer, group = '', filter = 'all', query = '', offer = null;
try { S = parse(localStorage.getItem(KEY)); localStorage.setItem(KEY + '-test', '1'); localStorage.removeItem(KEY + '-test'); } catch { $('warn').hidden = false; }
try { const v = JSON.parse(localStorage.getItem(VIEW)); if (GROUPS.includes(v.group)) group = v.group; if (FILTERS.some(f => f[0] === v.filter)) filter = v.filter; } catch {}
const save = () => { const raw = JSON.stringify(S); try { localStorage.setItem(KEY, raw); } catch { $('warn').hidden = false; } window.sync?.saved(raw); };
const look = () => { try { localStorage.setItem(VIEW, JSON.stringify({group, filter})); } catch {} draw(); };

// The Circuit panel links here with ?item=<name>.
const asked = new URLSearchParams(location.search).get('item');
if (MASTERY.has(asked)) { group = ''; filter = 'all'; query = $('q').value = asked; history.replaceState(null, '', location.pathname + location.hash); }

// ---------- Where to get something right now, from what the checklist last loaded ----------

let here = new Map();
const nowOpen = async () => {
  const found = new Map();
  try { const c = JSON.parse(localStorage.getItem('wf-live-now')).circuit; if (c.end > Date.now()) for (const n of c.names) found.set(n, 'In the Circuit this week'); } catch {}
  try {
    const v = JSON.parse(localStorage.getItem('wf-baro'));
    if (Date.parse(v.activation) <= Date.now() && Date.parse(v.expiry) > Date.now()) {
      const names = await (await fetch('baro-items.json?v=1')).json();
      for (const i of v.inventory) { const known = names[i.uniqueName.split('/').pop()], name = known ? known[0] : i.item; if (MASTERY.has(name)) found.set(name, `Baro has it${i.ducats ? ` for ${i.ducats} ducats` : ''}`); }
    }
  } catch {}
  here = found; draw();
};

// ---------- Drawing ----------

const num = n => n.toLocaleString();
const meter = (won, level, all) => `<span class="meter" aria-hidden="true"><i style="width:${won / all * 100}%"></i><i style="width:${level / all * 100}%"></i></span>`;
const tile = i => {
  const n = at(i.name), name = esc(i.name), top = i.points === 4000 || i.points === 8000;
  const facts = [i.mr && `Needs MR ${i.mr}`, top && 'Ranks up to 40'].filter(Boolean).join(', ');
  const where = here.has(i.name) && n < 2 ? `<small class="now">${here.get(i.name)}</small>` : '';
  return `<span class="art" data-letter="${name[0]}"><img src="img/m/${slug(i.name)}.webp" alt="" loading="lazy" decoding="async"></span><div class="in"><div>
    <a href="https://wiki.warframe.com/w/${encodeURIComponent(i.name.replace(/ /g, '_'))}" target="_blank" rel="noopener">${name}</a><small class="state ${shows(n)}">${mark(n) || 'Not checked'}</small>${facts ? `<small>${facts}</small>` : ''}${where}</div>
    <div class="set"><button data-set="owned" aria-label="${name}: owned" aria-pressed="${isOwned(n)}">Owned</button><button data-set="mastered" aria-label="${name}: mastered" aria-pressed="${isMastered(n)}">Mastered</button></div></div>`;
};
const cells = new Map(); // name -> [element, its HTML], so that a tap redraws one tile and not 800
const cell = i => {
  const html = tile(i); let c = cells.get(i.name);
  if (!c) { const li = document.createElement('li'); li.dataset.name = i.name; li.innerHTML = html; cells.set(i.name, c = [li, html]); }
  else if (c[1] !== html) { patch(c[0], html); c[1] = html; }
  c[0].className = 'it ' + (shows(at(i.name)) || 'none');
  return c[0];
};
const plain = s => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
const draw = () => {
  const list = ITEMS, won = list.filter(i => isMastered(at(i.name))), level = list.filter(i => at(i.name) === 2);
  const points = l => l.reduce((n, i) => n + i.points, 0), left = list.length - won.length;
  $('sum').textContent = left ? `${num(left)} left` : 'All mastered';
  patch($('total'), `${meter(won.length, level.length, list.length)}<p><b>${num(won.length)} of ${num(list.length)}</b> mastered.${level.length ? ` Levelling the <b>${level.length}</b> you own but have not mastered gives up to <b>${num(points(level))}</b> mastery points.` : ''}</p>`);
  patch($('groups'), GROUPS.map(g => {
    const all = list.filter(i => i.group === g), w = all.filter(i => isMastered(at(i.name))).length, l = all.filter(i => at(i.name) === 2).length;
    return `<button data-key="${g}" data-group="${g}" aria-pressed="${g === group}"><span>${g}</span><span>${w}/${all.length}</span>${meter(w, l, all.length)}</button>`;
  }).join(''));
  const q = plain(query), mine = ITEMS.filter(i => (!group || i.group === group) && plain(i.name).includes(q));
  patch($('filters'), FILTERS.map(([id, name, test]) => `<button class="btn" data-key="${id}" data-filter="${id}" aria-pressed="${id === filter}">${name} ${mine.filter(i => test(at(i.name))).length}</button>`).join(''));
  const test = FILTERS.find(f => f[0] === filter)[2], shown = mine.filter(i => test(at(i.name)));
  patch($('count'), `<span>${shown.length ? `${num(shown.length)} item${shown.length === 1 ? '' : 's'}${group ? ` in ${group}` : ''}` : query ? 'Nothing matches that name here.' : 'Nothing here.'}</span>${filter === 'none' && shown.length ? `<button class="btn" id="rest">Mark ${shown.length === 1 ? 'it' : `all ${shown.length}`} as to get</button>` : ''}`);
  const box = $('items'), focus = document.activeElement, was = focus.closest?.('.it'), spot = was ? [...box.children].indexOf(was) : -1, set = focus.dataset?.set;
  const want = shown.map(cell), keep = new Set(want);
  for (const c of [...box.children]) if (!keep.has(c)) c.remove();
  want.forEach((c, n) => { if (box.children[n] !== c) box.insertBefore(c, box.children[n] || null); });
  if (was && !was.isConnected) (box.children[Math.min(spot, box.children.length - 1)]?.querySelector(`[data-set=${set || 'owned'}]`) || $('q')).focus({preventScroll: true});
};

// ---------- Changes ----------

const hush = () => { $('toast').hidden = true; undo = null; };
// sync.js (accounts): fresh() reads what another tab saved, and is false if the list is now someone else's.
const change = (msg, fn) => {
  if (!(window.sync?.fresh() ?? true)) return false;
  const old = JSON.stringify(S); fn(); save(); draw(); clearTimeout(timer);
  undo = old; $('toast').firstChild.textContent = msg; $('toast').hidden = false; timer = setTimeout(hush, 7000); return true;
};
$('toast').lastChild.onclick = () => { if ((window.sync?.fresh() ?? true) && undo) { S = parse(undo); save(); draw(); } hush(); };
$('items').onclick = e => {
  const b = e.target.closest('[data-set]'); if (!b) return;
  const name = b.closest('.it').dataset.name, n = at(name), own = b.dataset.set === 'owned';
  const next = own ? code(!isOwned(n), isMastered(n)) : code(isOwned(n), !isMastered(n));
  change(`${name}: ${next === 3 ? 'mastered, no longer owned' : mark(next).toLowerCase()}`, () => { S.items[name] = next; });
};
$('groups').onclick = e => { const g = e.target.closest('button')?.dataset.group; if (g) { group = g === group ? '' : g; look(); } };
$('filters').onclick = e => { const f = e.target.closest('button')?.dataset.filter; if (f) { filter = f; look(); top(); } };
$('q').oninput = () => { query = $('q').value; draw(); top(); };
$('count').onclick = e => {
  if (e.target.id !== 'rest') return;
  const names = [...$('items').children].map(c => c.dataset.name);
  change(`${names.length} marked as to get`, () => { for (const n of names) if (!S.items[n]) S.items[n] = 1; });
};
// A shorter list can end above the screen: go back to where it starts.
const top = () => { const y = $('count').getBoundingClientRect().top - $('find').offsetHeight; if (y < 0) scrollBy(0, y); };

// ---------- Import link ----------

const readLink = () => {
  const p = new URLSearchParams(location.hash.slice(1)), text = p.get('import'); if (text === null) return null;
  const items = {}, m = /^1([a-y]+)$/.exec(text); if (!m) return {bad: true};
  [...m[1]].forEach((c, n) => { const v = c.charCodeAt(0) - 97; [Math.floor(v / 5), v % 5].forEach((x, k) => { const [name] = window.MASTERY[n * 2 + k] || []; if (MASTERY.has(name) && x) items[name] = x; }); });
  return {items, incarnon: (p.get('incarnon') || '').split(',').filter(n => INCARNONS.flat().includes(n))};
};
const ask = () => {
  offer = readLink(); const box = $('import'); box.hidden = !offer; if (!offer) return;
  if (offer.bad) { box.innerHTML = '<h3>This import link is not complete</h3><p>Open the whole link again. Nothing has changed.</p><div><button class="btn" data-import="no">Close</button></div>'; return; }
  const all = Object.entries(offer.items), n = test => all.filter(([, x]) => test(x)).length, differ = all.filter(([k, x]) => at(k) && at(k) !== x).length;
  box.innerHTML = `<h3>Add these ${num(all.length)} items to your list?</h3>
    <p>${n(isMastered)} mastered, ${n(x => x === 2)} owned but not mastered, ${n(x => x === 1)} to get.${offer.incarnon.length ? ` Incarnon Geneses you own: ${esc(offer.incarnon.join(', '))}.` : ''}</p>
    <p>${differ ? `${differ} of them ${differ === 1 ? 'has' : 'have'} a different mark now and will change. ` : ''}Nothing else on your list changes.</p>
    <div><button class="btn go" data-import="yes">Add them</button><button class="btn" data-import="no">Not now</button></div>`;
};
$('import').onclick = e => {
  const b = e.target.closest('[data-import]'); if (!b) return;
  if (b.dataset.import === 'yes') { const {items, incarnon} = offer; if (!change(`${Object.keys(items).length} items added`, () => { Object.assign(S.items, items); S.owned = [...new Set([...S.owned, ...incarnon])]; })) return; }
  history.replaceState(null, '', location.pathname + location.search); offer = null; $('import').hidden = true; $('groups').firstChild.focus({preventScroll: true});
};
addEventListener('hashchange', ask);

// How sync.js reads and replaces the state, as in index.html.
window.app = {KEY, blank, parse, get: () => S, set(s, keep) { S = s; if (keep && undo) undo = JSON.stringify(keep(parse(undo))); else hush(); draw(); if (offer) ask(); }};
addEventListener('storage', e => {
  if (e.key === KEY) { S = parse(e.newValue); hush(); draw(); if (offer) ask(); }
  if (e.key === 'wf-live-now' || e.key === 'wf-baro') nowOpen();
});
addEventListener('pageshow', e => { if (e.persisted) window.sync?.fresh(); }); // back from the checklist
document.addEventListener('visibilitychange', () => { if (!document.hidden) nowOpen(); });
draw(); ask(); nowOpen();
})();
