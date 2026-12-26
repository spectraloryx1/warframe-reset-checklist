// What index.html and mastery.html share: the tasks, the saved state and how to read it, and a few helpers. Load mastery-items.js first.
{
// Task fields: id, name, note, and options: r = reset clock (defaults to its list), max = times to tick, g = group, off = hidden at first.
// Saved ticks use these ids, so never rename one.
const F='Open world standing';
const DAILY=[
['sortie','Sortie','Three missions',{r:'sortie'}],
['faction','Faction syndicate standing','Up to the daily cap'],
['simaris','Simaris synthesis target',''],
['focus','Focus','Up to the daily cap'],
['incursions','Steel Path Incursions',''],
['kim','Messaging','Vosfor or Relic Pack'],
['firstwin','First win bonus','',{off:1}],
['circuit-bonus','Circuit stage 4 bonus','',{off:1}],
['kdrive','Ventkids K-Drive races','',{off:1,max:5}],
['synd-alerts','Syndicate alerts','',{off:1,r:'sortie'}],
['grandmother','Grandmother’s shop','Mend the Family',{off:1}],
['ticker','Ticker’s Railjack crew','',{off:1}],
['marie','Marie and Lyon’s offerings','La Cathédrale',{off:1}],
['conclave-day','Conclave daily challenges','',{off:1,r:'conclaveDay'}],
// Each has its own daily standing limit.
['st-ostron','Ostron','Cetus',{g:F}],
['st-quills','The Quills','Cetus',{g:F}],
['st-solaris','Solaris United','Fortuna',{g:F}],
['st-vox','Vox Solaris','Fortuna',{g:F}],
['st-ventkids','Ventkids','Fortuna',{g:F}],
['st-entrati','Entrati','Necralisk, Deimos',{g:F}],
['st-necraloid','Necraloid','Necralisk, Deimos',{g:F}],
['st-holdfasts','The Holdfasts','Chrysalith, Zariman',{g:F}],
['st-cavia','Cavia','Sanctum Anatomica, Deimos',{g:F}],
['st-hex','The Hex','Höllvania Central Mall',{g:F}],
['st-fornax','Fornax Alliance','Fornax',{g:F}],
['st-glaive','Cleaving Glaive','Perita',{g:F}],
['st-simaris','Cephalon Simaris','Relays',{g:F,off:1}],
['st-conclave','Conclave','Relays',{g:F,off:1}]
];
const M='Missions and progress',V='Weekly shops';
const WEEKLY=[
['archon','Archon Hunt','',{g:M}],
['pulses','Search Pulses','Netracell uses 1, Deep or Temporal Archimedea uses 2',{g:M,max:5}],
['descendia','The Descendia','Needs The Old Peace',{g:M}],
['circuit','The Circuit','Choose 1 Warframe. The last part comes at tier 10',{g:M}],
['circuit-sp','Steel Path Circuit','Choose 2 Incarnon Geneses, earned at tiers 5 and 10',{g:M}],
['calendar','1999 Calendar','',{g:M}],
['icebind','The Icebind','3 new Cryobells a week, and you can hold 6',{g:M,max:3}],
['nw-week','Nightwave weekly and elite acts','',{g:M}],
['narmer','Break Narmer','Kahl’s Garrison',{g:M}],
['ayatan','Ayatan Treasure Hunt','Maroo',{g:M}],
['clem','Help Clem','',{g:M}],
['helminth','Check Helminth Invigorations','No segment? Son in the Necralisk sells the Helminth (Entrati rank 3) and Invigoration (rank 5) Segments',{g:M}],
['eximus','Oops! All Eximus!','Fables & Frontiers',{g:M,off:1}],
['conclave-week','Conclave weekly challenges','',{g:M,off:1,r:'conclaveWeek'}],
['baro','Baro Ki’Teer','Void Trader',{g:V,r:'baro'}],
['bird3','Bird 3','Archon Shard',{g:V}],
['teshin','Teshin','Steel Path Honors and Riven Cipher',{g:V}],
['palladino','Palladino','Iron Wake',{g:V}],
['natahgasa','Natahgasa','Riven, Forma, Archon Shards and Kuva. Needs Fornax Alliance rank 5',{g:V}],
['cavalero','Cavalero','Incarnon market',{g:V,off:1}],
['kaya','Kaya','Arcane Enhancement',{g:V,off:1}],
['catulast','Catulast','30 Aya for 450 Distilled Lashali',{g:V,off:1}],
['nw-shop','Nightwave Cred offerings','',{g:V,off:1}]
];
const mk=list=>([id,name,note,o={}])=>({id,name,note,list,r:list,max:1,...o});
const BASE=[...DAILY.map(mk('daily')),...WEEKLY.map(mk('weekly'))];

// The Circuit's weekly rotations, from the wiki: Warframes, and Incarnon Geneses on the Steel Path.
const FRAMES = ['Excalibur,Trinity,Ember', 'Loki,Mag,Rhino', 'Ash,Frost,Nyx', 'Saryn,Vauban,Nova', 'Nekros,Valkyr,Oberon', 'Hydroid,Mirage,Limbo', 'Mesa,Chroma,Atlas', 'Ivara,Inaros,Titania', 'Nidus,Octavia,Harrow', 'Gara,Khora,Revenant', 'Garuda,Baruuk,Hildryn'].map(w => w.split(','));
const INCARNONS = ['Braton,Lato,Skana,Paris,Kunai', 'Boar,Gammacor,Angstrum,Gorgon,Anku', 'Bo,Latron,Furis,Furax,Strun', 'Lex,Magistar,Boltor,Bronco,Ceramic Dagger', 'Torid,Dual Toxocyst,Dual Ichor,Miter,Atomos', 'Ack & Brunt,Soma,Vasto,Nami Solo,Burston', 'Zylok,Sibear,Dread,Despair,Hate', 'Dera,Sybaris,Cestra,Sicarus,Okina', 'Vectis,Stug,Ballistica,Destreza,Obex'].map(w => w.split(','));

const KEY='wf-checklist-v1';
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const blank=()=>({done:{},custom:[],hidden:BASE.filter(t=>t.off).map(t=>t.id),removed:[],owned:[],items:{},hideDone:false,tab:'daily'});
// A tab that still runs the version from before the Mastery page saves the list without its marks. sync.js keeps a copy of them.
const kept=()=>{try{return Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem('wf-sync-v1')).m).filter(([k])=>k.startsWith('i:')).map(([k,e])=>[k.slice(2),e[1]]))}catch{return{}}};
// Reads saved data, and replaces any part that is not what it should be.
const parse=raw=>{
  let o;try{o=JSON.parse(raw)}catch{}
  const b=blank();if(!o||typeof o!=='object')return b;
  const ids=x=>Array.isArray(x)?x.filter(i=>typeof i==='string'):null;
  // Mastery marks, which start from the frames ticked in the Circuit panel before there were any.
  const owned=ids(o.owned)||[],items={};
  for(const[name,n]of Object.entries(o.items&&typeof o.items==='object'?o.items:kept()))if([1,2,3,4].includes(n))items[name]=n;
  for(const name of owned)if(FRAMES.flat().includes(name)&&!items[name])items[name]=2;
  return{
    done:Object.fromEntries(Object.entries(o.done&&typeof o.done==='object'?o.done:{}).filter(([,d])=>d&&d.p>0&&d.n>0)),
    custom:(Array.isArray(o.custom)?o.custom:[]).filter(c=>c&&typeof c.id==='string'&&c.name&&(c.list==='daily'||c.list==='weekly')).map(c=>({id:c.id,name:String(c.name),list:c.list,max:Math.min(10,Math.max(1,c.max|0))})),
    hidden:ids(o.hidden)||b.hidden,removed:ids(o.removed)||[],owned,items,hideDone:!!o.hideDone,tab:['weekly','fissures'].includes(o.tab)?o.tab:'daily'
  };
};

// Mastery marks: items[name] is 1 + 1 if it is owned + 2 if it is mastered. So 1 is still to get, 2 to level, 3 mastered and
// no longer owned, 4 mastered and owned. An item with no mark has not been checked yet.
const MASTERY=new Map(window.MASTERY.filter(([,group])=>group).map(([name,group,mr,points])=>[name,{name,group,mr,points}]));
const code=(own,mastered)=>1+(own?1:0)+(mastered?2:0);
const isOwned=n=>n===2||n===4,isMastered=n=>n>2;
const mark=n=>['','To get','Owned, not mastered','Mastered','Mastered'][n||0];
const shows=n=>['','get','level','won','won'][n||0]; // class name

// Changes only what differs from the new HTML. Rebuilding the list instead makes Safari jump to the top of the page.
const patch=window.patch=(el,html)=>{const t=document.createElement('template');t.innerHTML=html;morph(el,t.content)};
const morph=(old,now)=>{
  const key=n=>n.dataset?.key||n.id||'',left=[...old.childNodes];
  [...now.childNodes].forEach((n,i)=>{
    const at=left.findIndex(o=>o.nodeName===n.nodeName&&key(o)===key(n)),o=at<0?n:left.splice(at,1)[0];
    if(old.childNodes[i]!==o)old.insertBefore(o,old.childNodes[i]||null);
    if(o===n)return;
    if(n.nodeType!==1){if(o.data!==n.data)o.data=n.data;return}
    for(const{name}of[...o.attributes])if(!n.hasAttribute(name)&&!(name==='open'&&o.nodeName==='DETAILS'))o.removeAttribute(name);
    for(const{name,value}of n.attributes)if(o.getAttribute(name)!==value)o.setAttribute(name,value);
    morph(o,n);
  });
  for(const o of left)o.remove();
};
const slug=name=>name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
window.hub={KEY,BASE,FRAMES,INCARNONS,MASTERY,esc,blank,parse,code,isOwned,isMastered,mark,shows,patch,slug};
}
