// The Descendia: what all 21 floors (Infernums) can give in a week, added up for each path, for the panel under its task.
// Every reward floor gives one reward per path, once a week. The game draws which, and no public feed carries the draw, so the totals
// come from the official drop tables and the wiki (https://wiki.warframe.com/w/The_Descendia#Rewards).
(() => {
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
// [name, picture in img/, total, small print]. A total that starts with "up to" is for when every floor that can give it does.
const BOSS = ['Uriel or Vinquibus part', 'desc/uriel', '×1', 'For every win on floor 21, with no weekly limit'];
const PATHS = {
  Normal: [
    ['Eidolon arcanes', 'desc/arcane-eidolon', '×5'], // floors 6, 13 and 3 on 20
    ['Arcane Adapter or Forma', 'cal/arcane-primary', '×1'], // 21
    ['Maphica', 'desc/maphica', 'up to 30'], // 6 floors × 5
    ['Ignia', 'desc/ignia', 'up to 150'], // 6 × 25
    ['Endo', 'desc/endo', 'up to 15,000'], // 6 × 2,500
    ['Vosfor', 'cal/vosfor', 'up to 300'], // 6 × 50
    ['Credits', 'desc/credits', 'up to 180,000'], // 6 × 30,000
    BOSS
  ],
  'Steel Path': [
    ['Descendia arcanes', 'desc/arcane-descendia', '×5'], // floors 6, 13 and 3 on 20
    ['Archon Shard, Omni Forma, Catalyst, Reactor or Eidolon Lens', 'cal/omni', '×1'], // 21
    ['Riven, Forma, Arcane Adapter or 3-day booster', 'cal/riven', '×2'], // 4 and 11
    ['Steel Essence', 'desc/steel-essence', '×25'], // 18
    ['Maphica', 'desc/maphica', 'up to 45'], // 3 floors × 15
    ['Ignia', 'desc/ignia', 'up to 225'], // 3 × 75
    BOSS
  ]
};
const STORE = 'wf-desc-path';
let path = 'Normal';
try { const p = localStorage.getItem(STORE); if (Object.hasOwn(PATHS, p)) path = p; } catch {}
const broken = new Set();
const ware = ([name, picture, much, small]) => `<div class="ware" data-key="${esc(name)}"><span class="art" data-letter="${esc(name[0])}">${broken.has(`img/${picture}.webp`) ? '' : `<img src="img/${picture}.webp" alt="" loading="lazy" decoding="async">`}</span>
  <span class="what">${esc(name)}${small ? `<small>${esc(small)}</small>` : ''}</span><b>${much}</b></div>`;
const panel = () => `<div class="extra"><div class="chips" role="group" aria-label="Path">${Object.keys(PATHS).map(p => `<button class="btn" data-key="${p}" data-path="${p}" aria-pressed="${p === path}">${p}</button>`).join('')}</div>
    <p>All 21 floors in a week. The game draws some rewards each week, so “up to” is the most of that one you can get, not all of them at once.</p>
    <div class="wares">${PATHS[path].map(ware).join('')}</div></div>`;
document.addEventListener('click', e => {
  const p = e.target.closest?.('[data-path]')?.dataset.path; if (!p) return;
  path = p; try { localStorage.setItem(STORE, p); } catch {} dispatchEvent(new Event('live'));
});

// Answers for this task where the page asks live.js.
const live = window.live ||= {}, {extra: extraOf} = live;
live.extra = (id, owned) => id === 'descendia' ? panel() : extraOf?.(id, owned);
// A picture that will not load gives way to the first letter.
document.addEventListener('error', e => { const i = e.target; if (i.matches?.('li[data-key=descendia] .art img')) { broken.add(i.getAttribute('src')); i.remove(); } }, true);
dispatchEvent(new Event('live'));
})();
