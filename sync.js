// Accounts: signs people in with Firebase and keeps their list the same on all their devices.
// Does nothing while sync-config.js is empty. Firebase itself loads only when the panel opens or someone is signed in.
//
// Every tick, own task, hidden, removed or owned item is one entry: key -> [time it changed, value], where 0 means "taken away".
// Two copies merge entry by entry and the later change wins, so nothing is overwritten as a whole.
//   d:<task> [period start, count]   c:<own task> [name, list, max]   h:<task> hidden   r:<task> removed   o:<name> owned
// The open tab and Hide done stay on each device.
(() => {
const {google, ...config} = window.SYNC_CONFIG || {}, app = window.app;
if (!app || !['apiKey', 'authDomain', 'projectId', 'appId'].every(k => config[k])) return;
const SDK = 'https://www.gstatic.com/firebasejs/13.5.1/firebase-', META = 'wf-sync-v1', KEY = app.KEY;
const homeScreen = navigator.standalone === true; // an iPhone or iPad Home Screen app, where Google's window is unreliable
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

// ---------- Entries ----------

const flat = s => Object.fromEntries([
  ...Object.entries(s.done).map(([id, d]) => ['d:' + id, [d.p, d.n]]),
  ...s.custom.map(c => ['c:' + c.id, [c.name, c.list, c.max]]),
  ...s.hidden.map(id => ['h:' + id, 1]), ...s.removed.map(id => ['r:' + id, 1]), ...s.owned.map(id => ['o:' + id, 1])
]);
// Back to the page's own shape; app.parse drops anything malformed.
const build = (f, view) => {
  const of = kind => Object.keys(f).filter(k => k.startsWith(kind + ':') && f[k]).sort().map(k => [k.slice(2), f[k]]), ids = kind => of(kind).map(([id]) => id);
  return app.parse(JSON.stringify({
    done: Object.fromEntries(of('d').map(([id, v]) => [id, {p: v[0], n: v[1]}])),
    custom: of('c').map(([id, v]) => ({id, name: v[0], list: v[1], max: v[2]})), // ids start with the time they were made, so this is their order
    hidden: ids('h'), removed: ids('r'), owned: ids('o'), hideDone: view.hideDone, tab: view.tab
  }));
};
const usual = () => flat(app.blank()); // some tasks start hidden
const stateOf = (m, view) => build({...usual(), ...Object.fromEntries(Object.entries(m).map(([k, e]) => [k, e[1]]))}, view);
const J = JSON.stringify, later = (a, b) => !a ? b : !b ? a : a[0] !== b[0] ? (a[0] > b[0] ? a : b) : J(a) >= J(b) ? a : b;
const merge = (a, b) => { const m = {...a}; for (const k in b) m[k] = later(m[k], b[k]); return m; };
const same = (a, b) => { const ks = Object.keys(a); return ks.length === Object.keys(b).length && ks.every(k => J(a[k]) === J(b[k])); };
const clean = m => Object.fromEntries(Object.entries(m && typeof m === 'object' ? m : {}).filter(([k, e]) => /^[a-z]:./.test(k) && Array.isArray(e) && e[0] > 0));
const decode = text => { try { return clean(JSON.parse(text)); } catch { return {}; } };
// Records how the page differs from the entries. A new time is always past the old one, even if a device's clock is wrong.
const stamp = (m, s, time) => {
  const was = flat(stateOf(m, s)), is = flat(s), out = {...m}; let n = 0;
  for (const k of new Set([...Object.keys(was), ...Object.keys(is)])) if (J(was[k]) !== J(is[k])) { out[k] = [Math.max(time(is[k], k), (m[k]?.[0] || 0) + 1), is[k] || 0]; n++; }
  return n ? out : m;
};
// Only what a signed-out person has, not what they took away again: that must not clear anything in an account.
const gift = m => { const u = usual(); return Object.fromEntries(Object.entries(m).filter(([k, e]) => e[1] || u[k])); };

// ---------- This device ----------
// META says whose list is on this device: {uid, email, m: entries, dirty: not uploaded yet, had: was in the account, out: finish signing out, skip: don't add}

let mem = null, broken = false, last = null;
const disk = key => localStorage.getItem(key);
const load = () => {
  if (!broken) try { const x = JSON.parse(disk(META)); return x && typeof x === 'object' ? {...x, uid: String(x.uid || ''), m: clean(x.m)} : {uid: '', m: {}}; } catch {}
  return mem || {uid: '', m: {}};
};
const put = x => { mem = x; try { localStorage.setItem(META, J(x)); } catch { broken = true; } };
let owner = '';
const show = (s, keep) => { // puts a list on the page and on the device
  const raw = J(s); try { localStorage.setItem(KEY, raw); last = raw; } catch {}
  app.set(s, keep);
};
const wipe = more => {
  stop(); put({uid: '', m: {}, ...more}); owner = '';
  try { localStorage.removeItem(KEY); } catch {} last = null;
  app.set(app.blank()); document.getElementById('form').reset();
};
window.sync = {
  // Before an edit: picks up what another tab wrote. False if the list now belongs to someone else, so the edit must not go in.
  fresh() {
    let raw; try { raw = disk(KEY); } catch { return true; }
    const who = load().uid, mine = who === owner;
    if (raw !== last || !mine) { last = raw; owner = who; app.set(app.parse(raw)); if (!mine) wake(); }
    return mine;
  },
  saved(raw) {
    last = raw; const x = load(), m = stamp(x.m, app.get(), () => Date.now());
    if (m === x.m) return;
    put({...x, m, dirty: true}); soon(); ui();
  }
};

// ---------- Firebase ----------

let A, F, auth, booting, was, first = true, ses = null, pushTimer, problem = '';
const boot = () => booting ||= (async () => {
  let core; [core, A] = await Promise.all([import(SDK + 'app.js'), import(SDK + 'auth.js')]);
  auth = A.initializeAuth(core.initializeApp(config), {persistence: [A.indexedDBLocalPersistence, A.browserLocalPersistence]});
  A.onAuthStateChanged(auth, onUser); await auth.authStateReady();
})().catch(e => { booting = null; setTimeout(wake, 30000); throw e; });
const wake = () => { const x = load(); if (x.uid || x.out) boot().then(() => { if (!ses && auth.currentUser?.uid === load().uid) attach(auth.currentUser); ui(); }, () => ui()); else ui(); };
// Google's window needs helper code that must be loaded before the tap, or Safari blocks it. It gets its own instance so it can never hold up the rest.
let gAuth;
const readyGoogle = async () => {
  if (!google || homeScreen || gAuth) return;
  const core = await import(SDK + 'app.js');
  gAuth ||= A.initializeAuth(core.initializeApp(config, 'google'), {persistence: A.inMemoryPersistence, popupRedirectResolver: A.browserPopupRedirectResolver});
};
const askGoogle = async () => { if (!gAuth) throw {code: 'auth/network-request-failed'}; return A.GoogleAuthProvider.credentialFromResult(await A.signInWithPopup(gAuth, new A.GoogleAuthProvider())); };

const onUser = user => {
  const x = load(), before = was, start = first; was = user?.uid; first = false;
  if (x.out) { if (user) A.signOut(auth); else put({...x, out: 0}); }
  else if (user) attach(user);
  else if (x.uid && (start || before === x.uid)) { stop(); if (!x.dirty) wipe(); } // signed out from elsewhere: only unsent changes stay, for this person alone
  ui();
};
const attach = user => {
  let x = load(); if (x.out || ses?.uid === user.uid) return;
  stop();
  if (x.uid !== user.uid) {
    // Signed-out progress joins the account. Anything left from another account never does.
    const join = !x.uid && !x.skip, m = join ? gift(x.m) : {};
    x = {uid: user.uid, email: user.email, m, dirty: true};
    put(x); owner = user.uid; show(stateOf(m, join ? app.get() : app.blank()));
  } else if (owner !== user.uid) sync.fresh();
  listen(ses = {uid: user.uid, user, wait: 2000});
};
const stop = () => { ses?.off?.(); ses = null; clearTimeout(pushTimer); problem = ''; };
const listen = async me => {
  try {
    F = await import(SDK + 'firestore.js'); if (ses !== me) return;
    me.ref = F.doc(F.getFirestore(auth.app), 'users', me.uid);
    me.off = F.onSnapshot(me.ref, {includeMetadataChanges: true}, snap => {
      if (ses !== me) return;
      me.live = !snap.metadata.fromCache;
      if (snap.exists()) take(me, decode(snap.data().data)); else if (me.live) load().had ? gone(me) : soon(0);
      if (me.live) problem = '';
      ui();
    }, e => fail(me, e, true));
  } catch (e) { fail(me, e, true); }
};
const fail = (me, e, again) => {
  if (ses !== me) return;
  me.live = false; problem = e?.code === 'permission-denied' ? 'Your account refused the changes. They are safe on this device.' : '';
  if (again) setTimeout(() => { if (ses === me) { me.off?.(); listen(me); } }, me.wait = Math.min(me.wait * 2, 60000));
  ui();
};
// Merges the account's copy in. Uploads only if this device knows something newer, so an update never bounces back.
const take = (me, theirs) => {
  sync.fresh(); const x = load(); if (ses !== me || x.uid !== me.uid) return;
  const m = merge(x.m, theirs), ahead = !same(m, theirs);
  if (!same(m, x.m)) {
    const view = app.get(), next = stateOf(m, view), old = flat(view), now = flat(next);
    put({...x, m, had: true, dirty: ahead});
    if (J(next) !== J(view)) { // keep Undo, but don't let it undo what came from another device
      show(next, undo => { const f = flat(undo); for (const k of new Set([...Object.keys(old), ...Object.keys(now)])) if (J(old[k]) !== J(now[k])) f[k] = now[k]; return build(f, undo); });
    }
  } else if (!x.had || !!x.dirty !== ahead) put({...x, had: true, dirty: ahead});
  if (ahead) soon();
};
const soon = (ms = 800) => { if (!ses) return; clearTimeout(pushTimer); pushTimer = setTimeout(push, ms); };
const push = async () => {
  const me = ses; if (!me?.ref || me.busy || me.held || !load().dirty || !navigator.onLine) return;
  me.busy = true; let sent, lost = false, timer;
  try {
    await Promise.race([new Promise((_, no) => timer = setTimeout(() => no({code: 'timeout'}), 20000)), F.runTransaction(F.getFirestore(auth.app), async t => {
      const snap = await t.get(me.ref), x = load(); lost = false;
      if (ses !== me || me.held || x.uid !== me.uid) throw {code: 'stopped'};
      if (!snap.exists() && x.had) { lost = true; throw {code: 'stopped'}; }
      const theirs = snap.exists() ? decode(snap.data().data) : {}; sent = merge(x.m, theirs);
      if (!snap.exists() || !same(sent, theirs)) t.set(me.ref, {v: 1, data: J(sent), at: F.serverTimestamp()});
    })]);
    me.wait = 2000; problem = ''; me.busy = false; if (ses === me) take(me, sent);
  } catch (e) {
    me.busy = false; if (ses !== me) return;
    if (lost) gone(me); else if (e.code !== 'stopped') { if (e.code === 'permission-denied') fail(me, e); soon(me.wait = Math.min(me.wait * 2, 60000)); }
  }
  clearTimeout(timer); ui();
};
// The account's data has gone. If the account has too, clear this device; if not, put the data back.
const gone = me => {
  if (me.held) return; me.held = true;
  setTimeout(async () => {
    if (ses !== me) return;
    let dead = false; try { await me.user.reload(); } catch (e) { dead = /token-expired|not-found|invalid-user-token|disabled/.test(e.code); if (!dead) { me.held = false; return setTimeout(() => ses === me && gone(me), 15000); } }
    if (ses !== me) return;
    me.held = false; if (dead) { wipe({out: 1}); A.signOut(auth); } else { put({...load(), had: false, dirty: true}); soon(0); }
  }, 5000);
};

addEventListener('storage', e => {
  if (e.key === KEY) last = e.newValue;
  if (e.key !== META && e.key !== null) return;
  const x = load(); if (ses && x.uid !== ses.uid) stop();
  sync.fresh(); if (x.uid && !ses) wake(); else ui();
});
addEventListener('online', () => { if (ses) { ses.wait = 2000; soon(0); } ui(); });
addEventListener('offline', () => ui());
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync.fresh(); if (ses) push(); });
setInterval(() => { if (ses && load().dirty && !ses.busy && !document.hidden && ses.wait <= 2000) push(); }, 30000);

// ---------- Button and panel ----------

document.head.insertAdjacentHTML('beforeend', `<style>
#space{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}#space h1{padding-top:11px}
#acct{pointer-events:auto;flex:none;display:flex;align-items:center;gap:9px;min-height:46px;padding:0 14px;background:#1f0a4fd9}
#acct i{width:10px;height:10px;transform:rotate(45deg);border:2px solid var(--mute)}#acct.on i{background:var(--gold);border-color:var(--gold)}#acct.wait i{background:none;border-color:var(--gold)}#acct.bad i{background:var(--red);border-color:var(--red)}
#panel{width:min(440px,calc(100vw - 24px));max-height:calc(100dvh - 24px);padding:0;overflow-y:auto;color:var(--ink);background:var(--deep);border:1px solid var(--lilac)}
#panel::backdrop{background:#04100fcc}
#panel header{display:flex;justify-content:space-between;align-items:center;padding:8px 8px 8px 18px;border-bottom:1px solid var(--edge)}
#panel header button{width:46px;padding:0;font-size:24px;line-height:1}
#panel form{margin:0;padding:18px;background:none;border:0}#panel p{margin:0;font-size:15px;overflow-wrap:anywhere}#panel .err{color:#ff9d94}#panel .err:empty,#panel .ok:empty{display:none}#panel .ok{color:var(--gold)}
#panel .chk{display:flex;gap:12px;align-items:center;min-height:44px;cursor:pointer}#panel .chk input{flex:none;width:24px;height:24px;accent-color:var(--lilac)}
#panel .row{display:flex;flex-wrap:wrap;gap:8px}#panel .row .btn{flex:1 1 150px}#panel .btn:disabled{opacity:.55;cursor:default}#panel .bad{border-color:var(--red);color:#ffb3ac;background:#3a0f2e}
#panel .who{font-size:18px;font-weight:500}
@media(max-width:380px){#acct{padding:0 10px}}
</style>`);
document.getElementById('space').insertAdjacentHTML('beforeend', '<button class="btn" id="acct" aria-haspopup="dialog"><i aria-hidden="true"></i><span></span></button>');
document.body.insertAdjacentHTML('beforeend', '<dialog id="panel" aria-labelledby="panel-h"><header><h2 id="panel-h" tabindex="-1"></h2><button class="btn" type="button" aria-label="Close">×</button></header><form></form></dialog>');
const btn = document.getElementById('acct'), box = document.getElementById('panel'), form = box.querySelector('form'), stored = document.getElementById('stored');
new ResizeObserver(() => dispatchEvent(new Event('map-size'))).observe(btn); // names on the map keep off the button, whatever it says
let view = '', working = false;

const status = () => {
  const x = load();
  if (problem) return ['bad', problem];
  if (!ses) return ['wait', booting ? 'Connecting. Changes are saved on this device.' : "Can't reach the account service. Changes are saved on this device."];
  if (!navigator.onLine || ses.live === false) return ['wait', x.dirty ? 'Offline. New changes are saved on this device and will upload later.' : 'Offline. Everything is saved to your account.'];
  return !ses.live ? ['wait', 'Connecting. Changes are saved on this device.'] : x.dirty ? ['wait', 'Saving to your account.'] : ['on', 'Everything is saved to your account.'];
};
const lost = () => { const x = load(); return x.uid && !!auth && !first && !auth.currentUser; }; // session ended with unsent changes
const ui = () => {
  const x = load(), away = lost(), [cls, text] = x.uid ? away ? ['bad', 'Signed out. Sign in again.'] : status() : ['', ''];
  btn.className = 'btn ' + cls; btn.lastChild.textContent = x.uid ? 'Account' : 'Sign in'; btn.setAttribute('aria-label', x.uid ? `Account. ${text}` : 'Sign in');
  stored.textContent = x.uid ? 'Your email address, ticks, own tasks, hidden and removed tasks and owned items are saved in your account at Google Firebase, with a copy in this browser. Signing out removes the copy. You can delete the account and its data under Account.'
    : 'Ticks and changes are saved in this browser only. Sign in to keep them in an account and see them on your other devices.';
  if (!box.open || working) return;
  const inside = !!x.uid && !away;
  if (inside !== ['account', 'unsent', 'delete', 'password'].includes(view)) return go(inside ? 'account' : 'in');
  const s = form.querySelector('[data-status]'); if (s && s.textContent !== text) s.textContent = text;
};
const field = (label, type, auto, more = '') => `<label>${label}<input type="${type}" name="${type}" autocomplete="${auto}" required ${more}></label>`;
const swap = (to, text) => `<button class="btn" type="button" data-go="${to}">${text}</button>`;
const email = () => field('Email', 'email', 'username', `autocapitalize="none" spellcheck="false" maxlength="200"`);
const join = () => !load().uid && Object.keys(gift(load().m)).some(k => load().m[k][1]) ? '<label class="chk"><input type="checkbox" name="join" checked><span>Add the progress on this device to my account. If you untick this, it is deleted.</span></label>' : '';
const withGoogle = () => !google ? '' : homeScreen ? '<p>Google sign-in is not available in the Home Screen app. If you use it, open this site in Safari, sign in, and choose Set a password.</p>' : '<button class="btn" type="button" data-do="google">Continue with Google</button>';
const byPassword = () => ses?.user.providerData.some(p => p.providerId === 'password');
const VIEWS = {
  in: ['Sign in', () => `<p>${lost() ? `You were signed out. Sign in as ${esc(load().email)} to upload your last changes. Signing in as someone else deletes them from this device.` : 'See your progress on all your devices.'}</p>${email()}${field('Password', 'password', 'current-password')}${join()}<button class="btn go">Sign in</button>${withGoogle()}<div class="row">${swap('new', 'Create account')}${swap('reset', 'Forgot password')}</div>`],
  new: ['Create account', () => `${email()}${field('Password, at least 8 characters', 'password', 'new-password', 'minlength="8" maxlength="200"')}${join()}<button class="btn go">Create account</button>${withGoogle()}${swap('in', 'I have an account')}`],
  reset: ['Reset password', () => `<p>We will email you a link to choose a new password.</p>${email()}<button class="btn go">Send link</button>${swap('in', 'Back to sign in')}`],
  account: ['Account', () => `<p class="who">${esc(load().email || '')}</p><p data-status role="status">${esc(status()[1])}</p><button class="btn go">Sign out</button><p>Signing out clears your list from this device. It stays in your account.</p><div class="row">${ses && !byPassword() ? swap('password', 'Set a password') : ''}<button class="btn bad" type="button" data-go="delete">Delete account</button></div>`],
  unsent: ['Sign out', () => `<p>Some changes have not reached your account yet. If you sign out now, they are lost.</p><button class="btn bad">Sign out and lose them</button>${swap('account', 'Stay signed in')}`],
  password: ['Set a password', () => `<p>Then you can also sign in with ${esc(load().email || '')} and this password, such as in the iPhone Home Screen app.</p><input type="email" autocomplete="username" value="${esc(load().email || '')}" hidden>${field('Password, at least 8 characters', 'password', 'new-password', 'minlength="8" maxlength="200"')}<button class="btn go">Save password</button>${swap('account', 'Back')}`],
  delete: ['Delete account', () => `<p>This deletes your account, everything saved in it, and the copy on this device. It can't be undone.</p>${byPassword() ? field('Password', 'password', 'current-password') : google && !homeScreen ? '<p>Google will ask you to confirm it is you.</p>' : ''}<button class="btn bad">Delete account and data</button>${swap('account', 'Keep my account')}`]
};
const go = (to, note = '') => {
  const typed = form.elements.email?.value || ''; view = to;
  box.querySelector('h2').textContent = VIEWS[to][0];
  form.innerHTML = VIEWS[to][1]() + '<p class="err" role="alert"></p><p class="ok" role="status"></p>';
  if (typed && form.elements.email) form.elements.email.value = typed;
  form.querySelector('.ok').textContent = note; if (box.open) box.querySelector('h2').focus();
  if (['in', 'new', 'delete'].includes(to)) boot().then(readyGoogle).catch(() => {});
};
const SAY = {
  'invalid-credential': 'Wrong email or password.', 'wrong-password': 'Wrong email or password.', 'user-not-found': 'Wrong email or password.',
  'email-already-in-use': 'That email already has an account. Sign in, or use Forgot password.', 'credential-already-in-use': 'That email already has an account.',
  'invalid-email': 'That email address does not look right.', 'weak-password': 'Choose a longer password.', 'password-does-not-meet-requirements': 'Choose a stronger password.',
  'too-many-requests': 'Too many tries. Wait a few minutes and try again.', 'quota-exceeded': 'Too many requests today. Try again tomorrow.', 'user-disabled': 'This account has been turned off.',
  'network-request-failed': "Can't reach the account service. Check your connection and try again.", 'popup-blocked': 'Your browser blocked the Google window. Allow pop-ups for this site, or use an email and password.',
  'popup-closed-by-user': 'The Google window was closed before you finished.', 'cancelled-popup-request': '', 'operation-not-allowed': 'This way to sign in is not turned on for this site.', 'unauthorized-domain': 'Google sign-in is not set up for this web address.',
  'requires-recent-login': 'Sign out, sign in again, then try once more.', 'user-mismatch': 'That is a different Google account.'
};
const say = e => { const c = String(e?.code || '').replace('auth/', ''); return c in SAY ? SAY[c] : e instanceof TypeError ? SAY['network-request-failed'] : 'Something went wrong. Try again.'; };
const settle = () => new Promise(done => { let n = 0; const t = setInterval(() => { if (!load().dirty || !ses || !navigator.onLine || ++n > 40) { clearInterval(t); done(); } }, 100); soon(0); });
const leave = async () => { wipe({out: 1}); await A.signOut(auth); put({...load(), out: 0}); };
const enter = async (keep, how) => {
  await boot(); if (load().out) { await A.signOut(auth); put({...load(), out: 0}); }
  if (!load().uid) put({...load(), skip: !keep});
  try { const {user} = await how(); attach(user); } catch (e) { if (!load().uid) put({...load(), skip: false}); throw e; }
};
// Each returns the next view and a line to show there.
const DO = {
  in: async f => { await enter(f.join, () => A.signInWithEmailAndPassword(auth, f.email, f.password)); return ['account', 'You are signed in.']; },
  new: async f => { await enter(f.join, () => A.createUserWithEmailAndPassword(auth, f.email, f.password)); return ['account', 'Your account is ready.']; },
  google: async f => { const cred = askGoogle(); await enter(f.join, async () => A.signInWithCredential(auth, await cred)); return ['account', 'You are signed in.']; },
  reset: async f => { await boot(); try { await A.sendPasswordResetEmail(auth, f.email); } catch (e) { if (e.code !== 'auth/user-not-found') throw e; } return ['in', 'If that email has an account, a link is on its way. Check your spam folder too.']; },
  account: async () => { await boot(); if (load().dirty) await settle(); if (load().dirty) return ['unsent']; await leave(); return ['in', 'You are signed out.']; },
  unsent: async () => { await leave(); return ['in', 'You are signed out.']; },
  password: async f => {
    const user = auth.currentUser;
    try { await A.linkWithCredential(user, A.EmailAuthProvider.credential(user.email, f.password)); }
    catch (e) { if (e.code !== 'auth/email-already-in-use') throw e; await A.updatePassword(user, f.password); } // the address in use is their own
    await user.reload(); return ['account', 'Password saved.'];
  },
  delete: async f => {
    const me = ses, user = auth?.currentUser; if (!me?.ref || !user || !navigator.onLine) throw {code: 'auth/network-request-failed'};
    if (byPassword()) await A.reauthenticateWithCredential(user, A.EmailAuthProvider.credential(user.email, f.password));
    else if (gAuth) await A.reauthenticateWithCredential(user, await askGoogle());
    else if (Date.now() - Date.parse(user.metadata.lastSignInTime) > 24e4) throw {code: 'auth/requires-recent-login'};
    me.held = true;
    try { await F.deleteDoc(me.ref); await A.deleteUser(user); } catch (e) { me.held = false; if (ses === me) { put({...load(), had: false, dirty: true}); soon(0); } throw e; }
    await leave(); return ['in', 'Your account and its data are deleted.'];
  }
};
const run = async what => {
  if (working) return; const f = Object.fromEntries(new FormData(form)); if (f.email) f.email = f.email.trim(); f.join = form.elements.join ? form.elements.join.checked : true;
  const err = form.querySelector('.err'), all = [...form.querySelectorAll('button,input')];
  err.textContent = ''; const task = DO[what](f); working = true; all.forEach(b => b.disabled = true); box.setAttribute('aria-busy', true);
  let next, bad; try { next = await task; } catch (e) { bad = say(e); }
  working = false; box.removeAttribute('aria-busy'); all.forEach(b => b.disabled = false);
  if (next) go(...next); else { err.textContent = bad; form.elements.password?.focus(); }
  ui();
};
form.onsubmit = e => { e.preventDefault(); run(view); };
form.onclick = e => { const b = e.target.closest('button'); if (b?.dataset.go) go(b.dataset.go); else if (b?.dataset.do) run(b.dataset.do); };
box.querySelector('header button').onclick = () => box.close();
box.onclick = e => { if (e.target === box) box.close(); };
box.onclose = () => { form.innerHTML = ''; view = ''; };
btn.onclick = () => { box.showModal(); go(load().uid && !lost() ? 'account' : 'in'); };

{ // Start: note what is already here. Old ticks count from the start of their period, other old changes as oldest.
  let raw = null, had = null; try { raw = disk(KEY); had = disk(META); } catch {}
  const x = load(); let ok = false; try { ok = !!JSON.parse(raw); } catch {}
  owner = x.uid; last = raw;
  if (x.out) wipe({out: 1});
  else if (!had) put({...x, m: stamp({}, app.get(), (v, k) => k[0] === 'd' && v ? v[0] : 1)});
  else if (ok) { const m = stamp(x.m, app.get(), () => Date.now()); if (m !== x.m) put({...x, m, dirty: true}); }
  else if (Object.keys(x.m).length) show(stateOf(x.m, app.get()));
}
wake();
})();
