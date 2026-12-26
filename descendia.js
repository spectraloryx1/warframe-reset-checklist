// The Descendia: what all 21 floors (Infernums) can give in a week, Normal and Steel Path added together, for the panel under its task.
// Every reward floor gives one reward per path, once a week. The game draws which, and no public feed carries the draw, so the totals
// come from the official drop tables and the wiki (https://wiki.warframe.com/w/The_Descendia#Rewards).
(() => {
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
// [name, picture in img/, total, small print]. A total that starts with "up to" is for when every floor that can give it does.
const REWARDS = [
  ['Descendia arcanes', 'desc/arcane-descendia', '×5'], // Steel Path 6, 13 and 3 on 20
  ['Eidolon arcanes', 'desc/arcane-eidolon', '×5'], // Normal 6, 13 and 3 on 20
  ['Steel Essence', 'desc/steel-essence', '×25'], // Steel Path 18
  ['Riven, Forma, Arcane Adapter or 3-day booster', 'cal/riven', '×2'], // Steel Path 4 and 11
  ['Archon Shard, Omni Forma, Catalyst, Reactor or Eidolon Lens', 'cal/omni', '×1'], // Steel Path 21
  ['Arcane Adapter or Forma', 'cal/arcane-primary', '×1'], // Normal 21
  ['Maphica', 'desc/maphica', 'up to 75'], // Steel Path 3 × 15, Normal 6 × 5
  ['Ignia', 'desc/ignia', 'up to 375'], // Steel Path 3 × 75, Normal 6 × 25
  ['Endo', 'desc/endo', 'up to 15,000'], // Normal 6 × 2,500
  ['Vosfor', 'cal/vosfor', 'up to 300'], // Normal 6 × 50
  ['Credits', 'desc/credits', 'up to 180,000'], // Normal 6 × 30,000
  ['Uriel or Vinquibus part', 'desc/uriel', '×1', 'For every win on floor 21, with no weekly limit']
];
const broken = new Set();
const ware = ([name, picture, much, small]) => `<div class="ware" data-key="${esc(name)}"><span class="art" data-letter="${esc(name[0])}">${broken.has(`img/${picture}.webp`) ? '' : `<img src="img/${picture}.webp" alt="" loading="lazy" decoding="async">`}</span>
  <span class="what">${esc(name)}${small ? `<small>${esc(small)}</small>` : ''}</span><b>${much}</b></div>`;
const panel = () => `<div class="extra"><p>Everything from all 21 floors in a week, Normal and Steel Path together. The game draws some rewards each week, so “up to” is the most of that one you can get, not all of them at once.</p>
    <div class="wares">${REWARDS.map(ware).join('')}</div></div>`;

// Answers for this task where the page asks live.js.
const live = window.live ||= {}, {extra: extraOf} = live;
live.extra = (id, owned) => id === 'descendia' ? panel() : extraOf?.(id, owned);
// A picture that will not load gives way to the first letter.
document.addEventListener('error', e => { const i = e.target; if (i.matches?.('li[data-key=descendia] .art img')) { broken.add(i.getAttribute('src')); i.remove(); } }, true);
dispatchEvent(new Event('live'));
})();
