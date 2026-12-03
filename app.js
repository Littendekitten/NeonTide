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
  if (x > 900) return false; // jail and prison grounds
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
  const car = { crew: type === 'patrol' && ai ? 2 : 0, out: 0, type, name: t.name, max: t.max, acc: t.acc, hp: t.hp, maxHp: t.hp, x, z, y: 0, vy: 0, yaw, speed: 0, ai, dir: 0, tx: x, tz: z, root, wheels, lights };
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
const state = { running: false, paused: false, over: false, time: 0, cash: 500, wanted: 0, calm: 0, arrest: 0, dark: 0, court: null, jail: null, yaw: Math.PI, pitch: 0.3, zoom: 9, zoomNow: 9, aim: false, creating: false, lookIdle: 9, mission: null, jobs: 0 };
const player = { x: 4, z: 28, y: 0, vy: 0, yaw: 0, hp: 100, armor: 50, weapon: 1, cool: 0, car: null, safe: { x: 4, z: 28 } };

let toastTimer;
function toast(text) {
  $('toast').textContent = text; $('toast').classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2400);
}
function addCash(n) {
  state.cash = Math.max(0, state.cash + n);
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

function hurt(n) {
  if (state.over) return;
  const soak = Math.min(player.armor, n * 0.7);
  player.armor -= soak; player.hp -= n - soak;
  $('damage').style.opacity = 0.7; setTimeout(() => { $('damage').style.opacity = 0; }, 120);
  if (player.hp <= 0 && state.jail) { const a = ARENAS[state.jail.place]; Object.assign(player, { hp: 60, x: a.x, z: a.z + a.half - 2 }); return toast('KNOCKED OUT! GET BACK UP'); }
  if (player.hp <= 0) { const bill = 50 + state.wanted * 50; gameOver('FLATLINED', 'The harbor clinic patched you up. Bill: $' + bill + '.', bill); }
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
      .find(p => !inWater(p.x, p.z) && !buildings.some(b => p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ));
    if (!spot) return toast('NO ROOM TO EXIT HERE');
    leaveCar(); Object.assign(player, spot, { y: 0, vy: 0 });
    return;
  }
  const near = cars.filter(c => dist(c, player) < 5.5).sort((a, b) => dist(a, player) - dist(b, player))[0];
  if (!near) return toast('NO CAR CLOSE ENOUGH');
  const stolen = near.ai;
  if (near.type === 'patrol' && near.crew) { deploy(near); addWanted(2); }
  near.ai = false; player.car = near; hero.root.visible = false;
  $('speedo').classList.remove('hidden'); $('carName').textContent = near.name;
  toast('DRIVING ' + near.name);
  if (stolen) crime(near.x, near.z, near.type === 'patrol' ? 2 : 1);
}

// ---------- police officers ----------
// officers live in the same list as civilians, so bullets, punches and headshots work on them too
const officers = () => people.filter(p => p.cop && p.hp > 0);
function makeOfficer(x, z, car) {
  const fig = makePerson(0x1c3f9e, 0x0c1430);
  box(0.62, 0.17, 0.62, lit(0x0c1430), 0, 2.5, -0.02, fig.root);
  box(0.4, 0.05, 0.24, lit(0x0c1430), 0, 2.43, 0.36, fig.root);
  box(0.16, 0.16, 0.03, glow(0xffd23d), -0.2, 1.65, 0.23, fig.root);
  box(0.77, 0.1, 0.45, glow(0x35a0ff), 0, 1.25, 0, fig.root);
  fig.root.position.set(x, 0, z);
  const o = { cop: true, fig, car, x, z, yaw: rand(0, 6.28), hp: 70, cool: rand(0.5, 1.5), speed: 2.4, down: 0 };
  people.push(o); return o;
}
function removeOfficer(o) { scene.remove(o.fig.root); people.splice(people.indexOf(o), 1); }
function deploy(c) {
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
  cars.forEach(c => { if (c.type === 'patrol') { c.out = 0; c.crew = 2; c.empty = 0; if (c.ai) placeTraffic(c); } });
}
function updateOfficers(dt) {
  let grabbing = false;
  for (const o of people.filter(p => p.cop)) {
    if (o.hp <= 0) {
      o.down -= dt;
      if (o.down > 0) continue;
      if (o.car) { removeOfficer(o); continue; }
      resetWalker(o); o.hp = 70; o.fig.root.visible = true; continue;
    }
    const d = dist(o, player), chasing = state.wanted > 0 && d < 45;
    let goal = null, pace = 0;
    if (chasing) {
      o.yaw = Math.atan2(player.x - o.x, player.z - o.z);
      const reach = player.car ? 3.4 : 2;
      if (d > reach - 0.4) { goal = player; pace = 6.5; }
      if (d < reach && player.y < 1 && (!player.car || Math.abs(player.car.speed) < 3)) grabbing = true;
      o.cool -= dt;
      if (state.wanted > 1 && d < 25 && d > 3 && o.cool <= 0) { o.cool = rand(0.9, 1.8) - state.wanted * 0.1; audio.tone(200, 0.06, 0.05); hurt(player.car ? 2 : 4); }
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
  const stars = state.wanted;
  state.court = { stars, fine: stars * 100 }; state.wanted = 0; state.arrest = 0;
  leaveCar(); showCourt(); saveGame();
}
// jail: 10 seconds per unpaid $10. prison: 10 seconds per unpaid $1
const sentenceFor = unpaid => unpaid >= 100 ? { seconds: unpaid * 10, place: 'PRISON' } : { seconds: Math.ceil(unpaid / 10) * 10, place: 'JAIL' };
function showCourt() {
  openScreen('courtScreen');
  const { stars, fine } = state.court, most = Math.floor(Math.min(state.cash, fine) / 10) * 10;
  $('judgeText').textContent = 'You were arrested with ' + stars + '★. Your fine is $' + fine + '. How much will you pay? Unpaid under $100 means jail: 10 seconds per $10. $100 or more means prison: 10 seconds per $1.';
  Object.assign($('paySlider'), { max: most, value: most });
  updateCourt();
}
function updateCourt() {
  const paid = Number($('paySlider').value) || 0, unpaid = state.court.fine - paid, s = sentenceFor(unpaid);
  $('payInfo').textContent = 'Paying $' + paid + ' of $' + state.court.fine + (unpaid ? ' · unpaid $' + unpaid : '');
  $('verdictBtn').textContent = unpaid ? 'GO TO ' + s.place + ' (' + s.seconds + 's)' + (paid ? ' AND PAY $' + paid : '') : 'PAY $' + paid + ' AND WALK FREE';
}
function verdict(paid) {
  if (!state.court) return;
  paid = clamp(paid, 0, Math.min(state.cash, state.court.fine));
  const unpaid = state.court.fine - paid;
  addCash(-paid); state.court = null;
  if (!unpaid) { walkFree(); return toast('FINE PAID. YOU ARE FREE.'); }
  const s = sentenceFor(unpaid);
  state.jail = { place: s.place, left: s.seconds, weapon: player.weapon }; enterJail(); saveGame();
}
// jail is a small cell block, prison is a big yard; both sit far outside the island
const ARENAS = {
  JAIL: { x: 1000, z: 0, half: 10, wall: 4, inmates: 3, hit: 5, floor: 0x3a4056 },
  PRISON: { x: 1100, z: 0, half: 22, wall: 7, inmates: 8, hit: 7, floor: 0x4a4440 }
};
function buildArenas() {
  Object.values(ARENAS).forEach(a => {
    const { x, z, half: h, wall } = a, size = h * 2 + 2;
    box(size, 1, size, lit(a.floor), x, -0.5, z);
    [[x, z - h - 0.5, size, 1], [x, z + h + 0.5, size, 1], [x - h - 0.5, z, 1, size], [x + h + 0.5, z, 1, size]].forEach(([wx, wz, w, d]) => {
      box(w, wall, d, lit(0x626b86), wx, wall / 2, wz);
      box(w, 0.15, d, glow(0xffb02e), wx, wall, wz);
      buildings.push({ minX: wx - w / 2, maxX: wx + w / 2, minZ: wz - d / 2, maxZ: wz + d / 2, h: wall });
    });
    for (let o = -h + 1; o < h; o += 1.4) box(0.12, wall - 0.5, 0.12, lit(0xaab4cc), x + o, (wall - 0.5) / 2, z - h + 0.4);
    [-1, 1].forEach(s => {
      box(3.5, 0.5, 1.2, lit(0x8a6a4a), x + s * (h - 2.5), 0.5, z + h - 2);
      halo(0xfff0c0, 7, x + s * (h - 0.5), wall + 0.8, z);
      pool(0xffd9a0, h * 1.6, h * 1.6, x + s * h * 0.35, 0.06, z);
    });
  });
}
const inmates = () => people.filter(p => p.inmate);
function clearInmates() { inmates().forEach(removeOfficer); }
function enterJail() {
  const j = state.jail, a = ARENAS[j.place];
  clearInmates(); leaveCar(); release(); endMission();
  state.over = false; state.wanted = 0;
  $('courtScreen').classList.add('hidden');
  Object.assign(player, { x: a.x, z: a.z + a.half - 4, y: 0, vy: 0, weapon: 0, armor: 0, hp: Math.max(player.hp, 60), yaw: Math.PI });
  Object.assign(state, { yaw: 0, pitch: 0.55, zoom: 9 });
  for (let i = 0; i < a.inmates; i++) {
    const fig = makePerson(0xff7a1a, 0xd95f0e), x = a.x + rand(-a.half + 2, a.half - 2), z = a.z + rand(-a.half + 2, 0);
    fig.root.position.set(x, 0, z);
    people.push({ inmate: true, fig, x, z, yaw: 0, hp: 75, cool: rand(1.5, 3), speed: rand(2.5, 4.2), down: 0, swing: 0 });
  }
  $('map').classList.add('hidden'); beacon.visible = false;
  audio.mute(false); lockMouse();
  toast('WELCOME TO ' + j.place + '. NO GUNS. WATCH YOUR BACK.');
}
function updateInmates(dt) {
  const a = ARENAS[state.jail.place];
  for (const p of inmates()) {
    if (p.hp <= 0) {
      p.down -= dt;
      if (p.down <= 0) { p.hp = 75; p.cool = 1.5; p.fig.root.rotation.x = 0; p.fig.root.position.y = 0; }
      continue;
    }
    const d = dist(p, player);
    p.cool -= dt; p.swing -= dt; p.yaw = Math.atan2(player.x - p.x, player.z - p.z);
    const walk = d > 1.6 ? p.speed : 0;
    p.x += Math.sin(p.yaw) * walk * dt; p.z += Math.cos(p.yaw) * walk * dt;
    // keep inmates from stacking on top of each other
    inmates().forEach(o => { const g = dist(o, p); if (o !== p && o.hp > 0 && g < 1.1 && g > 0.01) { p.x += (p.x - o.x) / g * dt * 2; p.z += (p.z - o.z) / g * dt * 2; } });
    collide(p, 0.5);
    if (d < 1.9 && p.cool <= 0 && player.y < 1) { p.cool = rand(1.2, 2.4); p.swing = 0.25; audio.tone(95, 0.09, 0.09); hurt(a.hit); }
    p.fig.root.position.set(p.x, 0, p.z); p.fig.root.rotation.y = p.yaw;
    animatePerson(p.fig, dt, walk * 1.8, p.swing > 0);
  }
}
function updateSentence(dt) {
  const j = state.jail;
  updatePlayer(dt); updateInmates(dt); updateThings(dt);
  j.left = Math.max(0, j.left - dt);
  if (!j.left) { walkFree(); toast('SENTENCE SERVED. YOU ARE FREE.'); }
}
function walkFree() {
  clearInmates(); $('map').classList.remove('hidden'); beacon.visible = true;
  if (state.jail) player.weapon = state.jail.weapon ?? 1;
  state.jail = state.court = null;
  $('courtScreen').classList.add('hidden');
  respawn(); updateHud(); saveGame();
}
$('paySlider').addEventListener('input', updateCourt);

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
  else if (!(car.type === 'patrol' && car.crew)) { addCash(100); crime(car.x, car.z, 2); }
  const killed = car.type === 'patrol' && car.ai ? car.crew : 0;
  car.crew = 0;
  if (car.type === 'patrol') { people.filter(p => p.cop && p.car === car).forEach(p => { p.car = null; resetBeat(p); }); car.out = 0; car.crew = 2; }
  car.hp = car.maxHp; car.ai = true; car.speed = 0; placeTraffic(car);
  if (killed) policeDown(killed);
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
  const t = aimPoint(), from = { x: player.x - Math.sin(state.yaw), y: player.y + 1.8, z: player.z - Math.cos(state.yaw) };
  const spread = player.weapon === 2 ? 0.025 : state.aim || keys.KeyZ ? 0 : 0.006;
  const a = Math.atan2(t.x - from.x, t.z - from.z) + rand(-spread, spread);
  const rise = Math.atan2(t.y - from.y, Math.hypot(t.x - from.x, t.z - from.z)) + rand(-spread, spread);
  const m = new THREE.Mesh(bulletGeo, glow(0xfff3a0)); scene.add(m);
  bullets.push({ m, x: from.x, y: from.y, z: from.z, vx: Math.sin(a) * Math.cos(rise) * 120, vy: Math.sin(rise) * 120, vz: Math.cos(a) * Math.cos(rise) * 120, life: 0.8, dmg: w.dmg });
}
const inBuilding = (x, y, z) => buildings.some(o => y < o.h && x > o.minX && x < o.maxX && z > o.minZ && z < o.maxZ);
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
  const o = camera.position, near = people.filter(p => p.hp > 0 && dist(p, player) < 110);
  const start = Math.max(0.5, Math.hypot(o.x - player.x, o.z - player.z) + 1);
  let x, y, z;
  for (let d = start; d < 110; d += 0.25) {
    x = o.x + view.x * d; y = o.y + view.y * d; z = o.z + view.z * d;
    if (y <= 0 || near.some(p => zone(p, x, y, z)) || inBuilding(x, y, z)) break;
  }
  return { x, y, z };
}
function hitPerson(p, dmg, head) {
  if (head) { dmg = p.hp; burst(p.x, 2.25, p.z, 0xff2448, 12); toast('HEADSHOT!'); audio.tone(980, 0.18, 0.12, 'triangle'); }
  if (p.inmate) {
    p.hp -= dmg; p.cool = Math.max(p.cool, 0.6); burst(p.x, 1.6, p.z, 0xffc83d, 5);
    if (p.hp <= 0) { p.down = 8; p.fig.root.rotation.x = -1.5; p.fig.root.position.y = 0.4; toast('KNOCKOUT!'); }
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
    else if (!state.jail && (nearRoad(player.x) || nearRoad(player.z))) player.safe = { x: player.x, z: player.z };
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
      if (c.type === 'patrol' && (c.out > 0 || !c.crew)) {
        c.speed = 0;
        if (!c.out && !c.crew) { c.empty = (c.empty || 0) + dt; if (c.empty > 30 && dist(c, player) > 90) { c.empty = 0; c.crew = 2; placeTraffic(c); } }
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
    if (p.cop || p.inmate) continue;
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
      if (p) { hitPerson(p, b.dmg, zone(p, b.x, b.y, b.z) === 'head'); hit = true; }
      else if (c) { if (c.type === 'patrol' && !state.wanted) crime(c.x, c.z); burst(b.x, b.y, b.z, 0xfff3a0, 3); damageCar(c, b.dmg); hit = true; }
      else if (b.y <= 0 || inBuilding(b.x, b.y, b.z)) hit = true;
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
  const ease = 1 - Math.exp(-dt * 10);
  state.zoomNow += (state.zoom - state.zoomNow) * ease;
  const aiming = state.aim || keys.KeyZ, fov = aiming ? 28 : 65;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * ease; camera.updateProjectionMatrix(); }
  const first = !player.car && state.zoomNow < 2.6;
  hero.root.visible = !player.car && !first;
  if (first) {
    const eye = player.y + 2.25 * look.height / 100, p = state.pitch - 0.3;
    camera.position.set(player.x - Math.sin(state.yaw) * 0.35, eye, player.z - Math.cos(state.yaw) * 0.35);
    setView(-Math.sin(state.yaw) * Math.cos(p), -Math.sin(p), -Math.cos(state.yaw) * Math.cos(p));
    camera.lookAt(camera.position.x + view.x * 10, eye + view.y * 10, camera.position.z + view.z * 10);
    return;
  }
  const ty = player.y + 2.4, want = Math.max(player.car ? 6 : 2.5, state.zoomNow) + (player.car ? 3 + Math.abs(player.car.speed) * 0.05 : 0);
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
  setView(player.x - camera.position.x, ty + 0.8 - camera.position.y, player.z - camera.position.z);
}

// ---------- HUD ----------
$('stars').innerHTML = '<span>★</span>'.repeat(5);
const starEls = [...$('stars').children];
function updateHud() {
  $('cash').textContent = '$' + Math.floor(state.cash);
  $('healthBar').style.width = clamp(player.hp, 0, 100) + '%';
  $('armorBar').style.width = clamp(player.armor, 0, 100) + '%';
  const t = !player.car && player.weapon > 0 && aimPoint();
  $('crosshair').style.color = t && people.some(p => p.hp > 0 && zone(p, t.x, t.y, t.z) === 'head') ? '#ff2448' : '#7ff3ff';
  $('dark').classList.toggle('hidden', !state.dark); $('darkCount').textContent = state.dark + 'x';
  starEls.forEach((s, i) => s.classList.toggle('on', i < state.wanted));
  const w = WEAPONS[player.weapon];
  $('weaponName').textContent = w.name; $('ammo').textContent = w.ammo === undefined ? '∞' : w.ammo;
  if (player.car) $('carBar').style.width = clamp(player.car.hp / player.car.maxHp * 100, 0, 100) + '%';
  const m = state.mission;
  if (state.jail) { const t = Math.ceil(state.jail.left); $('missionTitle').textContent = state.jail.place; $('missionText').textContent = 'Survive your sentence. Click to punch.'; $('missionTimer').textContent = Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0') + ' left'; return; }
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
  officers().forEach(o => dot(o.x, o.z, '#35a0ff', 3));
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
function release() { Object.keys(keys).forEach(k => { keys[k] = false; }); player.fire = false; state.aim = false; }
function setPause(p) {
  if (!state.running || state.over) return;
  state.paused = p; release(); audio.mute(p); $('pauseScreen').classList.toggle('hidden', !p);
  if (p) { if (document.pointerLockElement) document.exitPointerLock(); } else lockMouse();
}
function setWeapon(i) { if (state.jail) return toast('NO GUNS IN ' + state.jail.place); player.weapon = i % WEAPONS.length; }
addEventListener('keydown', e => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if ((e.ctrlKey || e.metaKey) && ['Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract'].includes(e.code)) { e.preventDefault(); return zoomBy(e.code.includes('Minus') || e.code.includes('Subtract') ? 1.25 : 0.8); }
  if (!state.running || state.over || state.creating) return;
  if (e.code === 'KeyP' && !e.repeat) return setPause(!state.paused);
  if (state.paused) return;
  keys[e.code] = true;
  if (e.repeat) return;
  if (e.code === 'KeyE' || e.code === 'KeyF') useCar();
  if (e.code === 'KeyR') audio.cycle();
  if (e.code === 'KeyK') saveGame(true);
  if (e.code === 'Equal') zoomBy(0.75);
  if (e.code === 'Minus') zoomBy(1.33);
  if (['KeyQ', 'ArrowRight', 'ArrowUp'].includes(e.code)) setWeapon(player.weapon + 1);
  if (['ArrowLeft', 'ArrowDown'].includes(e.code)) setWeapon(player.weapon + WEAPONS.length - 1);
  if (/^Digit[123]$/.test(e.code)) setWeapon(Number(e.code.slice(5)) - 1);
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', release);
let drag = null, pinch = 0;
const fingers = new Map();
const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
function zoomBy(f) { state.zoom = clamp(state.zoom * f, 2, 28); if (state.zoom > 2.6) state.pitch = Math.max(-0.15, state.pitch); }
const canvas = renderer.domElement;
function turnView(dx, dy) {
  const k = camera.fov / 65 || 1;
  state.yaw -= dx * 0.0028 * k; state.pitch = clamp(state.pitch + dy * 0.0022 * k, state.zoom < 2.6 ? -0.6 : -0.15, 1.1); state.lookIdle = 0;
}
canvas.addEventListener('pointerdown', e => {
  audio.init();
  if (e.pointerType === 'mouse') {
    if (document.pointerLockElement !== canvas) lockMouse();
    if (e.button === 0) player.fire = true;
    if (e.button === 2) state.aim = true;
  } else {
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) { drag = null; pinch = spread(); return; }
  }
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
});
canvas.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('pointercancel', e => { fingers.delete(e.pointerId); drag = null; });
addEventListener('pointerup', e => { fingers.delete(e.pointerId); if (e.pointerType === 'mouse') { if (e.button === 2) state.aim = false; else player.fire = false; } if (drag && drag.id === e.pointerId) drag = null; });
addEventListener('pointermove', e => {
  if (state.creating) { if (drag && drag.id === e.pointerId) { spin += (e.clientX - drag.x) * 0.012; drag.x = e.clientX; } return; }
  if (!state.running || state.paused) return;
  if (fingers.has(e.pointerId)) {
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) { const s = spread(); if (s > 10) zoomBy(pinch / s); pinch = s; return; }
  }
  if (document.pointerLockElement === canvas) turnView(e.movementX, e.movementY);
  else if (drag && drag.id === e.pointerId) { turnView((e.clientX - drag.x) * 1.8, (e.clientY - drag.y) * 1.8); drag.x = e.clientX; drag.y = e.clientY; }
});
// the wheel and pinch move the game camera; the page itself must never scale
addEventListener('wheel', e => {
  if (e.ctrlKey) e.preventDefault();
  if (!state.running || state.paused || state.creating) return;
  e.preventDefault();
  const px = e.deltaY * (e.deltaMode === 1 ? 30 : 1) * (e.ctrlKey ? 6 : 1);
  zoomBy(Math.exp(clamp(px, -200, 200) * 0.0022));
}, { passive: false });
['gesturestart', 'gesturechange', 'dblclick'].forEach(n => document.addEventListener(n, e => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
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
click('restartBtn', () => { if (state.jail) { setPause(false); return toast('NO LEAVING BEFORE YOUR TIME IS UP'); } addCash(-100); respawn(); });
click('respawnBtn', respawn);
click('verdictBtn', () => verdict(Number($('paySlider').value) || 0));
click('jailBtn', () => verdict(0));
click('playBtn', () => {
  audio.init();
  const d = readSave();
  if (!d) return openCreator(true);
  loadGame(d); state.running = true; audio.mute(false);
  $('startScreen').classList.add('hidden'); $('hud').classList.remove('hidden');
  if (state.court) return showCourt();
  if (state.jail) return enterJail();
  lockMouse(); toast('WELCOME BACK, ' + look.name.toUpperCase());
});
click('newBtn', () => {
  if (readSave() && !window.confirm('Start a new game? Your current save will be replaced.')) return;
  audio.init(); state.cash = 500; openCreator(true);
});
click('saveBtn', () => { $('saveBtn').textContent = saveGame() ? 'SAVED ✓' : 'COULD NOT SAVE'; setTimeout(() => { $('saveBtn').textContent = 'SAVE GAME'; }, 1500); });
click('charBtn', () => openCreator(false));
click('doneBtn', () => closeCreator(true));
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
  const b = (w, h, d, m, x, y, z, p = root) => box(w, h, d, m, x, y, z, p);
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
  root.scale.set(l.build / 100, l.height / 100, l.build / 100);
  scene.add(root);
  return { root, legs, arms, phase: 0 };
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
function openCreator(isNew) {
  before = { look: { ...look }, isNew };
  state.creating = true; release(); audio.mute(true); stage.visible = true; spin = 0.3;
  ['startScreen', 'pauseScreen', 'hud'].forEach(id => $(id).classList.add('hidden'));
  $('creator').classList.remove('hidden'); $('charName').value = look.name;
  $('doneBtn').textContent = isNew ? 'START GAME' : 'SAVE LOOK';
  if (document.pointerLockElement) document.exitPointerLock();
  renderCreator();
}
function closeCreator(keep) {
  state.creating = false; stage.visible = false; $('creator').classList.add('hidden');
  if (keep) look.name = ($('charName').value || '').trim().slice(0, 14) || 'ROOK';
  else look = before.look;
  dressHero(); hero.root.visible = !player.car; hero.root.position.set(player.x, player.y, player.z);
  hero.legs.concat(hero.arms).forEach(p => { p.rotation.x = 0; });
  if (before.isNew && !keep) return $('startScreen').classList.remove('hidden');
  $('hud').classList.remove('hidden');
  if (before.isNew) { state.running = true; audio.mute(false); lockMouse(); toast('WELCOME TO KAIRO ATOLL, ' + look.name.toUpperCase()); }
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

// ---------- saving ----------
const SAVE_KEY = 'neonTideSave';
function readSave() { try { const d = JSON.parse(localStorage.getItem(SAVE_KEY)); return d && d.look ? d : null; } catch (e) { return null; } }
function saveGame(say) {
  if (!state.running || (state.over && !state.court && !state.jail)) return false;
  const spot = player.car ? player.safe : (inWater(player.x, player.z) || player.y > 0 ? player.safe : player);
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ look, dark: state.dark, court: state.court, jail: state.jail, cash: state.cash, jobs: state.jobs, wanted: state.wanted, x: spot.x, z: spot.z,
      hp: player.hp, armor: player.armor, weapon: player.weapon, ammo: [WEAPONS[1].ammo, WEAPONS[2].ammo],
      car: player.car ? player.car.type : null, zoom: state.zoom, yaw: state.yaw, station: audio.station }));
    if (say) toast('GAME SAVED');
    return true;
  } catch (e) { if (say) toast('THIS BROWSER BLOCKS SAVING'); return false; }
}
function loadGame(d) {
  const num = (v, f) => Number.isFinite(v) ? v : f;
  look = { ...DEFAULT_LOOK, ...d.look }; dressHero();
  Object.assign(state, { dark: num(d.dark, 0), court: d.court || null, jail: d.jail || null, cash: num(d.cash, 500), jobs: num(d.jobs, 0), wanted: num(d.wanted, 0), zoom: num(d.zoom, 9), zoomNow: num(d.zoom, 9), yaw: num(d.yaw, Math.PI) });
  Object.assign(player, { x: num(d.x, 4), z: num(d.z, 28), hp: Math.max(1, num(d.hp, 100)), armor: num(d.armor, 50), weapon: num(d.weapon, 1) % 3 });
  player.safe = { x: player.x, z: player.z };
  if (d.ammo) { WEAPONS[1].ammo = num(d.ammo[0], 60); WEAPONS[2].ammo = num(d.ammo[1], 120); }
  if (d.car && CAR_TYPES[d.car]) makeCar(d.car, player.x, player.z, 0, false);
  audio.station = num(d.station, 0) % audio.stations.length; $('radioName').textContent = audio.stations[audio.station].name;
}
setInterval(() => { if (!state.paused && !state.creating) saveGame(); }, 10000);
addEventListener('beforeunload', () => saveGame());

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
buildCity();
buildArenas();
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
  if (state.creating) studioFrame(dt);
  else if (!state.running) {
    camera.position.set(Math.cos(now * 0.0001) * 190, 85, Math.sin(now * 0.0001) * 190);
    camera.lookAt(0, 0, 0);
  } else if (!state.paused && !state.over && state.jail) {
    state.time += dt; state.lookIdle += dt; player.cool -= dt;
    updateSentence(dt); audio.mute(false); updateCamera(dt); updateHud();
  } else if (!state.paused && !state.over) {
    state.time += dt; state.lookIdle += dt; player.cool -= dt;
    if (!player.car) updatePlayer(dt);
    updateCars(dt); updatePeople(dt); if (!state.over) updateOfficers(dt);
    if (!state.over) { updateThings(dt); updateMission(dt); updateLaw(dt); }
    updateCamera(dt); updateHud(); drawMap();
  }
  sky.position.copy(camera.position);
  moonDisc.position.set(camera.position.x + 250, camera.position.y + 230, camera.position.z - 520);
  const focus = state.creating ? STUDIO : { x: player.x, y: 0, z: player.z };
  moon.target.position.set(focus.x, focus.y, focus.z);
  moon.position.set(focus.x + 40, focus.y + 80, focus.z + 25);
  renderer.render(scene, camera);
}
$('playBtn').disabled = false; $('playBtn').textContent = readSave() ? '▶ CONTINUE' : '▶ PLAY';
if (readSave()) $('newBtn').classList.remove('hidden');
requestAnimationFrame(frame);
})();
