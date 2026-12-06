/* NEON TIDE launch switch.
   Before config.js -> launchAt the site shows the countdown and loads NOTHING from the game (no three.js, no Firebase,
   no analytics). When the countdown reaches zero the countdown fades out and the game loads on the same page.
   Visitors who arrive after launch go straight to the game.
   Add ?preview to the address to skip the countdown and test the game early. This is a visual gate, not security:
   the game files are public on GitHub Pages, so anyone who knows the file names can open them. */
(function () {
  'use strict';
  var cfg = window.NT_CONFIG || {};
  var html = document.documentElement;
  var launchAt = Date.parse(cfg.launchAt || '');
  var preview = /[?&]preview(=|&|$)/.test(location.search);
  var live = preview || isNaN(launchAt) || Date.now() >= launchAt;
  var gameTitle = document.title;
  var v = '?v=' + (cfg.version || '1');

  if (!live) {
    html.classList.add('prelaunch');   // set before first paint so the game screens never flash
    document.title = 'NeonTide \u2014 Coming ' + (cfg.launchLabel || '');
  }

  var GAME_SCRIPTS = [
    'vendor/three.r128.min.js' + v,
    'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
    'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js',
    'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js',
    'https://www.gstatic.com/firebasejs/10.12.2/firebase-analytics-compat.js',
    'firebase-init.js' + v,
    'release.js' + v,
    'app.js' + v
  ];

  var gameLoading = false;
  function loadGame() {
    if (gameLoading) return; gameLoading = true;
    GAME_SCRIPTS.forEach(function (src) {
      var s = document.createElement('script');
      s.src = src; s.async = false;            // async=false keeps execution in this exact order
      s.onerror = function () { loadFailed(src); };
      document.body.appendChild(s);
    });
  }
  function loadFailed(src) {
    var box = document.getElementById('fatal'); if (!box) return;
    box.querySelector('h2').textContent = 'COULD NOT LOAD THE GAME';
    box.querySelector('p').textContent = 'A game file failed to load (' + src.split('/').pop().split('?')[0] + '). Check your connection, turn off blockers for this site and reload.';
    box.classList.remove('hidden');
  }

  function ready(fn) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn); else fn(); }

  ready(function () {
    var overlay = document.getElementById('countdown');
    if (live) { if (overlay) overlay.remove(); loadGame(); return; }

    var $ = function (id) { return document.getElementById(id); };
    $('cdDate').textContent = cfg.launchLabel || '';
    $('cdFootDate').textContent = cfg.launchLabel || '';
    var els = { d: $('cd-days'), h: $('cd-hours'), m: $('cd-minutes'), s: $('cd-seconds') };
    var last = '';
    function pad(n) { return String(n).padStart(2, '0'); }

    // ---- ocean waves (same animation as the original countdown page) ----
    var canvas = $('cdWaves'), ctx = canvas.getContext('2d'), w = 0, h = 0, phase = 0, waveRaf = 0, waving = true;
    var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    function resize() { w = canvas.width = innerWidth; h = canvas.height = innerHeight; if (still) drawWaves(); }
    addEventListener('resize', resize); resize();
    function drawWaves() {
      ctx.fillStyle = '#030612'; ctx.fillRect(0, 0, w, h);
      var g = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, Math.max(w, h) * 0.55);
      g.addColorStop(0, 'rgba(0, 243, 255, 0.08)'); g.addColorStop(0.5, 'rgba(255, 0, 127, 0.04)'); g.addColorStop(1, 'rgba(3, 6, 18, 0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      var waves = [
        { amp: 22, freq: 0.0035, speed: 1.0, offset: h * 0.52, color: 'rgba(0, 243, 255, 0.25)' },
        { amp: 28, freq: 0.0025, speed: -0.7, offset: h * 0.56, color: 'rgba(255, 0, 127, 0.22)' },
        { amp: 16, freq: 0.0045, speed: 1.3, offset: h * 0.60, color: 'rgba(0, 243, 255, 0.14)' }
      ];
      waves.forEach(function (wv, i) {
        ctx.beginPath(); ctx.strokeStyle = wv.color; ctx.lineWidth = 1.5;
        for (var x = 0; x <= w; x += 10) {
          var y = wv.offset + Math.sin(x * wv.freq + phase * wv.speed + i) * wv.amp;
          if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      });
    }
    function animate() { if (!waving) return; phase += 0.015; drawWaves(); waveRaf = requestAnimationFrame(animate); }
    if (still) drawWaves(); else animate();

    // ---- countdown ----
    var switched = false;
    function tick() {
      var diff = Math.max(0, launchAt - Date.now());
      var key = Math.floor(diff / 1000);
      if (String(key) !== last) {
        last = String(key);
        els.d.textContent = pad(Math.floor(diff / 864e5));
        els.h.textContent = pad(Math.floor(diff / 36e5) % 24);
        els.m.textContent = pad(Math.floor(diff / 6e4) % 60);
        els.s.textContent = pad(Math.floor(diff / 1000) % 60);
      }
      if (diff <= 0 && !switched) { switched = true; clearInterval(timer); goLive(); }
    }
    var timer = setInterval(tick, 250); tick();

    function goLive() {
      $('cdSub').textContent = 'NeonTide is live';
      setTimeout(function () {
        html.classList.remove('prelaunch'); html.classList.add('launching');   // game screens appear under the fading countdown
        document.title = gameTitle;
        loadGame();
        setTimeout(function () {
          html.classList.remove('launching'); waving = false; cancelAnimationFrame(waveRaf);
          removeEventListener('resize', resize); overlay.remove();
        }, 1100);
      }, 1400);
    }
  });
})();
