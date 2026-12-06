/* NEON TIDE: an open-city action game set on the rainy island of Kairo Atoll */
(() => {
'use strict';
const $ = id => document.getElementById(id);
if (!window.THREE) { if (window.NT && NT.fatal) NT.fatal('COULD NOT LOAD THE 3D ENGINE', 'Check your internet connection and reload the page.'); return; }
if (!window.NT || !window.NT.auth || !window.NT.db) { if (window.NT && NT.fatal) NT.fatal('COULD NOT REACH THE LOGIN SERVICE', 'Neon Tide could not connect to Google/Firebase. Check your connection, disable blockers for this site, and reload.'); return; }

// ---------- helpers ----------
const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

// ---------- world layout ----------
const ROADS = [-320, -240, -160, -80, 0, 80, 160, 240, 320];
const ISLAND = 390, HALF_ROAD = 8, BEACH = 329; // sand runs from BEACH out to the shoreline at ISLAND
const CANALS_X = [-120, 120], CANALS_Z = [-120], CANAL = 12;
const nearRoad = v => ROADS.some(r => Math.abs(v - r) < HALF_ROAD);
function inWater(x, z) {
  if (x > 900) return false; // jail and prison grounds
  if (Math.abs(x) > ISLAND || Math.abs(z) > ISLAND) return true;
  if (CANALS_X.some(c => Math.abs(x - c) < CANAL) && !nearRoad(z)) return true;
  return CANALS_Z.some(c => Math.abs(z - c) < CANAL) && !nearRoad(x);
}

// ---------- renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.setSize(innerWidth, innerHeight);
$('game').appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1230);
scene.fog = new THREE.FogExp2(0x2a1f55, 0.0042);
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.3, 900);
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
const hemi = new THREE.HemisphereLight(0x8fa8ff, 0x35204a, 0.95);
scene.add(hemi);
const inLight = new THREE.PointLight(0xffc890, 0, 34, 1.6); // warm light that follows you indoors
scene.add(inLight);
const moon = new THREE.DirectionalLight(0xbcd4ff, 0.9);
moon.position.set(40, 80, 25);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
Object.assign(moon.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 220 });
moon.shadow.bias = -0.0004; moon.shadow.normalBias = 0.03; moon.shadow.radius = 3;
scene.add(moon, moon.target);
const rim = new THREE.DirectionalLight(0xff4fa3, 0.45);
rim.position.set(-60, 30, -80);
scene.add(rim);

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const matCache = {};
const lit = color => matCache['l' + color] || (matCache['l' + color] = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.05 }));
const glow = color => matCache['g' + color] || (matCache['g' + color] = new THREE.MeshBasicMaterial({ color }));
function box(w, h, d, mat, x, y, z, parent = scene) {
  const m = new THREE.Mesh(boxGeo, mat);
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  if (mat.isMeshStandardMaterial || mat.isMeshLambertMaterial) { m.receiveShadow = true; m.castShadow = h > 0.5; }
  parent.add(m);
  return m;
}
// unit box with rounded edges, used for people and car trim so they look less blocky
const softGeo = (() => {
  const g = new THREE.BoxGeometry(1, 1, 1, 6, 6, 6), pos = g.attributes.position, nor = g.attributes.normal;
  const R = 0.22, inner = 0.5 - R, hold = v => Math.max(-inner, Math.min(inner, v));
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), cx = hold(x), cy = hold(y), cz = hold(z);
    const n = Math.hypot(x - cx, y - cy, z - cz) || 1, nx = (x - cx) / n, ny = (y - cy) / n, nz = (z - cz) / n;
    pos.setXYZ(i, cx + nx * R, cy + ny * R, cz + nz * R); nor.setXYZ(i, nx, ny, nz);
  }
  return g;
})();
function soft(w, h, d, mat, x, y, z, parent = scene) {
  const m = box(w, h, d, mat, x, y, z, parent);
  if (Math.min(w, h, d) > 0.1) m.geometry = softGeo;
  return m;
}
// soft dark patch that grounds people and cars
let blobMat = null;
function contactShadow(w, d, parent) {
  blobMat = blobMat || new THREE.MeshBasicMaterial({ map: radial, color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false });
  const m = new THREE.Mesh(flatGeo, blobMat); m.rotation.x = -Math.PI / 2; m.position.set(0, 0.11, 0); m.scale.set(w, d, 1); parent.add(m);
}
function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'));
  return new THREE.CanvasTexture(c);
}
function createWeaponProp(kind) {
  const root = new THREE.Group();
  const body = lit(0x252b43), edge = lit(0x56627c), dark = lit(0x111827);
  const cyan = glow(0x25e6ff), accent = glow(kind === 'smg' ? 0xff9b42 : 0xffc83d);
  const part = (w, h, d, mat, x, y, z) => box(w, h, d, mat, x, y, z, root);
  if (kind === 'smg') {
    part(0.23, 0.17, 0.65, body, 0, 0, 0.05);
    part(0.25, 0.12, 0.3, edge, 0, 0.07, -0.02);
    part(0.1, 0.09, 0.48, dark, 0, -0.02, 0.43);
    part(0.11, 0.23, 0.16, dark, 0, -0.18, 0.07);
    part(0.12, 0.17, 0.24, edge, 0, -0.15, 0.24);
    part(0.28, 0.12, 0.25, dark, 0, 0.02, -0.42);
    part(0.2, 0.07, 0.11, edge, 0, 0.13, -0.12);
    part(0.13, 0.045, 0.32, cyan, 0, 0.105, 0.04);
    part(0.25, 0.05, 0.08, accent, 0, 0.12, 0.25);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.28, 8), edge);
    barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0, 0.52); root.add(barrel);
  } else {
    part(0.2, 0.16, 0.42, body, 0, 0, 0.02);
    part(0.22, 0.07, 0.27, edge, 0, 0.08, -0.02);
    part(0.12, 0.25, 0.15, dark, 0, -0.16, 0.08);
    part(0.11, 0.045, 0.23, cyan, 0, 0.095, 0.05);
    part(0.08, 0.07, 0.1, accent, 0, 0.1, -0.12);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.25, 8), edge);
    barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.015, 0.33); root.add(barrel);
    const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.07, 8), dark);
    muzzle.rotation.x = Math.PI / 2; muzzle.position.set(0, 0.015, 0.47); root.add(muzzle);
  }
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return root;
}

// ---------- high quality graphics: bloom, colour grade and vignette ----------
const QUAD_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const BRIGHT_FRAG = `uniform sampler2D map; varying vec2 vUv;
void main() { vec3 c = texture2D(map, vUv).rgb; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(0.85, 1.2, l), 1.0); }`;
const BLUR_FRAG = `uniform sampler2D map; uniform vec2 dir; varying vec2 vUv;
void main() {
  vec3 c = texture2D(map, vUv).rgb * 0.227;
  c += (texture2D(map, vUv + dir * 1.385).rgb + texture2D(map, vUv - dir * 1.385).rgb) * 0.316;
  c += (texture2D(map, vUv + dir * 3.231).rgb + texture2D(map, vUv - dir * 3.231).rgb) * 0.070;
  gl_FragColor = vec4(c, 1.0);
}`;
const FINAL_FRAG = `uniform sampler2D map; uniform sampler2D near; uniform sampler2D far; varying vec2 vUv;
void main() {
  vec3 c = texture2D(map, vUv).rgb + texture2D(near, vUv).rgb * 0.25 + texture2D(far, vUv).rgb * 0.3;
  float grey = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(grey), c, 0.95);
  vec2 q = vUv - 0.5;
  c *= 1.0 - dot(q, q) * 0.4;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;
const gfx = (() => {
  let saved = null;
  try { saved = localStorage.getItem('nt-graphics'); } catch (e) { /* storage blocked */ }
  let high = saved === 'high', chosen = true, targets = null, slow = 0;
  const quadScene = new THREE.Scene(), quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false; quadScene.add(quad);
  const shader = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
  const bright = shader(BRIGHT_FRAG, { map: { value: null } });
  const blur = shader(BLUR_FRAG, { map: { value: null }, dir: { value: new THREE.Vector2() } });
  const final = shader(FINAL_FRAG, { map: { value: null }, near: { value: null }, far: { value: null } });
  function build() {
    if (targets) Object.values(targets).forEach(t => t.dispose());
    const size = renderer.getDrawingBufferSize(new THREE.Vector2()), w = Math.max(8, Math.floor(size.x)), h = Math.max(8, Math.floor(size.y));
    const make = (div, Type = THREE.WebGLRenderTarget) => new Type(Math.max(2, w / div | 0), Math.max(2, h / div | 0), { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    targets = { full: make(1, renderer.capabilities.isWebGL2 ? THREE.WebGLMultisampleRenderTarget : THREE.WebGLRenderTarget), a: make(4), b: make(4), c: make(8), d: make(8) };
  }
  const pass = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); renderer.render(quadScene, quadCam); };
  const blurInto = (from, temp, out) => {
    blur.uniforms.map.value = from.texture; blur.uniforms.dir.value.set(1 / temp.width, 0); pass(blur, temp);
    blur.uniforms.map.value = temp.texture; blur.uniforms.dir.value.set(0, 1 / out.height); pass(blur, out);
  };
  function apply() {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, high ? 1.25 : 1));
    renderer.setSize(innerWidth, innerHeight);
    targets && Object.values(targets).forEach(t => t.dispose()); targets = null;
      }
  return {
    apply,
    isHigh: () => high,
    resize() { targets && Object.values(targets).forEach(t => t.dispose()); targets = null; },
    toggle() {
      high = !high; chosen = true; apply();
      try { localStorage.setItem('nt-graphics', high ? 'high' : 'low'); } catch (e) { /* storage blocked */ }
      toast('GRAPHICS: ' + (high ? 'HIGH' : 'LOW'));
    },
    // drop to low automatically on slow machines, unless the player picked a setting
    watch(seconds) {
      if (!high || chosen) return;
      slow = seconds > 1 / 28 ? slow + seconds : Math.max(0, slow - seconds);
      if (slow > 6 && seconds < 0.5) { high = false; apply(); toast('GRAPHICS SET TO LOW FOR SMOOTHER PLAY · G TO CHANGE'); }
    },
    render() {
      if (!high) { renderer.setRenderTarget(null); return renderer.render(scene, camera); }
      try {
        if (!targets) build();
        const t = targets;
        renderer.setRenderTarget(t.full); renderer.render(scene, camera);
        bright.uniforms.map.value = t.full.texture; pass(bright, t.a);
        blurInto(t.a, t.b, t.a);
        blurInto(t.a, t.d, t.c);
        final.uniforms.map.value = t.full.texture; final.uniforms.near.value = t.a.texture; final.uniforms.far.value = t.c.texture; pass(final, null);
      } catch (e) { console.error('high graphics failed', e); high = false; renderer.setRenderTarget(null); renderer.render(scene, camera); }
    }
  };
})();
addEventListener('resize', () => gfx.resize());

// ---------- sky, reflections and glows ----------
const skyTex = canvasTexture(1024, 512, g => {
  const grad = g.createLinearGradient(0, 0, 0, 512);
  [[0, '#03051a'], [0.3, '#151850'], [0.43, '#5b2a7a'], [0.5, '#ff5f9e'], [0.56, '#2a1f55'], [1, '#0a0c20']].forEach(([p, c]) => grad.addColorStop(p, c));
  g.fillStyle = grad; g.fillRect(0, 0, 1024, 512);
  for (let i = 0; i < 500; i++) { g.fillStyle = 'rgba(255,255,255,' + rand(0.2, 0.9) + ')'; g.fillRect(rand(0, 1024), rand(0, 170), 1.3, 1.3); }
  for (let i = 0; i < 70; i++) {
    const x = rand(0, 1024), y = rand(150, 245), w = rand(40, 150);
    const c = g.createRadialGradient(x, y, 0, x, y, w);
    c.addColorStop(0, 'rgba(120,80,180,0.22)'); c.addColorStop(1, 'rgba(120,80,180,0)');
    g.fillStyle = c; g.fillRect(x - w, y - w, w * 2, w * 2);
  }
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(700, 32, 20), new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false }));
sky.renderOrder = -1;
scene.add(sky);
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
envScene.add(sky.clone());
[[0xff2e93, 300, 60, 0], [0x25e6ff, -300, 90, 100], [0xffc83d, 0, 40, -300]].forEach(([c, x, y, z]) => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(45, 12, 8), new THREE.MeshBasicMaterial({ color: c }));
  m.position.set(x, y, z); envScene.add(m);
});
scene.environment = pmrem.fromScene(envScene, 0.02, 1, 1000).texture;

const radial = canvasTexture(128, 128, g => {
  const c = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  c.addColorStop(0, 'rgba(255,255,255,1)'); c.addColorStop(0.35, 'rgba(255,255,255,0.35)'); c.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = c; g.fillRect(0, 0, 128, 128);
});
const glowCache = {};
const additive = (Type, color, opacity) => new Type({ map: radial, color, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
function halo(color, size, x, y, z, parent = scene, opacity = 0.7) {
  const k = 's' + color + '_' + opacity;
  const s = new THREE.Sprite(glowCache[k] || (glowCache[k] = additive(THREE.SpriteMaterial, color, opacity)));
  s.position.set(x, y, z); s.scale.set(size, size, 1); parent.add(s); return s;
}
const flatGeo = new THREE.PlaneGeometry(1, 1);
function pool(color, w, d, x, y, z, parent = scene, opacity = 0.45) {
  const k = 'p' + color + '_' + opacity;
  const m = new THREE.Mesh(flatGeo, glowCache[k] || (glowCache[k] = additive(THREE.MeshBasicMaterial, color, opacity)));
  m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.scale.set(w, d, 1); parent.add(m); return m;
}

// Temporary Street Signal beacon. Its light and glow fade out after a short time.
const SIGNAL_BEACON_DURATION = 10;
let activeSignalBeacon = null;
function clearSignalBeacon() {
  if (!activeSignalBeacon) return;
  scene.remove(activeSignalBeacon.group);
  activeSignalBeacon.spriteMaterial.dispose();
  activeSignalBeacon.beamGeometry.dispose();
  activeSignalBeacon.beamMaterial.dispose();
  activeSignalBeacon.ringGeometry.dispose();
  activeSignalBeacon.ringMaterial.dispose();
  activeSignalBeacon = null;
}
function startSignalBeacon(x, z) {
  clearSignalBeacon();
  const group = new THREE.Group();
  const spriteMaterial = new THREE.SpriteMaterial({
    map: radial, color: 0xffd34d, opacity: 0.88, transparent: true,
    depthWrite: false, blending: THREE.AdditiveBlending
  });
  const sprite = new THREE.Sprite(spriteMaterial);
  sprite.position.y = 6.4; sprite.scale.set(10, 10, 1);

  const beamGeometry = new THREE.CylinderGeometry(0.16, 0.62, 7.5, 12, 1, true);
  const beamMaterial = new THREE.MeshBasicMaterial({
    color: 0xffd34d, transparent: true, opacity: 0.22,
    side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending
  });
  const beam = new THREE.Mesh(beamGeometry, beamMaterial);
  beam.position.y = 3.75;

  const ringGeometry = new THREE.TorusGeometry(1.7, 0.07, 8, 32);
  const ringMaterial = new THREE.MeshBasicMaterial({
    color: 0xffd34d, transparent: true, opacity: 0.68,
    depthWrite: false, blending: THREE.AdditiveBlending
  });
  const ring = new THREE.Mesh(ringGeometry, ringMaterial);
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.14;

  const light = new THREE.PointLight(0xffd34d, 6, 36, 2);
  light.position.y = 3.5;
  group.add(sprite, beam, ring, light);
  group.position.set(x, 0, z);
  scene.add(group);
  activeSignalBeacon = { group, sprite, spriteMaterial, beamGeometry, beamMaterial, ring, ringGeometry, ringMaterial, light, age: 0 };
}
function updateSignalBeacon(dt) {
  if (!activeSignalBeacon) return;
  const beacon = activeSignalBeacon;
  beacon.age += dt;
  const remaining = Math.max(0, 1 - beacon.age / SIGNAL_BEACON_DURATION);
  if (remaining <= 0) { clearSignalBeacon(); return; }
  const pulse = 0.96 + Math.sin(beacon.age * 5) * 0.04;
  beacon.sprite.scale.set(10 * pulse, 10 * pulse, 1);
  beacon.spriteMaterial.opacity = 0.88 * remaining;
  beacon.beamMaterial.opacity = 0.22 * remaining;
  beacon.ringMaterial.opacity = 0.68 * remaining;
  beacon.ring.rotation.z += dt * 0.85;
  beacon.light.intensity = 6 * remaining * remaining;
}
const moonDisc = new THREE.Group();
const disc = new THREE.Mesh(new THREE.SphereGeometry(18, 24, 16), new THREE.MeshBasicMaterial({ color: 0xeaf2ff, fog: false }));
const aura = new THREE.Sprite(additive(THREE.SpriteMaterial, 0x8fb4ff, 0.8));
aura.material.fog = false; aura.scale.set(130, 130, 1);
moonDisc.add(disc, aura); scene.add(moonDisc);

// ---------- city ----------
const buildings = [];
const rooftops = [];
const NEON = [0xff2e93, 0x25e6ff, 0xffc83d, 0x8d5bff, 0x4dff9a];
const facades = ['#7fe9ff', '#ffd27a', '#ff8ac4'].map((col, facadeIndex) => canvasTexture(512, 1024, g => {
  g.scale(4, 4);
  g.fillStyle = '#18213d'; g.fillRect(0, 0, 128, 256);
  for (let y = 8; y < 250; y += 18) for (let x = 8; x < 120; x += 20) {
    const windowLit = ((x * 3 + y * 5 + facadeIndex * 7) % 13) < 5;
    g.fillStyle = windowLit ? col : '#0b1126';
    g.fillRect(x, y, 12, 10);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x + 5.5, y, 1, 10); g.fillRect(x, y + 6, 12, 4);
    // glass reflection, frame and sill
    const sheen = g.createLinearGradient(x, y, x + 12, y + 10);
    sheen.addColorStop(0, 'rgba(255,255,255,0.28)'); sheen.addColorStop(0.45, 'rgba(255,255,255,0.03)'); sheen.addColorStop(1, 'rgba(0,0,0,0.2)');
    g.fillStyle = sheen; g.fillRect(x, y, 12, 10);
    g.strokeStyle = '#3a4878'; g.lineWidth = 0.6; g.strokeRect(x, y, 12, 10);
    g.fillStyle = '#4a588a'; g.fillRect(x - 0.8, y + 10.2, 13.6, 1);
  }
  g.fillStyle = '#2b365c';
  for (let y = 4; y < 256; y += 18) g.fillRect(0, y, 128, 1.5);
}));
facades.forEach(t => { t.anisotropy = 8; });
const facadeMats = facades.map(t => new THREE.MeshLambertMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.4 }));
const signMats = [['NOODLES', '#ff2e93'], ['ARCADE', '#25e6ff'], ['KOI BANK', '#ffc83d'], ['NIGHT MART', '#4dff9a'], ['HOTEL LUMEN', '#b18cff'],
  ["TIM'S COMPUTERS", '#27e1ff'], ['AUTO GARAGE', '#ffb84d'], ['GADGET LAB', '#8d5bff'], ['HARBOR OUTFITTERS', '#4dff9a']]
  .map(([text, col]) => new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, map: canvasTexture(256, 64, g => {
    g.fillStyle = '#080b18'; g.fillRect(0, 0, 256, 64);
    g.strokeStyle = g.fillStyle = col; g.lineWidth = 4; g.strokeRect(4, 4, 248, 56);
    g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 128, 34, 230);
  }) }));
const signGeo = new THREE.PlaneGeometry(10, 2.5);

// split a range around any canal crossing it
function split(a, b, canals) {
  for (const c of canals) if (c > a && c < b) return [[a, c - CANAL - 2], [c + CANAL + 2, b]];
  return [[a, b]];
}
// Every city building has an enterable ground floor with a door at the front and the back.
const LOBBY = 14.5, DOOR = 5, WALL = 0.8;
const interiors = [], doors = [];
const doorGlass = new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.3, depthWrite: false });
const interiorMats = {};
const matte = color => interiorMats[color] || (interiorMats[color] = new THREE.MeshStandardMaterial({ color, emissive: new THREE.Color(color).multiplyScalar(0.28), roughness: 0.9, metalness: 0 }));
// Coordinate-based building seeds keep every building's height, business, colours and sign fixed.
function buildingSeed(x0, x1, z0, z1) {
  const text = [x0, x1, z0, z1].map(v => Math.round(v * 100)).join(':');
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
function buildingValue(seed, salt) {
  let value = (seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
  value ^= value >>> 16; value = Math.imul(value, 0x7feb352d);
  value ^= value >>> 15; value = Math.imul(value, 0x846ca68b);
  value ^= value >>> 16;
  return value >>> 0;
}
function buildingChoice(seed, salt, list) {
  return list[buildingValue(seed, salt) % list.length];
}
function buildingRoll(seed, salt) {
  return buildingValue(seed, salt) / 4294967296;
}
function addBuilding(x0, x1, z0, z1) {
  const seed = buildingSeed(x0, x1, z0, z1);
  const w = x1 - x0, d = z1 - z0, rawHeight = 12 + buildingRoll(seed, 0) * 40, x = (x0 + x1) / 2, z = (z0 + z1) / 2;
  const open = w >= 12 && d >= 12;
  const h = open ? Math.max(rawHeight, LOBBY + 1.5) : rawHeight;
  // Roof trim extends 0.2m beyond the building footprint; store the actual top of that slab.
  rooftops.push({ minX: x0 - 0.2, maxX: x1 + 0.2, minZ: z0 - 0.2, maxZ: z1 + 0.2, h, surfaceY: h + 0.175, x, z });
  const neon = buildingChoice(seed, 1, NEON), signMat = buildingChoice(seed, 2, signMats), kind = signMats.indexOf(signMat);
  const facade = buildingChoice(seed, 3, facadeMats);
  if (!open) {
    box(w, h, d, facade, x, h / 2, z);
    buildings.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, h });
  } else {
    box(w, h - LOBBY, d, facade, x, (h + LOBBY) / 2, z);
    buildings.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, minY: LOBBY, h }); // upper floors: stop bullets and the camera only
    buildings.push({ carOnly: true, minX: x0, maxX: x1, minZ: z0, maxZ: z1, h }); // cars still treat the whole block as solid
    const wall = (ww, dd, cx, cz) => {
      box(ww, LOBBY, dd, matte(0x39466e), cx, LOBBY / 2, cz);
      buildings.push({ minX: cx - ww / 2, maxX: cx + ww / 2, minZ: cz - dd / 2, maxZ: cz + dd / 2, h: LOBBY });
    };
    wall(WALL, d, x0 + WALL / 2, z); wall(WALL, d, x1 - WALL / 2, z);
    const side = (w - DOOR) / 2 - WALL;
    [[z0 + WALL / 2, -1], [z1 - WALL / 2, 1]].forEach(([wz, out]) => {
      wall(side, WALL, x0 + WALL + side / 2, wz); wall(side, WALL, x1 - WALL - side / 2, wz);
      box(DOOR, LOBBY - 3.6, WALL, matte(0x39466e), x, (LOBBY + 3.6) / 2, wz); // full-height lintel above the 3.6m sliding door
      [-DOOR / 2, DOOR / 2].forEach(o => box(0.18, 3.6, 0.18, glow(neon), x + o, 1.8, wz + out * 0.45));
      // sliding glass doors, an awning and a doormat
      const panels = [-1, 1].map(sd => { const p = new THREE.Mesh(boxGeo, doorGlass); p.scale.set(DOOR / 2 - 0.04, 3.5, 0.08); p.position.set(x + sd * DOOR / 4, 1.8, wz); scene.add(p); return p; });
      box(DOOR + 1.6, 0.22, 1.9, matte(0x1b2342), x, 4.0, wz + out * 1.0).castShadow = false;
      box(DOOR + 1.6, 0.1, 0.12, glow(neon), x, 3.88, wz + out * 1.95);
      box(DOOR - 0.6, 0.04, 1.6, matte(0x20263c), x, 0.05, wz + out * 1.2).castShadow = false;
      const entry = { door: true, seeThrough: true, off: false, minX: x - DOOR / 2, maxX: x + DOOR / 2, minZ: wz - 0.3, maxZ: wz + 0.3, h: LOBBY };
      buildings.push(entry);
      doors.push({ x, wz, out, kind, neon, panels, entry, open: 0, want: 0, x0: x0, x1: x1, z0: z0, z1: z1 });
      box(DOOR, 0.18, 0.18, glow(neon), x, 3.6, wz + out * 0.45);
    });
    const group = new THREE.Group(); scene.add(group);
    furnish(group, kind, x0 + WALL, x1 - WALL, z0 + WALL, z1 - WALL, neon);
    interiors.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, kind, group, neon });
  }
  box(w + 0.4, 0.35, d + 0.4, glow(neon), x, h, z);
  box(w * 0.7, 2, d * 0.7, lit(0x1b2342), x, h + 1.1, z);
  [z0, z1].forEach(e => box(w + 0.9, 0.18, 0.3, glow(neon), x, LOBBY, e));
  [x0, x1].forEach(e => box(0.3, 0.18, d + 0.9, glow(neon), e, LOBBY, z));
  if (h > 30) { box(0.2, 8, 0.2, lit(0x555f86), x, h + 6, z); halo(0xff2448, 3, x, h + 10, z); }
  if (buildingRoll(seed, 4) < 0.5) box(0.3, h - 4, 0.3, glow(buildingChoice(seed, 5, NEON)), x1 + 0.1, h / 2 + 2, z1 + 0.1);
  const sign = new THREE.Mesh(signGeo, signMat);
  const face = buildingRoll(seed, 6) < 0.5 ? -1 : 1;
  sign.position.set(x, 6.2 + buildingRoll(seed, 7) * 2.3, face > 0 ? z1 + 0.15 : z0 - 0.15);
  sign.scale.x = Math.min(1, (w - 1) / 10);
  sign.rotation.y = face > 0 ? 0 : Math.PI;
  scene.add(sign);
  const col = buildingChoice(seed, 8, NEON);
  pool(col, w + 8, 9, x, 0.09, face > 0 ? z1 + 3 : z0 - 3, scene, 0.35);
}
// Ground floor contents match the sign outside: noodles, arcade, bank, mart or hotel. The lane between the doors stays clear.
function furnish(group, kind, x0, x1, z0, z1, neon) {
  const w = x1 - x0, d = z1 - z0, x = (x0 + x1) / 2, z = (z0 + z1) / 2;
  const deco = (ww, ht, dd, mat, px, py, pz) => { box(ww, ht, dd, mat, px, py, pz, group).castShadow = false; };
  const block = (ww, ht, dd, color, px, pz) => {
    deco(ww, ht, dd, matte(color), px, ht / 2, pz);
    buildings.push({ minX: px - ww / 2, maxX: px + ww / 2, minZ: pz - dd / 2, maxZ: pz + dd / 2, h: ht });
  };
  deco(w, 0.06, d, matte([0x7a4a3a, 0x24204a, 0x8f8a7a, 0x8c97a0, 0x6a3550, 0x26374a, 0x303540, 0x282044, 0x24423b][kind]), x, 0.03, z);
  deco(w, 0.08, d, matte(0x2a3050), x, LOBBY - 0.05, z);
  for (let lz = z0 + 4; lz < z1 - 2; lz += 9) deco(2.4, 0.06, 0.7, glow(0xeef6ff), x, LOBBY - 0.12, lz);
  const room = (w - DOOR) / 2; // usable width on each side of the lane
  // shared dressing: rug down the lane, wall trim, potted plants by both doors and posters on the side walls
  deco(DOOR - 1, 0.03, d - 1, matte([0x8c2f28, 0x3b2a78, 0x1f5a46, 0x35607a, 0x7a2848, 0x1c4859, 0x4c3b2b, 0x352e65, 0x1d4e42][kind]), x, 0.08, z);
  [x0 + 0.06, x1 - 0.06].forEach((wx, i) => {
    deco(0.08, 0.25, d, glow(neon), wx, 6.65, z);
    for (let pz = z0 + 3; pz < z1 - 2; pz += 8) { deco(0.07, 1.3, 1.8, matte(0xe8e2d0), wx, 2.55, pz); deco(0.09, 0.8, 1.3, matte(NEON[(Math.round(Math.abs(pz)) + i) % NEON.length]), wx, 2.55, pz); }
  });
  [x0 + 0.7, x1 - 0.7].forEach(px => [z0 + 0.7, z1 - 0.7].forEach(pz => { deco(0.6, 0.6, 0.6, matte(0x8a5a3c), px, 0.3, pz); deco(0.9, 0.8, 0.9, matte(0x2f8f55), px, 1, pz); }));
  // hanging lights themed to the business
  for (let pz = z0 + 3; pz < z1 - 2; pz += 5) [-1, 1].forEach(s => {
    const px = x + s * (DOOR / 2 + 0.2);
    deco(0.05, 0.6, 0.05, matte(0x222222), px, 8.1, pz);
    deco(0.5, kind === 0 ? 0.65 : 0.2, 0.5, glow([0xff5a3c, 0xb06bff, 0xffd86b, 0xdff6ff, 0xffb0d0, 0x25dfff, 0xffb34d, 0x9a6bff, 0x4dff9a][kind]), px, 7.45, pz);
  });
  [-1, 1].forEach(s => {
    const mid = x + s * (DOOR / 2 + room / 2), edge = s < 0 ? x0 : x1, span = Math.max(1.2, room - 2.4);
    for (let pz = z0 + 4, i = 0; pz < z1 - 3; pz += 6, i++) {
      if (kind === 0) { // noodle bar
        if (s < 0) { if (!i) block(1.2, 1.15, d - 8, 0x9a5a34, x - DOOR / 2 - 1.6, z); deco(0.7, 0.75, 0.7, matte(0xc23b32), x - DOOR / 2 - 0.4, 0.4, pz); deco(0.8, 0.9, 1.6, matte(0xb9c2cc), edge + 0.5, 0.45, pz); }
        else { block(1.5, 0.9, 1.5, 0xc9a06a, mid, pz); [-1.2, 1.2].forEach(o => deco(0.6, 0.6, 0.6, matte(0x4a2f28), mid, 0.3, pz + o)); }
      } else if (kind === 1) { // arcade cabinets
        block(1.2, 2.2, 1.5, 0x2b1f66, edge - s * 0.9, pz);
        deco(0.08, 0.8, 1.1, glow(NEON[(i + (s > 0 ? 2 : 0)) % NEON.length]), edge - s * 1.54, 1.55, pz);
      } else if (kind === 2) { // bank counter, vault, benches and the hacker terminal
        if (s < 0) {
          if (!i) {
            block(1.2, 1.25, d - 8, 0x6b5430, x - DOOR / 2 - 1.8, z);
            deco(0.2, 2.8, 2.8, matte(0xaab2bc), edge + 0.15, 1.6, z);
            deco(0.2, 0.7, 0.7, glow(0xffc83d), edge + 0.3, 1.6, z);
            deco(1.0, 0.78, 0.18, matte(0x0d1525), x - DOOR / 2 - 1.15, 1.95, z + 0.1);
            deco(0.82, 0.52, 0.06, glow(0x25e6ff), x - DOOR / 2 - 1.15, 2.0, z + 0.22);
            deco(0.9, 0.12, 0.65, matte(0x111827), x - DOOR / 2 - 1.15, 1.45, z + 0.1);
          }
        } else block(1, 0.55, 2.6, 0x4b5a78, edge - 0.9, pz);
      } else if (kind === 3) { // shop shelves
        block(span, 1.8, 0.8, 0x98a2ae, mid, pz);
        for (let k = -span / 2 + 0.4; k < span / 2; k += 0.8) deco(0.5, 0.45, 0.9, matte(NEON[Math.abs(Math.round(k * 3 + i)) % NEON.length]), mid + k, 2.02, pz);
      } else if (kind === 4) { // hotel: reception on one side, beds on the other
        if (s < 0) { if (!i) { block(1.2, 1.2, 4, 0x7a4b63, x - DOOR / 2 - 1.6, z); deco(0.15, 1.2, 3, glow(neon), edge + 0.1, 2.4, z); } }
        else { const bw = Math.min(3, room - 0.8); block(bw, 0.6, 2, 0x5a4a6a, edge - s * (bw / 2 + 0.2), pz); deco(bw - 0.2, 0.2, 1.8, matte(0xe8e4f2), edge - s * (bw / 2 + 0.2), 0.7, pz); deco(0.7, 0.25, 1.3, matte(0xffffff), edge - s * 0.7, 0.9, pz); }
      } else if (kind === 5) { // computer store: workstations, MergoTron and package opener
        block(span, 1.05, 2.2, 0x22334b, mid, pz);
        deco(2.4, 1.15, 0.12, glow(0x25e6ff), mid, 2.05, pz - 0.8);
        deco(0.9, 0.12, 0.7, matte(0x0d1525), mid, 1.35, pz - 0.8);
        for (let k = -1; k <= 1; k++) deco(0.65, 0.45, 0.65, matte(0x7a88a5), mid + k * 1.2, 0.78, pz + 0.9);
        if (!i && s < 0) {
          block(2.6, 1.1, 2.4, 0x182b42, mid - 1.7, pz + 2.2);
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.15, 10, 28), glow(0x25e6ff));
          ring.position.set(mid - 1.7, 2.2, pz + 2.1); ring.rotation.x = Math.PI / 2; group.add(ring);
          const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.46, 1), glow(0xb06bff));
          core.position.set(mid - 1.7, 2.2, pz + 2.1); group.add(core);
          block(1.8, 0.95, 1.55, 0x283950, mid + 2.0, pz + 2.2);
          deco(1.2, 0.14, 0.08, glow(0xffd34d), mid + 2.0, 1.25, pz + 1.36);
          deco(0.75, 0.45, 0.12, glow(0x25e6ff), mid + 2.0, 1.65, pz + 1.36);
        }
      } else if (kind === 6) { // auto garage: tire stacks and service lifts
        block(span, 0.6, 3.4, 0x303b4c, mid, pz);
        for (let k = -1; k <= 1; k++) {
          const tire = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.18, 8, 16), lit(0x121722));
          tire.rotation.x = Math.PI / 2; tire.position.set(mid + k * 1.25, 0.85, pz); group.add(tire);
        }
        deco(0.18, 2.4, 0.18, glow(0xffb34d), mid - span / 2 + 0.3, 1.2, pz + 1.2);
      } else if (kind === 7) { // gadget lab: illuminated display pods
        block(span, 1.2, 1.6, 0x30274d, mid, pz);
        deco(0.9, 1.5, 0.9, glow(0x9a6bff), mid - 1.2, 1.9, pz);
        deco(0.9, 1.5, 0.9, glow(0x25e6ff), mid + 1.2, 1.9, pz);
      } else { // outfitters: shelves, clothing rails and display stands
        block(span, 1.6, 0.8, 0x254638, mid, pz);
        deco(span, 0.08, 0.08, glow(0x4dff9a), mid, 2.1, pz - 0.7);
        for (let k = -1; k <= 1; k++) deco(0.45, 1.2, 0.18, matte([0x25c6ff, 0xff4f93, 0xffc83d][k + 1]), mid + k * 0.9, 1.7, pz);
      }
    }
  });
}
function addMarket(x0, x1, z0, z1) {
  for (let x = x0 + 6; x < x1 - 4; x += 12) for (let z = z0 + 6; z < z1 - 4; z += 14) {
    box(4, 1.2, 2.5, lit(0x4b3252), x, 0.6, z);
    const c = pick(NEON);
    box(5.5, 0.3, 4, glow(c), x, 3.6, z);
    pool(c, 12, 11, x, 0.08, z, scene, 0.4);
    halo(0xffb35c, 2.4, x, 3, z);
    box(0.2, 3.5, 0.2, lit(0x222a44), x - 2.4, 1.75, z - 1.6);
    box(0.2, 3.5, 0.2, lit(0x222a44), x + 2.4, 1.75, z + 1.6);
  }
}
let water, rain;
function ripple_scroll(now) { const t = water.material.bumpMap; t.offset.x = now * 0.000015; t.offset.y = now * 0.000009; }
// Sandy beach all around the coast, with the canals cutting through it.
function buildBeach() {
  const grain = canvasTexture(256, 256, g => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) { g.fillStyle = pick(['rgba(150,110,60,0.35)', 'rgba(255,250,225,0.8)', 'rgba(110,80,50,0.2)']); g.fillRect(rand(0, 256), rand(0, 256), rand(1, 3), rand(1, 3)); }
  });
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping; grain.repeat.set(2, 2);
  const matte = (color, emissive, map) => new THREE.MeshStandardMaterial({ color, emissive, roughness: 1, metalness: 0, ...(map ? { map } : {}) });
  const sand = matte(0xe3c58d, 0x352a16, grain), wet = matte(0xa98c60, 0x201a0e, grain), foam = glow(0xdff6ff);
  // a flat piece of ground between two corners, cut into tiles so the grain does not stretch
  const slab = (x0, x1, z0, z1, mat, top, depth) => {
    const nx = Math.ceil((x1 - x0) / 31), nz = Math.ceil((z1 - z0) / 31), w = (x1 - x0) / nx, d = (z1 - z0) / nz;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) box(w, depth, d, mat, x0 + w * (i + 0.5), top - depth / 2, z0 + d * (j + 0.5)).castShadow = false;
  };
  const spans = (canals, edge) => { const out = []; let a = -edge; canals.slice().sort((p, q) => p - q).forEach(c => { out.push([a, c - CANAL]); a = c + CANAL; }); out.push([a, edge]); return out; };
  const WET = ISLAND - 7;
  [-1, 1].forEach(side => {
    const band = (from, to) => side > 0 ? [from, to] : [-to, -from];
    [[BEACH, 360, sand, 0.01, 0.08], [360, WET, sand, 0.01, 6], [WET, ISLAND, wet, 0.0, 6]].forEach(([from, to, mat, top, depth]) => {
      const [a, b] = band(from, to);
      // east and west shores (full length, including corners), then north and south between them
      spans(CANALS_Z, Math.min(to, ISLAND)).forEach(([c, d]) => slab(a, b, c, d, mat, top, depth));
      spans(CANALS_X, from).forEach(([c, d]) => slab(c, d, a, b, mat, top, depth));
    });
    spans(CANALS_Z, ISLAND).forEach(([c, d]) => box(0.7, 0.06, d - c, foam, side * (ISLAND - 0.3), 0.03, (c + d) / 2));
    spans(CANALS_X, ISLAND).forEach(([c, d]) => box(d - c, 0.06, 0.7, foam, (c + d) / 2, 0.03, side * (ISLAND - 0.3)));
  });
  // beach life along all four shores: palms, parasols with towels, rocks and lifeguard huts
  const trunk = matte(0x8a6240, 0x1a1008), frond = matte(0x2f9e62, 0x0c2a18), rock = matte(0x7d776e, 0x151412);
  const cloth = [0xff4f81, 0x25c6ff, 0xffc83d, 0x8d5bff, 0xff7a3d];
  const onShore = [(t, o) => [o, t], (t, o) => [-o, t], (t, o) => [t, o], (t, o) => [t, -o]];
  onShore.forEach(place => {
    for (let t = -366, i = 0; t <= 366; t += 14, i++) {
      if (CANALS_X.some(c => Math.abs(t - c) < CANAL + 5)) continue;
      const isLifeguardHut = i % 12 === 6;
      const [x, z] = isLifeguardHut ? place(t, 350) : place(t + rand(-2, 2), rand(342, 372));
      if (inWater(x, z)) continue;
      if (isLifeguardHut) { // lifeguard hut on stilts
        [-1.3, 1.3].forEach(dx => [-1.3, 1.3].forEach(dz => box(0.25, 2.4, 0.25, trunk, x + dx, 1.2, z + dz)));
        box(3.6, 0.25, 3.6, trunk, x, 2.4, z); box(2.8, 1.8, 2.8, matte(0xf1ede0, 0x2a2822), x, 3.4, z); box(3.9, 0.3, 3.9, matte(0xd8372f, 0x3a0a08), x, 4.45, z);
        buildings.push({ minX: x - 1.5, maxX: x + 1.5, minZ: z - 1.5, maxZ: z + 1.5, h: 4.6 });
      } else if (i % 3 === 0) { // palm
        box(0.45, 5.4, 0.45, trunk, x, 2.7, z);
        for (let k = 0; k < 7; k++) {
          const arm = new THREE.Group(); arm.position.set(x, 5.4, z); arm.rotation.y = k * Math.PI * 2 / 7; scene.add(arm);
          box(0.8, 0.1, 3, frond, 0, -0.35, 1.35, arm).rotation.x = 0.3;
        }
      } else if (i % 3 === 1) { // parasol, towel
        const c = pick(cloth);
        box(0.12, 2.3, 0.12, matte(0xeeeeee, 0x222222), x, 1.15, z);
        const top = new THREE.Mesh(new THREE.ConeGeometry(1.7, 0.65, 10), matte(c, 0x220d12)); top.position.set(x, 2.5, z); scene.add(top);
        box(1.1, 0.06, 2.3, matte(pick(cloth), 0x15151c), x + 1.7, 0.05, z + 0.3);
      } else {
        const s = rand(0.6, 1.6);
        box(s, s * 0.6, s * 0.8, rock, x, s * 0.25, z).rotation.y = rand(0, 3);
      }
    }
  });
}
// far-off towers across the water give the island a horizon
function buildSkyline() {
  const mats = facades.map((t, i) => new THREE.MeshBasicMaterial({ map: t, color: [0x8f8fd0, 0xb08ab8, 0x7fa6c8][i], fog: false }));
  const dark = new THREE.MeshBasicMaterial({ color: 0x0d1130, fog: false });
  [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([sx, sz], sideIndex) => {
    for (let t = -520, index = 0; t <= 520; t += 44, index++) {
      const far = 550 + ((index + sideIndex) % 3) * 38;
      const w = 18 + ((index + sideIndex) % 5) * 4;
      const h = 22 + ((index * 17 + sideIndex * 23) % 65);
      const x = sx ? sx * far : t, z = sz ? sz * far : t;
      box(w, h, w, mats[(index + sideIndex) % mats.length], x, h / 2 - 3, z);
      box(w * 1.15, 3, w * 1.15, dark, x, -1.5, z);
      if (h > 55) { box(0.8, 12, 0.8, dark, x, h + 3, z); box(1.6, 1.6, 1.6, new THREE.MeshBasicMaterial({ color: 0xff3358, fog: false }), x, h + 9, z); }
    }
  });
}
let keepVisible = new Set();
function buildCity() {
  buildBeach();
  buildSkyline();
  keepVisible = new Set(scene.children); // the distant skyline stays drawn at all distances
  const paving = canvasTexture(512, 512, g => {
    g.fillStyle = '#8c8f9c'; g.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const v = Math.floor(rand(118, 158)); g.fillStyle = 'rgb(' + v + ',' + (v + 3) + ',' + (v + 16) + ')'; g.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
    }
    for (let i = 0; i < 2500; i++) { g.fillStyle = 'rgba(' + pick(['20,20,30,0.25', '230,230,255,0.18']) + ')'; g.fillRect(rand(0, 512), rand(0, 512), 2, 2); }
  });
  paving.wrapS = paving.wrapT = THREE.RepeatWrapping; paving.anisotropy = 8; paving.repeat.set(16, 24);
  const ground = new THREE.MeshStandardMaterial({ color: 0x4a5478, map: paving, roughness: 0.9, metalness: 0.05 });
  for (const [x0, x1] of [[-360, -132], [-108, 108], [132, 360]])
    for (const [z0, z1] of [[-360, -132], [-108, 360]])
      box(x1 - x0, 6, z1 - z0, ground, (x0 + x1) / 2, -3.05, (z0 + z1) / 2);
  const ripple = canvasTexture(256, 256, g => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 700; i++) { const v = Math.floor(rand(40, 215)); g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.5)'; g.beginPath(); g.ellipse(rand(0, 256), rand(0, 256), rand(4, 18), rand(1, 4), 0, 0, 7); g.fill(); }
  });
  ripple.wrapS = ripple.wrapT = THREE.RepeatWrapping; ripple.repeat.set(90, 90);
  water = box(1800, 1, 1800, new THREE.MeshStandardMaterial({ color: 0x0a6180, emissive: 0x021c2c, roughness: 0.55, metalness: 0.2, bumpMap: ripple, bumpScale: 0.35 }), 0, -3, 0);

  const wet = canvasTexture(256, 256, g => {
    g.fillStyle = '#999'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 60; i++) { g.fillStyle = 'rgba(10,10,10,0.6)'; g.beginPath(); g.ellipse(rand(0, 256), rand(0, 256), rand(5, 30), rand(4, 18), rand(0, 3), 0, 7); g.fill(); }
  });
  wet.wrapS = wet.wrapT = THREE.RepeatWrapping; wet.repeat.set(2, 40);
  const wetAcross = wet.clone(); wetAcross.repeat.set(40, 2); wetAcross.needsUpdate = true;
  const roadMat = t => new THREE.MeshStandardMaterial({ color: 0x161a29, roughness: 0.92, roughnessMap: t, metalness: 0.05 });
  const road = roadMat(wet), roadAcross = roadMat(wetAcross);
  ROADS.forEach(r => {
    box(HALF_ROAD * 2, 0.1, 656, road, r, -0.03, 0);
    box(656, 0.1, HALF_ROAD * 2, roadAcross, 0, -0.04, r);
    for (let s = -315; s < 320; s += 12) {
      if (nearRoad(s)) continue;
      box(0.25, 0.02, 5, glow(0xb89332), r, 0.04, s);
      box(5, 0.02, 0.25, glow(0xb89332), s, 0.04, r);
    }
  });
  // bridges: deck and glowing rails wherever a road crosses a canal
  ROADS.forEach(r => {
    CANALS_X.forEach(c => {
      box(24, 0.8, 16, lit(0x303752), c, -0.48, r);
      [-7.8, 7.8].forEach((o, i) => box(24, 0.35, 0.35, glow(NEON[i]), c, 1.1, r + o));
    });
    CANALS_Z.forEach(c => {
      box(16, 0.8, 24, lit(0x303752), r, -0.49, c);
      [-7.8, 7.8].forEach((o, i) => box(0.35, 0.35, 24, glow(NEON[i]), r + o, 1.1, c));
    });
  });
  for (let i = 0; i < ROADS.length - 1; i++) for (let j = 0; j < ROADS.length - 1; j++) {
    const xs = split(ROADS[i] + 13, ROADS[i + 1] - 13, CANALS_X);
    const zs = split(ROADS[j] + 13, ROADS[j + 1] - 13, CANALS_Z);
    const market = (i * 3 + j * 5) % 7 === 0 || (i === 4 && j === 4);
    xs.forEach(([a, b]) => zs.forEach(([c, d]) => {
      if (market) addMarket(a, b, c, d);
      else if (b - a > 40 && d - c > 40) {
        addBuilding(a, a + 26, c, d); addBuilding(b - 26, b, c, d);
      } else addBuilding(a, b, c, d);
    }));
  }
  // zebra crossings
  ROADS.forEach(x => ROADS.forEach(z => {
    for (let k = -6; k <= 6; k += 2.4) {
      box(1, 0.02, 3, lit(0xaab4d4), x + k, 0.05, z + 10);
      box(3, 0.02, 1, lit(0xaab4d4), x + 10, 0.05, z + k);
    }
  }));
  // palm trees with neon trunks rings
  const leaf = lit(0x1f8f78);
  ROADS.forEach(x => ROADS.forEach(z => {
    [[-10.5, 28], [28, -10.5], [-10.5, 52]].forEach(([ox, oz]) => {
      const px = x + ox, pz = z + oz;
      if (inWater(px, pz) || Math.abs(px) > 340 || Math.abs(pz) > 340) return;
      box(0.35, 5, 0.35, lit(0x6b4a52), px, 2.5, pz);
      box(0.45, 0.15, 0.45, glow(0xff2e93), px, 1.2, pz);
      for (let k = 0; k < 6; k++) {
        const arm = new THREE.Group(); arm.position.set(px, 5, pz); arm.rotation.y = k * Math.PI / 3; scene.add(arm);
        box(0.6, 0.1, 2.4, leaf, 0, -0.25, 1.1, arm).rotation.x = 0.28;
      }
    });
  }));
  // street lamps
  ROADS.forEach(x => ROADS.forEach(z => {
    const px = x + 10, pz = z + 10;
    if (inWater(px, pz)) return;
    box(0.25, 6, 0.25, lit(0x39415e), px, 3, pz);
    box(1, 0.4, 1, glow(0xbff6ff), px, 6.1, pz);
    halo(0x8fe9ff, 6, px, 6.1, pz);
    pool(0x5fcfff, 20, 20, px - 3, 0.07, pz - 3);
  }));
  const pts = new Float32Array(1400 * 6);
  for (let i = 0; i < 1400; i++) {
    const x = rand(-60, 60), y = rand(0, 50), z = rand(-60, 60);
    pts.set([x, y, z, x + 0.12, y + 1.3, z], i * 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
  rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x9fc6ff, transparent: true, opacity: 0.35 }));
  rain.frustumCulled = false;
  scene.add(rain);
}

// ---------- people and cars ----------
function makePerson(shirt, pants, tone) {
  const root = new THREE.Group();
  soft(0.75, 0.9, 0.44, lit(shirt), 0, 1.45, 0, root);
  soft(0.7, 0.2, 0.42, lit(pants), 0, 1.01, 0, root);
  const skin = lit(tone || pick([0xf1c27d, 0xc68642, 0x8d5524, 0xffdbac]));
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 12, 10), skin);
  head.position.y = 2.2; root.add(head);
  soft(0.18, 0.2, 0.18, skin, 0, 1.95, 0, root);
  soft(0.56, 0.24, 0.56, lit(pick([0x17121a, 0x5a321e, 0xe8c06a, 0xff4fa3])), 0, 2.42, -0.03, root);
  box(0.36, 0.08, 0.08, glow(0x25e6ff), 0, 2.23, 0.25, root);
  const limb = (x, y, len, mat) => {
    const p = new THREE.Group(); p.position.set(x, y, 0);
    soft(0.25, len, 0.28, mat, 0, -len / 2, 0, p); root.add(p); return p;
  };
  const legs = [limb(-0.2, 1, 1, lit(pants)), limb(0.2, 1, 1, lit(pants))];
  const arms = [limb(-0.5, 1.85, 0.85, lit(shirt)), limb(0.5, 1.85, 0.85, lit(shirt))];
  arms.forEach(a => soft(0.23, 0.23, 0.26, skin, 0, -0.96, 0, a));
  legs.forEach(l => soft(0.29, 0.18, 0.44, lit(0x1a1b24), 0, -0.92, 0.07, l));
  contactShadow(1.5, 1.5, root);
  scene.add(root);
  return { root, legs, arms, phase: rand(0, 6) };
}
function animatePerson(p, dt, speed, aiming) {
  p.phase += dt * speed * 1.1;
  const s = speed ? Math.sin(p.phase) * 0.65 : 0;
  p.legs[0].rotation.x = s; p.legs[1].rotation.x = -s;
  p.arms[0].rotation.x = -s; p.arms[1].rotation.x = aiming ? -1.5 : s;
}
const wheelGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.36, 14);
wheelGeo.rotateZ(Math.PI / 2);
function shell(points, width, bevel) {
  const s = new THREE.Shape();
  points.forEach(([z, y], i) => i ? s.lineTo(z, y) : s.moveTo(z, y));
  const g = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3 });
  g.translate(0, 0, -width / 2); g.rotateY(-Math.PI / 2);
  return g;
}
const bodyGeo = shell([[-2.3, 0.55], [2.25, 0.55], [2.35, 0.8], [1.3, 1.08], [-1.9, 1.15], [-2.35, 1]], 2.0, 0.14);
const glassGeo = shell([[-1.55, 1.15], [1.05, 1.1], [0.35, 1.74], [-0.9, 1.76]], 1.72, 0.08);
const paintCache = {};
const paint = c => paintCache[c] || (paintCache[c] = new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.2 }));
const glass = new THREE.MeshStandardMaterial({ color: 0x0a1228, roughness: 0.3, metalness: 0.3, transparent: true, opacity: 0.56, depthWrite: false });
const hubGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.39, 8);
hubGeo.rotateZ(Math.PI / 2);
const CAR_TYPES = {
  sport: { name: 'MANTA RS', max: 52, acc: 30, hp: 150, colors: [0xff2e93, 0x25e6ff, 0xffc83d] },
  sedan: { name: 'DRIFTWOOD', max: 40, acc: 22, hp: 140, colors: [0xd8e2f0, 0x3567d6, 0x8d5bff] },
  cab: { name: 'REEF CAB', max: 38, acc: 21, hp: 130, colors: [0xf5d21f] },
  patrol: { name: 'TIDE PATROL', max: 46, acc: 28, hp: 190, colors: [0x15233f] }
};
const cars = [], people = [], bullets = [], pickups = [], sparks = [], helicopters = [];
const garage = new Set(); // every car the player has driven; all of them are saved
function createSeatedOccupant(seatX, shirt, pants) {
  const root = new THREE.Group();
  const shirtMat = new THREE.MeshStandardMaterial({ color: shirt, roughness: 0.88 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: pants, roughness: 0.9 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xd7a47a, roughness: 0.95 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x22202a, roughness: 1 });
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 8), shirtMat);
  torso.scale.set(0.86, 1.15, 0.66); torso.position.set(0, 1.19, 0); root.add(torso);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.18, 8), skinMat); neck.position.set(0, 1.47, 0.02); root.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), skinMat); head.position.set(0, 1.7, 0.05); root.add(head);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.224, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), hairMat); hair.position.set(0, 1.76, 0.04); root.add(hair);
  [-1, 1].forEach(side => {
    const arm = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 8), shirtMat);
    arm.scale.set(0.58, 1.12, 0.62);
    arm.position.set(side * 0.29, 1.18, 0.12); arm.rotation.z = side * -0.35; root.add(arm);
    const leg = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), pantsMat);
    leg.scale.set(0.68, 1.2, 0.72);
    leg.position.set(side * 0.15, 0.88, -0.19); leg.rotation.x = 1.18; root.add(leg);
  });
  root.position.set(seatX, 0, 0.62);
  return { root, shirt, pants };
}
function setCarOccupants(car, overrides = null) {
  if (!car) return;
  (car.occupants || []).forEach(o => car.root.remove(o.root));
  car.occupants = [];
  if (!car.ai && !overrides) return;
  let seats = overrides;
  if (!seats) {
    const count = car.type === 'patrol' ? Math.min(2, car.crew || 2) : 1;
    seats = Array.from({ length: count }, (_, i) => ({
      shirt: car.type === 'patrol' ? (i ? 0x173b87 : 0x203f9f) : pick([0xff6fb5, 0x2fc4d8, 0xffc83d, 0x8d5bff, 0xe8eef8, 0x38c98a]),
      pants: car.type === 'patrol' ? 0x111a32 : pick([0x1d2740, 0x3a3550, 0x405066])
    }));
  }
  seats.slice(0, 2).forEach((style, index) => {
    const occupant = createSeatedOccupant(index ? 0.5 : -0.5, style.shirt, style.pants);
    car.root.add(occupant.root); car.occupants.push(occupant);
  });
}
function ejectCarOccupants(car) {
  if (!car || !car.occupants || !car.occupants.length) return;
  car.occupants.forEach((occupant, index) => {
    car.root.remove(occupant.root);
    const side = index ? 1 : -1;
    let x = car.x + Math.cos(car.yaw) * 2.35 * side;
    let z = car.z - Math.sin(car.yaw) * 2.35 * side;
    if (inWater(x, z) || buildings.some(b => !b.minY && x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ)) {
      x = car.x - Math.sin(car.yaw) * 2.6; z = car.z - Math.cos(car.yaw) * 2.6;
    }
    const fig = makePerson(occupant.shirt, occupant.pants);
    fig.root.position.set(x, 0, z);
    const npc = { fig, hp: 40, flee: 7, speed: 2.3, x, z, yaw: Math.atan2(x - car.x, z - car.z), down: 0, vehicleExit: true };
    people.push(npc);
  });
  car.occupants = [];
}
function removeCarThief(thief) {
  if (!thief) return;
  scene.remove(thief.fig.root);
  const index = people.indexOf(thief);
  if (index >= 0) people.splice(index, 1);
}

function makeCar(type, x, z, yaw, ai, colorOverride) {
  const t = CAR_TYPES[type], color = colorOverride !== undefined ? colorOverride : pick(t.colors), root = new THREE.Group();
  [[bodyGeo, paint(color)], [glassGeo, glass]].forEach(([g, mat]) => {
    const m = new THREE.Mesh(g, mat); m.castShadow = true; root.add(m);
  });
  soft(1.7, 0.14, 1.2, paint(color), 0, 1.84, -0.28, root);
  contactShadow(4.2, 7.4, root);
  const trim = lit(0x10121c), chrome = lit(0xc9d2e4);
  [2.47, -2.47].forEach(z => soft(2.15, 0.26, 0.3, trim, 0, 0.56, z, root)); // bumpers
  soft(0.9, 0.2, 0.14, chrome, 0, 0.8, 2.47, root); // grille
  soft(0.55, 0.16, 0.07, lit(0xf3f1e2), 0, 0.72, -2.64, root); // number plate
  [-1.2, 1.2].forEach(x => {
    soft(0.28, 0.18, 0.22, paint(color), x, 1.35, 0.75, root); // mirrors
    soft(0.14, 0.14, 3.2, trim, x * 0.9, 0.55, 0, root); // side skirts
    soft(0.04, 0.05, 0.28, chrome, x * 0.89, 1.08, -0.2, root); // door handles
  });
  if (type === 'sport') { soft(2, 0.1, 0.4, paint(color), 0, 1.45, -2.25, root); [-0.7, 0.7].forEach(x => soft(0.12, 0.3, 0.2, trim, x, 1.28, -2.25, root)); }
  if (type === 'cab') soft(0.8, 0.28, 0.35, glow(0xfff1a8), 0, 2.05, -0.28, root);
  [-0.72, 0.72].forEach(o => {
    box(0.45, 0.14, 0.1, glow(0xf4fdff), o, 0.82, 2.48, root);
    box(0.5, 0.14, 0.1, glow(0xff2448), o, 0.95, -2.5, root);
    halo(0xdff6ff, 1.8, o, 0.82, 2.6, root);
    halo(0xff2448, 1.4, o, 0.95, -2.65, root);
  });
  const under = type === 'patrol' ? 0x2b62ff : color;
  box(2.1, 0.05, 4, glow(under), 0, 0.42, 0, root);
  pool(under, 5.5, 8, 0, 0.12, 0, root, 0.4);
  pool(0xcfefff, 5, 11, 0, 0.13, 7.5, root, 0.3);
  const wheels = [];
  [[-1.15, 1.5], [1.15, 1.5], [-1.15, -1.5], [1.15, -1.5]].forEach(([wx, wz]) => {
    const w = new THREE.Mesh(wheelGeo, lit(0x080a10)); w.position.set(wx, 0.48, wz); w.add(new THREE.Mesh(hubGeo, glow(0x8fa4d8)));
    for (let k = 0; k < 3; k++) { const spoke = box(0.39, 0.62, 0.07, lit(0xb7c2da), 0, 0, 0, w); spoke.rotation.x = k * Math.PI / 3; }
    root.add(w); wheels.push(w);
  });
  let lights = null;
  if (type === 'patrol') lights = [-0.35, 0.35].map(o => {
    const m = new THREE.Mesh(boxGeo, new THREE.MeshBasicMaterial({ color: 0x222233 }));
    m.scale.set(0.6, 0.22, 0.35); m.position.set(o, 2, -0.3); root.add(m); return m;
  });
  scene.add(root);
  const car = { color, crew: type === 'patrol' && ai ? 2 : 0, out: 0, type, name: t.name, max: t.max, acc: t.acc, hp: t.hp, maxHp: t.hp, x, z, y: 0, vy: 0, yaw, speed: 0, ai, dir: 0, tx: x, tz: z, root, wheels, lights };
  root.position.set(x, 0, z); root.rotation.y = yaw;
  cars.push(car);
  if (ai) setCarOccupants(car);
  return car;
}
// traffic drives from intersection to intersection, keeping to one lane
const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const lane = d => ({ x: -DIRS[d][1] * 4, z: DIRS[d][0] * 4 });
function nextTarget(car, i, j) {
  const options = [0, 1, 2, 3].filter(d => d !== (car.dir + 2) % 4 && ROADS[i + DIRS[d][0]] !== undefined && ROADS[j + DIRS[d][1]] !== undefined);
  car.dir = options.includes(car.dir) && Math.random() < 0.6 ? car.dir : pick(options.length ? options : [(car.dir + 2) % 4]);
  car.i = i + DIRS[car.dir][0]; car.j = j + DIRS[car.dir][1];
  const o = lane(car.dir);
  car.tx = ROADS[car.i] + o.x; car.tz = ROADS[car.j] + o.z;
}
function placeTraffic(car) {
  let i, j, tries = 0;
  do { i = 1 + Math.floor(rand(0, 7)); j = 1 + Math.floor(rand(0, 7)); }
  while (Math.hypot(ROADS[i] - player.x, ROADS[j] - player.z) < 90 && ++tries < 20);
  car.dir = Math.floor(rand(0, 4));
  const o = lane(car.dir);
  car.x = ROADS[i] + o.x; car.z = ROADS[j] + o.z; car.y = car.vy = 0;
  nextTarget(car, i, j);
  car.yaw = Math.atan2(car.tx - car.x, car.tz - car.z);
}
function makeWalker() {
  const w = makePerson(pick([0xff6fb5, 0x2fc4d8, 0xffc83d, 0x8d5bff, 0xe8eef8, 0x38c98a]), pick([0x1d2740, 0x3a3550, 0x405066]));
  const o = { fig: w, hp: 40, flee: 0, speed: rand(2, 3.5) };
  resetWalker(o); people.push(o);
}
function resetWalker(o) {
  do {
    const r = pick(ROADS), s = rand(-330, 330), off = pick([-10.5, 10.5]), vertical = Math.random() < 0.5;
    o.x = vertical ? r + off : s; o.z = vertical ? s : r + off; o.yaw = (vertical ? 0 : Math.PI / 2) + pick([0, Math.PI]);
  } while (inWater(o.x, o.z));
  o.hp = 40; o.flee = 0; o.fig.root.position.set(o.x, 0, o.z);
}

function resetBeat(o) {
  let tries = 0;
  do { resetWalker(o); } while (dist(o, player) < 60 && ++tries < 20);
  o.hp = 70; o.fig.root.visible = true;
}

// ---------- audio ----------
const midi = n => 440 * Math.pow(2, (n - 69) / 12);
const audio = {
  ctx: null, station: 0, step: 0, next: 0,
  // each station: tempo, four chords (MIDI notes), drum patterns over 16 steps and a melody over the chord tones
  stations: [
    { name: 'TIDE FM · SYNTHWAVE', bpm: 108, chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]],
      kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...x.', bass: 'x.x.x.x.x.x.x.x.', lead: '0.2.1.2.3...2.1.', wave: 'sawtooth' },
    { name: 'KOI BEATS · HOUSE', bpm: 124, chords: [[50, 53, 57], [50, 53, 58], [48, 53, 57], [48, 52, 55]],
      kick: 'x...x...x...x...', snare: '....x.......x..x', hat: 'x.x.x.x.x.x.x.xx', bass: '..x...x...x..xx.', lead: '3..3..2...1..0..', wave: 'square' },
    { name: 'MIDNIGHT DRIFT · LO-FI', bpm: 76, chords: [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]],
      kick: 'x......x..x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', bass: 'x.......x.....x.', lead: '....3.....2..1..', wave: 'triangle' },
    { name: 'RADIO OFF' },
    { name: 'NEON DRIVE · DNB', bpm: 172, chords: [[45, 52, 57, 60], [41, 48, 53, 57], [43, 50, 55, 59], [40, 47, 52, 55]],
      kick: 'x...x..x.x...x..', snare: '..x...x...x...x.', hat: 'xxxxxxxxxxxxxxxx', bass: 'x.x.xx.x.x.x.xx.', lead: '0..2.3..1..3.2..', wave: 'sawtooth' },
    { name: 'HARBOR LIGHTS · CHILL', bpm: 92, chords: [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65]],
      kick: 'x.......x.......', snare: '....x.......x...', hat: '..x...x...x...x.', bass: 'x.......x.......', lead: '....0.2.....3.1.', wave: 'triangle' }
  ],
  init() {
    const A = window.AudioContext || window.webkitAudioContext;
    if (!A) return;
    if (!this.ctx) this.build(new A());
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  },
  build(c) {
    this.ctx = c;
    const comp = c.createDynamicsCompressor(); comp.connect(c.destination);
    this.sfx = c.createGain(); this.sfx.connect(comp);
    this.music = c.createGain(); this.music.gain.value = this.vol.music; this.musicLP = c.createBiquadFilter(); this.musicLP.type = 'lowpass'; this.musicLP.frequency.value = 18000; this.music.connect(this.musicLP); this.musicLP.connect(comp);
    const delay = c.createDelay(1), feedback = c.createGain();
    delay.delayTime.value = 0.33; feedback.gain.value = 0.35;
    this.echo = c.createGain(); this.echo.gain.value = 0.5;
    this.echo.connect(delay); delay.connect(feedback); feedback.connect(delay); delay.connect(this.music);
    this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.buildAmbient();
  },
  buildAmbient() {
    const c = this.ctx; if (this.rainG) return;
    const src = c.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1500;
    this.rainLP = c.createBiquadFilter(); this.rainLP.type = 'lowpass'; this.rainLP.frequency.value = 7000;
    this.rainG = c.createGain(); this.rainG.gain.value = 0;
    src.connect(hp); hp.connect(this.rainLP); this.rainLP.connect(this.rainG); this.rainG.connect(this.sfx); src.start();
    this.humG = c.createGain(); this.humG.gain.value = 0; this.humG.connect(this.sfx);
    [55, 82.6].forEach(f => { const o = c.createOscillator(); o.frequency.value = f; o.connect(this.humG); o.start(); });
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 480;
    this.inG = c.createGain(); this.inG.gain.value = 0; lp.connect(this.inG); this.inG.connect(this.sfx);
    [110, 165.4].forEach(f => { const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = f; o.connect(lp); o.start(); });
    this.cityT = rand(20, 40); this.roomT = 1;
  },
  puff(len, vol, freq) {
    const c = this.ctx; if (!c) return;
    const src = c.createBufferSource(), hp = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime;
    src.buffer = this.noise; hp.type = 'highpass'; hp.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(hp); hp.connect(g); g.connect(this.sfx); src.start(t); src.stop(t + len);
  },
  thunder(delay, inside) {
    const c = this.ctx; if (!c || this.muted) return;
    const src = c.createBufferSource(), lp = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime + delay;
    src.buffer = this.noise; src.loop = true; lp.type = 'lowpass'; lp.frequency.value = 240;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.28 * (1 - inside * 0.6), t + 0.15); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
    src.connect(lp); lp.connect(g); g.connect(this.sfx); src.start(t); src.stop(t + 3.3);
  },
  ambience(inside, kind, dt) {
    const c = this.ctx; if (!c) return; if (!this.rainG) this.buildAmbient();
    const on = this.muted || state.paused || !state.running ? 0 : 1, T = c.currentTime;
    const weatherLevel = (WEATHER_MODES[state.weather] || WEATHER_MODES.RAIN).ambience;
    this.rainG.gain.setTargetAtTime(0.016 * weatherLevel * (1 - 0.85 * inside) * on, T, 0.3);
    this.rainLP.frequency.setTargetAtTime(7000 - 5800 * inside, T, 0.3);
    this.humG.gain.setTargetAtTime(0.02 * (1 - inside) * on, T, 0.3);
    this.inG.gain.setTargetAtTime(0.022 * inside * on, T, 0.3);
    this.musicLP.frequency.setTargetAtTime(18000, T, 0.15);
    if (!on) return;
    if (inside < 0.4) { // distant city: sirens and horns
      this.cityT -= dt;
      if (this.cityT <= 0) {
        this.cityT = rand(25, 60);
        if (Math.random() < 0.5) { const o = this.note(700, T, 2.4, 0.03, 'sine', this.sfx, 1200, 0.3); o.frequency.setValueAtTime(600, T); for (let i = 1; i < 6; i++) o.frequency.linearRampToValueAtTime(i % 2 ? 900 : 600, T + i * 0.45); }
        else { this.note(220, T, 0.35, 0.03, 'sawtooth', this.sfx, 600); this.note(277, T + 0.45, 0.5, 0.03, 'sawtooth', this.sfx, 600); }
      }
    } else if (inside > 0.7) { // shop sounds, one set per business
      this.roomT -= dt;
      if (this.roomT <= 0) {
        this.roomT = rand(0.4, 1.8);
        if (kind === 0) { this.puff(0.7, 0.05, 2200); if (Math.random() < 0.3) this.tone(1900, 0.06, 0.03, 'triangle'); }
        else if (kind === 1) { const f = [440, 523, 659, 784, 988, 1319][Math.floor(Math.random() * 6)]; this.tone(f, 0.07, 0.025); if (Math.random() < 0.4) this.tone(f * 1.5, 0.07, 0.02); }
        else if (kind === 2) { this.tone(300, 0.04, 0.03, 'triangle'); this.puff(0.05, 0.05, 1200); }
        else if (kind === 3) { if (Math.random() < 0.5) this.tone(1500, 0.08, 0.03, 'sine'); }
        else { if (Math.random() < 0.3) { this.tone(880, 0.9, 0.025, 'sine'); this.tone(1320, 0.7, 0.015, 'sine'); } }
      }
    }
  },
  note(f, t, len, vol, type, out, cutoff, attack = 0.005) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(), lp = c.createBiquadFilter();
    o.type = type; o.frequency.value = f; lp.type = 'lowpass'; lp.frequency.value = cutoff || 8000;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(lp); lp.connect(g); g.connect(out); o.start(t); o.stop(t + len + 0.02);
    return o;
  },
  hit(t, len, vol, freq, output = this.music) {
    const c = this.ctx, src = c.createBufferSource(), hp = c.createBiquadFilter(), g = c.createGain();
    src.buffer = this.noise; hp.type = 'highpass'; hp.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(hp); hp.connect(g); g.connect(output || this.music); src.start(t); src.stop(t + len);
  },
  tone(f, len, vol, type = 'square') {
    if (this.ctx) this.note(f, this.ctx.currentTime, len, vol, type, this.sfx);
  },
  play(step, t) {
    const s = this.stations[this.station], i = step % 16, chord = s.chords[Math.floor(step / 16) % 4], beat = 60 / s.bpm / 4;
    if (s.kick[i] === 'x') {
      const o = this.note(140, t, 0.28, 0.5, 'sine', this.music);
      o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    }
    if (s.snare[i] === 'x') { this.hit(t, 0.16, 0.2, 1500); this.note(190, t, 0.1, 0.1, 'triangle', this.music); }
    if (s.hat[i] === 'x') this.hit(t, 0.045, 0.07, 7500);
    if (s.bass[i] === 'x') this.note(midi(chord[0] - 12), t, beat * 1.8, 0.17, 'sawtooth', this.music, 520);
    if (i === 0) chord.forEach(n => this.note(midi(n), t, beat * 16, 0.035, s.wave, this.music, 1400, beat * 3));
    if (s.lead[i] !== '.') {
      const k = Number(s.lead[i]), f = midi(chord[k % chord.length] + 12 + (k >= chord.length ? 12 : 0));
      this.note(f, t, beat * 2.5, 0.06, s.wave, this.music, 2600);
      this.note(f, t, beat * 2.5, 0.04, s.wave, this.echo, 2000);
    }
  },
  // Queue notes against WebAudio's clock well ahead of the renderer. A sprint can
  // make a frame expensive; the pre-filled queue keeps the music continuous.
  schedule() {
    const c = this.ctx, s = this.stations[this.station];
    if (!c || !s.bpm || c.state !== 'running' || document.hidden) return;
    const stepDuration = 60 / s.bpm / 4;
    const targetTime = c.currentTime + 0.12;
    if (!Number.isFinite(this.next) || this.next <= 0) this.next = targetTime;
    if (this.next < targetTime) {
      const missed = Math.ceil((targetTime - this.next) / stepDuration);
      this.step += missed;
      this.next += missed * stepDuration;
    }
    const lookAhead = 3.2;
    while (this.next < c.currentTime + lookAhead) {
      this.play(this.step++, this.next);
      this.next += stepDuration;
    }
  },
  vol: { music: 0.8, sfx: 1 },
  mute(m) {
    const wasMuted = !!this.muted;
    this.muted = !!m;
    if (this.ctx) {
      this.music.gain.setTargetAtTime(this.muted ? 0 : this.vol.music, this.ctx.currentTime, 0.015);
      this.sfx.gain.setTargetAtTime(this.muted ? 0 : this.vol.sfx, this.ctx.currentTime, 0.015);
    }
  },
  cycle() {
    this.init();
    this.station = (this.station + 1) % this.stations.length; this.step = 0;
    $('radioName').textContent = this.stations[this.station].name;
  }
};
setInterval(() => audio.schedule(), 20);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && audio.ctx) {
    if (audio.ctx.state === 'suspended') audio.ctx.resume().catch(() => {});
  }
});

// ---------- state ----------
const WEAPONS = [
  { name: 'FISTS', rate: 0.4, dmg: 25 },
  { name: 'PISTOL', rate: 0.28, dmg: 34, ammo: 60 },
  { name: 'SMG', rate: 0.1, dmg: 17, ammo: 120 }
];
const BAG_CAPACITY = 27; // 9 x 3, like Minecraft
const HOTBAR_SIZE = 9;
const healItem = (amount, label) => () => {
  if (player.hp >= 100) return { msg: 'HEALTH ALREADY FULL' };
  player.hp = Math.min(100, player.hp + amount);
  return { ok: true, msg: label + ' · HEALTH RESTORED' };
};
const BAG_ITEMS = {
  weapon_pistol: { name: 'Pistol', icon: '🔫', image: 'images/items/weapons/pistol.png', short: 'PISTOL', type: 'WEAPON', weapon: 1, maxStack: 1, color: 0xffc83d },
  weapon_smg: { name: 'SMG', icon: '⚡', image: 'images/items/weapons/smg.png', short: 'SMG', type: 'WEAPON', weapon: 2, maxStack: 1, color: 0xff9b42 },
  sealed_package: { name: 'Sealed Package', icon: '📦', image: 'images/items/misc/sealed-package.png', short: 'PACKAGE', type: 'CONTRABAND', illegal: true, maxStack: 1, color: 0xff2e93, consumable: false },
  encrypted_chip: { name: 'Encrypted Data Chip', icon: '💾', image: 'images/items/misc/encrypted-data-chip.png', short: 'DATA CHIP', type: 'CONTRABAND', illegal: true, maxStack: 64, color: 0xa56bff },
  ramen: { name: 'Ramen Bowl', icon: '🍜', image: 'images/items/food/ramen-bowl.png', short: 'RAMEN', type: 'FOOD', desc: 'Restores 40 health.', maxStack: 16, color: 0xff6a3d, use: healItem(40, 'RAMEN') },
  feast: { name: 'Chef Feast', icon: '🍱', image: 'images/items/food/chef-feast.png', short: 'FEAST', type: 'FOOD', desc: 'Restores full health.', maxStack: 16, color: 0xffa23d, use: healItem(100, 'CHEF FEAST') },
  soda: { name: 'Volt Soda', icon: '🥤', image: 'images/items/food/volt-soda.png', short: 'SODA', type: 'DRINK', desc: 'Run faster for 60 seconds.', maxStack: 16, color: 0x25e6ff, use: () => { state.boost = 60; return { ok: true, msg: 'VOLT SODA · FASTER FOR 60s' }; } },
  medkit: { name: 'Medkit', icon: '🩹', image: 'images/items/medical/medkit.png', short: 'MEDKIT', type: 'SUPPLY', desc: 'Restores full health.', maxStack: 1, color: 0xff4f81, use: healItem(100, 'MEDKIT') },
  armor_vest: { name: 'Armor Vest', icon: '🦺', image: 'images/items/armor/armor-vest.png', short: 'VEST', type: 'SUPPLY', desc: 'Restores full armor.', maxStack: 1, color: 0x25e6ff, use: () => {
    if (player.armor >= 100) return { msg: 'ARMOR ALREADY FULL' };
    player.armor = 100; return { ok: true, msg: 'ARMOR VEST · FULL ARMOR' };
  } },
  ammo_pistol: { name: 'Pistol Ammo Pack', icon: '🔸', image: 'images/items/ammo/pistol-ammo.png', short: 'P.AMMO', type: 'AMMO', desc: '+30 pistol ammo.', maxStack: 1, color: 0xffc83d, use: () => { WEAPONS[1].ammo += 30; return { ok: true, msg: '+30 PISTOL AMMO' }; } },
  ammo_smg: { name: 'SMG Ammo Pack', icon: '🔶', image: 'images/items/ammo/smg-ammo.png', short: 'S.AMMO', type: 'AMMO', desc: '+60 SMG ammo.', maxStack: 1, color: 0xff9b42, use: () => { WEAPONS[2].ammo += 60; return { ok: true, msg: '+60 SMG AMMO' }; } },
  jail_teleporter: { name: 'Jail Teleporter', icon: '🔵', image: 'images/items/teleporters/jail-teleporter.png', short: 'JAIL TP', type: 'UTILITY', desc: 'Travel to the jail. Disabled during an active sentence.', maxStack: 1, color: 0x25e6ff, consumable: false, use: useJailTeleporter },
  prison_teleporter: { name: 'Prison Teleporter', icon: '🟣', image: 'images/items/teleporters/prison-teleporter.png', short: 'PRISON TP', type: 'UTILITY', desc: 'Travel to the prison. Disabled during an active sentence.', maxStack: 1, color: 0xb06bff, consumable: false, use: usePrisonTeleporter },
  emp_charge: { name: 'Vehicle EMP Charge', icon: '⚡', image: 'images/items/gadgets/emp-charge.png', short: 'EMP CHARGE', type: 'GADGET', desc: 'Temporarily disables nearby cars for 5 seconds.', maxStack: 1, color: 0x25e6ff, use: useEmpCharge },
  repair_drone: { name: 'Repair Drone', icon: '🛠️', image: 'images/items/gadgets/repair-drone.png', short: 'REPAIR', type: 'GADGET', desc: 'Repairs your current vehicle or the nearest owned car.', maxStack: 1, color: 0x4dff9a, use: useRepairDrone },
  turbo_button: { name: 'Turbo Button', icon: '🔘', image: 'images/items/gadgets/turbo-button.png', short: 'TURBO', type: 'GADGET', desc: 'Reusable button: run faster for 60 seconds.', maxStack: 1, color: 0xffb84d, consumable: false, use: useTurboButton },
  return_button: { name: 'Return Button', icon: '🔘', image: 'images/items/gadgets/return-button.png', short: 'RETURN', type: 'GADGET', desc: 'Reusable button: return to your safe city point.', maxStack: 1, color: 0x9a6bff, consumable: false, use: useReturnButton },
  signal_button: { name: 'Street Signal Button', icon: '🔘', image: 'images/items/gadgets/signal-button.png', short: 'SIGNAL', type: 'GADGET', desc: 'Reusable button: call a bright signal beacon and earn $250 once per 60 seconds.', maxStack: 1, color: 0xffd86b, consumable: false, use: useSignalButton },
  shield_button: { name: 'Shield Button', icon: '🔘', image: 'images/items/gadgets/shield-button.png', short: 'SHIELD', type: 'GADGET', desc: 'Reusable button: blocks damage for 10 seconds.', maxStack: 1, color: 0x25e6ff, consumable: false, use: useShieldButton },
  jump_button: { name: 'Jump Button', icon: '🔘', image: 'images/items/gadgets/jump-button.png', short: 'JUMP', type: 'GADGET', desc: 'Reusable button: launches you into a high jump.', maxStack: 1, color: 0xb06bff, consumable: false, use: useJumpButton },
  strange_chip: { name: 'Strange Chip', icon: '💠', image: 'images/items/contraband/strange-chip.png', short: 'STRANGE', type: 'CONTRABAND', illegal: true, maxStack: 64, color: 0x9a6bff },
  strange_glowing_chip: { name: 'Strange Glowing Chip', icon: '💎', image: 'images/items/contraband/strange-glowing-chip.png', short: 'GLOW CHIP', type: 'CONTRABAND', illegal: true, maxStack: 64, color: 0x25e6ff },
  golden_button: { name: 'Illegal Golden Button', icon: '🟡', image: 'images/items/contraband/golden-button.png', short: 'GOLD BTN', type: 'CONTRABAND', illegal: true, maxStack: 64, color: 0xffd34d },
  private_storage_teleporter: { name: 'PrivateStorage Teleporter (PST)', icon: '🌀', image: 'images/items/teleporters/private-storage-teleporter.png', short: 'PST', type: 'CONTRABAND', illegal: true, desc: 'Opens your private storage dimension.', maxStack: 1, color: 0x25e6ff, consumable: false, use: usePrivateStorageTeleporter },
  helper_access_key: { name: 'Helper Access Key', icon: '🔑', image: 'images/items/computers/helper-access-key.png', short: 'HELPER KEY', type: 'CONTRABAND', illegal: true, desc: 'Permanently unlocks remote bank deposits, withdrawals and the balance hack.', maxStack: 1, color: 0xffd34d, consumable: false, use: useHelperAccessKey }
};
const WEAPON_ITEM_IDS = { 1: 'weapon_pistol', 2: 'weapon_smg' };
const BAG_PICKUP_TYPES = { sealed_package: 'sealed_package', encrypted_chip: 'encrypted_chip', weapon_smg: 'weapon_smg' };
const starterBagItems = () => ({ weapon_pistol: 1 });
const starterHotbar = () => ['weapon_pistol', null, null, null, null, null, null, null, null];
let bag = { items: starterBagItems(), hotbar: starterHotbar(), hotbarCounts: [1,0,0,0,0,0,0,0,0], grid: Array(BAG_CAPACITY).fill(null) };
let selectedHotbar = 0;
function inventoryLayout(items, hotbar, hotbarCounts, savedGrid = []) {
  const totals = { ...items };
  const cleanHotbar = Array.from({ length: HOTBAR_SIZE }, (_, i) => {
    const id = hotbar && hotbar[i];
    return BAG_ITEMS[id] && totals[id] > 0 ? id : null;
  });
  const seenHotbar = new Set();
  cleanHotbar.forEach((id, i) => {
    if (!id) { cleanHotbar[i] = null; return; }
    if (seenHotbar.has(id)) { cleanHotbar[i] = null; return; }
    seenHotbar.add(id);
  });
  const cleanCounts = Array(HOTBAR_SIZE).fill(0);
  cleanHotbar.forEach((id, i) => {
    if (!id) return;
    const def = BAG_ITEMS[id], raw = hotbarCounts && Number(hotbarCounts[i]);
    const desired = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : Math.min(totals[id], def.maxStack);
    cleanCounts[i] = Math.min(def.maxStack, totals[id], Math.max(1, desired));
    totals[id] -= cleanCounts[i];
  });
  const grid = Array(BAG_CAPACITY).fill(null);
  const remaining = { ...totals };
  const placeAt = (index, id, count) => {
    const def = BAG_ITEMS[id];
    if (!def || remaining[id] <= 0 || !Number.isInteger(index) || index < 0 || index >= BAG_CAPACITY) return;
    const n = Math.min(def.maxStack, Math.floor(count || 0), remaining[id]);
    if (n > 0) { grid[index] = { id, count: n }; remaining[id] -= n; }
  };
  if (Array.isArray(savedGrid)) savedGrid.forEach((slot, i) => {
    if (!slot || typeof slot !== 'object') return;
    placeAt(i, slot.id, Math.floor(Number(slot.count)));
  });
  // Top up partial same-item stacks before using empty inventory slots.
  Object.keys(remaining).forEach(id => {
    const def = BAG_ITEMS[id];
    if (!def || remaining[id] <= 0) return;
    for (let i = 0; i < grid.length && remaining[id] > 0; i++) {
      const slot = grid[i];
      if (!slot || slot.id !== id || slot.count >= def.maxStack) continue;
      const add = Math.min(def.maxStack - slot.count, remaining[id]);
      slot.count += add; remaining[id] -= add;
    }
  });
  Object.keys(remaining).forEach(id => {
    const def = BAG_ITEMS[id];
    if (!def || remaining[id] <= 0) return;
    for (let i = 0; i < grid.length && remaining[id] > 0; i++) {
      if (grid[i]) continue;
      const n = Math.min(def.maxStack, remaining[id]);
      grid[i] = { id, count: n }; remaining[id] -= n;
    }
  });
  const overflow = Object.values(remaining).some(n => n > 0);
  return overflow ? null : { items: { ...items }, hotbar: cleanHotbar, hotbarCounts: cleanCounts, grid };
}
function bagSlots() { return bag.grid.reduce((n, slot) => n + (slot ? 1 : 0), 0); }
function addBagItem(id, amount = 1) {
  if (id === 'private_storage_teleporter' && state.pstExchanged) return false;
  const item = BAG_ITEMS[id];
  if (!item || !Number.isInteger(amount) || amount < 1) return false;
  const nextItems = { ...bag.items, [id]: (bag.items[id] || 0) + amount };
  if (nextItems[id] > 999) return false;
  const nextHot = bag.hotbar.slice(), nextCounts = bag.hotbarCounts.slice();
  let left = amount;
  let hotIndex = nextHot.indexOf(id);
  if (hotIndex >= 0) {
    const add = Math.min(left, item.maxStack - nextCounts[hotIndex]);
    nextCounts[hotIndex] += add; left -= add;
  } else {
    const empty = nextHot.findIndex(slot => !slot);
    if (empty >= 0) { nextHot[empty] = id; const add = Math.min(left, item.maxStack); nextCounts[empty] = add; left -= add; }
  }
  const layout = inventoryLayout(nextItems, nextHot, nextCounts, bag.grid);
  if (!layout) return false;
  bag = layout;
  updateBagBadge();
  if (state.inventoryOpen) renderBag();
  renderHotbar();
  return true;
}
function removeBagItem(id, amount = 1) {
  const current = bag.items[id] || 0;
  if (!Number.isInteger(amount) || amount < 1 || current < amount) return false;
  const nextItems = { ...bag.items };
  nextItems[id] = current - amount;
  if (nextItems[id] <= 0) delete nextItems[id];
  const layout = inventoryLayout(nextItems, bag.hotbar, bag.hotbarCounts, bag.grid);
  if (!layout) return false;
  bag = layout;
  updateBagBadge();
  if (state.inventoryOpen) renderBag();
  renderHotbar();
  return true;
}
function normalizeBag(saved, legacyWeapon = 1) {
  if (!saved || typeof saved !== 'object' || !saved.items || typeof saved.items !== 'object') {
    const items = starterBagItems();
    if (legacyWeapon === 2) items.weapon_smg = 1;
    const hotbar = legacyWeapon === 2 ? ['weapon_smg', 'weapon_pistol', null, null, null, null, null, null, null] : starterHotbar();
    return inventoryLayout(items, hotbar, null, []) || { items, hotbar, hotbarCounts: Array(HOTBAR_SIZE).fill(0), grid: Array(BAG_CAPACITY).fill(null) };
  }
  const items = {};
  Object.entries(saved.items).forEach(([id, count]) => {
    const def = BAG_ITEMS[id], qty = Math.floor(Number(count));
    if (def && Number.isFinite(qty) && qty > 0) items[id] = Math.min(qty, 999);
  });
  const hotbar = Array.isArray(saved.hotbar) ? Array.from({ length: HOTBAR_SIZE }, (_, i) => {
    const id = saved.hotbar[i]; return BAG_ITEMS[id] && items[id] > 0 ? id : null;
  }) : Array(HOTBAR_SIZE).fill(null);
  if (!Array.isArray(saved.hotbar)) Object.keys(items).slice(0, HOTBAR_SIZE).forEach((id, i) => { hotbar[i] = id; });
  if (!hotbar.some(Boolean) && items.weapon_pistol) hotbar[0] = 'weapon_pistol';
  return inventoryLayout(items, hotbar, saved.hotbarCounts, saved.grid) || inventoryLayout(items, Array(HOTBAR_SIZE).fill(null), [], []) || { items: {}, hotbar: Array(HOTBAR_SIZE).fill(null), hotbarCounts: Array(HOTBAR_SIZE).fill(0), grid: Array(BAG_CAPACITY).fill(null) };
}
const state = { running: false, paused: false, over: false, time: 0, cash: 500, wanted: 0, calm: 0, arrest: 0, dark: 0, court: null, jail: null, facility: null, guardAlert: false, gang: null, teleporters: { jail: false, prison: false }, yaw: Math.PI, pitch: 0.3, aim: false, zoom: 0, cameraMode: 0, bank: 0, robReady: 0, boost: 0, shop: 0, creating: false, lookIdle: 9, mission: null, jobs: 0, xp: 0, pickupsCollected: 0, signalCores: [], signalSetRewarded: false, legend: false, contractsClaimed: [], daily: null, milestonesClaimed: [], citySecretsFound: [], rooftopSecretsFound: [], rooftopApartmentsFound: [], rooftopPropertyOwned: [], rooftopPropertyUpgrades: {}, rooftopPropertyIncome: {}, rooftopPropertyBoxes: {}, rooftopFurnitureInventory: {}, rooftopFurnitureLayouts: {}, rooftopFurnitureDeviceState: {}, rooftopApartmentDecor: {}, homeRestReadyAt: 0, homeShowerReadyAt: 0, homeRelaxReadyAt: 0, homeArcadeReadyAt: 0, pstExchanged: false, inPropertyHideout: false, propertyHideoutReturn: null, cityEventsWon: 0, cityBuskerDay: '', cityEvent: null, weather: 'RAIN', engineTune: 0, handlingTune: 0, careerOpen: false, inventoryOpen: false, serviceOpen: false, releaseScene: null, releaseDialogueOpen: false, doorScene: null, inPST: false, privateStorage: { cash: 0, items: {} }, privateReturn: null, bankHackAccess: false, lastHackBalance: -999, lastSignalButtonUse: -999, bankRaidActive: false, heliWaveActive: false, shieldUntil: 0 };
const player = { x: 4, z: 28, y: 0, vy: 0, yaw: 0, hp: 100, armor: 50, weapon: 1, cool: 0, car: null, heli: null, safe: { x: 4, z: 28 } };
const CAREER_XP_PER_LEVEL = 500;
const CAREER_RANKS = [
  { level: 1, name: 'ROOKIE' }, { level: 2, name: 'RUNNER' }, { level: 3, name: 'HUSTLER' },
  { level: 4, name: 'OPERATOR' }, { level: 5, name: 'VETERAN' }, { level: 6, name: 'ELITE' },
  { level: 8, name: 'LEGEND' }, { level: 10, name: 'MYTHIC' }
];
const CAREER_CONTRACTS = [
  { id: 'street_jobs', title: 'STREET REGULAR', desc: 'Complete 3 street jobs.', goal: 3, progress: () => state.jobs, cash: 1500, xp: 250 },
  { id: 'supply_runner', title: 'SUPPLY RUNNER', desc: 'Collect 10 regular street pickups.', goal: 10, progress: () => state.pickupsCollected, cash: 1200, xp: 200 },
  { id: 'signal_hunter', title: 'SIGNAL HUNTER', desc: 'Find 4 hidden Signal Cores.', goal: 4, progress: () => state.signalCores.length, cash: 2500, xp: 400 },
  { id: 'rising_star', title: 'RISING STAR', desc: 'Reach Career Level 5.', goal: 5, progress: () => careerLevel(), cash: 3500, xp: 500 },
  { id: 'city_event_regular', title: 'CITY EVENT REGULAR', desc: 'Complete 3 city events.', goal: 3, progress: () => state.cityEventsWon, cash: 2200, xp: 350 },
  { id: 'roofline_discoverer', title: 'ROOFLINE DISCOVERER', desc: 'Find 3 hidden rooftop caches.', goal: 3, progress: () => state.rooftopSecretsFound.length, cash: 2400, xp: 400 },
  { id: 'skyline_home_hopper', title: 'SKYLINE HOME HOPPER', desc: 'Discover 2 hidden rooftop apartments.', goal: 2, progress: () => state.rooftopApartmentsFound.length, cash: 2600, xp: 360 }
];
const CAREER_MILESTONES = [
  { id: 'first_shift', title: 'FIRST SHIFT', desc: 'Complete your first street job.', goal: 1, progress: () => state.jobs, cash: 500, xp: 100 },
  { id: 'regular_driver', title: 'CITY REGULAR', desc: 'Complete 10 street jobs.', goal: 10, progress: () => state.jobs, cash: 2500, xp: 300 },
  { id: 'pickup_pro', title: 'PICKUP PRO', desc: 'Collect 25 street pickups.', goal: 25, progress: () => state.pickupsCollected, cash: 2000, xp: 250 },
  { id: 'full_garage', title: 'GARAGE STARTER', desc: 'Drive and save 3 different vehicles.', goal: 3, progress: () => garage.size, cash: 3000, xp: 350 },
  { id: 'signal_master', title: 'SIGNAL MASTER', desc: 'Find all 8 hidden Signal Cores.', goal: 8, progress: () => state.signalCores.length, cash: 5000, xp: 700 },
  { id: 'mythic_rank', title: 'MYTHIC STATUS', desc: 'Reach Career Level 10.', goal: 10, progress: () => careerLevel(), cash: 7500, xp: 1000 },
  { id: 'secret_collector', title: 'SHORELINE SECRETS', desc: 'Find all 3 hidden city caches.', goal: 3, progress: () => state.citySecretsFound.length, cash: 1800, xp: 300 },
  { id: 'event_pro', title: 'EVENT CHAMPION', desc: 'Complete 5 city events.', goal: 5, progress: () => state.cityEventsWon, cash: 4500, xp: 650 },
  { id: 'rooftop_explorer', title: 'SKYLINE EXPLORER', desc: 'Discover all 6 hidden rooftop locations.', goal: 6, progress: () => state.rooftopSecretsFound.length, cash: 4000, xp: 600 },
  { id: 'rooftop_resident', title: 'PENTHOUSE PIONEER', desc: 'Discover all 4 hidden rooftop apartments.', goal: 4, progress: () => state.rooftopApartmentsFound.length, cash: 5000, xp: 750 }
];
const WEATHER_MODES = {
  RAIN: { label: '🌧️ RAIN', opacity: 0.35, fog: 0.0042, moon: 0.9, hemi: 0.95, ambience: 1 },
  CLEAR: { label: '☀️ CLEAR', opacity: 0, fog: 0.0030, moon: 1.05, hemi: 1.12, ambience: 0 },
  STORM: { label: '⛈️ STORM', opacity: 0.62, fog: 0.0056, moon: 0.72, hemi: 0.8, ambience: 1.35 }
};
const WEATHER_ORDER = ['RAIN', 'CLEAR', 'STORM'];
function dailyDateKey() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function ensureDailyState() {
  const today = dailyDateKey();
  if (!state.daily || state.daily.date !== today) {
    state.daily = { date: today, jobs: 0, pickups: 0, cash: 0, distance: 0, claimed: [] };
  }
  state.daily.jobs = Math.max(0, Math.floor(Number(state.daily.jobs) || 0));
  state.daily.pickups = Math.max(0, Math.floor(Number(state.daily.pickups) || 0));
  state.daily.cash = Math.max(0, Math.floor(Number(state.daily.cash) || 0));
  state.daily.distance = Math.max(0, Number(state.daily.distance) || 0);
  state.daily.claimed = Array.isArray(state.daily.claimed) ? [...new Set(state.daily.claimed.filter(id => ['jobs', 'pickups', 'cash', 'distance'].includes(id)))] : [];
  return state.daily;
}
function dailyChallengeDefinitions() {
  const daily = ensureDailyState();
  const seed = Number(daily.date.replace(/-/g, '')) || 1;
  const jobGoal = 2 + (seed % 2);
  const pickupGoal = 5 + (Math.floor(seed / 3) % 4);
  const cashGoal = 1500 + (Math.floor(seed / 7) % 4) * 500;
  const distanceGoal = 1000 + (Math.floor(seed / 11) % 4) * 250;
  return [
    { id: 'jobs', title: 'CLOCK IN', desc: 'Complete street jobs today.', goal: jobGoal, progress: daily.jobs, cashReward: 1200, xpReward: 180 },
    { id: 'pickups', title: 'SCAVENGE RUN', desc: 'Collect regular street pickups today.', goal: pickupGoal, progress: daily.pickups, cashReward: 1000, xpReward: 150 },
    { id: 'cash', title: 'CASH FLOW', desc: 'Earn cash from activities today.', goal: cashGoal, progress: daily.cash, cashReward: 1500, xpReward: 200 },
    { id: 'distance', title: 'ISLAND EXPLORER', desc: 'Travel around Kairo Atoll today.', goal: distanceGoal, progress: Math.floor(daily.distance), cashReward: 1300, xpReward: 175 }
  ];
}
function claimDailyChallenge(id) {
  const daily = ensureDailyState();
  const challenge = dailyChallengeDefinitions().find(entry => entry.id === id);
  if (!challenge || daily.claimed.includes(id) || challenge.progress < challenge.goal) return;
  daily.claimed.push(id);
  addCash(challenge.cashReward); awardXP(challenge.xpReward);
  toast('DAILY COMPLETE · +' + challenge.cashReward.toLocaleString('en-US') + ' CASH');
  renderCareerScreen(); saveGame();
}
function claimMilestone(id) {
  const milestone = CAREER_MILESTONES.find(entry => entry.id === id);
  if (!milestone || state.milestonesClaimed.includes(id) || milestone.progress() < milestone.goal) return;
  state.milestonesClaimed.push(id);
  addCash(milestone.cash); awardXP(milestone.xp);
  toast('MILESTONE UNLOCKED · ' + milestone.title);
  checkLegend(); renderCareerScreen(); saveGame();
}
function cycleWeather() {
  const index = WEATHER_ORDER.indexOf(state.weather);
  state.weather = WEATHER_ORDER[(index + 1 + WEATHER_ORDER.length) % WEATHER_ORDER.length];
  applyWeather();
  updateWeatherHud();
  toast('WEATHER SET · ' + state.weather);
  saveGame();
}
function applyWeather() {
  if (!WEATHER_MODES[state.weather]) state.weather = 'RAIN';
  const preset = WEATHER_MODES[state.weather];
  if (rain && rain.material) rain.material.opacity = preset.opacity;
}
function updateWeatherHud() {
  const button = $('weatherBtn'), label = $('weatherLabel');
  if (label && WEATHER_MODES[state.weather]) label.textContent = WEATHER_MODES[state.weather].label;
  if (button) button.title = 'Change weather (N)';
}
function careerLevel() { return Math.floor(Math.max(0, state.xp) / CAREER_XP_PER_LEVEL) + 1; }
function careerRank() {
  const level = careerLevel();
  return CAREER_RANKS.reduce((rank, entry) => level >= entry.level ? entry.name : rank, 'ROOKIE');
}
function awardXP(amount) {
  const before = careerLevel();
  state.xp = Math.min(1000000000, Math.max(0, Math.floor(state.xp + amount)));
  const after = careerLevel();
  updateCareerHud();
  if (after > before) toast('RANK UP · LEVEL ' + after + ' · ' + careerRank());
}
function legendProgress() {
  const total = CAREER_CONTRACTS.length + CAREER_MILESTONES.length;
  const done = Math.min(total, state.contractsClaimed.length + state.milestonesClaimed.length);
  return { done, total, pct: Math.floor(done / total * 100) };
}
function legendStats() {
  const p = legendProgress();
  return [
    ['RANK', careerRank() + ' · LV ' + careerLevel()], ['JOBS DONE', state.jobs], ['SIGNAL CORES', state.signalCores.length + ' / 8'], ['CITY EVENTS', state.cityEventsWon],
    ['SECRET CACHES', state.citySecretsFound.length + ' / 3'], ['ROOFTOP HOMES', state.rooftopApartmentsFound.length + ' / ' + ROOFTOP_APARTMENT_DEFS.length],
    ['VEHICLES OWNED', garage.size], ['COMPLETION', p.pct + '%']
  ];
}
function checkLegend() {
  const p = legendProgress();
  if (state.legend || p.done < p.total) return;
  state.legend = true;
  addCash(25000); awardXP(1500);
  if (window.NT.logEvent) NT.logEvent('legend_unlocked');
  // saved inside the timer: when this runs during loadGame() the game is not "running" yet, so an immediate save would be skipped
  setTimeout(() => { saveGame(); if (window.NT.showCredits) NT.showCredits({ ending: true, stats: legendStats() }); }, 900);
}
function updateCareerHud() {
  const level = careerLevel(), progress = state.xp % CAREER_XP_PER_LEVEL;
  const levelEl = $('careerLevel'), rankEl = $('careerRank'), xpEl = $('careerXpText'), barEl = $('careerXpBar'), coreEl = $('careerCoreCount');
  if (levelEl) levelEl.textContent = 'LV ' + level;
  if (rankEl) rankEl.textContent = careerRank();
  if (xpEl) xpEl.textContent = progress + ' / ' + CAREER_XP_PER_LEVEL + ' XP';
  if (barEl) barEl.style.width = (progress / CAREER_XP_PER_LEVEL * 100) + '%';
  if (coreEl) coreEl.textContent = state.signalCores.length + ' / 8 CORES';
}
function renderCareerScreen() {
  updateCareerHud();
  $('careerHeroRank').textContent = careerRank();
  $('careerHeroLevel').textContent = 'LEVEL ' + careerLevel();
  $('careerHeroXp').textContent = (state.xp % CAREER_XP_PER_LEVEL) + ' / ' + CAREER_XP_PER_LEVEL + ' XP TO NEXT LEVEL';
  $('careerHeroBar').style.width = ((state.xp % CAREER_XP_PER_LEVEL) / CAREER_XP_PER_LEVEL * 100) + '%';
  $('careerStats').innerHTML = [
    ['JOBS COMPLETED', state.jobs], ['STREET PICKUPS', state.pickupsCollected],
    ['SIGNAL CORES', state.signalCores.length + ' / 8'], ['CITY EVENTS', state.cityEventsWon],
    ['SECRET CACHES', state.citySecretsFound.length + ' / 3'], ['ROOFTOP LOCATIONS', state.rooftopSecretsFound.length + ' / ' + ROOFTOP_SECRET_DEFS.length], ['ROOFTOP HOMES', state.rooftopApartmentsFound.length + ' / ' + ROOFTOP_APARTMENT_DEFS.length], ['TOTAL XP', state.xp.toLocaleString('en-US')],
    ['COMPLETION', legendProgress().pct + '%'], ['LEGEND OF KAIRO', state.legend ? 'ACHIEVED ★' : legendProgress().done + ' / ' + legendProgress().total]
  ].map(([label, value]) => `<div class="career-stat"><small>${label}</small><b>${value}</b></div>`).join('');
  $('contractList').innerHTML = CAREER_CONTRACTS.map(contract => {
    const progress = Math.min(contract.goal, Math.max(0, contract.progress()));
    const claimed = state.contractsClaimed.includes(contract.id), done = progress >= contract.goal;
    const status = claimed ? 'CLAIMED' : done ? 'CLAIM REWARD' : `${progress} / ${contract.goal}`;
    return `<article class="contract-card ${claimed ? 'claimed' : ''}"><div class="contract-copy"><b>${contract.title}</b><small>${contract.desc}</small><div class="contract-track"><i style="width:${progress / contract.goal * 100}%"></i></div></div><div class="contract-reward"><b>+$${contract.cash.toLocaleString('en-US')}</b><small>+${contract.xp} XP</small><button class="contract-claim" data-claim-contract="${contract.id}" ${claimed || !done ? 'disabled' : ''}>${status}</button></div></article>`;
  }).join('');
  const daily = ensureDailyState();
  $('dailyChallengeDate').textContent = 'RESET DATE · ' + daily.date;
  $('dailyChallengeList').innerHTML = dailyChallengeDefinitions().map(challenge => {
    const progress = Math.min(challenge.goal, Math.max(0, challenge.progress));
    const claimed = daily.claimed.includes(challenge.id), done = progress >= challenge.goal;
    const status = claimed ? 'CLAIMED' : done ? 'CLAIM REWARD' : `${progress.toLocaleString('en-US')} / ${challenge.goal.toLocaleString('en-US')}`;
    return `<article class="contract-card ${claimed ? 'claimed' : ''}"><div class="contract-copy"><b>${challenge.title}</b><small>${challenge.desc}</small><div class="contract-track"><i style="width:${progress / challenge.goal * 100}%"></i></div></div><div class="contract-reward"><b>+$${challenge.cashReward.toLocaleString('en-US')}</b><small>+${challenge.xpReward} XP</small><button class="contract-claim" data-claim-daily="${challenge.id}" ${claimed || !done ? 'disabled' : ''}>${status}</button></div></article>`;
  }).join('');
  $('milestoneList').innerHTML = CAREER_MILESTONES.map(milestone => {
    const progress = Math.min(milestone.goal, Math.max(0, milestone.progress()));
    const claimed = state.milestonesClaimed.includes(milestone.id), done = progress >= milestone.goal;
    const status = claimed ? 'UNLOCKED' : done ? 'CLAIM REWARD' : `${progress.toLocaleString('en-US')} / ${milestone.goal.toLocaleString('en-US')}`;
    return `<article class="contract-card ${claimed ? 'claimed' : ''}"><div class="contract-copy"><b>${milestone.title}</b><small>${milestone.desc}</small><div class="contract-track"><i style="width:${progress / milestone.goal * 100}%"></i></div></div><div class="contract-reward"><b>+$${milestone.cash.toLocaleString('en-US')}</b><small>+${milestone.xp} XP</small><button class="contract-claim" data-claim-milestone="${milestone.id}" ${claimed || !done ? 'disabled' : ''}>${status}</button></div></article>`;
  }).join('');
}
function claimContract(id) {
  const contract = CAREER_CONTRACTS.find(entry => entry.id === id);
  if (!contract || state.contractsClaimed.includes(id) || contract.progress() < contract.goal) return;
  state.contractsClaimed.push(id);
  addCash(contract.cash); awardXP(contract.xp);
  toast('CONTRACT COMPLETE · +' + contract.cash.toLocaleString('en-US') + ' CASH');
  checkLegend(); renderCareerScreen(); saveGame();
}
function openCareer() {
  if (!state.running || state.paused || state.over || state.serviceOpen || state.inventoryOpen || state.careerOpen) return;
  state.careerOpen = true; state.paused = true; release(); audio.mute(true);
  $('careerScreen').classList.remove('hidden'); renderCareerScreen();
  if (document.pointerLockElement) document.exitPointerLock();
}
function closeCareer() {
  if (!state.careerOpen) return;
  state.careerOpen = false; state.paused = false; $('careerScreen').classList.add('hidden'); audio.mute(false); lockMouse();
}

let toastTimer;
function toast(text) {
  $('toast').textContent = text; $('toast').classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2400);
}
function addCash(n, earned = false) {
  state.cash = Math.max(0, state.cash + n);
  if (earned && Number.isFinite(n) && n > 0) {
    const daily = ensureDailyState();
    daily.cash = Math.min(1000000000, daily.cash + Math.floor(n));
  }
}
function addWanted(n) {
  if (!state.wanted) state.backup = 12;
  state.wanted = Math.min(5, state.wanted + n); state.calm = 0;
  toast('TIDE PATROL ALERTED ' + '★'.repeat(state.wanted));
}
const ALERT_RADIUS = 14;
const witnessed = (x, z) => cars.some(c => c.type === 'patrol' && c.ai && c.crew > 0 && Math.hypot(c.x - x, c.z - z) < ALERT_RADIUS)
  || people.some(p => p.cop && p.hp > 0 && Math.hypot(p.x - x, p.z - z) < ALERT_RADIUS);
function crime(x, z, n = 1) { if (witnessed(x, z)) addWanted(n); }

let shake = 0, fovKick = 0, bobT = 0, stepT = 0, hitT = 0;
const carCockpit = new THREE.Group();
camera.add(carCockpit);
box(2.15, 0.36, 0.62, lit(0x101a2a), 0, -0.62, -1.05, carCockpit);
box(1.7, 0.06, 0.08, glow(0x25e6ff), 0, -0.42, -1.34, carCockpit);
const wheelRing = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.045, 8, 24), lit(0x202a3d));
wheelRing.position.set(0, -0.34, -0.78); wheelRing.rotation.x = 0.25; carCockpit.add(wheelRing);
box(0.08, 0.48, 0.08, lit(0x202a3d), 0, -0.52, -0.82, carCockpit);
carCockpit.visible = false;
function hitMarker(kill) { const m = $('hitmark'); m.classList.remove('on', 'kill'); void m.offsetWidth; m.classList.add('on'); if (kill) m.classList.add('kill'); audio.tone(kill ? 520 : 760, 0.06, 0.07, 'triangle'); }
function hurt(n) {
  if (state.over) return;
  if (state.time < state.shieldUntil) { toast('SHIELD BLOCKED THE HIT'); return; }
  shake = Math.min(1, shake + 0.25 + n * 0.03);
  const soak = Math.min(player.armor, n * 0.7);
  player.armor -= soak; player.hp -= n - soak;
  $('damage').style.opacity = 0.7; setTimeout(() => { $('damage').style.opacity = 0; }, 120);
  if (player.hp <= 0 && state.facility) return facilityKO();
  if (player.hp <= 0) { const bill = 50 + state.wanted * 50; gameOver('FLATLINED', 'The harbor clinic patched you up. Bill: $' + bill + '.', bill); }
}
function gameOver(title, text, fee) {
  clearDoorCinematic();
  state.over = true; audio.mute(true); addCash(-fee); updateHud();
  $('overTitle').textContent = title; $('overText').textContent = text;
  $('overScreen').classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
}
function leaveCar() {
  if (!player.car) return;
  player.car.speed = 0; player.car = null;
  hero.root.visible = true; $('speedo').classList.add('hidden');
}
function respawn() {
  leaveCar();
  // Respawning while piloting the civilian helicopter must release it and return it to its pad.
  if (player.heli) {
    const heli = player.heli;
    heli.piloted = false;
    if (heli === playerHelicopter) {
      heli.x = CIVIL_HELIPAD.x; heli.z = CIVIL_HELIPAD.z; heli.y = CIVIL_HELIPAD.top + 1.1;
      heli.root.position.set(heli.x, heli.y, heli.z);
      heli.root.rotation.set(0, Math.PI, 0);
    }
    player.heli = null;
    hero.root.visible = true;
  }
  if (state.inPST) { state.inPST = false; state.privateReturn = null; $('map').classList.remove('hidden'); beacon.visible = !!state.mission; }
  if (state.facility && !state.jail) { clearFacilityActors(); state.facility = null; state.guardAlert = false; $('map').classList.remove('hidden'); beacon.visible = !!state.mission; }
  Object.assign(player, { x: 4, z: 28, y: 0, vy: 0, onRoof: false, roofBoosting: false, heli: null, hp: 100, armor: 50 });
  player.safe = { x: 4, z: 28 };
  WEAPONS[1].ammo = Math.max(WEAPONS[1].ammo, 60);
  Object.assign(state, { over: false, paused: false, wanted: 0, arrest: 0 }); clearHelicopters(); state.heliWaveActive = false;
  resetPolice(); audio.mute(false);
  endMission(); audio.mute(false);
  $('overScreen').classList.add('hidden'); $('pauseScreen').classList.add('hidden');
  lockMouse();
}
function useCar() {
  if (state.jail) return;
  if (player.car) {
    const c = player.car;
    if (Math.abs(c.speed) > 15) return toast('SLOW DOWN TO EXIT');
    const spot = [1, -1].map(s => ({ x: c.x + Math.cos(c.yaw) * 2.4 * s, z: c.z - Math.sin(c.yaw) * 2.4 * s }))
      .find(p => !inWater(p.x, p.z) && !buildings.some(b => !b.minY && p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ));
    if (!spot) return toast('NO ROOM TO EXIT HERE');
    leaveCar(); Object.assign(player, spot, { y: 0, vy: 0 });
    return;
  }
  const near = cars.filter(c => dist(c, player) < 5.5).sort((a, b) => dist(a, player) - dist(b, player))[0];
  if (!near) return;
  const stolen = near.ai;
  if (activeTrafficTheft && activeTrafficTheft.car === near) {
    if (activeTrafficTheft.thief) removeCarThief(activeTrafficTheft.thief);
    activeTrafficTheft = null;
  }
  if (near.type === 'patrol' && near.crew) { deploy(near); addWanted(2); }
  else ejectCarOccupants(near);
  near.npcStolen = false; near.ai = false; player.car = near; player.lastCar = near; garage.add(near); hero.root.visible = false;
  $('speedo').classList.remove('hidden'); $('carName').textContent = near.name;
  toast('DRIVING ' + near.name);
  if (stolen) crime(near.x, near.z, near.type === 'patrol' ? 2 : 1);
}

// ---------- police officers ----------
// officers live in the same list as civilians, so bullets, punches and headshots work on them too
const officers = () => people.filter(p => p.cop && p.hp > 0);
function makeOfficer(x, z, car, armored = false) {
  const fig = makePerson(armored ? 0x18283b : 0x1c3f9e, 0x0c1430);
  box(0.62, 0.17, 0.62, lit(armored ? 0x101a2a : 0x0c1430), 0, 2.5, -0.02, fig.root);
  box(0.4, 0.05, 0.24, lit(armored ? 0x101a2a : 0x0c1430), 0, 2.43, 0.36, fig.root);
  box(0.16, 0.16, 0.03, glow(0xffd23d), -0.2, 1.65, 0.23, fig.root);
  box(0.77, 0.1, 0.45, glow(armored ? 0xff4d72 : 0x35a0ff), 0, 1.25, 0, fig.root);
  if (armored) {
    box(0.9, 0.9, 0.22, lit(0x26374d), 0, 1.55, 0.24, fig.root);
    box(0.38, 0.16, 0.48, lit(0x101a2a), 0, 2.55, 0.02, fig.root);
    const shotgun = new THREE.Group(); shotgun.position.set(0.42, 1.65, 0.28); shotgun.rotation.x = -0.12; fig.root.add(shotgun);
    box(0.12, 0.12, 0.9, lit(0x11151e), 0, 0, 0, shotgun);
    box(0.16, 0.13, 0.34, lit(0x49556a), 0, 0.02, 0.35, shotgun);
    box(0.08, 0.08, 0.42, glow(0xff4d72), 0, 0.08, -0.13, shotgun);
  }
  fig.root.position.set(x, 0, z);
  const o = { cop: true, armoredCop: armored, headHits: 0, fig, car, x, z, yaw: rand(0, 6.28), hp: armored ? 340 : 70, maxHp: armored ? 340 : 70, cool: rand(0.5, 1.5), speed: armored ? 2.9 : 2.4, down: 0 };
  people.push(o); return o;
}
function clearHelicopters() {
  helicopters.splice(0).forEach(h => scene.remove(h.root));
}
function makeHelicopter(options = {}) {
  const root = new THREE.Group();
  const hull = lit(0x202c42), glassH = lit(0x46647d), metal = lit(0x111827);
  soft(2.6, 0.95, 1.45, hull, 0, 0, 0, root);
  soft(1.7, 0.75, 1.1, glassH, 0, 0.33, 0.62, root);
  box(0.48, 0.42, 3.8, hull, 0, 0.12, -2.35, root);
  box(0.68, 0.42, 0.7, hull, 0, 0.1, -4.25, root);
  const mainRotor = new THREE.Group(); mainRotor.position.y = 0.75; root.add(mainRotor);
  box(0.18, 0.06, 8.5, metal, 0, 0, 0, mainRotor);
  box(8.5, 0.06, 0.18, metal, 0, 0, 0, mainRotor);
  const tailRotor = new THREE.Group(); tailRotor.position.set(0.44, 0.2, -4.35); root.add(tailRotor);
  box(0.08, 1.5, 0.08, glow(0x25e6ff), 0, 0, 0, tailRotor);
  box(0.08, 0.08, 1.5, glow(0x25e6ff), 0, 0, 0, tailRotor);
  box(0.55, 0.17, 0.25, glow(0xff2448), -1.05, 0.15, 0.2, root);
  box(0.55, 0.17, 0.25, glow(0x25e6ff), 1.05, 0.15, 0.2, root);
  const spot = new THREE.SpotLight(0xeffbff, 1.2, 55, Math.PI / 7, 0.4, 1.4);
  spot.position.set(0, -0.2, 0.4); spot.target.position.set(0, -18, 0.4); root.add(spot, spot.target);
  const x = Number.isFinite(options.x) ? options.x : player.x + rand(-85, 85);
  const z = Number.isFinite(options.z) ? options.z : player.z + rand(-85, 85);
  const y = Number.isFinite(options.y) ? options.y : 22;
  root.position.set(x, y, z); scene.add(root);
  const h = { root, mainRotor, tailRotor, x, y, z, hp: options.pilotable ? Number.POSITIVE_INFINITY : 380, spawnTime: state.time, cool: 1.5, phase: rand(0, 8), pilotable: !!options.pilotable, piloted: false };
  if (!options.pilotable) helicopters.push(h);
  return h;
}
function updateHelicopters(dt) {
  if (state.inPST || state.wanted < 5) {
    if (helicopters.length) clearHelicopters();
    state.heliWaveActive = false;
    return;
  }
  if (!state.heliWaveActive) {
    makeHelicopter(); makeHelicopter();
    state.heliWaveActive = true;
  }
  for (let i = helicopters.length - 1; i >= 0; i--) {
    const h = helicopters[i], d = dist(h, player);
    if (h.hp <= 0 || d > 320 || state.time - h.spawnTime > 60 || !state.wanted) {
      scene.remove(h.root); helicopters.splice(i, 1); continue;
    }
    const a = Math.atan2(player.x - h.x, player.z - h.z);
    const speed = d > 20 ? 13 : 7;
    h.x += Math.sin(a) * speed * dt; h.z += Math.cos(a) * speed * dt;
    h.y = 21 + Math.sin(state.time * 2 + h.phase) * 1.2;
    h.root.position.set(h.x, h.y, h.z); h.root.rotation.y = a;
    h.mainRotor.rotation.y += dt * 30; h.tailRotor.rotation.z += dt * 36;
    h.cool -= dt;
    if (d < 26 && h.cool <= 0) {
      h.cool = 2.2;
      if (state.inPST) continue;
      hurt(player.car ? 7 : 10);
    }
  }
}

const CIVIL_HELIPAD = { x: 330, z: 330, top: 12, radius: 11 };
let playerHelicopter = null;
function buildCivilHelipad() {
  const { x, z, top } = CIVIL_HELIPAD;
  box(24, 0.8, 24, lit(0x293953), x, top - 0.4, z);
  [-9, 9].forEach(dx => [-9, 9].forEach(dz => box(0.65, top - 0.8, 0.65, lit(0x192a42), x + dx, (top - 0.8) / 2, z + dz)));
  box(18, 0.08, 0.28, glow(0x25e6ff), x, top + 0.05, z);
  box(0.28, 0.08, 18, glow(0x25e6ff), x, top + 0.05, z);
  // H-shaped landing mark, kept simple and visible from the air.
  box(1.0, 0.06, 5.2, lit(0xeaf7ff), x - 2.2, top + 0.11, z);
  box(1.0, 0.06, 5.2, lit(0xeaf7ff), x + 2.2, top + 0.11, z);
  box(5.2, 0.06, 0.9, lit(0xeaf7ff), x, top + 0.11, z);
  [0, 1, 2, 3].forEach(i => {
    const a = i * Math.PI / 2;
    const edge = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.12, 0.22), glow(0xffd34d));
    edge.position.set(x + Math.cos(a) * 10.1, top + 0.08, z + Math.sin(a) * 10.1);
    edge.rotation.y = -a; scene.add(edge); preWorld.add(edge);
  });
  rooftops.push({ minX: x - 12, maxX: x + 12, minZ: z - 12, maxZ: z + 12, h: top, surfaceY: top, x, z });
  buildings.push({ minX: x - 12, maxX: x + 12, minZ: z - 12, maxZ: z + 12, h: top });
  const titleTexture = canvasTexture(512, 96, ctx => {
    ctx.fillStyle = '#071225'; ctx.fillRect(0, 0, 512, 96);
    ctx.strokeStyle = '#25e6ff'; ctx.lineWidth = 8; ctx.strokeRect(5, 5, 502, 86);
    ctx.fillStyle = '#effaff'; ctx.font = 'bold 42px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('CIVIL HELIPAD', 256, 49);
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(8, 1.5), new THREE.MeshBasicMaterial({ map: titleTexture, side: THREE.DoubleSide }));
  sign.position.set(x, top + 2.6, z + 10.4); scene.add(sign); preWorld.add(sign);
  playerHelicopter = makeHelicopter({ x, z, y: top + 1.1, pilotable: true });
  playerHelicopter.root.rotation.y = Math.PI;
}
function boardCivilianHelicopter() {
  if (!playerHelicopter || player.heli || player.car) return;
  if (Math.hypot(player.x - CIVIL_HELIPAD.x, player.z - CIVIL_HELIPAD.z) > 7 || Math.abs(player.y - CIVIL_HELIPAD.top) > 2.5) return toast('CLIMB TO THE CIVIL HELIPAD FIRST · USE YOUR JUMP GADGET');
  player.heli = playerHelicopter; playerHelicopter.piloted = true;
  player.x = playerHelicopter.x; player.z = playerHelicopter.z; player.y = playerHelicopter.y - 0.9; player.vy = 0;
  state.yaw = playerHelicopter.root.rotation.y + Math.PI; player.yaw = state.yaw;
  hero.root.visible = false; release(); toast('HELICOPTER READY · WASD FLY · A/D TURN · SPACE UP · CTRL DOWN');
}
function exitCivilianHelicopter() {
  const h = player.heli; if (!h) return;
  const onPad = Math.hypot(h.x - CIVIL_HELIPAD.x, h.z - CIVIL_HELIPAD.z) <= 7 && Math.abs(h.y - (CIVIL_HELIPAD.top + 1.1)) < 1.6;
  const onGround = h.y <= 3.2;
  if (!onPad && !onGround) return toast('LAND ON THE HELIPAD OR CLEAR GROUND BEFORE EXITING');
  player.x = h.x + 3.8; player.z = h.z; player.y = onPad ? CIVIL_HELIPAD.top : 0; player.vy = 0;
  player.onRoof = onPad; player.roofBoosting = false; player.heli = null; h.piloted = false;
  hero.root.position.set(player.x, player.y, player.z); hero.root.visible = true; toast('LEFT HELICOPTER');
}
function updatePlayerHelicopter(dt) {
  const h = player.heli; if (!h) return;
  const turn = down('KeyD') - down('KeyA');
  h.root.rotation.y += turn * 1.45 * dt;
  const forward = down('KeyW') - down('KeyS');
  const speed = down('ShiftLeft', 'ShiftRight') ? 34 : 19;
  h.x += Math.sin(h.root.rotation.y) * forward * speed * dt;
  h.z += Math.cos(h.root.rotation.y) * forward * speed * dt;
  h.y += (down('Space') - down('ControlLeft', 'ControlRight')) * 15 * dt;
  h.x = clamp(h.x, -ISLAND + 18, ISLAND - 18);
  h.z = clamp(h.z, -ISLAND + 18, ISLAND - 18);
  h.y = clamp(h.y, 2.4, 115);
  h.root.position.set(h.x, h.y, h.z);
  h.mainRotor.rotation.y += dt * 30; h.tailRotor.rotation.z += dt * 36;
  player.x = h.x; player.z = h.z; player.y = h.y - 0.9; player.vy = 0;
  state.yaw = h.root.rotation.y + Math.PI; player.yaw = state.yaw;
}

function spawnBankRaid() {
  const bank = interiors.filter(o => o.kind === 2).sort((a, b) => Math.hypot((a.minX + a.maxX) / 2 - player.x, (a.minZ + a.maxZ) / 2 - player.z) - Math.hypot((b.minX + b.maxX) / 2 - player.x, (b.minZ + b.maxZ) / 2 - player.z))[0];
  if (!bank) {
    for (let i = 0; i < 12; i++) makeOfficer(player.x + rand(-18, 18), player.z + rand(-18, 18), null, i % 3 === 0);
    return;
  }
  const cx = (bank.minX + bank.maxX) / 2, cz = (bank.minZ + bank.maxZ) / 2;
  for (let i = 0; i < 14; i++) {
    let x, z;
    if (i < 6) {
      x = i % 2 ? bank.maxX + 7 : bank.minX - 7;
      z = bank.minZ + 6 + (Math.floor(i / 2) / 2) * Math.max(1, bank.maxZ - bank.minZ - 12);
    } else {
      z = i % 2 ? bank.maxZ + 7 : bank.minZ - 7;
      x = bank.minX + 6 + (Math.floor((i - 6) / 2) / 3) * Math.max(1, bank.maxX - bank.minX - 12);
    }
    if (inWater(x, z)) { x = cx + (x < cx ? -18 : 18); z = cz + (z < cz ? -18 : 18); }
    makeOfficer(x, z, null, i % 3 === 0);
  }
  for (let i = 0; i < 3; i++) {
    const a = Math.PI * 2 * i / 3;
    makeCar('patrol', cx + Math.cos(a) * 42, cz + Math.sin(a) * 42, a + Math.PI, true);
  }
}
function removeOfficer(o) { scene.remove(o.fig.root); people.splice(people.indexOf(o), 1); }
function deploy(c) {
  if (c.occupants) c.occupants.forEach(o => c.root.remove(o.root));
  c.occupants = [];
  for (let i = 0; i < c.crew; i++) {
    const s = i ? -1 : 1, spot = { x: c.x + Math.cos(c.yaw) * 2.2 * s, z: c.z - Math.sin(c.yaw) * 2.2 * s };
    const ok = !inWater(spot.x, spot.z);
    makeOfficer(ok ? spot.x : c.x, ok ? spot.z : c.z, c);
  }
  c.out += c.crew; c.crew = 0; c.speed = 0;
}
// after an officer falls: if nobody who knows you is left, the police lose you completely
function checkWitnesses() {
  const reach = state.wanted ? 70 : ALERT_RADIUS;
  const alive = officers().some(o => dist(o, player) < reach);
  const manned = cars.some(c => c.type === 'patrol' && c.ai && c.crew > 0 && dist(c, player) < reach);
  if (!alive && !manned) {
    state.wanted = 0; state.arrest = 0;
    return toast('NO WITNESSES. THE POLICE LOST YOU. DARK STARS: ' + state.dark);
  }
  addWanted(1);
}
function policeDown(count) { state.dark += count; checkWitnesses(); }
function resetPolice() {
  officers().concat(people.filter(p => p.cop && p.hp <= 0)).forEach(o => { if (o.car) removeOfficer(o); });
  cars.forEach(c => { if (c.type === 'patrol') { c.out = 0; c.crew = 2; c.empty = 0; if (c.ai) placeTraffic(c); setCarOccupants(c); } });
}
function updateOfficers(dt) {
  let grabbing = false;
  for (const o of people.filter(p => p.cop)) {
    if (o.hp <= 0) {
      o.down -= dt;
      if (o.down > 0) continue;
      if (o.car) { removeOfficer(o); continue; }
      resetWalker(o); o.hp = o.armoredCop ? 340 : 70; o.headHits = 0; o.fig.root.visible = true; continue;
    }
    const d = dist(o, player), chasing = state.wanted > 0 && d < (o.armoredCop ? 70 : 45);
    let goal = null, pace = 0;
    if (chasing) {
      o.yaw = Math.atan2(player.x - o.x, player.z - o.z);
      const reach = player.car ? 3.4 : 2;
      if (d > reach - 0.4) { goal = player; pace = 6.5; }
      if (d < reach && player.y < 1 && (!player.car || Math.abs(player.car.speed) < 3)) grabbing = true;
      o.cool -= dt;
      if (state.wanted > 1 && d < (o.armoredCop ? 34 : 25) && d > 3 && o.cool <= 0) { o.cool = rand(0.9, 1.8) - state.wanted * 0.1; audio.tone(o.armoredCop ? 150 : 200, 0.06, 0.05); hurt(o.armoredCop ? (player.car ? 7 : 9) : (player.car ? 2 : 4)); }
    } else if (o.car) {
      if (dist(o, o.car) < 3 || dist(o, o.car) > 70 || !o.car.ai) {
        if (o.car.ai) o.car.crew++;
        o.car.out--; removeOfficer(o); continue;
      }
      o.yaw = Math.atan2(o.car.x - o.x, o.car.z - o.z); goal = o.car; pace = 5;
    } else pace = o.speed;
    const old = { x: o.x, z: o.z };
    o.x += Math.sin(o.yaw) * pace * dt; o.z += Math.cos(o.yaw) * pace * dt;
    const bumped = collide(o, 0.5);
    if (inWater(o.x, o.z)) { Object.assign(o, old); o.yaw += Math.PI * rand(0.5, 1.5); }
    else if (bumped && !goal) o.yaw += Math.PI * rand(0.5, 1.5);
    if (player.car && Math.abs(player.car.speed) > 8 && dist(o, player) < 2.6) hitPerson(o, 80);
    if (o.hp <= 0 || !people.includes(o)) continue;
    o.fig.root.position.set(o.x, 0, o.z); o.fig.root.rotation.y = o.yaw;
    animatePerson(o.fig, dt, pace * 1.8, chasing);
  }
  state.arrest = grabbing ? state.arrest + dt : 0;
  if (grabbing) toast('AN OFFICER IS GRABBING YOU! GET AWAY!');
  if (state.arrest > 1.6) arrested();
}

// ---------- court, jail and prison ----------
function openScreen(id) {
  state.over = true; release(); audio.mute(true);
  $(id).classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
}
function arrested() {
  clearDoorCinematic();
  const stars = state.wanted;
  state.court = { stars, fine: stars * 100 }; state.wanted = 0; state.arrest = 0;
  leaveCar(); showCourt(); saveGame();
}
// 1 second per unpaid dollar (30 minimum). Over 100 seconds is served in Prison.
const sentenceFor = unpaid => ({ seconds: Math.max(30, Math.ceil(unpaid)), place: 'JAIL' });
function showCourt() {
  openScreen('courtScreen');
  const { stars, fine } = state.court, most = Math.floor(Math.min(state.cash, fine) / 10) * 10;
  $('judgeText').textContent = 'You were arrested with ' + stars + '★. Your fine is $' + fine + '. Your bag contents are retained during detention; you can still use your weapons inside. How much will you pay? Up to $100 means Jail (1 second per unpaid dollar, 30-second minimum). Over $100 means Prison (also 1 second per unpaid dollar).';
  Object.assign($('paySlider'), { max: most, value: most });
  updateCourt();
}
function updateCourt() {
  const paid = Number($('paySlider').value) || 0, unpaid = state.court.fine - paid, s = sentenceFor(unpaid);
  $('payInfo').textContent = 'Paying $' + paid + ' of $' + state.court.fine + (unpaid ? ' · unpaid $' + unpaid : '');
  const destination = s.seconds > 100 ? 'PRISON' : 'JAIL';
  $('verdictBtn').textContent = unpaid ? 'GO TO ' + destination + ' (' + s.seconds + 's)' + (paid ? ' AND PAY $' + paid : '') : 'PAY $' + paid + ' AND WALK FREE';
}
function verdict(paid) {
  if (!state.court) return;
  paid = clamp(paid, 0, Math.min(state.cash, state.court.fine));
  const unpaid = state.court.fine - paid;
  addCash(-paid); state.court = null;
  if (!unpaid) { walkFree(); return toast('FINE PAID. YOU ARE FREE.'); }
  const s = sentenceFor(unpaid);
  state.jail = { place: s.place, left: s.seconds, total: s.seconds, timeServed: 0, weapon: player.weapon, bagRetained: true }; enterJail(); saveGame();
}
// Larger, enclosed detention compounds. PRISON is branded PRISON in the HUD.
const ARENAS = {
  JAIL: { x: 1000, z: 0, half: 34, wall: 7, inmates: 8, guards: 6, hit: 5, floor: 0x6f716f },
  PRISON: { x: 1180, z: 0, half: 70, wall: 10, inmates: 24, guards: 14, hit: 7, floor: 0x6b665c }
};
function arenaSolid(w, h, d, x, y, z, color = 0x626b86) {
  box(w, h, d, lit(color), x, y, z);
  buildings.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, h });
}
function jailSign(text, x, y, z, w = 7) {
  const tex = canvasTexture(512, 96, g => {
    g.fillStyle = '#e8e6dc'; g.fillRect(0, 0, 512, 96);
    g.strokeStyle = '#23262b'; g.lineWidth = 8; g.strokeRect(4, 4, 504, 88);
    g.fillStyle = '#23262b'; g.font = 'bold 48px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 256, 50, 470);
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.19), new THREE.MeshBasicMaterial({ map: tex }));
  m.position.set(x, y, z); scene.add(m);
  const back = new THREE.Mesh(m.geometry, m.material); // readable from the other side too
  back.position.set(x, y, z - 0.03); back.rotation.y = Math.PI; scene.add(back);
}
function detentionKit(ox, oz) {
  const CONCRETE = 0x9a9b95, BLOCK = 0xc2c0b2, STEEL = 0x8d949c, DARK = 0x3b3f45, BLUE = 0x3f5873, WHITE = 0xdcdcd4;
  const prop = (w, ht, d, x, y, z, c) => box(w, ht, d, lit(c), ox + x, y, oz + z);
  const solid = (w, ht, d, x, z, c) => arenaSolid(w, ht, d, ox + x, ht / 2, oz + z, c);
  const floor = (w, d, x, z, c, y = 0.04) => prop(w, 0.04, d, x, y, z, c);
  const sign = (text, x, y, z, w) => jailSign(text, ox + x, y, oz + z, w);
  // painted block wall with a dark lower stripe
  const room = (w, d, x, z) => { solid(w, 3.2, d, x, z, BLOCK); prop(w + 0.04, 0.7, d + 0.04, x, 0.36, z, BLUE); };
  // run of steel bars along x or z, with one collision box for the whole run
  const bars = (x1, z1, x2, z2, ht = 3.2) => {
    const len = Math.hypot(x2 - x1, z2 - z1), alongX = z1 === z2, cx = (x1 + x2) / 2, cz = (z1 + z2) / 2, n = Math.max(1, Math.round(len / 0.45));
    for (let i = 0; i <= n; i++) prop(0.09, ht, 0.09, x1 + (x2 - x1) * i / n, ht / 2, z1 + (z2 - z1) * i / n, STEEL);
    [0.15, ht * 0.55, ht].forEach(y => prop(alongX ? len : 0.14, 0.12, alongX ? 0.14 : len, cx, y, cz, DARK));
    buildings.push({ seeThrough: true, minX: ox + cx - (alongX ? len / 2 : 0.12), maxX: ox + cx + (alongX ? len / 2 : 0.12), minZ: oz + cz - (alongX ? 0.12 : len / 2), maxZ: oz + cz + (alongX ? 0.12 : len / 2), h: ht });
  };
  const table = (x, z) => {
    solid(2.2, 0.9, 1.1, x, z, STEEL);
    [-1.1, 1.1].forEach(dz => prop(2.2, 0.14, 0.45, x, 0.55, z + dz, DARK));
  };
  return { CONCRETE, BLOCK, STEEL, DARK, BLUE, WHITE, prop, solid, floor, sign, room, bars, table };
}
// Areas with a ceiling, relative to each facility centre. The Prison yard (z 0 to 52) stays open to the sky.
const CEILINGS = {
  JAIL: { h: 6.5, areas: [[-34, 34, -34, 34]] },
  PRISON: { h: 7.5, areas: [[-70, 70, -70, 0], [-70, 70, 52, 70]] }
};
function ceilingAt(x, z) {
  if (state.inPropertyHideout && x > PROPERTY_HIDEOUT.bounds.minX && x < PROPERTY_HIDEOUT.bounds.maxX && z > PROPERTY_HIDEOUT.bounds.minZ && z < PROPERTY_HIDEOUT.bounds.maxZ) return 7.7;
  const c = CEILINGS[state.facility];
  if (!c) return !state.facility && interiors.some(o => x > o.minX && x < o.maxX && z > o.minZ && z < o.maxZ) ? LOBBY : Infinity;
  const a = ARENAS[state.facility], rx = x - a.x, rz = z - a.z;
  return c.areas.some(([x1, x2, z1, z2]) => rx >= x1 && rx <= x2 && rz >= z1 && rz <= z2) ? c.h : Infinity;
}
function buildCeiling(name) {
  const { x: ox, z: oz } = ARENAS[name], { h, areas } = CEILINGS[name];
  areas.forEach(([x1, x2, z1, z2]) => {
    const w = x2 - x1, d = z2 - z1, cx = ox + (x1 + x2) / 2, cz = oz + (z1 + z2) / 2;
    // unlit materials so the underside stays readable, and no shadow so the rooms are not blacked out
    box(w, 0.3, d, glow(0x5d6064), cx, h + 0.15, cz).castShadow = false;
    for (let x = x1 + 6; x < x2; x += 8) box(0.35, 0.25, d, glow(0x44474b), ox + x, h - 0.1, cz);
    for (let x = x1 + 10; x < x2 - 2; x += 12) for (let z = z1 + 5; z < z2 - 2; z += 10) {
      box(2.6, 0.08, 1, glow(0xf4f6e8), ox + x, h - 0.04, oz + z);
      halo(0xfff6dc, 3, ox + x, h - 0.3, oz + z, scene, 0.35);
    }
  });
}
// The Prison: three two-tier cell blocks, an open yard, and a covered front wing.
function buildStatePrison(ox, oz, h, wall) {
  const { CONCRETE, BLOCK, STEEL, DARK, BLUE, WHITE, prop, solid, floor, sign, room, bars, table } = detentionKit(ox, oz);
  const H = CEILINGS.PRISON.h;
  const upper = (w, d, x, z) => prop(w, H - 3.2, d, x, (H + 3.2) / 2, z, CONCRETE); // wall above head height, up to the ceiling

  // ---- cell blocks ----
  floor(140, 70, 0, -35, 0x85867f);
  [['CELL BLOCK A', -42], ['CELL BLOCK B', 0], ['CELL BLOCK C', 42]].forEach(([name, c]) => {
    [-1, 1].forEach(side => {
      const outer = c + side * 19, front = c + side * 12;
      room(0.4, 56, outer, -40);
      for (let i = 0; i <= 7; i++) room(7, 0.35, c + side * 15.5, -68 + i * 8);
      for (let i = 0; i < 7; i++) {
        const z = -68 + i * 8, m = c + side * 16.5;
        bars(front, z, front, z + 2.6); bars(front, z + 5.4, front, z + 8);
        // bunk, mattress, pillow, toilet and sink
        [0.6, 2.0].forEach(y => { prop(3.2, 0.14, 1.5, m, y, z + 1.2, STEEL); prop(2.9, 0.18, 1.35, m, y + 0.16, z + 1.2, 0x55604f); prop(0.6, 0.16, 1.1, m + side * 1.1, y + 0.32, z + 1.2, WHITE); });
        prop(0.9, 0.55, 0.8, c + side * 18, 0.3, z + 6.8, STEEL); prop(0.4, 0.25, 0.7, c + side * 18.5, 1.2, z + 6.8, STEEL);
        // upper tier cell front
        for (let k = 0.3; k < 8; k += 0.8) prop(0.09, 2.8, 0.09, front, 5.15, z + k, STEEL);
      }
      // walkway and railing for the upper tier
      prop(8.4, 0.25, 56, c + side * 14.8, 3.6, -40, DARK);
      prop(0.1, 0.1, 56, c + side * 10.7, 4.8, -40, 0xd8b21f);
      for (let z = -68; z <= -12; z += 4) prop(0.1, 1.1, 0.1, c + side * 10.7, 4.25, z, 0xd8b21f);
    });
    [-56, -42, -28].forEach(z => table(c, z));
    // front of the block: barred wall with a wide sliding gate
    bars(c - 19, -12, c - 3.5, -12); bars(c + 3.5, -12, c + 19, -12);
    upper(38, 0.4, c, -12);
    sign(name, c, 4.4, -11.7, 9);
    prop(4, 2, 0.2, c, 2.8, -67.8, 0x15171a); prop(3.6, 1.65, 0.05, c, 2.8, -67.65, 0x4b7fa8);
  });
  // workshop benches in the cross corridor
  [-52, -32, 32, 52].forEach(x => { solid(5, 1, 1.4, x, -7, 0x8a6a45); prop(0.7, 0.35, 0.5, x - 1.4, 1.2, -7, 0xc23b32); prop(1.2, 0.2, 0.3, x + 1, 1.12, -7, STEEL); });
  sign('WORKSHOP', -42, 3.4, -9.5, 6); sign('LAUNDRY', 42, 3.4, -9.5, 6);
  // yard side of the housing building
  [[-62, 16], [-31, 18], [-11, 10], [11, 10], [31, 18], [62, 16]].forEach(([x, w]) => { room(w, 0.5, x, -0.25); upper(w, 0.5, x, -0.25); });
  upper(140, 0.4, 0, -0.2); sign('HOUSING', 0, 5.4, 0.15, 10);

  // ---- open yard ----
  floor(140, 52, 0, 26, 0x6b665c);
  const paint = (w, d, x, z) => floor(w, d, x, z, WHITE, 0.08);
  [-38, 38].forEach(c => {
    floor(30, 20, c, 23, 0x55585b, 0.06);
    [13, 33].forEach(z => paint(30, 0.2, c, z)); [-15, 0, 15].forEach(dx => paint(0.2, 20, c + dx, 23));
    [-1, 1].forEach(s => {
      solid(0.3, 3.4, 0.3, c + s * 15.6, 23, DARK); prop(0.15, 1.2, 1.9, c + s * 15.3, 3.5, 23, WHITE);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 6, 18), lit(0xd9631e)); rim.rotation.x = Math.PI / 2; rim.position.set(ox + c + s * 14.8, 3.1, oz + 23); scene.add(rim);
    });
    for (let i = 0; i < 3; i++) prop(14, 0.25, 0.8, c, 0.35 + i * 0.35, 38 + i * 0.9, STEEL); // bleachers
  });
  floor(18, 12, 0, 14, 0x4a4540, 0.07);
  [-6, 0, 6].forEach(x => {
    solid(0.8, 0.6, 2.4, x, 14, DARK); [-0.8, 0.8].forEach(dx => prop(0.12, 1.5, 0.12, x + dx, 0.75, 13.2, STEEL));
    prop(2.6, 0.1, 0.1, x, 1.5, 13.2, STEEL); [-1.15, 1.15].forEach(dx => prop(0.22, 0.8, 0.8, x + dx, 1.5, 13.2, 0x1d1f22));
  });
  [-60, -12, 24, 40].forEach(x => table(x, 47));
  [[-66, 47], [66, 47], [-20, 3], [20, 3]].forEach(([x, z]) => { solid(0.35, 11, 0.35, x, z, DARK); box(1.8, 0.5, 0.7, glow(0xfff4d0), ox + x, 11.2, oz + z); halo(0xfff0c8, 9, ox + x, 11.2, oz + z); });

  // ---- covered front wing: visitation, isolation, intake, chow hall ----
  floor(140, 18, 0, 61, 0xa59d88);
  [[-55.5, 15], [-30, 20], [-11.5, 9], [11.5, 9], [30, 20], [55.5, 15]].forEach(([x, w]) => { room(w, 0.5, x, 52.25); upper(w, 0.5, x, 52.25); });
  upper(140, 0.4, 0, 52.2); sign('INTAKE', 0, 5.4, 51.85, 8);
  solid(14, 1.1, 0.8, -57, 68, BLUE); for (let x = -63; x <= -51; x += 3) prop(0.1, 1.5, 1.2, x, 1.85, 68, DARK);
  sign('VISITATION', -57, 3.4, 69.8, 7);
  for (let x = -45; x <= -21; x += 6) { room(0.35, 3.8, x, 68.1); if (x < -21) { bars(x, 66.4, x + 2, 66.4); bars(x + 4, 66.4, x + 6, 66.4); prop(2.4, 0.4, 1, x + 3, 0.4, 69.3, STEEL); } }
  sign('ISOLATION', -33, 3.8, 66.3, 7);
  [28, 36, 44, 52, 60].forEach(x => table(x, 54.8));
  solid(30, 1.1, 0.9, 43, 68.8, STEEL); for (let x = 30; x <= 56; x += 2.6) prop(1.4, 0.1, 0.6, x, 1.18, 68.8, 0xb98b4a);
  sign('CHOW HALL', 43, 3.4, 69.8, 7);
  [-9, 9].forEach(x => bars(x, 63, x, 70, 4)); bars(-9, 63, -4, 63, 4); bars(4, 63, 9, 63, 4);
  solid(6, 1.2, 1.2, 17, 68, BLUE); sign('BOOKING', 17, 3.2, 69.8, 5);
  buildings.push({ minX: ox - 8, maxX: ox + 8, minZ: oz + h, maxZ: oz + h + 1.1, h: 4.5 }); // closed main gate

  // ---- razor wire above the yard walls ----
  const coil = new THREE.TorusGeometry(0.65, 0.05, 5, 12), wire = lit(0xcfd5da);
  for (let z = 0.5; z < 52; z += 1) [-h - 0.5, h + 0.5].forEach(x => { const m = new THREE.Mesh(coil, wire); m.position.set(ox + x, wall + 0.6, oz + z); m.rotation.x = 0.25; scene.add(m); });
}
// A realistic county jail, laid out in coordinates relative to the arena centre. The whole jail is under one ceiling.
function buildCountyJail(ox, oz, h, wall) {
  const { CONCRETE, BLOCK, STEEL, DARK, BLUE, WHITE, prop, solid, floor, sign, room, bars, table } = detentionKit(ox, oz);

  // ---- housing unit: seven cells along the back wall ----
  floor(44, 32, -12, -18, 0x8f918c);
  for (let i = 0; i <= 7; i++) room(0.35, 7, -34 + i * 6.2, -30.5);
  for (let i = 0; i < 7; i++) {
    const l = -34 + i * 6.2, c = l + 3.1;
    bars(l, -27, l + 1.9, -27); bars(l + 4.3, -27, l + 6.2, -27); // open sliding door in the middle
    prop(2.4, 0.12, 0.2, l + 5.4, 3.35, -26.8, DARK);
    // steel bunk bed, toilet and sink, small window
    [0.6, 2.0].forEach(y => { prop(1.5, 0.14, 3.2, l + 1.1, y, -31.8, STEEL); prop(1.35, 0.18, 2.9, l + 1.1, y + 0.16, -31.8, 0x55604f); prop(1.1, 0.16, 0.6, l + 1.1, y + 0.32, -32.9, WHITE); });
    [-33.4, -30.2].forEach(z => prop(0.12, 2.4, 0.12, l + 1.85, 1.2, z, DARK));
    prop(0.8, 0.55, 0.9, l + 5.2, 0.3, -32.9, STEEL); prop(0.7, 0.25, 0.4, l + 5.2, 1.2, -33.5, STEEL);
    prop(1.4, 0.8, 0.12, c, 2.5, -33.85, 0xaecbe0); [-0.35, 0, 0.35].forEach(dx => prop(0.07, 0.8, 0.07, c + dx, 2.5, -33.74, DARK));
    sign('CELL ' + (i + 1), c, 3.65, -26.85, 2.2);
  }
  // ---- dayroom ----
  [-27, -18, -9, 0].forEach(x => table(x, -18));
  solid(0.6, 1.3, 3.4, -33.4, -17, DARK); // phone bank
  [-18, -17, -16].forEach(z => prop(0.2, 0.55, 0.35, -33.0, 1.7, z, 0x1d1f22));
  prop(3.6, 1.9, 0.2, -13, 2.6, -26.6, 0x15171a); prop(3.2, 1.55, 0.05, -13, 2.6, -26.47, 0x4b7fa8); // TV
  // dayroom front: block wall, barred windows and the unit door
  room(10, 0.5, -29, -2); bars(-24, -2, -14, -2); bars(-11, -2, 2, -2); room(8, 0.5, 6, -2);
  sign('HOUSING UNIT A', -12.5, 3.9, -1.9, 8);
  room(0.5, 13, 10, -27.5); room(0.5, 14, 10, -9); // east wall with a doorway to the service wing

  // ---- service wing: showers, medical, booking ----
  floor(23.5, 10, 22, -29, 0x7fa0a6);
  room(10, 0.5, 15, -23.5); room(9.5, 0.5, 29.2, -23.5);
  [14, 19, 24, 29].forEach(x => { room(0.25, 4, x + 2.4, -32); prop(0.12, 1.4, 0.12, x, 2.1, -33.7, STEEL); prop(0.45, 0.14, 0.45, x, 2.85, -33.5, STEEL); prop(0.7, 0.03, 0.7, x, 0.08, -32, DARK); });
  sign('SHOWERS', 22, 3.6, -23.2, 5);
  floor(23.5, 10, 22, -18, 0xc9cfcb);
  [-19.5, -15.5].forEach(z => { solid(3.4, 0.8, 1.5, 31, z, WHITE); prop(0.8, 0.25, 1.2, 32.2, 0.95, z, 0x8fc3d4); });
  solid(1, 2.2, 3, 33.2, -11.5, WHITE); prop(0.08, 0.9, 0.25, 32.65, 1.6, -11.5, 0xc23b32); prop(0.08, 0.25, 0.9, 32.65, 1.6, -11.5, 0xc23b32);
  room(9, 0.5, 14.7, -12.5); room(10.5, 0.5, 28.5, -12.5);
  sign('MEDICAL', 28, 3.6, -12.2, 5);
  // booking desk, holding cell and mugshot height chart
  solid(7, 1.25, 1.2, 17, -8, BLUE); prop(7.2, 0.14, 1.4, 17, 1.32, -8, WHITE);
  [15, 19].forEach(x => { prop(0.9, 0.6, 0.12, x, 1.75, -8.2, 0x15171a); });
  bars(25, -9, 25, -2); bars(25, -9, 29, -9); bars(31.5, -9, 34, -9); solid(6, 0.55, 0.8, 31, -3, STEEL);
  prop(0.15, 3, 3.4, 10.4, 1.5, -6, WHITE); for (let i = 0; i < 6; i++) prop(0.04, 0.07, 3.4, 10.5, 0.7 + i * 0.42, -6, 0x1d1f22);
  sign('BOOKING', 17, 2.7, -7.2, 5); sign('HOLDING', 30, 3.7, -8.9, 4);

  // ---- exercise yard ----
  floor(40, 19, -12, 12.5, 0x5f6264);
  const paint = (w, d, x, z) => floor(w, d, x, z, WHITE, 0.08);
  [4, 21].forEach(z => paint(18, 0.18, -20, z));
  [-29, -20, -11].forEach(x => paint(0.18, 17, x, 12.5));
  [[-29.8, 1], [-10.2, -1]].forEach(([x, s]) => {
    solid(0.3, 3.4, 0.3, x, 12.5, DARK); prop(0.15, 1.2, 1.9, x + s * 0.3, 3.5, 12.5, WHITE);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 6, 18), lit(0xd9631e)); rim.rotation.x = Math.PI / 2; rim.position.set(ox + x + s * 0.85, 3.1, oz + 12.5); scene.add(rim);
  });
  // weight pile
  floor(14, 11, 18, 10, 0x4a4540);
  [13, 18, 23].forEach(x => {
    solid(0.8, 0.6, 2.4, x, 9, DARK); [-0.8, 0.8].forEach(dx => prop(0.12, 1.5, 0.12, x + dx, 0.75, 8.2, STEEL));
    prop(2.6, 0.1, 0.1, x, 1.5, 8.2, STEEL); [-1.15, 1.15].forEach(dx => prop(0.22, 0.8, 0.8, x + dx, 1.5, 8.2, 0x1d1f22));
  });
  solid(0.15, 2.6, 0.15, 14, 14, STEEL); solid(0.15, 2.6, 0.15, 19, 14, STEEL); prop(5, 0.12, 0.12, 16.5, 2.6, 14, STEEL);
  [3, 15].forEach(z => table(26, z));
  // ---- visitation (west) and chow hall (east) beside the sally port ----
  floor(20, 8.5, -23, 29.5, 0x8d8674);
  room(7, 0.4, -29.5, 25.5); room(7, 0.4, -17, 25.5);
  solid(16, 1.1, 0.8, -23.5, 30, BLUE);
  for (let x = -31; x <= -16; x += 3) { prop(0.1, 1.5, 1.4, x, 1.85, 30, DARK); [28.8, 31.2].forEach(z => prop(0.8, 0.55, 0.8, x + 1.5, 0.3, z, STEEL)); }
  sign('VISITATION', -23.2, 3.4, 25.2, 6);
  floor(20, 8.5, 23, 29.5, 0xa59d88);
  [15.5, 20, 24.5].forEach(x => table(x, 28.5));
  solid(14, 1.1, 0.9, 23, 32.8, STEEL); for (let x = 18; x <= 28; x += 2) prop(1.3, 0.1, 0.6, x, 1.18, 32.8, 0xb98b4a);
  sign('CHOW HALL', 23, 3.4, 32.2, 6);
  // sally port: fenced lane to the main gate with an inner opening, and a control booth
  [-8, 8].forEach(x => bars(x, 26.5, x, 34, 4)); bars(-8, 26.5, -3.5, 26.5, 4); bars(3.5, 26.5, 8, 26.5, 4);
  for (let z = 26; z < 34; z += 1.6) floor(0.8, 0.8, 0, z, 0xd8b21f, 0.08);
  solid(3, 2.8, 3, 11.5, 31.5, BLOCK); prop(3.1, 0.9, 3.1, 11.5, 2.0, 31.5, 0x6fa3bd); prop(3.5, 0.25, 3.5, 11.5, 2.95, 31.5, DARK);
  sign('CONTROL', 11.5, 3.5, 29.9, 3);

  // the closed main gate
  buildings.push({ minX: ox - 5, maxX: ox + 5, minZ: oz + h, maxZ: oz + h + 1.1, h: 4.5 });

}
function buildArenas() {
  Object.entries(ARENAS).forEach(([name, a]) => {
    const { x, z, half: h, wall } = a, size = h * 2;
    const jail = name === 'JAIL', accent = jail ? 0x25e6ff : 0xff4d72;
    box(size, 1, size, lit(a.floor), x, -0.5, z);
    // High perimeter walls, with a proper secured vehicle/personnel gate.
    const wallColor = 0x9a9b95;
    arenaSolid(1.2, wall, size + 1, x - h - 0.5, wall / 2, z, wallColor);
    arenaSolid(1.2, wall, size + 1, x + h + 0.5, wall / 2, z, wallColor);
    arenaSolid(size + 1, wall, 1.2, x, wall / 2, z - h - 0.5, wallColor);
    const gateGap = jail ? 10 : 16;
    arenaSolid((size - gateGap) / 2, wall, 1.2, x - (gateGap / 2 + (size - gateGap) / 4), wall / 2, z + h + 0.5, wallColor);
    arenaSolid((size - gateGap) / 2, wall, 1.2, x + (gateGap / 2 + (size - gateGap) / 4), wall / 2, z + h + 0.5, wallColor);
    // Guard towers have roof caps and glowing beacon lights.
    [[-h, -h], [h, -h], [-h, h], [h, h]].forEach(([ox, oz]) => {
      arenaSolid(3, wall + 5, 3, x + ox, (wall + 5) / 2, z + oz, 0x303a55);
      box(4.1, 0.55, 4.1, lit(0x202a43), x + ox, wall + 5.2, z + oz);
      box(1.7, 0.14, 1.7, glow(accent), x + ox, wall + 5.58, z + oz);
      halo(accent, 8, x + ox, wall + 6, z + oz);
    });
    // Secure access gate across the central entrance opening.
    for (let k = -3; k <= 3; k++) {
      box(0.16, 4.4, 0.18, lit(0x151d31), x + k * (jail ? 1.15 : 2), 2.2, z + h + 0.05);
    }
    box(gateGap, 0.18, 0.18, glow(accent), x, 4.5, z + h + 0.05);

    if (jail) {
      buildCountyJail(x, z, h, wall);
    } else {
      buildStatePrison(x, z, h, wall);
    }
    buildCeiling(name);
    // Roofed watch posts and perimeter floodlights complete the enclosed silhouette.
    if (!jail) for (let i = -h + 6; i <= h - 6; i += (jail ? 12 : 18)) {
      box(0.25, wall + 1.8, 0.25, lit(0x303b55), x + i, (wall + 1.8) / 2, z - h - 0.1);
      box(1.25, 0.25, 1.25, glow(accent), x + i, wall + 1.0, z - h - 0.1);
    }
    const gateName = jail ? 'JAIL' : 'PRISON';
    const gateW = jail ? 15 : 24;
    box(gateW, 1.3, 0.4, lit(0x101a32), x, wall + 1.45, z + h + 0.3);
    box(gateW - 2, 0.14, 0.1, glow(accent), x, wall + 2.05, z + h + 0.53);
    const gateTex = canvasTexture(512, 96, g => {
      g.fillStyle = '#10182d'; g.fillRect(0, 0, 512, 96);
      g.strokeStyle = jail ? '#25e6ff' : '#ff4d72'; g.lineWidth = 6; g.strokeRect(4, 4, 504, 88);
      g.fillStyle = '#f2fbff'; g.font = 'bold 52px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(gateName, 256, 50, 480);
    });
    const gateSign = new THREE.Mesh(new THREE.PlaneGeometry(gateW - 1, 2.5), new THREE.MeshBasicMaterial({ map: gateTex }));
    gateSign.position.set(x, wall + 1.5, z + h + 0.53); scene.add(gateSign);
  });
}
const inmates = () => people.filter(p => p.inmate && p.facility === state.facility);
const facilityGuards = () => people.filter(p => p.guard && p.facility === state.facility);
function clearFacilityActors() {
  people.filter(p => p.facilityActor).forEach(removeOfficer);
}
function makeFacilityNpc(place, kind, x, z, shirt, pants, extra = {}) {
  const fig = makePerson(shirt, pants);
  fig.root.position.set(x, 0, z);
  const npc = { facilityActor: true, facility: place, kind, fig, x, z, yaw: rand(0, Math.PI * 2), hp: 100, cool: rand(0.5, 1.5), down: 0, speed: 1.5, ...extra };
  people.push(npc);
  return npc;
}
const GANGS = [
  { name: 'DOCK RATS', shirt: 0xffa43a },
  { name: 'NEON SERPENTS', shirt: 0x36d6c1 },
  { name: 'TIDEBREAKERS', shirt: 0xa57aff }
];
const GANG_ANGER = 10;
let gangTrialMarker = null;
function makeGangTrialMarker() {
  if (gangTrialMarker) return gangTrialMarker;
  gangTrialMarker = new THREE.Group();
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.9, 7, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xffc83d, transparent: true, opacity: 0.23, side: THREE.DoubleSide, depthWrite: false }));
  beam.position.y = 3.5; gangTrialMarker.add(beam);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.1, 8, 24), glow(0xffc83d));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.2; gangTrialMarker.add(ring);
  const crest = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), glow(0x25e6ff)); crest.position.y = 1.8; gangTrialMarker.add(crest);
  scene.add(gangTrialMarker); gangTrialMarker.visible = false;
  return gangTrialMarker;
}
function gangTrialPoints() {
  const a = ARENAS.PRISON;
  return [{ x: a.x - 50, z: a.z + 9 }, { x: a.x + 46, z: a.z + 32 }, { x: a.x - 25, z: a.z + 45 }];
}
function openGangRecruitment(npc) {
  state.gangRecruitName = npc.gangName;
  openService('gangRecruit', npc);
}
function beginGangTrial(name) {
  if (state.facility !== 'PRISON' || !state.running) return toast('INITIATION TRIALS ARE ONLY AVAILABLE INSIDE PRISON');
  if (state.gang === name) return toast('YOU ARE ALREADY A MEMBER OF ' + name);
  if (state.gangTrial) return toast('FINISH YOUR CURRENT GANG INITIATION FIRST');
  state.gangTrial = { gangName: name, index: 0, time: 180, points: gangTrialPoints() };
  const marker = makeGangTrialMarker();
  marker.position.set(state.gangTrial.points[0].x, 0, state.gangTrial.points[0].z);
  marker.visible = true;
  closeService();
  toast('INITIATION STARTED · VISIT 3 GANG MEET-UP SPOTS');
  updateHud();
}
function cancelGangTrial(message = 'GANG INITIATION CANCELLED') {
  state.gangTrial = null;
  if (gangTrialMarker) gangTrialMarker.visible = false;
  if (message) toast(message);
}
function updateGangTrial(dt) {
  const trial = state.gangTrial;
  if (!trial) return;
  if (state.facility !== 'PRISON' || state.inPST || state.jail && state.jail.left <= 0) return cancelGangTrial();
  trial.time -= dt;
  if (trial.time <= 0) return cancelGangTrial('INITIATION EXPIRED · ASK A RECRUITER TO TRY AGAIN');
  const point = trial.points[trial.index];
  if (gangTrialMarker) gangTrialMarker.rotation.y += dt * 0.8;
  if (Math.hypot(point.x - player.x, point.z - player.z) > 5.2) return;
  trial.index++;
  if (trial.index >= trial.points.length) {
    const joined = trial.gangName;
    state.gang = joined;
    state.gangTrial = null;
    if (gangTrialMarker) gangTrialMarker.visible = false;
    awardXP(250); saveGame(); updateHud();
    return toast('INITIATION COMPLETE · YOU JOINED ' + joined + ' · +250 XP');
  }
  const next = trial.points[trial.index];
  if (gangTrialMarker) gangTrialMarker.position.set(next.x, 0, next.z);
  toast('GANG TRIAL · CHECKPOINT ' + (trial.index + 1) + ' / ' + trial.points.length);
}
// Inmates stay peaceful until hit. A gang member brings the whole gang for 10 seconds; a loner fights until knocked out.
function provoke(p) {
  if (!p.gangName) { p.angry = Infinity; return; }
  if (!(p.angry > 0)) toast(p.gangName + ' ARE COMING FOR YOU · ' + GANG_ANGER + 's');
  inmates().filter(o => o.gangName === p.gangName && o.hp > 0).forEach(o => { o.angry = GANG_ANGER; });
}
function calmInmates() { inmates().forEach(p => { p.angry = 0; }); }
function spawnFacilityActors(place) {
  clearFacilityActors();
  const a = ARENAS[place];
  // Keep the NPC crowd in the usable exercise yard, outside the roofed blocks.
  for (let i = 0; i < a.inmates; i++) {
    let x = a.x + rand(-a.half + 7, a.half - 7);
    // half of the jail's inmates start in the dayroom, the rest in the yard
    const z = a.z + (place === 'PRISON' ? rand(2, a.half - 28) : i % 2 ? rand(-14, -6) : rand(2, 22));
    // unaffiliated Prison inmates hang around the cell block dayrooms
    const inBlock = place === 'PRISON' && i % 4 === 3;
    if (inBlock) x = a.x + [-42, 0, 42][i % 3] + rand(-8, 8);
    // In Prison three of every four inmates belong to a gang and wear its colour.
    const gang = place === 'PRISON' && i % 4 < 3 ? GANGS[i % 4] : null;
    makeFacilityNpc(place, 'inmate', x, inBlock ? a.z + rand(-52, -46) : z, gang ? gang.shirt : place === 'PRISON' ? 0x6a442a : 0xff7a1a, 0x24283a,
      { inmate: true, hp: 75, cool: rand(1.5, 3), speed: rand(1.4, 2.4), swing: 0, angry: 0, wander: 0, gangName: gang && gang.name });
  }
  for (let i = 0; i < a.guards; i++) {
    const side = i % 4, offset = (Math.floor(i / 4) + 1) * (place === 'PRISON' ? 11 : 6);
    const spots = [
      { x: a.x - a.half + 4, z: a.z - a.half + offset },
      { x: a.x + a.half - 4, z: a.z - a.half + offset },
      { x: a.x - a.half + offset, z: a.z + a.half - 6 },
      { x: a.x + a.half - offset, z: a.z + a.half - 6 }
    ];
    const spot = spots[side];
    makeFacilityNpc(place, 'guard', spot.x, spot.z, 0x233d70, 0x111a32,
      { guard: true, hp: 115, cool: rand(0.5, 1.4), startX: spot.x, startZ: spot.z, patrolIndex: i % 2, patrol: [
        { x: a.x - a.half + 5, z: a.z + 5 }, { x: a.x + a.half - 5, z: a.z + 5 },
        { x: a.x + a.half - 5, z: a.z + a.half - 12 }, { x: a.x - a.half + 5, z: a.z + a.half - 12 }
      ] });
  }
  // Gangs and the shady dealer are exclusive to PRISON, never the local Jail.
  if (place === 'PRISON') {
    const gangs = GANGS.map((g, i) => ({ ...g, x: a.x + [-a.half + 10, a.half - 10, 0][i], z: a.z + [8, 8, 27][i] }));
    gangs.forEach(g => makeFacilityNpc(place, 'recruiter', g.x, g.z, g.shirt, 0x20243a, { recruiter: true, gangName: g.name, hp: 100 }));
    makeFacilityNpc(place, 'dealer', a.x + a.half - 12, a.z + 42, 0x3c263f, 0x171625, { dealer: 'contraband', hp: 100 });
    makeFacilityNpc(place, 'dealer', a.x - 22, a.z + 45, 0x8b1e2d, 0x171625, { dealer: 'arms', hp: 100 });
    makeFacilityNpc(place, 'dealer', a.x + 12, a.z + 45, 0x2f6b45, 0x171625, { dealer: 'supplies', hp: 100 });
    spawnDonutGuard(a.x - 5, a.z + 50);
  }
}
function spawnDonutGuard(x, z) {
  const fig = makePerson(0xf2a629, 0x24314f, 0xe9bd91);
  fig.root.position.set(x, 0, z);
  const dough = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.14, 8, 20), lit(0x9a4f23));
  dough.rotation.x = Math.PI / 2; dough.position.set(0, 2.55, -0.02); fig.root.add(dough);
  const icing = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.075, 7, 20), glow(0xffc15c));
  icing.rotation.x = Math.PI / 2; icing.position.set(0, 2.62, -0.02); fig.root.add(icing);
  [-0.22, 0.08, 0.25].forEach((x, i) => box(0.08, 0.04, 0.05, glow([0xff4f93, 0x25e6ff, 0xffffff][i]), x, 2.68, 0.02, fig.root));
  people.push({ facilityActor: true, facility: 'PRISON', staticNPC: true, donutGuard: true, fig, x, z, yaw: 0, hp: 999 });
}
function spawnReleaseGuard() {
  if (!state.jail || !state.facility) return null;
  const existing = people.find(p => p.releaseGuard && p.facility === state.facility);
  if (existing) return existing;
  const a = ARENAS[state.facility];
  const targetZ = player.z - 5.5;
  const guardX = player.x + 7, guardZ = player.z + 3.5;
  const g = makeFacilityNpc(state.facility, 'release-guard', guardX, guardZ, 0x244a83, 0x111a32,
    { releaseGuard: true, hp: 999, startX: guardX, startZ: guardZ, speed: 0, cool: 999 });
  g.fig.root.position.set(g.x, 0, g.z);
  return g;
}
function openReleaseDialogue() {
  if (!state.jail || state.jail.left > 0) return;
  state.releaseScene = null;
  state.releaseDialogueOpen = true;
  state.paused = true; release(); audio.mute(true);
  if (document.pointerLockElement) document.exitPointerLock();
  const place = state.facility === 'PRISON' ? 'PRISON' : 'JAIL';
  $('releaseTitle').textContent = 'SENTENCE COMPLETED';
  $('releaseText').textContent = 'Your sentence is over. You are free to leave ' + place + '. Would you like to go now?';
  $('releaseScreen').classList.remove('hidden');
}
function closeReleaseDialogue(stay) {
  if (!state.releaseDialogueOpen) return;
  state.releaseDialogueOpen = false;
  $('releaseScreen').classList.add('hidden');
  if (stay) {
    if (state.jail) { state.jail.releaseReady = true; state.jail.releaseOfferShown = true; }
    state.paused = false; audio.mute(false); lockMouse();
    toast('THE RELEASE GUARD WILL WAIT HERE · PRESS F WHEN YOU ARE READY');
    saveGame();
  } else {
    state.paused = false; audio.mute(false);
    walkFree();
    toast('RELEASED · YOU ARE FREE');
  }
}
function startReleaseScene() {
  if (!state.jail || state.jail.left > 0 || state.releaseScene || state.releaseDialogueOpen) return;
  state.jail.left = 0;
  state.jail.releaseReady = true;
  const guard = spawnReleaseGuard();
  if (!guard) return;
  state.releaseScene = { phase: 'approach', guard, timer: 0 };
  toast('A GUARD IS COMING TO SPEAK WITH YOU');
}
function updateReleaseScene(dt) {
  const sceneState = state.releaseScene;
  if (!sceneState || sceneState.phase !== 'approach') return;
  const g = sceneState.guard;
  if (!g || !g.fig) { state.releaseScene = null; openReleaseDialogue(); return; }
  sceneState.timer += dt;
  const dx = player.x - g.x, dz = player.z - g.z, d = Math.hypot(dx, dz) || 1;
  g.yaw = Math.atan2(dx, dz);
  if (d > 2.6) {
    const old = { x: g.x, z: g.z };
    const step = Math.min(d - 2.4, 3.3 * dt);
    g.x += dx / d * step; g.z += dz / d * step;
    if (collide(g, 0.48)) Object.assign(g, old);
  }
  g.fig.root.position.set(g.x, 0, g.z); g.fig.root.rotation.y = g.yaw;
  animatePerson(g.fig, dt, d > 2.6 ? 4.2 : 0, false);
  // Briefly frame the approaching guard, then hold the view for dialogue.
  const targetYaw = Math.atan2(g.x - player.x, g.z - player.z);
  state.yaw += angleDiff(targetYaw, state.yaw) * Math.min(1, dt * 2.4);
  state.pitch += (0.32 - state.pitch) * Math.min(1, dt * 2.0);
  if (d <= 3.1 || sceneState.timer >= 8) {
    sceneState.phase = 'dialogue';
    openReleaseDialogue();
  }
}
function enterFacility(place, options = {}) {
  clearDoorCinematic();
  const a = ARENAS[place];
  if (!a) return;
  const carryAlert = !!state.facility && state.guardAlert;
  leaveCar(); release(); endMission();
  state.over = false; state.wanted = 0; clearHelicopters(); state.heliWaveActive = false; state.guardAlert = carryAlert;
  state.facility = place;
  if (state.jail) player.armor = 0;
  $('courtScreen').classList.add('hidden');
  Object.assign(player, { x: a.x, z: a.z + a.half - 12, y: 0, vy: 0, onRoof: false, roofBoosting: false, hp: Math.max(player.hp, 60), yaw: Math.PI });
  Object.assign(state, { yaw: 0, pitch: 0.55 });
  spawnFacilityActors(place);
  if (state.jail && state.jail.left <= 0) {
    spawnReleaseGuard();
    if (!state.jail.releaseOfferShown) startReleaseScene();
  }
  $('map').classList.add('hidden'); beacon.visible = false;
  $('facilityPanel').classList.remove('hidden');
  audio.mute(false); lockMouse(); updateHud(); renderBag();
  if (!options.silent) toast((options.transfer ? 'AUTOMATIC TRANSFER TO ' : 'WELCOME TO ') + (place === 'PRISON' ? 'PRISON' : 'JAIL') + (state.jail ? '. SENTENCE ACTIVE.' : '. F TO TALK TO LOCALS.'));
}
function enterJail() {
  const j = state.jail;
  if (!j) return;
  const mustTransfer = j.place === 'JAIL' && j.left > 100 && !j.transferCompleted;
  const savedFacility = ARENAS[state.facility] ? state.facility : (j.place || 'JAIL');
  const target = mustTransfer ? 'PRISON' : savedFacility;
  const transfer = mustTransfer;
  if (mustTransfer) { j.place = 'PRISON'; j.transferCompleted = true; }
  else if (j.place === 'PRISON') j.transferCompleted = true;
  enterFacility(target, { transfer });
  updateFacilityPanel();
}
function returnToCity() {
  if (activeSentence()) return toast('YOU CANNOT LEAVE WHILE YOUR SENTENCE IS ACTIVE');
  if (state.gangTrial) cancelGangTrial(null);
  if (state.jail && state.jail.left <= 0) finishExpiredSentenceForTeleport();
  clearFacilityActors();
  state.facility = null; state.guardAlert = false;
  player.weapon = hasBagWeapon(player.weapon) ? player.weapon : 0;
  Object.assign(player, { x: 4, z: 28, y: 0, vy: 0, hp: Math.max(player.hp, 60) });
  player.safe = { x: player.x, z: player.z };
  $('map').classList.remove('hidden'); beacon.visible = !!state.mission;
  updateFacilityPanel(); updateHud(); lockMouse();
  toast('BACK IN KAIRO ATOLL'); saveGame();
}
function transferToPrison() {
  if (!state.jail) return;
  const needsMove = state.facility !== 'PRISON';
  state.jail.place = 'PRISON'; state.jail.transferCompleted = true;
  if (needsMove) enterFacility('PRISON', { transfer: true });
}
function updateInmates(dt) {
  if (!state.facility) return;
  const a = ARENAS[state.facility];
  for (const p of inmates()) {
    if (p.hp <= 0) {
      p.down -= dt;
      if (p.down <= 0) { p.hp = 75; p.cool = 1.5; p.fig.root.rotation.x = 0; p.fig.root.position.y = 0; }
      continue;
    }
    const d = dist(p, player), hostile = p.angry > 0;
    p.angry -= dt; p.cool -= dt; p.swing -= dt;
    let walk;
    if (hostile) {
      p.yaw = Math.atan2(player.x - p.x, player.z - p.z);
      walk = d > 1.6 ? (p.gangName ? 6 : 3.5) : 0;
    } else {
      // peaceful: stroll around the yard, pausing now and then
      p.wander -= dt;
      if (p.wander <= 0) { p.wander = rand(2, 5); p.yaw = rand(0, Math.PI * 2); p.idle = Math.random() < 0.35; }
      walk = p.idle || d < 2 ? 0 : p.speed * 0.6;
    }
    const old = { x: p.x, z: p.z };
    p.x += Math.sin(p.yaw) * walk * dt; p.z += Math.cos(p.yaw) * walk * dt;
    // keep inmates from stacking on top of each other
    inmates().forEach(o => { const g = dist(o, p); if (o !== p && o.hp > 0 && g < 1.1 && g > 0.01) { p.x += (p.x - o.x) / g * dt * 2; p.z += (p.z - o.z) / g * dt * 2; } });
    if (collide(p, 0.5) && !hostile) { Object.assign(p, old); p.yaw += Math.PI; }
    if (!hostile && (Math.abs(p.x - a.x) > a.half - 3 || Math.abs(p.z - a.z) > a.half - 3)) { Object.assign(p, old); p.yaw = Math.atan2(a.x - p.x, a.z - p.z); }
    if (hostile && d < 1.9 && p.cool <= 0 && player.y < 1) { p.cool = rand(1.2, 2.4); p.swing = 0.25; audio.tone(95, 0.09, 0.09); hurt(a.hit); }
    p.fig.root.position.set(p.x, 0, p.z); p.fig.root.rotation.y = p.yaw;
    animatePerson(p.fig, dt, walk * 1.8, p.swing > 0);
  }
}
function alertFacilityGuards() {
  if (!state.facility || state.guardAlert) return;
  state.guardAlert = true;
  facilityGuards().forEach(g => { g.cool = 0.25; });
  toast('FACILITY ALERT! ALL GUARDS ARE RESPONDING');
}
function updateFacilityGuards(dt) {
  if (!state.facility) return;
  for (const g of facilityGuards()) {
    if (g.hp <= 0) {
      g.down -= dt;
      if (g.down <= 0) {
        g.hp = 115; g.x = g.startX; g.z = g.startZ; g.cool = 1;
        g.fig.root.visible = true; g.fig.root.rotation.x = 0;
      }
      continue;
    }
    let pace = 1.4, goal = null;
    if (state.guardAlert) {
      const d = dist(g, player);
      g.yaw = Math.atan2(player.x - g.x, player.z - g.z);
      if (d > 1.65) { goal = player; pace = 6.2; }
      else {
        g.cool -= dt;
        if (g.cool <= 0 && player.y < 1) {
          g.cool = rand(0.65, 1.05);
          audio.tone(105, 0.08, 0.08);
          hurt(state.facility === 'PRISON' ? 10 : 8);
        }
      }
    } else if (g.patrol && g.patrol.length) {
      let target = g.patrol[g.patrolIndex % g.patrol.length];
      if (Math.hypot(target.x - g.x, target.z - g.z) < 2.5) {
        g.patrolIndex = (g.patrolIndex + 1) % g.patrol.length;
        target = g.patrol[g.patrolIndex];
      }
      g.yaw = Math.atan2(target.x - g.x, target.z - g.z); goal = target;
    }
    if (goal && pace) {
      const old = { x: g.x, z: g.z };
      g.x += Math.sin(g.yaw) * pace * dt; g.z += Math.cos(g.yaw) * pace * dt;
      if (collide(g, 0.5)) Object.assign(g, old);
    }
    g.fig.root.position.set(g.x, 0, g.z); g.fig.root.rotation.y = g.yaw;
    animatePerson(g.fig, dt, pace * 1.5, state.guardAlert);
  }
}
function facilityKO() {
  if (!state.facility) return;
  addCash(-500);
  const wasServingSentence = !!state.jail;
  if (state.jail) {
    state.jail.left += 45;
    state.jail.total = Math.max(state.jail.total || 0, state.jail.left);
  } else {
    state.jail = { place: state.facility, left: 75, total: 75, timeServed: 0, weapon: player.weapon, bagRetained: true };
  }
  player.hp = 70; player.armor = 0; player.vy = 0;
  state.guardAlert = false;
  calmInmates();
  const a = ARENAS[state.facility];
  player.x = a.x; player.z = a.z + a.half - 12;
  player.y = 0; player.safe = { x: player.x, z: player.z };
  if (state.jail.place === 'JAIL' && state.jail.left > 100 && !state.jail.transferCompleted) transferToPrison();
  updateFacilityPanel(); updateHud();
  toast('GUARD KO: $500 FINE' + (wasServingSentence ? ' · 45s EXTRA TIME' : ' · 75s DETENTION ORDERED'));
  saveGame();
}
function bailCost() {
  if (!state.jail) return 0;
  return Math.max(150, Math.ceil(state.jail.left * (state.jail.place === 'PRISON' ? 1.5 : 4)));
}
function payBail() {
  const j = state.jail;
  if (!j) return;
  if ((j.timeServed || 0) < 20) return toast('BAIL OPENS AFTER 20 SECONDS');
  const fee = bailCost();
  if (state.cash < fee) return toast('NOT ENOUGH CASH FOR BAIL · $' + fee);
  addCash(-fee); walkFree(); toast('BAIL PAID · $' + fee + ' · YOU ARE FREE');
}
function updateFacilityPanel() {
  const panel = $('facilityPanel');
  if (!panel) return;
  const anyTeleporter = (bag.items.jail_teleporter > 0) || (bag.items.prison_teleporter > 0);
  panel.classList.toggle('hidden', state.inPST || (!state.facility && !anyTeleporter));
  $('facilityLabel').textContent = state.facility ? (state.facility === 'PRISON' ? 'PRISON' : 'JAIL') + (state.jail ? ' · DETENTION' : ' · VISITING') : 'UNLOCKED TELEPORTERS';
  if (state.jail) {
    const left = Math.ceil(state.jail.left);
    const place = state.jail.place === 'PRISON' ? 'PRISON' : 'JAIL';
    $('facilityLabel').textContent = (state.facility === 'PRISON' ? 'PRISON' : state.facility) + ' · DETENTION';
    $('sentenceStatus').textContent = left > 0
      ? place + ' SENTENCE ' + left + 's · SERVED ' + Math.floor(state.jail.timeServed || 0) + 's'
      : 'SENTENCE COMPLETE · TALK TO THE RELEASE GUARD';
    const bail = $('earlyBailBtn'); bail.classList.remove('hidden');
    const wait = Math.max(0, 20 - (state.jail.timeServed || 0));
    bail.textContent = wait > 0 ? 'BAIL IN ' + Math.ceil(wait) + 's' : 'PAY BAIL $' + bailCost();
    bail.disabled = wait > 0 || state.jail.left <= 0;
    $('cityReturnBtn').classList.add('hidden');
  } else {
    $('sentenceStatus').textContent = state.facility ? 'VISITOR STATUS · PRESS F NEAR AN NPC' : 'USE A TELEPORTER TO VISIT A FACILITY';
    $('earlyBailBtn').classList.add('hidden');
    $('cityReturnBtn').classList.toggle('hidden', !state.facility);
  }
  $('teleportJailBtn').classList.toggle('hidden', !(bag.items.jail_teleporter > 0));
  $('teleportPrisonBtn').classList.toggle('hidden', !(bag.items.prison_teleporter > 0));
}
function updateFacility(dt) {
  if (!state.facility) return;
  if (!state.releaseScene) { updatePlayer(dt); updateInmates(dt); updateFacilityGuards(dt); }
  updateThings(dt);
  const j = state.jail;
  if (j && j.left > 0) {
    j.timeServed = (j.timeServed || 0) + dt;
    j.left = Math.max(0, j.left - dt);
    if (j.place === 'JAIL' && j.left > 100 && !j.transferCompleted) transferToPrison();
    if (j.left <= 0) startReleaseScene();
  }
  updateReleaseScene(dt);
  updateFacilityPanel();
}
function updateSentence(dt) { updateFacility(dt); updateGangTrial(dt); }
function walkFree() {
  clearDoorCinematic();
  clearFacilityActors();
  state.releaseScene = null; state.releaseDialogueOpen = false;
  $('releaseScreen').classList.add('hidden');
  $('map').classList.remove('hidden'); beacon.visible = !!state.mission;
  state.jail = state.court = null; state.facility = null; state.guardAlert = false;
  $('courtScreen').classList.add('hidden'); $('serviceScreen').classList.add('hidden');
  respawn(); updateFacilityPanel(); updateHud(); saveGame();
}
$('paySlider').addEventListener('input', updateCourt);

// ---------- collisions and effects ----------
function collide(e, r, isCar = false) {
  let hit = false;
  const isPlayer = e === player && !isCar;
  for (const b of buildings) {
    if (b.off || (isCar ? false : b.carOnly)) continue;
    if (isPlayer && player.roofBoosting && Number.isFinite(b.h) && e.y < b.h - 0.05) {
      continue; // rooftop boost phases through the building shell; roof landing is handled separately
    }
    if (b.minY) {
      if (!isPlayer) continue;
      const bodyTop = e.y + 2.45;
      if (bodyTop <= b.minY || e.y >= b.h - 0.05) continue;
    } else if (isPlayer && Number.isFinite(b.h) && e.y >= b.h - 0.05) {
      continue; // the player is above this wall/roof edge
    }
    if (e.x + r <= b.minX || e.x - r >= b.maxX || e.z + r <= b.minZ || e.z - r >= b.maxZ) continue;
    const o = [e.x + r - b.minX, b.maxX - e.x + r, e.z + r - b.minZ, b.maxZ - e.z + r];
    const k = o.indexOf(Math.min(...o));
    if (k === 0) e.x = b.minX - r; else if (k === 1) e.x = b.maxX + r; else if (k === 2) e.z = b.minZ - r; else e.z = b.maxZ + r;
    hit = true;
  }
  return hit;
}
const sparkGeo = new THREE.SphereGeometry(0.25, 6, 6);
function burst(x, y, z, color, n) {
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(sparkGeo, glow(color)); m.position.set(x, y, z); scene.add(m);
    sparks.push({ m, vx: rand(-9, 9), vy: rand(3, 13), vz: rand(-9, 9), life: rand(0.4, 0.9) });
  }
}
function wreck(car) {
  garage.delete(car);
  burst(car.x, 1, car.z, 0xff8a2a, 30); audio.tone(48, 0.6, 0.2, 'sawtooth');
  if (player.car === car) { leaveCar(); player.x = car.x; player.z = car.z; hurt(45); }
  else if (!(car.type === 'patrol' && car.crew)) { addCash(100, true); crime(car.x, car.z, 2); }
  const killed = car.type === 'patrol' && car.ai ? car.crew : 0;
  car.crew = 0;
  if (car.type === 'patrol') { people.filter(p => p.cop && p.car === car).forEach(p => { p.car = null; resetBeat(p); }); car.out = 0; car.crew = 2; }
  car.hp = car.maxHp; car.ai = true; car.speed = 0; placeTraffic(car); setCarOccupants(car);
  if (killed) policeDown(killed);
}
function damageCar(car, n) { car.hp -= n; if (car.hp <= 0) wreck(car); }

const bulletGeo = new THREE.SphereGeometry(0.15, 6, 6);
function attack() {
  if (player.car || player.heli || player.cool > 0) return;
  const held = bag.hotbar[selectedHotbar], heldItem = held && BAG_ITEMS[held];
  if (heldItem && heldItem.use && bag.items[held] > 0) { // left click uses food / medkits / ammo packs / etc.
    player.cool = 0.35; player.fire = false; keys.Fire = false; useBagItem(held); return;
  }
  const w = WEAPONS[player.weapon];
  if (w.ammo === 0) { player.cool = 0.5; return toast('OUT OF AMMO'); }
  player.cool = w.rate; player.yaw = state.yaw + Math.PI;
  if (!w.ammo) {
    audio.tone(120, 0.07, 0.08);
    const front = { x: player.x + Math.sin(player.yaw) * 1.5, z: player.z + Math.cos(player.yaw) * 1.5 };
    people.forEach(p => { if (p.hp > 0 && dist(p, front) < 2) hitPerson(p, w.dmg); });
    return;
  }
  w.ammo--; audio.tone(player.weapon === 2 ? 260 : 180, 0.08, 0.07); audio.hit(audio.ctx ? audio.ctx.currentTime : 0, 0.07, 0.12, 900, audio.sfx); shake = Math.min(1, shake + (player.weapon === 2 ? 0.07 : 0.14)); $('flash').classList.remove('on'); void $('flash').offsetWidth; $('flash').classList.add('on');
  // aim along the camera ray so shots go toward the crosshair
  const t = aimPoint(), from = { x: player.x - Math.sin(state.yaw), y: player.y + 1.8, z: player.z - Math.cos(state.yaw) };
  const spread = player.weapon === 2 ? 0.025 : state.aim || keys.KeyZ ? 0 : 0.006;
  const a = Math.atan2(t.x - from.x, t.z - from.z) + rand(-spread, spread);
  const rise = Math.atan2(t.y - from.y, Math.hypot(t.x - from.x, t.z - from.z)) + rand(-spread, spread);
  const m = new THREE.Mesh(bulletGeo, glow(0xfff3a0)); scene.add(m);
  bullets.push({ m, x: from.x, y: from.y, z: from.z, vx: Math.sin(a) * Math.cos(rise) * 120, vy: Math.sin(rise) * 120, vz: Math.cos(a) * Math.cos(rise) * 120, life: 0.8, dmg: w.dmg });
}
const inBuilding = (x, y, z) => buildings.some(o => !o.carOnly && !o.off && y < o.h && y >= (o.minY || 0) && x > o.minX && x < o.maxX && z > o.minZ && z < o.maxZ);
// which part of a person is at this spot: 'head', 'body' or nothing
function zone(p, x, y, z) {
  const d = Math.hypot(p.x - x, p.z - z);
  if (y >= 1.95 && y <= 2.75) return d < 0.45 ? 'head' : null;
  return y > 0 && y < 1.95 && d < 0.7 ? 'body' : null;
}
// the first thing under the crosshair
const view = { x: 0, y: 0, z: 1 };
function setView(x, y, z) { const n = Math.hypot(x, y, z) || 1; view.x = x / n; view.y = y / n; view.z = z / n; }
function aimPoint() {
  const o = camera.position, near = people.filter(p => !p.invulnerable && p.hp > 0 && dist(p, player) < 110);
  const start = Math.max(0.5, Math.hypot(o.x - player.x, o.z - player.z) + 1);
  let x, y, z;
  for (let d = start; d < 110; d += 0.25) {
    x = o.x + view.x * d; y = o.y + view.y * d; z = o.z + view.z * d;
    if (y <= 0 || near.some(p => zone(p, x, y, z)) || inBuilding(x, y, z)) break;
  }
  return { x, y, z };
}
function hitPerson(p, dmg, head) {
  if (p && p.invulnerable) {
    if (!p.hitNoticeAt || state.time - p.hitNoticeAt > 2.5) {
      toast('PRIVATE STORAGE ROBOT · DAMAGE DISABLED');
      p.hitNoticeAt = state.time;
    }
    burst(p.x, 1.9, p.z, 0x25e6ff, 4);
    hitMarker(false);
    return;
  }
  hitMarker(p.hp - dmg <= 0 || (head && !p.armoredCop));
  if (p.donutGuard || p.recruiter || p.dealer || p.releaseGuard || p.clerk) { toast('SERVICE NPC · USE F TO INTERACT'); return; }
  if (head && p.cop && p.armoredCop) {
    p.headHits = (p.headHits || 0) + 1;
    dmg = p.headHits >= 3 ? p.hp : 120;
    burst(p.x, 2.25, p.z, 0xff2448, 12);
    toast('ARMORED COP · HEADSHOT ' + Math.min(3, p.headHits) + '/3');
    audio.tone(980, 0.18, 0.12, 'triangle');
  } else if (head) { dmg = p.hp; burst(p.x, 2.25, p.z, 0xff2448, 12); toast('HEADSHOT!'); audio.tone(980, 0.18, 0.12, 'triangle'); }
  if (p.guard) {
    alertFacilityGuards(); p.hp -= dmg; burst(p.x, 1.5, p.z, 0xffc83d, 6);
    if (p.hp <= 0) { p.down = 10; p.fig.root.visible = false; toast('GUARD KNOCKED OUT · BACKUP STILL ACTIVE'); }
    return;
  }
  if (p.inmate) {
    p.hp -= dmg; p.cool = Math.max(p.cool, 0.6); burst(p.x, 1.6, p.z, 0xffc83d, 5);
    provoke(p);
    if (p.hp <= 0) { p.angry = 0; p.down = 8; p.fig.root.rotation.x = -1.5; p.fig.root.position.y = 0.4; toast('KNOCKOUT!'); }
    return;
  }
  if (p.cop) {
    p.hp -= dmg; burst(p.x, 1.5, p.z, 0xffc83d, 5);
    if (p.hp > 0) { if (!state.wanted) addWanted(1); return; }
    p.fig.root.visible = false; p.down = p.car ? 3 : 40;
    if (p.car) p.car.out--;
    addPickup('ammo', p.x, p.z, true);
    return policeDown(1);
  }
  p.hp -= dmg; p.flee = 8; p.yaw = Math.atan2(p.x - player.x, p.z - player.z);
  burst(p.x, 1.5, p.z, 0xffc83d, 5); crime(p.x, p.z);
  if (p.hp <= 0) { addPickup('cash', p.x, p.z, true); p.fig.root.visible = false; p.down = 12; }
}

// ---------- pickups and jobs ----------
const PICK_COLORS = { cash: 0x4dff9a, health: 0xff4f81, armor: 0x25e6ff, ammo: 0xffc83d,
  sealed_package: 0xff2e93, encrypted_chip: 0xa56bff, weapon_smg: 0xff9b42, bag_item: 0x7ff3ff };
const gemGeo = new THREE.OctahedronGeometry(0.65);
function addPickup(type, x, z, once = false, itemId = BAG_PICKUP_TYPES[type] || null) {
  const color = itemId && BAG_ITEMS[itemId] ? BAG_ITEMS[itemId].color : PICK_COLORS[type];
  let m;
  if (itemId === 'weapon_pistol' || itemId === 'weapon_smg') {
    m = createWeaponProp(itemId === 'weapon_smg' ? 'smg' : 'pistol');
    m.scale.setScalar(0.9); m.position.set(x, 0.85, z); m.rotation.x = 0.25;
    halo(color, 3.5, 0, 0.4, 0, m);
  } else {
    m = new THREE.Mesh(gemGeo, glow(color)); m.position.set(x, 1.1, z);
    halo(color, 3.5, 0, 0, 0, m);
  }
  scene.add(m);
  pickups.push({ type, itemId, x, z, m, once, wait: 0 });
}
const SIGNAL_CORE_SPOTS = [
  { id: 'northwest', x: -240, z: -240 }, { id: 'north', x: 0, z: -320 },
  { id: 'northeast', x: 240, z: -240 }, { id: 'west', x: -320, z: 80 },
  { id: 'east', x: 320, z: -80 }, { id: 'southwest', x: -240, z: 240 },
  { id: 'south', x: 80, z: 320 }, { id: 'southeast', x: 240, z: 240 }
];
function addSignalCore(id, x, z) {
  const core = new THREE.Group();
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.78, 0), glow(0x25e6ff));
  gem.position.y = 1.25; gem.rotation.set(0.3, 0.2, 0.15);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.055, 8, 24), glow(0xff3dba));
  ring.position.y = 1.25; ring.rotation.x = Math.PI / 2;
  core.add(gem, ring); halo(0x25e6ff, 4.4, 0, 1.25, 0, core, 0.82);
  core.position.set(x, 0, z); scene.add(core);
  pickups.push({ type: 'signal_core', itemId: null, x, z, m: core, once: true, wait: 0, signalCoreId: id });
}
const beacon = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.5, 40, 24, 1, true),
  new THREE.MeshBasicMaterial({ color: 0x25e6ff, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false }));
beacon.visible = false; scene.add(beacon);
function roadPoint(from, min, max) {
  const all = [];
  ROADS.forEach(x => ROADS.forEach(z => { const d = Math.hypot(x - from.x, z - from.z); if (d > min && d < max) all.push({ x, z }); }));
  return pick(all.length ? all : [{ x: 0, z: 0 }]);
}
function moveBeacon(p) { beacon.position.set(p.x, 18, p.z); beacon.visible = !!state.mission; }
const MISSION_ROTATION = ['courier', 'circuit', 'heat', 'harbor', 'signal', 'shuttle', 'express'];
const MISSION_PREVIEWS = {
  courier: { title: 'NOODLE COURIER', desc: 'Deliver the hot order before it goes cold.', reward: 700 },
  circuit: { title: 'BRIDGE CIRCUIT', desc: 'Hit four checkpoints around the bridges.', reward: 1200 },
  heat: { title: 'HOT PACKAGE', desc: 'Reach the drop while the Tide Patrol is watching.', reward: 1500 },
  harbor: { title: 'HARBOR SPRINT', desc: 'Race through five checkpoints across Kairo Atoll.', reward: 1850 },
  signal: { title: 'GRID TRACE', desc: 'Tag four city relay checkpoints to restore the signal.', reward: 2200 },
  shuttle: { title: 'ISLAND SHUTTLE', desc: 'Visit four passenger stops across the island.', reward: 2450 },
  express: { title: 'NIGHT SHIFT EXPRESS', desc: 'Complete a six-stop express delivery route.', reward: 3200 }
};
function openMissionOffer() {
  const kind = MISSION_ROTATION[state.jobs % MISSION_ROTATION.length];
  const preview = MISSION_PREVIEWS[kind];
  state.offeredMissionKind = kind;
  openService('missionOffer', null);
  $('serviceKicker').textContent = 'KAIRO ATOLL · JOB BOARD';
  $('serviceTitle').textContent = preview.title;
  $('serviceText').textContent = `${preview.desc} Estimated reward: $${preview.reward.toLocaleString('en-US')} plus career XP. Do you want to take this job?`;
  $('serviceButtons').innerHTML = `<button class="service-option" data-service-action="quest-accept"><span class="service-option-name">ACCEPT QUEST</span><span>START</span></button><button class="service-option" data-service-action="quest-decline"><span class="service-option-name">NOT NOW</span><span>DECLINE</span></button>`;
}
function acceptMissionOffer() {
  const kind = state.offeredMissionKind;
  if (!MISSION_PREVIEWS[kind]) return toast('JOB OFFER EXPIRED');
  state.questOfferDismissed = true;
  closeService();
  startMission(kind);
}
function declineMissionOffer() {
  state.questOfferDismissed = true;
  closeService();
  toast('JOB DECLINED · VISIT JUNO WHEN YOU ARE READY');
}
function startMission(acceptedKind = null) {
  const kind = MISSION_PREVIEWS[acceptedKind] ? acceptedKind : MISSION_ROTATION[state.jobs % MISSION_ROTATION.length];
  const m = state.mission = { kind, left: 1, time: 45, reward: 700, bonusTime: 18, elapsed: 0 };
  if (kind === 'courier') Object.assign(m, { title: 'NOODLE COURIER', text: 'Deliver the hot order before it goes cold.' });
  if (kind === 'circuit') Object.assign(m, { title: 'BRIDGE CIRCUIT', text: 'Hit 4 checkpoints. Each one adds time.', left: 4, reward: 1200, time: 35 });
  if (kind === 'heat') {
    Object.assign(m, { title: 'HOT PACKAGE', text: 'The patrol is onto you. Reach the drop with the package.', reward: 1500, time: 75 });
    addWanted(2);
  }
  if (kind === 'harbor') Object.assign(m, { title: 'HARBOR SPRINT', text: 'Race through 5 checkpoints across Kairo Atoll before the route closes.', left: 5, reward: 1850, time: 68, bonusTime: 12 });
  if (kind === 'signal') Object.assign(m, { title: 'GRID TRACE', text: 'Tag all 4 city relay checkpoints to restore the signal.', left: 4, reward: 2200, time: 82, bonusTime: 17 });
  if (kind === 'shuttle') Object.assign(m, { title: 'ISLAND SHUTTLE', text: 'Pick up the route and hit 4 passenger stops across the island.', left: 4, reward: 2450, time: 92, bonusTime: 18 });
  if (kind === 'express') Object.assign(m, { title: 'NIGHT SHIFT EXPRESS', text: 'Run a 6-stop express delivery route before the dispatch window closes.', left: 6, reward: 3200, time: 112, bonusTime: 16 });
  m.baseTime = m.time;
  m.quickLimit = m.baseTime + Math.max(0, m.left - 1) * (m.bonusTime || 0);
  moveBeacon(roadPoint(player, 130, 300)); toast('JOB STARTED: ' + m.title);
}
function endMission() { state.mission = null; beacon.visible = false; }
function updateMission(dt) {
  beacon.rotation.y += dt;
  if (state.cityEvent) return;
  const m = state.mission, d = Math.hypot(beacon.position.x - player.x, beacon.position.z - player.z);
  if (!m) { beacon.visible = false; return; }
  m.time -= dt; m.elapsed = (m.elapsed || 0) + dt;
  if (m.time <= 0) { toast('JOB FAILED'); return endMission(); }
  if (d > 6) return;
  audio.tone(660, 0.2, 0.1, 'sine');
  if (--m.left > 0) { m.time += m.bonusTime || 18; moveBeacon(roadPoint(player, 90, 220)); return toast(m.left + ' CHECKPOINTS LEFT'); }
  const quickLimit = m.quickLimit || m.baseTime || 45;
  const quickBonus = m.elapsed <= quickLimit * 0.7 ? Math.round(m.reward * 0.2) : 0;
  const finalReward = m.reward + quickBonus;
  addCash(finalReward, true); state.jobs++; ensureDailyState().jobs++;
  awardXP(100 + Math.round(m.reward / 10) + (quickBonus ? 100 : 0));
  toast('JOB DONE +$' + finalReward.toLocaleString('en-US') + (quickBonus ? ' · QUICK BONUS' : '') + ' · XP EARNED'); updateCareerHud(); saveGame(); endMission();
}

// ---------- update ----------
const keys = {};
const JUMP_COOLDOWN_SECONDS = 0.5;
const JUMP_BUTTON_LAUNCH_SPEED = 55;
function landOnRooftop(previousY, previousX = player.x, previousZ = player.z) {
  if (!player || player.vy > 0) return false;
  const surfaceOf = roof => Number.isFinite(roof.surfaceY) ? roof.surfaceY : roof.h;
  const contains = (roof, x, z) =>
    x >= roof.minX - 0.02 && x <= roof.maxX + 0.02 &&
    z >= roof.minZ - 0.02 && z <= roof.maxZ + 0.02;

  // Keep the player grounded on a roof across normal frame steps and narrow roof edges.
  if (player.onRoof) {
    const standing = rooftops.find(b => contains(b, player.x, player.z) && Math.abs(player.y - surfaceOf(b)) < 1.6);
    if (standing) {
      player.y = surfaceOf(standing); player.vy = 0;
      player.roofBoosting = false;
      return true;
    }
    player.onRoof = false;
  }

  // Test the whole movement segment against roof footprints. This also handles a fast fall
  // when the player crosses a roof plane by more than the old narrow +/-0.35m tolerance.
  const segmentTouches = roof => {
    const minX = roof.minX - 0.02, maxX = roof.maxX + 0.02;
    const minZ = roof.minZ - 0.02, maxZ = roof.maxZ + 0.02;
    if (contains(roof, player.x, player.z) || contains(roof, previousX, previousZ)) return true;
    let t0 = 0, t1 = 1;
    const dx = player.x - previousX, dz = player.z - previousZ;
    for (const [origin, delta, low, high] of [[previousX, dx, minX, maxX], [previousZ, dz, minZ, maxZ]]) {
      if (Math.abs(delta) < 1e-8) { if (origin < low || origin > high) return false; continue; }
      let a = (low - origin) / delta, b = (high - origin) / delta;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      if (t0 > t1) return false;
    }
    return t1 >= 0 && t0 <= 1;
  };

  const crossed = rooftops.filter(b => {
    const top = surfaceOf(b);
    // Require a genuine downward crossing of the roof plane. This avoids catching players
    // who are walking normally inside a tall, open-front building underneath its rooftop.
    return segmentTouches(b) && previousY >= top - 0.001 && player.y <= top + 0.001;
  }).sort((a, b) => surfaceOf(b) - surfaceOf(a))[0];
  if (!crossed) return false;
  player.y = surfaceOf(crossed);
  player.vy = 0;
  player.onRoof = true;
  player.roofBoosting = false;
  return true;
}

const down = (...k) => k.some(c => keys[c]) ? 1 : 0;
function resolveApartmentFurnitureCollision(previousX, previousZ) {
  const apartment = rooftopApartments.find(entry => rooftopPropertyOwned(entry) && isInsideRooftopApartment(entry, player.x, player.z) && Math.abs(player.y - entry.y) < 3.1);
  if (!apartment) return;
  const intersects = (x, z) => (state.rooftopFurnitureLayouts[apartment.id] || []).some(saved => {
    const item = ROOFTOP_FURNITURE_CATALOG.find(entry => entry.id === saved.itemId);
    if (!item || ['neon_rug', 'indoor_plant'].includes(saved.itemId)) return false;
    const footprint = furnitureFootprint(item, saved.rotation || 0);
    return Math.abs(x - (apartment.x + saved.x)) < footprint.width / 2 + 0.34 && Math.abs(z - (apartment.z + saved.z)) < footprint.depth / 2 + 0.34;
  });
  if (!intersects(player.x, player.z)) return;
  const movedX = player.x, movedZ = player.z;
  player.x = previousX; if (intersects(player.x, player.z)) player.x = movedX;
  player.z = previousZ; if (intersects(player.x, player.z)) player.z = movedZ;
  if (intersects(player.x, player.z)) { player.x = previousX; player.z = previousZ; }
}

function updatePlayer(dt) {
  const previousY = player.y;
  const previousX = player.x, previousZ = player.z;
  const fwd = down('KeyW') - down('KeyS');
  const side = down('KeyD') - down('KeyA');
  state.boost = Math.max(0, state.boost - dt);
  const speed = (fwd || side ? (down('ShiftLeft', 'ShiftRight') ? 14 : 8) : 0) * (state.boost > 0 ? 1.3 : 1);
  if (speed) {
    const a = state.yaw + Math.PI - Math.atan2(side, fwd);
    player.yaw = a; player.x += Math.sin(a) * speed * dt; player.z += Math.cos(a) * speed * dt;
    if (!state.inPST) {
      const daily = ensureDailyState();
      daily.distance = Math.min(1000000000, daily.distance + speed * dt);
    }
  }
  if (keys.Space && (player.y === 0 || player.onRoof) && player.vy <= 0 && state.time - (state.lastJumpUse ?? -999) >= JUMP_COOLDOWN_SECONDS) {
    state.lastJumpUse = state.time; player.vy = 10; player.onRoof = false;
  }
  if (player.onRoof && player.vy <= 0) {
    const support = rooftops.find(b => player.x >= b.minX - 0.02 && player.x <= b.maxX + 0.02 && player.z >= b.minZ - 0.02 && player.z <= b.maxZ + 0.02);
    if (support) { player.y = Number.isFinite(support.surfaceY) ? support.surfaceY : support.h; player.vy = 0; }
    else player.onRoof = false;
  }
  player.vy -= 26 * dt; player.y = Math.max(0, player.y + player.vy * dt);
  // A penthouse has a real interior ceiling. Stop the jump gadget / normal jump at head height
  // so the player cannot clip through the apartment roof while still standing on the city roof.
  const apartmentRoom = rooftopApartments.find(apartment =>
    isInsideRooftopApartment(apartment, player.x, player.z)
  );
  if (apartmentRoom) {
    const ceilingFeetY = apartmentRoom.y + apartmentRoom.height - 2.5;
    if (player.y > ceilingFeetY) { player.y = ceilingFeetY; player.vy = 0; player.roofBoosting = false; }
  }
  if (player.y === 0) { player.vy = 0; player.onRoof = false; player.roofBoosting = false; }
  landOnRooftop(previousY, previousX, previousZ);
  collide(player, 0.6);
  resolveApartmentFurnitureCollision(previousX, previousZ);
  if (state.facility) {
    // hard boundary: nothing gets the player past the outer walls or the gate
    const a = ARENAS[state.facility], edge = a.half - 0.7;
    player.x = clamp(player.x, a.x - edge, a.x + edge); player.z = clamp(player.z, a.z - edge, a.z + edge);
  }
  if (player.y === 0) {
    if (inWater(player.x, player.z)) { burst(player.x, -1, player.z, 0x7fe9ff, 15); Object.assign(player, player.safe); toast('SPLASH! YOU SWAM BACK'); hurt(10); }
    else if (!state.jail && (nearRoad(player.x) || nearRoad(player.z))) player.safe = { x: player.x, z: player.z };
  }
  if (player.fire || keys.Fire) attack();
  if (keys.Fire || player.fire) player.yaw = state.yaw + Math.PI;
  hero.root.position.set(player.x, player.y, player.z); hero.root.rotation.y = player.yaw;
  if (hero.weaponProps) {
    hero.weaponProps.pistol.visible = player.weapon === 1;
    hero.weaponProps.smg.visible = player.weapon === 2;
  }
  animatePerson(hero, dt, speed, player.weapon > 0 || player.cool > 0.2);
}
function drive(c, dt) {
  if (c.empUntil > state.time) {
    c.speed = 0;
    Object.assign(player, { x: c.x, z: c.z, y: c.y, yaw: c.yaw });
    $('speed').textContent = '0';
    return;
  }
  const gas = down('KeyW') - down('KeyS');
  const steer = down('KeyA') - down('KeyD');
  const boost = down('ShiftLeft', 'ShiftRight'), drift = keys.Space;
  const speedTune = 1 + state.engineTune * 0.08, accelTune = 1 + state.engineTune * 0.1;
  const handlingTune = 1 + state.handlingTune * 0.12;
  const max = c.max * speedTune * (boost ? 1.25 : 1);
  if (c.y === 0) {
    c.speed += gas * c.acc * accelTune * (boost ? 1.4 : 1) * dt;
    if (!gas) c.speed *= Math.pow(0.35, dt);
    if (drift) c.speed *= Math.pow(0.6, dt);
    c.yaw += steer * (drift ? 2.9 : 1.9) * handlingTune * clamp(c.speed / 14, -1, 1) * dt;
  }
  c.speed = clamp(c.speed, -c.max * speedTune * 0.35, max);
  c.x += Math.sin(c.yaw) * c.speed * dt; c.z += Math.cos(c.yaw) * c.speed * dt;
  if (c === player.car && Math.abs(c.speed) > 2) ensureDailyState().distance = Math.min(1000000000, ensureDailyState().distance + Math.abs(c.speed) * dt);
  if (drift && Math.abs(c.speed) > 18 && steer) burst(c.x - Math.sin(c.yaw) * 2.4, 0.2, c.z - Math.cos(c.yaw) * 2.4, 0x7fe9ff, 1);
  c.vy -= 26 * dt; c.y = Math.max(0, c.y + c.vy * dt);
  if (c.y === 0) c.vy = 0;
  if (collide(c, 1.7, true)) {
    if (Math.abs(c.speed) > 20) { damageCar(c, Math.abs(c.speed) * 0.5); audio.tone(70, 0.2, 0.12); if (c === player.car) shake = Math.min(1, shake + 0.5); }
    c.speed *= 0.4;
  }
  if (player.car !== c) return;
  if (c.y === 0 && inWater(c.x, c.z)) {
    burst(c.x, -1, c.z, 0x7fe9ff, 30); leaveCar(); Object.assign(player, player.safe);
    c.ai = true; placeTraffic(c); toast('CAR SUNK!'); return hurt(20);
  }
  if (c.y === 0 && (nearRoad(c.x) || nearRoad(c.z))) player.safe = { x: c.x, z: c.z };
  Object.assign(player, { x: c.x, z: c.z, y: c.y, yaw: c.yaw });
  $('speed').textContent = Math.round(Math.abs(c.speed) * 3.6);
  if (state.lookIdle > 1.5 && Math.abs(c.speed) > 4) state.yaw += angleDiff(c.yaw + Math.PI, state.yaw) * Math.min(1, dt * 2.5);
}
let activeTrafficTheft = null;
let nextTrafficTheftAt = 0;
let trafficTheftClockStarted = false;
function beginTrafficTheft(car) {
  const side = Math.random() < 0.5 ? -1 : 1;
  const startX = car.x + Math.cos(car.yaw) * 4.5 * side;
  const startZ = car.z - Math.sin(car.yaw) * 4.5 * side;
  const fig = makePerson(pick([0xff6fb5, 0x2fc4d8, 0xffc83d, 0x8d5bff, 0xe8eef8]), pick([0x1d2740, 0x3a3550, 0x405066]));
  fig.root.position.set(startX, 0, startZ);
  const thief = { fig, hp: 40, x: startX, z: startZ, yaw: Math.atan2(car.x - startX, car.z - startZ), carThief: true, speed: 2.8 };
  people.push(thief);
  // Hide the seated driver while the pedestrian approaches; the thief appears in the driver seat on boarding.
  (car.occupants || []).forEach(o => { o.root.visible = false; });
  activeTrafficTheft = { car, thief, stage: 'approach', age: 0, side };
}
function updateTrafficTheft(dt) {
  if (state.inPST || state.facility || state.jail || state.paused || state.over || player.car) return;
  if (!trafficTheftClockStarted) {
    nextTrafficTheftAt = state.time + rand(90, 150);
    trafficTheftClockStarted = true;
  }
  if (activeTrafficTheft && activeTrafficTheft.stage === 'approach') {
    const event = activeTrafficTheft, car = event.car, thief = event.thief;
    event.age += dt;
    if (!car.ai || thief.hp <= 0 || dist(car, player) < 24 || event.age > 18) {
      (car.occupants || []).forEach(o => { o.root.visible = true; });
      removeCarThief(thief); activeTrafficTheft = null;
      return;
    }
    const tx = car.x + Math.cos(car.yaw) * 2.8 * event.side;
    const tz = car.z - Math.sin(car.yaw) * 2.8 * event.side;
    const dx = tx - thief.x, dz = tz - thief.z, d = Math.hypot(dx, dz);
    if (d > 0.85) {
      const step = Math.min(d, thief.speed * dt);
      thief.x += dx / d * step; thief.z += dz / d * step;
      thief.yaw = Math.atan2(dx, dz);
      if (collide(thief, 0.45) || inWater(thief.x, thief.z)) { thief.x -= dx / d * step; thief.z -= dz / d * step; }
      thief.fig.root.position.set(thief.x, 0, thief.z); thief.fig.root.rotation.y = thief.yaw;
      animatePerson(thief.fig, dt, thief.speed, false);
      return;
    }
    removeCarThief(thief);
    event.stage = 'driving';
    car.npcStolen = true; car.ai = true; car.speed = Math.max(12, car.speed);
    // Replace the previous driver with the pedestrian who just boarded.
    setCarOccupants(car, [{ shirt: 0x3c2938, pants: 0x20243a }]);
    const dir = Number.isInteger(car.dir) ? car.dir : 0;
    event.exit = dir === 0 ? { x: car.x, z: 350 } : dir === 1 ? { x: 350, z: car.z } : dir === 2 ? { x: car.x, z: -350 } : { x: -350, z: car.z };
    toast('A PEDESTRIAN JUST STOLE A CAR');
    return;
  }
  if (!activeTrafficTheft) {
    if (state.time < nextTrafficTheftAt) return;
    nextTrafficTheftAt = state.time + rand(80, 145);
    const stuck = cars.filter(c => c.ai && c.type !== 'patrol' && !c.npcStolen && c.speed < 4 && (c.blockedTime || 0) > 7 && dist(c, player) > 38 && dist(c, player) < 155);
    if (stuck.length < 2) return;
    const candidate = stuck.slice().sort((a,b) => (b.blockedTime || 0) - (a.blockedTime || 0))[0];
    beginTrafficTheft(candidate);
  }
}

function updateCars(dt) {
  for (const c of cars) {
    if (c === player.car) drive(c, dt);
    else if (c.ai) {
      if (c.npcStolen && activeTrafficTheft && activeTrafficTheft.car === c) {
        const exit = activeTrafficTheft.exit;
        const targetYaw = Math.atan2(exit.x - c.x, exit.z - c.z);
        c.yaw += clamp(angleDiff(targetYaw, c.yaw), -3.2 * dt, 3.2 * dt);
        c.speed = Math.min(32, c.speed + 16 * dt);
      } else if (c.empUntil > state.time) {
        c.speed = 0;
      } else if (c.type === 'patrol' && (c.out > 0 || !c.crew)) {
        c.speed = 0;
        if (!c.out && !c.crew) { c.empty = (c.empty || 0) + dt; if (c.empty > 30 && dist(c, player) > 90) { c.empty = 0; c.crew = 2; placeTraffic(c); setCarOccupants(c); } }
        c.chased = true;
      } else if (c.type === 'patrol' && state.wanted > 0 && dist(c, player) < 100) {
        c.chased = true;
        c.yaw += clamp(angleDiff(Math.atan2(player.x - c.x, player.z - c.z), c.yaw), -2.5 * dt, 2.5 * dt);
        const goal = dist(c, player) < 11 ? 0 : 18 + state.wanted * 4;
        if (dist(c, player) < 15 && Math.abs(c.speed) < 6 && (!player.car || Math.abs(player.car.speed) < 8)) deploy(c);
        c.speed += clamp(goal - c.speed, -45 * dt, 20 * dt);
      } else {
        if (c.chased) {
          c.chased = false;
          const near = v => ROADS.reduce((best, r, k) => Math.abs(r - v) < Math.abs(ROADS[best] - v) ? k : best, 0);
          c.i = near(c.x); c.j = near(c.z); c.tx = ROADS[c.i]; c.tz = ROADS[c.j];
        }
        if (Math.hypot(c.tx - c.x, c.tz - c.z) < 2.5) nextTarget(c, c.i, c.j);
        c.yaw += clamp(angleDiff(Math.atan2(c.tx - c.x, c.tz - c.z), c.yaw), -5 * dt, 5 * dt);
        const turning = Math.hypot(c.tx - c.x, c.tz - c.z) < 10;
        const blocked = cars.some(o => o !== c && dist(o, c) < 8 && Math.abs(angleDiff(Math.atan2(o.x - c.x, o.z - c.z), c.yaw)) < 0.4)
          || (!player.car && dist(player, c) < 7 && Math.abs(angleDiff(Math.atan2(player.x - c.x, player.z - c.z), c.yaw)) < 0.5);
        c.blockedTime = blocked ? Math.min(30, (c.blockedTime || 0) + dt) : Math.max(0, (c.blockedTime || 0) - dt * 0.6);
        c.speed += clamp((blocked ? 0 : turning ? 7 : 14) - c.speed, -40 * dt, 14 * dt);
      }
      c.x += Math.sin(c.yaw) * c.speed * dt; c.z += Math.cos(c.yaw) * c.speed * dt;
      collide(c, 1.7, true);
      if (c.npcStolen && activeTrafficTheft && activeTrafficTheft.car === c && Math.hypot(activeTrafficTheft.exit.x - c.x, activeTrafficTheft.exit.z - c.z) < 12) {
        c.npcStolen = false; c.speed = 0; placeTraffic(c); setCarOccupants(c);
        activeTrafficTheft = null; nextTrafficTheftAt = state.time + rand(105, 175);
      } else if (inWater(c.x, c.z)) placeTraffic(c);
    }
    // bumping between the player's car and others
    if (player.car && c !== player.car && dist(c, player.car) < 3.4) {
      const d = dist(c, player.car) || 1, nx = (c.x - player.car.x) / d, nz = (c.z - player.car.z) / d;
      c.x += nx * (3.4 - d); c.z += nz * (3.4 - d);
      const impact = Math.abs(player.car.speed);
      if (impact > 15) { player.car.speed *= 0.55; damageCar(player.car, 8); if (player.car) damageCar(c, impact); if (c.type === 'patrol' && c.crew && !state.wanted) addWanted(1); }
    }
    c.root.position.set(c.x, c.y, c.z); c.root.rotation.y = c.yaw;
    c.wheels.forEach(w => { w.rotation.x += c.speed * dt * 2; });
    if (c.lights) {
      const on = state.wanted > 0, f = Math.sin(state.time * 15) > 0;
      c.lights[0].material.color.setHex(on && f ? 0xff2448 : 0x3a1020);
      c.lights[1].material.color.setHex(on && !f ? 0x2b8cff : 0x102040);
    }
  }
}
function updatePeople(dt) {
  for (const p of people) {
    if (p.cop || p.inmate || p.facilityActor || p.staticNPC || p.carThief) continue;
    if (p.hp <= 0) { p.down -= dt; if (p.down <= 0) { resetWalker(p); p.fig.root.visible = true; } continue; }
    p.flee = Math.max(0, p.flee - dt);
    const sp = p.speed * (p.flee ? 2.5 : 1), old = { x: p.x, z: p.z };
    p.x += Math.sin(p.yaw) * sp * dt; p.z += Math.cos(p.yaw) * sp * dt;
    if (collide(p, 0.5) || inWater(p.x, p.z)) { Object.assign(p, old); p.yaw += Math.PI * rand(0.5, 1.5); }
    if (player.car && Math.abs(player.car.speed) > 8 && dist(p, player) < 2.6) hitPerson(p, 50);
    p.fig.root.position.set(p.x, 0, p.z); p.fig.root.rotation.y = p.yaw;
    if (dist(p, player) < 100) animatePerson(p.fig, dt, sp * 1.8, false);
  }
}
function updateLaw(dt) {
  updateHelicopters(dt);
  if (!state.wanted) { state.arrest = 0; if (state.bankRaidActive) state.bankRaidActive = false; return; }
  const patrols = cars.filter(c => c.type === 'patrol' && c.ai && c.crew > 0);
  // send in backup from out of sight
  const closeCount = patrols.filter(c => dist(c, player) < 100).length;
  state.backup = (state.backup || 0) - dt;
  if (closeCount < Math.ceil(state.wanted / 2) && state.backup <= 0) {
    state.backup = 7;
    const far = patrols.find(c => dist(c, player) > 130);
    if (far) {
      const p = roadPoint(player, 55, 95);
      far.x = p.x; far.z = p.z; far.speed = 0; far.yaw = Math.atan2(player.x - p.x, player.z - p.z); far.chased = true;
    }
  }
  const seen = patrols.some(c => dist(c, player) < 60) || officers().some(o => dist(o, player) < 40);
  state.calm = seen ? 0 : state.calm + dt;
  if (state.calm > 9) { state.calm = 0; state.wanted--; toast(state.wanted ? 'LOSING THEM…' : 'YOU ESCAPED'); }
}
function updateThings(dt) {
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i]; let hit = false;
    const near = people.filter(o => o.hp > 0 && dist(o, b) < 10);
    for (let s = 0; s < 24 && !hit; s++) {
      b.x += b.vx * dt / 24; b.y += b.vy * dt / 24; b.z += b.vz * dt / 24;
      const p = near.find(o => zone(o, b.x, b.y, b.z));
      const c = !p && b.y < 2.1 && cars.find(o => o !== player.car && dist(o, b) < 2);
      const h = !p && !c && helicopters.find(o => Math.hypot(o.x - b.x, o.y - b.y, o.z - b.z) < 2.4);
      if (p) { hitPerson(p, b.dmg, zone(p, b.x, b.y, b.z) === 'head'); hit = true; }
      else if (c) { if (c.type === 'patrol' && !state.wanted) crime(c.x, c.z); burst(b.x, b.y, b.z, 0xfff3a0, 3); damageCar(c, b.dmg); hit = true; }
      else if (h) { h.hp -= b.dmg; burst(b.x, b.y, b.z, 0x25e6ff, 4); hit = true; }
      else if (b.y <= 0 || inBuilding(b.x, b.y, b.z)) hit = true;
    }
    b.life -= dt; b.m.position.set(b.x, b.y, b.z);
    if (hit || b.life <= 0) { scene.remove(b.m); bullets.splice(i, 1); }
  }
  for (let i = pickups.length - 1; i >= 0; i--) {
    const k = pickups[i];
    k.m.rotation.y += dt * 2;
    if (k.signalCoreId && state.signalCores.includes(k.signalCoreId)) { scene.remove(k.m); pickups.splice(i, 1); continue; }
    if (k.wait > 0) { k.wait -= dt; k.m.visible = k.wait <= 0; continue; }
    if (dist(k, player) > 2.6) continue;
    if (k.signalCoreId) {
      state.signalCores.push(k.signalCoreId);
      addCash(250, true); awardXP(150);
      toast('SIGNAL CORE FOUND · +$250 · +150 XP');
      if (state.signalCores.length === SIGNAL_CORE_SPOTS.length && !state.signalSetRewarded) {
        state.signalSetRewarded = true; addCash(3000, true); awardXP(750);
        toast('ALL SIGNAL CORES FOUND · SET BONUS +$3,000');
      }
      updateCareerHud(); saveGame(); scene.remove(k.m); pickups.splice(i, 1);
      audio.tone(780, 0.15, 0.08, 'sine');
      continue;
    }
    if (k.itemId) {
      if (!addBagItem(k.itemId, 1)) {
        k.wait = 1; k.m.visible = false; toast('BAG FULL · MAKE ROOM FIRST');
        continue;
      }
      toast(BAG_ITEMS[k.itemId].name.toUpperCase() + ' STORED IN BAG');
      saveGame();
    } else {
      if (k.type === 'cash') addCash(125, true);
      if (k.type === 'health') player.hp = Math.min(100, player.hp + 40);
      if (k.type === 'armor') player.armor = Math.min(100, player.armor + 50);
      if (k.type === 'ammo') { WEAPONS[1].ammo += 30; WEAPONS[2].ammo += 60; }
      toast(k.type.toUpperCase() + ' COLLECTED');
    }
    state.pickupsCollected++;
    ensureDailyState().pickups++;
    updateCareerHud();
    audio.tone(780, 0.15, 0.08, 'sine');
    if (k.once) { scene.remove(k.m); pickups.splice(i, 1); } else { k.wait = 30; k.m.visible = false; }
  }
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    s.vy -= 22 * dt; s.life -= dt;
    s.m.position.x += s.vx * dt; s.m.position.y += s.vy * dt; s.m.position.z += s.vz * dt;
    s.m.scale.setScalar(Math.max(0.05, s.life));
    if (s.life <= 0) { scene.remove(s.m); sparks.splice(i, 1); }
  }
}
function updateCamera(dt) {
  // Deliberately no camera/view bobbing. Footsteps are SFX and never enter the music bus.
  const walking = !player.car && !player.heli && (keys.KeyW || keys.KeyA || keys.KeyS || keys.KeyD) && player.y < 0.5;
  if (walking) {
    stepT -= dt;
    if (stepT <= 0 && audio.ctx && !audio.muted) {
      stepT = keys.ShiftLeft || keys.ShiftRight ? 0.34 : 0.48;
      audio.hit(audio.ctx.currentTime, 0.045, 0.025, 250, audio.sfx);
    }
  } else stepT = 0;
  baseCamera(dt);
  if (shake > 0.001) { const a = shake * shake * 0.35; camera.rotation.x += (Math.random() - 0.5) * a * 0.1; camera.rotation.y += (Math.random() - 0.5) * a * 0.1; camera.position.x += (Math.random() - 0.5) * a; camera.position.y += (Math.random() - 0.5) * a; shake = Math.max(0, shake - dt * 2.2); }
  engineSound(dt);
}
function cycleCameraMode() {
  state.cameraMode = ((Math.floor(Number(state.cameraMode) || 0) + 1) % 3);
  state.zoom = state.cameraMode === 0 ? 0 : 9;
  const label = ['FIRST PERSON', 'THIRD PERSON · BEHIND', 'THIRD PERSON · FRONT'][state.cameraMode];
  toast('CAMERA · ' + label);
}
function baseCamera(dt) {
  const ease = 1 - Math.exp(-dt * 10);
  // In first person the camera stays at eye level. Arrow keys adjust third-person distance only.
  const step = (keys.ArrowDown ? 1 : 0) - (keys.ArrowUp ? 1 : 0);
  if (state.cameraMode !== 0) state.zoom = clamp(state.zoom + step * 10 * dt, 3.5, 18);
  const fp = state.cameraMode === 0;
  const orbitYaw = state.cameraMode === 2 ? state.yaw + Math.PI : state.yaw;
  const aimed = state.aim || keys.KeyZ, run = player.car ? Math.min(1, Math.abs(player.car.speed) / 45) : (keys.ShiftLeft || keys.ShiftRight) && (keys.KeyW || keys.KeyA || keys.KeyS || keys.KeyD) ? 0.6 : 0;
  fovKick += (run * 9 - fovKick) * Math.min(1, dt * 4);
  const fov = aimed ? 42 : player.car ? 76 + fovKick : 65 + fovKick;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * ease; camera.updateProjectionMatrix(); }
  hero.root.visible = !player.car && !player.heli && !fp;
  carCockpit.visible = fp && !!player.car;
  if (fp) {
    const cp1 = Math.cos(state.pitch), fx = -Math.sin(state.yaw), fz = -Math.cos(state.yaw);
    const headY = player.car ? 1.42 : player.heli ? 1.38 : 2.38;
    const inset = player.car ? 0.58 : 0;
    const px = player.x + fx * inset, pz = player.z + fz * inset;
    camera.position.set(px, player.y + headY, pz);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(-state.pitch, state.yaw, 0, 'YXZ');
    setView(fx * cp1, -Math.sin(state.pitch), fz * cp1);
    return;
  }
  const ty = player.y + (player.car ? 1.55 : player.heli ? 1.35 : 2.4), want = player.car ? state.zoom + 5 + Math.abs(player.car.speed) * 0.08 : player.heli ? state.zoom + 4 : state.zoom;
  const cp = Math.cos(state.pitch);
  const playerRoof = rooftops.find(b => player.x >= b.minX - 0.02 && player.x <= b.maxX + 0.02 && player.z >= b.minZ - 0.02 && player.z <= b.maxZ + 0.02 && (player.onRoof || Math.abs(player.y - (Number.isFinite(b.surfaceY) ? b.surfaceY : b.h)) < 0.9));
  const onTopOfBuilding = !!playerRoof;
  let d = 1;
  // Pull the camera in for walls, but don't treat the building beneath the player as a ceiling.
  for (; d < want; d += 0.5) {
    const x = player.x + Math.sin(orbitYaw) * cp * d, z = player.z + Math.cos(orbitYaw) * cp * d, y = ty + Math.sin(state.pitch) * d;
    const sameRoof = onTopOfBuilding && x >= playerRoof.minX && x <= playerRoof.maxX && z >= playerRoof.minZ && z <= playerRoof.maxZ;
    const playerCeiling = ceilingAt(player.x, player.z);
    const playerCeilingLimit = !onTopOfBuilding && player.y < playerCeiling - 0.5 ? playerCeiling - 0.5 : Infinity;
    const pointCeiling = ceilingAt(x, z);
    const pointCeilingLimit = !sameRoof && y < pointCeiling - 0.5 ? pointCeiling - 0.5 : Infinity;
    const cy = Math.min(y, state.facility && Number.isFinite(pointCeiling) ? pointCeiling - 0.5 : Infinity, playerCeilingLimit, pointCeilingLimit);
    if (buildings.some(b => (!sameRoof || b.rooftopApartmentWall) && !b.seeThrough && !b.carOnly && cy < b.h && cy > (b.minY || 0) - 0.3 && x > b.minX - 0.5 && x < b.maxX + 0.5 && z > b.minZ - 0.5 && z < b.maxZ + 0.5)) { d -= 0.5; break; }
  }
  d = clamp(d, 1, want);
  const camX = player.x + Math.sin(orbitYaw) * cp * d, camZ = player.z + Math.cos(orbitYaw) * cp * d;
  const candidateY = ty + Math.sin(state.pitch) * d;
  const camOverPlayerRoof = onTopOfBuilding && camX >= playerRoof.minX && camX <= playerRoof.maxX && camZ >= playerRoof.minZ && camZ <= playerRoof.maxZ;
  const playerCeiling = ceilingAt(player.x, player.z);
  const camCeiling = ceilingAt(camX, camZ);
  const roomLimit = !onTopOfBuilding && player.y < playerCeiling - 0.5 ? playerCeiling - 0.5 : Infinity;
  const cameraLimit = !camOverPlayerRoof && candidateY < camCeiling - 0.5 ? camCeiling - 0.5 : Infinity;
  const facilityLimit = state.facility && Number.isFinite(camCeiling) ? camCeiling - 0.5 : Infinity;
  const roof = Math.min(facilityLimit, roomLimit, cameraLimit);
  const rooftopClearance = camOverPlayerRoof ? (Number.isFinite(playerRoof.surfaceY) ? playerRoof.surfaceY : playerRoof.h) + 0.65 : -Infinity;
  camera.position.set(camX, Math.max(0.35, rooftopClearance, Math.min(candidateY, roof)), camZ);
  // Keep the orbit camera aligned to the exact yaw/pitch. This stays stable at vertical look angles.
  camera.rotation.order = 'YXZ';
  camera.rotation.set(-state.pitch, orbitYaw, 0, 'YXZ');
  const viewCos = Math.cos(state.pitch);
  setView(-Math.sin(state.yaw) * viewCos, -Math.sin(state.pitch), -Math.cos(state.yaw) * viewCos);
}

// ---------- carry bag ----------
function hasBagWeapon(index) {
  if (index === 0) return true;
  const id = WEAPON_ITEM_IDS[index];
  return !!(id && bag.items[id] > 0);
}
function updateBagBadge() {
  $('bagCount').textContent = bagSlots() + '/' + BAG_CAPACITY;
  renderHotbar();
}
function renderHotbar() {
  const bar = $('hotbar');
  if (!bar || !bag || !Array.isArray(bag.hotbar)) return;
  const heldId = bag.hotbar[selectedHotbar], heldItem = heldId && BAG_ITEMS[heldId];
  const heldWeapon = heldItem && heldItem.weapon && (bag.hotbarCounts[selectedHotbar] || 0) > 0 ? heldItem.weapon : 0;
  if (player.weapon !== heldWeapon) { player.weapon = heldWeapon; updateHud(); }
  [...bar.querySelectorAll('[data-hotbar-slot]')].forEach(button => {
    const slot = Number(button.dataset.hotbarSlot), id = bag.hotbar[slot], item = id && BAG_ITEMS[id];
    const count = item ? bag.hotbarCounts[slot] || 0 : 0;
    const icon = button.querySelector('.hotbar-icon'), emoji = button.querySelector('.hotbar-emoji'), small = button.querySelector('small');
    let illegalTag = button.querySelector('.hotbar-illegal');
    if (!illegalTag) { illegalTag = document.createElement('span'); illegalTag.className = 'hotbar-illegal hidden'; illegalTag.textContent = 'ILLEGAL'; button.appendChild(illegalTag); }
    illegalTag.classList.toggle('hidden', !(item && item.illegal));
    button.classList.toggle('selected', slot === selectedHotbar);
    const hasImage = !!(item && item.image);
    if (icon) { if (hasImage) icon.src = item.image; else icon.removeAttribute('src'); icon.alt = item ? item.name : ''; icon.classList.toggle('hidden', !hasImage); }
    if (emoji) { emoji.textContent = item && !hasImage ? item.icon : ''; emoji.classList.toggle('hidden', !(item && !hasImage)); }
    const extra = item && item.weapon ? ' ' + WEAPONS[item.weapon].ammo : count > 1 ? ' ×' + count : '';
    small.textContent = item ? (item.short || item.name).slice(0, 9) + extra : 'EMPTY';
    button.title = item ? item.name + ' ×' + count : 'Empty hotbar slot';
  });
}
function commitBagLayout() {
  bag = inventoryLayout(bag.items, bag.hotbar, bag.hotbarCounts, bag.grid) || bag;
  if (state.inventoryOpen) renderBag();
  updateBagBadge(); renderHotbar(); saveGame();
}
function assignBagItemToSlot(id, slot, sourceIndex = -1) {
  if (!BAG_ITEMS[id] || !(bag.items[id] > 0) || !Number.isInteger(slot) || slot < 0 || slot >= HOTBAR_SIZE) return;
  let from = sourceIndex;
  if (from < 0) from = bag.grid.findIndex(stack => stack && stack.id === id);
  if (from >= 0 && bag.grid[from] && bag.grid[from].id === id) {
    const grid = bag.grid.map(v => v && ({ ...v }));
    const target = bag.hotbar[slot] ? { id: bag.hotbar[slot], count: bag.hotbarCounts[slot] || 0 } : null;
    const source = grid[from];
    if (target && target.id === source.id) {
      const room = BAG_ITEMS[id].maxStack - target.count;
      const move = Math.min(room, source.count);
      if (move <= 0) return toast('HOTBAR STACK IS FULL');
      bag.hotbarCounts[slot] += move;
      source.count -= move; if (source.count <= 0) grid[from] = null;
    } else {
      bag.hotbar[slot] = source.id; bag.hotbarCounts[slot] = source.count;
      grid[from] = target;
    }
    bag.grid = grid;
  } else {
    const other = bag.hotbar.findIndex((v, i) => v === id && i !== slot);
    if (other >= 0) {
      [bag.hotbar[slot], bag.hotbar[other]] = [bag.hotbar[other], bag.hotbar[slot]];
      [bag.hotbarCounts[slot], bag.hotbarCounts[other]] = [bag.hotbarCounts[other], bag.hotbarCounts[slot]];
    } else return toast('ITEM STACK NOT FOUND');
  }
  selectedHotbar = slot; bagSelected = id; bagSelectedSlot = null;
  commitBagLayout(); toast(BAG_ITEMS[id].name.toUpperCase() + ' ASSIGNED TO SLOT ' + (slot + 1));
}
function selectHotbarSlot(slot) {
  if (!Number.isInteger(slot) || slot < 0 || slot >= HOTBAR_SIZE) return;
  selectedHotbar = slot;
  const id = bag.hotbar[slot], item = id && BAG_ITEMS[id];
  renderHotbar();
  if (!item || !(bag.hotbarCounts[slot] > 0)) return toast('FISTS');
  toast(item.use ? item.name.toUpperCase() + ' · LEFT CLICK TO USE' : item.name.toUpperCase() + ' SELECTED');
}
let bagSelected = null, bagSelectedSlot = null, bagDragSource = null;
const itemArt = (item, cls = 'mc-art') => item.image
  ? `<img class="${cls}" src="${item.image}" alt="${item.name}" draggable="false">`
  : `<span class="${cls} emoji" role="img" aria-label="${item.name}">${item.icon}</span>`;
function bagStacks() { return bag.grid.map(stack => stack ? { id: stack.id, n: stack.count } : null); }
function moveGridStack(from, to) {
  if (from === to || !bag.grid[from]) return;
  const grid = bag.grid.map(v => v && ({ ...v })), src = grid[from], dst = grid[to];
  if (!dst) { grid[to] = src; grid[from] = null; }
  else if (dst.id === src.id) {
    const room = BAG_ITEMS[dst.id].maxStack - dst.count, move = Math.min(room, src.count);
    if (move <= 0) return;
    dst.count += move; src.count -= move; if (!src.count) grid[from] = null;
  } else { grid[from] = dst; grid[to] = src; }
  bag.grid = grid; bagSelected = grid[to] ? grid[to].id : null; bagSelectedSlot = grid[to] ? to : null;
  commitBagLayout();
}
function moveGridStackToHotbar(from, to) {
  const src = bag.grid[from]; if (!src) return;
  const target = bag.hotbar[to] ? { id: bag.hotbar[to], count: bag.hotbarCounts[to] || 0 } : null;
  const grid = bag.grid.map(v => v && ({ ...v }));
  if (target && target.id === src.id) {
    const move = Math.min(BAG_ITEMS[src.id].maxStack - target.count, src.count);
    if (move <= 0) return;
    bag.hotbarCounts[to] += move; grid[from].count -= move;
    if (!grid[from].count) grid[from] = null;
  } else {
    bag.hotbar[to] = src.id; bag.hotbarCounts[to] = src.count; grid[from] = target;
  }
  bag.grid = grid; bagSelected = bag.hotbar[to]; bagSelectedSlot = null; selectedHotbar = to;
  commitBagLayout();
}
function moveHotbarStackToGrid(from, to) {
  const id = bag.hotbar[from], count = bag.hotbarCounts[from] || 0;
  if (!id || !count) return;
  const grid = bag.grid.map(v => v && ({ ...v })), dst = grid[to];
  if (!dst) { grid[to] = { id, count }; bag.hotbar[from] = null; bag.hotbarCounts[from] = 0; }
  else if (dst.id === id) {
    const move = Math.min(BAG_ITEMS[id].maxStack - dst.count, count);
    if (move <= 0) return;
    dst.count += move; const left = count - move;
    if (left > 0) bag.hotbarCounts[from] = left; else { bag.hotbar[from] = null; bag.hotbarCounts[from] = 0; }
  } else {
    bag.grid[to] = { id: dst.id, count: dst.count };
    bag.hotbar[from] = dst.id; bag.hotbarCounts[from] = dst.count;
    bag.grid[to] = { id, count };
  }
  bag.grid = grid; bagSelected = grid[to] ? grid[to].id : null; bagSelectedSlot = grid[to] ? to : null;
  commitBagLayout();
}
function moveHotbarStack(from, to) {
  if (from === to || !bag.hotbar[from]) return;
  [bag.hotbar[from], bag.hotbar[to]] = [bag.hotbar[to], bag.hotbar[from]];
  [bag.hotbarCounts[from], bag.hotbarCounts[to]] = [bag.hotbarCounts[to], bag.hotbarCounts[from]];
  bagSelected = bag.hotbar[to]; bagSelectedSlot = null; selectedHotbar = to; commitBagLayout();
}
function unassignHotbarSlot(slot) {
  const id = bag.hotbar[slot], count = bag.hotbarCounts[slot] || 0;
  if (!id || !count) return;
  const empty = bag.grid.findIndex(v => !v);
  if (empty < 0) return toast('INVENTORY GRID FULL · MOVE OR MERGE A STACK FIRST');
  bag.grid[empty] = { id, count }; bag.hotbar[slot] = null; bag.hotbarCounts[slot] = 0;
  bagSelected = id; bagSelectedSlot = empty; commitBagLayout();
}
function useBagItem(id) {
  const item = BAG_ITEMS[id];
  if (!item || !item.use || !(bag.items[id] > 0)) return;
  const r = item.use();
  if (!r || !r.ok) return toast((r && r.msg) || 'CANNOT USE THAT RIGHT NOW');
  if (item.consumable !== false) removeBagItem(id, 1);
  updateHud(); renderBag(); renderHotbar(); saveGame();
  toast(r.msg);
}
function renderBag() {
  const used = bagSlots();
  updateBagBadge();
  if (bagSelected && !(bag.items[bagSelected] > 0)) { bagSelected = null; bagSelectedSlot = null; }
  $('bagSummary').textContent = used + ' / ' + BAG_CAPACITY + ' GRID SLOTS USED · 9 HOTBAR SLOTS';
  $('bagNote').textContent = state.jail
    ? 'DETENTION: Your bag and all contents are retained. You can equip your weapons, but nothing can be dropped.'
    : 'Drag stacks to move, merge or swap them. Normal stacks: 64 · Food stacks: 16 · Single-use items: 1.';
  const stacks = bagStacks();
  $('bagList').innerHTML = Array.from({ length: BAG_CAPACITY }, (_, i) => {
    const st = stacks[i];
    if (!st) return `<button class="mc-slot" data-bag-slot="${i}" aria-label="Empty inventory slot"></button>`;
    const item = BAG_ITEMS[st.id];
    return `<button class="mc-slot filled${st.id === bagSelected && bagSelectedSlot === i ? ' sel' : ''}" data-bag-slot="${i}" draggable="true" title="${item.name} ×${st.n}">${itemArt(item)}${item.illegal ? '<b class="mc-illegal">ILLEGAL</b>' : ''}${st.n > 1 ? `<b class="mc-count">${st.n}</b>` : ''}</button>`;
  }).join('');
  $('bagHotbar').innerHTML = Array.from({ length: HOTBAR_SIZE }, (_, i) => {
    const id = bag.hotbar[i], item = id && BAG_ITEMS[id], count = item ? bag.hotbarCounts[i] || 0 : 0;
    const cls = 'mc-slot hot' + (item ? ' filled' : '') + (i === selectedHotbar ? ' cur' : '') + (item && id === bagSelected && bagSelectedSlot === null ? ' sel' : '');
    return `<button class="${cls}" data-bag-hot="${i}" ${item ? 'draggable="true"' : ''} title="${item ? item.name + ' ×' + count : 'Empty slot ' + (i + 1)}"><i class="mc-hot">${i + 1}</i>${item ? itemArt(item) + (item.illegal ? '<b class="mc-illegal">ILLEGAL</b>' : '') : ''}${count > 1 ? `<b class="mc-count">${count}</b>` : ''}</button>`;
  }).join('');
  const sel = bagSelected && BAG_ITEMS[bagSelected];
  if (!sel) {
    $('bagDetail').innerHTML = '<div class="mc-hint">Drag and drop stacks between inventory slots and the hotbar. Click an item to inspect or use it.</div>';
    return;
  }
  const qty = bag.items[bagSelected], hot = bag.hotbar.indexOf(bagSelected);
  const act = sel.weapon
    ? `<button class="bag-action primary" data-bag-action="equip" ${player.weapon === sel.weapon ? 'disabled' : ''}>${player.weapon === sel.weapon ? 'EQUIPPED' : 'EQUIP'}</button>`
    : sel.use ? '<button class="bag-action primary" data-bag-action="use">USE</button>' : '';
  $('bagDetail').innerHTML = `<div class="mc-detail-art">${itemArt(sel)}</div><div class="mc-detail-main"><div class="bag-entry-name">${sel.name} ×${qty}${sel.illegal ? '<span class="bag-tag">ILLEGAL</span>' : ''}</div><div class="bag-entry-meta">${sel.type}${sel.weapon ? ' · ' + (WEAPONS[sel.weapon].ammo ?? '∞') + ' AMMO' : ''}${sel.desc ? ' · ' + sel.desc : ''}${hot >= 0 ? ' · HOTBAR ' + (hot + 1) : ''}</div></div><div class="bag-entry-actions">${act}${hot >= 0 ? '<button class="bag-action" data-bag-action="unhot">UNPIN</button>' : ''}<button class="bag-action" data-bag-action="drop" ${state.jail ? 'disabled' : ''}>DROP</button></div>`;
}
function openBag() {
  if (!state.running || state.over || state.creating || state.inventoryOpen) return;
  state.inventoryOpen = true;
  state.bagWasPaused = state.paused;
  state.paused = true; release(); audio.mute(true);
  $('pauseScreen').classList.add('hidden');
  $('bagScreen').classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  renderBag();
}
function closeBag() {
  if (!state.inventoryOpen) return;
  state.inventoryOpen = false;
  $('bagScreen').classList.add('hidden');
  state.paused = !!state.bagWasPaused;
  audio.mute(state.paused);
  if (state.paused) $('pauseScreen').classList.remove('hidden');
  else lockMouse();
}
function equipBagWeapon(id) {
  const item = BAG_ITEMS[id];
  if (!item || !item.weapon || !bag.items[id]) return;
  const slot = bag.hotbar.indexOf(id);
  if (slot >= 0) { selectedHotbar = slot; renderBag(); renderHotbar(); }
  else assignBagItemToSlot(id, selectedHotbar);
  updateHud(); toast(item.name.toUpperCase() + ' EQUIPPED');
}
function dropBagItem(id) {
  if (state.jail) return toast('YOUR BAG IS SEALED DURING DETENTION');
  const item = BAG_ITEMS[id];
  if (!item || !bag.items[id]) return;
  if (!removeBagItem(id, 1)) return;
  if (item.weapon && player.weapon === item.weapon) player.weapon = 0;
  const x = player.x + Math.sin(player.yaw) * 1.8, z = player.z + Math.cos(player.yaw) * 1.8;
  addPickup('bag_item', x, z, true, id);
  renderBag(); updateHud(); toast(item.name.toUpperCase() + ' DROPPED'); saveGame();
}
function inventoryDragStart(e, area) {
  const slot = e.target.closest(area === 'grid' ? '[data-bag-slot]' : '[data-bag-hot]');
  if (!slot) return;
  const index = Number(area === 'grid' ? slot.dataset.bagSlot : slot.dataset.bagHot);
  const stack = area === 'grid' ? bag.grid[index] : bag.hotbar[index] ? { id: bag.hotbar[index], count: bag.hotbarCounts[index] || 0 } : null;
  if (!stack || !stack.count) { e.preventDefault(); return; }
  bagDragSource = { area, index };
  if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', stack.id); }
}
function inventoryDrop(e, area) {
  if (!bagDragSource) return;
  const slot = e.target.closest(area === 'grid' ? '[data-bag-slot]' : '[data-bag-hot]');
  if (!slot) return;
  e.preventDefault();
  document.querySelectorAll('.mc-slot.drag-over').forEach(el => el.classList.remove('drag-over'));
  const to = Number(area === 'grid' ? slot.dataset.bagSlot : slot.dataset.bagHot), from = bagDragSource;
  bagDragSource = null;
  if (from.area === 'grid' && area === 'grid') moveGridStack(from.index, to);
  else if (from.area === 'grid' && area === 'hotbar') moveGridStackToHotbar(from.index, to);
  else if (from.area === 'hotbar' && area === 'grid') moveHotbarStackToGrid(from.index, to);
  else moveHotbarStack(from.index, to);
}
function inventoryDragOver(e) {
  if (!bagDragSource) return;
  const slot = e.target.closest('[data-bag-slot], [data-bag-hot]');
  if (!slot) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
  document.querySelectorAll('.mc-slot.drag-over').forEach(el => { if (el !== slot) el.classList.remove('drag-over'); });
  slot.classList.add('drag-over');
}
$('bagList').addEventListener('click', e => {
  const slot = e.target.closest('[data-bag-slot]');
  if (!slot) return;
  const i = Number(slot.dataset.bagSlot), stack = bag.grid[i];
  if (!stack) {
    if (bagSelectedSlot !== null && bag.grid[bagSelectedSlot]) moveGridStack(bagSelectedSlot, i);
    return;
  }
  bagSelected = stack.id; bagSelectedSlot = i; renderBag();
});
$('bagHotbar').addEventListener('click', e => {
  const slot = e.target.closest('[data-bag-hot]');
  if (!slot) return;
  const i = Number(slot.dataset.bagHot);
  if (bagSelectedSlot !== null && bag.grid[bagSelectedSlot]) moveGridStackToHotbar(bagSelectedSlot, i);
  else if (bag.hotbar[i]) { bagSelected = bag.hotbar[i]; bagSelectedSlot = null; selectedHotbar = i; renderBag(); renderHotbar(); }
});
$('bagList').addEventListener('dragstart', e => inventoryDragStart(e, 'grid'));
$('bagHotbar').addEventListener('dragstart', e => inventoryDragStart(e, 'hotbar'));
['bagList', 'bagHotbar'].forEach(id => {
  const el = $(id);
  el.addEventListener('dragover', inventoryDragOver);
  el.addEventListener('drop', e => inventoryDrop(e, id === 'bagList' ? 'grid' : 'hotbar'));
  el.addEventListener('dragleave', e => { const slot = e.target.closest('.mc-slot'); if (slot && !slot.contains(e.relatedTarget)) slot.classList.remove('drag-over'); });
  el.addEventListener('dragend', () => { bagDragSource = null; document.querySelectorAll('.mc-slot.drag-over').forEach(slot => slot.classList.remove('drag-over')); });
});
$('bagDetail').addEventListener('click', e => {
  const button = e.target.closest('[data-bag-action]');
  if (!button || button.disabled || !bagSelected) return;
  const id = bagSelected, action = button.dataset.bagAction;
  if (action === 'equip') equipBagWeapon(id);
  if (action === 'use') useBagItem(id);
  if (action === 'drop') dropBagItem(id);
  if (action === 'unhot') { const slot = bag.hotbar.indexOf(id); if (slot >= 0) unassignHotbarSlot(slot); }
});
$('hotbar').addEventListener('click', e => {
  const button = e.target.closest('[data-hotbar-slot]');
  if (button) selectHotbarSlot(Number(button.dataset.hotbarSlot));
});


// ---------- reusable game gadgets and teleporters ----------
function activeSentence() { return !!(state.jail && state.jail.left > 0); }
function finishExpiredSentenceForTeleport() {
  if (!state.jail || state.jail.left > 0) return;
  clearFacilityActors();
  state.jail = null; state.court = null; state.facility = null; state.guardAlert = false;
  state.releaseScene = null; state.releaseDialogueOpen = false;
  $('releaseScreen').classList.add('hidden');
}
function useJailTeleporter() {
  if (state.inventoryOpen) closeBag();
  if (!teleportFacility('JAIL', true)) return { msg: activeSentence() ? 'JAIL TELEPORTER DISABLED · FINISH YOUR SENTENCE FIRST' : 'JAIL TELEPORTER NOT READY' };
  return { ok: true, msg: 'JAIL TELEPORTER ACTIVATED' };
}
function usePrisonTeleporter() {
  if (state.inventoryOpen) closeBag();
  if (!teleportFacility('PRISON', true)) return { msg: activeSentence() ? 'PRISON TELEPORTER DISABLED · FINISH YOUR SENTENCE FIRST' : 'PRISON TELEPORTER NOT READY' };
  return { ok: true, msg: 'PRISON TELEPORTER ACTIVATED' };
}
function usePrivateStorageTeleporter() {
  if (state.pstExchanged || state.rooftopPropertyOwned?.length) return { msg: 'PRIVATE STORAGE TELEPORTER TRADED AWAY · PST ACCESS IS PERMANENTLY DISABLED' };
  if (activeSentence()) return { msg: 'PST DISABLED · FINISH YOUR SENTENCE FIRST' };
  if (state.inventoryOpen) closeBag();
  if (state.inPST) {
    leavePrivateStorage();
    return { ok: true, msg: 'RETURNED FROM PRIVATE STORAGE' };
  }
  const returningFromFacility = !!state.facility;
  state.privateReturn = returningFromFacility ? { x: 4, z: 28 } : { x: player.x, z: player.z };
  if (state.facility) finishExpiredSentenceForTeleport();
  if (player.car) leaveCar();
  clearFacilityActors();
  state.facility = null; state.guardAlert = false; state.jail = null; state.court = null;
  state.releaseScene = null; state.releaseDialogueOpen = false;
  $('releaseScreen').classList.add('hidden'); $('courtScreen').classList.add('hidden');
  state.inPST = true; state.wanted = 0; state.arrest = 0; state.calm = 0;
  clearHelicopters();
  Object.assign(player, { x: 1200, z: 1222, y: 0, vy: 0, onRoof: false, roofBoosting: false, hp: Math.max(player.hp, 60) });
  player.safe = { x: player.x, z: player.z };
  hero.root.position.set(player.x, player.y, player.z);
  $('map').classList.add('hidden'); beacon.visible = false;
  $('facilityPanel').classList.add('hidden');
  updateHud(); lockMouse();
  return { ok: true, msg: 'PRIVATE STORAGE DIMENSION OPENED' };
}
function leavePrivateStorage() {
  if (!state.inPST) return;
  state.inPST = false;
  const r = state.privateReturn || { x: 4, z: 28 };
  Object.assign(player, { x: Number.isFinite(r.x) ? r.x : 4, z: Number.isFinite(r.z) ? r.z : 28, y: 0, vy: 0, onRoof: false, roofBoosting: false });
  player.safe = { x: player.x, z: player.z };
  hero.root.position.set(player.x, 0, player.z);
  $('map').classList.remove('hidden'); beacon.visible = !!state.mission;
  updateFacilityPanel(); updateHud(); lockMouse();
}
function useEmpCharge() {
  const targets = cars.filter(c => c !== player.car && dist(c, player) < 38);
  if (!targets.length) return { msg: 'NO CARS IN EMP RANGE' };
  targets.forEach(c => { c.empUntil = state.time + 5; c.speed = 0; });
  burst(player.x, 1.2, player.z, 0x25e6ff, 18);
  return { ok: true, msg: 'EMP PULSE · ' + targets.length + ' CARS DISABLED FOR 5s' };
}
function useRepairDrone() {
  const target = player.car || [...garage].filter(c => cars.includes(c) && c.hp < c.maxHp)
    .sort((a, b) => dist(a, player) - dist(b, player))[0];
  if (!target) return { msg: 'NO DAMAGED OWNED VEHICLE NEARBY' };
  const repaired = Math.min(70, target.maxHp - target.hp);
  if (repaired <= 0) return { msg: 'VEHICLE ALREADY AT FULL CONDITION' };
  target.hp += repaired;
  if (player.car === target) $('carBar').style.width = clamp(target.hp / target.maxHp * 100, 0, 100) + '%';
  return { ok: true, msg: 'REPAIR DRONE · +' + Math.round(repaired) + ' VEHICLE HP' };
}
function useTurboButton() { state.boost = 60; return { ok: true, msg: 'TURBO BUTTON · SPEED BOOST FOR 60s' }; }
function useReturnButton() {
  if (activeSentence()) return { msg: 'RETURN BUTTON DISABLED DURING A SENTENCE' };
  if (state.inventoryOpen) closeBag();
  if (state.inPST) { leavePrivateStorage(); return { ok: true, msg: 'RETURNED TO KAIRO ATOLL' }; }
  if (state.facility) {
    clearFacilityActors(); state.facility = null; finishExpiredSentenceForTeleport();
    $('map').classList.remove('hidden'); beacon.visible = !!state.mission;
    Object.assign(player, { x: 4, z: 28, y: 0, vy: 0 });
  } else Object.assign(player, { x: player.safe.x, z: player.safe.z, y: 0, vy: 0 });
  updateHud(); return { ok: true, msg: 'RETURN BUTTON · SAFE CITY POINT' };
}
const SIGNAL_BUTTON_COOLDOWN = 60;
function useSignalButton() {
  const remaining = SIGNAL_BUTTON_COOLDOWN - (state.time - state.lastSignalButtonUse);
  if (remaining > 0) return { msg: 'STREET SIGNAL READY IN ' + Math.ceil(remaining) + 's' };
  state.lastSignalButtonUse = state.time;
  addCash(250, true);
  startSignalBeacon(player.x, player.z);
  burst(player.x, 2.1, player.z, 0xffd34d, 12);
  return { ok: true, msg: 'STREET SIGNAL · +$250 BONUS · 60s COOLDOWN' };
}
function useShieldButton() {
  state.shieldUntil = state.time + 10;
  burst(player.x, 1.7, player.z, 0x25e6ff, 18);
  return { ok: true, msg: 'SHIELD ACTIVE · DAMAGE BLOCKED FOR 10s' };
}
function useJumpButton() {
  if (player.car) return { msg: 'EXIT YOUR VEHICLE BEFORE USING THE JUMP BUTTON' };
  if (state.facility || state.inPST || ceilingAt(player.x, player.z) !== Infinity) return { msg: 'ROOFTOP BOOST IS ONLY AVAILABLE OUTSIDE' };
  const remaining = JUMP_COOLDOWN_SECONDS - (state.time - (state.lastJumpUse ?? -999));
  if (remaining > 0) return { msg: 'JUMP READY IN ' + remaining.toFixed(1) + 's' };
  if (player.y > 0.15 && !player.onRoof) return { msg: 'LAND BEFORE USING THE JUMP BUTTON AGAIN' };
  state.lastJumpUse = state.time;
  player.vy = JUMP_BUTTON_LAUNCH_SPEED;
  player.onRoof = false;
  player.roofBoosting = true;
  burst(player.x, 0.6, player.z, 0xb06bff, 14);
  return { ok: true, msg: 'ROOFTOP BOOST · 0.5s COOLDOWN' };
}
function teleportFacility(place, silent = false) {
  const fail = message => { if (!silent) toast(message); return false; };
  const key = place.toLowerCase(), item = key + '_teleporter';
  if (!(bag.items[item] > 0)) return fail('YOU NEED THE ' + place + ' TELEPORTER ITEM');
  if (activeSentence()) return fail(place + ' TELEPORTER DISABLED · SENTENCE ACTIVE');
  if (state.inPST) leavePrivateStorage();
  const previousFacility = state.facility;
  if (state.jail && state.jail.left <= 0) finishExpiredSentenceForTeleport();
  if (previousFacility === place) {
    clearFacilityActors();
    state.facility = null; state.jail = null; state.court = null; state.guardAlert = false;
    state.releaseScene = null; state.releaseDialogueOpen = false;
    $('releaseScreen').classList.add('hidden'); $('map').classList.remove('hidden'); beacon.visible = !!state.mission;
    Object.assign(player, { x: 4, z: 28, y: 0, vy: 0 }); player.safe = { x: 4, z: 28 };
    updateFacilityPanel(); updateHud(); lockMouse();
    toast('TELEPORTED BACK TO KAIRO ATOLL');
    saveGame();
    return true;
  }
  if (state.facility) clearFacilityActors();
  state.facility = null;
  enterFacility(place, { silent: false });
  saveGame();
  return true;
}
// ---------- NPC interactions, gangs, shops and bribery ----------
// ---------- city businesses: what every enterable building is for ----------
const ROB_WAIT = 180000;
const wallet = cost => state.cash >= cost;
// purchases land in the bag first; nothing is used or charged if the bag is full
const buyItem = (cost, itemId) => ({ cost, itemId, itemImage: BAG_ITEMS[itemId].image, run: () => {
  if (!Number.isSafeInteger(cost) || cost < 0 || !wallet(cost)) return 'NOT ENOUGH CASH · NEED $' + Math.max(0, cost).toLocaleString('en-US');
  if (!addBagItem(itemId, 1)) return 'BAG FULL · MAKE ROOM FIRST';
  addCash(-cost); return BAG_ITEMS[itemId].name.toUpperCase() + ' ADDED TO BAG';
} });
const pay = (cost, effect) => ({ cost, run: () => {
  if (!Number.isSafeInteger(cost) || cost < 0 || !wallet(cost)) return 'NOT ENOUGH CASH · NEED $' + Math.max(0, cost).toLocaleString('en-US');
  addCash(-cost); effect();
} });
function purchaseGarageUpgrade(stateKey, baseCost, levelStep, label) {
  const level = Math.max(0, Math.floor(Number(state[stateKey]) || 0));
  if (level >= 3) return 'UPGRADE ALREADY AT MAX LEVEL';
  const cost = baseCost + level * levelStep;
  if (state.cash < cost) return 'NOT ENOUGH CASH · NEED $' + cost.toLocaleString('en-US');
  addCash(-cost);
  state[stateKey] = level + 1;
  return label + ' · LEVEL ' + state[stateKey] + ' · -$' + cost.toLocaleString('en-US');
}
const bet = amount => ({ cost: amount, run: () => {
  addCash(-amount);
  const roll = Math.random(), win = roll < 0.02 ? amount * 8 : roll < 0.42 ? amount * 2 : 0;
  addCash(win, true);
  return win > amount * 2 ? 'JACKPOT! +$' + win : win ? 'WINNER! +$' + win : 'NO LUCK THIS TIME';
} });
const SHOPS = [
  { title: 'NOODLE BAR', color: '#ff6a3d', text: 'Hot food to patch you up and get you moving.', stock: () => [
    { id: 'ramen', name: 'RAMEN BOWL · +40 HEALTH', ...buyItem(40, 'ramen') },
    { id: 'feast', name: 'CHEF FEAST · FULL HEALTH', ...buyItem(85, 'feast') },
    { id: 'soda', name: 'VOLT SODA · FASTER FOR 60s', ...buyItem(120, 'soda') }] },
  { title: 'ARCADE', color: '#b06bff', text: 'Try your luck with game cash. Win double, or hit the 8x jackpot. The house usually comes out ahead.', stock: () => [
    { id: 'bet50', name: 'PLAY · BET $50', ...bet(50) },
    { id: 'bet250', name: 'PLAY · BET $250', ...bet(250) },
    { id: 'bet1000', name: 'HIGH ROLLER · BET $1,000', ...bet(1000) }] },
  { title: 'KOI BANK', color: '#ffc83d', text: 'Banked money is safe from fines and clinic bills. Robbing the vault needs a gun and brings 3 stars.', stock: () => {
    const wait = Math.ceil((state.robReady - Date.now()) / 1000);
    return [
      { id: 'dep', name: 'DEPOSIT $500', tag: 'BANK $' + state.bank, off: state.cash < 500, cost: 0, run: () => { addCash(-500); state.bank += 500; } },
      { id: 'depall', name: 'DEPOSIT ALL CASH', tag: '$' + Math.floor(state.cash), off: state.cash < 1, cost: 0, run: () => { state.bank += Math.floor(state.cash); addCash(-Math.floor(state.cash)); } },
      { id: 'out', name: 'WITHDRAW ALL', tag: '$' + state.bank, off: state.bank < 1, cost: 0, run: () => { addCash(state.bank); state.bank = 0; } },
      { id: 'rob', name: 'ROB THE VAULT', tag: wait > 0 ? 'LOCKED ' + wait + 's' : player.weapon ? '$800-$1,800' : 'NEED A GUN', off: wait > 0 || !player.weapon, cost: 0, run: () => {
        const loot = Math.round(rand(800, 1800)); addCash(loot, true); state.robReady = Date.now() + ROB_WAIT; closeService(); addWanted(3); return 'VAULT ROBBED +$' + loot + ' · RUN!';
      } },
      { id: 'hack-chip', name: 'BANK COMPUTER · INSERT DATA CHIP', image: BAG_ITEMS.encrypted_chip.image, illegal: true, tag: '$1,000 ENERGY · 10% SUCCESS', off: !bag.items.encrypted_chip || state.cash < 1000, cost: 0, run: performBankHack },
      { id: 'hack-balance', name: 'HACK BALANCE · ADD $1,000 TO BANK', tag: state.time - state.lastHackBalance < 60 ? 'READY IN ' + Math.ceil(60 - (state.time - state.lastHackBalance)) + 's' : 'HELPER KEY REQUIRED', off: !bag.items.helper_access_key || state.time - state.lastHackBalance < 60, cost: 0, run: hackBankBalance }];
  } },
  { title: 'NIGHT MART', color: '#4dff9a', text: 'Ammo and gear on the self-service shelves. Sell contraband at the checkout display.', stock: () => [
    { id: 'pammo', name: '30 PISTOL AMMO', ...buyItem(80, 'ammo_pistol') },
    { id: 'sammo', name: '60 SMG AMMO', ...buyItem(150, 'ammo_smg') },
    { id: 'vest', name: 'ARMOR VEST · FULL ARMOR', ...buyItem(220, 'armor_vest') },
    ...[['sealed_package', 80], ['encrypted_chip', 180]].map(([item, price]) => ({ id: 'sell-' + item, name: 'SELL ' + BAG_ITEMS[item].name.toUpperCase(), image: BAG_ITEMS[item].image, illegal: BAG_ITEMS[item].illegal, tag: bag.items[item] ? '+$' + price : 'NONE IN BAG', off: !bag.items[item], cost: 0, run: () => { if (removeBagItem(item, 1)) addCash(price, true); } }))] },
  { title: 'HOTEL LUMEN', color: '#ff8ac4', text: 'Rest up, lay low from the Tide Patrol or change your look.', stock: () => [
    { id: 'sleep', name: 'SLEEP · FULL HEALTH AND ARMOR', ...pay(200, () => { player.hp = 100; player.armor = 100; }) },
    { id: 'hide', name: 'LAY LOW · CLEAR WANTED STARS', off: !state.wanted, ...pay(250 * Math.max(1, state.wanted), () => { state.wanted = 0; state.arrest = 0; resetPolice(); }) },
    { id: 'look', name: 'WARDROBE · CHANGE CHARACTER', tag: 'FREE', cost: 0, run: () => { closeService(); openCreator(false); } }] },
  { title: "TIM'S COMPUTERS", color: '#27e1ff', text: 'Premium computers and high-end gadgets. Tim sells legal goods only. His package opener and MergoTron are available at the back counter.', stock: () => [
    { id: 'emp', name: 'VEHICLE EMP CHARGE · STOPS CARS 5s', ...buyItem(45000, 'emp_charge') },
    { id: 'repair', name: 'REPAIR DRONE', ...buyItem(30000, 'repair_drone') },
    { id: 'turbo', name: 'TURBO BUTTON · REUSABLE', ...buyItem(75000, 'turbo_button') },
    { id: 'return', name: 'RETURN BUTTON · REUSABLE', ...buyItem(40000, 'return_button') },
    { id: 'signal', name: 'STREET SIGNAL BUTTON · REUSABLE', ...buyItem(25000, 'signal_button') },
    { id: 'shield', name: 'SHIELD BUTTON · 10s PROTECTION', ...buyItem(95000, 'shield_button') },
    { id: 'jump', name: 'JUMP BUTTON · REUSABLE', ...buyItem(55000, 'jump_button') },
    { id: 'open-package', name: 'PACKAGE OPENER · OPEN SECRET PACKAGE', image: BAG_ITEMS.sealed_package.image, illegal: true, tag: bag.items.sealed_package ? 'READY' : 'NEED SEALED PACKAGE', off: !bag.items.sealed_package, cost: 0, run: openPackageAtTim },
    { id: 'merge-strange', name: 'MERGOTRON · STRANGE CHIP → GLOWING CHIP', image: BAG_ITEMS.strange_glowing_chip.image, illegal: true, tag: '$100,000 POWER + $20,000 MERGE', off: !bag.items.strange_chip || state.cash < 120000, cost: 0, run: () => mergeAtTim('strange') },
    { id: 'merge-pst', name: 'MERGOTRON · GLOWING CHIP + GOLDEN BUTTON → PST', image: BAG_ITEMS.private_storage_teleporter.image, illegal: true, tag: state.pstExchanged || state.rooftopPropertyOwned?.length ? 'PST PERMANENTLY RETIRED' : '$20,000 MERGE', off: !!state.pstExchanged || !!state.rooftopPropertyOwned?.length || !bag.items.strange_glowing_chip || !bag.items.golden_button || state.cash < 20000, cost: 0, run: () => mergeAtTim('pst') }] },
  { title: 'AUTO GARAGE', color: '#ffb84d', text: 'Tune up your ride with advanced workshop equipment. Permanent tuning applies to every car you drive.', stock: () => [
    { id: 'engine-tune', name: 'ENGINE TUNE · PERMANENT', tag: state.engineTune >= 3 ? 'MAX LEVEL' : `LEVEL ${state.engineTune}/3 · $${(4000 + state.engineTune * 5000).toLocaleString('en-US')}`, cost: 4000 + state.engineTune * 5000, off: state.engineTune >= 3, run: () => purchaseGarageUpgrade('engineTune', 4000, 5000, 'ENGINE TUNED') },
    { id: 'handling-tune', name: 'HANDLING KIT · PERMANENT', tag: state.handlingTune >= 3 ? 'MAX LEVEL' : `LEVEL ${state.handlingTune}/3 · $${(3000 + state.handlingTune * 4500).toLocaleString('en-US')}`, cost: 3000 + state.handlingTune * 4500, off: state.handlingTune >= 3, run: () => purchaseGarageUpgrade('handlingTune', 3000, 4500, 'HANDLING UPGRADED') },
    { id: 'repair', name: 'REPAIR DRONE', ...buyItem(18000, 'repair_drone') },
    { id: 'turbo', name: 'TURBO BUTTON', ...buyItem(42000, 'turbo_button') }] },
  { title: 'GADGET LAB', color: '#8d5bff', text: 'Small tools and clever devices for getting around Kairo Atoll.', stock: () => [
    { id: 'emp', name: 'VEHICLE EMP CHARGE', ...buyItem(52000, 'emp_charge') },
    { id: 'signal', name: 'STREET SIGNAL BUTTON', ...buyItem(18000, 'signal_button') },
    { id: 'return', name: 'RETURN BUTTON', ...buyItem(35000, 'return_button') },
    { id: 'jump', name: 'JUMP BUTTON', ...buyItem(28000, 'jump_button') },
    { id: 'shield', name: 'SHIELD BUTTON', ...buyItem(60000, 'shield_button') }] },
  { title: 'HARBOR OUTFITTERS', color: '#4dff9a', text: 'Legal supplies, food and protective equipment.', stock: () => [
    { id: 'med', name: 'MEDKIT', ...buyItem(650, 'medkit') },
    { id: 'vest', name: 'ARMOR VEST', ...buyItem(1200, 'armor_vest') },
    { id: 'feast', name: 'CHEF FEAST', ...buyItem(300, 'feast') }] }
];
function openPackageOutcome() {
  if (!state.serviceOpen || state.shop !== 5) return { ok: false, msg: "PACKAGE OPENER IS ONLY AVAILABLE AT TIM'S COMPUTERS" };
  if (!bag.items.sealed_package) return { ok: false, msg: 'YOU NEED A SEALED PACKAGE' };
  const roll = Math.random();
  // Package rewards should be exciting, but their expected cash value must stay below the $150 dealer price.
  if (roll < 0.12) {
    const cash = Math.round(rand(250, 650));
    removeBagItem('sealed_package', 1);
    addCash(cash, true);
    return { ok: true, msg: 'PACKAGE OPENED · CASH FOUND +$' + cash };
  }
  const rewards = ['encrypted_chip', 'strange_chip', 'golden_button', 'strange_chip', 'golden_button'];
  const reward = pick(rewards), rewardName = BAG_ITEMS[reward].name;
  removeBagItem('sealed_package', 1);
  if (!addBagItem(reward, 1)) {
    addBagItem('sealed_package', 1);
    return { ok: false, msg: 'BAG FULL · MAKE ROOM FIRST' };
  }
  return { ok: true, msg: 'PACKAGE OPENED · FOUND ' + rewardName.toUpperCase() };
}
function openPackageAtTim() {
  if (!state.serviceOpen || state.shop !== 5) return "PACKAGE OPENER IS ONLY AVAILABLE AT TIM'S COMPUTERS";
  const result = openPackageOutcome();
  if (result.ok) { renderBag(); renderHotbar(); updateHud(); saveGame(); }
  return result.msg;
}
function mergeAtTim(recipe) {
  if (recipe === 'pst' && (state.pstExchanged || state.rooftopPropertyOwned?.length)) return 'PST CANNOT BE CRAFTED AGAIN AFTER PROPERTY EXCHANGE';
  const recipes = {
    strange: {
      inputs: [['strange_chip', 1]], output: 'strange_glowing_chip', fee: 120000,
      fail: 'MERGOTRON NEEDS 1 STRANGE CHIP + $120,000 POWER AND MERGE FEE',
      success: 'MERGOTRON COMPLETE · 1 STRANGE CHIP CONSUMED · STRANGE GLOWING CHIP CREATED'
    },
    pst: {
      inputs: [['strange_glowing_chip', 1], ['golden_button', 1]], output: 'private_storage_teleporter', fee: 20000,
      fail: 'MERGOTRON NEEDS 1 GLOWING CHIP + 1 GOLDEN BUTTON + $20,000',
      success: 'MERGOTRON COMPLETE · BOTH INGREDIENTS CONSUMED · PRIVATESTORAGE TELEPORTER CREATED'
    }
  };
  const def = recipes[recipe];
  if (!def) return 'UNKNOWN MERGOTRON RECIPE';
  for (const [id, quantity] of def.inputs) {
    if ((bag.items[id] || 0) < quantity) return def.fail;
  }
  if (state.cash < def.fee) return def.fail;
  // Snapshot before mutation so the recipe is all-or-nothing if the bag cannot fit the result.
  const before = JSON.parse(JSON.stringify(bag));
  for (const [id, quantity] of def.inputs) {
    if (!removeBagItem(id, quantity)) {
      bag = before; renderBag(); renderHotbar();
      return 'MERGE FAILED · INGREDIENTS RESTORED';
    }
  }
  if (!addBagItem(def.output, 1)) {
    bag = before; renderBag(); renderHotbar();
    return 'BAG FULL · MAKE ROOM FIRST · INGREDIENTS RESTORED';
  }
  addCash(-def.fee);
  renderBag(); renderHotbar(); saveGame();
  return def.success;
}
function performBankHack() {
  if (!bag.items.encrypted_chip) return 'THE BANK COMPUTER NEEDS AN ENCRYPTED DATA CHIP';
  if (state.cash < 1000) return 'THE CHIP NEEDS $1,000 OF ENERGY';
  removeBagItem('encrypted_chip', 1);
  addCash(-1000);
  if (Math.random() < 0.10) {
    state.bankHackAccess = true;
    if (!bag.items.helper_access_key) addBagItem('helper_access_key', 1);
    return 'BANK SYSTEM ACCESS GRANTED · HELPER ACCESS KEY ACQUIRED · PERMANENT';
  }
  state.bankRaidActive = true;
  addWanted(5);
  spawnBankRaid();
  return 'BANK HACK FAILED · 5-STAR ALERT · ARMORED RESPONSE INBOUND';
}
function hackBankBalance() {
  if (!bag.items.helper_access_key) return 'HELPER ACCESS KEY REQUIRED';
  const wait = 60 - (state.time - state.lastHackBalance);
  if (wait > 0) return 'HACK BALANCE READY IN ' + Math.ceil(wait) + 's';
  state.lastHackBalance = state.time;
  state.bank += 1000;
  state.bankHackAccess = true;
  return 'HELPER ACCESS · +$1,000 DEPOSITED INTO BANK';
}
function useHelperAccessKey() {
  if (!state.bankHackAccess || !bag.items.helper_access_key) return { msg: 'BANK SYSTEM ACCESS NOT UNLOCKED' };
  if (state.inventoryOpen) closeBag();
  openService('remoteBank', null);
  return { ok: true, msg: 'HELPER ACCESS KEY · REMOTE BANK LINK OPEN' };
}
function useRemoteBankAction(action) {
  let message = '';
  if (action === 'bank-remote-deposit') {
    const amount = Math.floor(state.cash);
    if (!amount) return;
    state.bank += amount; addCash(-amount); message = 'REMOTE DEPOSIT · +$' + amount.toLocaleString('en-US');
  } else if (action === 'bank-remote-withdraw') {
    const amount = Math.floor(state.bank);
    if (!amount) return;
    state.bank = 0; addCash(amount); message = 'REMOTE WITHDRAWAL · +$' + amount.toLocaleString('en-US');
  } else if (action === 'bank-remote-hack') message = hackBankBalance();
  updateHud(); saveGame(); renderRemoteBank(); toast(message || 'BANK LINK READY');
}
function renderRemoteBank() {
  $('serviceButtons').innerHTML = `
    <button class="service-option" data-service-action="bank-remote-deposit" ${state.cash < 1 ? 'disabled' : ''}><span>DEPOSIT ALL CASH · $${Math.floor(state.cash).toLocaleString('en-US')}</span><span>BANK $${Math.floor(state.bank).toLocaleString('en-US')}</span></button>
    <button class="service-option" data-service-action="bank-remote-withdraw" ${state.bank < 1 ? 'disabled' : ''}><span>WITHDRAW ALL BANK FUNDS</span><span>$${Math.floor(state.bank).toLocaleString('en-US')}</span></button>
    <button class="service-option" data-service-action="bank-remote-hack" ${state.time - state.lastHackBalance < 60 ? 'disabled' : ''}><span>HACK BALANCE · ADD $1,000 / MINUTE</span><span>${state.time - state.lastHackBalance < 60 ? 'READY IN ' + Math.ceil(60 - (state.time - state.lastHackBalance)) + 's' : 'READY'}</span></button>`;
}
function parseStorageCashAmount(rawValue, availableValue) {
  const raw = String(rawValue ?? '').trim();
  if (!/^\d+$/.test(raw)) return { error: 'ENTER A WHOLE NUMBER' };
  const amount = Number(raw);
  const available = Math.max(0, Math.floor(Number(availableValue) || 0));
  if (!Number.isSafeInteger(amount) || amount < 1) return { error: 'AMOUNT MUST BE A POSITIVE INTEGER' };
  if (amount > available) return { error: 'NOT ENOUGH FUNDS · AVAILABLE $' + available.toLocaleString('en-US') };
  return { amount };
}
function renderStorageCash() {
  const store = state.privateStorage || (state.privateStorage = { cash: 0, items: {} });
  const walletCash = Math.max(0, Math.floor(state.cash));
  const storedCash = Math.max(0, Math.floor(store.cash || 0));
  $('serviceButtons').innerHTML = `
    <div class="storage-deposit"><div class="storage-deposit-info"><strong>DEPOSIT CASH</strong><small>WALLET · $${walletCash.toLocaleString('en-US')}</small></div><input id="storageDepositAmount" type="number" inputmode="numeric" step="1" min="1" max="${walletCash}" autocomplete="off" aria-label="Whole-number cash amount to deposit" placeholder="Amount" value="${Math.min(100, walletCash)}"><button class="storage-deposit-button" data-service-action="storage-deposit-cash" ${walletCash < 1 ? 'disabled' : ''}>DEPOSIT</button></div>
    <div class="storage-deposit"><div class="storage-deposit-info"><strong>WITHDRAW CASH</strong><small>STORED · $${storedCash.toLocaleString('en-US')}</small></div><input id="storageWithdrawAmount" type="number" inputmode="numeric" step="1" min="1" max="${storedCash}" autocomplete="off" aria-label="Whole-number cash amount to withdraw" placeholder="Amount" value="${Math.min(100, storedCash)}"><button class="storage-deposit-button" data-service-action="storage-withdraw-cash" ${storedCash < 1 ? 'disabled' : ''}>WITHDRAW</button></div>`;
}
function updatePrivateStorageShelfDisplay() {
  if (!privateStorageShelfDisplay) return;
  while (privateStorageShelfDisplay.children.length) {
    const child = privateStorageShelfDisplay.children[0];
    privateStorageShelfDisplay.remove(child);
    child.traverse?.(node => {
      if (node.geometry) node.geometry.dispose();
      if (node.material) {
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        materials.forEach(material => { if (material.map) material.map.dispose(); material.dispose(); });
      }
    });
  }
  const items = Object.entries((state.privateStorage && state.privateStorage.items) || {})
    .filter(([id, count]) => BAG_ITEMS[id] && Number(count) > 0)
    .sort((a, b) => a[0].localeCompare(b[0])).slice(0, 8);
  items.forEach(([id, count], index) => {
    const item = BAG_ITEMS[id];
    const col = index % 4, row = Math.floor(index / 4);
    const z = privateStorageShelf.z - 2.7 + col * 1.8;
    const y = row ? 2.28 : 1.2;
    const color = Number.isFinite(item.color) ? item.color : (item.illegal ? 0xb06bff : 0x25e6ff);
    const productMaterial = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.55, roughness: 0.48, metalness: 0.12 });
    const product = new THREE.Mesh(item.type === 'GADGET' ? new THREE.OctahedronGeometry(0.25, 0) : new THREE.BoxGeometry(0.38, 0.38, 0.38), productMaterial);
    product.position.set(privateStorageShelf.x - 0.27, y, z); privateStorageShelfDisplay.add(product);
    const tagTex = canvasTexture(256, 64, ctx => {
      ctx.fillStyle = '#071225'; ctx.fillRect(0, 0, 256, 64);
      ctx.strokeStyle = '#25e6ff'; ctx.lineWidth = 3; ctx.strokeRect(2, 2, 252, 60);
      ctx.fillStyle = '#effaff'; ctx.font = 'bold 19px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText((item.name || id).toUpperCase().slice(0, 20) + ' ×' + Math.floor(count), 128, 33, 240);
    });
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 0.3), new THREE.MeshBasicMaterial({ map: tagTex, side: THREE.DoubleSide }));
    tag.position.set(privateStorageShelf.x - 0.25, y - 0.38, z); tag.rotation.y = -Math.PI / 2; privateStorageShelfDisplay.add(tag);
  });
}
function renderStorageItems() {
  const store = state.privateStorage || (state.privateStorage = { cash: 0, items: {} });
  store.items = store.items || {};
  updatePrivateStorageShelfDisplay();
  const rows = [];
  const ids = new Set([...Object.keys(bag.items), ...Object.keys(store.items)]);
  [...ids].sort().forEach(id => {
    const item = BAG_ITEMS[id];
    if (!item) return;
    const carried = Math.max(0, Math.floor(bag.items[id] || 0));
    const saved = Math.max(0, Math.floor(store.items[id] || 0));
    rows.push(`<button class="service-option" data-service-action="storage-store-${id}" ${carried < 1 ? 'disabled' : ''}><img class="service-item-img" src="${item.image}" alt=""><span class="service-option-name">STORE ${item.name.toUpperCase()} ×${carried}${item.illegal ? ' · ILLEGAL' : ''}</span><span>STORE</span></button>`);
    rows.push(`<button class="service-option" data-service-action="storage-take-${id}" ${saved < 1 ? 'disabled' : ''}><img class="service-item-img" src="${item.image}" alt=""><span class="service-option-name">TAKE ${item.name.toUpperCase()} ×${saved}${item.illegal ? ' · ILLEGAL' : ''}</span><span>TAKE</span></button>`);
  });
  if (!rows.length) rows.push('<p class="service-empty">NO ITEMS TO STORE OR RETRIEVE. YOUR SHELVES ARE EMPTY.</p>');
  $('serviceButtons').innerHTML = rows.join('');
}
function renderStorage() { renderStorageCash(); }
function useStorageAction(action) {
  const store = state.privateStorage || (state.privateStorage = { cash: 0, items: {} });
  store.items = store.items || {};
  let message = '';
  if (action === 'storage-deposit-cash') {
    const parsed = parseStorageCashAmount($('storageDepositAmount')?.value, state.cash);
    if (parsed.error) return toast(parsed.error.replace('FUNDS', 'CASH'));
    const amount = parsed.amount;
    store.cash += amount; addCash(-amount); message = 'CASH STORED · $' + amount.toLocaleString('en-US');
  } else if (action === 'storage-withdraw-cash') {
    const parsed = parseStorageCashAmount($('storageWithdrawAmount')?.value, store.cash);
    if (parsed.error) return toast(parsed.error.replace('FUNDS', 'STORED CASH'));
    const amount = parsed.amount;
    store.cash = Math.max(0, Math.floor(store.cash || 0) - amount);
    addCash(amount); message = 'CASH WITHDRAWN · $' + amount.toLocaleString('en-US');
  } else {
    const match = action.match(/^storage-(store|take)-([a-z0-9_]+)$/);
    if (!match) return;
    const [, mode, id] = match, item = BAG_ITEMS[id];
    if (!item) return;
    if (mode === 'store') {
      const amount = bag.items[id] || 0;
      if (!amount || !removeBagItem(id, amount)) return;
      store.items[id] = (store.items[id] || 0) + amount;
      message = 'STORED ' + item.name.toUpperCase() + ' ×' + amount;
    } else {
      const amount = store.items[id] || 0;
      if (!amount || !addBagItem(id, amount)) return toast('BAG FULL · MAKE ROOM FIRST');
      delete store.items[id];
      message = 'WITHDREW ' + item.name.toUpperCase() + ' ×' + amount;
    }
  }
  if (state.storagePanelMode === 'items') renderStorageItems(); else renderStorageCash();
  renderBag(); updateHud(); saveGame(); toast(message);
}
function renderShop() {
  $('serviceButtons').innerHTML = SHOPS[state.shop].stock().map(o =>
    `<button class="service-option" data-service-action="shop-${o.id}" ${o.off || !wallet(o.cost) ? 'disabled' : ''}>${o.itemImage || o.image ? `<img class="service-item-img" src="${o.itemImage || o.image}" alt="">` : ''}${o.illegal ? '<b class="service-illegal">ILLEGAL</b>' : ''}<span class="service-option-name">${o.name}</span><span>${o.tag || '$' + o.cost.toLocaleString('en-US')}</span></button>`).join('');
}
function useShop(id) {
  const o = SHOPS[state.shop].stock().find(x => x.id === id);
  if (!o || o.off || !wallet(o.cost)) return;
  const message = o.run();
  updateHud(); renderBag(); renderHotbar(); saveGame(); toast(message || o.name);
  if (state.serviceOpen) renderShop();
}
// ---------- Kairo Atoll city life: street businesses, NPC activities, events and secrets ----------
const CITY_BUSINESSES = {
  coffee: {
    title: 'BAY BREW COFFEE', text: 'A tiny coffee cart for people who are always one block late.', stock: [
      { id: 'coffee', name: 'BAY BREW · SPRINT BOOST 45s', cost: 85, effect: 'boost45' },
      { id: 'double', name: 'DOUBLE SHOT · SPRINT BOOST 90s', cost: 145, effect: 'boost90' }
    ]
  },
  fish: {
    title: 'OLD PIER FISH MARKET', text: 'Fresh catch from the harbor, served hot from the pan.', stock: [
      { id: 'fish', name: 'GRILLED CATCH · +35 HEALTH', cost: 110, effect: 'health35' },
      { id: 'feast', name: 'HARBOR FEAST · +75 HEALTH', cost: 210, effect: 'health75' }
    ]
  },
  outfitters: {
    title: 'SEABREEZE OUTFITTERS', text: 'Light protective gear and supplies for a long day around the island.', stock: [
      { id: 'padding', name: 'DOCKSIDE PADDING · +30 ARMOR', cost: 185, effect: 'armor30' },
      { id: 'jacket', name: 'WEATHERPROOF JACKET · +65 ARMOR', cost: 340, effect: 'armor65' }
    ]
  }
};
const CITY_EVENTS = {
  neon_circuit: {
    title: 'NEON CIRCUIT', desc: 'Race through five glowing city checkpoints before the timer expires.',
    time: 105, reward: 2400, xp: 260,
    points: [{ x: 160, z: 0 }, { x: 160, z: 160 }, { x: 0, z: 160 }, { x: -80, z: 80 }, { x: -160, z: 0 }]
  },
  delivery_rush: {
    title: 'DELIVERY RUSH', desc: 'Run a five-stop city delivery route for the night market.',
    time: 125, reward: 2850, xp: 300,
    points: [{ x: -240, z: -160 }, { x: -160, z: -80 }, { x: -80, z: 0 }, { x: 80, z: 80 }, { x: 240, z: 160 }]
  },
  beach_cleanup: {
    title: 'BEACH CLEANUP', desc: 'Walk the shoreline and collect five pieces of litter before the tide comes in.',
    time: 180, reward: 1950, xp: 220,
    points: [{ x: -280, z: 344 }, { x: -145, z: 344 }, { x: 0, z: 344 }, { x: 145, z: 344 }, { x: 280, z: 344 }]
  }
};
const CITY_TRANSIT_STOPS = [
  { id: 'central', name: 'CENTRAL PLAZA', x: 10, z: -10 },
  { id: 'west', name: 'WEST MARKET', x: -310, z: 10 },
  { id: 'harbor', name: 'HARBOR WALK', x: 10, z: 340 }
];
// Kairo uses a 12-minute in-game day (30 real seconds per game hour).
// Every NPC follows deterministic routes, so routines are repeatable and do not scatter into the canals.
const CITY_DAY_SECONDS = 720;
const CITY_NPC_DEFS = [
  {
    id: 'coffee', role: 'business', businessId: 'coffee', name: 'MIRA', x: 90, z: 10, shirt: 0x28a985, label: 'BAY BREW',
    dialogue: { greeting: 'The espresso machine is temperamental, but the coffee is worth it.', tip: 'The central plaza is quietest just after the morning rush.', rumor: 'Someone keeps leaving tiny blue stickers near the canal bridges.', activity: 'I am keeping the plaza fuelled with coffee.' },
    schedule: [
      { start: 0, end: 6, activity: 'closing the coffee cart', pose: 'working', route: [{ x: 90, z: 13 }] },
      { start: 6, end: 11, activity: 'opening Bay Brew', pose: 'working', route: [{ x: 88, z: 12 }, { x: 80, z: 0, pause: 3 }, { x: 80, z: 80, pause: 4 }, { x: 160, z: 80, pause: 3 }, { x: 160, z: 0, pause: 4 }] },
      { start: 11, end: 18, activity: 'serving the plaza crowd', pose: 'working', route: [{ x: 80, z: 0, pause: 5 }, { x: 0, z: 0, pause: 3 }, { x: 0, z: 80, pause: 5 }, { x: 80, z: 80, pause: 4 }] },
      { start: 18, end: 22, activity: 'taking a supply walk', pose: 'walking', route: [{ x: 160, z: 0 }, { x: 160, z: -80, pause: 4 }, { x: 80, z: -80 }, { x: 80, z: 0, pause: 5 }] },
      { start: 22, end: 24, activity: 'winding down at the cart', pose: 'resting', route: [{ x: 90, z: 13 }] }
    ]
  },
  {
    id: 'fish', role: 'business', businessId: 'fish', name: 'UNCLE REN', x: -250, z: 338, shirt: 0xd47a42, label: 'FISH MARKET',
    dialogue: { greeting: 'Fresh catch today. The tide has been kind to us.', tip: 'Follow the beach road east for a lovely view of the harbour.', rumor: 'A regular swears there is something glowing under the old canal bridge.', activity: 'I keep the fish market supplied and the grill hot.' },
    schedule: [
      { start: 0, end: 5, activity: 'resting after the market', pose: 'resting', route: [{ x: -250, z: 341 }] },
      { start: 5, end: 10, activity: 'checking the morning catch', pose: 'working', route: [{ x: -250, z: 341 }, { x: -320, z: 344, pause: 4 }, { x: -240, z: 344, pause: 4 }, { x: -160, z: 344, pause: 4 }] },
      { start: 10, end: 17, activity: 'serving the fish market', pose: 'working', route: [{ x: -240, z: 344, pause: 7 }, { x: -250, z: 341, pause: 6 }] },
      { start: 17, end: 22, activity: 'walking the pier', pose: 'walking', route: [{ x: -240, z: 344 }, { x: -160, z: 344, pause: 3 }, { x: -80, z: 344, pause: 4 }, { x: -160, z: 344 }] },
      { start: 22, end: 24, activity: 'packing up the stall', pose: 'working', route: [{ x: -250, z: 341 }] }
    ]
  },
  {
    id: 'outfitters', role: 'business', businessId: 'outfitters', name: 'SOLA', x: 250, z: 338, shirt: 0x3e9b86, label: 'OUTFITTERS',
    dialogue: { greeting: 'Good gear makes a long island day much easier.', tip: 'The east beach path is a safe way to explore the shoreline.', rumor: 'There is a quiet spot near the seawall where the neon reflects in the water.', activity: 'I am sorting supplies and checking straps.' },
    schedule: [
      { start: 0, end: 6, activity: 'checking the stockroom', pose: 'working', route: [{ x: 250, z: 341 }] },
      { start: 6, end: 12, activity: 'opening the outfitters', pose: 'working', route: [{ x: 250, z: 341 }, { x: 320, z: 344, pause: 4 }, { x: 240, z: 344, pause: 4 }] },
      { start: 12, end: 18, activity: 'checking the east beach path', pose: 'walking', route: [{ x: 240, z: 344 }, { x: 160, z: 344, pause: 4 }, { x: 240, z: 320, pause: 4 }, { x: 320, z: 320 }] },
      { start: 18, end: 24, activity: 'helping late customers', pose: 'working', route: [{ x: 250, z: 341, pause: 6 }] }
    ]
  },
  {
    id: 'dispatcher', role: 'events', eventFilter: ['neon_circuit', 'delivery_rush'], name: 'JUNO', x: -150, z: 10, shirt: 0x4b77c9, label: 'CITY EVENTS',
    dialogue: { greeting: 'The city never runs out of things to do.', tip: 'Try the Neon Circuit when the main roads are clear.', rumor: 'The night market crew has been planning a surprise route.', activity: 'I am putting together the next community event.' },
    schedule: [
      { start: 0, end: 7, activity: 'reviewing event notes', pose: 'working', route: [{ x: -150, z: 13 }] },
      { start: 7, end: 12, activity: 'walking the west blocks', pose: 'walking', route: [{ x: -160, z: 0 }, { x: -160, z: -80, pause: 3 }, { x: -80, z: -80, pause: 3 }, { x: -80, z: 0 }] },
      { start: 12, end: 19, activity: 'checking event checkpoints', pose: 'working', route: [{ x: -160, z: 0 }, { x: -80, z: 0, pause: 3 }, { x: 0, z: 0, pause: 3 }, { x: -80, z: 80 }] },
      { start: 19, end: 24, activity: 'hosting the evening desk', pose: 'working', route: [{ x: -150, z: 13 }] }
    ]
  },
  {
    id: 'lifeguard', role: 'events', eventFilter: ['beach_cleanup'], name: 'LIFEGUARD KAI', x: 0, z: 340, shirt: 0xe34949, label: 'BEACH EVENTS',
    dialogue: { greeting: 'Keep an eye on the water and leave the beach cleaner than you found it.', tip: 'The beach cleanup route runs from the west umbrellas to the east shore.', rumor: 'A few people have spotted a strange light near the far eastern sand.', activity: 'I am patrolling the shoreline.' },
    schedule: [
      { start: 0, end: 6, activity: 'resting in the lifeguard area', pose: 'resting', route: [{ x: 0, z: 343 }] },
      { start: 6, end: 12, activity: 'walking the west beach', pose: 'walking', route: [{ x: 0, z: 344 }, { x: 0, z: 320, pause: 2 }, { x: -80, z: 320, pause: 3 }, { x: -160, z: 320, pause: 3 }, { x: -160, z: 344, pause: 3 }] },
      { start: 12, end: 19, activity: 'patrolling the shoreline', pose: 'walking', route: [{ x: 0, z: 344 }, { x: 0, z: 320, pause: 2 }, { x: 80, z: 320, pause: 3 }, { x: 160, z: 320, pause: 3 }, { x: 160, z: 344, pause: 3 }] },
      { start: 19, end: 24, activity: 'closing the beach station', pose: 'working', route: [{ x: 0, z: 343 }] }
    ]
  },
  {
    id: 'busker', role: 'busker', name: 'REMI', x: -90, z: -90, shirt: 0x9859cf, label: 'OPEN MIC',
    dialogue: { greeting: 'Got a new rhythm tonight. Stay a while if you like.', tip: 'The plaza gets a great crowd once the evening lights come on.', rumor: 'A hidden cache is said to be tucked away near a bridge.', activity: 'I am practising a new set for the evening crowd.' },
    schedule: [
      { start: 0, end: 7, activity: 'resting after the show', pose: 'resting', route: [{ x: -90, z: -87 }] },
      { start: 7, end: 14, activity: 'walking around for inspiration', pose: 'walking', route: [{ x: -80, z: -80 }, { x: 0, z: -80, pause: 3 }, { x: 0, z: 0, pause: 3 }, { x: -80, z: 0 }] },
      { start: 14, end: 22, activity: 'busking for the plaza crowd', pose: 'busking', route: [{ x: -90, z: -87, pause: 12 }] },
      { start: 22, end: 24, activity: 'packing away the music gear', pose: 'working', route: [{ x: -90, z: -87 }] }
    ]
  },
  {
    id: 'guide', role: 'guide', name: 'MAY', x: 170, z: -150, shirt: 0xc28b38, label: 'VISITOR INFO',
    dialogue: { greeting: 'Welcome to Kairo Atoll. There is more to this place than the main boulevard.', tip: 'The central plaza connects quickly to the market and the waterfront.', rumor: 'If you see a violet shimmer near the ground, take a closer look.', activity: 'I am showing visitors around the island.' },
    schedule: [
      { start: 0, end: 7, activity: 'resting before the tours', pose: 'resting', route: [{ x: 170, z: -147 }] },
      { start: 7, end: 12, activity: 'giving a morning walking tour', pose: 'walking', route: [{ x: 160, z: -160 }, { x: 80, z: -160, pause: 3 }, { x: 80, z: -80, pause: 3 }, { x: 160, z: -80 }] },
      { start: 12, end: 18, activity: 'showing visitors the east blocks', pose: 'walking', route: [{ x: 160, z: -160 }, { x: 240, z: -160, pause: 3 }, { x: 240, z: -80, pause: 3 }, { x: 160, z: -80 }] },
      { start: 18, end: 24, activity: 'answering late visitor questions', pose: 'chatting', route: [{ x: 170, z: -147 }] }
    ]
  },
  {
    id: 'transit_central', role: 'transit', name: 'CENTRAL ATTENDANT', x: 10, z: -10, shirt: 0x2a8799, label: 'TRANSIT',
    dialogue: { greeting: 'Central Plaza is the easiest place to change routes.', tip: 'West Market and Harbor Walk are both a short ride away.', rumor: 'The transit cameras catch plenty of strange late-night visitors.', activity: 'I am keeping the central stop moving.' },
    schedule: [
      { start: 0, end: 6, activity: 'checking the empty platform', pose: 'working', route: [{ x: 10, z: -7 }] },
      { start: 6, end: 13, activity: 'helping the morning commuters', pose: 'chatting', route: [{ x: 0, z: 0, pause: 5 }, { x: 80, z: 0, pause: 5 }, { x: 80, z: -80, pause: 4 }, { x: 0, z: -80 }] },
      { start: 13, end: 20, activity: 'walking the central platforms', pose: 'walking', route: [{ x: 0, z: 0 }, { x: -80, z: 0, pause: 4 }, { x: -80, z: -80, pause: 4 }, { x: 0, z: -80 }] },
      { start: 20, end: 24, activity: 'closing the ticket desk', pose: 'working', route: [{ x: 10, z: -7 }] }
    ]
  },
  {
    id: 'transit_west', role: 'transit', name: 'WEST ATTENDANT', x: -310, z: 10, shirt: 0x2a8799, label: 'TRANSIT',
    dialogue: { greeting: 'Welcome to West Market stop.', tip: 'The market stalls are a few steps north of here.', rumor: 'A courier keeps asking about an unopened shortcut in the west blocks.', activity: 'I am helping people get across the island.' },
    schedule: [
      { start: 0, end: 6, activity: 'checking the west platform', pose: 'working', route: [{ x: -310, z: 13 }] },
      { start: 6, end: 14, activity: 'guiding market commuters', pose: 'chatting', route: [{ x: -320, z: 0, pause: 4 }, { x: -240, z: 0, pause: 4 }, { x: -240, z: 80, pause: 4 }, { x: -320, z: 80 }] },
      { start: 14, end: 21, activity: 'patrolling the market road', pose: 'walking', route: [{ x: -320, z: 0 }, { x: -320, z: -80, pause: 4 }, { x: -240, z: -80, pause: 4 }, { x: -240, z: 0 }] },
      { start: 21, end: 24, activity: 'closing the west ticket desk', pose: 'working', route: [{ x: -310, z: 13 }] }
    ]
  },
  {
    id: 'transit_harbor', role: 'transit', name: 'HARBOR ATTENDANT', x: 10, z: 340, shirt: 0x2a8799, label: 'TRANSIT',
    dialogue: { greeting: 'Harbor Walk stop. Mind the sea breeze.', tip: 'The fish market and outfitters are along the beach road.', rumor: 'People keep finding unusual things in the sand after a storm.', activity: 'I am keeping the harbor stop ready.' },
    schedule: [
      { start: 0, end: 6, activity: 'watching the quiet harbor', pose: 'resting', route: [{ x: 10, z: 343 }] },
      { start: 6, end: 14, activity: 'helping beach visitors', pose: 'chatting', route: [{ x: 0, z: 344, pause: 4 }, { x: 80, z: 344, pause: 4 }, { x: 80, z: 320, pause: 4 }, { x: 0, z: 320 }] },
      { start: 14, end: 21, activity: 'walking the harbor road', pose: 'walking', route: [{ x: 0, z: 344 }, { x: -80, z: 344, pause: 4 }, { x: -80, z: 320, pause: 4 }, { x: 0, z: 320 }] },
      { start: 21, end: 24, activity: 'closing the harbor ticket desk', pose: 'working', route: [{ x: 10, z: 343 }] }
    ]
  },
  {
    id: 'nia', role: 'resident', name: 'NIA', x: -160, z: -160, shirt: 0xc84f9e,
    dialogue: { greeting: 'I paint little pieces of the city so people remember it.', tip: 'The west blocks have some great walls and quiet corners.', rumor: 'I saw a violet flicker near the north canal after midnight.', activity: 'I am sketching the city lights.' },
    schedule: [
      { start: 0, end: 7, activity: 'resting at home', pose: 'resting', route: [{ x: -160, z: -157 }] },
      { start: 7, end: 13, activity: 'painting around the west blocks', pose: 'working', route: [{ x: -160, z: -160, pause: 8 }, { x: -80, z: -160, pause: 8 }, { x: -80, z: -240, pause: 8 }] },
      { start: 13, end: 19, activity: 'looking for new mural spots', pose: 'walking', route: [{ x: -160, z: -160 }, { x: -240, z: -160, pause: 4 }, { x: -240, z: -80, pause: 4 }, { x: -160, z: -80 }] },
      { start: 19, end: 24, activity: 'painting under the neon signs', pose: 'working', route: [{ x: -160, z: -160, pause: 8 }, { x: -80, z: -160, pause: 8 }] }
    ]
  },
  {
    id: 'dex', role: 'resident', name: 'DEX', x: 80, z: 160, shirt: 0x3f94cb,
    dialogue: { greeting: 'Courier shift. If I stop moving, I lose time.', tip: 'Take the east-west avenue to cross the island quickly.', rumor: 'Someone is leaving tiny delivery tags by the old waterfront.', activity: 'I am running a courier route.' },
    schedule: [
      { start: 0, end: 6, activity: 'sorting delivery notes', pose: 'working', route: [{ x: 80, z: 163 }] },
      { start: 6, end: 12, activity: 'running the morning deliveries', pose: 'walking', route: [{ x: 80, z: 160 }, { x: 160, z: 160 }, { x: 160, z: 80 }, { x: 240, z: 80 }] },
      { start: 12, end: 19, activity: 'crossing the east blocks', pose: 'walking', route: [{ x: 240, z: 80 }, { x: 240, z: 160 }, { x: 160, z: 160 }, { x: 80, z: 160 }] },
      { start: 19, end: 24, activity: 'finishing the last deliveries', pose: 'walking', route: [{ x: 80, z: 160 }, { x: 0, z: 160 }, { x: 0, z: 80 }] }
    ]
  },
  {
    id: 'lani', role: 'resident', name: 'LANI', x: -240, z: 80, shirt: 0xd4a34b,
    dialogue: { greeting: 'I know every stall in West Market.', tip: 'The west market is busiest around midday.', rumor: 'A market seller says the old bridge has a secret worth finding.', activity: 'I am browsing the market stalls.' },
    schedule: [
      { start: 0, end: 7, activity: 'resting before market opens', pose: 'resting', route: [{ x: -240, z: 83 }] },
      { start: 7, end: 13, activity: 'shopping at West Market', pose: 'walking', route: [{ x: -240, z: 80 }, { x: -320, z: 80, pause: 5 }, { x: -320, z: 0, pause: 4 }, { x: -240, z: 0 }] },
      { start: 13, end: 18, activity: 'meeting friends by the market', pose: 'chatting', route: [{ x: -240, z: 0, pause: 10 }, { x: -160, z: 0, pause: 10 }] },
      { start: 18, end: 24, activity: 'walking home through the west blocks', pose: 'walking', route: [{ x: -240, z: 80 }, { x: -160, z: 80 }, { x: -160, z: 160 }] }
    ]
  },
  {
    id: 'sol', role: 'resident', name: 'SOL', x: 160, z: 320, shirt: 0x58a887,
    dialogue: { greeting: 'The harbor is best when the wind is calm.', tip: 'Follow the beach road to see the whole waterfront.', rumor: 'A storm washed something unusual onto the eastern beach.', activity: 'I am checking the fishing spots.' },
    schedule: [
      { start: 0, end: 6, activity: 'resting by the harbor', pose: 'resting', route: [{ x: 160, z: 323 }] },
      { start: 6, end: 12, activity: 'checking the fishing spots', pose: 'walking', route: [{ x: 160, z: 344 }, { x: 160, z: 320, pause: 3 }, { x: 80, z: 320, pause: 5 }, { x: 0, z: 320, pause: 3 }, { x: 0, z: 344, pause: 5 }] },
      { start: 12, end: 19, activity: 'walking the waterfront', pose: 'walking', route: [{ x: 160, z: 344 }, { x: 240, z: 344, pause: 4 }, { x: 320, z: 344, pause: 5 }, { x: 320, z: 320, pause: 3 }, { x: 240, z: 320 }] },
      { start: 19, end: 24, activity: 'watching the harbor lights', pose: 'resting', route: [{ x: 160, z: 323 }] }
    ]
  },
  {
    id: 'ori', role: 'resident', name: 'ORI', x: -80, z: 160, shirt: 0x9a73cf,
    dialogue: { greeting: 'I like taking the long way around. You notice more that way.', tip: 'The north and south avenues are easy landmarks if you get turned around.', rumor: 'There is a hidden box somewhere near the west-centre avenue.', activity: 'I am out for a walk.' },
    schedule: [
      { start: 0, end: 8, activity: 'sleeping in after a late night', pose: 'resting', route: [{ x: -80, z: 163 }] },
      { start: 8, end: 14, activity: 'walking the north avenue', pose: 'walking', route: [{ x: -80, z: 160 }, { x: 0, z: 160 }, { x: 0, z: 80 }, { x: -80, z: 80 }] },
      { start: 14, end: 20, activity: 'exploring the west-centre blocks', pose: 'walking', route: [{ x: -80, z: 160 }, { x: -160, z: 160 }, { x: -160, z: 80 }, { x: -80, z: 80 }] },
      { start: 20, end: 24, activity: 'heading home', pose: 'walking', route: [{ x: -80, z: 160 }, { x: -80, z: 240 }] }
    ]
  }
];
const CITY_SECRET_DEFS = [
  { id: 'canal_cache', x: -111, z: -120, cash: 650, xp: 90, hint: 'A faint violet glow waits beside the north canal bridge.' },
  { id: 'shore_cache', x: 290, z: 344, cash: 900, xp: 120, hint: 'Search the far eastern beach, just beyond the last umbrellas.' },
  { id: 'west_cache', x: -70, z: 250, cash: 800, xp: 110, hint: 'Look around the quiet west-centre avenue corner.' }
];
// These six exact coordinates sit on real generated rooftop slabs, near their corners and clear of rooftop equipment.
const ROOFTOP_SECRET_DEFS = [
  { id: 'westline_relay', title: 'WESTLINE RELAY', x: -304, z: -62, cash: 900, xp: 120 },
  { id: 'sky_garden', title: 'SKY GARDEN', x: -64, z: -304, cash: 1100, xp: 160 },
  { id: 'harbor_beacon', title: 'HARBOR BEACON', x: 224, z: -62, cash: 1000, xp: 150 },
  { id: 'northstar_deck', title: 'NORTHSTAR DECK', x: 276, z: -224, cash: 1250, xp: 180 },
  { id: 'eastwind_lookout', title: 'EASTWIND LOOKOUT', x: 304, z: 63, cash: 1000, xp: 150 },
  { id: 'southline_hideout', title: 'SOUTHLINE HIDEOUT', x: -64, z: 303, cash: 1200, xp: 180 }
];
// Hidden maintenance hatch in the central alley, leading to the underground property exchange.
const PROPERTY_HIDEOUT = {
  entry: { x: 9.5, z: 44 },
  center: { x: 1400, z: 1400 },
  bounds: { minX: 1372, maxX: 1428, minZ: 1378, maxZ: 1422 },
  broker: { x: 1416, z: 1395 },
  exit: { x: 1400, z: 1416 }
};
let propertyHideoutInterior = null, propertyHideoutHatch = null;
function buildUndergroundPropertyHideout() {
  const ex = PROPERTY_HIDEOUT.entry.x, ez = PROPERTY_HIDEOUT.entry.z;
  const hatch = new THREE.Group();
  const black = lit(0x101827), steel = lit(0x485a70), cyan = glow(0x25e6ff), gold = glow(0xffc83d);
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(1.08, 1.08, 0.12, 24), black);
  plate.position.y = 0.08; hatch.add(plate);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.03, 0.075, 8, 32), cyan);
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.17; hatch.add(ring);
  const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.08, 20), steel);
  inner.position.y = 0.17; hatch.add(inner);
  const latch = box(0.6, 0.08, 0.12, gold, 0, 0.24, 0, hatch);
  const ladder = new THREE.Group();
  [-0.42, 0.42].forEach(x => box(0.055, 2.8, 0.055, steel, x, -1.25, 0, ladder));
  for (let i = 0; i < 6; i++) box(0.9, 0.055, 0.055, steel, 0, -0.25 - i * 0.42, 0, ladder);
  ladder.position.set(0, 0.05, 0); hatch.add(ladder);
  hatch.position.set(ex, 0, ez); scene.add(hatch); propertyHideoutHatch = hatch;
  // A discreet service marking makes the hatch discoverable only when close.
  const markTex = canvasTexture(256, 64, ctx => {
    ctx.fillStyle = '#09111e'; ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = '#25e6ff'; ctx.lineWidth = 3; ctx.strokeRect(2, 2, 252, 60);
    ctx.fillStyle = '#b7e9f4'; ctx.font = 'bold 22px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('MAINTENANCE 07', 128, 33);
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 0.68), new THREE.MeshBasicMaterial({ map: markTex, transparent: true, side: THREE.DoubleSide }));
  sign.position.set(ex + 1.7, 1.25, ez + 0.2); sign.rotation.y = Math.PI / 2; scene.add(sign);

  const group = new THREE.Group();
  const bx = PROPERTY_HIDEOUT.center.x, bz = PROPERTY_HIDEOUT.center.z;
  group.position.set(bx, 0, bz);
  const localBox = (w, h, d, mat, x, y, z) => box(w, h, d, mat, x, y, z, group);
  const floor = lit(0x182338), wall = lit(0x28364c), wallDark = lit(0x121d31), accent = glow(0x25e6ff), violet = glow(0x9b6bff), amber = glow(0xffc83d);
  localBox(56, 0.5, 44, floor, 0, -0.3, 0);
  localBox(56, 0.22, 44, accent, 0, -0.04, 0);
  const h = 8.2, t = 0.8;
  localBox(56, h, t, wall, 0, h / 2, -22 + t / 2);
  localBox(56, h, t, wall, 0, h / 2, 22 - t / 2);
  localBox(t, h, 44, wall, -28 + t / 2, h / 2, 0);
  localBox(t, h, 44, wall, 28 - t / 2, h / 2, 0);
  localBox(56, 0.5, 44, wallDark, 0, h + 0.15, 0);
  // Light strips, ventilation ducts and a lit stair/ladder corridor.
  [-18, 18].forEach(z => localBox(50, 0.1, 0.12, accent, 0, 6.8, z));
  [-21, 21].forEach(x => localBox(0.12, 0.1, 38, violet, x, 6.7, 0));
  for (let i = 0; i < 7; i++) localBox(4.5, 0.22, 1.15, steel, 0, 0.22 + i * 0.18, 19.2 - i * 1.5);
  localBox(5.2, 0.16, 0.18, amber, 0, 1.55, 9.1);
  // Property agent desk and holographic building display.
  localBox(9.2, 1.15, 2.2, wallDark, 14, 0.6, -6.5);
  localBox(9.5, 0.12, 2.3, steel, 14, 1.22, -6.5);
  localBox(8.7, 0.1, 0.12, amber, 14, 1.31, -7.64);
  localBox(7.2, 3.2, 0.16, wallDark, 14, 4.2, -11.2);
  localBox(6.7, 2.6, 0.05, accent, 14, 4.2, -11.08);
  const homes = ROOFTOP_APARTMENT_DEFS;
  homes.forEach((home, index) => {
    const x = -17 + index * 11.2;
    const col = [0xff4f9a, 0x25e6ff, 0xffc83d, 0xb06bff][index];
    localBox(5.8, 0.16, 4.2, wallDark, x, 0.28, -10.8);
    localBox(4.9, 2.3, 3.4, lit(0x35415d), x, 1.5, -10.8);
    localBox(4.95, 0.09, 3.45, glow(col), x, 2.72, -10.8);
    localBox(4.2, 0.08, 2.6, glow(col), x, 1.2, -10.8);
    localBox(0.8, 0.8, 0.8, amber, x, 3.3, -10.8);
  });
  // Storage-transfer lockers at the back make the move from PrivateStorage feel tangible.
  for (let i = 0; i < 4; i++) {
    const x = -18 + i * 12;
    localBox(3.2, 2.9, 1.4, steel, x, 1.45, 16.8);
    localBox(2.7, 2.3, 0.12, wallDark, x, 1.48, 16.02);
    localBox(0.08, 0.08, 0.08, amber, x + 1.1, 1.45, 15.92);
  }
  const lightA = new THREE.PointLight(0x25e6ff, 2.8, 42, 1.5); lightA.position.set(0, 5.2, 0); group.add(lightA);
  const lightB = new THREE.PointLight(0xb06bff, 1.8, 28, 1.5); lightB.position.set(18, 4.2, -8); group.add(lightB);
  scene.add(group);
  // Collision walls are registered in world coordinates; the room is safely outside the city bounds.
  const b = PROPERTY_HIDEOUT.bounds;
  buildings.push(
    { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.minZ + t, h },
    { minX: b.minX, maxX: b.maxX, minZ: b.maxZ - t, maxZ: b.maxZ, h },
    { minX: b.minX, maxX: b.minX + t, minZ: b.minZ, maxZ: b.maxZ, h },
    { minX: b.maxX - t, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ, h }
  );
  propertyHideoutInterior = { minX: b.minX + 1, maxX: b.maxX - 1, minZ: b.minZ + 1, maxZ: b.maxZ - 1, kind: 4, group, neon: 0x25e6ff };
  interiors.push(propertyHideoutInterior);
}
function enterPropertyHideout() {
  if (state.inPropertyHideout || state.inPST || state.facility || state.jail || player.car || player.heli) return;
  state.propertyHideoutReturn = { x: player.x, z: player.z, yaw: state.yaw };
  state.inPropertyHideout = true;
  player.x = PROPERTY_HIDEOUT.exit.x; player.z = PROPERTY_HIDEOUT.exit.z; player.y = 0; player.vy = 0; player.onRoof = false;
  player.safe = { x: player.x, z: player.z };
  hero.root.position.set(player.x, 0, player.z);
  state.yaw = Math.PI;
  toast('SECRET UNDERGROUND HIDEOUT DISCOVERED'); updateHud(); saveGame(); lockMouse();
}
function exitPropertyHideout() {
  if (!state.inPropertyHideout) return;
  const r = state.propertyHideoutReturn || { x: 4, z: 28, yaw: Math.PI };
  state.inPropertyHideout = false; state.propertyHideoutReturn = null;
  player.x = Number.isFinite(r.x) ? r.x : 4; player.z = Number.isFinite(r.z) ? r.z : 28; player.y = 0; player.vy = 0; player.onRoof = false;
  state.yaw = Number.isFinite(r.yaw) ? r.yaw : Math.PI;
  player.safe = { x: player.x, z: player.z }; hero.root.position.set(player.x, 0, player.z);
  toast('BACK IN KAIRO ATOLL'); updateHud(); saveGame(); lockMouse();
}
function renderPropertyMarket() {
  ensureRooftopPropertyState();
  const firstExchange = !state.pstExchanged;
  $('serviceKicker').textContent = 'UNDERGROUND HIDEOUT · PROPERTY EXCHANGE';
  $('serviceTitle').textContent = 'ROOFTOP PROPERTY MARKET';
  $('serviceText').textContent = firstExchange
    ? 'Your first purchase requires the PrivateStorage Teleporter. The PST will be permanently surrendered, and every stored dollar and item will transfer into the new apartment storage boxes. After the exchange, the PST cannot be owned or crafted again.'
    : 'Browse available rooftop properties. Your PrivateStorage Teleporter has already been exchanged; future homes can be purchased with wallet cash.';
  $('serviceButtons').innerHTML = ROOFTOP_APARTMENT_DEFS.map(apartment => {
    const owned = rooftopPropertyOwned(apartment);
    const canPay = state.cash >= apartment.price;
    const needsPst = firstExchange && !(bag.items.private_storage_teleporter > 0);
    const text = owned ? 'OWNED' : firstExchange ? 'EXCHANGE PST + BUY' : 'PURCHASE';
    const disabled = owned || !canPay || needsPst;
    return `<button class="service-option" data-service-action="property-buy-${apartment.id}" ${disabled ? 'disabled' : ''}><span class="service-option-name">${apartment.title} · $${apartment.price.toLocaleString('en-US')} · $${apartment.incomePerMinute}/MIN</span><span>${owned ? 'OWNED' : !canPay ? 'NEED $' + apartment.price.toLocaleString('en-US') : needsPst ? 'PST REQUIRED' : text}</span></button>`;
  }).join('') + `<button class="service-option" data-service-action="property-close"><span class="service-option-name">LEAVE PROPERTY MARKET</span><span>CLOSE</span></button>`;
}
function nearestPropertyHideoutTarget() {
  if (!state.running || state.paused || state.over || player.car || player.heli || state.inPST || state.facility || state.jail || state.serviceOpen) return null;
  if (state.inPropertyHideout) {
    const brokerD = Math.hypot(player.x - PROPERTY_HIDEOUT.broker.x, player.z - PROPERTY_HIDEOUT.broker.z);
    const exitD = Math.hypot(player.x - PROPERTY_HIDEOUT.exit.x, player.z - PROPERTY_HIDEOUT.exit.z);
    const candidates = [];
    if (brokerD <= 5.8) candidates.push({ kind: 'propertyBroker', label: 'BROWSE ROOFTOP PROPERTIES', d: brokerD });
    if (exitD <= 3.8) candidates.push({ kind: 'hideoutExit', label: 'CLIMB BACK TO THE STREET', d: exitD });
    return candidates.sort((a, b) => a.d - b.d)[0] || null;
  }
  const d = Math.hypot(player.x - PROPERTY_HIDEOUT.entry.x, player.z - PROPERTY_HIDEOUT.entry.z);
  return d <= 3.4 ? { kind: 'hideoutEntry', label: 'OPEN HIDDEN MAINTENANCE HATCH', d } : null;
}
function migratePstForExistingPropertySave() {
  ensureRooftopPropertyState();
  if (state.rooftopPropertyOwned.length && !state.pstExchanged) {
    // Earlier beta builds allowed buying directly from the roof. Preserve that home and
    // migrate any legacy PST balance/items into its boxes, then retire PST permanently.
    const id = state.rooftopPropertyOwned[0];
    const prior = state.rooftopPropertyBoxes[id] || { cash: 0, items: {} };
    const movedItems = Object.fromEntries(Object.entries((state.privateStorage && state.privateStorage.items) || {})
      .filter(([itemId, count]) => BAG_ITEMS[itemId] && Number.isSafeInteger(Number(count)) && Number(count) > 0)
      .map(([itemId, count]) => [itemId, Math.floor(Number(count))]));
    state.rooftopPropertyBoxes[id] = { cash: Math.max(0, prior.cash) + Math.max(0, Math.floor(Number(state.privateStorage && state.privateStorage.cash) || 0)), items: { ...prior.items } };
    Object.entries(movedItems).forEach(([itemId, count]) => { state.rooftopPropertyBoxes[id].items[itemId] = (state.rooftopPropertyBoxes[id].items[itemId] || 0) + count; });
    state.privateStorage = { cash: 0, items: {} };
    if (bag.items.private_storage_teleporter) removeBagItem('private_storage_teleporter', bag.items.private_storage_teleporter);
    state.pstExchanged = true;
    toast('PROPERTY UPGRADE · LEGACY PRIVATE STORAGE MOVED INTO YOUR HOME BOXES');
  } else if (state.pstExchanged && bag.items.private_storage_teleporter) {
    removeBagItem('private_storage_teleporter', bag.items.private_storage_teleporter);
  }
  if (state.pstExchanged && state.inPST) {
    state.inPST = false;
    const r = state.privateReturn || { x: 4, z: 28 };
    player.x = Number.isFinite(r.x) ? r.x : 4; player.z = Number.isFinite(r.z) ? r.z : 28;
  }
}

// Four concealed rooftop homes are built on existing, verified rooftop slabs. Their entrances
// face the outer roof edge, away from each roof's raised central service equipment.
const ROOFTOP_APARTMENT_DEFS = [
  { id: 'westline_skyflat', title: 'WESTLINE SKYFLAT', x: -294, z: -17.25, face: 1, neon: 0xff4f9a, cash: 1800, xp: 240, price: 25000, incomePerMinute: 120, upgradeCosts: [10000, 18000, 28000], style: 'loft' },
  { id: 'northstar_penthouse', title: 'NORTHSTAR PENTHOUSE', x: 258, z: -176.75, face: 1, neon: 0x25e6ff, cash: 2500, xp: 320, price: 80000, incomePerMinute: 300, upgradeCosts: [30000, 45000, 70000], style: 'luxury' },
  { id: 'eastwind_studio', title: 'EASTWIND STUDIO', x: 294, z: 17.25, face: -1, neon: 0xffc83d, cash: 1700, xp: 220, price: 18000, incomePerMinute: 90, upgradeCosts: [8000, 13000, 21000], style: 'studio' },
  { id: 'southline_hideaway', title: 'SOUTHLINE HIDEAWAY', x: -54, z: 256.75, face: -1, neon: 0xb06bff, cash: 2200, xp: 280, price: 35000, incomePerMinute: 160, upgradeCosts: [14000, 22000, 35000], style: 'hideout' }
];
const ROOFTOP_FURNITURE_CATALOG = [
  { id: 'modern_sofa', name: 'MODERN SOFA', icon: '🛋️', description: 'A wide two-seat neon lounge sofa.', price: 1800, width: 2.25, depth: 0.9, height: 1.05, color: 0x465b86 },
  { id: 'queen_bed', name: 'QUEEN BED', icon: '🛏️', description: 'A comfortable bed with a padded headboard.', price: 3200, width: 2.15, depth: 2.35, height: 1.25, color: 0x52617f },
  { id: 'dining_table', name: 'DINING TABLE', icon: '🍽️', description: 'A four-person dining table.', price: 1250, width: 1.75, depth: 1.25, height: 0.9, color: 0x795b48 },
  { id: 'dining_chair', name: 'DINING CHAIR', icon: '🪑', description: 'A matching chair for your dining area.', price: 420, width: 0.72, depth: 0.72, height: 1.1, color: 0x536982 },
  { id: 'floor_lamp', name: 'NEON FLOOR LAMP', icon: '💡', description: 'A tall ambient lamp with a glowing shade.', price: 680, width: 0.48, depth: 0.48, height: 1.95, color: 0x25e6ff },
  { id: 'wall_tv', name: 'ULTRA-WIDE TV', icon: '📺', description: 'A wide screen on a low media stand.', price: 1650, width: 1.95, depth: 0.62, height: 1.35, color: 0x18243b },
  { id: 'bookcase', name: 'BOOKCASE', icon: '📚', description: 'Shelves filled with colourful books.', price: 950, width: 1.25, depth: 0.48, height: 1.85, color: 0x654b48 },
  { id: 'indoor_plant', name: 'TROPICAL PLANT', icon: '🪴', description: 'A leafy plant for an empty corner.', price: 360, width: 0.72, depth: 0.72, height: 1.45, color: 0x39865d },
  { id: 'neon_rug', name: 'NEON RUG', icon: '🟪', description: 'A soft rug with illuminated edging.', price: 540, width: 2.2, depth: 1.6, height: 0.12, color: 0xb06bff },
  { id: 'arcade_cabinet', name: 'ARCADE CABINET', icon: '🕹️', description: 'A glowing retro arcade machine.', price: 2450, width: 0.92, depth: 0.82, height: 1.9, color:  0x292b54 },
  { id: 'wardrobe', name: 'WARDROBE', icon: '🚪', description: 'A double-door storage wardrobe.', price: 1100, width: 1.45, depth: 0.7, height: 2.05, color: 0x48536b },
  { id: 'work_desk', name: 'GAMING DESK / COMPUTER', icon: '🖥️', description: 'An interactive computer workstation with a neon monitor.', price: 1950, width: 1.75, depth: 0.82, height: 1.45, color: 0x263957 },
  { id: 'kitchen_unit', name: 'SMART KITCHEN', icon: '🍳', description: 'A complete counter with stove, sink and refrigerator.', price: 4200, width: 2.8, depth: 0.95, height: 2.1, color: 0x33465f },
  { id: 'shower_unit', name: 'GLASS RAIN SHOWER', icon: '🚿', description: 'A working shower with a timed fresh-start boost.', price: 2850, width: 1.55, depth: 1.45, height: 2.35, color: 0x5c8298 }
];
const ROOFTOP_APARTMENT_DECOR_CATALOG = {
  wallpaper: [
    { id: 'wallpaper_default', label: 'ORIGINAL CONCRETE', desc: "Restore the apartment's original wall finish.", price: 0, swatch: 'linear-gradient(135deg,#35445e,#172239)' },
    { id: 'wallpaper_onyx', label: 'ONYX PINSTRIPE', desc: 'Deep navy panels with subtle vertical lines.', price: 850, pattern: 'wall-onyx', swatch: 'repeating-linear-gradient(90deg,#172239 0 11px,#344766 12px 14px)' },
    { id: 'wallpaper_circuit', label: 'NEON CIRCUIT', desc: 'Dark tech wallpaper with cyan circuit paths.', price: 1450, pattern: 'wall-circuit', swatch: 'linear-gradient(135deg,#0d1930,#174b62)' },
    { id: 'wallpaper_botanical', label: 'NIGHT BOTANICAL', desc: 'Muted green leaves over a midnight background.', price: 1750, pattern: 'wall-botanical', swatch: 'linear-gradient(135deg,#183a3b,#355b4b)' },
    { id: 'wallpaper_marble', label: 'OBSIDIAN MARBLE', desc: 'Polished dark stone with silver veins.', price: 2200, pattern: 'wall-marble', swatch: 'linear-gradient(135deg,#161b29,#697287,#232b40)' }
  ],
  flooring: [
    { id: 'flooring_default', label: 'ORIGINAL FLOOR', desc: "Restore the apartment's original floor.", price: 0, swatch: 'linear-gradient(135deg,#55445d,#8c7d68)' },
    { id: 'flooring_oak', label: 'WARM OAK', desc: 'Wide wooden planks with a satin finish.', price: 900, pattern: 'floor-oak', swatch: 'repeating-linear-gradient(0deg,#694a38 0 14px,#8d674c 15px 29px)' },
    { id: 'flooring_marble', label: 'ARCTIC MARBLE', desc: 'Pale stone with cool grey veining.', price: 1450, pattern: 'floor-marble', swatch: 'linear-gradient(135deg,#e1e9f1,#8492a8,#f2f5fa)' },
    { id: 'flooring_carbon', label: 'CARBON TILE', desc: 'Dark square tiles with fine metallic seams.', price: 1250, pattern: 'floor-carbon', swatch: 'repeating-linear-gradient(45deg,#182236 0 12px,#39465b 13px 14px)' },
    { id: 'flooring_holo', label: 'HOLOGRID', desc: 'Futuristic floor with a subtle luminous grid.', price: 2350, pattern: 'floor-holo', emissive: 0x07364d, swatch: 'linear-gradient(135deg,#162d4d,#21657a,#39275c)' }
  ],
  ceiling: [
    { id: 'ceiling_default', label: 'ORIGINAL CEILING', desc: "Restore the apartment's original ceiling.", price: 0, swatch: 'linear-gradient(135deg,#10182b,#303950)' },
    { id: 'ceiling_cloud', label: 'SOFT WHITE', desc: 'Clean pale ceiling panels.', price: 750, materialColor: 0xd9e2ef, swatch: 'linear-gradient(135deg,#d9e2ef,#8797ad)' },
    { id: 'ceiling_starlight', label: 'STARLIGHT', desc: 'Midnight ceiling with tiny illuminated points.', price: 1550, pattern: 'ceiling-stars', swatch: 'radial-gradient(circle,#9bf5ff 1px,#142039 2px)' },
    { id: 'ceiling_luminous', label: 'LUMINOUS PANELS', desc: 'Modern ceiling with glowing rectangular panels.', price: 1950, pattern: 'ceiling-panels', emissive: 0x456f84, swatch: 'repeating-linear-gradient(90deg,#dffcff 0 18px,#263d59 19px 24px)' }
  ],
  lighting: [
    { id: 'lighting_default', label: 'SIGNATURE NEON', desc: "Restore this home's original signature lighting.", price: 0, color: null, intensity: null, fill: null, swatch: 'linear-gradient(135deg,#25e6ff,#9b6bff)' },
    { id: 'lighting_warm', label: 'WARM AMBIENT', desc: 'Soft warm-white light for a cozy home.', price: 500, color: 0xffc48a, intensity: 1.8, fill: 0xff9f69, swatch: 'linear-gradient(135deg,#ffd69a,#ff8e52)' },
    { id: 'lighting_cyan', label: 'CYBER CYAN', desc: 'Bright cyan light with a cool blue fill.', price: 650, color: 0x25e6ff, intensity: 2.3, fill: 0x267dff, swatch: 'linear-gradient(135deg,#25e6ff,#267dff)' },
    { id: 'lighting_violet', label: 'VIOLET LOUNGE', desc: 'Purple ambient lighting with a soft pink edge.', price: 650, color: 0x9b6bff, intensity: 2.15, fill: 0xff4f9a, swatch: 'linear-gradient(135deg,#9b6bff,#ff4f9a)' },
    { id: 'lighting_rose', label: 'ROSE GOLD', desc: 'Pink and rose lighting for a warm evening look.', price: 700, color: 0xff4f9a, intensity: 2.0, fill: 0xffc37b, swatch: 'linear-gradient(135deg,#ff4f9a,#ffc37b)' },
    { id: 'lighting_daylight', label: 'DAYLIGHT STUDIO', desc: 'Bright neutral lighting for a clean modern room.', price: 850, color: 0xd9f1ff, intensity: 2.8, fill: 0x8dbdff, swatch: 'linear-gradient(135deg,#f5fdff,#8dbdff)' }
  ],
  windows: [
    { id: 'windows_clear', label: 'CLEAR PANORAMIC', desc: 'Floor-to-ceiling clear glass for an open city view.', price: 0, glassColor: 0xcdf8ff, opacity: 0.13, roughness: 0.04, swatch: 'linear-gradient(135deg,#dffcff,#6fc5df)' },
    { id: 'windows_ocean', label: 'OCEAN BLUE', desc: 'Cool blue-tinted glass with a subtle reflective finish.', price: 950, glassColor: 0x58c9f3, opacity: 0.23, roughness: 0.12, swatch: 'linear-gradient(135deg,#3b86ba,#b1efff)' },
    { id: 'windows_smoked', label: 'SMOKED GLASS', desc: 'Dark privacy tint that still lets the skyline show through.', price: 1250, glassColor: 0x172b48, opacity: 0.31, roughness: 0.1, swatch: 'linear-gradient(135deg,#17263e,#536b89)' },
    { id: 'windows_smart', label: 'SMART GLASS', desc: 'Electrochromic violet glass with a clean futuristic sheen.', price: 1800, glassColor: 0x927ee8, opacity: 0.2, roughness: 0.05, swatch: 'linear-gradient(135deg,#927ee8,#c9c4ff)' },
    { id: 'windows_frosted', label: 'FROSTED PRIVACY', desc: 'Soft diffused glass for extra privacy.', price: 1450, glassColor: 0xd8f4fa, opacity: 0.68, roughness: 0.58, swatch: 'linear-gradient(135deg,#eafcff,#a3c6d6)' }
  ],
  curtains: [
    { id: 'curtains_open', label: 'OPEN WINDOWS', desc: 'No curtains; keep the panoramic glass unobstructed.', price: 0, mode: 'open', color: 0xffffff, swatch: 'linear-gradient(135deg,#dffcff,#12233e)' },
    { id: 'curtains_sheer', label: 'SHEER WHITE', desc: 'Light translucent side drapes.', price: 650, mode: 'sheer', color: 0xe9f3ff, swatch: 'linear-gradient(135deg,#ffffff,#b8c8dd)' },
    { id: 'curtains_blackout', label: 'MIDNIGHT BLACKOUT', desc: 'Full-length dark curtains for a cozy private room.', price: 950, mode: 'blackout', color: 0x20243d, swatch: 'linear-gradient(135deg,#14172b,#49506d)' },
    { id: 'curtains_neon', label: 'NEON EDGE', desc: 'Deep violet drapes with luminous cyan trim.', price: 1250, mode: 'neon', color: 0x6246a5, swatch: 'linear-gradient(135deg,#6246a5,#25e6ff)' }
  ],
  balcony: [
    { id: 'balcony_clear', label: 'CLEAR GLASS BALCONY', desc: 'Transparent glass rails with brushed alloy framing.', price: 0, glassColor: 0xb9f4ff, glassOpacity: 0.28, railColor: 0x7895b4, swatch: 'linear-gradient(135deg,#e7fcff,#597b9d)' },
    { id: 'balcony_frameless', label: 'FRAMELESS EDGE', desc: 'Extra-clear glass with minimal dark hardware.', price: 1600, glassColor: 0xcafaff, glassOpacity: 0.2, railColor: 0x26364d, swatch: 'linear-gradient(135deg,#eaffff,#293951)' },
    { id: 'balcony_cyan', label: 'CYAN LIGHTRAIL', desc: 'Cool glass with cyan illuminated handrails.', price: 1900, glassColor: 0x54dfff, glassOpacity: 0.32, railColor: 0x25e6ff, swatch: 'linear-gradient(135deg,#54dfff,#16748d)' },
    { id: 'balcony_smoked', label: 'SMOKED PRIVACY GLASS', desc: 'Darker tinted balcony glazing with graphite rails.', price: 1750, glassColor: 0x344c6b, glassOpacity: 0.48, railColor: 0x1b2639, swatch: 'linear-gradient(135deg,#344c6b,#111b2d)' }
  ],
  balconyFurniture: [
    { id: 'balcony_empty', label: 'EMPTY BALCONY', desc: 'Remove balcony furniture and keep the terrace open.', price: 0, style: 'empty', color: 0x25e6ff, swatch: 'linear-gradient(135deg,#26364d,#0d1729)' },
    { id: 'balcony_lounge', label: 'SKYLINE LOUNGE SET', desc: 'Two cushioned loungers with a low neon table.', price: 2300, style: 'lounge', color: 0x5ca7c6, swatch: 'linear-gradient(135deg,#5ca7c6,#273c5c)' },
    { id: 'balcony_bistro', label: 'HARBOR BISTRO SET', desc: 'Compact table and two chairs for outdoor dining.', price: 1650, style: 'bistro', color: 0xc59b70, swatch: 'linear-gradient(135deg,#c59b70,#574236)' },
    { id: 'balcony_daybed', label: 'SUNSET DAYBED', desc: 'A wide outdoor daybed with soft cushions.', price: 3800, style: 'daybed', color: 0x9b83bd, swatch: 'linear-gradient(135deg,#9b83bd,#4a426b)' },
    { id: 'balcony_garden', label: 'GARDEN TERRACE', desc: 'Planters, greenery and a small conversation table.', price: 2850, style: 'garden', color: 0x4d9b78, swatch: 'linear-gradient(135deg,#4d9b78,#203d3d)' }
  ],
  cityView: [
    { id: 'view_default', label: 'ATOLL PANORAMA', desc: 'Balanced cyan balcony uplighting for the existing city skyline.', price: 0, color: 0x25e6ff, intensity: 0.65, swatch: 'linear-gradient(135deg,#25e6ff,#385c9b)' },
    { id: 'view_harbor', label: 'HARBOR BLUE', desc: 'Deep blue lighting for a cooler waterfront atmosphere.', price: 850, color: 0x398cff, intensity: 0.8, swatch: 'linear-gradient(135deg,#398cff,#172e69)' },
    { id: 'view_sunset', label: 'GOLDEN HOUR', desc: 'Warm amber balcony lighting for sunset views.', price: 950, color: 0xffaa62, intensity: 0.75, swatch: 'linear-gradient(135deg,#ffcf82,#c95e4f)' },
    { id: 'view_neon', label: 'NEON DISTRICT', desc: 'Magenta and violet horizon accents.', price: 1200, color: 0xff4fbd, intensity: 0.9, swatch: 'linear-gradient(135deg,#ff4fbd,#6750d4)' },
    { id: 'view_aurora', label: 'AURORA SKY', desc: 'Soft teal-green ambient light with a subtle purple edge.', price: 1450, color: 0x65efc5, intensity: 0.85, swatch: 'linear-gradient(135deg,#65efc5,#8874eb)' }
  ]
};
const apartmentDecorMaterialCache = new Map();
const rooftopFurnitureObjects = [];
let furnitureUidCounter = 1;
const cityNpcs = [], citySecretObjects = [], rooftopSecretObjects = [], rooftopApartments = [], cityKiosks = [];
let cityEventMarker = null;

function cityClockMinutes() {
  const cycle = ((Number(state.time) || 0) % CITY_DAY_SECONDS + CITY_DAY_SECONDS) % CITY_DAY_SECONDS;
  return Math.floor(cycle / CITY_DAY_SECONDS * 1440);
}
function cityClockLabel() {
  const minutes = cityClockMinutes();
  return String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
}
function cityShiftFor(npc) {
  const hour = Math.floor(cityClockMinutes() / 60);
  return (npc && npc.schedule || []).find(shift => hour >= shift.start && hour < shift.end) || null;
}
function cityNpcTitle(npc) {
  if (!npc || !npc.cityNpc) return 'CITY SERVICES';
  if (npc.role === 'business') return CITY_BUSINESSES[npc.businessId].title;
  if (npc.role === 'events') return 'CITY EVENT DESK';
  if (npc.role === 'transit') return 'KAIRO TRANSIT';
  if (npc.role === 'busker') return 'STREET MUSICIAN';
  if (npc.role === 'resident') return 'KAIRO RESIDENT';
  return 'LOCAL GUIDE';
}
function cityNpcPrompt(npc) {
  if (npc.role === 'business') return 'TALK TO ' + npc.name;
  if (npc.role === 'events') return 'ASK ABOUT EVENTS';
  if (npc.role === 'transit') return 'OPEN TRANSIT MAP';
  if (npc.role === 'busker') return 'LISTEN TO THE SET';
  if (npc.role === 'resident') return 'TALK TO ' + npc.name;
  return 'ASK FOR A LOCAL TIP';
}
function cityNpcSegmentOnLand(a, b) {
  const samples = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 2));
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    if (inWater(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) return false;
  }
  return true;
}
function cityNearestRoadConnector(point) {
  let best = null, bestDistance = Infinity;
  ROADS.forEach(x => ROADS.forEach(z => {
    const candidate = { x, z }, d = Math.hypot(point.x - x, point.z - z);
    if (d < bestDistance && cityNpcSegmentOnLand(point, candidate)) { best = candidate; bestDistance = d; }
  }));
  return best;
}
function cityBuildNpcPath(from, to) {
  if (cityNpcSegmentOnLand(from, to)) return [{ x: to.x, z: to.z }];
  const start = cityNearestRoadConnector(from), end = cityNearestRoadConnector(to);
  if (!start || !end) return [{ x: to.x, z: to.z }];
  const corners = [{ x: end.x, z: start.z }, { x: start.x, z: end.z }];
  let best = null, bestLength = Infinity;
  corners.forEach(corner => {
    const path = [start, corner, end, { x: to.x, z: to.z }];
    let valid = true, length = 0, previous = from;
    path.forEach(point => {
      if (!cityNpcSegmentOnLand(previous, point)) valid = false;
      length += Math.hypot(point.x - previous.x, point.z - previous.z);
      previous = point;
    });
    if (valid && length < bestLength) { best = path; bestLength = length; }
  });
  return best || [{ x: to.x, z: to.z }];
}
function updateCityNPC(npc, dt) {
  const shift = cityShiftFor(npc);
  if (!shift) return;
  const shiftKey = shift.start + ':' + shift.end;
  if (npc.scheduleKey !== shiftKey) {
    npc.scheduleKey = shiftKey;
    npc.activity = shift.activity;
    npc.activityLabel = shift.activity;
    npc.route = Array.isArray(shift.route) && shift.route.length ? shift.route : [{ x: npc.homeX, z: npc.homeZ }];
    npc.routeIndex = 0;
    npc.path = cityBuildNpcPath({ x: npc.x, z: npc.z }, npc.route[0]);
    npc.pathIndex = 0;
    npc.wait = 0;
  }

  const route = npc.route;
  let walking = false;
  if (npc.wait > 0) npc.wait = Math.max(0, npc.wait - dt);
  else {
    if (!npc.path || npc.pathIndex >= npc.path.length) {
      const target = route[npc.routeIndex % route.length];
      npc.path = cityBuildNpcPath({ x: npc.x, z: npc.z }, target);
      npc.pathIndex = 0;
    }
    const waypoint = npc.path[npc.pathIndex];
    const dx = waypoint.x - npc.x, dz = waypoint.z - npc.z;
    const distance = Math.hypot(dx, dz);
    if (distance <= 0.28) {
      npc.x = waypoint.x; npc.z = waypoint.z;
      npc.pathIndex++;
      if (npc.pathIndex >= npc.path.length) {
        const reached = route[npc.routeIndex % route.length];
        npc.routeIndex = (npc.routeIndex + 1) % route.length;
        npc.wait = Math.max(1.5, Number(reached.pause || shift.pause || 2.8));
        npc.path = [];
      }
    } else {
      const step = Math.min(distance, npc.walkSpeed * dt);
      npc.x += dx / distance * step;
      npc.z += dz / distance * step;
      npc.yaw = Math.atan2(dx, dz);
      walking = true;
    }
  }

  if (!walking && npc.faceUntil > state.time && Number.isFinite(npc.faceYaw)) npc.yaw = npc.faceYaw;
  npc.fig.root.position.set(npc.x, 0, npc.z);
  npc.fig.root.rotation.y = npc.yaw;
  if (walking) {
    animatePerson(npc.fig, dt, npc.walkSpeed, false);
  } else {
    animatePerson(npc.fig, dt, 0, false);
    const pulse = Math.sin(state.time * 2.4 + npc.cityId.length) * 0.18;
    if (shift.pose === 'working') {
      npc.fig.arms[0].rotation.x = -0.38 + pulse;
      npc.fig.arms[1].rotation.x = -0.15 - pulse * 0.5;
    } else if (shift.pose === 'chatting') {
      npc.fig.arms[0].rotation.x = -0.28 + pulse * 0.7;
      npc.fig.arms[1].rotation.x = -0.28 - pulse * 0.7;
    } else if (shift.pose === 'busking') {
      npc.fig.arms[0].rotation.x = -0.9 + pulse;
      npc.fig.arms[1].rotation.x = -0.72 - pulse;
      npc.fig.root.rotation.y += Math.sin(state.time * 1.3) * 0.035;
    }
  }
  if (npc.activityMarker) {
    npc.activityMarker.position.y = 3.0 + Math.sin(state.time * 2.8 + npc.fig.phase) * 0.09;
    npc.activityMarker.rotation.y += dt * (walking ? 1.8 : 0.7);
    const color = shift.pose === 'busking' ? 0xb06bff : shift.pose === 'working' ? 0x25e6ff : shift.pose === 'chatting' ? 0xffc83d : 0x62e6a8;
    npc.activityMarker.material.color.setHex(color);
  }
  const near = Math.hypot(npc.x - player.x, npc.z - player.z) < 105;
  if (npc.fig && npc.fig.root.visible !== near) npc.fig.root.visible = near;
}

function cityNextShift(npc) {
  const hour = Math.floor(cityClockMinutes() / 60);
  return (npc.schedule || []).find(shift => shift.start > hour) || (npc.schedule || [])[0] || null;
}
function cityDialogueText(npc, topic) {
  const lines = npc.dialogue || {};
  let message = lines.greeting || 'Nice to see you around Kairo Atoll.';
  if (topic === 'activity') message = lines.activity || ('I am ' + (npc.activityLabel || 'out and about') + '.');
  if (topic === 'tip') {
    if (npc.role === 'guide') {
      const hint = CITY_SECRET_DEFS.find(secret => !state.citySecretsFound.includes(secret.id));
      message = hint ? hint.hint : 'You found all the island caches. Nice work.';
    } else message = lines.tip || 'Take your time and explore the side streets.';
  }
  if (topic === 'rumor') message = lines.rumor || 'The city is full of little stories. Keep your eyes open.';
  if (topic === 'schedule') {
    const next = cityNextShift(npc);
    const nextText = next ? String(next.start).padStart(2, '0') + ':00 · ' + next.activity : 'later in the day';
    message = 'Right now I am ' + (npc.activityLabel || 'around town') + '. Next, at ' + nextText + '.';
  }
  return npc.name + ': “' + message + '”  ·  NOW ' + cityClockLabel() + '  ·  ' + (npc.activityLabel || 'AROUND TOWN').toUpperCase();
}
function openCityConversation(npc, topic = 'greeting') {
  if (!npc) return;
  state.cityNpcId = npc.cityId;
  $('serviceKicker').textContent = 'KAIRO ATOLL · LOCAL CONVERSATION · ' + cityClockLabel();
  $('serviceTitle').textContent = npc.name + ' · ' + cityNpcTitle(npc);
  $('serviceText').textContent = cityDialogueText(npc, topic);
  const canReturn = ['business', 'events', 'transit', 'busker'].includes(npc.role);
  $('serviceButtons').innerHTML = `
    <button class="service-option" data-service-action="city-talk-activity"><span class="service-option-name">WHAT ARE YOU DOING?</span><span>ASK</span></button>
    <button class="service-option" data-service-action="city-talk-schedule"><span class="service-option-name">ASK ABOUT YOUR ROUTINE</span><span>ASK</span></button>
    <button class="service-option" data-service-action="city-talk-tip"><span class="service-option-name">ASK FOR A LOCAL TIP</span><span>ASK</span></button>
    <button class="service-option" data-service-action="city-talk-rumor"><span class="service-option-name">HEARD ANY RUMORS?</span><span>ASK</span></button>
    ${canReturn ? '<button class="service-option" data-service-action="city-talk-return"><span class="service-option-name">BACK TO SERVICES</span><span>BACK</span></button>' : ''}`;
}

function makeCityKiosk(x, z, color, label) {
  const root = new THREE.Group();
  const dark = lit(0x19223b), trim = glow(color);
  box(4.2, 1.15, 2.3, dark, 0, 0.62, 0, root);
  box(4.6, 0.18, 2.7, trim, 0, 1.28, 0, root);
  box(0.16, 1.9, 0.16, dark, -1.85, 2.18, -0.85, root);
  box(0.16, 1.9, 0.16, dark, 1.85, 2.18, -0.85, root);
  box(4.1, 0.16, 1.9, trim, 0, 3.05, -0.85, root);
  const signTexture = canvasTexture(256, 64, ctx => {
    ctx.fillStyle = '#090f20'; ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = ctx.fillStyle = '#' + color.toString(16).padStart(6, '0'); ctx.lineWidth = 4; ctx.strokeRect(3, 3, 250, 58);
    ctx.fillStyle = '#f2fbff'; ctx.font = '900 23px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, 128, 33, 232);
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 0.98), new THREE.MeshBasicMaterial({ map: signTexture, transparent: true, side: THREE.DoubleSide }));
  sign.position.set(0, 2.25, -1.18); root.add(sign);
  root.position.set(x, 0, z);
  root.rotation.y = Math.PI;
  scene.add(root); preWorld.add(root); cityKiosks.push({ root, x, z });
}
function makeCityNPC(def) {
  const kioskColor = def.role === 'business' ? (def.businessId === 'coffee' ? 0x25e6ff : def.businessId === 'fish' ? 0xffb35c : 0x4dff9a) : def.role === 'events' ? 0xff2e93 : def.role === 'transit' ? 0x25e6ff : def.role === 'guide' ? 0xffc83d : 0xb06bff;
  if (def.label) makeCityKiosk(def.x, def.z, kioskColor, def.label);
  const fig = makePerson(def.shirt, 0x1d2740, 0xe0b28a);
  preWorld.add(fig.root);
  const activityMarker = new THREE.Mesh(
    new THREE.TorusGeometry(0.28, 0.055, 7, 18),
    new THREE.MeshBasicMaterial({ color: kioskColor, transparent: true, opacity: 0.95 })
  );
  activityMarker.position.set(0, 3.0, 0);
  fig.root.add(activityMarker);
  const npc = {
    cityNpc: true, staticNPC: true, facility: null, cityId: def.id, role: def.role,
    businessId: def.businessId || null, eventFilter: def.eventFilter || null,
    name: def.name, dialogue: def.dialogue || {}, schedule: def.schedule || [],
    fig, activityMarker, x: def.x, z: def.z + 3.25, homeX: def.x, homeZ: def.z + 3.25,
    yaw: Math.PI, hp: 999, scheduleKey: '', activity: 'standing by', activityLabel: 'standing by',
    route: [{ x: def.x, z: def.z + 3.25 }], routeIndex: 0, path: [], pathIndex: 0, wait: 0, walkSpeed: 1.6
  };
  fig.root.position.set(npc.x, 0, npc.z); fig.root.rotation.y = npc.yaw;
  people.push(npc); cityNpcs.push(npc);
}
function makeCitySecret(def) {
  const root = new THREE.Group();
  box(1.35, 0.85, 1.05, lit(0x222b48), 0, 0.55, 0, root);
  box(1.45, 0.12, 1.15, glow(0xb06bff), 0, 1.03, 0, root);
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), glow(0x25e6ff));
  gem.position.y = 1.7; root.add(gem);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.045, 8, 24), glow(0xb06bff));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.18; root.add(ring);
  root.position.set(def.x, 0, def.z); root.visible = false; scene.add(root); preWorld.add(root);
  citySecretObjects.push({ ...def, root });
}
function makeRooftopSecret(def) {
  const roof = rooftops.find(entry =>
    def.x >= entry.minX + 1.5 && def.x <= entry.maxX - 1.5 &&
    def.z >= entry.minZ + 1.5 && def.z <= entry.maxZ - 1.5
  );
  if (!roof) { console.error('Rooftop secret is not on a generated roof:', def.id); return; }
  const root = new THREE.Group();
  // Compact cache prop sits on the roof slab, away from the raised central service block.
  box(1.65, 0.95, 1.4, lit(0x202c48), 0, 0.48, 0, root);
  box(1.76, 0.14, 1.5, glow(0xffc83d), 0, 1.02, 0, root);
  box(1.38, 0.08, 1.16, lit(0x394b6d), 0, 1.14, 0, root);
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.48, 1), glow(0x25e6ff));
  gem.position.y = 1.82; root.add(gem);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.055, 8, 28), glow(0xb06bff));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.12; root.add(ring);
  const marker = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.42, 4.2, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0x25e6ff, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
  marker.position.y = 2.7; root.add(marker);
  root.position.set(def.x, roof.surfaceY, def.z); root.visible = false; scene.add(root); preWorld.add(root);
  rooftopSecretObjects.push({ ...def, y: roof.surfaceY, root, gem, roof });
}
function isInsideRooftopApartment(apartment, x, z) {
  return !!apartment && x > apartment.minX + 0.52 && x < apartment.maxX - 0.52 &&
    z > apartment.minZ + 0.52 && z < apartment.maxZ - 0.52;
}
function addRooftopApartmentWall(apartment, minX, maxX, minZ, maxZ, height) {
  buildings.push({
    minX, maxX, minZ, maxZ,
    minY: apartment.y + 0.16,
    h: apartment.y + height,
    rooftopApartmentWall: true,
    rooftopApartmentId: apartment.id
  });
}
function makeRooftopApartment(def) {
  const width = 8.6, depth = 6.6, height = 3.65, wall = 0.24, doorWidth = 2.8;
  const roof = rooftops.find(entry =>
    def.x - width / 2 >= entry.minX + 0.35 && def.x + width / 2 <= entry.maxX - 0.35 &&
    def.z - depth / 2 >= entry.minZ + 0.35 && def.z + depth / 2 <= entry.maxZ - 0.35
  );
  if (!roof) { console.error('Rooftop apartment does not fit a generated roof:', def.id); return; }
  const apartment = {
    ...def, roof, y: roof.surfaceY, width, depth, height, doorWidth,
    minX: def.x - width / 2, maxX: def.x + width / 2,
    minZ: def.z - depth / 2, maxZ: def.z + depth / 2,
    doorZ: def.z + def.face * depth / 2,
    doorOpen: 0, doorTimer: 0, root: null, panels: [], doorCollider: null,
    decorSurfaces: { wall: [], floor: null, ceiling: null }, decorBase: null, ceilingLight: null, fillLight: null,
    windowPanes: [], windowGlassMaterial: null, curtainMeshes: [], blackoutCurtains: [],
    balconyGlassMeshes: [], balconyGlassMaterial: null, balconyRailMeshes: [], balconyRailMaterial: null,
    balconyFurnitureGroup: null, cityViewLights: [], cityViewGlow: null, balconyDoorPanels: [], balconyDoorCollider: null,
    balconyCenterZ: -def.face * (depth / 2 + 1.3),
    outsideX: def.x, outsideZ: def.z + def.face * (depth / 2 + 0.85)
  };
  const root = new THREE.Group();
  apartment.root = root;
  const accent = glow(def.neon), dark = lit(0x151d35), wallMat = lit(def.style === 'luxury' ? 0x39435f : 0x26334c);
  const innerWall = lit(def.style === 'hideout' ? 0x20243c : 0x46516a);
  const floorMat = lit(def.style === 'studio' ? 0x8c7d68 : def.style === 'luxury' ? 0x554f69 : 0x55445d);
  const add = (w, h, d, mat, x, y, z) => box(w, h, d, mat, x, y, z, root);
  // Raised floor plate and perimeter lighting make the penthouse readable on the roof.
  add(width + 0.36, 0.18, depth + 0.36, dark, 0, -0.09, 0);
  add(width + 0.44, 0.08, 0.14, accent, 0, 0.2, def.face * (depth / 2 + 0.13));
  add(width + 0.44, 0.08, 0.14, accent, 0, 0.2, -def.face * (depth / 2 + 0.13));
  add(0.14, 0.08, depth + 0.34, accent, -width / 2 - 0.13, 0.2, 0);
  add(0.14, 0.08, depth + 0.34, accent, width / 2 + 0.13, 0.2, 0);
  apartment.decorSurfaces.floor = add(width, 0.025, depth, floorMat, 0, 0.012, 0);

  // Panoramic side-window openings: lower/upper wall bands and end piers leave
  // the city visible through real glass instead of placing a transparent pane over a solid wall.
  const windowSpan = 3.35, windowEnd = (depth - windowSpan) / 2;
  const windowX = side => side * (width / 2 - wall / 2);
  [-1, 1].forEach(side => {
    const sx = windowX(side);
    [-1, 1].forEach(end => apartment.decorSurfaces.wall.push(add(wall, height, windowEnd, wallMat, sx, height / 2 + 0.2, end * (windowSpan / 2 + windowEnd / 2))));
    apartment.decorSurfaces.wall.push(add(wall, 0.85, windowSpan, wallMat, sx, 0.625, 0));
    apartment.decorSurfaces.wall.push(add(wall, 0.45, windowSpan, wallMat, sx, 3.625, 0));
  });
  const windowGlassMaterial = new THREE.MeshPhysicalMaterial({ color: 0xcdf8ff, transparent: true, opacity: 0.13, roughness: 0.04, metalness: 0.04, clearcoat: 0.9, clearcoatRoughness: 0.08, side: THREE.DoubleSide, depthWrite: false });
  apartment.windowGlassMaterial = windowGlassMaterial;
  [-1, 1].forEach(side => {
    const pane = new THREE.Mesh(boxGeo, windowGlassMaterial);
    pane.scale.set(0.075, 2.35, windowSpan - 0.12);
    pane.position.set(side * (width / 2 - wall / 2), 2.225, 0);
    root.add(pane); apartment.windowPanes.push(pane);
    // Slim alloy frames and sill lights make the broad windows readable at night.
    add(0.12, 0.12, windowSpan + 0.12, accent, side * (width / 2 - wall / 2), 1.05, 0);
    add(0.12, 0.12, windowSpan + 0.12, accent, side * (width / 2 - wall / 2), 3.4, 0);
    [-1, 1].forEach(end => add(0.12, 2.45, 0.12, dark, side * (width / 2 - wall / 2), 2.225, end * (windowSpan / 2)));
  });
  // The rear wall has a real opening onto the balcony. The front still uses the main roof entrance.
  const balconyDoorWidth = 3.2, backSegment = (width - balconyDoorWidth) / 2;
  const backZ = -def.face * (depth / 2 - wall / 2);
  const backLeftX = -(balconyDoorWidth / 2 + backSegment / 2), backRightX = -backLeftX;
  apartment.decorSurfaces.wall.push(add(backSegment, height, wall, wallMat, backLeftX, height / 2 + 0.2, backZ));
  apartment.decorSurfaces.wall.push(add(backSegment, height, wall, wallMat, backRightX, height / 2 + 0.2, backZ));
  apartment.decorSurfaces.wall.push(add(balconyDoorWidth, 0.6, wall, wallMat, 0, 3.55, backZ));
  const sideSegment = (width - doorWidth) / 2;
  const frontZLocal = def.face * (depth / 2 - wall / 2);
  const leftX = -(doorWidth / 2 + sideSegment / 2), rightX = doorWidth / 2 + sideSegment / 2;
  apartment.decorSurfaces.wall.push(add(sideSegment, height, wall, wallMat, leftX, height / 2 + 0.2, frontZLocal));
  apartment.decorSurfaces.wall.push(add(sideSegment, height, wall, wallMat, rightX, height / 2 + 0.2, frontZLocal));
  apartment.decorSurfaces.wall.push(add(doorWidth, 0.72, wall, wallMat, 0, height - 0.16, frontZLocal));
  // Interior skirting and ceiling; the ceiling is visual, while a movement clamp keeps the player inside.
  add(width - 0.35, 0.12, 0.08, innerWall, 0, 0.42, -def.face * (depth / 2 - 0.12));
  apartment.decorSurfaces.ceiling = add(width + 0.4, 0.2, depth + 0.4, dark, 0, height + 0.28, 0);
  add(width + 0.5, 0.1, depth + 0.5, accent, 0, height + 0.39, 0);

  // Side drapes are separate meshes so their colour/opacity can be changed per apartment.
  const curtainMaterial = new THREE.MeshStandardMaterial({ color: 0xe9f3ff, roughness: 0.92, side: THREE.DoubleSide });
  const blackoutMaterial = new THREE.MeshStandardMaterial({ color: 0x20243d, roughness: 0.95, side: THREE.DoubleSide });
  [-1, 1].forEach(side => {
    const sx = side * (width / 2 - wall - 0.035);
    [-1, 1].forEach(end => {
      const drape = box(0.12, 2.24, 0.48, curtainMaterial, sx, 2.225, end * (windowSpan / 2 - 0.22), root);
      drape.visible = false; apartment.curtainMeshes.push(drape);
    });
    const blackout = box(0.10, 2.3, windowSpan - 0.1, blackoutMaterial, sx, 2.225, 0, root);
    blackout.visible = false; apartment.blackoutCurtains.push(blackout);
  });
  // A slender header sign sits over the main roof-facing entrance.
  add(1.9, 0.28, 0.12, dark, 0, height - 0.35, def.face * (depth / 2 + 0.09));
  add(1.55, 0.075, 0.04, accent, 0, height - 0.35, def.face * (depth / 2 + 0.17));

  // Accessible rear terrace. Its deck stays over the same generated rooftop slab;
  // the rear doorway and glass rails provide a real walk-out balcony for each home.
  const balconyWidth = 7.6, balconyDepth = 2.6, balconyCenterZ = apartment.balconyCenterZ;
  apartment.balconyDeck = add(balconyWidth, 0.18, balconyDepth, lit(0x26354d), 0, -0.09, balconyCenterZ);
  const balconyGlassMaterial = new THREE.MeshPhysicalMaterial({ color: 0xb9f4ff, transparent: true, opacity: 0.28, roughness: 0.06, metalness: 0.12, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false });
  const balconyRailMaterial = new THREE.MeshStandardMaterial({ color: 0x7895b4, roughness: 0.42, metalness: 0.72, emissive: 0x10253d, emissiveIntensity: 0.35 });
  apartment.balconyGlassMaterial = balconyGlassMaterial;
  apartment.balconyRailMaterial = balconyRailMaterial;
  const addBalconyGlass = (w, h, d, x, y, z) => {
    const mesh = box(w, h, d, balconyGlassMaterial, x, y, z, root);
    apartment.balconyGlassMeshes.push(mesh);
    return mesh;
  };
  const addBalconyRail = (w, h, d, x, y, z) => {
    const mesh = box(w, h, d, balconyRailMaterial, x, y, z, root);
    apartment.balconyRailMeshes.push(mesh);
    return mesh;
  };
  const outerBalconyZ = -def.face * (depth / 2 + balconyDepth - 0.06);
  const railY = 0.65;
  addBalconyGlass(balconyWidth, 1.05, 0.075, 0, railY, outerBalconyZ);
  addBalconyGlass(0.075, 1.05, balconyDepth, -balconyWidth / 2 + 0.04, railY, balconyCenterZ);
  addBalconyGlass(0.075, 1.05, balconyDepth, balconyWidth / 2 - 0.04, railY, balconyCenterZ);
  addBalconyRail(balconyWidth + 0.08, 0.11, 0.12, 0, 1.2, outerBalconyZ);
  addBalconyRail(0.12, 0.11, balconyDepth + 0.08, -balconyWidth / 2 + 0.04, 1.2, balconyCenterZ);
  addBalconyRail(0.12, 0.11, balconyDepth + 0.08, balconyWidth / 2 - 0.04, 1.2, balconyCenterZ);
  addBalconyRail(balconyWidth + 0.04, 0.1, 0.12, 0, 0.13, outerBalconyZ);
  // Physical collision strips keep the player safely inside the glass balustrade.
  const railBaseZ = outerBalconyZ;
  buildings.push(
    { minX: def.x - balconyWidth / 2, maxX: def.x + balconyWidth / 2, minZ: def.z + railBaseZ - 0.055, maxZ: def.z + railBaseZ + 0.055, minY: apartment.y + 0.12, h: apartment.y + 1.2, rooftopApartmentRail: true, rooftopApartmentId: def.id },
    { minX: def.x - balconyWidth / 2 - 0.04, maxX: def.x - balconyWidth / 2 + 0.04, minZ: def.z + balconyCenterZ - balconyDepth / 2, maxZ: def.z + balconyCenterZ + balconyDepth / 2, minY: apartment.y + 0.12, h: apartment.y + 1.2, rooftopApartmentRail: true, rooftopApartmentId: def.id },
    { minX: def.x + balconyWidth / 2 - 0.04, maxX: def.x + balconyWidth / 2 + 0.04, minZ: def.z + balconyCenterZ - balconyDepth / 2, maxZ: def.z + balconyCenterZ + balconyDepth / 2, minY: apartment.y + 0.12, h: apartment.y + 1.2, rooftopApartmentRail: true, rooftopApartmentId: def.id }
  );
  // Sliding glass doors align with the balcony opening; they follow the home's normal door animation.
  apartment.balconyDoorPanels = [-1, 1].map(side => {
    const panel = new THREE.Mesh(boxGeo, doorGlass);
    panel.scale.set(balconyDoorWidth / 2 - 0.04, 2.78, 0.085);
    panel.position.set(side * balconyDoorWidth / 4, 1.42, backZ);
    root.add(panel); return panel;
  });
  apartment.balconyDoorCollider = {
    minX: def.x - balconyDoorWidth / 2, maxX: def.x + balconyDoorWidth / 2,
    minZ: def.z + backZ - wall / 2, maxZ: def.z + backZ + wall / 2,
    minY: apartment.y + 0.16, h: apartment.y + 2.9,
    off: false, rooftopApartmentWall: true, rooftopApartmentId: def.id
  };
  buildings.push(apartment.balconyDoorCollider);
  apartment.balconyFurnitureGroup = new THREE.Group();
  root.add(apartment.balconyFurnitureGroup);
  const cityViewGlowMaterial = new THREE.MeshBasicMaterial({ color: 0x25e6ff });
  apartment.cityViewGlow = box(balconyWidth - 0.5, 0.045, 0.045, cityViewGlowMaterial, 0, 0.22, outerBalconyZ + def.face * 0.12, root);
  [-2.7, 2.7].forEach(x => {
    const light = new THREE.PointLight(0x25e6ff, 0.65, 20, 2);
    light.position.set(x, 1.25, balconyCenterZ - def.face * 0.6);
    root.add(light); apartment.cityViewLights.push(light);
  });
  // Supports and corner caps give the glass terrace a finished architectural edge.
  [-3.35, 3.35].forEach(x => addBalconyRail(0.14, 0.72, 0.14, x, -0.38, balconyCenterZ - def.face * 0.85));

  // Furniture is deliberately different in each secret home.
  const furnitureBackZ = -def.face * 1.65;
  add(5.2, 0.07, 3.0, lit(0x332a48), 0, 0.34, furnitureBackZ + def.face * 0.12); // rug
  if (def.style === 'loft' || def.style === 'hideout') {
    add(2.45, 0.48, 3.0, dark, -2.35, 0.54, furnitureBackZ);
    add(2.25, 0.22, 2.8, lit(0x9ca6c8), -2.35, 0.88, furnitureBackZ);
    add(2.45, 0.8, 0.18, innerWall, -2.35, 1.06, furnitureBackZ - def.face * 1.38);
    add(2.9, 0.85, 0.8, dark, 2.0, 0.62, furnitureBackZ - def.face * 0.8);
    add(1.0, 0.62, 0.1, accent, 2.0, 1.35, furnitureBackZ - def.face * 1.22);
    add(1.6, 1.0, 0.16, lit(0x091426), 1.45, 2.25, furnitureBackZ - def.face * 1.22);
    add(1.25, 0.05, 0.03, accent, 1.45, 2.3, furnitureBackZ - def.face * 1.12);
  } else {
    add(3.0, 0.36, 1.05, lit(def.style === 'luxury' ? 0x4c5c78 : 0x5c5148), 0, 0.58, furnitureBackZ);
    add(2.8, 0.22, 0.9, lit(0xb9c7d8), 0, 0.86, furnitureBackZ - def.face * 0.08);
    add(0.18, 1.1, 2.1, innerWall, -3.2, 0.74, furnitureBackZ - def.face * 0.2);
    add(1.6, 0.75, 0.8, dark, 2.7, 0.62, furnitureBackZ - def.face * 0.1);
    add(1.2, 0.55, 0.12, accent, 2.7, 1.12, furnitureBackZ - def.face * 0.48);
  }
  // Two real, interactable storage trunks in every apartment. Their contents are
  // backed by a property-specific saved box, not by the retired PrivateStorage dimension.
  apartment.storageBoxes = [];
  [-0.62, 0.72].forEach((localZ, index) => {
    const chestX = -3.08, chestZ = localZ;
    add(1.02, 0.68, 0.94, lit(0x27354d), chestX, 0.48, chestZ);
    add(1.08, 0.16, 0.99, lit(0x60758e), chestX, 0.9, chestZ);
    add(0.11, 0.08, 0.12, accent, chestX, 0.88, chestZ + def.face * 0.51);
    add(0.72, 0.045, 0.045, accent, chestX, 1.02, chestZ + def.face * 0.505);
    apartment.storageBoxes.push({ x: def.x + chestX, z: def.z + chestZ, index });
  });
  // Shared kitchenette, coffee table, plant and wall art.
  add(2.2, 0.92, 0.72, lit(0x364459), 2.7, 0.7, def.face * 1.55);
  add(2.0, 0.08, 0.66, lit(0x9eabbc), 2.7, 1.2, def.face * 1.55);
  add(0.8, 0.72, 0.1, accent, 2.7, 1.66, def.face * 1.17);
  add(1.25, 0.45, 0.75, lit(0x1b2236), -0.15, 0.58, def.face * 0.05);
  add(1.05, 0.1, 0.55, accent, -0.15, 0.86, def.face * 0.05);
  add(0.42, 0.9, 0.42, lit(0x3c674d), -3.35, 0.72, def.face * 2.2);
  add(0.18, 1.4, 0.18, lit(0x337b5e), -3.35, 1.78, def.face * 2.2);
  add(0.9, 0.05, 0.05, accent, 0, 2.7, -def.face * (depth / 2 - 0.14));

  const baseLightIntensity = def.style === 'luxury' ? 2.2 : 1.6;
  const ceilingLight = new THREE.PointLight(def.neon, baseLightIntensity, 22, 1.8);
  ceilingLight.position.set(0, height - 0.25, 0); root.add(ceilingLight);
  const fillLight = new THREE.PointLight(def.neon, 0.42, 13, 2);
  fillLight.position.set(-2.8, 2.35, def.face * 1.4); root.add(fillLight);
  apartment.ceilingLight = ceilingLight; apartment.fillLight = fillLight;
  apartment.decorBase = { wall: wallMat, floor: floorMat, ceiling: dark, light: def.neon, intensity: baseLightIntensity };
  const doorPanels = [-1, 1].map(side => {
    const panel = new THREE.Mesh(boxGeo, doorGlass);
    panel.scale.set(doorWidth / 2 - 0.04, 2.82, 0.09);
    panel.position.set(side * doorWidth / 4, 1.43, frontZLocal);
    root.add(panel); return panel;
  });
  apartment.panels = doorPanels;
  apartment.doorCollider = {
    minX: def.x - doorWidth / 2, maxX: def.x + doorWidth / 2,
    minZ: apartment.doorZ - wall / 2, maxZ: apartment.doorZ + wall / 2,
    minY: apartment.y + 0.16, h: apartment.y + 2.9,
    off: false, rooftopApartmentWall: true, rooftopApartmentId: def.id
  };
  buildings.push(apartment.doorCollider);

  // Matching collision strips: the front is intentionally open where the sliding door sits.
  addRooftopApartmentWall(apartment, def.x - width / 2, def.x - width / 2 + wall, def.z - depth / 2, def.z + depth / 2, height + 0.2);
  addRooftopApartmentWall(apartment, def.x + width / 2 - wall, def.x + width / 2, def.z - depth / 2, def.z + depth / 2, height + 0.2);
  const absoluteBackZ = def.z - def.face * depth / 2;
  addRooftopApartmentWall(apartment, def.x - width / 2, def.x - balconyDoorWidth / 2, absoluteBackZ - wall / 2, absoluteBackZ + wall / 2, height + 0.2);
  addRooftopApartmentWall(apartment, def.x + balconyDoorWidth / 2, def.x + width / 2, absoluteBackZ - wall / 2, absoluteBackZ + wall / 2, height + 0.2);
  const frontZ = apartment.doorZ;
  for (const [cx] of [[leftX], [rightX]]) {
    addRooftopApartmentWall(apartment, def.x + cx - sideSegment / 2, def.x + cx + sideSegment / 2, frontZ - wall / 2, frontZ + wall / 2, height + 0.2);
  }

  root.position.set(def.x, apartment.y, def.z);
  scene.add(root); preWorld.add(root);
  rooftopApartments.push(apartment);
}
function getRooftopApartment(id) {
  return rooftopApartments.find(entry => entry.id === id) || ROOFTOP_APARTMENT_DEFS.find(entry => entry.id === id) || null;
}
function ensureRooftopPropertyState() {
  if (!Array.isArray(state.rooftopPropertyOwned)) state.rooftopPropertyOwned = [];
  state.rooftopPropertyOwned = [...new Set(state.rooftopPropertyOwned.filter(id => ROOFTOP_APARTMENT_DEFS.some(entry => entry.id === id)))];
  if (!state.rooftopPropertyUpgrades || typeof state.rooftopPropertyUpgrades !== 'object' || Array.isArray(state.rooftopPropertyUpgrades)) state.rooftopPropertyUpgrades = {};
  if (!state.rooftopPropertyIncome || typeof state.rooftopPropertyIncome !== 'object' || Array.isArray(state.rooftopPropertyIncome)) state.rooftopPropertyIncome = {};
  if (!state.rooftopPropertyBoxes || typeof state.rooftopPropertyBoxes !== 'object' || Array.isArray(state.rooftopPropertyBoxes)) state.rooftopPropertyBoxes = {};
  for (const apartment of ROOFTOP_APARTMENT_DEFS) {
    state.rooftopPropertyUpgrades[apartment.id] = clamp(Math.floor(Number(state.rooftopPropertyUpgrades[apartment.id]) || 0), 0, 3);
    const currentRate = Math.round(apartment.incomePerMinute * (1 + state.rooftopPropertyUpgrades[apartment.id] * 0.5));
    const pending = Number(state.rooftopPropertyIncome[apartment.id]);
    state.rooftopPropertyIncome[apartment.id] = Number.isFinite(pending) && pending > 0 ? Math.min(pending, currentRate * 30) : 0;
    const boxData = state.rooftopPropertyBoxes[apartment.id];
    state.rooftopPropertyBoxes[apartment.id] = {
      cash: Math.max(0, Math.floor(Number(boxData && boxData.cash) || 0)),
      items: boxData && boxData.items && typeof boxData.items === 'object' && !Array.isArray(boxData.items)
        ? Object.fromEntries(Object.entries(boxData.items).filter(([id, count]) => BAG_ITEMS[id] && Number.isSafeInteger(Number(count)) && Number(count) > 0).map(([id, count]) => [id, Math.min(999999, Math.floor(Number(count)))]))
        : {}
    };
  }
  return state.rooftopPropertyOwned;
}
function rooftopPropertyOwned(apartment) {
  ensureRooftopPropertyState();
  return !!apartment && state.rooftopPropertyOwned.includes(apartment.id);
}
function rooftopPropertyLevel(apartment) {
  ensureRooftopPropertyState();
  return apartment ? state.rooftopPropertyUpgrades[apartment.id] || 0 : 0;
}
function rooftopPropertyIncomeRate(apartment) {
  if (!apartment) return 0;
  return Math.round(apartment.incomePerMinute * (1 + rooftopPropertyLevel(apartment) * 0.5));
}
function updateRooftopPropertyIncome(dt) {
  if (!state.running || state.paused || state.over || !Number.isFinite(dt) || dt <= 0) return;
  ensureRooftopPropertyState();
  for (const apartment of ROOFTOP_APARTMENT_DEFS) {
    if (!state.rooftopPropertyOwned.includes(apartment.id)) continue;
    const cap = rooftopPropertyIncomeRate(apartment) * 30; // Keep at most 30 active-play minutes banked per home.
    const current = Number(state.rooftopPropertyIncome[apartment.id]) || 0;
    state.rooftopPropertyIncome[apartment.id] = Math.min(cap, current + rooftopPropertyIncomeRate(apartment) * dt / 60);
  }
}
function discoverRooftopApartment(apartment) {
  if (!apartment || state.rooftopApartmentsFound.includes(apartment.id)) return false;
  state.rooftopApartmentsFound.push(apartment.id);
  addCash(apartment.cash, true); awardXP(apartment.xp);
  toast('ROOFTOP HOME DISCOVERED · ' + apartment.title + ' · +$' + apartment.cash.toLocaleString('en-US') + ' · +' + apartment.xp + ' XP');
  if (state.rooftopApartmentsFound.length >= ROOFTOP_APARTMENT_DEFS.length) claimMilestone('rooftop_resident');
  updateCareerHud(); saveGame();
  return true;
}
function ensureRooftopApartmentDecorState() {
  if (!state.rooftopApartmentDecor || typeof state.rooftopApartmentDecor !== 'object' || Array.isArray(state.rooftopApartmentDecor)) state.rooftopApartmentDecor = {};
  const defaults = {
    wallpaper: 'wallpaper_default', flooring: 'flooring_default', ceiling: 'ceiling_default', lighting: 'lighting_default',
    windows: 'windows_clear', curtains: 'curtains_open', balcony: 'balcony_clear', balconyFurniture: 'balcony_empty', cityView: 'view_default'
  };
  for (const apartment of ROOFTOP_APARTMENT_DEFS) {
    const saved = state.rooftopApartmentDecor[apartment.id];
    const clean = {};
    for (const [category, fallback] of Object.entries(defaults)) {
      const valid = (ROOFTOP_APARTMENT_DECOR_CATALOG[category] || []).some(option => option.id === saved?.[category]);
      clean[category] = valid ? saved[category] : fallback;
    }
    state.rooftopApartmentDecor[apartment.id] = clean;
  }
  return state.rooftopApartmentDecor;
}
function apartmentDecorOption(id) {
  for (const options of Object.values(ROOFTOP_APARTMENT_DECOR_CATALOG)) {
    const found = options.find(option => option.id === id);
    if (found) return found;
  }
  return null;
}
function apartmentDecorTexture(option) {
  if (!option || !option.pattern) return null;
  const texture = canvasTexture(256, 256, ctx => {
    const pattern = option.pattern;
    if (pattern === 'wall-onyx') {
      ctx.fillStyle = '#172239'; ctx.fillRect(0, 0, 256, 256);
      for (let x = 0; x < 256; x += 22) { ctx.fillStyle = x % 44 ? '#263650' : '#354966'; ctx.fillRect(x, 0, 3, 256); }
      ctx.fillStyle = 'rgba(95,220,239,.16)'; ctx.fillRect(10, 0, 1, 256);
    } else if (pattern === 'wall-circuit') {
      ctx.fillStyle = '#101b30'; ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = '#27627a'; ctx.lineWidth = 3;
      for (let y = 22; y < 256; y += 52) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(72, y); ctx.lineTo(72, y + 18); ctx.lineTo(182, y + 18); ctx.lineTo(182, y - 10); ctx.lineTo(256, y - 10); ctx.stroke(); }
      ctx.fillStyle = '#49e8ff'; for (let x = 72; x < 256; x += 90) for (let y = 24; y < 256; y += 104) { ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill(); }
    } else if (pattern === 'wall-botanical') {
      ctx.fillStyle = '#1b3435'; ctx.fillRect(0, 0, 256, 256);
      for (let x = -20; x < 280; x += 58) for (let y = -10; y < 280; y += 78) {
        ctx.strokeStyle = '#4f806b'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y + 36); ctx.quadraticCurveTo(x + 24, y + 10, x + 36, y - 14); ctx.stroke();
        ctx.fillStyle = '#3f7058'; ctx.beginPath(); ctx.ellipse(x + 14, y + 18, 8, 19, -0.75, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#78a77c'; ctx.beginPath(); ctx.ellipse(x + 35, y - 3, 7, 16, 0.7, 0, Math.PI * 2); ctx.fill();
      }
    } else if (pattern === 'wall-marble' || pattern === 'floor-marble') {
      ctx.fillStyle = pattern === 'wall-marble' ? '#242b3b' : '#cbd5e1'; ctx.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 12; i++) {
        ctx.strokeStyle = pattern === 'wall-marble' ? 'rgba(184,200,222,.42)' : 'rgba(83,103,133,.34)'; ctx.lineWidth = 1 + (i % 3);
        ctx.beginPath(); ctx.moveTo(-20, i * 27); ctx.bezierCurveTo(58, i * 24 + 34, 128, i * 25 - 28, 276, i * 23 + 4); ctx.stroke();
      }
    } else if (pattern === 'floor-oak') {
      ctx.fillStyle = '#76543e'; ctx.fillRect(0, 0, 256, 256);
      for (let y = 0; y < 256; y += 42) {
        ctx.fillStyle = y % 84 ? '#876449' : '#694a38'; ctx.fillRect(0, y, 256, 40);
        ctx.strokeStyle = 'rgba(35,21,15,.55)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, y + 40); ctx.lineTo(256, y + 40); ctx.stroke();
        for (let x = (y % 84 ? 0 : 80); x < 256; x += 128) ctx.fillRect(x, y, 2, 40);
      }
      ctx.strokeStyle = 'rgba(230,185,132,.15)'; for (let y = 7; y < 256; y += 42) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke(); }
    } else if (pattern === 'floor-carbon') {
      ctx.fillStyle = '#182236'; ctx.fillRect(0, 0, 256, 256);
      for (let y = 0; y < 256; y += 64) for (let x = 0; x < 256; x += 64) {
        ctx.fillStyle = (x + y) % 128 ? '#29364c' : '#202d42'; ctx.fillRect(x + 2, y + 2, 60, 60);
        ctx.strokeStyle = '#586981'; ctx.lineWidth = 2; ctx.strokeRect(x + 2, y + 2, 60, 60);
      }
    } else if (pattern === 'floor-holo') {
      ctx.fillStyle = '#10253d'; ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = 'rgba(63,226,255,.55)'; ctx.lineWidth = 2;
      for (let x = 0; x <= 256; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke(); }
      for (let y = 0; y <= 256; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke(); }
    } else if (pattern === 'ceiling-stars') {
      ctx.fillStyle = '#10182d'; ctx.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 90; i++) { const x = (i * 73 + 19) % 256, y = (i * 137 + 41) % 256; ctx.fillStyle = i % 4 ? 'rgba(164,231,255,.7)' : 'rgba(255,209,127,.9)'; ctx.fillRect(x, y, i % 7 === 0 ? 3 : 1.5, i % 7 === 0 ? 3 : 1.5); }
    } else if (pattern === 'ceiling-panels') {
      ctx.fillStyle = '#27344a'; ctx.fillRect(0, 0, 256, 256);
      for (let y = 12; y < 256; y += 64) for (let x = 12; x < 256; x += 80) {
        ctx.fillStyle = '#d8f6ff'; ctx.fillRect(x, y, 64, 42); ctx.strokeStyle = '#5a7892'; ctx.lineWidth = 3; ctx.strokeRect(x, y, 64, 42);
      }
    }
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(option.pattern.startsWith('floor-') ? 2.5 : 1.3, option.pattern.startsWith('floor-') ? 2.5 : 1.2);
  texture.anisotropy = 4;
  return texture;
}
function apartmentDecorMaterial(id) {
  if (apartmentDecorMaterialCache.has(id)) return apartmentDecorMaterialCache.get(id);
  const option = apartmentDecorOption(id);
  if (!option) return null;
  const texture = apartmentDecorTexture(option);
  const material = new THREE.MeshStandardMaterial({
    color: texture ? 0xffffff : (option.materialColor || 0x202c42),
    map: texture || null,
    roughness: option.roughness ?? 0.78,
    metalness: option.metalness ?? 0.08,
    emissive: option.emissive || 0x000000,
    emissiveIntensity: option.emissive ? 0.16 : 0
  });
  apartmentDecorMaterialCache.set(id, material);
  return material;
}
function clearApartmentGroup(group) {
  if (!group) return;
  while (group.children.length) {
    const child = group.children[group.children.length - 1];
    group.remove(child);
    if (child.geometry && child.geometry !== boxGeo) child.geometry.dispose();
    if (child.material && child.material !== doorGlass) {
      if (Array.isArray(child.material)) child.material.forEach(material => material.dispose());
      else child.material.dispose();
    }
  }
}
function addApartmentBalconyFurniture(apartment, style) {
  const group = apartment && apartment.balconyFurnitureGroup;
  if (!group) return;
  clearApartmentGroup(group);
  const add = (w, h, d, color, x, y, z, emissive = 0x000000) => {
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.74, metalness: 0.12, emissive, emissiveIntensity: emissive ? 0.18 : 0 });
    const mesh = new THREE.Mesh(boxGeo, material); mesh.scale.set(w, h, d); mesh.position.set(x, y, z); group.add(mesh); return mesh;
  };
  const z = apartment.balconyCenterZ, face = apartment.face;
  const seat = (x, zOffset, color = 0x526783) => {
    add(1.0, 0.32, 0.78, color, x, 0.23, z + face * zOffset);
    add(1.0, 0.68, 0.14, color, x, 0.66, z + face * (zOffset + 0.32));
    add(0.92, 0.08, 0.68, 0xd5e4ef, x, 0.43, z + face * zOffset);
  };
  if (style === 'lounge') {
    seat(-2.2, 0.05); seat(2.2, 0.05);
    add(1.05, 0.42, 0.78, 0x26364d, 0, 0.34, z - face * 0.08);
    add(0.88, 0.055, 0.64, 0x25e6ff, 0, 0.58, z - face * 0.08, 0x063e55);
  } else if (style === 'bistro') {
    add(1.05, 0.12, 0.9, 0x805b3d, 0, 0.82, z);
    add(0.16, 0.7, 0.16, 0x4e5e75, 0, 0.43, z);
    seat(-1.35, 0.05, 0x80634e); seat(1.35, 0.05, 0x80634e);
    add(0.12, 0.48, 0.12, 0x25e6ff, 0, 1.08, z, 0x25e6ff);
  } else if (style === 'daybed') {
    add(2.8, 0.34, 1.55, 0x394765, 0, 0.26, z);
    add(2.62, 0.18, 1.38, 0xb5c6db, 0, 0.5, z);
    add(2.68, 0.54, 0.16, 0x303b5c, 0, 0.72, z - face * 0.65);
    add(0.62, 0.2, 0.48, 0x25e6ff, -0.72, 0.65, z + face * 0.22);
    add(0.62, 0.2, 0.48, 0xb06bff, 0.72, 0.65, z + face * 0.22);
  } else if (style === 'garden') {
    [-2.8, 2.8].forEach(x => {
      add(0.72, 0.58, 0.72, 0x604d43, x, 0.38, z - face * 0.35);
      add(0.34, 1.05, 0.34, 0x347457, x, 1.12, z - face * 0.35);
      add(0.62, 0.18, 0.62, 0x5a9e70, x, 1.55, z - face * 0.35);
    });
    add(0.95, 0.15, 0.8, 0x6a513d, 0, 0.76, z + face * 0.12);
    seat(-1.25, -0.25, 0x426b5f); seat(1.25, -0.25, 0x426b5f);
  }
}
function applyRooftopApartmentWindows(apartment, saved) {
  const option = apartmentDecorOption(saved.windows) || apartmentDecorOption('windows_clear');
  if (apartment.windowGlassMaterial && option) {
    apartment.windowGlassMaterial.color.setHex(option.glassColor || 0xcdf8ff);
    apartment.windowGlassMaterial.opacity = Number.isFinite(option.opacity) ? option.opacity : 0.13;
    apartment.windowGlassMaterial.roughness = Number.isFinite(option.roughness) ? option.roughness : 0.04;
    apartment.windowGlassMaterial.needsUpdate = true;
  }
  const curtains = apartmentDecorOption(saved.curtains);
  const mode = curtains && curtains.mode || 'open';
  apartment.curtainMeshes.forEach(mesh => {
    mesh.visible = mode !== 'open';
    if (mesh.material && curtains) {
      mesh.material.color.setHex(curtains.color || 0xe9f3ff);
      mesh.material.transparent = mode === 'sheer';
      mesh.material.opacity = mode === 'sheer' ? 0.42 : 1;
      mesh.material.emissive.setHex(mode === 'neon' ? 0x351b64 : 0x000000);
      mesh.material.needsUpdate = true;
    }
  });
  apartment.blackoutCurtains.forEach(mesh => { mesh.visible = mode === 'blackout'; });
}
function applyRooftopBalconyStyle(apartment, saved) {
  const option = apartmentDecorOption(saved.balcony) || apartmentDecorOption('balcony_clear');
  if (option && apartment.balconyGlassMaterial) {
    apartment.balconyGlassMaterial.color.setHex(option.glassColor || 0xb9f4ff);
    apartment.balconyGlassMaterial.opacity = Number.isFinite(option.glassOpacity) ? option.glassOpacity : 0.28;
    apartment.balconyGlassMaterial.needsUpdate = true;
  }
  if (option && apartment.balconyRailMaterial) {
    apartment.balconyRailMaterial.color.setHex(option.railColor || 0x7895b4);
    apartment.balconyRailMaterial.emissive.setHex(option.railColor || 0x10253d);
    apartment.balconyRailMaterial.needsUpdate = true;
  }
  const furnitureOption = apartmentDecorOption(saved.balconyFurniture) || apartmentDecorOption('balcony_empty');
  addApartmentBalconyFurniture(apartment, furnitureOption.style || 'empty');
  const view = apartmentDecorOption(saved.cityView) || apartmentDecorOption('view_default');
  const viewColor = view.color || 0x25e6ff;
  apartment.cityViewLights.forEach(light => { light.color.setHex(viewColor); light.intensity = view.intensity || 0.65; });
  if (apartment.cityViewGlow && apartment.cityViewGlow.material) apartment.cityViewGlow.material.color.setHex(viewColor);
}
function applyRooftopApartmentDecor(apartment) {
  if (!apartment || !apartment.decorSurfaces || !apartment.decorBase) return false;
  ensureRooftopApartmentDecorState();
  const saved = state.rooftopApartmentDecor[apartment.id];
  const base = apartment.decorBase;
  const wallMaterial = saved.wallpaper === 'wallpaper_default' ? base.wall : apartmentDecorMaterial(saved.wallpaper);
  const floorMaterial = saved.flooring === 'flooring_default' ? base.floor : apartmentDecorMaterial(saved.flooring);
  const ceilingMaterial = saved.ceiling === 'ceiling_default' ? base.ceiling : apartmentDecorMaterial(saved.ceiling);
  if (wallMaterial) apartment.decorSurfaces.wall.forEach(mesh => { mesh.material = wallMaterial; });
  if (floorMaterial && apartment.decorSurfaces.floor) apartment.decorSurfaces.floor.material = floorMaterial;
  if (ceilingMaterial && apartment.decorSurfaces.ceiling) apartment.decorSurfaces.ceiling.material = ceilingMaterial;
  const lightOption = apartmentDecorOption(saved.lighting);
  const lightColor = lightOption && lightOption.color ? lightOption.color : base.light;
  const intensity = lightOption && Number.isFinite(lightOption.intensity) ? lightOption.intensity : base.intensity;
  if (apartment.ceilingLight) { apartment.ceilingLight.color.setHex(lightColor); apartment.ceilingLight.intensity = intensity; }
  if (apartment.fillLight) { apartment.fillLight.color.setHex(lightOption && lightOption.fill ? lightOption.fill : base.light); apartment.fillLight.intensity = lightOption && lightOption.fill ? Math.max(0.25, intensity * 0.28) : 0.42; }
  applyRooftopApartmentWindows(apartment, saved);
  applyRooftopBalconyStyle(apartment, saved);
  return true;
}
function applyAllRooftopApartmentDecor() {
  ensureRooftopApartmentDecorState();
  rooftopApartments.forEach(applyRooftopApartmentDecor);
}
function renderApartmentCustomizer(apartmentId, category = 'wallpaper') {
  const apartment = getRooftopApartment(apartmentId);
  if (!apartment || !rooftopPropertyOwned(apartment) || !isInsideRooftopApartment(apartment, player.x, player.z) || Math.abs(player.y - apartment.y) >= 3.1) return toast('CUSTOMIZATION IS ONLY AVAILABLE INSIDE YOUR OWNED APARTMENT');
  ensureRooftopApartmentDecorState();
  if (!ROOFTOP_APARTMENT_DECOR_CATALOG[category]) category = 'wallpaper';
  state.currentRooftopApartmentId = apartmentId;
  const titles = {
    wallpaper: 'WALLS', flooring: 'FLOORING', ceiling: 'CEILING', lighting: 'LIGHTING',
    windows: 'WINDOWS', curtains: 'CURTAINS', balcony: 'BALCONY', balconyFurniture: 'BALCONY FURNITURE', cityView: 'CITY VIEW'
  };
  const saved = state.rooftopApartmentDecor[apartmentId];
  $('serviceKicker').textContent = 'HOME DESIGN STUDIO · ' + apartment.title;
  $('serviceTitle').textContent = 'ROOM CUSTOMIZER';
  $('serviceText').textContent = 'Customize your panoramic windows, curtains, glass balcony, terrace furniture and city-view lighting. Every purchase is saved separately for this apartment; original finishes are free to restore.';
  const tabs = Object.keys(ROOFTOP_APARTMENT_DECOR_CATALOG).map(key => `<button class="decor-tab ${key === category ? 'active' : ''}" data-service-action="decor-tab-${key}">${titles[key]}</button>`).join('');
  const options = ROOFTOP_APARTMENT_DECOR_CATALOG[category].map(option => {
    const current = saved[category] === option.id;
    const canPay = state.cash >= option.price;
    return `<button class="decor-option ${current ? 'selected' : ''}" data-service-action="decor-apply-${option.id}" ${current || !canPay ? 'disabled' : ''}><span class="decor-swatch" style="background:${option.swatch}"></span><span class="decor-option-copy"><b>${option.label}</b><small>${option.desc}</small></span><span class="decor-option-price">${current ? 'CURRENT' : option.price ? '$' + option.price.toLocaleString('en-US') : 'FREE'}</span></button>`;
  }).join('');
  $('serviceButtons').innerHTML = `<div class="decor-tabs">${tabs}</div>${options}<button class="service-option" data-service-action="decor-back"><span class="service-option-name">BACK TO APARTMENT</span><span>DONE</span></button>`;
}
function purchaseApartmentDecor(optionId) {
  const apartmentId = state.currentRooftopApartmentId;
  const apartment = getRooftopApartment(apartmentId);
  const option = apartmentDecorOption(optionId);
  if (!apartment || !option || !rooftopPropertyOwned(apartment) || !isInsideRooftopApartment(apartment, player.x, player.z) || Math.abs(player.y - apartment.y) >= 3.1) return toast('CUSTOMIZATION ACCESS DENIED');
  ensureRooftopApartmentDecorState();
  const category = Object.keys(ROOFTOP_APARTMENT_DECOR_CATALOG).find(key => ROOFTOP_APARTMENT_DECOR_CATALOG[key].some(entry => entry.id === optionId));
  if (!category) return toast('UNKNOWN FINISH');
  if (state.rooftopApartmentDecor[apartmentId][category] === optionId) return toast('THIS FINISH IS ALREADY INSTALLED');
  if (state.cash < option.price) return toast('NOT ENOUGH CASH · NEED $' + option.price.toLocaleString('en-US'));
  if (option.price > 0) addCash(-option.price);
  state.rooftopApartmentDecor[apartmentId][category] = optionId;
  applyRooftopApartmentDecor(apartment);
  renderApartmentCustomizer(apartmentId, category);
  updateHud(); saveGame();
  toast(option.label + ' INSTALLED');
}

function renderRooftopProperty(apartment) {
  if (!apartment) return;
  ensureRooftopPropertyState();
  const owned = rooftopPropertyOwned(apartment), level = rooftopPropertyLevel(apartment);
  const rate = rooftopPropertyIncomeRate(apartment);
  const pending = Math.floor(state.rooftopPropertyIncome[apartment.id] || 0);
  const inside = isInsideRooftopApartment(apartment, player.x, player.z) && Math.abs(player.y - apartment.y) < 3.1;
  const buttons = $('serviceButtons');
  if (!owned) {
    $('serviceKicker').textContent = 'KAIRO ATOLL · PROPERTY MARKET';
    $('serviceTitle').textContent = apartment.title;
    $('serviceText').textContent = 'This rooftop home can only be purchased at the hidden underground property exchange. Find the maintenance hatch in the central alley.';
    buttons.innerHTML = `
      <button class="service-option" disabled><span class="service-option-name">PURCHASE AT UNDERGROUND HIDEOUT</span><span>$${apartment.price.toLocaleString('en-US')}</span></button>
      <button class="service-option" data-service-action="property-close"><span class="service-option-name">NOT RIGHT NOW</span><span>CLOSE</span></button>`;
    return;
  }
  $('serviceKicker').textContent = 'KAIRO ATOLL · PROPERTY MANAGEMENT';
  $('serviceTitle').textContent = apartment.title;
  $('serviceText').textContent = `OWNED · UPGRADE ${level}/3 · PASSIVE INCOME $${rate.toLocaleString('en-US')} / MINUTE · RENT STORED $${pending.toLocaleString('en-US')} (30-MINUTE CAP)`;
  const nextCost = level < 3 ? apartment.upgradeCosts[level] : 0;
  buttons.innerHTML = `
    <button class="service-option" data-service-action="property-collect-${apartment.id}" ${pending < 1 ? 'disabled' : ''}><span class="service-option-name">COLLECT RENT</span><span>+$${pending.toLocaleString('en-US')}</span></button>
    <button class="service-option" data-service-action="property-upgrade-${apartment.id}" ${level >= 3 || state.cash < nextCost ? 'disabled' : ''}><span class="service-option-name">${level >= 3 ? 'PROPERTY FULLY UPGRADED' : 'UPGRADE PROPERTY · LEVEL ' + (level + 1)}</span><span>${level >= 3 ? 'MAX LEVEL' : '$' + nextCost.toLocaleString('en-US')}</span></button>
    ${inside ? `<button class="service-option" data-service-action="property-room-customizer"><span class="service-option-name">INTERIOR · WINDOWS · BALCONY · CITY VIEW</span><span>CUSTOMIZE</span></button><button class="service-option" data-service-action="property-furniture-shop"><span class="service-option-name">BUY / PLACE FURNITURE</span><span>DESIGN</span></button><button class="service-option" data-service-action="property-storage-${apartment.id}"><span class="service-option-name">OPEN STORAGE BOXES</span><span>INVENTORY</span></button><button class="service-option" data-service-action="property-exit-${apartment.id}"><span class="service-option-name">EXIT TO ROOFTOP</span><span>LEAVE</span></button>` : `<button class="service-option" data-service-action="property-enter-${apartment.id}"><span class="service-option-name">ENTER PROPERTY</span><span>OPEN</span></button>`}
    <button class="service-option" data-service-action="property-close"><span class="service-option-name">CLOSE</span><span>BACK</span></button>`;
}
function buyRooftopProperty(id) {
  const apartment = getRooftopApartment(id);
  if (!apartment) return;
  if (!state.inPropertyHideout) return toast('PROPERTY PURCHASES ONLY AT THE UNDERGROUND EXCHANGE');
  ensureRooftopPropertyState();
  if (rooftopPropertyOwned(apartment)) return toast('YOU ALREADY OWN THIS PROPERTY');
  if (state.cash < apartment.price) return toast('YOU NEED $' + apartment.price.toLocaleString('en-US'));
  const needsPstExchange = !state.pstExchanged;
  if (needsPstExchange && !(bag.items.private_storage_teleporter > 0)) return toast('BRING YOUR PRIVATE STORAGE TELEPORTER TO EXCHANGE IT FOR YOUR FIRST HOME');
  const beforeBag = JSON.parse(JSON.stringify(bag));
  const beforePrivateStorage = JSON.parse(JSON.stringify(state.privateStorage || { cash: 0, items: {} }));
  const beforePropertyBoxes = JSON.parse(JSON.stringify(state.rooftopPropertyBoxes || {}));
  const beforePstExchanged = !!state.pstExchanged;
  const existingBox = state.rooftopPropertyBoxes[id] || { cash: 0, items: {} };
  if (needsPstExchange) {
    // First purchase atomically trades the PST, migrates all stored cash/items into this
    // apartment's physical storage boxes, and permanently retires the PST system.
    if (!removeBagItem('private_storage_teleporter', Math.max(1, Math.floor(bag.items.private_storage_teleporter || 0)))) return toast('PST EXCHANGE FAILED · TELEPORTER NOT FOUND');
    const movedItems = Object.fromEntries(Object.entries(beforePrivateStorage.items || {})
      .filter(([itemId, count]) => BAG_ITEMS[itemId] && Number.isSafeInteger(Number(count)) && Number(count) > 0)
      .map(([itemId, count]) => [itemId, Math.floor(Number(count))]));
    state.rooftopPropertyBoxes[id] = {
      cash: Math.max(0, Math.floor(Number(existingBox.cash) || 0)) + Math.max(0, Math.floor(Number(beforePrivateStorage.cash) || 0)),
      items: { ...(existingBox.items || {}), ...movedItems }
    };
    Object.entries(movedItems).forEach(([itemId, count]) => {
      const prior = Math.max(0, Math.floor(Number(existingBox.items && existingBox.items[itemId]) || 0));
      state.rooftopPropertyBoxes[id].items[itemId] = prior + count;
    });
    state.privateStorage = { cash: 0, items: {} };
    state.pstExchanged = true;
  } else {
    state.rooftopPropertyBoxes[id] = state.rooftopPropertyBoxes[id] || { cash: 0, items: {} };
  }
  if (state.cash < apartment.price) {
    // Guard against unexpected state changes; restore the PST and its entire stash.
    bag = beforeBag; state.privateStorage = beforePrivateStorage; state.rooftopPropertyBoxes = beforePropertyBoxes; state.pstExchanged = beforePstExchanged;
    return toast('PURCHASE CANCELLED · CASH BALANCE CHANGED');
  }
  addCash(-apartment.price);
  state.rooftopPropertyOwned.push(id);
  state.rooftopPropertyUpgrades[id] = 0;
  state.rooftopPropertyIncome[id] = 0;
  // First purchase transfers the player into the newly-owned home.
  player.x = apartment.x; player.z = apartment.z; player.y = apartment.y; player.vy = 0; player.onRoof = true;
  player.safe = { x: player.x, z: player.z };
  state.inPropertyHideout = false; state.propertyHideoutReturn = null;
  closeService(); updateHud(); renderBag(); renderHotbar(); saveGame();
  toast((needsPstExchange ? 'PST EXCHANGED · ALL PRIVATE STORAGE TRANSFERRED · ' : '') + 'PROPERTY PURCHASED · ' + apartment.title);
}
function upgradeRooftopProperty(id) {
  const apartment = getRooftopApartment(id);
  if (!apartment) return;
  ensureRooftopPropertyState();
  if (!rooftopPropertyOwned(apartment)) return toast('PROPERTY NOT OWNED');
  const level = rooftopPropertyLevel(apartment);
  if (level >= 3) return toast('PROPERTY ALREADY MAXED OUT');
  const cost = apartment.upgradeCosts[level];
  if (!Number.isFinite(cost) || state.cash < cost) return toast('NOT ENOUGH CASH · NEED $' + cost.toLocaleString('en-US'));
  addCash(-cost);
  state.rooftopPropertyUpgrades[id] = level + 1;
  toast(apartment.title + ' UPGRADED · LEVEL ' + (level + 1));
  updateHud(); renderRooftopProperty(apartment); saveGame();
}
function collectRooftopPropertyRent(id) {
  const apartment = getRooftopApartment(id);
  if (!apartment) return;
  ensureRooftopPropertyState();
  if (!rooftopPropertyOwned(apartment)) return toast('PROPERTY NOT OWNED');
  const pending = Math.floor(state.rooftopPropertyIncome[id] || 0);
  if (pending < 1) return toast('NO RENT READY TO COLLECT');
  state.rooftopPropertyIncome[id] = Math.max(0, state.rooftopPropertyIncome[id] - pending);
  addCash(pending, true);
  toast('RENT COLLECTED · +' + pending.toLocaleString('en-US'));
  updateHud(); renderRooftopProperty(apartment); saveGame();
}
function enterRooftopProperty(id) {
  const apartment = getRooftopApartment(id);
  if (!apartment || !rooftopPropertyOwned(apartment)) return toast('PROPERTY NOT OWNED');
  closeService();
  openRooftopApartmentDoor(apartment);
}
function exitRooftopProperty(id) {
  const apartment = getRooftopApartment(id);
  if (!apartment || !rooftopPropertyOwned(apartment)) return toast('PROPERTY NOT OWNED');
  player.x = apartment.outsideX; player.z = apartment.outsideZ; player.y = apartment.y; player.vy = 0; player.onRoof = true;
  player.safe = { x: player.x, z: player.z };
  apartment.doorTimer = 0;
  closeService(); updateHud(); saveGame(); toast('BACK ON THE ROOFTOP');
}

function nearestApartmentStorageBox() {
  if (!state.running || state.paused || state.over || state.inPST || state.inPropertyHideout || player.car || player.heli || !player.onRoof || state.serviceOpen) return null;
  for (const apartment of rooftopApartments) {
    if (!rooftopPropertyOwned(apartment) || !isInsideRooftopApartment(apartment, player.x, player.z) || Math.abs(player.y - apartment.y) > 3.1) continue;
    const nearest = (apartment.storageBoxes || []).map(boxPos => ({ apartment, boxPos, d: Math.hypot(player.x - boxPos.x, player.z - boxPos.z) }))
      .sort((a, b) => a.d - b.d)[0];
    if (nearest && nearest.d <= 2.7) return nearest;
  }
  return null;
}
function renderApartmentStorage(apartmentId) {
  const apartment = getRooftopApartment(apartmentId);
  if (!apartment || !rooftopPropertyOwned(apartment)) return;
  ensureRooftopPropertyState();
  const stash = state.rooftopPropertyBoxes[apartmentId];
  $('serviceKicker').textContent = 'PROPERTY STORAGE · ' + apartment.title;
  $('serviceTitle').textContent = 'HOME STORAGE BOXES';
  $('serviceText').textContent = 'Cash and items transferred from PrivateStorage are kept here. Store or retrieve only what you need.';
  const rows = [
    `<div class="storage-deposit"><div class="storage-deposit-info"><strong>DEPOSIT CASH</strong><small>WALLET · $${Math.floor(state.cash).toLocaleString('en-US')}</small></div><input id="apartmentBoxDepositAmount" type="number" inputmode="numeric" step="1" min="1" max="${Math.floor(state.cash)}" autocomplete="off" placeholder="Amount" value="${Math.min(100, Math.floor(state.cash))}"><button class="storage-deposit-button" data-service-action="property-box-deposit">DEPOSIT</button></div>`,
    `<div class="storage-deposit"><div class="storage-deposit-info"><strong>WITHDRAW CASH</strong><small>BOXES · $${Math.floor(stash.cash).toLocaleString('en-US')}</small></div><input id="apartmentBoxWithdrawAmount" type="number" inputmode="numeric" step="1" min="1" max="${Math.floor(stash.cash)}" autocomplete="off" placeholder="Amount" value="${Math.min(100, Math.floor(stash.cash))}"><button class="storage-deposit-button" data-service-action="property-box-withdraw">WITHDRAW</button></div>`
  ];
  const ids = new Set([...Object.keys(bag.items || {}), ...Object.keys(stash.items || {})]);
  [...ids].sort().forEach(itemId => {
    const item = BAG_ITEMS[itemId]; if (!item) return;
    const carried = Math.max(0, Math.floor(bag.items[itemId] || 0));
    const saved = Math.max(0, Math.floor(stash.items[itemId] || 0));
    rows.push(`<button class="service-option" data-service-action="property-box-store-${itemId}" ${carried < 1 ? 'disabled' : ''}><img class="service-item-img" src="${item.image || ''}" alt=""><span class="service-option-name">STORE ${item.name.toUpperCase()} ×${carried}</span><span>STORE</span></button>`);
    rows.push(`<button class="service-option" data-service-action="property-box-take-${itemId}" ${saved < 1 ? 'disabled' : ''}><img class="service-item-img" src="${item.image || ''}" alt=""><span class="service-option-name">TAKE ${item.name.toUpperCase()} ×${saved}</span><span>TAKE</span></button>`);
  });
  rows.push(`<button class="service-option" data-service-action="property-box-close"><span class="service-option-name">BACK TO PROPERTY</span><span>CLOSE</span></button>`);
  $('serviceButtons').innerHTML = rows.join('');
}
function useApartmentStorageAction(action) {
  const id = state.currentApartmentBoxId;
  const apartment = getRooftopApartment(id);
  if (!apartment || !rooftopPropertyOwned(apartment) || !isInsideRooftopApartment(apartment, player.x, player.z)) return toast('PROPERTY STORAGE ACCESS DENIED');
  ensureRooftopPropertyState();
  const stash = state.rooftopPropertyBoxes[id];
  let message = '';
  if (action === 'property-box-deposit') {
    const parsed = parseStorageCashAmount($('apartmentBoxDepositAmount')?.value, state.cash);
    if (parsed.error) return toast(parsed.error.replace('FUNDS', 'CASH'));
    stash.cash += parsed.amount; addCash(-parsed.amount); message = 'APARTMENT BOXES · STORED $' + parsed.amount.toLocaleString('en-US');
  } else if (action === 'property-box-withdraw') {
    const parsed = parseStorageCashAmount($('apartmentBoxWithdrawAmount')?.value, stash.cash);
    if (parsed.error) return toast(parsed.error.replace('FUNDS', 'BOX CASH'));
    stash.cash -= parsed.amount; addCash(parsed.amount); message = 'APARTMENT BOXES · WITHDREW $' + parsed.amount.toLocaleString('en-US');
  } else {
    const match = action.match(/^property-box-(store|take)-([a-z0-9_]+)$/);
    if (!match) return;
    const [, mode, itemId] = match, item = BAG_ITEMS[itemId];
    if (!item) return;
    if (mode === 'store') {
      const count = Math.max(0, Math.floor(bag.items[itemId] || 0));
      if (!count || !removeBagItem(itemId, count)) return toast('COULD NOT STORE ITEM');
      stash.items[itemId] = Math.max(0, Math.floor(stash.items[itemId] || 0)) + count;
      message = 'STORED ' + item.name.toUpperCase() + ' ×' + count;
    } else {
      const count = Math.max(0, Math.floor(stash.items[itemId] || 0));
      if (!count || !addBagItem(itemId, count)) return toast('BAG FULL · MAKE ROOM FIRST');
      delete stash.items[itemId]; message = 'RETRIEVED ' + item.name.toUpperCase() + ' ×' + count;
    }
  }
  renderApartmentStorage(id); renderBag(); renderHotbar(); updateHud(); saveGame(); toast(message);
}
function openApartmentStorage(apartmentId) {
  const apartment = getRooftopApartment(apartmentId);
  if (!apartment || !rooftopPropertyOwned(apartment) || !isInsideRooftopApartment(apartment, player.x, player.z)) return toast('STORAGE BOXES ARE INSIDE YOUR OWNED APARTMENT');
  state.currentApartmentBoxId = apartmentId;
  openService('apartmentStorage', { id: apartmentId, title: apartment.title });
}

function nearestRooftopApartmentDoor() {
  if (!state.running || state.paused || state.over || state.inPST || state.facility || state.jail || player.car || player.heli || !player.onRoof) return null;
  const inside = rooftopApartments.find(apartment => rooftopPropertyOwned(apartment) &&
    isInsideRooftopApartment(apartment, player.x, player.z) && Math.abs(player.y - apartment.y) <= 3.1);
  if (inside) return { apartment: inside, d: 0, inside: true };
  return rooftopApartments.map(apartment => ({
    apartment, inside: false,
    d: Math.hypot(player.x - apartment.x, player.z - apartment.doorZ)
  })).filter(entry => Math.abs(player.y - entry.apartment.y) <= 2.5 && entry.d <= 4.8)
    .sort((a, b) => a.d - b.d)[0] || null;
}
function openRooftopApartmentDoor(apartment) {
  if (!apartment || !player.onRoof || Math.abs(player.y - apartment.y) > 2.5) return;
  const inside = rooftopPropertyOwned(apartment) && isInsideRooftopApartment(apartment, player.x, player.z) && Math.abs(player.y - apartment.y) < 3.1;
  if (inside || !rooftopPropertyOwned(apartment)) {
    discoverRooftopApartment(apartment);
    state.currentRooftopApartmentId = apartment.id;
    openService('rooftopProperty', apartment);
    return;
  }
  apartment.doorTimer = 8;
  audio.tone(620, 0.12, 0.045, 'sine');
  toast('ACCESS GRANTED · ' + apartment.title);
}
function updateRooftopApartmentWorld(dt) {
  for (const entry of rooftopFurnitureObjects) {
    if (entry.itemId !== 'shower_unit') continue;
    const data = furnitureDeviceState(entry.apartment.id, entry.uid);
    if (data && data.showerUntil > 0 && state.time >= data.showerUntil) { data.showerUntil = 0; applyFurnitureDeviceVisual(entry); saveGame(); }
  }
  for (const apartment of rooftopApartments) {
    apartment.root.visible = Math.hypot(apartment.x - player.x, apartment.z - player.z) < 190;
    const atDoor = Math.hypot(player.x - apartment.x, player.z - apartment.doorZ) < 1.65 && Math.abs(player.y - apartment.y) < 2.5;
    const balconyDoorZ = apartment.z - apartment.face * (apartment.depth / 2 - 0.55);
    const atBalconyDoor = Math.hypot(player.x - apartment.x, player.z - balconyDoorZ) < 1.55 && Math.abs(player.y - apartment.y) < 2.5;
    apartment.doorTimer = Math.max(0, apartment.doorTimer - dt);
    const owned = rooftopPropertyOwned(apartment);
    const wanted = owned && (apartment.doorTimer > 0 || atDoor || atBalconyDoor) ? 1 : 0;
    apartment.doorOpen += (wanted - apartment.doorOpen) * Math.min(1, dt * 6);
    if (Math.abs(wanted - apartment.doorOpen) < 0.002) apartment.doorOpen = wanted;
    const slide = apartment.doorOpen * (apartment.doorWidth / 2 + 0.08);
    apartment.panels[0].position.x = -apartment.doorWidth / 4 - slide;
    apartment.panels[1].position.x = apartment.doorWidth / 4 + slide;
    apartment.balconyDoorPanels[0].position.x = -1.6 / 2 - slide;
    apartment.balconyDoorPanels[1].position.x = 1.6 / 2 + slide;
    apartment.doorCollider.off = apartment.doorOpen > 0.78;
    if (apartment.balconyDoorCollider) apartment.balconyDoorCollider.off = apartment.doorOpen > 0.78;

    const inside = isInsideRooftopApartment(apartment, player.x, player.z) && Math.abs(player.y - apartment.y) < 3.1;
    if (inside && !owned) {
      // A stale/teleported player cannot enter an unowned home through its walls.
      player.x = apartment.outsideX; player.z = apartment.outsideZ; player.y = apartment.y; player.vy = 0; player.onRoof = true;
      player.safe = { x: player.x, z: player.z };
      toast('PROPERTY LOCKED · PURCHASE ' + apartment.title + ' AT THE ENTRANCE');
    }
  }
}

function ensureRooftopFurnitureState() {
  const allowed = new Set(ROOFTOP_FURNITURE_CATALOG.map(item => item.id));
  if (!state.rooftopFurnitureInventory || typeof state.rooftopFurnitureInventory !== 'object' || Array.isArray(state.rooftopFurnitureInventory)) state.rooftopFurnitureInventory = {};
  if (!state.rooftopFurnitureLayouts || typeof state.rooftopFurnitureLayouts !== 'object' || Array.isArray(state.rooftopFurnitureLayouts)) state.rooftopFurnitureLayouts = {};
  for (const apartment of ROOFTOP_APARTMENT_DEFS) {
    const inventory = state.rooftopFurnitureInventory[apartment.id];
    const cleanInventory = {};
    if (inventory && typeof inventory === 'object' && !Array.isArray(inventory)) {
      for (const [id, count] of Object.entries(inventory)) {
        const qty = Math.floor(Number(count));
        if (allowed.has(id) && Number.isSafeInteger(qty) && qty > 0) cleanInventory[id] = Math.min(99, qty);
      }
    }
    state.rooftopFurnitureInventory[apartment.id] = cleanInventory;
    const layout = Array.isArray(state.rooftopFurnitureLayouts[apartment.id]) ? state.rooftopFurnitureLayouts[apartment.id] : [];
    const cleanLayout = [];
    const seen = new Set();
    for (let index = 0; index < layout.length && cleanLayout.length < 60; index++) {
      const entry = layout[index];
      if (!entry || !allowed.has(entry.itemId)) continue;
      const x = Number(entry.x), z = Number(entry.z), rotation = Number(entry.rotation);
      if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(rotation)) continue;
      const uid = typeof entry.uid === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(entry.uid) ? entry.uid : apartment.id + '_f_' + index;
      if (seen.has(uid)) continue;
      seen.add(uid);
      const item = ROOFTOP_FURNITURE_CATALOG.find(def => def.id === entry.itemId);
      const bounds = furnitureFootprint(item, rotation);
      if (Math.abs(x) > apartmentWidthForFurniture() || Math.abs(z) > apartmentDepthForFurniture()) continue;
      if (x - bounds.width / 2 < -3.72 || x + bounds.width / 2 > 3.72 || z - bounds.depth / 2 < -2.72 || z + bounds.depth / 2 > 2.72) continue;
      cleanLayout.push({ uid, itemId: entry.itemId, x: Math.round(x * 2) / 2, z: Math.round(z * 2) / 2, rotation: ((Math.round(rotation / (Math.PI / 2)) % 4) + 4) % 4 * (Math.PI / 2) });
    }
    state.rooftopFurnitureLayouts[apartment.id] = cleanLayout;
  }
  return true;
}
function apartmentWidthForFurniture() { return 3.72; }
function apartmentDepthForFurniture() { return 2.72; }
function furnitureFootprint(item, rotation) {
  if (!item) return { width: 1, depth: 1 };
  const quarterTurn = Math.abs(Math.round(rotation / (Math.PI / 2))) % 2 === 1;
  return quarterTurn ? { width: item.depth, depth: item.width } : { width: item.width, depth: item.depth };
}
function furniturePositionIsValid(apartment, itemId, x, z, rotation, ignoreUid = null) {
  if (!apartment || !ROOFTOP_FURNITURE_CATALOG.some(item => item.id === itemId) || !Number.isFinite(x) || !Number.isFinite(z)) return false;
  const item = ROOFTOP_FURNITURE_CATALOG.find(entry => entry.id === itemId);
  const footprint = furnitureFootprint(item, rotation);
  const minX = -apartment.width / 2 + 0.62, maxX = apartment.width / 2 - 0.62;
  const minZ = -apartment.depth / 2 + 0.62, maxZ = apartment.depth / 2 - 0.62;
  if (x - footprint.width / 2 < minX || x + footprint.width / 2 > maxX || z - footprint.depth / 2 < minZ || z + footprint.depth / 2 > maxZ) return false;
  const layout = (state.rooftopFurnitureLayouts && state.rooftopFurnitureLayouts[apartment.id]) || [];
  for (const existing of layout) {
    if (ignoreUid && existing.uid === ignoreUid) continue;
    const other = ROOFTOP_FURNITURE_CATALOG.find(entry => entry.id === existing.itemId);
    if (!other) continue;
    const otherFootprint = furnitureFootprint(other, existing.rotation || 0);
    const gapX = (footprint.width + otherFootprint.width) / 2 + 0.12;
    const gapZ = (footprint.depth + otherFootprint.depth) / 2 + 0.12;
    if (Math.abs(x - existing.x) < gapX && Math.abs(z - existing.z) < gapZ) return false;
  }
  return true;
}
function furnitureMaterial(color, preview, materialCache) {
  if (!preview) return lit(color);
  if (!materialCache.has(color)) materialCache.set(color, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.48, depthWrite: false }));
  return materialCache.get(color);
}
function createRooftopFurnitureModel(itemId, preview = false) {
  const root = new THREE.Group();
  const materials = new Map();
  const part = (w, h, d, color, x, y, z) => {
    const mesh = new THREE.Mesh(boxGeo, furnitureMaterial(color, preview, materials));
    mesh.scale.set(w, h, d); mesh.position.set(x, y, z);
    if (!preview) { mesh.castShadow = h > 0.35; mesh.receiveShadow = true; }
    root.add(mesh); return mesh;
  };
  const item = ROOFTOP_FURNITURE_CATALOG.find(entry => entry.id === itemId);
  if (!item) return null;
  root.userData.deviceVisuals = {};
  root.userData.deviceMaterials = [];
  const devicePanel = (w, h, d, x, y, z, offColor) => {
    const mesh = part(w, h, d, offColor, x, y, z);
    if (!preview) {
      const material = new THREE.MeshStandardMaterial({ color: offColor, emissive: offColor, emissiveIntensity: 0.18, roughness: 0.24, metalness: 0.08 });
      mesh.material = material; root.userData.deviceMaterials.push(material);
    }
    return mesh;
  };
  const deviceLight = (color, intensity, distance, x, y, z) => {
    if (preview) return null;
    const light = new THREE.PointLight(color, 0, distance, 2); light.position.set(x, y, z); root.add(light);
    root.userData.deviceMaterials.push(light); return light;
  };
  const wood = item.color, trim = 0x25e6ff, soft = 0xb3c9e8, dark = 0x111a2e;
  if (itemId === 'modern_sofa') {
    part(2.15, 0.42, 0.82, wood, 0, 0.25, 0); part(2.15, 0.68, 0.22, wood, 0, 0.78, -0.3);
    part(0.2, 0.68, 0.82, wood, -0.98, 0.55, 0); part(0.2, 0.68, 0.82, wood, 0.98, 0.55, 0);
    part(0.91, 0.16, 0.62, soft, -0.49, 0.53, 0.04); part(0.91, 0.16, 0.62, soft, 0.49, 0.53, 0.04);
    part(1.7, 0.07, 0.08, trim, 0, 0.1, 0.42);
  } else if (itemId === 'queen_bed') {
    part(2.05, 0.34, 2.25, wood, 0, 0.25, 0); part(1.98, 0.22, 2.12, soft, 0, 0.53, 0.02);
    part(2.1, 1.05, 0.16, wood, 0, 0.75, -1.08); part(0.78, 0.2, 0.5, 0xd7e3f2, -0.52, 0.72, -0.7); part(0.78, 0.2, 0.5, 0xd7e3f2, 0.52, 0.72, -0.7);
    part(1.8, 0.055, 0.07, trim, 0, 0.65, 1.08);
  } else if (itemId === 'dining_table' || itemId === 'work_desk') {
    const topW = itemId === 'work_desk' ? 1.75 : 1.75, topD = itemId === 'work_desk' ? 0.82 : 1.25;
    part(topW, 0.13, topD, wood, 0, 0.82, 0);
    [-1, 1].forEach(sx => [-1, 1].forEach(sz => part(0.12, 0.78, 0.12, dark, sx * (topW / 2 - 0.12), 0.39, sz * (topD / 2 - 0.12))));
    if (itemId === 'work_desk') { part(1.0, 0.56, 0.08, dark, 0, 1.18, -0.25); const screen = devicePanel(0.86, 0.42, 0.035, 0, 1.19, -0.2, 0x071626); root.userData.deviceVisuals.computerScreen = screen; root.userData.deviceVisuals.computerLight = deviceLight(0x25e6ff, 0, 3.2, 0, 1.3, 0.2); part(0.65, 0.035, 0.28, soft, 0, 0.91, 0.16); }
  } else if (itemId === 'dining_chair') {
    part(0.68, 0.13, 0.68, wood, 0, 0.52, 0); part(0.68, 0.72, 0.13, wood, 0, 0.91, -0.27);
    [-1, 1].forEach(sx => [-1, 1].forEach(sz => part(0.09, 0.5, 0.09, dark, sx * 0.25, 0.25, sz * 0.25)));
  } else if (itemId === 'floor_lamp') {
    part(0.43, 0.1, 0.43, dark, 0, 0.05, 0); part(0.09, 1.35, 0.09, soft, 0, 0.75, 0);
    part(0.42, 0.38, 0.42, trim, 0, 1.62, 0); root.userData.deviceVisuals.lampShade = devicePanel(0.36, 0.31, 0.36, 0, 1.62, 0, 0x26364b); root.userData.deviceVisuals.lampLight = deviceLight(0xffd69a, 0, 5, 0, 1.72, 0.1);
  } else if (itemId === 'wall_tv') {
    part(1.92, 0.45, 0.58, wood, 0, 0.24, 0); part(1.86, 0.06, 0.54, soft, 0, 0.5, 0);
    part(1.72, 0.88, 0.12, dark, 0, 1.05, -0.14); root.userData.deviceVisuals.tvScreen = devicePanel(1.58, 0.72, 0.035, 0, 1.06, -0.065, 0x07111f); root.userData.deviceVisuals.tvLight = deviceLight(0x25e6ff, 0, 5, 0, 1.2, 0.42);
  } else if (itemId === 'kitchen_unit') {
    // Counter, sink, stove, cupboards and a slim refrigerator. The stove indicators are live device visuals.
    part(2.72, 0.82, 0.82, wood, 0, 0.43, 0); part(2.82, 0.12, 0.9, 0x9aabc0, 0, 0.9, 0);
    part(0.9, 1.02, 0.84, 0x26344b, -0.86, 1.43, -0.01); part(0.76, 0.08, 0.72, 0x101a2d, -0.86, 1.98, 0);
    part(0.7, 0.035, 0.5, 0x8097ad, 0.72, 0.99, -0.08);
    const hobA = devicePanel(0.32, 0.045, 0.32, 0.24, 0.99, 0.16, 0x18263a);
    const hobB = devicePanel(0.32, 0.045, 0.32, 0.64, 0.99, 0.16, 0x18263a);
    root.userData.deviceVisuals.kitchenHobs = [hobA, hobB];
    root.userData.deviceVisuals.kitchenLight = deviceLight(0xff9d42, 0, 3.5, 0.45, 1.13, 0.22);
    part(2.52, 0.55, 0.5, 0x263650, 0, 1.66, -0.34);
    part(0.72, 0.42, 0.035, 0x9aabc0, -0.62, 1.66, -0.07);
    part(0.72, 0.42, 0.035, 0x9aabc0, 0.62, 1.66, -0.07);
  } else if (itemId === 'shower_unit') {
    // Three frosted-glass panels, a dark shower tray and a visible water stream while running.
    part(1.5, 0.12, 1.4, 0x26354d, 0, 0.07, 0);
    part(0.055, 2.18, 1.35, 0x78a9c1, -0.72, 1.18, 0);
    part(1.45, 2.18, 0.055, 0x78a9c1, 0, 1.18, -0.68);
    part(0.055, 2.18, 1.35, 0x78a9c1, 0.72, 1.18, 0);
    part(0.15, 0.12, 0.15, 0xb9e8f7, 0.42, 2.16, -0.42);
    if (!preview) {
      const waterGeo = new THREE.CylinderGeometry(0.045, 0.13, 1.25, 8, 1, true);
      const waterMat = new THREE.MeshBasicMaterial({ color: 0x63dfff, transparent: true, opacity: 0.48, side: THREE.DoubleSide, depthWrite: false });
      const water = new THREE.Mesh(waterGeo, waterMat); water.position.set(0.42, 1.43, -0.42); water.visible = false; root.add(water);
      root.userData.deviceVisuals.showerWater = water; root.userData.deviceMaterials.push(waterMat);
    }
  } else if (itemId === 'bookcase') {
    part(1.22, 1.82, 0.13, wood, 0, 0.91, -0.17);
    [-0.48, 0.02, 0.52].forEach(y => part(1.2, 0.08, 0.48, soft, 0, y + 0.91, 0));
    for (let row = 0; row < 3; row++) for (let col = 0; col < 5; col++) part(0.12, 0.32, 0.26, [0xff4f9a, 0x25e6ff, 0xffc83d, 0x7d70ff, 0x55d79a][(row + col) % 5], -0.48 + col * 0.23, 0.23 + row * 0.5, 0.02);
  } else if (itemId === 'indoor_plant') {
    part(0.58, 0.46, 0.58, 0x8c5c46, 0, 0.23, 0);
    [-0.2, 0, 0.2].forEach((x, i) => { part(0.12, 0.75 + i * 0.13, 0.12, 0x397d59, x, 0.78, 0); part(0.42, 0.27, 0.42, 0x43a66a, x * 1.4, 1.17 + i * 0.1, 0.06); });
  } else if (itemId === 'neon_rug') {
    part(2.16, 0.06, 1.56, 0x303454, 0, 0.035, 0); part(2.2, 0.035, 0.06, trim, 0, 0.075, -0.75); part(2.2, 0.035, 0.06, 0xb06bff, 0, 0.075, 0.75);
  } else if (itemId === 'arcade_cabinet') {
    part(0.88, 1.68, 0.72, wood, 0, 0.84, 0); part(0.72, 0.68, 0.07, dark, 0, 1.35, 0.38);
    part(0.62, 0.52, 0.035, trim, 0, 1.36, 0.425); part(0.46, 0.08, 0.14, soft, 0, 0.72, 0.42);
    part(0.1, 0.18, 0.1, 0xff4f9a, -0.2, 0.85, 0.46); part(0.1, 0.18, 0.1, 0xffc83d, 0.2, 0.85, 0.46);
  } else if (itemId === 'wardrobe') {
    part(1.4, 2.0, 0.66, wood, 0, 1.0, 0); part(0.66, 1.9, 0.055, soft, -0.35, 1.0, 0.36); part(0.66, 1.9, 0.055, soft, 0.35, 1.0, 0.36);
    part(0.035, 0.23, 0.045, trim, -0.06, 1.0, 0.41); part(0.035, 0.23, 0.045, trim, 0.06, 1.0, 0.41);
  }
  root.userData.furnitureItemId = itemId;
  root.userData.previewMaterials = preview ? [...materials.values()] : [];
  return root;
}
function ensureRooftopFurnitureDeviceState() {
  if (!state.rooftopFurnitureDeviceState || typeof state.rooftopFurnitureDeviceState !== 'object' || Array.isArray(state.rooftopFurnitureDeviceState)) state.rooftopFurnitureDeviceState = {};
  const deviceIds = new Set(['wall_tv', 'work_desk', 'kitchen_unit', 'shower_unit', 'floor_lamp']);
  for (const apartment of ROOFTOP_APARTMENT_DEFS) {
    const layouts = Array.isArray(state.rooftopFurnitureLayouts[apartment.id]) ? state.rooftopFurnitureLayouts[apartment.id] : [];
    const old = state.rooftopFurnitureDeviceState[apartment.id] && typeof state.rooftopFurnitureDeviceState[apartment.id] === 'object' ? state.rooftopFurnitureDeviceState[apartment.id] : {};
    const clean = {};
    layouts.forEach(entry => {
      if (!entry || !deviceIds.has(entry.itemId) || typeof entry.uid !== 'string') return;
      const saved = old[entry.uid] && typeof old[entry.uid] === 'object' ? old[entry.uid] : {};
      if (entry.itemId === 'wall_tv') clean[entry.uid] = { on: !!saved.on, channel: ((Math.floor(Number(saved.channel) || 0) % 4) + 4) % 4 };
      else if (entry.itemId === 'work_desk') clean[entry.uid] = { on: !!saved.on };
      else if (entry.itemId === 'kitchen_unit') clean[entry.uid] = { stoveOn: !!saved.stoveOn };
      else if (entry.itemId === 'shower_unit') clean[entry.uid] = { showerUntil: Math.max(0, Number(saved.showerUntil) || 0) };
      else if (entry.itemId === 'floor_lamp') clean[entry.uid] = { on: saved.on !== false };
    });
    state.rooftopFurnitureDeviceState[apartment.id] = clean;
  }
}
function furnitureDeviceState(apartmentId, uid) {
  ensureRooftopFurnitureDeviceState();
  return state.rooftopFurnitureDeviceState[apartmentId][uid] || null;
}
function applyFurnitureDeviceVisual(entry) {
  if (!entry || !entry.root || !entry.uid) return;
  const visual = entry.root.userData.deviceVisuals || {};
  const data = furnitureDeviceState(entry.apartment.id, entry.uid) || {};
  if (entry.itemId === 'wall_tv') {
    const channels = [0x27baff, 0xff4f9a, 0xffc15c, 0x9a78ff];
    if (visual.tvScreen && visual.tvScreen.material && visual.tvScreen.material.color) { const color = data.on ? channels[data.channel || 0] : 0x07111f; visual.tvScreen.material.color.setHex(color); if (visual.tvScreen.material.emissive) visual.tvScreen.material.emissive.setHex(data.on ? color : 0x000000); visual.tvScreen.material.emissiveIntensity = data.on ? 0.85 : 0.08; }
    if (visual.tvLight) visual.tvLight.intensity = data.on ? 0.75 : 0;
  } else if (entry.itemId === 'work_desk') {
    if (visual.computerScreen && visual.computerScreen.material && visual.computerScreen.material.color) { const color = data.on ? 0x27d7ff : 0x071626; visual.computerScreen.material.color.setHex(color); if (visual.computerScreen.material.emissive) visual.computerScreen.material.emissive.setHex(data.on ? color : 0x000000); visual.computerScreen.material.emissiveIntensity = data.on ? 0.9 : 0.08; }
    if (visual.computerLight) visual.computerLight.intensity = data.on ? 0.45 : 0;
  } else if (entry.itemId === 'kitchen_unit') {
    (visual.kitchenHobs || []).forEach(mesh => { if (mesh.material && mesh.material.color) { mesh.material.color.setHex(data.stoveOn ? 0xff7c35 : 0x18263a); if (mesh.material.emissive) mesh.material.emissive.setHex(data.stoveOn ? 0xff4b12 : 0x000000); mesh.material.emissiveIntensity = data.stoveOn ? 0.8 : 0; } });
    if (visual.kitchenLight) visual.kitchenLight.intensity = data.stoveOn ? 0.55 : 0;
  } else if (entry.itemId === 'shower_unit') {
    if (visual.showerWater) visual.showerWater.visible = Number(data.showerUntil) > state.time;
  } else if (entry.itemId === 'floor_lamp') {
    if (visual.lampShade && visual.lampShade.material && visual.lampShade.material.color) { visual.lampShade.material.color.setHex(data.on ? 0xffd69a : 0x26364b); if (visual.lampShade.material.emissive) visual.lampShade.material.emissive.setHex(data.on ? 0xffc16a : 0x000000); visual.lampShade.material.emissiveIntensity = data.on ? 0.7 : 0; }
    if (visual.lampLight) visual.lampLight.intensity = data.on ? 1.15 : 0;
  }
}
function refreshRooftopFurnitureWorld() {
  ensureRooftopFurnitureState();
  ensureRooftopFurnitureDeviceState();
  for (const entry of rooftopFurnitureObjects) if (entry.apartment && entry.root) entry.apartment.root.remove(entry.root);
  rooftopFurnitureObjects.length = 0;
  for (const apartment of rooftopApartments) {
    if (!rooftopPropertyOwned(apartment)) continue;
    for (const saved of state.rooftopFurnitureLayouts[apartment.id] || []) {
      const root = createRooftopFurnitureModel(saved.itemId, false);
      if (!root) continue;
      root.position.set(saved.x, 0.045, saved.z); root.rotation.y = saved.rotation || 0;
      root.userData.furnitureUid = saved.uid;
      apartment.root.add(root);
      const object = { apartment, itemId: saved.itemId, uid: saved.uid, root };
      rooftopFurnitureObjects.push(object);
      applyFurnitureDeviceVisual(object);
    }
  }
}
function renderFurnitureCatalogue(apartmentId) {
  const apartment = getRooftopApartment(apartmentId);
  if (!apartment || !rooftopPropertyOwned(apartment) || !isInsideRooftopApartment(apartment, player.x, player.z)) return toast('FURNITURE SHOP IS ONLY AVAILABLE INSIDE YOUR APARTMENT');
  ensureRooftopFurnitureState();
  state.currentFurnitureApartmentId = apartmentId;
  $('serviceKicker').textContent = 'HOME DESIGN STUDIO · ' + apartment.title;
  $('serviceTitle').textContent = 'FURNITURE SHOP';
  $('serviceText').textContent = 'Buy furniture for this home, then aim at the floor and click to place it. In edit mode, press F while looking at a placed item to move it, and R to rotate it. Layouts are saved with your game.';
  $('serviceButtons').innerHTML = ROOFTOP_FURNITURE_CATALOG.map(item => {
    const count = state.rooftopFurnitureInventory[apartmentId][item.id] || 0;
    return `<div class="furniture-shop-row"><div class="furniture-shop-icon">${item.icon}</div><div class="furniture-shop-copy"><b>${item.name}</b><small>${item.description}</small><small>OWNED IN THIS HOME · ${count}</small></div><div class="furniture-shop-actions"><button class="furniture-buy" data-service-action="furniture-buy-${item.id}" ${state.cash < item.price ? 'disabled' : ''}>BUY $${item.price.toLocaleString('en-US')}</button><button class="furniture-place-owned" data-service-action="furniture-place-${item.id}" ${count < 1 ? 'disabled' : ''}>PLACE ${count > 0 ? '×' + count : ''}</button></div></div>`;
  }).join('') + `<button class="service-option" data-service-action="furniture-finish-shop"><span class="service-option-name">BACK TO APARTMENT</span><span>CLOSE</span></button>`;
}
function currentFurnitureApartment() {
  const id = state.furnitureEditApartmentId || state.currentFurnitureApartmentId || state.currentRooftopApartmentId;
  const apartment = getRooftopApartment(id);
  return apartment && rooftopPropertyOwned(apartment) && isInsideRooftopApartment(apartment, player.x, player.z) && Math.abs(player.y - apartment.y) < 3.1 ? apartment : null;
}
function removeFurniturePreview() {
  if (!state.furniturePreview) return;
  const preview = state.furniturePreview;
  if (preview.apartment && preview.root) preview.apartment.root.remove(preview.root);
  (preview.root && preview.root.userData.previewMaterials || []).forEach(material => material.dispose());
  state.furniturePreview = null;
}
function updateFurnitureEditorPanel() {
  if (!state.furnitureEditMode) return;
  const apartment = currentFurnitureApartment();
  const id = state.furniturePlacingId;
  const item = ROOFTOP_FURNITURE_CATALOG.find(entry => entry.id === id);
  const count = apartment && id ? (state.rooftopFurnitureInventory[apartment.id][id] || 0) : 0;
  $('furnitureEditorItem').textContent = item ? item.name + ' · ' + count + ' OWNED' : 'NO ITEM SELECTED';
  $('furnitureEditorHint').textContent = item ? (state.furniturePlacementValid ? 'AIM AT THE FLOOR · CLICK TO PLACE · R ROTATES · F PICKS UP' : 'INVALID SPOT · MOVE THE AIM TO A CLEAR FLOOR AREA') : 'BUY OR SELECT AN ITEM IN THE FURNITURE SHOP, OR AIM AT A PLACED ITEM AND PRESS F';
  $('furnitureRotateBtn').disabled = !item;
  $('furniturePickBtn').disabled = !apartment;
}
function startFurnitureEditing(apartmentId, itemId, rotation = 0) {
  const apartment = getRooftopApartment(apartmentId);
  if (!apartment || !rooftopPropertyOwned(apartment) || !isInsideRooftopApartment(apartment, player.x, player.z)) return toast('ENTER YOUR OWNED APARTMENT FIRST');
  ensureRooftopFurnitureState();
  if (!itemId || !(state.rooftopFurnitureInventory[apartmentId][itemId] > 0)) return toast('YOU DO NOT OWN THAT FURNITURE');
  removeFurniturePreview();
  state.furnitureEditMode = true;
  state.furnitureEditApartmentId = apartmentId;
  state.furniturePlacingId = itemId;
  state.furnitureRotation = Number.isFinite(rotation) ? rotation : 0;
  state.furniturePlacementValid = false;
  const root = createRooftopFurnitureModel(itemId, true);
  root.position.set(player.x - apartment.x, 0.045, player.z - apartment.z);
  root.rotation.y = state.furnitureRotation;
  apartment.root.add(root);
  state.furniturePreview = { apartment, root };
  $('furnitureEditor').classList.remove('hidden');
  updateFurniturePreview(); updateFurnitureEditorPanel();
  lockMouse();
  toast('FURNITURE EDITOR · CLICK TO PLACE · F TO MOVE · R TO ROTATE');
}
function purchaseFurnitureAndPlace(itemId) {
  const apartmentId = state.currentFurnitureApartmentId;
  const apartment = getRooftopApartment(apartmentId);
  const item = ROOFTOP_FURNITURE_CATALOG.find(entry => entry.id === itemId);
  if (!apartment || !item || !rooftopPropertyOwned(apartment) || !isInsideRooftopApartment(apartment, player.x, player.z)) return toast('FURNITURE PURCHASE DENIED');
  ensureRooftopFurnitureState();
  if (state.cash < item.price) return toast('NOT ENOUGH CASH · NEED $' + item.price.toLocaleString('en-US'));
  addCash(-item.price);
  state.rooftopFurnitureInventory[apartmentId][itemId] = (state.rooftopFurnitureInventory[apartmentId][itemId] || 0) + 1;
  closeService(); saveGame();
  startFurnitureEditing(apartmentId, itemId, 0);
  updateHud();
}
function placeOwnedFurniture(itemId) {
  const apartmentId = state.currentFurnitureApartmentId;
  const apartment = getRooftopApartment(apartmentId);
  if (!apartment || !rooftopPropertyOwned(apartment) || !isInsideRooftopApartment(apartment, player.x, player.z)) return toast('ENTER YOUR APARTMENT FIRST');
  ensureRooftopFurnitureState();
  if (!(state.rooftopFurnitureInventory[apartmentId][itemId] > 0)) return toast('NO FURNITURE OF THAT TYPE IN STORAGE');
  closeService(); startFurnitureEditing(apartmentId, itemId, 0);
}
const furnitureRaycaster = new THREE.Raycaster();
const furnitureRayNdc = new THREE.Vector2(0, 0);
function furnitureTargetLocalPosition(apartment) {
  camera.updateMatrixWorld();
  furnitureRaycaster.setFromCamera(furnitureRayNdc, camera);
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(apartment.y + 0.05));
  const world = new THREE.Vector3();
  if (furnitureRaycaster.ray.intersectPlane(plane, world)) {
    const forwardX = player.x - Math.sin(state.yaw) * 2.4;
    const forwardZ = player.z - Math.cos(state.yaw) * 2.4;
    const targetX = world.x - apartment.x, targetZ = world.z - apartment.z;
    if (Math.hypot(world.x - player.x, world.z - player.z) <= 8.5) return { x: Math.round(targetX * 2) / 2, z: Math.round(targetZ * 2) / 2 };
    return { x: Math.round((forwardX - apartment.x) * 2) / 2, z: Math.round((forwardZ - apartment.z) * 2) / 2 };
  }
  return {
    x: Math.round((player.x - apartment.x - Math.sin(state.yaw) * 2.4) * 2) / 2,
    z: Math.round((player.z - apartment.z - Math.cos(state.yaw) * 2.4) * 2) / 2
  };
}
function updateFurniturePreview() {
  if (!state.furnitureEditMode) return;
  const apartment = currentFurnitureApartment();
  if (!apartment) { finishFurnitureEditing(false); return; }
  const preview = state.furniturePreview, itemId = state.furniturePlacingId;
  if (!preview || !itemId) { state.furniturePlacementValid = false; updateFurnitureEditorPanel(); return; }
  const target = furnitureTargetLocalPosition(apartment);
  const item = ROOFTOP_FURNITURE_CATALOG.find(entry => entry.id === itemId);
  state.furniturePlacementValid = furniturePositionIsValid(apartment, itemId, target.x, target.z, state.furnitureRotation || 0);
  preview.root.position.set(target.x, 0.045, target.z);
  preview.root.rotation.y = state.furnitureRotation || 0;
  (preview.root.userData.previewMaterials || []).forEach(material => material.color.setHex(state.furniturePlacementValid ? 0x52f6c1 : 0xff4f75));
  updateFurnitureEditorPanel();
}
function rotateFurniturePreview() {
  if (!state.furnitureEditMode || !state.furniturePlacingId) return;
  state.furnitureRotation = ((Number(state.furnitureRotation) || 0) + Math.PI / 2) % (Math.PI * 2);
  updateFurniturePreview();
}
function nextFurnitureUid(apartmentId) {
  const used = new Set((state.rooftopFurnitureLayouts[apartmentId] || []).map(entry => entry.uid));
  let uid;
  do { uid = 'furn_' + Date.now().toString(36) + '_' + (furnitureUidCounter++).toString(36); } while (used.has(uid));
  return uid;
}
function placeFurniturePreview() {
  if (!state.furnitureEditMode || !state.furniturePlacingId || !state.furniturePreview) return;
  updateFurniturePreview();
  const apartment = currentFurnitureApartment(), itemId = state.furniturePlacingId;
  if (!apartment || !state.furniturePlacementValid) return toast('CANNOT PLACE HERE · CHOOSE A CLEAR FLOOR AREA');
  const inventory = state.rooftopFurnitureInventory[apartment.id];
  if (!(inventory[itemId] > 0)) return toast('NO FURNITURE LEFT TO PLACE');
  const target = state.furniturePreview.root.position;
  inventory[itemId]--;
  if (inventory[itemId] <= 0) delete inventory[itemId];
  const layout = state.rooftopFurnitureLayouts[apartment.id];
  layout.push({ uid: nextFurnitureUid(apartment.id), itemId, x: target.x, z: target.z, rotation: state.furnitureRotation || 0 });
  removeFurniturePreview(); ensureRooftopFurnitureDeviceState(); refreshRooftopFurnitureWorld();
  saveGame(); toast('PLACED ' + ROOFTOP_FURNITURE_CATALOG.find(entry => entry.id === itemId).name);
  if (inventory[itemId] > 0) {
    const root = createRooftopFurnitureModel(itemId, true);
    apartment.root.add(root); state.furniturePreview = { apartment, root };
  } else state.furniturePlacingId = null;
  updateFurniturePreview();
}
function pickUpFurnitureAtCrosshair() {
  if (!state.furnitureEditMode) return;
  const apartment = currentFurnitureApartment();
  if (!apartment) return;
  camera.updateMatrixWorld(); furnitureRaycaster.setFromCamera(furnitureRayNdc, camera);
  const candidates = rooftopFurnitureObjects.filter(entry => entry.apartment.id === apartment.id);
  const hits = furnitureRaycaster.intersectObjects(candidates.map(entry => entry.root), true);
  const hit = hits.find(entry => entry.distance <= 9);
  if (!hit) return toast('AIM AT ONE OF YOUR PLACED ITEMS AND PRESS F');
  let node = hit.object;
  while (node && !node.userData.furnitureUid) node = node.parent;
  if (!node) return;
  const saved = state.rooftopFurnitureLayouts[apartment.id].find(entry => entry.uid === node.userData.furnitureUid);
  if (!saved) return;
  const itemId = saved.itemId, rotation = saved.rotation || 0;
  state.rooftopFurnitureLayouts[apartment.id] = state.rooftopFurnitureLayouts[apartment.id].filter(entry => entry.uid !== saved.uid);
  ensureRooftopFurnitureDeviceState();
  state.rooftopFurnitureInventory[apartment.id][itemId] = (state.rooftopFurnitureInventory[apartment.id][itemId] || 0) + 1;
  refreshRooftopFurnitureWorld();
  startFurnitureEditing(apartment.id, itemId, rotation);
  saveGame(); toast('PICKED UP ' + ROOFTOP_FURNITURE_CATALOG.find(entry => entry.id === itemId).name);
}
function finishFurnitureEditing(shouldSave = true) {
  if (!state.furnitureEditMode) return;
  const apartmentId = state.furnitureEditApartmentId;
  removeFurniturePreview();
  state.furnitureEditMode = false; state.furnitureEditApartmentId = null;
  state.furniturePlacingId = null; state.furniturePlacementValid = false;
  $('furnitureEditor').classList.add('hidden');
  if (shouldSave) { saveGame(); toast('APARTMENT LAYOUT SAVED'); }
  if (state.running && !state.paused && document.pointerLockElement !== renderer.domElement) lockMouse();
}

function makeCityEventMarker() {
  const root = new THREE.Group();
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 1.2, 12, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0x25e6ff, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
  beam.position.y = 6; root.add(beam);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.12, 10, 32), glow(0x25e6ff));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.25; root.add(ring);
  const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.48, 0), glow(0xffc83d)); cap.position.y = 2.1; root.add(cap);
  scene.add(root); preWorld.add(root); root.visible = false;
  return root;
}
function buildCityLifeWorld() {
  CITY_NPC_DEFS.forEach(makeCityNPC);
  CITY_SECRET_DEFS.forEach(makeCitySecret);
  ROOFTOP_SECRET_DEFS.forEach(makeRooftopSecret);
  ROOFTOP_APARTMENT_DEFS.forEach(makeRooftopApartment);
  cityEventMarker = makeCityEventMarker();
}
function nearestCitySecret() {
  if (state.inPST || state.facility || state.jail) return null;
  return citySecretObjects.filter(o => !state.citySecretsFound.includes(o.id) && Math.hypot(o.x - player.x, o.z - player.z) < 4.2)
    .sort((a, b) => Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z))[0] || null;
}
function nearestRooftopSecret() {
  if (state.inPST || state.facility || state.jail || !player.onRoof) return null;
  return rooftopSecretObjects.filter(o => !state.rooftopSecretsFound.includes(o.id) &&
    Math.abs(player.y - o.y) <= 2.5 && Math.hypot(o.x - player.x, o.z - player.z) < 4.8)
    .sort((a, b) => Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z))[0] || null;
}
function claimRooftopSecret(secret) {
  if (!secret || state.rooftopSecretsFound.includes(secret.id) || !player.onRoof || Math.abs(player.y - secret.y) > 2.5 || Math.hypot(secret.x - player.x, secret.z - player.z) > 4.8) return;
  state.rooftopSecretsFound.push(secret.id);
  secret.root.visible = false;
  addCash(secret.cash, true); awardXP(secret.xp);
  toast('ROOFTOP LOCATION DISCOVERED · ' + secret.title + ' · +$' + secret.cash.toLocaleString('en-US') + ' · +' + secret.xp + ' XP');
  if (state.rooftopSecretsFound.length >= ROOFTOP_SECRET_DEFS.length) claimMilestone('rooftop_explorer');
  updateCareerHud(); saveGame();
}
function openCityBusiness(npc) {
  state.cityBusinessId = npc.businessId;
  const business = CITY_BUSINESSES[npc.businessId];
  $('serviceKicker').textContent = 'KAIRO ATOLL · STREET BUSINESS';
  $('serviceTitle').textContent = business.title;
  $('serviceText').textContent = business.text;
  renderCityBusiness();
}
function renderCityBusiness() {
  const business = CITY_BUSINESSES[state.cityBusinessId];
  if (!business) return;
  $('serviceButtons').innerHTML = `<button class="service-option" data-service-action="city-talk"><span class="service-option-name">TALK TO ${cityNpcs.find(n => n.cityId === state.cityNpcId)?.name || 'THE OWNER'}</span><span>CHAT</span></button>` + business.stock.map(item => {
    const unavailable = state.cash < item.cost || (item.effect.startsWith('health') && player.hp >= 100) || (item.effect.startsWith('armor') && player.armor >= 100);
    return `<button class="service-option" data-service-action="city-buy-${item.id}" ${unavailable ? 'disabled' : ''}><span class="service-option-name">${item.name}</span><span>$${item.cost.toLocaleString('en-US')}</span></button>`;
  }).join('');
}
function openCityEvents(npc) {
  state.cityEventFilter = npc.eventFilter || Object.keys(CITY_EVENTS);
  $('serviceKicker').textContent = 'KAIRO ATOLL · COMMUNITY ACTIVITIES';
  $('serviceTitle').textContent = 'CITY EVENTS';
  $('serviceText').textContent = 'Join a local event. Reach each glowing checkpoint before the timer runs out to earn cash and career XP.';
  renderCityEvents();
}
function renderCityEvents() {
  const ids = Array.isArray(state.cityEventFilter) ? state.cityEventFilter : Object.keys(CITY_EVENTS);
  const currentNpc = cityNpcs.find(n => n.cityId === state.cityNpcId);
  $('serviceButtons').innerHTML = `<button class="service-option" data-service-action="city-talk"><span class="service-option-name">TALK TO ${currentNpc ? currentNpc.name : 'THE DISPATCHER'}</span><span>CHAT</span></button>` + (currentNpc && currentNpc.cityId === 'dispatcher' ? `<button class="service-option" data-service-action="city-job-board"><span class="service-option-name">STREET JOB BOARD · ACCEPT A JOB</span><span>MISSIONS</span></button>` : '') + ids.filter(id => CITY_EVENTS[id]).map(id => {
    const event = CITY_EVENTS[id];
    return `<button class="service-option" data-service-action="city-event-${id}" ${state.cityEvent || state.mission || state.wanted ? 'disabled' : ''}><span class="service-option-name">${event.title}<small style="display:block;color:#9eb4d2;font-weight:600;margin-top:3px">${event.desc}</small></span><span>+$${event.reward.toLocaleString('en-US')}<small style="display:block;color:#7ff3ff;text-align:right">${event.time}s</small></span></button>`;
  }).join('');
}
function openCityTransit() {
  $('serviceKicker').textContent = 'KAIRO ATOLL · PUBLIC TRANSPORT';
  $('serviceTitle').textContent = 'TRANSIT MAP';
  $('serviceText').textContent = 'Travel between the island stops for $75. Transit is unavailable during an active job, city event or police pursuit.';
  $('serviceButtons').innerHTML = `<button class="service-option" data-service-action="city-talk"><span class="service-option-name">ASK ABOUT THE ISLAND</span><span>CHAT</span></button>` + CITY_TRANSIT_STOPS.map(stop => {
    const here = Math.hypot(player.x - stop.x, player.z - stop.z) < 18;
    return `<button class="service-option" data-service-action="city-transit-${stop.id}" ${here || state.cash < 75 || state.mission || state.cityEvent || state.wanted ? 'disabled' : ''}><span class="service-option-name">${stop.name}</span><span>${here ? 'YOU ARE HERE' : '$75'}</span></button>`;
  }).join('');
}
function openCityBusker() {
  const claimed = state.cityBuskerDay === dailyDateKey();
  $('serviceKicker').textContent = 'KAIRO ATOLL · OPEN MIC';
  $('serviceTitle').textContent = 'REMI THE BUSKER';
  $('serviceText').textContent = 'Remi plays a short set for the late-night crowd. Stop for a moment and support the local music scene.';
  $('serviceButtons').innerHTML = `<button class="service-option" data-service-action="city-talk"><span class="service-option-name">TALK TO REMI</span><span>CHAT</span></button><button class="service-option" data-service-action="city-busker-listen" ${claimed ? 'disabled' : ''}><span class="service-option-name">LISTEN TO THE SET · +35 XP</span><span>${claimed ? 'HEARD TODAY' : 'FREE'}</span></button>`;
}
function interactCityNPC(npc) {
  if (!npc || !npc.cityNpc) return false;
  npc.yaw = Math.atan2(player.x - npc.x, player.z - npc.z); npc.faceYaw = npc.yaw; npc.faceUntil = state.time + 8;
  if (npc.fig && npc.fig.root) npc.fig.root.rotation.y = npc.yaw;
  if (npc.role === 'business') { openService('cityBusiness', npc); return true; }
  if (npc.role === 'events') { openService('cityEvents', npc); return true; }
  if (npc.role === 'transit') { openService('cityTransit', npc); return true; }
  if (npc.role === 'busker') { openService('cityBusker', npc); return true; }
  openService('cityTalk', npc);
  return true;
}
function buyCityProduct(id) {
  const business = CITY_BUSINESSES[state.cityBusinessId];
  const item = business && business.stock.find(entry => entry.id === id);
  if (!item) return;
  if (state.cash < item.cost) return toast('NOT ENOUGH CASH');
  if (item.effect.startsWith('health') && player.hp >= 100) return toast('HEALTH IS ALREADY FULL');
  if (item.effect.startsWith('armor') && player.armor >= 100) return toast('ARMOR IS ALREADY FULL');
  addCash(-item.cost);
  if (item.effect === 'boost45') state.boost = Math.max(state.boost, 45);
  if (item.effect === 'boost90') state.boost = Math.max(state.boost, 90);
  if (item.effect === 'health35') player.hp = Math.min(100, player.hp + 35);
  if (item.effect === 'health75') player.hp = Math.min(100, player.hp + 75);
  if (item.effect === 'armor30') player.armor = Math.min(100, player.armor + 30);
  if (item.effect === 'armor65') player.armor = Math.min(100, player.armor + 65);
  updateHud(); saveGame(); toast(item.name.split(' · ')[0] + ' PURCHASED');
  renderCityBusiness();
}
function startCityEvent(id) {
  const def = CITY_EVENTS[id];
  if (!def) return;
  if (state.cityEvent || state.mission) return toast('FINISH YOUR CURRENT ACTIVITY FIRST');
  if (state.facility || state.jail || state.inPST || state.wanted) return toast('CITY EVENTS REQUIRE A CLEAR CITY STATUS');
  state.cityEvent = { id, index: 0, time: def.time, elapsed: 0 };
  moveCityEventMarker();
  closeService();
  toast('EVENT STARTED · ' + def.title);
}
function moveCityEventMarker() {
  const event = state.cityEvent && CITY_EVENTS[state.cityEvent.id];
  if (!event || !cityEventMarker) return;
  const point = event.points[state.cityEvent.index];
  if (point) cityEventMarker.position.set(point.x, 0, point.z);
}
function endCityEvent(message) {
  state.cityEvent = null;
  if (cityEventMarker) cityEventMarker.visible = false;
  if (message) toast(message);
  updateHud();
}
function updateCityEvent(dt) {
  const current = state.cityEvent;
  if (!current) return;
  const def = CITY_EVENTS[current.id];
  if (!def || state.facility || state.inPST) return endCityEvent('CITY EVENT CANCELLED');
  current.time -= dt; current.elapsed += dt;
  if (current.time <= 0) return endCityEvent('EVENT FAILED · TIME EXPIRED');
  if (cityEventMarker) cityEventMarker.rotation.y += dt * 0.9;
  const point = def.points[current.index];
  if (!point || Math.hypot(point.x - player.x, point.z - player.z) > 6.2) return;
  audio.tone(720, 0.16, 0.08, 'sine');
  current.index++;
  if (current.index >= def.points.length) {
    addCash(def.reward, true); awardXP(def.xp); state.cityEventsWon++;
    saveGame();
    return endCityEvent('EVENT COMPLETE · +$' + def.reward.toLocaleString('en-US') + ' · +' + def.xp + ' XP');
  }
  moveCityEventMarker();
  toast('CHECKPOINT ' + current.index + ' / ' + def.points.length);
}
function claimCitySecret(secret) {
  if (!secret || state.citySecretsFound.includes(secret.id)) return;
  state.citySecretsFound.push(secret.id);
  secret.root.visible = false;
  addCash(secret.cash, true); awardXP(secret.xp);
  updateCareerHud(); saveGame();
  toast('HIDDEN CACHE FOUND · +$' + secret.cash.toLocaleString('en-US') + ' · +' + secret.xp + ' XP');
}
function travelToCityStop(id) {
  const stop = CITY_TRANSIT_STOPS.find(entry => entry.id === id);
  if (!stop) return;
  if (state.cash < 75 || state.mission || state.cityEvent || state.wanted || player.car) return toast('TRANSIT IS CURRENTLY UNAVAILABLE');
  if (Math.hypot(player.x - stop.x, player.z - stop.z) < 18) return toast('YOU ARE ALREADY AT THIS STOP');
  addCash(-75); player.x = stop.x; player.z = stop.z; player.y = 0; player.vy = 0; player.safe = { x: player.x, z: player.z };
  closeService(); updateHud(); saveGame(); toast('ARRIVED · ' + stop.name);
}
function handleCityServiceAction(action) {
  if (action === 'city-job-board') { const dispatcher = cityNpcs.find(n => n.cityId === 'dispatcher'); closeService(); openMissionOffer(dispatcher); return; }
  if (action === 'city-talk') {
    const npc = cityNpcs.find(entry => entry.cityId === state.cityNpcId);
    if (npc) openCityConversation(npc);
    return;
  }
  if (action.startsWith('city-talk-')) {
    const npc = cityNpcs.find(entry => entry.cityId === state.cityNpcId);
    const topic = action.slice('city-talk-'.length);
    if (!npc) return closeService();
    if (topic === 'return') {
      if (npc.role === 'business') openCityBusiness(npc);
      else if (npc.role === 'events') openCityEvents(npc);
      else if (npc.role === 'transit') openCityTransit();
      else if (npc.role === 'busker') openCityBusker();
      else closeService();
      return;
    }
    return openCityConversation(npc, topic);
  }
  if (action.startsWith('city-buy-')) return buyCityProduct(action.slice('city-buy-'.length));
  if (action.startsWith('city-event-')) return startCityEvent(action.slice('city-event-'.length));
  if (action.startsWith('city-transit-')) return travelToCityStop(action.slice('city-transit-'.length));
  if (action === 'city-busker-listen') {
    if (state.cityBuskerDay === dailyDateKey()) return toast('YOU ALREADY CAUGHT REMI\'S SET TODAY');
    state.cityBuskerDay = dailyDateKey(); awardXP(35); saveGame();
    toast('NICE SET · +35 XP'); closeService();
  }
}
function updateCityLife(dt) {
  if (state.inPST || state.facility || state.jail) {
    citySecretObjects.forEach(secret => { secret.root.visible = false; });
    rooftopSecretObjects.forEach(secret => { secret.root.visible = false; });
    cityNpcs.forEach(npc => { if (npc.fig) npc.fig.root.visible = false; });
    cityKiosks.forEach(kiosk => { kiosk.root.visible = false; });
    if (state.cityEvent) endCityEvent('CITY EVENT CANCELLED');
    return;
  }
  cityKiosks.forEach(kiosk => { kiosk.root.visible = Math.hypot(kiosk.x - player.x, kiosk.z - player.z) < 280; });
  cityNpcs.forEach(npc => updateCityNPC(npc, dt));
  citySecretObjects.forEach(secret => {
    secret.root.visible = !state.citySecretsFound.includes(secret.id) && Math.hypot(secret.x - player.x, secret.z - player.z) < 24;
    if (secret.root.visible) secret.root.rotation.y += dt * 0.55;
  });
  rooftopSecretObjects.forEach(secret => {
    const sameRoofHeight = player.onRoof && Math.abs(player.y - secret.y) <= 3.5;
    secret.root.visible = !state.rooftopSecretsFound.includes(secret.id) && sameRoofHeight && Math.hypot(secret.x - player.x, secret.z - player.z) < 28;
    if (secret.root.visible) {
      secret.root.rotation.y += dt * 0.22;
      secret.gem.rotation.y += dt * 1.15;
      secret.gem.position.y = 1.82 + Math.sin(state.time * 2.4) * 0.13;
    }
  });
  if (cityEventMarker) cityEventMarker.visible = !!state.cityEvent;
  updateCityEvent(dt);
}
function nearestCitySecretTarget() {
  if (!state.running || state.paused || state.over || player.car || state.inPST || state.facility || state.jail || state.serviceOpen) return null;
  const secret = nearestCitySecret();
  if (secret) return { kind: 'citySecret', label: 'OPEN HIDDEN CACHE', secret };
  const rooftopSecret = nearestRooftopSecret();
  return rooftopSecret ? { kind: 'rooftopSecret', label: 'DISCOVER ' + rooftopSecret.title, secret: rooftopSecret } : null;
}

// Regular shops keep their original clerk-based checkout; only PrivateStorage has item shelves.
function staffBuildings() {
  const shirts = [0xd8432f, 0x6f45c9, 0xc99a2e, 0x2f9a62, 0xb84a7e, 0x237e9b, 0x9b6b32, 0x6545a8, 0x328c63];
  interiors.forEach(o => {
    const x = (o.minX + o.maxX) / 2 - 1.9, z = (o.minZ + o.maxZ) / 2, fig = makePerson(shirts[o.kind], 0x1d2236);
    preWorld.add(fig.root); // keep the clerk out of the static chunk merge, which was erasing the figure
    fig.root.position.set(x, 0, z); fig.root.rotation.y = 0;
    pool(parseInt(SHOPS[o.kind].color.slice(1), 16), 3.4, 3.4, x, 0.12, z, o.group, 0.8);
    o.clerk = { staticNPC: true, clerk: true, shop: o.kind, name: o.kind === 5 ? 'Tim' : null, facility: null, fig, x, z, yaw: 0, hp: 999 };
    people.push(o.clerk);
  });
}
// PrivateStorage is a separate, persistent world cell outside the city bounds.
let privateConsoleNpc = null;
let privateStorageShelf = null;
let privateStorageShelfDisplay = null;
function buildPrivateStorageDimension() {
  const x = 1200, z = 1200;
  box(58, 0.5, 58, lit(0x111b35), x, -0.3, z);
  box(56, 0.08, 56, glow(0x163f61), x, -0.02, z);
  const makeWall = (w, h, d, px, py, pz) => {
    box(w, h, d, lit(0x1e2947), px, py, pz);
    buildings.push({ minX: px - w / 2, maxX: px + w / 2, minZ: pz - d / 2, maxZ: pz + d / 2, h: h + py });
    box(w, 0.16, d, glow(0x25e6ff), px, py + h / 2, pz);
  };
  makeWall(58, 7, 0.8, x, 3.5, z - 29);
  makeWall(58, 7, 0.8, x, 3.5, z + 29);
  makeWall(0.8, 7, 58, x - 29, 3.5, z);
  makeWall(0.8, 7, 58, x + 29, 3.5, z);
  // Open personal storage shelves; no vault doors or locker fronts.
  for (let i = 0; i < 4; i++) for (const side of [-1, 1]) {
    const px = x + side * 22, pz = z - 15 + i * 10;
    const rack = new THREE.Group(); scene.add(rack); preWorld.add(rack);
    [-1, 1].forEach(dx => box(0.16, 3.05, 0.22, lit(0x7188a5), px + dx * 1.45, 1.55, pz, rack));
    [0.18, 1.15, 2.12, 3.08].forEach((y, level) => {
      box(3.05, 0.14, 1.25, lit(0x344c6c), px, y, pz, rack);
      box(2.9, 0.045, 0.05, glow(level % 2 ? 0xb06bff : 0x25e6ff), px, y + 0.1, pz + 0.55, rack);
    });
    for (let k = 0; k < 3; k++) {
      const crate = box(0.55, 0.48, 0.58, lit([0x3f628a, 0x38536d, 0x5b4478][(i + k) % 3]), px - 0.82 + k * 0.82, 0.48, pz - 0.08, rack);
      crate.rotation.y = (k % 2 ? 1 : -1) * 0.08;
    }
  }
  // Personal item shelves: items are stored/retrieved here, independently of the cash robot.
  const shelfX = x + 10, shelfZ = z + 4;
  const itemShelfRoot = new THREE.Group();
  itemShelfRoot.name = 'private-storage-item-shelves';
  scene.add(itemShelfRoot); preWorld.add(itemShelfRoot);
  const shelfDark = lit(0x15233b), shelfMetal = lit(0x526783), shelfCyan = glow(0x25e6ff);
  box(0.18, 3.35, 7.6, shelfDark, shelfX + 0.58, 1.72, shelfZ, itemShelfRoot);
  [-3.65, 3.65].forEach(dz => box(0.22, 3.45, 0.22, shelfMetal, shelfX - 0.55, 1.72, shelfZ + dz, itemShelfRoot));
  [0.18, 1.22, 2.28, 3.28].forEach(y => box(1.35, 0.14, 7.45, shelfMetal, shelfX - 0.04, y, shelfZ, itemShelfRoot));
  [0.72, 1.77, 2.82].forEach(y => box(0.08, 0.055, 7.25, shelfCyan, shelfX - 0.76, y, shelfZ, itemShelfRoot));
  const shelfTitleTexture = canvasTexture(512, 96, ctx => {
    ctx.fillStyle = '#071225'; ctx.fillRect(0, 0, 512, 96);
    ctx.strokeStyle = '#25e6ff'; ctx.lineWidth = 8; ctx.strokeRect(5, 5, 502, 86);
    ctx.fillStyle = '#effaff'; ctx.font = 'bold 38px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('PERSONAL ITEM SHELVES', 256, 49);
  });
  const shelfTitle = new THREE.Mesh(new THREE.PlaneGeometry(3.35, 0.62), new THREE.MeshBasicMaterial({ map: shelfTitleTexture, transparent: true, side: THREE.DoubleSide }));
  shelfTitle.position.set(shelfX - 0.84, 3.75, shelfZ); shelfTitle.rotation.y = -Math.PI / 2; itemShelfRoot.add(shelfTitle);
  privateStorageShelfDisplay = new THREE.Group(); itemShelfRoot.add(privateStorageShelfDisplay);
  privateStorageShelf = { root: itemShelfRoot, x: shelfX - 0.95, z: shelfZ };
  // The return gate and storage desk make the space read as a small home base.
  const gate = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.22, 10, 36), glow(0x25e6ff));
  gate.position.set(x, 3.6, z - 23); scene.add(gate);
  const gateCore = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.08, 8, 32), glow(0xb06bff));
  gateCore.position.set(x, 3.6, z - 23); scene.add(gateCore);
  box(5.2, 1.1, 1.8, lit(0x263957), x, 0.55, z + 17.5);
  box(3.7, 0.12, 0.12, glow(0x25e6ff), x, 1.1, z + 16.55);
  box(1.4, 0.45, 0.12, glow(0xffd34d), x, 1.38, z + 16.55);
  const roomLight = new THREE.PointLight(0x54dfff, 2.4, 75, 1.5);
  roomLight.position.set(x, 6, z); scene.add(roomLight);
  // A fully mechanical assistant guards the PST console. It cannot be damaged or killed.
  const robotRoot = new THREE.Group();
  const robotMetal = lit(0x9aaec4), robotDark = lit(0x17243a), robotTrim = lit(0x526783);
  const robotCyan = glow(0x25e6ff), robotGold = glow(0xffd34d);
  soft(1.05, 1.12, 0.72, robotMetal, 0, 1.42, 0, robotRoot);
  box(0.72, 0.2, 0.12, robotDark, 0, 1.46, 0.39, robotRoot);
  box(0.52, 0.42, 0.11, robotCyan, 0, 1.46, 0.47, robotRoot);
  box(0.22, 0.08, 0.04, robotGold, 0, 1.12, 0.42, robotRoot);
  // Neck and squared-off robot head with a bright visor.
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.22, 0.24, 8), robotTrim); neck.position.set(0, 2.08, 0); robotRoot.add(neck);
  soft(0.88, 0.68, 0.68, robotMetal, 0, 2.5, 0, robotRoot);
  soft(0.68, 0.27, 0.09, robotDark, 0, 2.5, 0.36, robotRoot);
  box(0.52, 0.095, 0.045, robotCyan, 0, 2.51, 0.42, robotRoot);
  box(0.1, 0.1, 0.05, robotGold, 0, 2.26, 0.38, robotRoot);
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.34, 8), robotTrim); antenna.position.set(0, 3.0, -0.05); robotRoot.add(antenna);
  const antennaTip = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), robotCyan); antennaTip.position.set(0, 3.19, -0.05); robotRoot.add(antennaTip);
  // Shoulders, arms, hands, legs and magnetic-looking feet.
  [-1, 1].forEach(side => {
    const arm = new THREE.Group(); arm.position.set(side * 0.66, 1.83, 0); robotRoot.add(arm);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.58, 8), robotMetal); upper.position.y = -0.28; arm.add(upper);
    const joint = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), robotGold); joint.position.y = -0.58; arm.add(joint);
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.48, 8), robotTrim); lower.position.y = -0.83; arm.add(lower);
    soft(0.28, 0.24, 0.28, robotDark, 0, -1.14, 0, arm);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.66, 8), robotTrim); leg.position.set(side * 0.27, 0.61, 0); robotRoot.add(leg);
    soft(0.46, 0.18, 0.62, robotDark, side * 0.27, 0.16, 0.12, robotRoot);
    box(0.3, 0.055, 0.05, robotCyan, side * 0.27, 0.17, 0.44, robotRoot);
  });
  contactShadow(2.4, 2.1, robotRoot);
  scene.add(robotRoot); preWorld.add(robotRoot);
  privateConsoleNpc = { privateConsole: true, staticNPC: true, invulnerable: true, facility: null, x, z: z + 15.8, yaw: 0, hp: Number.POSITIVE_INFINITY, maxHp: Number.POSITIVE_INFINITY, fig: { root: robotRoot } };
  robotRoot.position.set(privateConsoleNpc.x, 0, privateConsoleNpc.z);
  robotRoot.rotation.y = 0;
  people.push(privateConsoleNpc);
}
// only draw the insides of nearby buildings, which keeps the frame rate up
function updateInteriors() {
  interiors.forEach(o => { const near = Math.hypot((o.minX + o.maxX) / 2 - player.x, (o.minZ + o.maxZ) / 2 - player.z) < 75; o.group.visible = near; if (o.clerk && o.clerk.fig && o.clerk.fig.root) o.clerk.fig.root.visible = near; });
}
const DEALERS = {
  contraband: { title: 'SHADY ITEM DEALER', text: 'A quiet trader sells fictional contraband for your carry bag.', stock: [
    { id: 'package', name: 'SEALED PACKAGE', cost: 150, item: 'sealed_package' },
    { id: 'chip', name: 'ENCRYPTED DATA CHIP', cost: 300, item: 'encrypted_chip' }] },
  arms: { title: 'BLACK MARKET ARMS DEALER', text: 'Smuggled weapons and ammo. No questions asked.', stock: [
    { id: 'pistol', name: 'PISTOL', cost: 600, item: 'weapon_pistol' },
    { id: 'smg', name: 'SMG', cost: 2000, item: 'weapon_smg' },
    { id: 'pammo', name: '30 PISTOL AMMO', cost: 100, item: 'ammo_pistol' },
    { id: 'sammo', name: '60 SMG AMMO', cost: 180, item: 'ammo_smg' }] },
  supplies: { title: 'SMUGGLED SUPPLIES DEALER', text: 'Patches and padding that never passed inspection.', stock: [
    { id: 'med', name: 'MEDKIT · FULL HEALTH', cost: 150, item: 'medkit' },
    { id: 'vest', name: 'ARMOR VEST · FULL ARMOR', cost: 250, item: 'armor_vest' }] }
};
// E (or F) does whatever is closest: talk, open a door, or get in / out of a car. Nothing close = nothing happens.
function nearestPrivateStorageShelf() {
  if (!state.running || state.paused || state.over || player.car || !state.inPST || state.serviceOpen) return null;
  if (!privateStorageShelf) return null;
  const target = { x: privateStorageShelf.x - 0.9, z: privateStorageShelf.z };
  return Math.hypot(target.x - player.x, target.z - player.z) <= 5.6
    ? { ...privateStorageShelf, interactX: target.x, interactZ: target.z }
    : null;
}
const APARTMENT_FURNITURE_INTERACTIONS = {
  queen_bed: { label: 'REST IN BED', radius: 3.1 }, wall_tv: { label: 'USE TELEVISION', radius: 3.0 }, work_desk: { label: 'USE COMPUTER', radius: 2.8 },
  kitchen_unit: { label: 'USE KITCHEN', radius: 3.0 }, shower_unit: { label: 'USE SHOWER', radius: 2.7 }, floor_lamp: { label: 'TOGGLE FLOOR LAMP', radius: 2.2 },
  modern_sofa: { label: 'RELAX ON SOFA', radius: 2.7 }, dining_chair: { label: 'SIT IN CHAIR', radius: 2.0 }, dining_table: { label: 'USE DINING TABLE', radius: 2.3 },
  arcade_cabinet: { label: 'PLAY ARCADE', radius: 2.2 }, wardrobe: { label: 'OPEN WARDROBE', radius: 2.2 }
};
function nearestApartmentFurnitureTarget() {
  if (!state.running || state.paused || state.over || state.serviceOpen || state.furnitureEditMode || !player.onRoof || player.car || player.heli) return null;
  let best = null;
  for (const entry of rooftopFurnitureObjects) {
    const interaction = APARTMENT_FURNITURE_INTERACTIONS[entry.itemId];
    if (!interaction || !rooftopPropertyOwned(entry.apartment) || !isInsideRooftopApartment(entry.apartment, player.x, player.z) || Math.abs(player.y - entry.apartment.y) > 3.1) continue;
    const x = entry.apartment.x + entry.root.position.x, z = entry.apartment.z + entry.root.position.z;
    const d = Math.hypot(player.x - x, player.z - z);
    if (d <= interaction.radius && (!best || d < best.d)) best = { kind: 'apartmentFurniture', entry, d, label: interaction.label };
  }
  return best;
}
function currentApartmentFurnitureTarget() {
  const target = state.currentApartmentFurnitureTarget;
  if (!target || !rooftopPropertyOwned(getRooftopApartment(target.apartmentId))) return null;
  const apartment = getRooftopApartment(target.apartmentId);
  if (!apartment || !isInsideRooftopApartment(apartment, player.x, player.z) || Math.abs(player.y - apartment.y) > 3.1) return null;
  const saved = (state.rooftopFurnitureLayouts[apartment.id] || []).find(item => item.uid === target.uid && item.itemId === target.itemId);
  return saved ? { apartment, saved, itemId: saved.itemId, uid: saved.uid } : null;
}
function renderApartmentFurnitureInteraction() {
  const target = currentApartmentFurnitureTarget();
  if (!target) { $('serviceText').textContent = 'This furniture is no longer available. Close this panel and approach a placed item.'; $('serviceButtons').innerHTML = ''; return; }
  const { apartment, itemId, uid } = target;
  const data = furnitureDeviceState(apartment.id, uid) || {};
  const buttons = [];
  $('serviceKicker').textContent = 'HOME SYSTEMS · ' + apartment.title;
  if (itemId === 'queen_bed') {
    $('serviceTitle').textContent = 'BED · REST';
    const wait = Math.max(0, Math.ceil(state.homeRestReadyAt - state.time));
    $('serviceText').textContent = 'Rest in your bed to recover health and armor. You can rest again after the short recovery cooldown.';
    buttons.push(`<button class="service-option" data-service-action="home-bed-rest" ${wait > 0 ? 'disabled' : ''}><span class="service-option-name">SLEEP / RESTORE</span><span>${wait > 0 ? wait + 's' : 'REST NOW'}</span></button>`);
  } else if (itemId === 'wall_tv') {
    const channels = ['ATOLL NEWS', 'NEON MUSIC', 'WEATHER LIVE', 'CITY CAMS'];
    $('serviceTitle').textContent = 'LIVING ROOM TELEVISION'; $('serviceText').textContent = data.on ? 'TV ON · ' + channels[data.channel || 0] + '. Change the channel or switch the screen off.' : 'The television is switched off. Power it on to change channels.';
    buttons.push(`<button class="service-option" data-service-action="home-tv-toggle"><span class="service-option-name">${data.on ? 'POWER OFF' : 'POWER ON'}</span><span>${data.on ? 'OFF' : 'ON'}</span></button>`);
    if (data.on) buttons.push(`<button class="service-option" data-service-action="home-tv-next"><span class="service-option-name">CHANGE CHANNEL</span><span>${channels[((data.channel || 0) + 1) % channels.length]}</span></button>`);
  } else if (itemId === 'work_desk') {
    $('serviceTitle').textContent = 'HOME COMPUTER'; $('serviceText').textContent = data.on ? 'Computer online. Open your career profile or check the financial status of this apartment.' : 'Your gaming computer is asleep. Power it on to access the home network.';
    buttons.push(`<button class="service-option" data-service-action="home-computer-toggle"><span class="service-option-name">${data.on ? 'SHUT DOWN COMPUTER' : 'POWER ON COMPUTER'}</span><span>${data.on ? 'OFF' : 'ON'}</span></button>`);
    if (data.on) { buttons.push('<button class="service-option" data-service-action="home-computer-career"><span class="service-option-name">OPEN CAREER PROFILE</span><span>NETWORK</span></button>'); buttons.push('<button class="service-option" data-service-action="home-computer-ledger"><span class="service-option-name">PROPERTY FINANCIAL LEDGER</span><span>VIEW</span></button>'); }
  } else if (itemId === 'kitchen_unit') {
    $('serviceTitle').textContent = 'SMART KITCHEN'; $('serviceText').textContent = 'Prepare meals and add them to your bag. Turn the stove on before cooking.';
    buttons.push(`<button class="service-option" data-service-action="home-kitchen-stove"><span class="service-option-name">${data.stoveOn ? 'TURN STOVE OFF' : 'TURN STOVE ON'}</span><span>${data.stoveOn ? 'HOT' : 'OFF'}</span></button>`);
    buttons.push(`<button class="service-option" data-service-action="home-kitchen-ramen" ${!data.stoveOn || state.cash < 120 ? 'disabled' : ''}><span class="service-option-name">COOK RAMEN · ADD TO BAG</span><span>$120</span></button>`);
    buttons.push(`<button class="service-option" data-service-action="home-kitchen-feast" ${!data.stoveOn || state.cash < 280 ? 'disabled' : ''}><span class="service-option-name">PREPARE CHEF FEAST · ADD TO BAG</span><span>$280</span></button>`);
  } else if (itemId === 'shower_unit') {
    $('serviceTitle').textContent = 'GLASS RAIN SHOWER';
    const wait = Math.max(0, Math.ceil(state.homeShowerReadyAt - state.time));
    $('serviceText').textContent = 'Take a shower to get a fresh-start sprint boost for 45 seconds. The shower runs briefly and then switches itself off.';
    buttons.push(`<button class="service-option" data-service-action="home-shower" ${wait > 0 ? 'disabled' : ''}><span class="service-option-name">TAKE SHOWER</span><span>${wait > 0 ? wait + 's' : '45s BOOST'}</span></button>`);
  } else if (itemId === 'floor_lamp') {
    $('serviceTitle').textContent = 'SMART FLOOR LAMP'; $('serviceText').textContent = 'Toggle the lamp and its local warm light.';
    buttons.push(`<button class="service-option" data-service-action="home-lamp-toggle"><span class="service-option-name">${data.on ? 'TURN LAMP OFF' : 'TURN LAMP ON'}</span><span>${data.on ? 'ON' : 'OFF'}</span></button>`);
  } else if (itemId === 'modern_sofa' || itemId === 'dining_chair' || itemId === 'dining_table') {
    $('serviceTitle').textContent = itemId === 'modern_sofa' ? 'LOUNGE SOFA' : 'DINING AREA'; $('serviceText').textContent = 'Take a short break. Relaxing restores a little health, with a cooldown to prevent repeated instant healing.';
    const wait = Math.max(0, Math.ceil(state.homeRelaxReadyAt - state.time));
    buttons.push(`<button class="service-option" data-service-action="home-relax" ${wait > 0 ? 'disabled' : ''}><span class="service-option-name">SIT AND RELAX</span><span>${wait > 0 ? wait + 's' : '+10 HEALTH'}</span></button>`);
  } else if (itemId === 'arcade_cabinet') {
    $('serviceTitle').textContent = 'HOME ARCADE'; $('serviceText').textContent = 'Play a quick cabinet round. It costs $25 and awards a small amount of career XP. There is a cooldown between rounds.';
    const wait = Math.max(0, Math.ceil(state.homeArcadeReadyAt - state.time));
    buttons.push(`<button class="service-option" data-service-action="home-arcade-play" ${wait > 0 || state.cash < 25 ? 'disabled' : ''}><span class="service-option-name">START ARCADE ROUND</span><span>${wait > 0 ? wait + 's' : '$25'}</span></button>`);
  } else if (itemId === 'wardrobe') {
    $('serviceTitle').textContent = 'WARDROBE'; $('serviceText').textContent = 'Your wardrobe is ready. Open your carry bag to review your owned items.';
    buttons.push('<button class="service-option" data-service-action="home-wardrobe-bag"><span class="service-option-name">OPEN CARRY BAG</span><span>INVENTORY</span></button>');
  }
  buttons.push('<button class="service-option" data-service-action="home-device-close"><span class="service-option-name">DONE</span><span>CLOSE</span></button>');
  $('serviceButtons').innerHTML = buttons.join('');
}
function openApartmentFurnitureInteraction(target) {
  if (!target || !target.entry) return;
  state.currentApartmentFurnitureTarget = { apartmentId: target.entry.apartment.id, uid: target.entry.uid, itemId: target.entry.itemId };
  openService('apartmentFurniture', target.entry);
}
function runApartmentFurnitureAction(action) {
  const target = currentApartmentFurnitureTarget();
  if (!target) return toast('MOVE CLOSER TO THE FURNITURE');
  const { apartment, itemId, uid } = target;
  const data = furnitureDeviceState(apartment.id, uid) || {};
  const updateDevice = patch => { Object.assign(data, patch); applyFurnitureDeviceVisual(rooftopFurnitureObjects.find(entry => entry.uid === uid && entry.apartment.id === apartment.id)); saveGame(); renderApartmentFurnitureInteraction(); };
  if (action === 'home-bed-rest' && itemId === 'queen_bed') {
    if (state.time < state.homeRestReadyAt) return toast('YOU NEED A LITTLE MORE TIME BEFORE RESTING AGAIN');
    player.hp = 100; player.armor = Math.min(100, player.armor + 50); state.homeRestReadyAt = state.time + 60; closeService(); updateHud(); saveGame(); toast('RESTED · HEALTH RESTORED · +ARMOR'); return;
  }
  if (action === 'home-tv-toggle' && itemId === 'wall_tv') updateDevice({ on: !data.on });
  else if (action === 'home-tv-next' && itemId === 'wall_tv' && data.on) updateDevice({ channel: ((data.channel || 0) + 1) % 4 });
  else if (action === 'home-computer-toggle' && itemId === 'work_desk') updateDevice({ on: !data.on });
  else if (action === 'home-computer-career' && itemId === 'work_desk' && data.on) { closeService(); openCareer(); return; }
  else if (action === 'home-computer-ledger' && itemId === 'work_desk' && data.on) {
    const level = rooftopPropertyLevel(apartment), income = apartment.incomePerMinute * (1 + level * 0.5), pending = Math.floor(state.rooftopPropertyIncome[apartment.id] || 0);
    $('serviceText').textContent = `${apartment.title} · UPGRADE ${level}/3 · RENT RATE $${income.toLocaleString('en-US')} / MIN · UNCOLLECTED $${pending.toLocaleString('en-US')} · CASH $${Math.floor(state.cash).toLocaleString('en-US')}`; return;
  }
  else if (action === 'home-kitchen-stove' && itemId === 'kitchen_unit') updateDevice({ stoveOn: !data.stoveOn });
  else if ((action === 'home-kitchen-ramen' || action === 'home-kitchen-feast') && itemId === 'kitchen_unit' && data.stoveOn) {
    const meal = action.endsWith('ramen') ? { id: 'ramen', price: 120 } : { id: 'feast', price: 280 };
    if (state.cash < meal.price) return toast('NOT ENOUGH CASH');
    if (!addBagItem(meal.id, 1)) return toast('BAG FULL · MAKE ROOM FIRST');
    addCash(-meal.price); updateHud(); saveGame(); toast((BAG_ITEMS[meal.id].name.toUpperCase()) + ' PREPARED · ADDED TO BAG'); renderApartmentFurnitureInteraction(); return;
  }
  else if (action === 'home-shower' && itemId === 'shower_unit') {
    if (state.time < state.homeShowerReadyAt) return toast('SHOWER IS STILL RECHARGING');
    state.homeShowerReadyAt = state.time + 120; state.boost = Math.max(state.boost, 45);
    data.showerUntil = state.time + 8; applyFurnitureDeviceVisual(rooftopFurnitureObjects.find(entry => entry.uid === uid && entry.apartment.id === apartment.id));
    closeService(); saveGame(); toast('FRESH START · SPRINT BOOST FOR 45 SECONDS'); return;
  }
  else if (action === 'home-lamp-toggle' && itemId === 'floor_lamp') updateDevice({ on: !data.on });
  else if (action === 'home-relax' && ['modern_sofa', 'dining_chair', 'dining_table'].includes(itemId)) {
    if (state.time < state.homeRelaxReadyAt) return toast('TAKE A MOMENT · TRY AGAIN SOON');
    state.homeRelaxReadyAt = state.time + 25; player.hp = Math.min(100, player.hp + 10); closeService(); updateHud(); saveGame(); toast('YOU RELAXED AT HOME · +10 HEALTH'); return;
  }
  else if (action === 'home-arcade-play' && itemId === 'arcade_cabinet') {
    if (state.time < state.homeArcadeReadyAt || state.cash < 25) return toast('ARCADE NOT READY OR NOT ENOUGH CASH');
    addCash(-25); state.homeArcadeReadyAt = state.time + 45; awardXP(10); updateHud(); saveGame(); toast('ARCADE ROUND COMPLETE · +10 XP'); renderApartmentFurnitureInteraction(); return;
  }
  else if (action === 'home-wardrobe-bag' && itemId === 'wardrobe') { closeService(); openBag(); return; }
  else if (action === 'home-device-close') { closeService(); return; }
  renderApartmentFurnitureInteraction();
}

function promptTarget() {
  if (!state.running || state.over || state.paused || state.doorScene || state.inventoryOpen || state.serviceOpen || state.releaseDialogueOpen || state.creating) return null;
  if (player.heli) {
    const h = player.heli;
    const onPad = Math.hypot(h.x - CIVIL_HELIPAD.x, h.z - CIVIL_HELIPAD.z) <= 7 && Math.abs(h.y - (CIVIL_HELIPAD.top + 1.1)) < 1.6;
    return h.y <= 3.2 || onPad ? { kind: 'heliExit', label: 'EXIT HELICOPTER' } : null;
  }
  if (player.car) return Math.abs(player.car.speed) < 3 ? { kind: 'drive', label: 'EXIT CAR' } : null;
  const list = [];
  const furnitureTarget = nearestApartmentFurnitureTarget(); if (furnitureTarget) list.push(furnitureTarget);
  const propertyHideoutTarget = nearestPropertyHideoutTarget();
  if (propertyHideoutTarget) list.push(propertyHideoutTarget);
  const apartmentBox = nearestApartmentStorageBox();
  const apartmentDoor = nearestRooftopApartmentDoor();
  if (apartmentDoor && !(apartmentDoor.inside && apartmentBox)) {
    const apartment = apartmentDoor.apartment;
    const insideApartment = !!apartmentDoor.inside;
    const owned = rooftopPropertyOwned(apartment);
    list.push({ kind: 'rooftopApartment', apartment, label: insideApartment ? 'MANAGE ' + apartment.title : owned ? 'ENTER ' + apartment.title : 'VIEW / BUY ' + apartment.title, d: apartmentDoor.d });
  }
  if (apartmentBox) list.push({ kind: 'apartmentStorage', apartment: apartmentBox.apartment, label: 'OPEN APARTMENT STORAGE BOX', d: apartmentBox.d });
  if (playerHelicopter && Math.hypot(player.x - playerHelicopter.x, player.z - playerHelicopter.z) < 7 && Math.abs(player.y - CIVIL_HELIPAD.top) < 2.5) list.push({ kind: 'heliBoard', label: 'BOARD CIVILIAN HELICOPTER', d: Math.hypot(player.x - playerHelicopter.x, player.z - playerHelicopter.z) });
  const storageShelf = nearestPrivateStorageShelf();
  if (storageShelf) list.push({ kind: 'privateStorageShelf', label: 'OPEN PERSONAL ITEM SHELVES', d: Math.hypot(storageShelf.interactX - player.x, storageShelf.interactZ - player.z), shelf: storageShelf });
  const svc = nearestService(); if (svc) list.push({ kind: 'talk', label: svc.privateConsole ? 'STORAGE ROBOT' : svc.clerk ? 'SHOP CLERK' : svc.cityNpc ? cityNpcPrompt(svc) : svc.recruiter ? 'GANG RECRUITER' : 'TALK', d: dist(svc, player) });
  const secretTarget = nearestCitySecretTarget(); if (secretTarget) list.push({ ...secretTarget, d: dist(secretTarget.secret, player) });
  if (state.jail && state.jail.left <= 0) {
    const g = people.filter(p => p.releaseGuard && p.facility === state.facility).sort((a, b) => dist(a, player) - dist(b, player))[0];
    if (g && dist(g, player) <= 5.2) list.push({ kind: 'talk', label: 'TALK', d: dist(g, player) });
  }
  if (!state.facility && !state.jail) {
    const dr = nearestDoor(); if (dr) list.push({ kind: 'door', label: insideDoor(dr) ? 'LEAVE' : 'OPEN DOOR', d: Math.hypot(dr.x - player.x, dr.wz - player.z) });
  }
  if (!state.jail) {
    const car = cars.filter(c => dist(c, player) < 4.5).sort((a, b) => dist(a, player) - dist(b, player))[0];
    if (car) list.push({ kind: 'drive', label: 'DRIVE ' + car.name, d: dist(car, player) });
  }
  return list.sort((a, b) => a.d - b.d)[0] || null;
}
function interact() {
  const t = promptTarget(); if (!t) return;
  if (t.kind === 'talk') interactNearest();
  else if (t.kind === 'apartmentFurniture') openApartmentFurnitureInteraction(t);
  else if (t.kind === 'heliBoard') boardCivilianHelicopter();
  else if (t.kind === 'heliExit') exitCivilianHelicopter();
  else if (t.kind === 'privateStorageShelf') openService('storageItems', null);
  else if (t.kind === 'citySecret') claimCitySecret(t.secret);
  else if (t.kind === 'rooftopSecret') claimRooftopSecret(t.secret);
  else if (t.kind === 'rooftopApartment') openRooftopApartmentDoor(t.apartment);
  else if (t.kind === 'apartmentStorage') openApartmentStorage(t.apartment.id);
  else if (t.kind === 'hideoutEntry') enterPropertyHideout();
  else if (t.kind === 'hideoutExit') exitPropertyHideout();
  else if (t.kind === 'propertyBroker') openService('propertyMarket', null);
  else if (t.kind === 'door') tryDoor();
  else useCar();
}
function nearestService() {
  const list = people.filter(p => (p.cityNpc && !state.inPST && !state.facility || p.privateConsole || p.donutGuard || p.dealer || p.recruiter || (p.clerk && !player.car && ceilingAt(player.x, player.z) !== Infinity)) && p.facility === state.facility && dist(p, player) <= (p.privateConsole ? 8 : p.clerk ? 4 : p.cityNpc ? 6 : 5.2));
  return list.sort((a, b) => dist(a, player) - dist(b, player))[0];
}
function openService(kind, npc) {
  if (!state.serviceOpen) state.serviceWasPaused = state.paused;
  state.currentServiceKind = kind;
  state.serviceOpen = true; state.paused = true; release(); audio.mute(true);
  if (document.pointerLockElement) document.exitPointerLock();
  const buttons = $('serviceButtons');
  if (kind === 'shop') {
    state.shop = npc.shop;
    $('serviceKicker').textContent = npc.name === 'Tim' ? 'TIM · COMPUTER STORE' : 'KAIRO ATOLL · OPEN ALL NIGHT';
    $('serviceTitle').textContent = SHOPS[npc.shop].title;
    $('serviceText').textContent = SHOPS[npc.shop].text;
    renderShop();
  } else if (kind === 'donut') {
    $('serviceKicker').textContent = 'KAIRO ATOLL · OFF-THE-BOOKS DEAL';
    $('serviceTitle').textContent = 'BIGGEST DONUT GUARD';
    $('serviceText').textContent = 'The guard sells permanent teleporter items. They are disabled while a sentence is active and work again after your time is served.';
    buttons.innerHTML = `
      <button class="service-option" data-service-action="bribe-jail" ${bag.items.jail_teleporter || state.cash < 1000 ? 'disabled' : ''}><span>BUY JAIL TELEPORTER ITEM</span><span>${bag.items.jail_teleporter ? 'OWNED' : '$1,000'}</span></button>
      <button class="service-option" data-service-action="bribe-prison" ${bag.items.prison_teleporter || state.cash < 10000 ? 'disabled' : ''}><span>BUY PRISON TELEPORTER ITEM</span><span>${bag.items.prison_teleporter ? 'OWNED' : '$10,000'}</span></button>`;
  } else if (kind === 'remoteBank') {
    $('serviceKicker').textContent = 'KOI BANK · ENCRYPTED REMOTE SESSION';
    $('serviceTitle').textContent = 'HELPER ACCESS';
    $('serviceText').textContent = 'Your permanent helper key can move funds between your wallet and bank, or add $1,000 to your bank balance once per minute.';
    renderRemoteBank();
  } else if (kind === 'storageCash') {
    state.storagePanelMode = 'cash';
    $('serviceKicker').textContent = 'PRIVATE DIMENSION · CASH SERVICES';
    $('serviceTitle').textContent = 'STORAGE ROBOT';
    $('serviceText').textContent = 'Deposit or withdraw any positive whole-number cash amount. Your remaining balance stays safely stored.';
    renderStorageCash();
  } else if (kind === 'propertyMarket') {
    $('serviceKicker').textContent = 'UNDERGROUND HIDEOUT · PROPERTY EXCHANGE';
    $('serviceTitle').textContent = 'ROOFTOP PROPERTY MARKET';
    renderPropertyMarket();
  } else if (kind === 'apartmentFurniture') {
    $('serviceTitle').textContent = 'HOME INTERACTION';
    renderApartmentFurnitureInteraction();
  } else if (kind === 'apartmentStorage') {
    state.currentApartmentBoxId = npc.id;
    renderApartmentStorage(npc.id);
  } else if (kind === 'rooftopProperty') {
    state.currentRooftopApartmentId = npc.id;
    $('serviceKicker').textContent = 'KAIRO ATOLL · PROPERTY MARKET';
    $('serviceTitle').textContent = npc.title;
    $('serviceText').textContent = 'Manage your rooftop home.';
    renderRooftopProperty(npc);
  } else if (kind === 'storageItems') {
    state.storagePanelMode = 'items';
    $('serviceKicker').textContent = 'PRIVATE DIMENSION · PERSONAL ITEM SHELVES';
    $('serviceTitle').textContent = 'ITEM STORAGE';
    $('serviceText').textContent = 'Store items from your bag on your private shelves, or retrieve only the items you need.';
    renderStorageItems();
  } else if (kind === 'cityBusiness') {
    state.cityNpcId = npc.cityId; openCityBusiness(npc);
  } else if (kind === 'cityEvents') {
    state.cityNpcId = npc.cityId; openCityEvents(npc);
  } else if (kind === 'cityTransit') {
    state.cityNpcId = npc.cityId; openCityTransit();
  } else if (kind === 'cityBusker') {
    state.cityNpcId = npc.cityId; openCityBusker();
  } else if (kind === 'cityTalk') {
    state.cityNpcId = npc.cityId; openCityConversation(npc);
  } else if (kind === 'gangRecruit') {
    const gangName = state.gangRecruitName;
    const gang = GANGS.find(entry => entry.name === gangName);
    $('serviceKicker').textContent = 'PRISON · GANG RECRUITMENT';
    $('serviceTitle').textContent = gangName || 'GANG RECRUITER';
    $('serviceText').textContent = gang
      ? `The ${gangName} are recruiting. Joining requires a short initiation: visit three meet-up points around the prison yard. You can only represent one gang at a time.`
      : 'Speak to the recruiter to learn about this gang.';
    if (state.gang === gangName) {
      $('serviceButtons').innerHTML = `<button class="service-option" disabled><span class="service-option-name">YOU ARE ALREADY A MEMBER</span><span>MEMBER</span></button><button class="service-option" data-service-action="gang-leave"><span class="service-option-name">LEAVE YOUR CURRENT GANG</span><span>CONFIRM</span></button>`;
    } else {
      const current = state.gang ? `CURRENT GANG: ${state.gang}. Completing this initiation switches your membership.` : 'No gang membership yet.';
      $('serviceText').textContent += ' ' + current;
      $('serviceButtons').innerHTML = `<button class="service-option" data-service-action="gang-trial-start" ${state.gangTrial ? 'disabled' : ''}><span class="service-option-name">START INITIATION · 3 CHECKPOINTS</span><span>BEGIN</span></button><button class="service-option" data-service-action="gang-recruit-cancel"><span class="service-option-name">NOT RIGHT NOW</span><span>BACK</span></button>`;
    }
  } else if (kind === 'dealer') {
    const d = DEALERS[npc.dealer];
    state.dealer = npc.dealer;
    $('serviceKicker').textContent = 'PRISON · BACK-COURTYARD TRADER';
    $('serviceTitle').textContent = d.title;
    $('serviceText').textContent = d.text;
    renderStock();
  }
  $('serviceScreen').classList.remove('hidden');
}
function closeService() {
  if (!state.serviceOpen) return;
  if (state.currentServiceKind === 'missionOffer' && !state.mission) state.questOfferDismissed = true;
  state.currentServiceKind = null;
  state.serviceOpen = false;
  $('serviceScreen').classList.add('hidden');
  state.paused = !!state.serviceWasPaused;
  audio.mute(state.paused);
  if (state.paused) $('pauseScreen').classList.remove('hidden');
  else lockMouse();
}
function interactNearest() {
  if (!state.running || state.over || state.paused || state.inventoryOpen || state.serviceOpen || state.releaseDialogueOpen) return false;
  if (state.jail && state.jail.left <= 0) {
    const releaseGuard = people.filter(p => p.releaseGuard && p.facility === state.facility)
      .sort((a, b) => dist(a, player) - dist(b, player))[0];
    if (releaseGuard && dist(releaseGuard, player) <= 5.2) { openReleaseDialogue(); return true; }
  }
  const npc = nearestService();
  if (!npc) return false;
  if (npc.cityNpc) return interactCityNPC(npc);
  if (npc.privateConsole) { openService('storageCash', npc); return true; }
  if (npc.clerk) { npc.yaw = Math.atan2(player.x - npc.x, player.z - npc.z); npc.fig.root.rotation.y = npc.yaw; openService('shop', npc); return true; }
  if (npc.donutGuard) { openService('donut', npc); return true; }
  if (npc.dealer) { openService('dealer', npc); return true; }
  if (npc.recruiter) {
    if (state.facility !== 'PRISON') return toast('GANGS ARE ONLY FOUND IN PRISON');
    openGangRecruitment(npc);
    return true;
  }
  return false;
}
function bribeForTeleporter(place) {
  const key = place.toLowerCase(), id = key + '_teleporter', cost = place === 'JAIL' ? 1000 : 10000;
  if (bag.items[id] > 0) return toast('YOU ALREADY OWN THAT TELEPORTER ITEM');
  if (state.cash < cost) return toast('YOU NEED $' + cost);
  if (!addBagItem(id, 1)) return toast('BAG FULL · MAKE ROOM FIRST');
  addCash(-cost); state.teleporters[key] = true;
  closeService(); updateFacilityPanel(); updateHud(); renderBag(); saveGame();
  toast(place + ' TELEPORTER ITEM ADDED TO BAG');
}
function renderStock() {
  $('serviceButtons').innerHTML = DEALERS[state.dealer].stock.map(o => {
    const owned = o.item && BAG_ITEMS[o.item].weapon && bag.items[o.item] > 0;
    return `<button class="service-option" data-service-action="buy-${o.id}" ${owned || state.cash < o.cost ? 'disabled' : ''}>${o.item ? `<img class="service-item-img" src="${BAG_ITEMS[o.item].image}" alt="">${BAG_ITEMS[o.item].illegal ? '<b class="service-illegal">ILLEGAL</b>' : ''}` : ''}<span class="service-option-name">${o.name}</span><span>${owned ? 'OWNED' : '$' + o.cost.toLocaleString('en-US')}</span></button>`;
  }).join('');
}
function buyFromDealer(id) {
  if (state.facility !== 'PRISON') return toast('DEALERS ONLY TRADE INSIDE PRISON');
  const o = DEALERS[state.dealer].stock.find(x => x.id === id);
  if (!o) return;
  if (state.cash < o.cost) return toast('NOT ENOUGH CASH');
  if (o.item && !addBagItem(o.item, 1)) return toast('BAG FULL · MAKE ROOM FIRST');
  if (o.give) o.give();
  addCash(-o.cost); renderBag(); updateHud(); renderStock(); saveGame();
  toast(o.name + ' ADDED TO BAG');
}
$('serviceButtons').addEventListener('click', e => {
  const button = e.target.closest('[data-service-action]');
  if (!button || button.disabled) return;
  const action = button.dataset.serviceAction;
  if (action === 'quest-accept') acceptMissionOffer();
  if (action === 'quest-decline') declineMissionOffer();
  if (action === 'gang-trial-start') beginGangTrial(state.gangRecruitName);
  if (action === 'gang-recruit-cancel') closeService();
  if (action === 'gang-leave') { state.gang = null; saveGame(); closeService(); updateHud(); toast('YOU LEFT YOUR GANG'); }
  if (action.startsWith('home-')) { runApartmentFurnitureAction(action); return; }
  if (action === 'property-close') closeService();
  if (action === 'property-room-customizer') renderApartmentCustomizer(state.currentRooftopApartmentId, 'wallpaper');
  if (action.startsWith('decor-tab-')) renderApartmentCustomizer(state.currentRooftopApartmentId, action.slice('decor-tab-'.length));
  if (action.startsWith('decor-apply-')) purchaseApartmentDecor(action.slice('decor-apply-'.length));
  if (action === 'decor-back') { const home = getRooftopApartment(state.currentRooftopApartmentId); if (home) renderRooftopProperty(home); else closeService(); }
  if (action === 'property-furniture-shop') renderFurnitureCatalogue(state.currentRooftopApartmentId);
  if (action === 'furniture-finish-shop') { const home = getRooftopApartment(state.currentFurnitureApartmentId); if (home) renderRooftopProperty(home); else closeService(); }
  if (action.startsWith('furniture-buy-')) purchaseFurnitureAndPlace(action.slice('furniture-buy-'.length));
  if (action.startsWith('furniture-place-')) placeOwnedFurniture(action.slice('furniture-place-'.length));
  if (action.startsWith('property-storage-')) openApartmentStorage(action.slice('property-storage-'.length));
  if (action === 'property-box-close') { const home = getRooftopApartment(state.currentApartmentBoxId); if (home) { state.currentServiceKind = 'rooftopProperty'; renderRooftopProperty(home); return; } closeService(); }
  if (action === 'property-box-deposit' || action === 'property-box-withdraw' || action.startsWith('property-box-store-') || action.startsWith('property-box-take-')) useApartmentStorageAction(action);
  if (action.startsWith('property-buy-')) buyRooftopProperty(action.slice('property-buy-'.length));
  if (action.startsWith('property-upgrade-')) upgradeRooftopProperty(action.slice('property-upgrade-'.length));
  if (action.startsWith('property-collect-')) collectRooftopPropertyRent(action.slice('property-collect-'.length));
  if (action.startsWith('property-enter-')) enterRooftopProperty(action.slice('property-enter-'.length));
  if (action.startsWith('property-exit-')) exitRooftopProperty(action.slice('property-exit-'.length));
  if (action === 'bribe-jail') bribeForTeleporter('JAIL');
  if (action === 'bribe-prison') bribeForTeleporter('PRISON');
  if (action.startsWith('buy-')) buyFromDealer(action.slice(4));
  if (action.startsWith('shop-')) useShop(action.slice(5));
  if (action.startsWith('storage-')) useStorageAction(action);
  if (action.startsWith('bank-remote-')) useRemoteBankAction(action);
  if (action.startsWith('city-')) handleCityServiceAction(action);
});

$('furnitureRotateBtn').addEventListener('click', rotateFurniturePreview);
$('furniturePickBtn').addEventListener('click', pickUpFurnitureAtCrosshair);
$('furnitureFinishBtn').addEventListener('click', () => finishFurnitureEditing(true));

// ---------- HUD ----------
$('stars').innerHTML = '<span>★</span>'.repeat(5);
const starEls = [...$('stars').children];
function updateHud() {
  ensureDailyState();
  updateBagBadge(); updateFacilityPanel(); updateCareerHud(); updateWeatherHud();
  $('cash').textContent = '$' + Math.floor(state.cash);
  $('healthBar').style.width = clamp(player.hp, 0, 100) + '%';
  $('armorBar').style.width = clamp(player.armor, 0, 100) + '%';
  const t = !player.car && player.weapon > 0 && aimPoint();
  $('crosshair').style.color = t && people.some(p => !p.invulnerable && p.hp > 0 && zone(p, t.x, t.y, t.z) === 'head') ? '#ff2448' : '#7ff3ff';
  $('dark').classList.toggle('hidden', !state.dark); $('darkCount').textContent = state.dark + 'x';
  starEls.forEach((s, i) => s.classList.toggle('on', i < state.wanted));
  if (player.car) $('carBar').style.width = clamp(player.car.hp / player.car.maxHp * 100, 0, 100) + '%';
  const m = state.mission;
  if (player.heli) {
    $('missionTitle').textContent = 'CIVILIAN HELICOPTER';
    $('missionText').textContent = 'W/S FLY · A/D TURN · SPACE ASCEND · CTRL DESCEND · SHIFT FAST · LAND BEFORE EXITING';
    $('missionTimer').textContent = 'ALTITUDE · ' + Math.max(0, Math.round(player.heli.y - 1)) + ' m';
    return;
  }
  if (state.inPST) {
    $('missionTitle').textContent = 'PRIVATE STORAGE';
    const storageShelf = nearestPrivateStorageShelf();
    const storageRobot = nearestService();
    $('missionText').textContent = storageShelf ? 'PRESS E · OPEN PERSONAL ITEM SHELVES' : storageRobot && storageRobot.privateConsole ? 'PRESS E AT THE ROBOT · DEPOSIT OR WITHDRAW CASH' : 'Your safe dimension · visit the robot for cash or the shelves for items.';
    $('missionTimer').textContent = 'STORED $' + Math.floor((state.privateStorage && state.privateStorage.cash) || 0).toLocaleString('en-US');
    return;
  }
  if (state.facility) {
    if (state.gangTrial) {
      $('missionTitle').textContent = 'GANG INITIATION · ' + state.gangTrial.gangName;
      $('missionText').textContent = 'VISIT MEET-UP POINT ' + (state.gangTrial.index + 1) + ' / ' + state.gangTrial.points.length;
      $('missionTimer').textContent = Math.ceil(state.gangTrial.time) + 's LEFT';
      if (state.jail) updateFacilityPanel();
      return;
    }
    const facilityName = state.facility === 'PRISON' ? 'PRISON' : 'JAIL';
    $('missionTitle').textContent = facilityName + (state.facility === 'PRISON' && state.gang ? ' · ' + state.gang : '');
    $('missionText').textContent = state.jail
      ? (state.jail.left > 0 ? (state.facility === 'PRISON' ? 'Serve your sentence. E near a recruiter, dealer or the donut guard.' : 'Serve your sentence. Follow the guards and wait for release.') : 'Sentence complete. E near the release guard to leave.')
      : (state.facility === 'PRISON' ? 'E near gang recruiters, dealers or the donut guard.' : 'Jail visitor area · E near guards to interact.');
    const service = nearestService();
    if (service) $('missionText').textContent = 'PRESS E · ' + (service.donutGuard ? 'BIGGEST DONUT GUARD' : service.recruiter ? 'JOIN ' + service.gangName : DEALERS[service.dealer].title);
    if (state.guardAlert) $('missionText').textContent = 'FACILITY ALERT · ALL GUARDS ARE RESPONDING';
    const left = Math.ceil(state.jail ? state.jail.left : 0);
    $('missionTimer').textContent = state.jail ? (Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') + ' left') : 'VISITOR';
    return;
  }
  if (state.cityEvent) {
    const event = CITY_EVENTS[state.cityEvent.id];
    $('missionTitle').textContent = event ? event.title : 'CITY EVENT';
    $('missionText').textContent = event ? `CHECKPOINT ${state.cityEvent.index + 1} / ${event.points.length} · ${event.desc}` : 'Complete the active city event.';
    $('missionTimer').textContent = Math.ceil(state.cityEvent.time) + 's LEFT';
    return;
  }
  const shop = nearestService();
  if (shop && shop.cityNpc) {
    $('missionTitle').textContent = cityNpcTitle(shop);
    $('missionText').textContent = 'PRESS E · ' + cityNpcPrompt(shop);
    $('missionTimer').textContent = 'KAIRO TIME · ' + cityClockLabel();
    return;
  }
  if (shop) {
    $('missionTitle').textContent = SHOPS[shop.shop].title;
    $('missionText').textContent = 'PRESS E TO TALK TO THE SHOP CLERK';
    $('missionTimer').textContent = 'BANK $' + state.bank;
    return;
  }
  $('missionTitle').textContent = m ? m.title : 'FREE ROAM';
  $('missionText').textContent = m ? m.text : 'Visit Juno at the City Event Desk to accept a street job.';
  $('missionTimer').textContent = m ? Math.ceil(m.time) + 's LEFT' : 'FREE ROAM';
}
const map = $('map').getContext('2d');
function drawMap() {
  const k = 0.65;
  map.fillStyle = '#06324a'; map.fillRect(0, 0, 180, 180);
  map.save(); map.translate(90, 90); map.rotate(state.yaw); map.scale(k, k); map.translate(-player.x, -player.z);
  map.fillStyle = '#c9ad76'; map.fillRect(-ISLAND, -ISLAND, ISLAND * 2, ISLAND * 2);
  map.fillStyle = '#1b2440'; map.fillRect(-BEACH, -BEACH, BEACH * 2, BEACH * 2);
  map.fillStyle = '#06324a';
  CANALS_X.forEach(c => map.fillRect(c - 12, -ISLAND, 24, ISLAND * 2));
  CANALS_Z.forEach(c => map.fillRect(-ISLAND, c - 12, ISLAND * 2, 24));
  map.fillStyle = '#56648c';
  ROADS.forEach(r => { map.fillRect(r - 6, -328, 12, 656); map.fillRect(-328, r - 6, 656, 12); });
  const dot = (x, z, color, r) => { map.fillStyle = color; map.beginPath(); map.arc(x, z, r, 0, 7); map.fill(); };
  interiors.forEach(o => dot((o.minX + o.maxX) / 2, (o.minZ + o.maxZ) / 2, SHOPS[o.kind].color, 6));
  cityNpcs.forEach(npc => dot(npc.x, npc.z, npc.role === 'business' ? '#5dffb0' : npc.role === 'events' ? '#ff2e93' : npc.role === 'transit' ? '#25e6ff' : '#ffcf5a', 3));
  cars.forEach(c => { if (c !== player.car) dot(c.x, c.z, c.type === 'patrol' ? '#35a0ff' : '#c8d2ea', 4); });
  officers().forEach(o => dot(o.x, o.z, '#35a0ff', 3));
  pickups.forEach(p => { if (p.wait <= 0) dot(p.x, p.z, '#4dff9a', 3); });
  if (typeof CIVIL_HELIPAD !== 'undefined') dot(CIVIL_HELIPAD.x, CIVIL_HELIPAD.z, '#25e6ff', 5);
  if (state.mission && beacon.visible) {
    const dx = beacon.position.x - player.x, dz = beacon.position.z - player.z, f = Math.min(1, 120 / (Math.hypot(dx, dz) || 1));
    dot(player.x + dx * f, player.z + dz * f, '#25e6ff', 9);
  }
  if (state.cityEvent) {
    const event = CITY_EVENTS[state.cityEvent.id], point = event && event.points[state.cityEvent.index];
    if (point) dot(point.x, point.z, '#5dffb0', 6);
  }
  map.restore();
  map.save(); map.translate(90, 90); map.rotate(angleDiff(state.yaw + Math.PI, player.yaw));
  map.fillStyle = '#fff'; map.beginPath(); map.moveTo(0, -9); map.lineTo(6, 7); map.lineTo(-6, 7); map.fill();
  map.restore();
}

// ---------- input ----------
const touchDevice = matchMedia('(pointer: coarse)').matches;
function lockMouse() {
  if (touchDevice || !renderer.domElement.requestPointerLock) return;
  try { const r = renderer.domElement.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* drag to look instead */ }
}
function release() { Object.keys(keys).forEach(k => { keys[k] = false; }); player.fire = false; state.aim = false; }
function setPause(p) {
  if (!state.running || state.over) return;
  state.paused = p; release(); audio.mute(p); $('pauseScreen').classList.toggle('hidden', !p);
  if (p) { if (document.pointerLockElement) document.exitPointerLock(); } else lockMouse();
}
function setWeapon(i) {
  const index = ((i % WEAPONS.length) + WEAPONS.length) % WEAPONS.length;
  if (!hasBagWeapon(index)) return toast(WEAPONS[index].name + ' NOT IN BAG');
  const itemId = WEAPON_ITEM_IDS[index], slot = itemId ? bag.hotbar.indexOf(itemId) : -1;
  if (index === 0) { /* fists: stay on the current slot only if it isn't a gun */ const cur = bag.hotbar[selectedHotbar]; if (cur && BAG_ITEMS[cur] && BAG_ITEMS[cur].weapon) { const empty = bag.hotbar.findIndex(v => !v); if (empty >= 0) selectedHotbar = empty; } }
  else if (slot >= 0) selectedHotbar = slot;
  else assignBagItemToSlot(itemId, selectedHotbar);
  renderHotbar(); updateHud();
}
function cycleWeapon(direction = 1) {
  for (let step = 1; step <= WEAPONS.length; step++) {
    const index = (player.weapon + direction * step + WEAPONS.length * 2) % WEAPONS.length;
    if (hasBagWeapon(index)) return setWeapon(index);
  }
}
addEventListener('keydown', e => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ControlLeft', 'ControlRight'].includes(e.code)) e.preventDefault();
  if (e.code === 'Tab') {
    e.preventDefault();
    if (!state.running || state.over || state.creating) return;
    if (state.inventoryOpen) closeBag(); else if (!state.serviceOpen) openBag();
    return;
  }
  if (!state.running || state.over || state.creating) return;
  if (state.furnitureEditMode) {
    if (e.code === 'Escape') { e.preventDefault(); finishFurnitureEditing(true); return; }
    if (e.repeat) return;
    if (e.code === 'KeyR') { rotateFurniturePreview(); return; }
    if (e.code === 'KeyF') { pickUpFurnitureAtCrosshair(); return; }
    return;
  }
  if (state.inventoryOpen) {
    if (e.code === 'Escape' || e.code === 'KeyE') closeBag();
    else if (/^Digit[1-9]$/.test(e.code) && bagSelected) assignBagItemToSlot(bagSelected, Number(e.code.slice(5)) - 1, bagSelectedSlot ?? -1);
    return;
  }
  if (state.careerOpen) {
    if (e.code === 'Escape' || e.code === 'KeyE') closeCareer();
    return;
  }
  if (e.code === 'KeyC' && !e.repeat && !state.paused && !state.serviceOpen && !state.inventoryOpen) return openCareer();
  if (e.code === 'KeyN' && !e.repeat && !state.paused && !state.serviceOpen && !state.inventoryOpen) return cycleWeather();
  if (state.serviceOpen) {
    if (e.code === 'Escape') closeService();
    return;
  }
  if (state.releaseDialogueOpen) return;
  if (e.code === 'KeyP' && !e.repeat && !state.paused) return cycleCameraMode();
  if (e.code === 'Escape' && !e.repeat) { e.preventDefault(); return setPause(true); }
  if (state.paused) return;
  keys[e.code] = true;
  if (e.repeat) return;
  if (e.code === 'KeyE' || e.code === 'KeyF') interact();
  if (e.code === 'KeyR') audio.cycle();
    if (e.code === 'F3') { e.preventDefault(); showFps = !showFps; $('fps').classList.toggle('hidden', !showFps); }
  if (e.code === 'KeyG') gfx.toggle();
  if (e.code === 'KeyQ') cycleWeapon(1);
  if (/^Digit[1-9]$/.test(e.code)) selectHotbarSlot(Number(e.code.slice(5)) - 1);
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', release);
let drag = null, pinch = 0;
const fingers = new Map();
const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
const canvas = renderer.domElement;
function turnView(dx, dy) {
  const k = camera.fov / 65 || 1;
  const sens = (window.NT.settings && window.NT.settings.sens) || 1;
  state.yaw -= dx * 0.0028 * k * sens; state.pitch = clamp(state.pitch + dy * 0.0022 * k * sens, -Math.PI / 2, Math.PI / 2); state.lookIdle = 0;
}
canvas.addEventListener('pointerdown', e => {
  audio.init();
  if (state.furnitureEditMode && e.pointerType !== 'mouse') { e.preventDefault(); placeFurniturePreview(); return; }
  if (e.pointerType === 'mouse') {
    if (state.creating) lockMouse(); // capture the cursor while turning the character
    else if (document.pointerLockElement !== canvas) lockMouse();
  } else {
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) { drag = null; pinch = spread(); return; }
  }
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
});
// mouse events (not pointer events) so left click still fires while right click is held
canvas.addEventListener('mousedown', e => {
  if (state.furnitureEditMode) {
    e.preventDefault();
    if (e.button === 0) placeFurniturePreview();
    else if (e.button === 2) rotateFurniturePreview();
    return;
  }
  if (e.button === 0) player.fire = true;
  if (e.button === 2) state.aim = true;
});
addEventListener('mouseup', e => {
  if (e.button === 0) player.fire = false;
  if (e.button === 2) state.aim = false;
});
canvas.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('pointercancel', e => { fingers.delete(e.pointerId); drag = null; });
addEventListener('pointerup', e => { if (state.creating && document.pointerLockElement === canvas) document.exitPointerLock(); fingers.delete(e.pointerId); if (e.pointerType !== 'mouse') player.fire = false; if (drag && drag.id === e.pointerId) drag = null; });
addEventListener('pointermove', e => {
  if (state.creating) { if (document.pointerLockElement === canvas) spin += e.movementX * 0.012; else if (drag && drag.id === e.pointerId) { spin += (e.clientX - drag.x) * 0.012; drag.x = e.clientX; } return; }
  if (!state.running || state.paused) return;
  if (fingers.has(e.pointerId)) {
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) { pinch = spread(); return; }
  }
  if (document.pointerLockElement === canvas) turnView(e.movementX, e.movementY);
  else if (drag && drag.id === e.pointerId) { turnView((e.clientX - drag.x) * 1.8, (e.clientY - drag.y) * 1.8); drag.x = e.clientX; drag.y = e.clientY; }
});
// Mouse wheel cycles the nine hotbar slots; the camera no longer zooms.
addEventListener('wheel', e => {
  if (!state.running || state.paused || state.creating || state.inventoryOpen || state.serviceOpen) return;
  e.preventDefault();
  const direction = e.deltaY > 0 ? 1 : -1;
  selectHotbarSlot((selectedHotbar + direction + HOTBAR_SIZE) % HOTBAR_SIZE);
}, { passive: false });
['gesturestart', 'gesturechange', 'dblclick'].forEach(n => document.addEventListener(n, e => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
let wasLocked = false;
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  if (wasLocked && !locked && !state.paused && !state.creating) setPause(true);
  wasLocked = locked;
});
document.querySelectorAll('[data-key]').forEach(b => {
  const set = v => e => { e.preventDefault(); audio.init(); keys[b.dataset.key] = v; };
  b.addEventListener('pointerdown', set(true));
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => b.addEventListener(n, set(false)));
});
const click = (id, fn) => $(id).addEventListener('click', e => { e.currentTarget.blur(); fn(); });
click('carBtn', useCar);
if ($('talkBtn')) click('talkBtn', () => { if (!promptTarget()) toast('NO ONE CLOSE ENOUGH TO INTERACT WITH'); else interact(); });
click('radioBtn', () => audio.cycle());
$('musicVol').oninput = e => { audio.vol.music = e.target.value / 100; audio.mute(!!audio.muted); };
$('sfxVol').oninput = e => { audio.vol.sfx = e.target.value / 100; if (audio.ctx) audio.sfx.gain.value = audio.vol.sfx; };
click('bagBtn', openBag);
click('bagCloseBtn', closeBag);
click('bagDoneBtn', closeBag);
click('careerBtn', openCareer);
click('careerCloseBtn', closeCareer);
click('careerDoneBtn', closeCareer);
$('contractList').addEventListener('click', e => {
  const button = e.target.closest('[data-claim-contract]');
  if (button && !button.disabled) claimContract(button.dataset.claimContract);
});
$('dailyChallengeList').addEventListener('click', e => {
  const button = e.target.closest('[data-claim-daily]');
  if (button && !button.disabled) claimDailyChallenge(button.dataset.claimDaily);
});
$('milestoneList').addEventListener('click', e => {
  const button = e.target.closest('[data-claim-milestone]');
  if (button && !button.disabled) claimMilestone(button.dataset.claimMilestone);
});
click('weatherBtn', cycleWeather);
click('serviceCloseBtn', closeService);
click('releaseLeaveBtn', () => closeReleaseDialogue(false));
click('releaseStayBtn', () => closeReleaseDialogue(true));
click('earlyBailBtn', payBail);
click('cityReturnBtn', returnToCity);
click('teleportJailBtn', () => teleportFacility('JAIL'));
click('teleportPrisonBtn', () => teleportFacility('PRISON'));

click('pauseBtn', () => setPause(true));
click('resumeBtn', () => setPause(false));
click('restartBtn', () => { if (state.jail) { setPause(false); return toast('NO LEAVING BEFORE YOUR TIME IS UP'); } addCash(-100); respawn(); });
click('respawnBtn', respawn);
click('verdictBtn', () => verdict(Number($('paySlider').value) || 0));
click('jailBtn', () => verdict(0));
function resumeSave() {
  if (state.court) return showCourt();
  if (state.jail) return enterJail();
  if (state.facility) return enterFacility(state.facility, { silent: true });
  lockMouse(); toast('WELCOME BACK, ' + look.name.toUpperCase());
}
click('playBtn', () => {
  audio.init();
  const d = cloudSave;
  if (!d) return openCreator(true);
  loadGame(d);
  if (!username) return openCreator(false, true); // older saves must claim a username first
  look.name = username;
  state.running = true; audio.mute(false);
  $('startScreen').classList.add('hidden'); $('hud').classList.remove('hidden');
  resumeSave();
});
click('googleBtn', signIn);
click('charBtn', () => openCreator(false));
click('doneBtn', confirmCreator);
click('cancelBtn', () => closeCreator(false));
click('randomBtn', () => {
  Object.values(TABS).flat().forEach(([key, , o]) => {
    look[key] = typeof o === 'string' ? pick(o.split(',')) : typeof o[0] === 'number' ? Math.round(rand(o[0], o[1])) : pick(o);
  });
  dressHero(); renderCreator();
});

// ---------- character ----------
const DEFAULT_LOOK = { name: 'ROOK', skin: '#ffe0c8', height: 100, build: 100, head: 'Round', eyes: 'Normal', eyeColor: '#2b6cff', mouth: 'Smile',
  hair: 'Spiky', hairColor: '#4a2c1c', beard: 'None', hat: 'None', hatColor: '#ff2e93', top: 'Jacket', topColor: '#25e6ff', accent: '#ff2e93',
  bottom: 'Jeans', bottomColor: '#1d2a50', shoes: 'Sneakers', shoeColor: '#f2f5ff', gloves: 'None', gloveColor: '#222a44', back: 'None', backColor: '#8d5bff' };
const SKINS = ['#ffe0c8', '#f6cfae', '#f1c27d', '#d9a066', '#c68642', '#8d5524', '#5c3a21', '#7fd6a0', '#9db4ff', '#d9a0ff'];
const DYES = ['#f2f5ff', '#9aa3b8', '#17171f', '#4a2c1c', '#e8c06a', '#ff3b3b', '#ff8a2a', '#ffd23d', '#4dff9a', '#1f8f78', '#25e6ff', '#2b6cff', '#1d2a50', '#8d5bff', '#ff2e93', '#ffb3d1'];
const TABS = {
  Body: [['skin', 'Skin', SKINS], ['height', 'Height', [85, 118]], ['build', 'Build', [75, 135]], ['head', 'Head shape', 'Round,Square,Wide']],
  Face: [['eyes', 'Eyes', 'Normal,Big,Sleepy,Glasses,Shades,Visor,Eyepatch'], ['eyeColor', 'Eye color', DYES], ['mouth', 'Mouth', 'Smile,Flat,Open,Mask'], ['beard', 'Facial hair', 'None,Mustache,Goatee,Full']],
  Hair: [['hair', 'Style', 'Bald,Short,Spiky,Mohawk,Long,Ponytail,Afro,Bun,Pigtails,Fringe'], ['hairColor', 'Hair color', DYES], ['hat', 'Headwear', 'None,Cap,Beanie,Top hat,Headphones,Hood,Crown,Horns,Cat ears'], ['hatColor', 'Headwear color', DYES]],
  Clothes: [['top', 'Top', 'Tee,Jacket,Hoodie,Tank,Suit,Stripes,Armor'], ['topColor', 'Top color', DYES], ['accent', 'Detail color', DYES], ['bottom', 'Bottom', 'Jeans,Shorts,Skirt,Cargo'], ['bottomColor', 'Bottom color', DYES]],
  Extras: [['shoes', 'Shoes', 'Sneakers,Boots,Neon,Barefoot'], ['shoeColor', 'Shoe color', DYES], ['gloves', 'Gloves', 'None,Gloves'], ['gloveColor', 'Glove color', DYES], ['back', 'On your back', 'None,Backpack,Cape,Katana,Jetpack,Wings'], ['backColor', 'Back item color', DYES]]
};
const headGeo = new THREE.SphereGeometry(0.29, 18, 14);
function makeCharacter(l) {
  const root = new THREE.Group(), col = c => lit(parseInt(c.slice(1), 16)), lamp = c => glow(parseInt(c.slice(1), 16));
  const skin = col(l.skin), top = col(l.topColor), acc = col(l.accent), bot = col(l.bottomColor), shoe = col(l.shoeColor), hair = col(l.hairColor), hat = col(l.hatColor), back = col(l.backColor);
  const b = (w, h, d, m, x, y, z, p = root) => soft(w, h, d, m, x, y, z, p);
  contactShadow(1.5, 1.5, root);
  const ball = (r, m, x, y, z) => { const s = new THREE.Mesh(headGeo, m); s.scale.setScalar(r / 0.29); s.position.set(x, y, z); s.castShadow = true; root.add(s); return s; };
  // torso
  b(0.75, 0.9, 0.42, l.top === 'Tank' ? skin : top, 0, 1.45, 0);
  if (l.top === 'Tank') b(0.6, 0.82, 0.45, top, 0, 1.41, 0);
  if (l.top === 'Jacket') { b(0.22, 0.86, 0.04, acc, 0, 1.45, 0.22); b(0.8, 0.12, 0.47, acc, 0, 1.06, 0); }
  if (l.top === 'Hoodie') { b(0.45, 0.22, 0.05, acc, 0, 1.2, 0.22); b(0.55, 0.28, 0.22, top, 0, 1.82, -0.28); }
  if (l.top === 'Suit') { b(0.28, 0.5, 0.04, lit(0xf2f5ff), 0, 1.64, 0.22); b(0.09, 0.5, 0.05, acc, 0, 1.6, 0.23); }
  if (l.top === 'Stripes') [1.2, 1.45, 1.7].forEach(y => b(0.77, 0.09, 0.44, acc, 0, y, 0));
  if (l.top === 'Armor') { b(0.66, 0.5, 0.12, acc, 0, 1.58, 0.22); [-0.46, 0.46].forEach(x => b(0.34, 0.2, 0.46, acc, x, 1.88, 0)); b(0.14, 0.14, 0.03, lamp(l.eyeColor), 0, 1.6, 0.29); }
  b(0.77, 0.1, 0.44, lit(0x15161f), 0, 1.02, 0);
  // head and face
  if (l.head === 'Square') b(0.52, 0.54, 0.5, skin, 0, 2.2, 0);
  else ball(0.29, skin, 0, 2.2, 0).scale.x = l.head === 'Wide' ? 1.16 : 1;
  const eye = lamp(l.eyeColor), dark = lit(0x11131c);
  [-0.11, 0.11].forEach(x => {
    if (l.eyes === 'Visor') return;
    const big = l.eyes === 'Big' ? 1.6 : 1, h = l.eyes === 'Sleepy' ? 0.025 : 0.065 * big;
    b(0.09 * big, h + 0.02, 0.02, lit(0xffffff), x, 2.24, 0.275);
    b(0.045 * big, h, 0.02, eye, x, 2.24, 0.29);
    if (l.eyes === 'Glasses') { b(0.17, 0.02, 0.02, dark, x, 2.31, 0.32); b(0.17, 0.02, 0.02, dark, x, 2.17, 0.32); [-0.08, 0.08].forEach(o => b(0.02, 0.15, 0.02, dark, x + o, 2.24, 0.32)); }
    if (l.eyes === 'Shades') b(0.19, 0.11, 0.04, dark, x, 2.25, 0.31);
  });
  if (l.eyes === 'Shades' || l.eyes === 'Glasses') b(0.07, 0.025, 0.03, dark, 0, 2.27, 0.32);
  if (l.eyes === 'Visor') b(0.5, 0.12, 0.1, eye, 0, 2.24, 0.26);
  if (l.eyes === 'Eyepatch') { b(0.15, 0.13, 0.04, dark, 0.11, 2.24, 0.31); b(0.56, 0.025, 0.54, dark, 0, 2.31, 0); }
  b(0.06, 0.08, 0.06, skin, 0, 2.16, 0.29);
  if (l.mouth === 'Mask') b(0.44, 0.2, 0.12, acc, 0, 2.06, 0.23);
  else {
    const open = l.mouth === 'Open';
    b(open ? 0.1 : 0.15, open ? 0.08 : 0.025, 0.03, lit(0x8a2f3c), 0, 2.06, 0.265);
    if (l.mouth === 'Smile') [-0.085, 0.085].forEach(x => b(0.035, 0.025, 0.03, lit(0x8a2f3c), x, 2.08, 0.262));
  }
  if (l.beard === 'Mustache' || l.beard === 'Full') b(0.22, 0.045, 0.05, hair, 0, 2.11, 0.29);
  if (l.beard === 'Goatee' || l.beard === 'Full') b(0.15, 0.11, 0.1, hair, 0, 1.97, 0.23);
  if (l.beard === 'Full') { b(0.42, 0.13, 0.2, hair, 0, 1.99, 0.14); [-0.26, 0.26].forEach(x => b(0.06, 0.24, 0.2, hair, x, 2.1, 0.08)); }
  // hair
  const covered = ['Hood', 'Beanie', 'Top hat'].includes(l.hat);
  if (l.hair !== 'Bald') {
    if (l.hair !== 'Mohawk' && l.hair !== 'Afro') { b(0.57, 0.15, 0.55, hair, 0, 2.45, -0.02); b(0.57, 0.3, 0.14, hair, 0, 2.3, -0.24); }
    if (l.hair === 'Spiky' && !covered) for (let x = -0.18; x <= 0.2; x += 0.18) for (let z = -0.17; z <= 0.18; z += 0.17) b(0.1, 0.2, 0.1, hair, x, 2.56, z).rotation.z = -x * 1.6;
    if (l.hair === 'Mohawk' && !covered) for (let z = -0.22; z <= 0.23; z += 0.11) b(0.1, 0.3 - Math.abs(z) * 0.5, 0.1, hair, 0, 2.57, z);
    if (l.hair === 'Long') { b(0.62, 0.75, 0.16, hair, 0, 2.05, -0.27); [-0.3, 0.3].forEach(x => b(0.09, 0.6, 0.34, hair, x, 2.12, -0.07)); }
    if (l.hair === 'Ponytail') { ball(0.13, hair, 0, 2.35, -0.36); b(0.15, 0.55, 0.14, hair, 0, 2.03, -0.43).rotation.x = 0.25; }
    if (l.hair === 'Afro' && !covered) { ball(0.4, hair, 0, 2.48, -0.09); [-0.27, 0.27].forEach(x => ball(0.19, hair, x, 2.34, -0.1)); }
    if (l.hair === 'Bun' && !covered) ball(0.16, hair, 0, 2.62, -0.1);
    if (l.hair === 'Pigtails') [-0.39, 0.39].forEach(x => { ball(0.14, hair, x, 2.3, -0.08); b(0.13, 0.4, 0.13, hair, x * 1.08, 2.03, -0.08); });
    if (l.hair === 'Fringe') { b(0.5, 0.13, 0.08, hair, 0.03, 2.38, 0.26).rotation.z = -0.18; b(0.09, 0.4, 0.4, hair, -0.29, 2.22, -0.03); }
  }
  // headwear
  if (l.hat === 'Cap') { b(0.6, 0.17, 0.58, hat, 0, 2.52, -0.02); b(0.42, 0.05, 0.28, hat, 0, 2.45, 0.38); }
  if (l.hat === 'Beanie') { b(0.6, 0.24, 0.58, hat, 0, 2.52, -0.02); ball(0.09, acc, 0, 2.7, -0.02); }
  if (l.hat === 'Top hat') { b(0.8, 0.05, 0.8, hat, 0, 2.5, 0); b(0.48, 0.48, 0.48, hat, 0, 2.76, 0); b(0.5, 0.08, 0.5, acc, 0, 2.57, 0); }
  if (l.hat === 'Headphones') { b(0.66, 0.07, 0.1, hat, 0, 2.57, 0); [-0.32, 0.32].forEach(x => { b(0.06, 0.34, 0.08, hat, x, 2.42, 0); b(0.12, 0.22, 0.2, hat, x, 2.22, 0); }); }
  if (l.hat === 'Hood') { b(0.68, 0.12, 0.64, hat, 0, 2.54, -0.02); b(0.68, 0.64, 0.12, hat, 0, 2.22, -0.33); [-0.34, 0.34].forEach(x => b(0.08, 0.6, 0.55, hat, x, 2.23, -0.06)); }
  if (l.hat === 'Crown') { b(0.5, 0.1, 0.5, hat, 0, 2.55, 0); [-0.2, 0, 0.2].forEach(x => [-0.22, 0.22].forEach(z => b(0.09, 0.2, 0.06, hat, x, 2.68, z))); }
  if (l.hat === 'Horns') [-0.2, 0.2].forEach(x => b(0.09, 0.32, 0.09, hat, x, 2.6, 0).rotation.z = -x * 2.2);
  if (l.hat === 'Cat ears') [-0.19, 0.19].forEach(x => b(0.17, 0.17, 0.08, hat, x, 2.55, 0).rotation.z = Math.PI / 4);
  // back items
  if (l.back === 'Backpack') { b(0.56, 0.66, 0.3, back, 0, 1.45, -0.37); b(0.4, 0.25, 0.08, acc, 0, 1.3, -0.55); }
  if (l.back === 'Cape') b(0.74, 1.4, 0.05, back, 0, 1.18, -0.36).rotation.x = 0.14;
  if (l.back === 'Katana') { b(0.07, 1.35, 0.07, back, 0, 1.55, -0.3).rotation.z = 0.75; b(0.1, 0.34, 0.1, lit(0x15161f), -0.56, 2.15, -0.3).rotation.z = 0.75; }
  if (l.back === 'Jetpack') [-0.19, 0.19].forEach(x => { b(0.26, 0.7, 0.28, back, x, 1.48, -0.37); b(0.15, 0.14, 0.15, glow(0xff8a2a), x, 1.06, -0.37); });
  if (l.back === 'Wings') [-1, 1].forEach(s => [0, 1, 2].forEach(i => b(0.75 - i * 0.14, 0.14, 0.05, back, s * (0.55 - i * 0.06), 1.85 - i * 0.2, -0.32).rotation.z = s * (0.5 - i * 0.22)));
  // limbs
  const limb = (x, y) => { const p = new THREE.Group(); p.position.set(x, y, 0); root.add(p); return p; };
  const legs = [-0.2, 0.2].map(x => {
    const p = limb(x, 1), short = l.bottom === 'Shorts' || l.bottom === 'Skirt';
    if (short) { b(0.23, 1, 0.26, skin, 0, -0.5, 0, p); if (l.bottom === 'Shorts') b(0.26, 0.46, 0.29, bot, 0, -0.22, 0, p); }
    else b(0.25, 1, 0.28, bot, 0, -0.5, 0, p);
    if (l.bottom === 'Cargo') b(0.07, 0.24, 0.24, acc, Math.sign(x) * 0.15, -0.5, 0, p);
    if (l.shoes !== 'Barefoot') {
      const tall = l.shoes === 'Boots' ? 0.36 : 0.16;
      b(0.29, tall, 0.42, shoe, 0, -1 + tall / 2, 0.06, p);
      if (l.shoes === 'Neon') b(0.31, 0.05, 0.44, lamp(l.accent), 0, -0.97, 0.06, p);
    }
    return p;
  });
  if (l.bottom === 'Skirt') { b(0.82, 0.24, 0.5, bot, 0, 0.93, 0); b(0.92, 0.2, 0.58, bot, 0, 0.74, 0); }
  const arms = [-0.5, 0.5].map(x => {
    const p = limb(x, 1.85), sleeve = l.top === 'Tee' || l.top === 'Stripes' ? 0.3 : l.top === 'Tank' ? 0 : 0.84;
    b(0.2, 0.9, 0.23, skin, 0, -0.45, 0, p);
    if (sleeve) b(0.24, sleeve, 0.27, top, 0, -sleeve / 2, 0, p);
    if (l.gloves === 'Gloves') b(0.25, 0.26, 0.28, col(l.gloveColor), 0, -0.93, 0, p);
    return p;
  });
  const pistolProp = createWeaponProp('pistol'), smgProp = createWeaponProp('smg');
  [pistolProp, smgProp].forEach(prop => { prop.position.set(0, -0.96, 0.2); prop.rotation.x = 1.5; prop.scale.setScalar(0.72); arms[1].add(prop); });
  pistolProp.visible = false; smgProp.visible = false;
  root.scale.set(l.build / 100, l.height / 100, l.build / 100);
  scene.add(root);
  return { root, legs, arms, weaponProps: { pistol: pistolProp, smg: smgProp }, phase: 0 };
}
let look = { ...DEFAULT_LOOK }, hero = makeCharacter(look);
function dressHero() {
  const old = hero;
  scene.remove(old.root); hero = makeCharacter(look);
  hero.root.position.copy(old.root.position); hero.root.rotation.y = old.root.rotation.y;
}

// the creator shows your character on a platform floating high above the city
const STUDIO = { x: 0, y: 220, z: 0 };
const stage = new THREE.Group();
box(5, 0.3, 5, lit(0x252d55), 0, -0.2, 0, stage);
box(5.2, 0.08, 5.2, glow(0xff2e93), 0, -0.34, 0, stage);
const lamp1 = new THREE.PointLight(0xfff0e8, 0.9, 16); lamp1.position.set(2, 4, 4); stage.add(lamp1);
stage.position.set(STUDIO.x, STUDIO.y, STUDIO.z); stage.visible = false; scene.add(stage);
let tab = 'Body', spin = 0.3, before = null;
function renderCreator() {
  $('tabs').innerHTML = Object.keys(TABS).map(t => `<button data-tab="${t}" class="${t === tab ? 'on' : ''}">${t}</button>`).join('');
  $('options').innerHTML = TABS[tab].map(([key, label, o]) => {
    let body;
    if (typeof o === 'string') body = o.split(',').map(v => `<button data-key2="${key}" data-val="${v}" class="chip ${look[key] === v ? 'on' : ''}">${v}</button>`).join('');
    else if (typeof o[0] === 'number') body = `<input type="range" data-key2="${key}" min="${o[0]}" max="${o[1]}" value="${look[key]}">`;
    else body = o.map(c => `<button data-key2="${key}" data-val="${c}" class="swatch ${look[key] === c ? 'on' : ''}" style="background:${c}" aria-label="${c}"></button>`).join('') +
      `<input type="color" data-key2="${key}" value="${look[key]}" title="Any color">`;
    return `<div class="opt"><label>${label}</label><div>${body}</div></div>`;
  }).join('');
}
// ---------- globally unique usernames inside the existing users collection ----------
// Player profiles remain at users/{uid}. A second, tiny reservation document is
// stored in the SAME collection at users/nt_username_{usernameLower}; this is a
// deterministic uniqueness index, not a separate usernames collection.
// The reservation and profile are written atomically so two players cannot claim
// the same name at the same time.
const USERNAME_RULE = /^[A-Za-z0-9_]{3,14}$/;
const USERNAME_RESERVATION_PREFIX = 'nt_username_';
const usernameReservationRef = key => db.collection('users').doc(USERNAME_RESERVATION_PREFIX + key);
const nameMsg = t => { $('nameMsg').textContent = t || ''; };
let claiming = false;
async function claimUsername(name) {
  if (!user) throw new Error('not-signed-in');
  if (!USERNAME_RULE.test(name)) throw new Error('invalid-username');

  const key = name.toLowerCase();
  const profileRef = userRef();
  const newReservationRef = usernameReservationRef(key);

  await db.runTransaction(async transaction => {
    // All reads happen before the first write, as required by Firestore transactions.
    const profileSnapshot = await transaction.get(profileRef);
    const profileData = profileSnapshot.exists ? (profileSnapshot.data() || {}) : {};
    const oldKey = typeof profileData.usernameLower === 'string'
      ? profileData.usernameLower
      : (typeof profileData.username === 'string' ? profileData.username.toLowerCase() : '');

    const newReservationSnapshot = await transaction.get(newReservationRef);
    let oldReservationRef = null;
    let oldReservationSnapshot = null;
    if (oldKey && oldKey !== key) {
      oldReservationRef = usernameReservationRef(oldKey);
      oldReservationSnapshot = await transaction.get(oldReservationRef);
    }

    const existingReservation = newReservationSnapshot.exists
      ? (newReservationSnapshot.data() || {}) : null;
    if (existingReservation && existingReservation.ownerUid !== user.uid) {
      throw new Error('taken');
    }

    const createdAt = existingReservation && existingReservation.createdAt
      ? existingReservation.createdAt : firebase.firestore.FieldValue.serverTimestamp();

    // Reserve the normalized name and set the profile in the same atomic commit.
    transaction.set(newReservationRef, {
      kind: 'usernameReservation',
      ownerUid: user.uid,
      username: name,
      usernameLower: key,
      createdAt
    });
    transaction.set(profileRef, {
      username: name,
      usernameLower: key,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    // Release the player's previous name only when they own its reservation.
    if (oldReservationRef && oldReservationSnapshot && oldReservationSnapshot.exists) {
      const oldReservation = oldReservationSnapshot.data() || {};
      if (oldReservation.ownerUid === user.uid) transaction.delete(oldReservationRef);
    }
  });

  username = name;
  usernameLower = key;
}
async function confirmCreator() {
  if (claiming) return;
  const name = $('charName').value.trim();
  if (!USERNAME_RULE.test(name)) return nameMsg('USE 3-14 LETTERS, NUMBERS OR _');
  // Save the username directly on the signed-in user's private profile.
  if (name !== username || usernameLower !== name.toLowerCase()) {
    if (!user) return nameMsg('SIGN IN FIRST');
    claiming = true; $('doneBtn').disabled = $('cancelBtn').disabled = true; nameMsg('SAVING USERNAME…');
    try { await claimUsername(name); }
    catch (e) {
      console.error('username claim failed', e);
      return nameMsg(e.message === 'taken' ? 'THAT USERNAME IS ALREADY TAKEN'
        : e.code === 'permission-denied' ? 'COULD NOT SAVE NAME · CHECK FIRESTORE RULES'
        : 'COULD NOT SAVE NAME · TRY AGAIN');
    } finally { claiming = false; $('doneBtn').disabled = $('cancelBtn').disabled = false; }
    showAuthUi();
  }
  closeCreator(true);
}
function openCreator(isNew, claim = false) {
  before = { look: { ...look }, isNew, claim };
  state.creating = true; release(); audio.mute(true); stage.visible = true; spin = 0.3;
  ['startScreen', 'pauseScreen', 'hud'].forEach(id => $(id).classList.add('hidden'));
  $('creator').classList.remove('hidden'); nameMsg(claim ? 'CHOOSE A USERNAME (3–14 CHARACTERS)' : '');
  $('charName').value = username || (claim && USERNAME_RULE.test(look.name) ? look.name : '');
  $('doneBtn').textContent = isNew ? 'START GAME' : claim ? 'CONTINUE' : 'SAVE LOOK';
  if (document.pointerLockElement) document.exitPointerLock();
  renderCreator();
}
function closeCreator(keep) {
  state.creating = false; stage.visible = false; $('creator').classList.add('hidden');
  if (keep) look.name = username;
  else look = before.look;
  dressHero(); hero.root.visible = !player.car; hero.root.position.set(player.x, player.y, player.z);
  hero.legs.concat(hero.arms).forEach(p => { p.rotation.x = 0; });
  if ((before.isNew || before.claim) && !keep) return $('startScreen').classList.remove('hidden');
  $('hud').classList.remove('hidden');
  if (before.isNew) { state.running = true; audio.mute(false); lockMouse(); toast('WELCOME TO KAIRO ATOLL, ' + look.name.toUpperCase()); }
  else if (before.claim) { state.running = true; audio.mute(false); resumeSave(); }
  else { state.paused = true; $('pauseScreen').classList.remove('hidden'); }
  if (keep) saveGame();
}
function studioFrame(dt) {
  const tall = innerWidth < innerHeight || innerWidth < 760;
  hero.root.visible = true; hero.root.position.set(STUDIO.x, STUDIO.y, STUDIO.z); hero.root.rotation.y = spin;
  animatePerson(hero, dt, 0, false);
  const d = tall ? 11 : 6.2, half = d * Math.tan(camera.fov * Math.PI / 360);
  const shiftX = tall ? 0 : half * camera.aspect * 0.4, shiftY = tall ? half * 0.52 : 0;
  camera.position.set(shiftX, STUDIO.y + 1.6 - shiftY, d);
  camera.lookAt(shiftX, STUDIO.y + 1.4 - shiftY, 0);
}

// ---------- saving (username + private gameState in users/{uid}) ----------
const { auth, db } = window.NT;
let user = null, username = '', usernameLower = '', cloudSave = null, lastSaved = '', saving = false, savePending = false;
const userRef = () => db.collection('users').doc(user.uid);
function validSave(d) { return d && d.look && typeof d.look === 'object' ? d : null; }
async function fetchSave() {
  try {
    // This build uses only users/{uid}. There is deliberately no legacy
    // saves/{uid} import or migration path.
    const userDoc = await userRef().get();
    if (!userDoc.exists) return null;
    const data = userDoc.data() || {};
    return validSave(data.gameState);
  } catch (e) { console.error('load failed', e); throw e; }
}
function buildSave() {
  const inCar = !!player.car;
  const spot = inCar ? player.car : (inWater(player.x, player.z) || player.y > 0 ? player.safe : player);
  // the car you are in, or the one you last parked, is saved so it is still there when you come back
  const sv = player.car || (player.lastCar && player.lastCar.hp > 0 && cars.includes(player.lastCar) ? player.lastCar : null);
  const car = sv ? { type: sv.type, x: sv.x, z: sv.z, yaw: sv.yaw, hp: sv.hp, color: sv.color } : null;
  // all owned vehicles, in the car or parked anywhere in the city (newest 12)
  const owned = [...garage].filter(c => cars.includes(c) && !c.ai && c.hp > 0).slice(-12);
  const list = owned.map(c => ({ type: c.type, x: c.x, z: c.z, yaw: c.yaw, hp: c.hp, color: c.color, current: c === sv }));
  // JSON round trip drops undefined values, which Firestore rejects
  return JSON.parse(JSON.stringify({ look, bag, selectedHotbar, bank: state.bank, robReady: state.robReady, dark: state.dark, court: state.court, jail: state.jail, facility: state.facility, guardAlert: state.guardAlert, gang: state.gang, teleporters: state.teleporters, cash: state.cash, jobs: state.jobs, xp: state.xp, pickupsCollected: state.pickupsCollected, signalCores: state.signalCores, signalSetRewarded: state.signalSetRewarded, legend: state.legend, contractsClaimed: state.contractsClaimed, daily: state.daily, milestonesClaimed: state.milestonesClaimed, citySecretsFound: state.citySecretsFound, rooftopSecretsFound: state.rooftopSecretsFound, rooftopApartmentsFound: state.rooftopApartmentsFound, rooftopPropertyOwned: state.rooftopPropertyOwned, rooftopPropertyUpgrades: state.rooftopPropertyUpgrades, rooftopPropertyIncome: state.rooftopPropertyIncome, cityEventsWon: state.cityEventsWon, cityBuskerDay: state.cityBuskerDay, weather: state.weather, engineTune: state.engineTune, handlingTune: state.handlingTune, wanted: state.wanted, time: state.time,
    inPST: state.inPST, privateStorage: state.privateStorage, privateReturn: state.privateReturn, pstExchanged: state.pstExchanged,
    rooftopPropertyBoxes: state.rooftopPropertyBoxes, rooftopFurnitureInventory: state.rooftopFurnitureInventory, rooftopFurnitureLayouts: state.rooftopFurnitureLayouts, rooftopFurnitureDeviceState: state.rooftopFurnitureDeviceState, rooftopApartmentDecor: state.rooftopApartmentDecor, homeRestReadyAt: state.homeRestReadyAt, homeShowerReadyAt: state.homeShowerReadyAt, homeRelaxReadyAt: state.homeRelaxReadyAt, homeArcadeReadyAt: state.homeArcadeReadyAt, inPropertyHideout: state.inPropertyHideout, propertyHideoutReturn: state.propertyHideoutReturn,
    bankHackAccess: state.bankHackAccess, lastHackBalance: state.lastHackBalance, lastSignalButtonUse: state.lastSignalButtonUse,
    x: spot.x, z: spot.z, hp: player.hp, armor: player.armor, weapon: player.weapon, ammo: [WEAPONS[1].ammo, WEAPONS[2].ammo],
    inCar, car, garage: list, yaw: state.yaw, cameraMode: state.cameraMode, station: audio.station }));
}
async function saveGame(say) {
  if (window.NT.noSave) return false;
  if (!user || !state.running || (state.over && !state.court && !state.jail)) return false;
  const data = buildSave(), json = JSON.stringify(data);
  if (json === lastSaved) { if (say) toast('GAME SAVED'); return true; }
  if (saving) { savePending = true; return false; }
  saving = true;
  try {
    const write = userRef().set({ gameState: data, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
    await Promise.race([write, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 8000))]);
    lastSaved = json; cloudSave = data;
    if (say) toast('GAME SAVED');
    return true;
  } catch (e) {
    console.error('save failed', e);
    if (say) toast(e.message === 'timeout' ? 'SAVE PENDING · CHECK CONNECTION' : 'COULD NOT SAVE');
    return false;
  } finally { saving = false; if (savePending) { savePending = false; saveGame(); } }
}
function loadGame(d) {
  const num = (v, f) => Number.isFinite(v) ? v : f;
  look = { ...DEFAULT_LOOK, ...d.look }; dressHero();
  const legacyWeapon = d.jail && Number.isFinite(d.jail.weapon) ? d.jail.weapon : num(d.weapon, 1) % 3;
  bag = normalizeBag(d.bag, legacyWeapon);
  if (d.teleporters && d.teleporters.jail && !bag.items.jail_teleporter) bag.items.jail_teleporter = 1;
  if (d.teleporters && d.teleporters.prison && !bag.items.prison_teleporter) bag.items.prison_teleporter = 1;
  Object.assign(state, { bank: num(d.bank, 0), robReady: num(d.robReady, 0), boost: 0, dark: num(d.dark, 0), court: d.court || null, jail: d.jail || null, facility: d.facility || (d.jail && d.jail.place) || null, guardAlert: !!d.guardAlert, gang: d.gang || null, teleporters: { jail: !!(d.teleporters && d.teleporters.jail), prison: !!(d.teleporters && d.teleporters.prison) }, cash: num(d.cash, 500), jobs: Math.max(0, Math.floor(num(d.jobs, 0))), xp: Math.max(0, Math.floor(num(d.xp, 0))), pickupsCollected: Math.max(0, Math.floor(num(d.pickupsCollected, 0))), engineTune: clamp(Math.floor(num(d.engineTune, 0)), 0, 3), handlingTune: clamp(Math.floor(num(d.handlingTune, 0)), 0, 3), wanted: num(d.wanted, 0), time: num(d.time, 0), inPST: !!d.inPST, privateStorage: d.privateStorage && typeof d.privateStorage === 'object' ? d.privateStorage : { cash: 0, items: {} }, privateReturn: d.privateReturn || null, bankHackAccess: !!d.bankHackAccess, lastHackBalance: num(d.lastHackBalance, -999), lastSignalButtonUse: num(d.lastSignalButtonUse, -999), pstExchanged: !!d.pstExchanged, rooftopPropertyBoxes: d.rooftopPropertyBoxes && typeof d.rooftopPropertyBoxes === 'object' ? d.rooftopPropertyBoxes : {}, rooftopFurnitureInventory: d.rooftopFurnitureInventory && typeof d.rooftopFurnitureInventory === 'object' ? d.rooftopFurnitureInventory : {}, rooftopFurnitureLayouts: d.rooftopFurnitureLayouts && typeof d.rooftopFurnitureLayouts === 'object' ? d.rooftopFurnitureLayouts : {}, rooftopFurnitureDeviceState: d.rooftopFurnitureDeviceState && typeof d.rooftopFurnitureDeviceState === 'object' ? d.rooftopFurnitureDeviceState : {}, rooftopApartmentDecor: d.rooftopApartmentDecor && typeof d.rooftopApartmentDecor === 'object' ? d.rooftopApartmentDecor : {}, homeRestReadyAt: Math.max(0, num(d.homeRestReadyAt, 0)), homeShowerReadyAt: Math.max(0, num(d.homeShowerReadyAt, 0)), homeRelaxReadyAt: Math.max(0, num(d.homeRelaxReadyAt, 0)), homeArcadeReadyAt: Math.max(0, num(d.homeArcadeReadyAt, 0)),
    inPropertyHideout: !!d.inPropertyHideout, propertyHideoutReturn: d.propertyHideoutReturn || null, bankRaidActive: false, heliWaveActive: false, yaw: num(d.yaw, Math.PI),
    cameraMode: Number.isInteger(d.cameraMode) && d.cameraMode >= 0 && d.cameraMode <= 2 ? d.cameraMode : 0, inventoryOpen: false, serviceOpen: false, careerOpen: false });
  state.signalCores = Array.isArray(d.signalCores) ? [...new Set(d.signalCores.filter(id => SIGNAL_CORE_SPOTS.some(core => core.id === id)))] : [];
  state.signalSetRewarded = !!d.signalSetRewarded || state.signalCores.length === SIGNAL_CORE_SPOTS.length;
  state.legend = !!d.legend;
  state.contractsClaimed = Array.isArray(d.contractsClaimed) ? [...new Set(d.contractsClaimed.filter(id => CAREER_CONTRACTS.some(contract => contract.id === id)))] : [];
  state.daily = d.daily && typeof d.daily === 'object' ? d.daily : null;
  ensureDailyState();
  state.milestonesClaimed = Array.isArray(d.milestonesClaimed) ? [...new Set(d.milestonesClaimed.filter(id => CAREER_MILESTONES.some(milestone => milestone.id === id)))] : [];
  state.citySecretsFound = Array.isArray(d.citySecretsFound) ? [...new Set(d.citySecretsFound.filter(id => CITY_SECRET_DEFS.some(secret => secret.id === id)))] : [];
  state.rooftopSecretsFound = Array.isArray(d.rooftopSecretsFound) ? [...new Set(d.rooftopSecretsFound.filter(id => ROOFTOP_SECRET_DEFS.some(secret => secret.id === id)))] : [];
  state.rooftopApartmentsFound = Array.isArray(d.rooftopApartmentsFound) ? [...new Set(d.rooftopApartmentsFound.filter(id => ROOFTOP_APARTMENT_DEFS.some(apartment => apartment.id === id)))] : [];
  state.rooftopPropertyOwned = Array.isArray(d.rooftopPropertyOwned) ? [...new Set(d.rooftopPropertyOwned.filter(id => ROOFTOP_APARTMENT_DEFS.some(apartment => apartment.id === id)))] : [];
  state.rooftopPropertyUpgrades = d.rooftopPropertyUpgrades && typeof d.rooftopPropertyUpgrades === 'object' ? d.rooftopPropertyUpgrades : {};
  state.rooftopPropertyIncome = d.rooftopPropertyIncome && typeof d.rooftopPropertyIncome === 'object' ? d.rooftopPropertyIncome : {};
  ensureRooftopPropertyState();
  ensureRooftopFurnitureState();
  ensureRooftopFurnitureDeviceState();
  ensureRooftopApartmentDecorState();
  applyAllRooftopApartmentDecor();
  refreshRooftopFurnitureWorld();
  state.cityEventsWon = Math.max(0, Math.floor(num(d.cityEventsWon, 0)));
  state.cityBuskerDay = typeof d.cityBuskerDay === 'string' ? d.cityBuskerDay : '';
  state.cityEvent = null;
  citySecretObjects.forEach(secret => { secret.root.visible = false; });
  rooftopSecretObjects.forEach(secret => { secret.root.visible = false; });
  state.weather = WEATHER_MODES[d.weather] ? d.weather : 'RAIN';
  applyWeather(); updateWeatherHud();
  state.privateStorage.items = state.privateStorage.items && typeof state.privateStorage.items === 'object' ? state.privateStorage.items : {};
  state.privateStorage.cash = Math.max(0, num(state.privateStorage.cash, 0));
  selectedHotbar = clamp(Math.floor(num(d.selectedHotbar, 0)), 0, HOTBAR_SIZE - 1);
  Object.assign(player, { x: num(d.x, 4), z: num(d.z, 28), hp: Math.max(1, num(d.hp, 100)), armor: num(d.armor, 50), weapon: num(d.weapon, 1) % 3 });
  state.zoom = state.cameraMode === 0 ? 0 : 9;
  migratePstForExistingPropertySave();
  if (state.inPropertyHideout && !state.propertyHideoutReturn) state.propertyHideoutReturn = { x: 4, z: 28, yaw: state.yaw };
  if (state.jail) { state.jail.left = Math.max(0, num(state.jail.left, 0)); delete state.jail.voluntaryStay; }
  if (!hasBagWeapon(player.weapon)) player.weapon = 0;
  renderBag(); renderHotbar(); updateFacilityPanel();
  player.safe = { x: player.x, z: player.z };
  if (state.pstExchanged && !state.inPropertyHideout && player.x > 900 && state.inPST === false) {
    const r = state.privateReturn || { x: 4, z: 28 }; player.x = Number.isFinite(r.x) ? r.x : 4; player.z = Number.isFinite(r.z) ? r.z : 28; player.safe = { x: player.x, z: player.z };
  }
  if (state.inPST) { $('map').classList.add('hidden'); beacon.visible = false; }
  else { $('map').classList.remove('hidden'); beacon.visible = !!state.mission; }
  if (d.ammo) { WEAPONS[1].ammo = num(d.ammo[0], 60); WEAPONS[2].ammo = num(d.ammo[1], 120); }
  // rebuild every saved vehicle (type, colour, spot and damage); old saves only had the one car
  if (player.car && garage.has(player.car)) leaveCar();
  [...garage].forEach(c => { scene.remove(c.root); const i = cars.indexOf(c); if (i >= 0) cars.splice(i, 1); }); garage.clear();
  const saved = (Array.isArray(d.garage) ? d.garage : d.car ? [{ ...d.car, current: true }] : []).filter(v => v && CAR_TYPES[v.type]);
  let current = null;
  saved.slice(0, 12).forEach(v => {
    const t = CAR_TYPES[v.type], col = Number.isFinite(v.color) ? v.color : t.colors[0];
    const c = makeCar(v.type, num(v.x, 4), num(v.z, 28), num(v.yaw, 0), false, col);
    c.hp = clamp(num(v.hp, c.maxHp), 1, c.maxHp); c.crew = 0; garage.add(c);
    if (v.current) { current = c; player.lastCar = c; }
  });
  if (current && d.inCar && !state.court && !state.jail) {
    player.car = current; player.x = current.x; player.z = current.z; player.y = 0; player.yaw = current.yaw;
    hero.root.visible = false; $('speedo').classList.remove('hidden'); $('carName').textContent = current.name;
  }
  audio.station = num(d.station, 0) % audio.stations.length; $('radioName').textContent = audio.stations[audio.station].name;
  checkLegend(); // players who finished everything before the ending existed still get it
}
setInterval(() => { if (!state.paused && !state.creating) saveGame(); }, 15000);
Object.assign(window.NT, { isRunning: () => state.running, saveNow: () => saveGame(false), toggleGraphics: () => gfx.toggle(), isHighGraphics: () => gfx.isHigh(), getStats: () => legendStats() });
addEventListener('beforeunload', () => saveGame());
document.addEventListener('visibilitychange', () => { if (document.hidden) saveGame(); });

// ---------- Google sign in ----------
const authMsg = t => { $('authMsg').textContent = t || ''; };
let authReady = false; // stays false until Firebase has told us whether someone is already signed in
function showAuthUi() {
  const signedIn = !!user;
  if (!authReady) { $('googleBtn').classList.add('hidden'); $('userBar').classList.add('hidden'); $('playBtn').classList.add('hidden'); return authMsg('LOADING…'); }
  if ($('authMsg').textContent === 'LOADING…') authMsg('');
  $('googleBtn').classList.toggle('hidden', signedIn);
  $('userBar').classList.toggle('hidden', !signedIn);
  $('playBtn').classList.toggle('hidden', !signedIn);
  if (signedIn) $('userName').textContent = username || 'NO USERNAME YET';
}
async function signIn() {
  const provider = new firebase.auth.GoogleAuthProvider();
  authMsg('');
  try { await auth.signInWithPopup(provider); }
  catch (e) {
    if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') return auth.signInWithRedirect(provider);
    if (e.code === 'auth/unauthorized-domain') authMsg('THIS WEBSITE IS NOT YET AUTHORIZED FOR LOGIN');
    else if (e.code === 'auth/network-request-failed') authMsg('NO CONNECTION · TRY AGAIN');
    else if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') authMsg('SIGN IN FAILED: ' + (e.code || e.message));
  }
}
auth.onAuthStateChanged(async u => {
  authReady = true;
  user = u; username = ''; usernameLower = ''; cloudSave = null; lastSaved = '';
  if (!u) { $('playBtn').disabled = true; return showAuthUi(); }
  $('playBtn').disabled = true; $('playBtn').textContent = 'LOADING SAVE…'; showAuthUi();
  try {
    const profile = await userRef().get();
    const profileData = profile.exists ? (profile.data() || {}) : {};
    username = profileData.username || '';
    // usernameLower is stored beside username in this player's users/{uid} document.
    usernameLower = profileData.usernameLower || (username ? username.toLowerCase() : '');
    cloudSave = await fetchSave();
    lastSaved = cloudSave ? JSON.stringify(cloudSave) : '';
    $('playBtn').textContent = cloudSave ? '▶ CONTINUE' : '▶ PLAY'; $('playBtn').disabled = false;
  } catch (e) { authMsg('COULD NOT LOAD YOUR SAVE. CHECK CONNECTION AND RELOAD.'); }
  showAuthUi();
});

// ---------- creator and menu buttons ----------
$('tabs').addEventListener('click', e => { if (e.target.dataset.tab) { tab = e.target.dataset.tab; renderCreator(); } });
function choose(e) {
  const { key2, val } = e.target.dataset;
  if (!key2) return;
  const isInput = val === undefined;
  if (isInput && e.type === 'click') return;
  look[key2] = isInput ? (e.target.type === 'range' ? Number(e.target.value) : e.target.value) : val;
  dressHero();
  if (!isInput || e.type === 'change') renderCreator();
}
['click', 'input', 'change'].forEach(n => $('options').addEventListener(n, choose));

// ---------- start ----------
const preWorld = new Set(scene.children);
buildCity();
staffBuildings();
buildArenas();
buildPrivateStorageDimension();
buildCityLifeWorld();
buildCivilHelipad();
buildUndergroundPropertyHideout();
ensureDailyState();
applyWeather();
updateWeatherHud();

// ---------- chunking: group the static world into square chunks and only draw the ones near the camera ----------
// Fog hides everything past ~300 units anyway, so skipping far chunks removes thousands of draw calls
// when you stand in a corner and look across the whole map.
const CHUNK = 70, CHUNK_RANGE = 270, chunks = new Map();
scene.children.slice().forEach(o => {
  if (preWorld.has(o) || keepVisible.has(o) || o === water || o === rain || o.isLight) return;
  // groups (shop interiors, palm trees) sit at the origin, so place them by where their contents really are
  let px = o.position.x, pz = o.position.z;
  if (!o.isMesh) { const bb = new THREE.Box3().setFromObject(o); if (!bb.isEmpty()) { px = (bb.min.x + bb.max.x) / 2; pz = (bb.min.z + bb.max.z) / 2; } }
  const cx = Math.floor(px / CHUNK), cz = Math.floor(pz / CHUNK), k = cx + ',' + cz;
  let c = chunks.get(k);
  if (!c) { const g = new THREE.Group(); scene.add(g); c = { g, x0: cx * CHUNK, z0: cz * CHUNK }; chunks.set(k, c); }
  c.g.add(o);
});
// merge every static, opaque mesh in a chunk into one mesh per material: thousands of draw calls become a few hundred
function mergeChunk(root) {
  const skip = new Set(interiors.map(i => i.group)), buckets = new Map(), v = new THREE.Vector3(), nm = new THREE.Matrix3();
  root.updateMatrixWorld(true);
  (function visit(o) {
    if (skip.has(o)) return;
    o.children.slice().forEach(visit);
    const g = o.geometry, m = o.material;
    if (!o.isMesh || !g || !g.index || !g.attributes.uv || !g.attributes.normal || Array.isArray(m) || m.transparent || !o.visible) return;
    const key = m.uuid + (o.castShadow ? 'c' : '') + (o.receiveShadow ? 'r' : '');
    let b = buckets.get(key); if (!b) buckets.set(key, b = { m, cast: o.castShadow, recv: o.receiveShadow, list: [], verts: 0, idx: 0 });
    b.list.push(o); b.verts += g.attributes.position.count; b.idx += g.index.count;
    o.parent.remove(o);
  })(root);
  buckets.forEach(b => {
    const pos = new Float32Array(b.verts * 3), nor = new Float32Array(b.verts * 3), uv = new Float32Array(b.verts * 2), idx = new Uint32Array(b.idx);
    let vo = 0, io = 0;
    b.list.forEach(o => {
      const g = o.geometry, p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv;
      o.updateWorldMatrix(true, false); nm.getNormalMatrix(o.matrixWorld);
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); pos.set([v.x, v.y, v.z], (vo + i) * 3);
        v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); nor.set([v.x, v.y, v.z], (vo + i) * 3);
        uv[(vo + i) * 2] = t.getX(i); uv[(vo + i) * 2 + 1] = t.getY(i);
      }
      for (let i = 0; i < g.index.count; i++) idx[io + i] = g.index.getX(i) + vo;
      vo += p.count; io += g.index.count;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1)); geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, b.m); mesh.castShadow = b.cast; mesh.receiveShadow = b.recv; mesh.matrixAutoUpdate = false;
    root.add(mesh);
  });
}
chunks.forEach(c => mergeChunk(c.g));
let chunkTick = 0;
function updateChunks() {
  if ((chunkTick++ & 3) && state.running) return; // a few times a second is plenty
  const p = camera.position;
  chunks.forEach(c => {
    const dx = Math.max(c.x0 - p.x, 0, p.x - (c.x0 + CHUNK)), dz = Math.max(c.z0 - p.z, 0, p.z - (c.z0 + CHUNK));
    c.g.visible = dx * dx + dz * dz < CHUNK_RANGE * CHUNK_RANGE;
  });
}
makeCar('sport', 4, 32.5, 0, false);
for (let i = 0; i < 36; i++) {
  const c = makeCar(['sedan', 'patrol', 'cab', 'sport', 'patrol', 'sedan'][i % 6], 0, 0, 0, true);
  placeTraffic(c);
}
for (let i = 0; i < 70; i++) makeWalker();
for (let i = 0; i < 22; i++) resetBeat(makeOfficer(0, 0, null));
['cash', 'health', 'armor', 'ammo'].forEach(type => {
  for (let i = 0; i < 7; i++) { const p = roadPoint(player, 30, 450); addPickup(type, p.x + 5, p.z + 5); }
});
// Eight fixed Signal Cores are hidden at known road junctions across Kairo Atoll.
SIGNAL_CORE_SPOTS.forEach(core => addSignalCore(core.id, core.x, core.z));
// illegal items and weapons are only sold by the Prison dealers, none lie around the city
beacon.visible = false;

let last = performance.now();
// ---------- doors: press E at a shop door to walk in (or out) with a short cutscene ----------
const doorName = d => SHOPS[d.kind].title;
function nearestDoor() {
  let best = null, bd = 3.4;
  for (const d of doors) { const k = Math.hypot(d.x - player.x, d.wz - player.z); if (k < bd) { bd = k; best = d; } }
  return best;
}
const insideDoor = d => (player.z - d.wz) * d.out < 0;
function tryDoor() {
  if (!state.running || state.over || state.paused || state.doorScene || player.car || state.facility || state.jail || state.inventoryOpen || state.serviceOpen || state.creating) return false;
  const d = nearestDoor(); if (!d) return false;
  const entering = !insideDoor(d), dz = entering ? -d.out : d.out;
  release(); d.want = 1;
  state.doorScene = { d, entering, dz, phase: 'approach', t: 0, zoom0: state.zoom };
  $('bars').classList.add('on');
  $('placeCard').textContent = (entering ? 'ENTERING · ' : 'LEAVING · ') + (entering ? doorName(d) : 'KAIRO ATOLL STREETS');
  $('placeCard').classList.remove('show'); void $('placeCard').offsetWidth; $('placeCard').classList.add('show');
  audio.tone(520, 0.12, 0.05, 'sine'); audio.tone(780, 0.2, 0.05, 'sine');
  return true;
}
function clearDoorCinematic() {
  const sc = state.doorScene;
  if (sc) {
    if (sc.d) sc.d.want = 0;
    if (Number.isFinite(sc.zoom0)) state.zoom = sc.zoom0;
    state.doorScene = null;
  }
  $('bars').classList.remove('on');
  $('placeCard').classList.remove('show');
}
function endDoorScene() {
  clearDoorCinematic();
}
function moveToward(tx, tz, speed, dt) {
  const dx = tx - player.x, dz = tz - player.z, k = Math.hypot(dx, dz);
  if (k < 0.05) return true;
  const step = Math.min(k, speed * dt);
  player.x += dx / k * step; player.z += dz / k * step; player.yaw = Math.atan2(dx, dz);
  return k - step < 0.08;
}
function updateDoorScene(dt) {
  const sc = state.doorScene, d = sc.d; sc.t += dt;
  player.y = 0; player.vy = 0;
  // cinematic camera: swing behind the player, low and close, looking at the door
  const wantYaw = sc.dz > 0 ? Math.PI : 0;
  state.yaw += angleDiff(wantYaw, state.yaw) * Math.min(1, dt * 3);
  state.pitch += (0.1 - state.pitch) * Math.min(1, dt * 3);
  state.zoom += (4.2 - state.zoom) * Math.min(1, dt * 2.5);
  let speed = 0;
  if (sc.phase === 'approach') {
    d.want = 1;
    const done = moveToward(d.x, d.wz - sc.dz * 2.4, 5.5, dt); speed = 5.5;
    if (done || sc.t > 1.6) { sc.phase = 'walk'; sc.t = 0; }
  } else if (sc.phase === 'walk') {
    const tz = d.wz + sc.dz * (sc.entering ? 7 : 6);
    speed = 3.6; const done = moveToward(d.x, tz, speed, dt);
    if ((player.z - d.wz) * sc.dz > 1.8) d.want = 0; // doors slide shut behind you
    if (done || sc.t > 4) { sc.phase = 'settle'; sc.t = 0; }
  } else if (sc.t > 0.5) endDoorScene();
  hero.root.position.set(player.x, 0, player.z); hero.root.rotation.y = player.yaw;
  animatePerson(hero, dt, speed ? 5 : 0, false);
}
function updateDoors(dt) {
  for (const d of doors) {
    if (Math.abs(d.x - player.x) > 40 || Math.abs(d.wz - player.z) > 40) continue;
    if (d.open === d.want) continue;
    d.open = clamp(d.open + Math.sign(d.want - d.open) * dt * 2.2, 0, 1);
    if (Math.abs(d.want - d.open) < 0.001) d.open = d.want;
    const slide = d.open * (DOOR / 4 - 0.02);
    d.panels[0].position.x = d.x - DOOR / 4 - slide; d.panels[1].position.x = d.x + DOOR / 4 + slide;
    d.entry.off = d.open > 0.3;
  }
}

// ---------- atmosphere: warm interiors, flickering neon, storms and ambient sound ----------
let inside = 0, flash = 0, nextStrike = rand(20, 45);
const FOG_OUT = new THREE.Color(0x2a1f55), FOG_IN = new THREE.Color(0x2b1a2e), tmpCol = new THREE.Color();
function atmosphere(now, dt) {
  const t = now * 0.001;
  const apartmentRoom = state.running && !state.facility ? rooftopApartments.find(apartment =>
    isInsideRooftopApartment(apartment, player.x, player.z) && Math.abs(player.y - apartment.y) < 3.1
  ) : null;
  const room = state.running && state.inPST ? { neon: 0x25e6ff, kind: 5 } :
    state.running && !state.facility ? (interiors.find(o => player.x > o.minX && player.x < o.maxX && player.z > o.minZ && player.z < o.maxZ) || (apartmentRoom ? { neon: apartmentRoom.neon, kind: 4 } : null)) : null;
  inside += ((room ? 1 : 0) - inside) * Math.min(1, dt * 3);
  if (room) inLight.color.setHex(0xffd2a0).lerp(tmpCol.setHex(room.neon), 0.35);
  inLight.position.set(player.x, 3.4, player.z); inLight.intensity = inside * 2.2;
  const weather = WEATHER_MODES[state.weather] || WEATHER_MODES.RAIN;
  scene.fog.density = weather.fog - 0.0028 * inside; scene.fog.color.copy(FOG_OUT).lerp(FOG_IN, inside);
  moon.intensity = weather.moon - 0.65 * inside;
  hemi.intensity = weather.hemi - 0.2 * inside + flash * 1.8 * (1 - inside * 0.85);
  if (rain && rain.material) rain.material.opacity = weather.opacity * (1 - inside * 0.35);
  // neon signs hum and now and then stutter
  signMats.forEach((m, i) => { let f = 0.9 + 0.1 * Math.sin(t * 2.6 + i * 2.1); if (Math.sin(t * 0.63 + i * 5.3) > 0.992) f = 0.3; m.color.setScalar(f); });
  // storm: lightning flash, then thunder rolls in a moment later
  flash = Math.max(0, flash - dt * 3.2);
  if (state.running && !state.paused && state.weather === 'STORM') {
    nextStrike -= dt;
    if (nextStrike <= 0) { nextStrike = rand(12, 28); flash = 1; audio.thunder(rand(0.4, 2.2), inside); setTimeout(() => { flash = Math.max(flash, 0.7); }, 140); }
  } else if (state.weather !== 'STORM') flash = 0;
  audio.ambience(inside, room ? room.kind : -1, dt);
}
let engine = null;
function engineSound() {
  const c = audio.ctx; if (!c) return;
  if (!engine) { const o = c.createOscillator(), g = c.createGain(), lp = c.createBiquadFilter(); o.type = 'sawtooth'; lp.type = 'lowpass'; lp.frequency.value = 380; g.gain.value = 0; o.connect(lp); lp.connect(g); g.connect(audio.sfx); o.start(); engine = { o, g }; }
  const on = player.car && !audio.muted && !state.paused;
  const sp = on ? Math.abs(player.car.speed) : 0;
  engine.o.frequency.setTargetAtTime(48 + sp * 3.2, c.currentTime, 0.08);
  engine.g.gain.setTargetAtTime(on ? 0.035 + Math.min(0.03, sp * 0.0008) : 0, c.currentTime, 0.1);
}
let fpsN = 0, fpsT = 0, showFps = false;
function hudExtras(now, raw) {
  fpsN++; fpsT += raw; if (fpsT > 0.5) { if (showFps) $('fps').textContent = Math.round(fpsN / fpsT) + ' FPS'; fpsN = 0; fpsT = 0; }
  const w = WEAPONS[player.weapon], a = $('ammo');
  a.classList.toggle('hidden', !state.running || !w || w.ammo === undefined || !!player.car || !!player.heli);
  if (w && w.ammo !== undefined) a.innerHTML = w.name + ' <b>' + w.ammo + '</b>';
  const pt = promptTarget(), pe = $('prompt');
  pe.classList.toggle('hidden', !pt); if (pt && pe.dataset.t !== pt.label) { pe.dataset.t = pt.label; pe.innerHTML = '<b>E</b> ' + pt.label; }
  $('lowhp').classList.toggle('on', state.running && !state.over && player.hp < 30);
}
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  if (state.running && !state.paused && !document.hidden) gfx.watch((now - last) / 1000);
  hudExtras(now, (now - last) / 1000);
  last = now;
  if (!state.paused) {
    water.position.y = -3 + Math.sin(now * 0.0012) * 0.15;
    ripple_scroll(now);
    rain.visible = state.weather !== 'CLEAR' && (!state.running || ceilingAt(player.x, player.z) === Infinity);
    rain.position.set(camera.position.x, 40 - (now * 0.04) % 50, camera.position.z);
  }
  if (state.creating) studioFrame(dt);
  else if (!state.running) {
    camera.position.set(Math.cos(now * 0.0001) * 190, 85, Math.sin(now * 0.0001) * 190);
    camera.lookAt(0, 0, 0);
  } else if (!state.paused && !state.over && state.facility) {
    state.time += dt; state.lookIdle += dt; player.cool -= dt;
    updateSentence(dt); audio.mute(false); updateCamera(dt); updateHud();
  } else if (!state.paused && !state.over) {
    state.time += dt; state.lookIdle += dt; player.cool -= dt;
    if (state.doorScene && state.over) endDoorScene();
    if (state.doorScene) updateDoorScene(dt); else if (player.heli) updatePlayerHelicopter(dt); else if (!player.car) updatePlayer(dt);
    updateDoors(dt);
    updateRooftopApartmentWorld(dt);
    updateRooftopPropertyIncome(dt);
    updateInteriors();
    updateCars(dt); updateTrafficTheft(dt); updatePeople(dt); if (!state.over) updateOfficers(dt);
    if (!state.over) { updateThings(dt); updateMission(dt); updateCityLife(dt); updateLaw(dt); }
    updateCamera(dt); updateHud(); drawMap();
  }
  if (state.furnitureEditMode && state.running && !state.paused) updateFurniturePreview();
  sky.position.copy(camera.position);
  moonDisc.position.set(camera.position.x + 250, camera.position.y + 230, camera.position.z - 520);
  const focus = state.creating ? STUDIO : { x: player.x, y: 0, z: player.z };
  moon.target.position.set(focus.x, focus.y, focus.z);
  moon.position.set(focus.x + 40, focus.y + 80, focus.z + 25);
  if (state.running && !state.paused) updateSignalBeacon(dt);
  atmosphere(now, dt);
  updateChunks();
  gfx.render();
}
gfx.apply();
$('playBtn').textContent = 'SIGN IN TO PLAY';
showAuthUi();
requestAnimationFrame(frame);
})();
