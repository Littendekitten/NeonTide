/* NEON TIDE release layer: consent, error reporting, settings, account tools, credits.
   Loaded before app.js. It talks to the game only through window.NT (app.js adds the hooks). */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const cfg = window.NT_CONFIG || {};
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } }
  };
  const NT = window.NT = window.NT || {};
  NT.version = cfg.version || '1.0.0';

  // ---------- player settings (device level, kept in localStorage) ----------
  const settings = NT.settings = { sens: 1 };
  const savedSens = parseFloat(store.get('nt-sens'));
  if (Number.isFinite(savedSens)) settings.sens = Math.min(2.5, Math.max(0.3, savedSens));

  // ---------- WebGL check ----------
  function hasWebGL() {
    try {
      const c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl')));
    } catch (e) { return false; }
  }
  function fatal(title, text) {
    const box = $('fatal'); if (!box) return;
    box.querySelector('h2').textContent = title;
    box.querySelector('p').textContent = text;
    box.classList.remove('hidden');
  }
  NT.fatal = fatal;
  if (!hasWebGL()) {
    fatal('3D GRAPHICS UNAVAILABLE', 'Neon Tide needs WebGL. Turn on hardware acceleration in your browser settings, update your graphics driver, or try a different browser.');
  }

  // ---------- error reporting: never leave the player staring at a frozen game ----------
  let errorCount = 0, errorShownAt = 0;
  function reportError(kind, message) {
    errorCount++;
    try { NT.logEvent && NT.logEvent('game_error', { kind, message: String(message || '').slice(0, 90) }); } catch (e) { /* ignore */ }
    const now = Date.now();
    // only interrupt after repeated errors, and at most once per 30 s
    if (errorCount < 3 || now - errorShownAt < 30000) return;
    errorShownAt = now;
    const bar = $('errorBar'); if (bar) bar.classList.remove('hidden');
  }
  addEventListener('error', e => {
    if (e && e.message && /ResizeObserver|Script error\.?$/.test(e.message)) return;
    reportError('error', e && e.message);
  });
  addEventListener('unhandledrejection', e => {
    const r = e && e.reason, msg = r && (r.message || r.code || String(r));
    if (/network|offline|unavailable|timeout|popup|cancelled|pointer ?lock|exited the lock|abort|NotAllowed|play\(\)/i.test(String(msg))) return; // normal connection noise
    reportError('promise', msg);
  });

  // ---------- analytics consent (GDPR / ePrivacy): analytics stays off until the player accepts ----------
  function applyConsent() {
    if (store.get('nt-consent') === 'yes' && NT.enableAnalytics) NT.enableAnalytics();
  }
  function showConsentIfNeeded() {
    const c = store.get('nt-consent');
    if (c === 'yes' || c === 'no') return applyConsent();
    setConsentBar(true);
  }
  // the banner sits at the bottom; while it is open, menus get extra bottom padding so it never covers PLAY
  function setConsentBar(show) {
    const bar = $('consentBar'); if (bar) bar.classList.toggle('hidden', !show);
    document.body.classList.toggle('consent-open', !!show);
  }

  // ---------- one active game tab per browser ----------
  // The cloud save is "last write wins", so two open game tabs would keep overwriting each other's progress.
  // The first running tab owns the save; any other tab pauses saving and offers to take over.
  const TAB_ID = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const LOCK_KEY = 'nt-active-tab', LOCK_FRESH_MS = 7000;
  const readLock = () => { try { return JSON.parse(store.get(LOCK_KEY) || 'null'); } catch (e) { return null; } };
  let tabLocked = false;
  function lockThisTab() {
    tabLocked = true; NT.noSave = true;
    const box = $('tabLock'); if (box) box.classList.remove('hidden');
  }
  let tabOwned = false;
  function tabTick() {
    if (tabLocked || !(NT.isRunning && NT.isRunning())) return;   // a tab sitting on the menu never holds the lock
    const cur = readLock(), now = Date.now();
    const foreign = !!cur && cur.id !== TAB_ID;
    // the tab that owns the save stands down as soon as ANY other tab claims or takes over;
    // a tab that does not own it yet waits only for a live claim (a 'takeover' marker or a stale claim can be claimed)
    if (foreign && (tabOwned || (cur.id !== 'takeover' && now - cur.t < LOCK_FRESH_MS))) return lockThisTab();
    store.set(LOCK_KEY, JSON.stringify({ id: TAB_ID, t: now }));
    tabOwned = true;
  }
  setInterval(tabTick, 2000);
  addEventListener('pagehide', () => {
    const cur = readLock();
    if (cur && cur.id === TAB_ID) { try { localStorage.removeItem(LOCK_KEY); } catch (e) { /* ignore */ } }
  });

  // `started` must exist before init() can run: when this file is loaded after the page has finished parsing
  // (the launch switch loads it that way) init() is called immediately below.
  let started = false;
  document.addEventListener('DOMContentLoaded', init);
  if (document.readyState !== 'loading') init();
  function init() {
    if (started) return; started = true;
    const v = $('versionTag'); if (v) v.textContent = 'v' + NT.version;
    document.querySelectorAll('[data-cfg]').forEach(el => { el.textContent = cfg[el.dataset.cfg] || ''; });

    showConsentIfNeeded();
    const accept = $('consentAccept'), decline = $('consentDecline'), reopen = $('consentReopen');
    if (accept) accept.onclick = () => { store.set('nt-consent', 'yes'); setConsentBar(false); applyConsent(); };
    if (decline) decline.onclick = () => { store.set('nt-consent', 'no'); setConsentBar(false); if (NT.disableAnalytics) NT.disableAnalytics(); };
    if (reopen) reopen.onclick = e => { e.preventDefault(); setConsentBar(true); };
    if ($('errorReload')) $('errorReload').onclick = () => location.reload();
    if ($('tabTakeover')) $('tabTakeover').onclick = () => {
      // tell the other tab to stand down, then reload so this tab starts from the latest cloud save
      store.set(LOCK_KEY, JSON.stringify({ id: 'takeover', t: Date.now() }));
      location.reload();
    };
    if ($('errorDismiss')) $('errorDismiss').onclick = () => { errorCount = 0; $('errorBar').classList.add('hidden'); };

    // ---------- pause menu: settings ----------
    const sens = $('sensSlider');
    if (sens) {
      sens.value = Math.round(settings.sens * 100);
      sens.oninput = e => { settings.sens = Math.min(2.5, Math.max(0.3, e.target.value / 100)); store.set('nt-sens', String(settings.sens)); };
    }
    const gfxBtn = $('gfxBtn');
    const gfxLabel = () => { if (gfxBtn) gfxBtn.textContent = 'GRAPHICS: ' + (NT.isHighGraphics && NT.isHighGraphics() ? 'HIGH' : 'LOW'); };
    if (gfxBtn) { gfxBtn.onclick = () => { if (NT.toggleGraphics) NT.toggleGraphics(); gfxLabel(); }; }
    // refresh the label whenever the pause menu opens
    const pause = $('pauseScreen');
    if (pause) new MutationObserver(() => { if (!pause.classList.contains('hidden')) { gfxLabel(); refreshAccountButtons(); } }).observe(pause, { attributes: true, attributeFilter: ['class'] });

    // ---------- help + credits overlays ----------
    const help = $('helpScreen');
    if (help && $('helpControls')) {
      const src = document.querySelector('#startScreen .controls');
      if (src) $('helpControls').innerHTML = src.innerHTML;
    }
    const open = id => $(id) && $(id).classList.remove('hidden');
    const close = id => $(id) && $(id).classList.add('hidden');
    if ($('helpBtn')) $('helpBtn').onclick = () => open('helpScreen');
    if ($('helpCloseBtn')) $('helpCloseBtn').onclick = () => close('helpScreen');
    if ($('startHelpBtn')) $('startHelpBtn').onclick = () => open('helpScreen');
    NT.showCredits = opts => {
      const ending = !!(opts && opts.ending);
      $('creditsKicker').textContent = ending ? 'KAIRO ATOLL · THE TIDE REMEMBERS' : 'NEON TIDE';
      $('creditsTitle').textContent = ending ? 'LEGEND OF KAIRO' : 'CREDITS';
      const lead = $('creditsLead'), stats = $('creditsStats');
      lead.classList.toggle('hidden', !ending); stats.classList.toggle('hidden', !ending);
      if (ending) {
        lead.textContent = 'Every contract done. Every milestone claimed. The whole island knows your name. +$25,000 and +1,500 XP are yours, and the city is still yours to roam.';
        stats.innerHTML = ((opts && opts.stats) || []).map(([k, v]) => '<div class="career-stat"><small>' + k + '</small><b>' + v + '</b></div>').join('');
      }
      open('creditsScreen');
    };
    if ($('creditsBtn')) $('creditsBtn').onclick = () => NT.showCredits();
    if ($('startCreditsBtn')) $('startCreditsBtn').onclick = () => NT.showCredits();
    if ($('creditsCloseBtn')) $('creditsCloseBtn').onclick = () => close('creditsScreen');

    // ---------- account: sign out + delete ----------
    function refreshAccountButtons() {
      const signedIn = !!(NT.auth && NT.auth.currentUser);
      ['signOutBtn', 'deleteBtn', 'startSignOutBtn'].forEach(id => { const b = $(id); if (b) b.classList.toggle('hidden', !signedIn); });
    }
    NT.refreshAccountButtons = refreshAccountButtons;
    async function signOut() {
      try { if (NT.saveNow) await NT.saveNow(); } catch (e) { /* ignore */ }
      NT.noSave = true;
      try { await NT.auth.signOut(); } finally { location.reload(); }
    }
    if ($('signOutBtn')) $('signOutBtn').onclick = signOut;
    if ($('startSignOutBtn')) $('startSignOutBtn').onclick = signOut;

    const del = $('deleteBtn'); let armedUntil = 0, busy = false;
    const msg = t => { const m = $('accountMsg'); if (m) m.textContent = t || ''; };
    if (del) del.onclick = async () => {
      if (busy || !NT.auth || !NT.auth.currentUser) return;
      if (Date.now() > armedUntil) {
        armedUntil = Date.now() + 6000;
        del.textContent = 'TAP AGAIN TO DELETE FOREVER';
        msg('This permanently deletes your save, username and sign-in. It cannot be undone.');
        setTimeout(() => { if (!busy && Date.now() >= armedUntil) { del.textContent = 'DELETE MY ACCOUNT & DATA'; msg(''); } }, 6100);
        return;
      }
      busy = true; del.disabled = true; msg('DELETING…');
      let dataRemoved = false;
      try { await deleteEverything(() => { dataRemoved = true; NT.noSave = true; }); location.reload(); }
      catch (e) {
        console.error('delete failed', e);
        busy = false; del.disabled = false; armedUntil = 0; del.textContent = 'DELETE MY ACCOUNT & DATA';
        // if the save is already gone, keep autosave off so the game cannot quietly recreate it
        NT.noSave = dataRemoved;
        msg(dataRemoved ? 'DATA DELETED · SIGN-IN REMOVAL FAILED · TAP DELETE AGAIN TO FINISH'
          : (e && (e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request') ? 'DELETION CANCELLED · NOTHING WAS REMOVED' : 'COULD NOT DELETE · NOTHING WAS REMOVED · TRY AGAIN'));
      }
    };
    async function deleteEverything(onDataRemoved) {
      const u = NT.auth.currentUser, ref = NT.db.collection('users').doc(u.uid);
      // Firebase only lets an account be removed shortly after sign-in. Ask for a fresh Google sign-in FIRST,
      // so cancelling the popup can never leave a player signed in with their save already deleted.
      // (This must run straight from the click, before any await, or browsers block the popup.)
      const last = Date.parse(u.metadata && u.metadata.lastSignInTime) || 0;
      if (Date.now() - last > 4 * 60 * 1000) await u.reauthenticateWithPopup(new firebase.auth.GoogleAuthProvider());
      const snap = await ref.get(), data = snap.exists ? (snap.data() || {}) : {};
      const key = (data.usernameLower || (data.username || '').toLowerCase());
      if (key) {
        const rr = NT.db.collection('users').doc('nt_username_' + key), rs = await rr.get();
        if (rs.exists && rs.data().ownerUid === u.uid) { await rr.delete(); if (onDataRemoved) onDataRemoved(); }
      }
      if (snap.exists) await ref.delete();
      if (onDataRemoved) onDataRemoved();
      await NT.auth.currentUser.delete();
      try { localStorage.removeItem('nt-consent'); } catch (e) { /* ignore */ }
    }
    refreshAccountButtons();
    if (NT.auth) NT.auth.onAuthStateChanged(refreshAccountButtons);
  }
})();
