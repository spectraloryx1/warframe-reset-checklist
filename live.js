// Live game data from the Warframe community feed (https://github.com/WFCD/warframe-status):
// void fissures, and the missions of today's Sortie and this week's Archon Hunt.
// Tells the page with a 'live' event, and shares window.live.notes {task id: text}.
(() => {
const API = 'https://api.warframestat.us/pc/', $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const live = window.live = {notes: {}};
const TIERS = ['Lith', 'Meso', 'Neo', 'Axi', 'Requiem', 'Omnia'];
// The feed does not name the Tau nodes yet.
const TAU = {"TauNode102": ["Assassination", "Fornax"], "TauNode156": ["Basalt", "Perita"], "TauNode155": ["Coral", "Perita"], "TauNode153": ["Garnet", "Perita"], "TauNode112": ["Mayhem", "Fornax"], "TauNode151": ["Olivine", "Perita"], "TauNode152": ["Ooid", "Perita"], "TauNode120": ["Racket", "Fornax"], "TauNode154": ["Silica", "Perita"], "TauNode122": ["Spy", "Fornax"], "TauNode124": ["Survival", "Fornax"], "TauNode104": ["Void Cascade", "Fornax"]};
const KEY = 'wf-fissure-kind', KINDS = [['normal', 'Normal'], ['hard', 'Steel Path'], ['storm', 'Void Storms']];
let kind = 'normal', list = null, failed = false, busy = false;
try { const k = localStorage.getItem(KEY); if (KINDS.some(([id]) => id === k)) kind = k; } catch {}

const get = async path => {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15000);
  try { const r = await fetch(API + path + '?language=en', {signal: stop.signal}); if (!r.ok) throw Error(r.status); return await r.json(); } finally { clearTimeout(timer); }
};
const words = s => { s = String(s || '').replace(/_/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); };
const read = f => {
  const [, node, planet] = /^(.*?)(?: \((.*)\))?$/.exec(String(f.node)), tau = TAU[f.node];
  const mission = words(f.missionType), place = tau ? (tau[0] === mission ? tau[1] : tau.join(', ')) : planet ? `${node}, ${planet}` : node;
  const enemy = f.enemy && f.enemy !== f.node ? f.enemy : '';
  return {mission, place, enemy, planet: tau ? '' : planet || '', tier: f.tier, kind: f.isStorm ? 'storm' : f.isHard ? 'hard' : 'normal', from: Date.parse(f.activation), to: Date.parse(f.expiry)};
};
const open = () => { const now = Date.now(); return (list || []).filter(f => f.from <= now && f.to > now); };
const left = ms => { const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), two = n => String(n).padStart(2, '0'); return `${h ? h + 'h ' : ''}${two(Math.floor(s / 60) % 60)}m ${two(s % 60)}s`; };

const draw = () => {
  const now = open(), mine = now.filter(f => f.kind === kind).sort((a, b) => a.to - b.to), focus = document.activeElement?.dataset?.kind;
  const tiers = [...TIERS, ...new Set(mine.map(f => f.tier).filter(t => !TIERS.includes(t)))];
  $('n-fissures').textContent = list ? now.length : '';
  $('fissures').innerHTML = `<div class="top"><h2>Active now</h2><span>${mine.length} open</span></div>
    <div class="chips">${KINDS.map(([id, name]) => `<button class="btn" data-kind="${id}" aria-pressed="${id === kind}">${name}</button>`).join('')}</div>
    ${failed ? `<p>The live feed isn't answering${list ? ', so new fissures may be missing' : ''}. Trying again every two minutes.</p>` : ''}
    ${tiers.map(t => { const row = mine.filter(f => f.tier === t); return row.length ? `<h3 class="tier">${['Lith', 'Meso', 'Neo', 'Axi', 'Requiem'].includes(t) ? `<img src="img/relic-${t.toLowerCase()}.webp" alt="">` : ''}${esc(t)}</h3><ul>${row.map(f => `<li><button class="fis" data-planet="${esc(f.planet)}"><span class="nm">${esc(f.mission)}</span><small>${esc(f.place)}${f.enemy ? `, ${esc(f.enemy)}` : ''}</small><b data-to="${f.to}"></b></button></li>`).join('')}</ul>` : ''; }).join('')}
    ${list && !mine.length ? '<p class="empty">None open right now.</p>' : ''}
    <p style="font-size:14px;color:#c3b1e6">Tap a fissure to find its planet on the map. Data: <a href="https://hub.warframestat.us">Warframe Hub</a> community feed.</p>`;
  if (focus) document.querySelector(`[data-kind="${focus}"]`)?.focus({preventScroll: true});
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
  try { const raw = await get('fissures'); if (!Array.isArray(raw)) throw Error('not a list'); list = raw.map(read).filter(f => f.to > 0); failed = false; } catch { failed = true; }
  busy = false;
  // claude.ai shows the page in a frame that blocks outside data: there, leave the tab out.
  const hide = !list && self !== top, tab = $('tab-fissures');
  draw(); if (tab.hidden !== hide) { tab.hidden = hide; announce(); }
};
// Today's missions, as the note on a task. An old answer is dropped once it has expired.
const until = {};
const loadHunt = async (path, id) => {
  if (until[id] > Date.now()) return;
  if (live.notes[id]) { delete live.notes[id]; announce(); }
  try {
    const s = await get(path), end = Date.parse(s.expiry), steps = (s.variants?.length ? s.variants : s.missions || []).map(m => words(m.missionType || m.type)).filter(Boolean);
    if (end > Date.now() && s.boss && steps.length) { until[id] = end; live.notes[id] = `${s.boss}: ${steps.join(', ')}`; announce(); }
  } catch {}
};
const load = () => { loadFissures(); loadHunt('sortie', 'sortie'); loadHunt('archonHunt', 'archon'); };

$('fissures').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.kind) { kind = b.dataset.kind; try { localStorage.setItem(KEY, kind); } catch {} draw(); }
  else if (b.dataset.planet) { dispatchEvent(new CustomEvent('map-focus', {detail: b.dataset.planet})); if (innerWidth < 900) scrollTo({top: 0, behavior: 'smooth'}); }
});
let last = Date.now(); load();
setInterval(() => {
  if (document.hidden) return;
  if (Date.now() - last > 120000) { last = Date.now(); load(); }
  if (open().length !== shown) draw(); else clock();
}, 1000);
})();
