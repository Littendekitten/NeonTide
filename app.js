/* NEON TIDE: an open-city action game set on the rainy island of Kairo Atoll */
(() => {
'use strict';
const $ = id => document.getElementById(id);
if (!window.THREE) { $('playBtn').textContent = 'COULD NOT LOAD 3D ENGINE (CHECK INTERNET)'; return; }

// ---------- helpers ----------
const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

// ---------- world layout ----------
const ROADS = [-320, -240, -160, -80, 0, 80, 160, 240, 320];
const ISLAND = 360, HALF_ROAD = 8;
const CANALS_X = [-120, 120], CANALS_Z = [-120], CANAL = 12;
const nearRoad = v => ROADS.some(r => Math.abs(v - r) < HALF_ROAD);
function inWater(x, z) {
  if (Math.abs(x) > ISLAND || Math.abs(z) > ISLAND) return true;
  if (CANALS_X.some(c => Math.abs(x - c) < CANAL) && !nearRoad(z)) return true;
  return CANALS_Z.some(c => Math.abs(z - c) < CANAL) && !nearRoad(x);
}

// ---------- renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
scene.add(new THREE.HemisphereLight(0x8fa8ff, 0x35204a, 0.95));
const moon = new THREE.DirectionalLight(0xbcd4ff, 0.9);
moon.position.set(40, 80, 25);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
Object.assign(moon.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 220 });
moon.shadow.bias = -0.0006;
scene.add(moon, moon.target);
const rim = new THREE.DirectionalLight(0xff4fa3, 0.45);
rim.position.set(-60, 30, -80);
scene.add(rim);

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const matCache = {};
const lit = color => matCache['l' + color] || (matCache['l' + color] = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.25 }));
const glow = color => matCache['g' + color] || (matCache['g' + color] = new THREE.MeshBasicMaterial({ color }));
function box(w, h, d, mat, x, y, z, parent = scene) {
  const m = new THREE.Mesh(boxGeo, mat);
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  if (mat.isMeshStandardMaterial || mat.isMeshLambertMaterial) { m.receiveShadow = true; m.castShadow = h > 0.5; }
  parent.add(m);
  return m;
}
function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'));
  return new THREE.CanvasTexture(c);
}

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
const moonDisc = new THREE.Group();
const disc = new THREE.Mesh(new THREE.SphereGeometry(18, 24, 16), new THREE.MeshBasicMaterial({ color: 0xeaf2ff, fog: false }));
const aura = new THREE.Sprite(additive(THREE.SpriteMaterial, 0x8fb4ff, 0.8));
aura.material.fog = false; aura.scale.set(130, 130, 1);
moonDisc.add(disc, aura); scene.add(moonDisc);

// ---------- city ----------
const buildings = [];
const NEON = [0xff2e93, 0x25e6ff, 0xffc83d, 0x8d5bff, 0x4dff9a];
const facades = ['#7fe9ff', '#ffd27a', '#ff8ac4'].map(col => canvasTexture(256, 512, g => {
  g.scale(2, 2);
  g.fillStyle = '#18213d'; g.fillRect(0, 0, 128, 256);
  for (let y = 8; y < 250; y += 18) for (let x = 8; x < 120; x += 20) {
    g.fillStyle = Math.random() < 0.38 ? col : '#0b1126';
    g.fillRect(x, y, 12, 10);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x + 5.5, y, 1, 10); g.fillRect(x, y + 6, 12, 4);
  }
  g.fillStyle = '#2b365c';
  for (let y = 4; y < 256; y += 18) g.fillRect(0, y, 128, 1.5);
}));
facades.forEach(t => { t.anisotropy = 8; });
const facadeMats = facades.map(t => new THREE.MeshLambertMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.55 }));
const signMats = [['NOODLES', '#ff2e93'], ['ARCADE', '#25e6ff'], ['KOI BANK', '#ffc83d'], ['NIGHT MART', '#4dff9a'], ['HOTEL LUMEN', '#b18cff']]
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
function addBuilding(x0, x1, z0, z1) {
  const w = x1 - x0, d = z1 - z0, h = rand(12, 52), x = (x0 + x1) / 2, z = (z0 + z1) / 2;
  box(w, h, d, pick(facadeMats), x, h / 2, z);
  const neon = pick(NEON);
  box(w + 0.4, 0.35, d + 0.4, glow(neon), x, h, z);
  box(w * 0.7, 2, d * 0.7, lit(0x1b2342), x, h + 1.1, z);
  box(w + 0.6, 3.4, d + 0.6, lit(0x141a31), x, 1.7, z);
  box(w + 0.9, 0.18, d + 0.9, glow(neon), x, 3.5, z);
  if (h > 30) { box(0.2, 8, 0.2, lit(0x555f86), x, h + 6, z); halo(0xff2448, 3, x, h + 10, z); }
  if (Math.random() < 0.5) box(0.3, h - 4, 0.3, glow(pick(NEON)), x1 + 0.1, h / 2 + 2, z1 + 0.1);
  buildings.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, h });
  const sign = new THREE.Mesh(signGeo, pick(signMats));
  const side = Math.random() < 0.5 ? -1 : 1;
  sign.position.set(x, rand(4, 8), side > 0 ? z1 + 0.15 : z0 - 0.15);
  sign.scale.x = Math.min(1, (w - 1) / 10);
  sign.rotation.y = side > 0 ? 0 : Math.PI;
  scene.add(sign);
  const col = pick(NEON);
  pool(col, w + 8, 9, x, 0.09, side > 0 ? z1 + 3 : z0 - 3, scene, 0.35);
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
function buildCity() {
  const ground = lit(0x252d49);
  for (const [x0, x1] of [[-360, -132], [-108, 108], [132, 360]])
    for (const [z0, z1] of [[-360, -132], [-108, 360]])
      box(x1 - x0, 6, z1 - z0, ground, (x0 + x1) / 2, -3.05, (z0 + z1) / 2);
  const ripple = canvasTexture(256, 256, g => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 700; i++) { const v = Math.floor(rand(40, 215)); g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.5)'; g.beginPath(); g.ellipse(rand(0, 256), rand(0, 256), rand(4, 18), rand(1, 4), 0, 0, 7); g.fill(); }
  });
  ripple.wrapS = ripple.wrapT = THREE.RepeatWrapping; ripple.repeat.set(90, 90);
  water = box(1800, 1, 1800, new THREE.MeshStandardMaterial({ color: 0x0a6180, emissive: 0x021c2c, roughness: 0.12, metalness: 0.85, bumpMap: ripple, bumpScale: 0.35 }), 0, -3, 0);

  const wet = canvasTexture(256, 256, g => {
    g.fillStyle = '#999'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 60; i++) { g.fillStyle = 'rgba(10,10,10,0.6)'; g.beginPath(); g.ellipse(rand(0, 256), rand(0, 256), rand(5, 30), rand(4, 18), rand(0, 3), 0, 7); g.fill(); }
  });
  wet.wrapS = wet.wrapT = THREE.RepeatWrapping; wet.repeat.set(2, 40);
  const wetAcross = wet.clone(); wetAcross.repeat.set(40, 2); wetAcross.needsUpdate = true;
  const roadMat = t => new THREE.MeshStandardMaterial({ color: 0x161a29, roughness: 0.55, roughnessMap: t, metalness: 0.6 });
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
  box(0.75, 0.9, 0.42, lit(shirt), 0, 1.45, 0, root);
  const skin = lit(tone || pick([0xf1c27d, 0xc68642, 0x8d5524, 0xffdbac]));
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 12, 10), skin);
  head.position.y = 2.2; root.add(head);
  box(0.52, 0.18, 0.52, lit(pick([0x17121a, 0x5a321e, 0xe8c06a, 0xff4fa3])), 0, 2.42, -0.03, root);
  box(0.36, 0.08, 0.08, glow(0x25e6ff), 0, 2.23, 0.25, root);
  const limb = (x, y, len, mat) => {
    const p = new THREE.Group(); p.position.set(x, y, 0);
    box(0.23, len, 0.26, mat, 0, -len / 2, 0, p); root.add(p); return p;
  };
  const legs = [limb(-0.2, 1, 1, lit(pants)), limb(0.2, 1, 1, lit(pants))];
  const arms = [limb(-0.5, 1.85, 0.85, lit(shirt)), limb(0.5, 1.85, 0.85, lit(shirt))];
  arms.forEach(a => box(0.22, 0.22, 0.25, skin, 0, -0.96, 0, a));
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
const paint = c => paintCache[c] || (paintCache[c] = new THREE.MeshStandardMaterial({ color: c, roughness: 0.22, metalness: 0.75 }));
const glass = new THREE.MeshStandardMaterial({ color: 0x0a1228, roughness: 0.05, metalness: 0.95 });
const hubGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.39, 8);
hubGeo.rotateZ(Math.PI / 2);
const CAR_TYPES = {
  sport: { name: 'MANTA RS', max: 52, acc: 30, hp: 150, colors: [0xff2e93, 0x25e6ff, 0xffc83d] },
  sedan: { name: 'DRIFTWOOD', max: 40, acc: 22, hp: 140, colors: [0xd8e2f0, 0x3567d6, 0x8d5bff] },
  cab: { name: 'REEF CAB', max: 38, acc: 21, hp: 130, colors: [0xf5d21f] },
  patrol: { name: 'TIDE PATROL', max: 46, acc: 28, hp: 190, colors: [0x15233f] }
};
const cars = [], people = [], bullets = [], pickups = [], sparks = [];
function makeCar(type, x, z, yaw, ai) {
  const t = CAR_TYPES[type], color = pick(t.colors), root = new THREE.Group();
  [[bodyGeo, paint(color)], [glassGeo, glass]].forEach(([g, mat]) => {
    const m = new THREE.Mesh(g, mat); m.castShadow = true; root.add(m);
  });
  box(1.7, 0.08, 1.2, paint(color), 0, 1.84, -0.28, root);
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
    const w = new THREE.Mesh(wheelGeo, lit(0x080a10)); w.position.set(wx, 0.48, wz); w.add(new THREE.Mesh(hubGeo, glow(0x8fa4d8))); root.add(w); wheels.push(w);
  });
  let lights = null;
  if (type === 'patrol') lights = [-0.35, 0.35].map(o => {
    const m = new THREE.Mesh(boxGeo, new THREE.MeshBasicMaterial({ color: 0x222233 }));
    m.scale.set(0.6, 0.22, 0.35); m.position.set(o, 2, -0.3); root.add(m); return m;
  });
  scene.add(root);
  const car = { type, name: t.name, max: t.max, acc: t.acc, hp: t.hp, maxHp: t.hp, x, z, y: 0, vy: 0, yaw, speed: 0, ai, dir: 0, tx: x, tz: z, root, wheels, lights };
  root.position.set(x, 0, z); root.rotation.y = yaw;
  cars.push(car);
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
    { name: 'RADIO OFF' }
  ],
  init() {
    const A = window.AudioContext || window.webkitAudioContext;
    if (!A) return;
    if (!this.ctx) this.build(new A());
    if (this.ctx.state === 'suspended') this.ctx.resume();
  },
  build(c) {
    this.ctx = c;
    const comp = c.createDynamicsCompressor(); comp.connect(c.destination);
    this.sfx = c.createGain(); this.sfx.connect(comp);
    this.music = c.createGain(); this.music.gain.value = 0.8; this.music.connect(comp);
    const delay = c.createDelay(1), feedback = c.createGain();
    delay.delayTime.value = 0.33; feedback.gain.value = 0.35;
    this.echo = c.createGain(); this.echo.gain.value = 0.5;
    this.echo.connect(delay); delay.connect(feedback); feedback.connect(delay); delay.connect(this.music);
    this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  },
  note(f, t, len, vol, type, out, cutoff, attack = 0.005) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(), lp = c.createBiquadFilter();
    o.type = type; o.frequency.value = f; lp.type = 'lowpass'; lp.frequency.value = cutoff || 8000;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(lp); lp.connect(g); g.connect(out); o.start(t); o.stop(t + len + 0.02);
    return o;
  },
  hit(t, len, vol, freq) {
    const c = this.ctx, src = c.createBufferSource(), hp = c.createBiquadFilter(), g = c.createGain();
    src.buffer = this.noise; hp.type = 'highpass'; hp.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(hp); hp.connect(g); g.connect(this.music); src.start(t); src.stop(t + len);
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
  // schedule slightly ahead of the audio clock so the beat stays steady even if frames stutter
  schedule() {
    const c = this.ctx, s = this.stations[this.station];
    if (!c || !s.bpm || c.state !== 'running') return;
    if (this.next < c.currentTime) this.next = c.currentTime + 0.05;
    while (this.next < c.currentTime + 0.2) { this.play(this.step++, this.next); this.next += 60 / s.bpm / 4; }
  },
  mute(m) { if (this.ctx) this.music.gain.value = m ? 0 : 0.8; },
  cycle() {
    this.init();
    this.station = (this.station + 1) % this.stations.length; this.step = 0;
    $('radioName').textContent = this.stations[this.station].name;
  }
};
setInterval(() => audio.schedule(), 50);

// ---------- state ----------
const WEAPONS = [
  { name: 'FISTS', rate: 0.4, dmg: 25 },
  { name: 'PISTOL', rate: 0.28, dmg: 34, ammo: 60 },
  { name: 'SMG', rate: 0.1, dmg: 17, ammo: 120 }
];
let savedCash = 500;
try { const s = Number(localStorage.getItem('neonTideCash')); if (s > 0) savedCash = s; } catch (e) { /* storage unavailable */ }
const state = { running: false, paused: false, over: false, time: 0, cash: savedCash, wanted: 0, calm: 0, arrest: 0, yaw: Math.PI, pitch: 0.3, zoom: 9, lookIdle: 9, mission: null, jobs: 0 };
const player = { x: 4, z: 28, y: 0, vy: 0, yaw: 0, hp: 100, armor: 50, weapon: 1, cool: 0, car: null, safe: { x: 4, z: 28 } };
const hero = makePerson(0x25e6ff, 0x111830, 0xffe0c8);

let toastTimer;
function toast(text) {
  $('toast').textContent = text; $('toast').classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2400);
}
function addCash(n) {
  state.cash = Math.max(0, state.cash + n);
  try { localStorage.setItem('neonTideCash', state.cash); } catch (e) { /* storage unavailable */ }
}
function addWanted(n) {
  state.wanted = Math.min(5, state.wanted + n); state.calm = 0;
  toast('TIDE PATROL ALERTED ' + '★'.repeat(state.wanted));
}
const witnessed = (x, z) => people.some(p => p.hp > 0 && Math.hypot(p.x - x, p.z - z) < 18) || cars.some(c => c.type === 'patrol' && Math.hypot(c.x - x, c.z - z) < 30);
function crime(x, z, n = 1) { if (witnessed(x, z)) addWanted(n); }

function hurt(n) {
  if (state.over) return;
  const soak = Math.min(player.armor, n * 0.7);
  player.armor -= soak; player.hp -= n - soak;
  $('damage').style.opacity = 0.7; setTimeout(() => { $('damage').style.opacity = 0; }, 120);
  if (player.hp <= 0) gameOver('FLATLINED', 'The harbor clinic patched you up. Bill: $200.', 200);
}
function gameOver(title, text, fee) {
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
  Object.assign(player, { x: 4, z: 28, y: 0, vy: 0, hp: 100, armor: 50 });
  player.safe = { x: 4, z: 28 };
  WEAPONS[1].ammo = Math.max(WEAPONS[1].ammo, 60);
  Object.assign(state, { over: false, paused: false, wanted: 0, arrest: 0 });
  endMission(); audio.mute(false);
  $('overScreen').classList.add('hidden'); $('pauseScreen').classList.add('hidden');
  lockMouse();
}
function useCar() {
  if (player.car) {
    const c = player.car;
    if (Math.abs(c.speed) > 15) return toast('SLOW DOWN TO EXIT');
    const spot = [1, -1].map(s => ({ x: c.x + Math.cos(c.yaw) * 2.4 * s, z: c.z - Math.sin(c.yaw) * 2.4 * s }))
      .find(p => !inWater(p.x, p.z) && !buildings.some(b => p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ));
    if (!spot) return toast('NO ROOM TO EXIT HERE');
    leaveCar(); Object.assign(player, spot, { y: 0, vy: 0 });
    return;
  }
  const near = cars.filter(c => dist(c, player) < 5.5).sort((a, b) => dist(a, player) - dist(b, player))[0];
  if (!near) return toast('NO CAR CLOSE ENOUGH');
  const stolen = near.ai;
  near.ai = false; player.car = near; hero.root.visible = false;
  $('speedo').classList.remove('hidden'); $('carName').textContent = near.name;
  toast('DRIVING ' + near.name);
  if (stolen) crime(near.x, near.z, near.type === 'patrol' ? 2 : 1);
}

// ---------- collisions and effects ----------
function collide(e, r) {
  let hit = false;
  for (const b of buildings) {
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
  burst(car.x, 1, car.z, 0xff8a2a, 30); audio.tone(48, 0.6, 0.2, 'sawtooth');
  if (player.car === car) { leaveCar(); player.x = car.x; player.z = car.z; hurt(45); }
  else { addCash(100); crime(car.x, car.z, 2); }
  car.hp = car.maxHp; car.ai = true; car.speed = 0; placeTraffic(car);
}
function damageCar(car, n) { car.hp -= n; if (car.hp <= 0) wreck(car); }

const bulletGeo = new THREE.SphereGeometry(0.15, 6, 6);
function attack() {
  if (player.car || player.cool > 0) return;
  const w = WEAPONS[player.weapon];
  if (w.ammo === 0) { player.cool = 0.5; return toast('OUT OF AMMO'); }
  player.cool = w.rate; player.yaw = state.yaw + Math.PI;
  if (!w.ammo) {
    audio.tone(120, 0.07, 0.08);
    const front = { x: player.x + Math.sin(player.yaw) * 1.5, z: player.z + Math.cos(player.yaw) * 1.5 };
    people.forEach(p => { if (p.hp > 0 && dist(p, front) < 2) hitPerson(p, w.dmg); });
    return;
  }
  w.ammo--; audio.tone(player.weapon === 2 ? 260 : 180, 0.08, 0.07);
  // aim along the camera ray so shots go toward the crosshair
  const aimX = player.x - Math.sin(state.yaw) * 45, aimZ = player.z - Math.cos(state.yaw) * 45;
  const a = Math.atan2(aimX - player.x, aimZ - player.z) + rand(-0.02, 0.02) * player.weapon;
  const m = new THREE.Mesh(bulletGeo, glow(0xfff3a0)); scene.add(m);
  bullets.push({ m, x: player.x + Math.sin(a), z: player.z + Math.cos(a), y: player.y + 1.5, vx: Math.sin(a) * 120, vz: Math.cos(a) * 120, life: 0.8, dmg: w.dmg });
}
function hitPerson(p, dmg) {
  p.hp -= dmg; p.flee = 8; p.yaw = Math.atan2(p.x - player.x, p.z - player.z);
  burst(p.x, 1.5, p.z, 0xffc83d, 5); crime(p.x, p.z);
  if (p.hp <= 0) { addPickup('cash', p.x, p.z, true); p.fig.root.visible = false; p.down = 12; }
}

// ---------- pickups and jobs ----------
const PICK_COLORS = { cash: 0x4dff9a, health: 0xff4f81, armor: 0x25e6ff, ammo: 0xffc83d };
const gemGeo = new THREE.OctahedronGeometry(0.65);
function addPickup(type, x, z, once = false) {
  const m = new THREE.Mesh(gemGeo, glow(PICK_COLORS[type])); m.position.set(x, 1.1, z); scene.add(m);
  halo(PICK_COLORS[type], 3.5, 0, 0, 0, m);
  pickups.push({ type, x, z, m, once, wait: 0 });
}
const beacon = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.5, 40, 24, 1, true),
  new THREE.MeshBasicMaterial({ color: 0xff2e93, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
scene.add(beacon);
function roadPoint(from, min, max) {
  const all = [];
  ROADS.forEach(x => ROADS.forEach(z => { const d = Math.hypot(x - from.x, z - from.z); if (d > min && d < max) all.push({ x, z }); }));
  return pick(all.length ? all : [{ x: 0, z: 0 }]);
}
function moveBeacon(p) { beacon.position.set(p.x, 18, p.z); }
function startMission() {
  const kind = ['courier', 'circuit', 'heat'][state.jobs % 3];
  const m = state.mission = { kind, left: 1, time: 45, reward: 700 };
  if (kind === 'courier') Object.assign(m, { title: 'NOODLE COURIER', text: 'Deliver the hot order before it goes cold.' });
  if (kind === 'circuit') Object.assign(m, { title: 'BRIDGE CIRCUIT', text: 'Hit 4 checkpoints. Each one adds time.', left: 4, reward: 1200, time: 35 });
  if (kind === 'heat') {
    Object.assign(m, { title: 'HOT PACKAGE', text: 'The patrol is onto you. Reach the drop with the package.', reward: 1500, time: 75 });
    addWanted(2);
  }
  moveBeacon(roadPoint(player, 130, 300)); toast('JOB STARTED: ' + m.title);
}
function endMission() { state.mission = null; moveBeacon(roadPoint(player, 50, 140)); }
function updateMission(dt) {
  beacon.rotation.y += dt;
  const m = state.mission, d = Math.hypot(beacon.position.x - player.x, beacon.position.z - player.z);
  if (!m) { if (d < 5) startMission(); return; }
  m.time -= dt;
  if (m.time <= 0) { toast('JOB FAILED'); return endMission(); }
  if (d > 6) return;
  audio.tone(660, 0.2, 0.1, 'sine');
  if (--m.left > 0) { m.time += 18; moveBeacon(roadPoint(player, 90, 220)); return toast(m.left + ' CHECKPOINTS LEFT'); }
  addCash(m.reward); state.jobs++; toast('JOB DONE +$' + m.reward); endMission();
}

// ---------- update ----------
const keys = {};
const down = (...k) => k.some(c => keys[c]) ? 1 : 0;
function updatePlayer(dt) {
  const fwd = down('KeyW') - down('KeyS');
  const side = down('KeyD') - down('KeyA');
  const speed = fwd || side ? (down('ShiftLeft', 'ShiftRight') ? 14 : 8) : 0;
  if (speed) {
    const a = state.yaw + Math.PI - Math.atan2(side, fwd);
    player.yaw = a; player.x += Math.sin(a) * speed * dt; player.z += Math.cos(a) * speed * dt;
  }
  if (keys.Space && player.y === 0) player.vy = 10;
  player.vy -= 26 * dt; player.y = Math.max(0, player.y + player.vy * dt);
  if (player.y === 0) player.vy = 0;
  collide(player, 0.6);
  if (player.y === 0) {
    if (inWater(player.x, player.z)) { burst(player.x, -1, player.z, 0x7fe9ff, 15); Object.assign(player, player.safe); toast('SPLASH! YOU SWAM BACK'); hurt(10); }
    else if (nearRoad(player.x) || nearRoad(player.z)) player.safe = { x: player.x, z: player.z };
  }
  if (player.fire || keys.Fire) attack();
  if (keys.Fire || player.fire) player.yaw = state.yaw + Math.PI;
  hero.root.position.set(player.x, player.y, player.z); hero.root.rotation.y = player.yaw;
  animatePerson(hero, dt, speed, player.weapon > 0 || player.cool > 0.2);
}
function drive(c, dt) {
  const gas = down('KeyW') - down('KeyS');
  const steer = down('KeyA') - down('KeyD');
  const boost = down('ShiftLeft', 'ShiftRight'), drift = keys.Space;
  const max = c.max * (boost ? 1.25 : 1);
  if (c.y === 0) {
    c.speed += gas * c.acc * (boost ? 1.4 : 1) * dt;
    if (!gas) c.speed *= Math.pow(0.35, dt);
    if (drift) c.speed *= Math.pow(0.6, dt);
    c.yaw += steer * (drift ? 2.9 : 1.9) * clamp(c.speed / 14, -1, 1) * dt;
  }
  c.speed = clamp(c.speed, -c.max * 0.35, max);
  c.x += Math.sin(c.yaw) * c.speed * dt; c.z += Math.cos(c.yaw) * c.speed * dt;
  if (drift && Math.abs(c.speed) > 18 && steer) burst(c.x - Math.sin(c.yaw) * 2.4, 0.2, c.z - Math.cos(c.yaw) * 2.4, 0x7fe9ff, 1);
  c.vy -= 26 * dt; c.y = Math.max(0, c.y + c.vy * dt);
  if (c.y === 0) c.vy = 0;
  if (collide(c, 1.7)) {
    if (Math.abs(c.speed) > 20) { damageCar(c, Math.abs(c.speed) * 0.5); audio.tone(70, 0.2, 0.12); }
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
function updateCars(dt) {
  for (const c of cars) {
    if (c === player.car) drive(c, dt);
    else if (c.ai) {
      const chasing = c.type === 'patrol' && state.wanted > 0 && dist(c, player) < 100;
      if (chasing) {
        c.chased = true;
        c.yaw += clamp(angleDiff(Math.atan2(player.x - c.x, player.z - c.z), c.yaw), -2.5 * dt, 2.5 * dt);
        const goal = dist(c, player) < 5 ? 0 : 18 + state.wanted * 4;
        c.speed += clamp(goal - c.speed, -45 * dt, 20 * dt);
        if (dist(c, player) < 30 && state.wanted > 1 && Math.random() < dt * 0.25 * state.wanted) { audio.tone(200, 0.06, 0.04); hurt(player.car ? 2 : 5); }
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
        c.speed += clamp((blocked ? 0 : turning ? 7 : 14) - c.speed, -40 * dt, 14 * dt);
      }
      c.x += Math.sin(c.yaw) * c.speed * dt; c.z += Math.cos(c.yaw) * c.speed * dt;
      collide(c, 1.7);
      if (inWater(c.x, c.z)) placeTraffic(c);
    }
    // bumping between the player's car and others
    if (player.car && c !== player.car && dist(c, player.car) < 3.4) {
      const d = dist(c, player.car) || 1, nx = (c.x - player.car.x) / d, nz = (c.z - player.car.z) / d;
      c.x += nx * (3.4 - d); c.z += nz * (3.4 - d);
      const impact = Math.abs(player.car.speed);
      if (impact > 15) { player.car.speed *= 0.55; damageCar(player.car, 8); if (player.car) damageCar(c, impact); if (c.type === 'patrol' && !state.wanted) addWanted(1); }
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
  if (!state.wanted) { state.arrest = 0; return; }
  const patrols = cars.filter(c => c.type === 'patrol' && c.ai);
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
  const seen = patrols.some(c => dist(c, player) < 60);
  state.calm = seen ? 0 : state.calm + dt;
  if (state.calm > 9) { state.calm = 0; state.wanted--; toast(state.wanted ? 'LOSING THEM…' : 'YOU ESCAPED'); }
  const cornered = patrols.some(c => dist(c, player) < 6) && (!player.car || Math.abs(player.car.speed) < 3);
  state.arrest = cornered ? state.arrest + dt : 0;
  if (state.arrest > 2.5) gameOver('DETAINED', 'The Tide Patrol let you go after a $300 fine.', 300);
}
function updateThings(dt) {
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i]; let hit = false;
    for (let s = 0; s < 3 && !hit; s++) {
      b.x += b.vx * dt / 3; b.z += b.vz * dt / 3;
      const p = people.find(o => o.hp > 0 && dist(o, b) < 0.9);
      const c = !p && cars.find(o => dist(o, b) < 2);
      if (p) { hitPerson(p, b.dmg); hit = true; }
      else if (c) { if (c.type === 'patrol' && !state.wanted) addWanted(1); burst(b.x, b.y, b.z, 0xfff3a0, 3); damageCar(c, b.dmg); hit = true; }
      else if (buildings.some(o => b.x > o.minX && b.x < o.maxX && b.z > o.minZ && b.z < o.maxZ)) hit = true;
    }
    b.life -= dt; b.m.position.set(b.x, b.y, b.z);
    if (hit || b.life <= 0) { scene.remove(b.m); bullets.splice(i, 1); }
  }
  for (let i = pickups.length - 1; i >= 0; i--) {
    const k = pickups[i];
    k.m.rotation.y += dt * 2;
    if (k.wait > 0) { k.wait -= dt; k.m.visible = k.wait <= 0; continue; }
    if (dist(k, player) > 2.6) continue;
    if (k.type === 'cash') addCash(125);
    if (k.type === 'health') player.hp = Math.min(100, player.hp + 40);
    if (k.type === 'armor') player.armor = Math.min(100, player.armor + 50);
    if (k.type === 'ammo') { WEAPONS[1].ammo += 30; WEAPONS[2].ammo += 60; }
    toast(k.type.toUpperCase() + ' COLLECTED'); audio.tone(780, 0.15, 0.08, 'sine');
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
  const ty = player.y + 2.4, want = state.zoom + (player.car ? 3 + Math.abs(player.car.speed) * 0.05 : 0);
  const cp = Math.cos(state.pitch);
  let d = 1;
  // pull the camera in if a building is in the way
  for (; d < want; d += 0.5) {
    const x = player.x + Math.sin(state.yaw) * cp * d, z = player.z + Math.cos(state.yaw) * cp * d, y = ty + Math.sin(state.pitch) * d;
    if (buildings.some(b => y < b.h && x > b.minX - 0.5 && x < b.maxX + 0.5 && z > b.minZ - 0.5 && z < b.maxZ + 0.5)) { d -= 0.5; break; }
  }
  d = clamp(d, 1, want);
  camera.position.set(player.x + Math.sin(state.yaw) * cp * d, ty + Math.sin(state.pitch) * d, player.z + Math.cos(state.yaw) * cp * d);
  // look slightly above the player so the crosshair stays clear of the character
  camera.lookAt(player.x, ty + 0.8, player.z);
}

// ---------- HUD ----------
$('stars').innerHTML = '<span>★</span>'.repeat(5);
const starEls = [...$('stars').children];
function updateHud() {
  $('cash').textContent = '$' + Math.floor(state.cash);
  $('healthBar').style.width = clamp(player.hp, 0, 100) + '%';
  $('armorBar').style.width = clamp(player.armor, 0, 100) + '%';
  starEls.forEach((s, i) => s.classList.toggle('on', i < state.wanted));
  const w = WEAPONS[player.weapon];
  $('weaponName').textContent = w.name; $('ammo').textContent = w.ammo === undefined ? '∞' : w.ammo;
  if (player.car) $('carBar').style.width = clamp(player.car.hp / player.car.maxHp * 100, 0, 100) + '%';
  const m = state.mission;
  $('missionTitle').textContent = m ? m.title : 'FREE ROAM';
  $('missionText').textContent = m ? m.text : 'Enter the pink beacon to start a job.';
  const meters = Math.round(Math.hypot(beacon.position.x - player.x, beacon.position.z - player.z));
  $('missionTimer').textContent = (m ? Math.ceil(m.time) + 's · ' : '') + meters + ' m';
}
const map = $('map').getContext('2d');
function drawMap() {
  const k = 0.65;
  map.fillStyle = '#06324a'; map.fillRect(0, 0, 180, 180);
  map.save(); map.translate(90, 90); map.rotate(state.yaw); map.scale(k, k); map.translate(-player.x, -player.z);
  map.fillStyle = '#1b2440'; map.fillRect(-360, -360, 720, 720);
  map.fillStyle = '#06324a';
  CANALS_X.forEach(c => map.fillRect(c - 12, -360, 24, 720));
  CANALS_Z.forEach(c => map.fillRect(-360, c - 12, 720, 24));
  map.fillStyle = '#56648c';
  ROADS.forEach(r => { map.fillRect(r - 6, -328, 12, 656); map.fillRect(-328, r - 6, 656, 12); });
  const dot = (x, z, color, r) => { map.fillStyle = color; map.beginPath(); map.arc(x, z, r, 0, 7); map.fill(); };
  cars.forEach(c => { if (c !== player.car) dot(c.x, c.z, c.type === 'patrol' ? '#35a0ff' : '#c8d2ea', 4); });
  pickups.forEach(p => { if (p.wait <= 0) dot(p.x, p.z, '#4dff9a', 3); });
  const dx = beacon.position.x - player.x, dz = beacon.position.z - player.z, f = Math.min(1, 120 / (Math.hypot(dx, dz) || 1));
  dot(player.x + dx * f, player.z + dz * f, '#ff2e93', 9);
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
function release() { Object.keys(keys).forEach(k => { keys[k] = false; }); player.fire = false; }
function setPause(p) {
  if (!state.running || state.over) return;
  state.paused = p; release(); audio.mute(p); $('pauseScreen').classList.toggle('hidden', !p);
  if (p) { if (document.pointerLockElement) document.exitPointerLock(); } else lockMouse();
}
function setWeapon(i) { player.weapon = i % WEAPONS.length; }
addEventListener('keydown', e => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (!state.running || state.over) return;
  if (e.code === 'KeyP' && !e.repeat) return setPause(!state.paused);
  if (state.paused) return;
  keys[e.code] = true;
  if (e.repeat) return;
  if (e.code === 'KeyE' || e.code === 'KeyF') useCar();
  if (e.code === 'KeyR') audio.cycle();
  if (['KeyQ', 'ArrowRight', 'ArrowUp'].includes(e.code)) setWeapon(player.weapon + 1);
  if (['ArrowLeft', 'ArrowDown'].includes(e.code)) setWeapon(player.weapon + WEAPONS.length - 1);
  if (/^Digit[123]$/.test(e.code)) setWeapon(Number(e.code.slice(5)) - 1);
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', release);
let drag = null;
const canvas = renderer.domElement;
function look(dx, dy) {
  state.yaw -= dx * 0.0028; state.pitch = clamp(state.pitch + dy * 0.0022, 0.05, 1.1); state.lookIdle = 0;
}
canvas.addEventListener('pointerdown', e => {
  audio.init();
  if (e.pointerType === 'mouse') {
    if (document.pointerLockElement !== canvas) lockMouse();
    if (e.button === 0) player.fire = true;
  }
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
});
addEventListener('pointerup', e => { if (e.pointerType === 'mouse') player.fire = false; if (drag && drag.id === e.pointerId) drag = null; });
addEventListener('pointermove', e => {
  if (!state.running || state.paused) return;
  if (document.pointerLockElement === canvas) look(e.movementX, e.movementY);
  else if (drag && drag.id === e.pointerId) { look((e.clientX - drag.x) * 1.8, (e.clientY - drag.y) * 1.8); drag.x = e.clientX; drag.y = e.clientY; }
});
addEventListener('wheel', e => { state.zoom = clamp(state.zoom + e.deltaY * 0.005, 6, 18); });
let wasLocked = false;
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  if (wasLocked && !locked && !state.paused) setPause(true);
  wasLocked = locked;
});
document.querySelectorAll('[data-key]').forEach(b => {
  const set = v => e => { e.preventDefault(); audio.init(); keys[b.dataset.key] = v; };
  b.addEventListener('pointerdown', set(true));
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => b.addEventListener(n, set(false)));
});
const click = (id, fn) => $(id).addEventListener('click', e => { e.currentTarget.blur(); fn(); });
click('carBtn', useCar);
click('radioBtn', () => audio.cycle());
click('weaponBtn', () => setWeapon(player.weapon + 1));
click('pauseBtn', () => setPause(true));
click('resumeBtn', () => setPause(false));
click('restartBtn', () => { addCash(-100); respawn(); });
click('respawnBtn', respawn);
click('playBtn', () => {
  audio.init(); state.running = true;
  $('startScreen').classList.add('hidden'); $('hud').classList.remove('hidden');
  lockMouse(); toast('WELCOME TO KAIRO ATOLL');
});

// ---------- start ----------
buildCity();
makeCar('sport', 4, 32.5, 0, false);
for (let i = 0; i < 26; i++) {
  const c = makeCar(['sedan', 'cab', 'sedan', 'sport', 'patrol'][i % 5], 0, 0, 0, true);
  placeTraffic(c);
}
for (let i = 0; i < 70; i++) makeWalker();
['cash', 'health', 'armor', 'ammo'].forEach(type => {
  for (let i = 0; i < 7; i++) { const p = roadPoint(player, 30, 450); addPickup(type, p.x + 5, p.z + 5); }
});
moveBeacon({ x: 0, z: 80 });

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!state.paused) {
    water.position.y = -3 + Math.sin(now * 0.0012) * 0.15;
    ripple_scroll(now);
    rain.position.set(camera.position.x, 40 - (now * 0.04) % 50, camera.position.z);
  }
  if (!state.running) {
    camera.position.set(Math.cos(now * 0.0001) * 190, 85, Math.sin(now * 0.0001) * 190);
    camera.lookAt(0, 0, 0);
  } else if (!state.paused && !state.over) {
    state.time += dt; state.lookIdle += dt; player.cool -= dt;
    if (!player.car) updatePlayer(dt);
    updateCars(dt); updatePeople(dt);
    if (!state.over) { updateThings(dt); updateMission(dt); updateLaw(dt); }
    updateCamera(dt); updateHud(); drawMap();
  }
  sky.position.copy(camera.position);
  moonDisc.position.set(camera.position.x + 250, camera.position.y + 230, camera.position.z - 520);
  moon.target.position.set(player.x, 0, player.z);
  moon.position.set(player.x + 40, 80, player.z + 25);
  renderer.render(scene, camera);
}
$('playBtn').disabled = false; $('playBtn').textContent = '▶ PLAY';
requestAnimationFrame(frame);
})();
