/* Firebase setup (compat SDK, so the classic app.js script can use it).
   These web config values are public identifiers, not secrets. Your data is protected by firestore.rules. */
(function () {
  try {
    firebase.initializeApp({
      apiKey: "AIzaSyCDOWIhIK9v9ozY4wAcPCC5lAM5JuzkKHs",
      authDomain: "kitacat-neontide.firebaseapp.com",
      projectId: "kitacat-neontide",
      storageBucket: "kitacat-neontide.firebasestorage.app",
      messagingSenderId: "937075503530",
      appId: "1:937075503530:web:b9f3a47ab731bafb4c3bd3",
      measurementId: "G-E3GSBJYPPC"
    });
    window.NT = {
      auth: firebase.auth(),
      db: firebase.firestore(),
      analyticsOn: false,
      // Analytics only starts after the player accepts the consent banner (see release.js).
      enableAnalytics() {
        if (window.NT.analyticsOn) return;
        try { window['ga-disable-G-E3GSBJYPPC'] = false; firebase.analytics().setAnalyticsCollectionEnabled(true); window.NT.analyticsOn = true; } catch (e) { /* blocked by an ad blocker or file:// */ }
      },
      // Called when the player declines or withdraws consent.
      disableAnalytics() {
        try { window['ga-disable-G-E3GSBJYPPC'] = true; if (window.NT.analyticsOn) firebase.analytics().setAnalyticsCollectionEnabled(false); } catch (e) { /* ignore */ }
        window.NT.analyticsOn = false;
      },
      logEvent(name, params) {
        try { if (window.NT.analyticsOn) firebase.analytics().logEvent(name, params || {}); } catch (e) { /* ignore */ }
      }
    };
  } catch (e) {
    // The Firebase scripts did not load (offline, blocked by a firewall or extension).
    console.error('Firebase failed to start', e);
    window.NT = null;
  }
})();
