/* ED&G™ site: one continuous 3D world behind the page. Scrolling flies the camera
   from station to station (three.js, served locally from /vendor, no external requests). */
import * as THREE from './vendor/three.module.min.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';
import { Reflector } from './vendor/Reflector.js';

const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch (e) { return false; }
}

const COL = {
  navy: 0x1a2744, navyDeep: 0x0f1830, navyLight: 0x2a4278,
  teal: 0x0e7c86, tealLight: 0x12a0ad, aqua: 0x1f9fb8,
  honey: 0x43a047, green: 0x4caf50, sky: 0x2f6fd0, white: 0xf7f9fc
};
const BG = 0xeef3f8;

/* ---------- helpers ---------- */
function hash(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y) { return noise(x, y) * 0.6 + noise(x * 2.1, y * 2.1) * 0.28 + noise(x * 4.3, y * 4.3) * 0.12; }
const smooth = (f) => f * f * (3 - 2 * f);

function dotTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.85)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function crystal(geo, color, edge, size) {
  const grp = new THREE.Group();
  grp.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    color, emissive: color, emissiveIntensity: 0.2, metalness: 0.55, roughness: 0.18,
    flatShading: true, transparent: true, opacity: 0.92
  })));
  grp.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo),
    new THREE.LineBasicMaterial({ color: edge, transparent: true, opacity: 0.85 })));
  grp.scale.setScalar(size);
  return grp;
}

/* ---------- governance and digital symbols ---------- */
const gloss = (c, e = 0.15, o = 1) => new THREE.MeshPhysicalMaterial({ color: c, emissive: c, emissiveIntensity: e * 0.2, metalness: 0.15, roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.25, transparent: o < 1, opacity: o });
const edgeLines = (geo, c, o = 0.8) => new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: o }));
function extrude(shape, depth, bevel = 0.05) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 24 });
  g.center(); return g;
}
function shieldShape() {
  const s = new THREE.Shape();
  s.moveTo(0, 1.2); s.bezierCurveTo(0.45, 1.02, 0.8, 0.98, 1, 0.98); s.lineTo(1, 0.15);
  s.bezierCurveTo(1, -0.55, 0.5, -1.0, 0, -1.25); s.bezierCurveTo(-0.5, -1.0, -1, -0.55, -1, 0.15);
  s.lineTo(-1, 0.98); s.bezierCurveTo(-0.8, 0.98, -0.45, 1.02, 0, 1.2);
  return s;
}
function tickShape() {
  const s = new THREE.Shape();
  s.moveTo(-0.6, 0.05); s.lineTo(-0.18, -0.38); s.lineTo(0.62, 0.42); s.lineTo(0.46, 0.58); s.lineTo(-0.18, -0.06); s.lineTo(-0.44, 0.21); s.closePath();
  return s;
}
function roundRect(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
const SHIELD_GEO = extrude(shieldShape(), 0.28, 0.06);
const TICK_GEO = extrude(tickShape(), 0.12, 0.03);

function group(size, ...parts) { const g = new THREE.Group(); parts.forEach((p) => g.add(p)); g.scale.setScalar(size); return g; }
function at(mesh, x = 0, y = 0, z = 0) { mesh.position.set(x, y, z); return mesh; }

/* assurance: shield with a tick */
function shieldTick(col, size, tickCol = 0xffffff) {
  return group(size, new THREE.Mesh(SHIELD_GEO, gloss(col, 0.25)), edgeLines(SHIELD_GEO, COL.honey, 0.5), at(new THREE.Mesh(TICK_GEO, gloss(tickCol, 0.5)), 0, 0, 0.24));
}
/* data protection: padlock */
function padlock(col, size) {
  const bodyGeo = extrude(roundRect(1.5, 1.15, 0.18), 0.5, 0.05);
  const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.11, 12, 28, Math.PI), gloss(0xcfd8e6, 0.1));
  shackle.position.y = 0.88;
  const legs = [-0.48, 0.48].map((x) => at(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.32, 12), gloss(0xcfd8e6, 0.1)), x, 0.72, 0));
  const hole = at(new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.1, 16), gloss(COL.navyDeep, 0)), 0, 0.05, 0.31);
  hole.rotation.x = Math.PI / 2;
  const slot = at(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.1), gloss(COL.navyDeep, 0)), 0, -0.15, 0.31);
  return group(size, new THREE.Mesh(bodyGeo, gloss(col, 0.25)), shackle, ...legs, hole, slot);
}
/* digital storage: database stack */
function database(col, size) {
  const parts = [];
  [-0.62, 0, 0.62].forEach((y) => {
    parts.push(at(new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.48, 36), gloss(col, 0.2)), 0, y, 0));
    parts.push(at(new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.03, 6, 48), new THREE.MeshBasicMaterial({ color: COL.honey })), 0, y + 0.24, 0));
  });
  parts.forEach((p) => { if (p.geometry.type === 'TorusGeometry') p.rotation.x = Math.PI / 2; });
  return group(size, ...parts);
}
/* record: document with lines and a tick */
function documentTick(size, accent = COL.tealLight) {
  const page = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.8, 0.08), gloss(0xf2f6fb, 0.15));
  const lines = [0.55, 0.3, 0.05, -0.2].map((y, i) => at(new THREE.Mesh(new THREE.BoxGeometry(i === 3 ? 0.6 : 0.95, 0.08, 0.03), gloss(accent, 0.3)), -0.1 - (i === 3 ? 0.17 : 0), y, 0.06));
  const seal = at(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.06, 28), gloss(COL.honey, 0.4)), 0.38, -0.55, 0.07);
  seal.rotation.x = Math.PI / 2;
  const tick = at(new THREE.Mesh(TICK_GEO, gloss(0xffffff, 0.5)), 0.38, -0.55, 0.12); tick.scale.setScalar(0.32);
  return group(size, page, ...lines, seal, tick);
}
/* data: glowing cube in a wire cube */
function dataCube(col, size) {
  const outer = new THREE.BoxGeometry(1.2, 1.2, 1.2);
  const glass = new THREE.Mesh(outer, gloss(col, 0.15, 0.25));
  const core = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.55), gloss(col, 0.9));
  return group(size, glass, edgeLines(outer, col, 0.95), core);
}
/* education: mortarboard */
function gradCap(size) {
  const board = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 2.2), gloss(COL.tealLight, 0.4));
  board.rotation.y = Math.PI / 4;
  const crown = at(new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.82, 0.62, 28), gloss(COL.navyLight, 0.2)), 0, -0.36, 0);
  const button = at(new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8), gloss(COL.honey, 0.5)), 0, 0.1, 0);
  const cord = at(new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.45, 6), gloss(COL.honey, 0.5)), 0.72, 0.05, 0);
  cord.rotation.z = -1.05;
  const drop = at(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.7, 6), gloss(COL.honey, 0.5)), 1.4, -0.3, 0);
  const tassel = at(new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.35, 12), gloss(COL.honey, 0.6)), 1.4, -0.75, 0);
  return group(size, board, edgeLines(board.geometry, COL.honey, 0.6), crown, button, cord, drop, tassel);
}
/* supply: stacked crates */
function crates(size) {
  const geo = new THREE.BoxGeometry(1, 0.8, 0.8);
  const parts = [[-0.55, -0.42, COL.tealLight], [0.55, -0.42, COL.teal], [0, 0.42, COL.green]].map(([x, y, c]) => {
    const m = at(new THREE.Mesh(geo, gloss(c, 0.2)), x, y, 0);
    m.add(edgeLines(geo, COL.honey, 0.7));
    return m;
  });
  return group(size, ...parts);
}
/* controlled stationery: a numbered stack of forms with a seal */
function formStack(size) {
  const parts = [];
  for (let i = 0; i < 5; i++) parts.push(at(new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.7, 0.05), gloss(i === 4 ? 0xf2f6fb : 0xc9d4e6, 0.12)), i * 0.06, -i * 0.05, i * 0.09 - 0.2));
  const seal = at(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.07, 28), gloss(COL.honey, 0.5)), 0.6, -0.65, 0.22);
  seal.rotation.x = Math.PI / 2;
  const band = at(new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.12, 0.03), gloss(COL.tealLight, 0.4)), 0.15, 0.5, 0.2);
  return group(size, ...parts, seal, band);
}
/* platform: a glowing doorway */
function doorway(size) {
  const mat = gloss(COL.tealLight, 0.3);
  const arch = at(new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.14, 10, 32, Math.PI), mat), 0, 0.6, 0);
  const posts = [-0.8, 0.8].map((x) => at(new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.6, 0.28), mat), x, -0.2, 0));
  const glow = at(new THREE.Mesh(new THREE.PlaneGeometry(1.32, 1.6), new THREE.MeshBasicMaterial({ color: COL.aqua, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false })), 0, -0.2, 0);
  const top = at(new THREE.Mesh(new THREE.CircleGeometry(0.66, 24, 0, Math.PI), glow.material), 0, 0.6, 0);
  return group(size, arch, ...posts, glow, top);
}
/* PRISM: a prism splitting a beam of light */
function lightPrism(size) {
  const geo = new THREE.CylinderGeometry(1, 1, 0.9, 3);
  const prism = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xbfeef2, transparent: true, opacity: 0.45, metalness: 0.2, roughness: 0.05, emissive: COL.aqua, emissiveIntensity: 0.15 }));
  prism.rotation.x = Math.PI / 2;
  prism.add(edgeLines(geo, 0xffffff, 0.9));
  const beam = [-2.6, -0.4, 0, -0.45, 0.05, 0];
  const pts = [...beam];
  [COL.honey, COL.green, COL.aqua, COL.sky].forEach((c, i) => pts.push(0.45, -0.1, 0, 2.6, 0.5 - i * 0.35, 0));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const cols = [1, 1, 1, 1, 1, 1];
  [COL.honey, COL.green, COL.aqua, COL.sky].forEach((c) => { const k = new THREE.Color(c); cols.push(k.r, k.g, k.b, k.r, k.g, k.b); });
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  const rays = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false }));
  return group(size, prism, rays);
}
/* tracking: location pin with a dotted trail */
function trackerPin(size) {
  const head = at(new THREE.Mesh(new THREE.SphereGeometry(0.6, 28, 18), gloss(COL.green, 0.3)), 0, 0.6, 0);
  const tip = at(new THREE.Mesh(new THREE.ConeGeometry(0.52, 1.0, 28), gloss(COL.green, 0.3)), 0, -0.05, 0);
  tip.rotation.x = Math.PI;
  const dotm = at(new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), gloss(0xffffff, 0.5)), 0, 0.62, 0.4);
  const trail = [];
  for (let i = 0; i < 5; i++) trail.push(at(new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), gloss(COL.honey, 0.7)), -0.35 - i * 0.32, -0.6 - Math.sin(i) * 0.12, 0));
  return group(size, head, tip, dotm, ...trail);
}
/* AI and development: a microchip */
function chip(size) {
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.5, 0.22), gloss(COL.navyLight, 0.25));
  const core = at(new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 0.06), gloss(COL.aqua, 0.9)), 0, 0, 0.13);
  const pins = [];
  for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) {
    const o = -0.54 + k * 0.36;
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.3, 0.06), gloss(COL.honey, 0.4));
    if (i === 0) p.position.set(o, 0.88, 0); if (i === 1) p.position.set(o, -0.88, 0);
    if (i === 2) { p.position.set(0.88, o, 0); p.rotation.z = Math.PI / 2; } if (i === 3) { p.position.set(-0.88, o, 0); p.rotation.z = Math.PI / 2; }
    pins.push(p);
  }
  return group(size, body, edgeLines(body.geometry, COL.aqua, 0.7), core, ...pins);
}
/* practical: gear */
function gear(col, size) {
  const s = new THREE.Shape(), T = 10;
  for (let i = 0; i < T * 2; i++) {
    const a0 = (i / (T * 2)) * Math.PI * 2, a1 = ((i + 1) / (T * 2)) * Math.PI * 2, r = i % 2 ? 0.82 : 1.05;
    const p0 = [Math.cos(a0) * r, Math.sin(a0) * r], p1 = [Math.cos(a1) * r, Math.sin(a1) * r];
    if (i === 0) s.moveTo(...p0); else s.lineTo(...p0);
    s.lineTo(...p1);
  }
  const hole = new THREE.Path(); hole.absarc(0, 0, 0.32, 0, Math.PI * 2, true); s.holes.push(hole);
  return group(size, new THREE.Mesh(extrude(s, 0.3, 0.04), gloss(col, 0.3)));
}
/* configured: sliders */
function sliders(size) {
  const parts = [];
  [-0.6, 0, 0.6].forEach((x, i) => {
    parts.push(at(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2, 8), gloss(0xcfd8e6, 0.2)), x, 0, 0));
    parts.push(at(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.26, 0.26), gloss([COL.honey, COL.aqua, COL.green][i], 0.5)), x, [0.45, -0.35, 0.1][i], 0));
  });
  return group(size, ...parts);
}
/* growth: arrow up */
function arrowUp(col, size) {
  const s = new THREE.Shape();
  s.moveTo(0, 1.1); s.lineTo(0.8, 0.2); s.lineTo(0.3, 0.2); s.lineTo(0.3, -1.1); s.lineTo(-0.3, -1.1); s.lineTo(-0.3, 0.2); s.lineTo(-0.8, 0.2); s.closePath();
  return group(size, new THREE.Mesh(extrude(s, 0.3, 0.04), gloss(col, 0.35)));
}

/* =================================================================== */
function initWorld() {
  const canvas = document.getElementById('world');
  if (!canvas) return;
  const narrowStart = window.innerWidth < 760;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, narrowStart ? 1.4 : 1.75));
  renderer.setClearColor(BG, 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(BG, 22, 78);
  scene.background = new THREE.Color(BG);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 160);

  scene.add(new THREE.HemisphereLight(0xffffff, 0xcfdce8, 0.9));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(-8, 10, 6); scene.add(sun);
  const camLight = new THREE.PointLight(0xffffff, 25, 40, 1.4); scene.add(camLight); // travels with the camera

  const dot = dotTexture();
  const updaters = []; // per-frame animations, each limited to when the camera is near

  /* ---------- mirror-gloss floor under the whole route ---------- */
  {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5), q = narrowStart ? 0.45 : 0.6;
    const mirror = new Reflector(new THREE.PlaneGeometry(700, 700), {
      clipBias: 0.003, color: 0xaebdcf,
      textureWidth: Math.round(window.innerWidth * dpr * q), textureHeight: Math.round(window.innerHeight * dpr * q)
    });
    mirror.rotation.x = -Math.PI / 2; mirror.position.set(0, -4.6, -110);
    scene.add(mirror);
    const sheen = new THREE.Mesh(new THREE.PlaneGeometry(700, 700), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.32, depthWrite: false }));
    sheen.rotation.x = -Math.PI / 2; sheen.position.set(0, -4.58, -110);
    scene.add(sheen);
    const grid = new THREE.GridHelper(700, 175, 0x9fc3d6, 0xc9dbe6);
    grid.material.transparent = true; grid.material.opacity = 0.35; grid.position.set(0, -4.56, -110);
    scene.add(grid);
  }

  /* ---------- 1. HERO: triangle terrain, crystals, live network ---------- */
  {
    const W = 56, D = 30, SX = narrowStart ? 48 : 70, SZ = narrowStart ? 26 : 36;
    const geo = new THREE.PlaneGeometry(W, D, SX, SZ);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      pos.setX(i, pos.getX(i) + (hash(i, 1.3) - 0.5) * 0.55);
      pos.setZ(i, pos.getZ(i) + (hash(i, 7.9) - 0.5) * 0.55);
    }
    const base = Float32Array.from(pos.array);
    const colors = new Float32Array(pos.count * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const cLow = new THREE.Color(0xf4f7fb), cMid = new THREE.Color(0xcfe6ee), cHigh = new THREE.Color(0x8fcbd6),
          cPeak = new THREE.Color(0xa9dcae), cHoney = new THREE.Color(COL.tealLight), tmp = new THREE.Color();
    const terrain = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ vertexColors: true, flatShading: true, roughness: 0.2, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.08 }));
    terrain.position.set(0, -4.1, -6);
    const wire = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: COL.tealLight, wireframe: true, transparent: true, opacity: 0.22 }));
    wire.position.copy(terrain.position); wire.position.y += 0.015;
    scene.add(terrain, wire);

    const shape = (t) => {
      for (let i = 0; i < pos.count; i++) {
        const x = base[i * 3], z = base[i * 3 + 2];
        const h = fbm(x * 0.11 + t * 0.045, z * 0.13 - t * 0.07) * 3.4 + Math.max(0, -z) * 0.09 + Math.pow(Math.abs(x) / (W / 2), 2) * 2.2 - 1.1;
        pos.setY(i, h);
        const k = THREE.MathUtils.clamp((h + 0.6) / 4.6, 0, 1);
        if (k < 0.45) tmp.copy(cLow).lerp(cMid, k / 0.45);
        else if (k < 0.8) tmp.copy(cMid).lerp(cHigh, (k - 0.45) / 0.35);
        else tmp.copy(cHigh).lerp(cPeak, (k - 0.8) / 0.2);
        if (hash(i, 3.1) > 0.992) tmp.lerp(cHoney, 0.75);
        colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
      }
      pos.needsUpdate = true; geo.attributes.color.needsUpdate = true; geo.computeBoundingSphere();
    };
    shape(0);
    updaters.push({ z: -6, range: 45, fn: (t) => shape(t) });

    [
      { make: () => shieldTick(COL.tealLight, 1.15), p: [6.2, 2.6, 0.5] },
      { make: () => padlock(COL.honey, 0.7), p: [9.6, 0.9, -2.5] },
      { make: () => dataCube(COL.green, 0.75), p: [4.2, 0.1, 3.0] },
      { make: () => database(COL.sky, 0.55), p: [8.8, 4.7, -4.0] },
      { make: () => documentTick(0.55), p: [-9.5, 4.2, -6.0] },
      { make: () => dataCube(COL.aqua, 0.45), p: [11.5, 3.2, -1.0] }
    ].forEach((sp, i) => {
      const g = sp.make();
      g.position.set(...sp.p); scene.add(g);
      const home = sp.p[1], spin = 0.25 + hash(i, 2) * 0.5;
      updaters.push({ z: sp.p[2], range: 50, fn: (t) => { g.rotation.y = Math.sin(t * spin + i) * 0.7; g.rotation.x = Math.sin(t * 0.5 + i) * 0.2; g.position.y = home + Math.sin(t * 0.8 + i * 1.7) * 0.35; } });
    });

    const N = narrowStart ? 70 : 120, LINK = 2.7, MAXSEG = N * 8;
    const npos = new Float32Array(N * 3), nvel = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      npos[i * 3] = Math.random() < 0.8 ? -3 + Math.random() * 18 : (Math.random() - 0.5) * 30;
      npos[i * 3 + 1] = Math.random() * 7 - 0.5;
      npos[i * 3 + 2] = Math.random() * 14 - 11;
      nvel[i * 3] = (Math.random() - 0.5) * 0.35; nvel[i * 3 + 1] = (Math.random() - 0.5) * 0.18; nvel[i * 3 + 2] = (Math.random() - 0.5) * 0.25;
    }
    const nodeGeo = new THREE.BufferGeometry(); nodeGeo.setAttribute('position', new THREE.BufferAttribute(npos, 3));
    scene.add(new THREE.Points(nodeGeo, new THREE.PointsMaterial({ size: 0.16, map: dot, color: COL.navyLight, transparent: true, depthWrite: false })));
    const lpos = new Float32Array(MAXSEG * 6), lcol = new Float32Array(MAXSEG * 6);
    const linkGeo = new THREE.BufferGeometry();
    linkGeo.setAttribute('position', new THREE.BufferAttribute(lpos, 3));
    linkGeo.setAttribute('color', new THREE.BufferAttribute(lcol, 3));
    scene.add(new THREE.LineSegments(linkGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false })));
    const lc = new THREE.Color(COL.tealLight), hc = new THREE.Color(COL.green);
    const net = (t, dt) => {
      for (let i = 0; i < N; i++) {
        for (let a = 0; a < 3; a++) npos[i * 3 + a] += nvel[i * 3 + a] * dt;
        if (Math.abs(npos[i * 3]) > 15) nvel[i * 3] *= -1;
        if (npos[i * 3 + 1] < -0.5 || npos[i * 3 + 1] > 6.5) nvel[i * 3 + 1] *= -1;
        if (npos[i * 3 + 2] < -11 || npos[i * 3 + 2] > 3) nvel[i * 3 + 2] *= -1;
      }
      nodeGeo.attributes.position.needsUpdate = true;
      let s = 0;
      for (let i = 0; i < N && s < MAXSEG; i++) for (let j = i + 1; j < N && s < MAXSEG; j++) {
        const dx = npos[i * 3] - npos[j * 3], dy = npos[i * 3 + 1] - npos[j * 3 + 1], dz = npos[i * 3 + 2] - npos[j * 3 + 2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < LINK * LINK) {
          const f = (1 - Math.sqrt(d2) / LINK) * 0.7, c = (i + j) % 11 === 0 ? hc : lc, o = s * 6;
          lpos[o] = npos[i * 3]; lpos[o + 1] = npos[i * 3 + 1]; lpos[o + 2] = npos[i * 3 + 2];
          lpos[o + 3] = npos[j * 3]; lpos[o + 4] = npos[j * 3 + 1]; lpos[o + 5] = npos[j * 3 + 2];
          for (let k = 0; k < 2; k++) { lcol[o + k * 3] = 1 - (1 - c.r) * f; lcol[o + k * 3 + 1] = 1 - (1 - c.g) * f; lcol[o + k * 3 + 2] = 1 - (1 - c.b) * f; }
          s++;
        }
      }
      linkGeo.setDrawRange(0, s * 2);
      linkGeo.attributes.position.needsUpdate = true; linkGeo.attributes.color.needsUpdate = true;
    };
    net(0, 0);
    updaters.push({ z: -4, range: 45, fn: net });
  }

  /* ---------- starfield and drifting triangle debris along the whole route ---------- */
  {
    const S = narrowStart ? 900 : 1600;
    const sp = new Float32Array(S * 3), sc = new Float32Array(S * 3);
    const pal = [new THREE.Color(COL.navyLight), new THREE.Color(COL.tealLight), new THREE.Color(COL.sky), new THREE.Color(COL.green)];
    for (let i = 0; i < S; i++) {
      sp[i * 3] = (Math.random() - 0.5) * 120; sp[i * 3 + 1] = Math.random() * 60 - 12; sp[i * 3 + 2] = 20 - Math.random() * 290;
      pal[Math.random() < 0.06 ? 3 : Math.floor(Math.random() * 3)].toArray(sc, i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(sp, 3)); g.setAttribute('color', new THREE.BufferAttribute(sc, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 0.14, map: dot, vertexColors: true, transparent: true, opacity: 0.45, depthWrite: false })));

    const D = narrowStart ? 60 : 110;
    const debrisMat = new THREE.MeshPhysicalMaterial({ metalness: 0.1, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 });
    const half = Math.ceil(D / 2);
    const capsMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.8, 0.8, 0.8), debrisMat, half);
    const tabsMesh = new THREE.InstancedMesh(SHIELD_GEO, debrisMat, D - half);
    const meshFor = (i) => (i < half ? [capsMesh, i] : [tabsMesh, i - half]);
    const dummy = new THREE.Object3D(), spinv = [], dc = [new THREE.Color(0xffffff), new THREE.Color(COL.navyLight), new THREE.Color(COL.tealLight), new THREE.Color(COL.green)];
    const homes = [];
    for (let i = 0; i < D; i++) {
      let x = (Math.random() - 0.5) * 50; if (Math.abs(x) < 7) x += Math.sign(x || 1) * 7;
      homes.push([x, Math.random() * 30 - 2, -20 - Math.random() * 230, 0.2 + Math.random() * 0.7]);
      spinv.push([Math.random() - 0.5, Math.random() - 0.5]);
      const [m, k] = meshFor(i);
      m.setColorAt(k, dc[Math.random() < 0.15 ? 3 : Math.floor(Math.random() * 3)]);
    }
    scene.add(capsMesh, tabsMesh);
    const place = (t) => {
      for (let i = 0; i < D; i++) {
        const h = homes[i];
        dummy.position.set(h[0], h[1] + Math.sin(t * 0.5 + i) * 0.5, h[2]);
        dummy.rotation.set(t * spinv[i][0], t * spinv[i][1], 0);
        dummy.scale.setScalar(h[3]);
        dummy.updateMatrix();
        const [m, k] = meshFor(i); m.setMatrixAt(k, dummy.matrix);
      }
      capsMesh.instanceMatrix.needsUpdate = true; tabsMesh.instanceMatrix.needsUpdate = true;
    };
    place(0);
    updaters.push({ z: null, fn: (t) => place(t) });
  }

  /* ---------- THE AUDIT TRAIL: one glowing record line through every section ---------- */
  const trailPts = [[3, -1.5, -4], [6, 1, -18], [2, 4, -34], [-5, 6, -50], [-2, 8, -66], [6, 9, -82], [4, 10, -100], [-4, 11, -116],
    [-2, 12, -134], [4, 12, -152], [0, 12.5, -170], [-4, 13, -188], [0, 13.5, -206], [0, 14, -224], [0, 14, -238]].map((p) => new THREE.Vector3(p[0], -1.5 + (p[1] + 1.5) * 0.45, p[2]));
  const trail = new THREE.CatmullRomCurve3(trailPts, false, 'centripetal');
  const UP = new THREE.Vector3(0, 1, 0);
  const frameAt = (u) => {
    const p = trail.getPointAt(THREE.MathUtils.clamp(u, 0, 1)), tg = trail.getTangentAt(THREE.MathUtils.clamp(u, 0, 1));
    const r = new THREE.Vector3().crossVectors(tg, UP).normalize();
    return { p, tg, r };
  };
  scene.add(new THREE.Mesh(new THREE.TubeGeometry(trail, 600, 0.16, 8), gloss(COL.tealLight, 1.2)));
  scene.add(new THREE.Mesh(new THREE.TubeGeometry(trail, 600, 0.6, 10), new THREE.MeshBasicMaterial({ color: COL.tealLight, transparent: true, opacity: 0.1, depthWrite: false })));
  // records travelling along the trail: every action leaves an entry
  const REC = narrowStart ? 70 : 130, recPos = new Float32Array(REC * 3);
  const recGeo = new THREE.BufferGeometry(); recGeo.setAttribute('position', new THREE.BufferAttribute(recPos, 3));
  scene.add(new THREE.Points(recGeo, new THREE.PointsMaterial({ size: 0.42, map: dot, color: COL.navyLight, transparent: true, depthWrite: false })));
  const tmpV = new THREE.Vector3();
  const moveRecords = (t) => {
    for (let i = 0; i < REC; i++) { trail.getPointAt((((i / REC) + t * 0.012) % 1 + 1) % 1, tmpV); tmpV.toArray(recPos, i * 3); }
    recGeo.attributes.position.needsUpdate = true;
  };
  moveRecords(0);
  updaters.push({ z: null, fn: moveRecords });

  // a tick that pops in once the camera has passed its checkpoint
  const checkpoints = [];
  const addTick = (pos, u, size = 1) => {
    const tk = group(0.001, new THREE.Mesh(TICK_GEO, gloss(COL.green, 0.7)));
    tk.position.copy(pos); scene.add(tk);
    checkpoints.push({ u, tick: tk, size });
  };

  /* ---------- 2. PRODUCTS: seven checkpoints beside the trail ---------- */
  {
    const makers = [() => gradCap(1.0), () => crates(0.9), () => formStack(0.85), () => doorway(0.9), () => lightPrism(0.65), () => trackerPin(0.85), () => chip(0.85)];
    makers.forEach((make, i) => {
      const u = 0.1 + i * 0.027, side = i % 2 ? -1 : 1;
      const { p, tg, r } = frameAt(u);
      const c = p.clone().addScaledVector(r, 5.8 + (i % 2) * 1.5).addScaledVector(UP, 1.2 + (i % 2) * 2.2);
      const gate = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.07, 6, 6), gloss(i % 2 ? COL.honey : COL.tealLight, 0.7));
      gate.position.copy(c); gate.lookAt(c.clone().sub(tg)); gate.rotateZ(Math.PI / 6); scene.add(gate);
      const sym = make(); sym.position.copy(c); scene.add(sym);
      addTick(c.clone().addScaledVector(UP, 3), u);
      updaters.push({ z: c.z, range: 50, fn: (t) => { sym.rotation.y = Math.sin(t * 0.7 + i) * 0.6; gate.rotation.z += 0.002; } });
    });
  }

  /* ---------- 3. TP READY: honey monument with orbiting shards ---------- */
  const tpCentre = (() => { const f = frameAt(0.36); return f.p.clone().addScaledVector(f.r, 8).addScaledVector(UP, 3.5); })();
  {
    const grp = new THREE.Group(); grp.position.copy(tpCentre); scene.add(grp);
    const core = gradCap(2.6);
    grp.add(core);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(5, 0.03, 6, 140), new THREE.MeshBasicMaterial({ color: COL.honey, transparent: true, opacity: 0.6, depthWrite: false }));
    halo.rotation.x = 1.25; grp.add(halo);
    const shards = [];
    for (let i = 0; i < 9; i++) {
      const s = i % 3 === 0 ? documentTick(0.42) : group(0.75, new THREE.Mesh(TICK_GEO, gloss(i % 2 ? COL.green : COL.tealLight, 0.5)));
      grp.add(s); shards.push(s);
    }
    const glow = new THREE.PointLight(COL.honey, 80, 30, 1.5); grp.add(glow);
    updaters.push({ z: tpCentre.z, range: 60, fn: (t, dt) => {
      core.rotation.y += dt * 0.4; core.rotation.x = 0.85 + Math.sin(t * 0.4) * 0.1;
      halo.rotation.z = t * 0.2;
      shards.forEach((s, i) => {
        const a = t * 0.5 + (i / shards.length) * Math.PI * 2;
        s.position.set(Math.cos(a) * 5, Math.sin(a * 2) * 0.8, Math.sin(a) * 5 * 0.35);
        s.rotation.y = Math.sin(t + i) * 0.6;
      });
    } });
  }

  /* ---------- 4. ADVANCED DEVELOPMENT: the neural orb ---------- */
  const orb = new THREE.Group(); orb.position.set(5, 10, -122); scene.add(orb);
  {
    const ico = new THREE.IcosahedronGeometry(2.3, 2);
    const p = ico.attributes.position;
    const map = new Map(), verts = [], idx = [];
    for (let i = 0; i < p.count; i++) {
      const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
      if (!map.has(k)) { map.set(k, verts.length); verts.push(new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i))); }
      idx.push(map.get(k));
    }
    const edgeSet = new Set(), edges = [], adj = verts.map(() => []);
    for (let f = 0; f < idx.length; f += 3) {
      [[idx[f], idx[f + 1]], [idx[f + 1], idx[f + 2]], [idx[f + 2], idx[f]]].forEach(([a, b]) => {
        const k = a < b ? `${a}-${b}` : `${b}-${a}`;
        if (!edgeSet.has(k)) { edgeSet.add(k); adj[a].push(edges.length); adj[b].push(edges.length); edges.push([a, b]); }
      });
    }
    verts.forEach((v, i) => v.multiplyScalar(1 + (hash(i, 9.2) - 0.5) * 0.12));
    const inner = new THREE.Group(); orb.add(inner);
    const ePos = new Float32Array(edges.length * 6);
    edges.forEach(([a, b], i) => { verts[a].toArray(ePos, i * 6); verts[b].toArray(ePos, i * 6 + 3); });
    const eGeo = new THREE.BufferGeometry(); eGeo.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
    inner.add(new THREE.LineSegments(eGeo, new THREE.LineBasicMaterial({ color: COL.navyLight, transparent: true, opacity: 0.35, depthWrite: false })));
    const nPos = new Float32Array(verts.length * 3), nCol = new Float32Array(verts.length * 3);
    const palette = [new THREE.Color(COL.navyLight), new THREE.Color(COL.tealLight), new THREE.Color(COL.sky), new THREE.Color(COL.green)];
    verts.forEach((v, i) => { v.toArray(nPos, i * 3); palette[hash(i, 4.4) > 0.9 ? 3 : Math.floor(hash(i, 5.5) * 3)].toArray(nCol, i * 3); });
    const nGeo = new THREE.BufferGeometry();
    nGeo.setAttribute('position', new THREE.BufferAttribute(nPos, 3)); nGeo.setAttribute('color', new THREE.BufferAttribute(nCol, 3));
    inner.add(new THREE.Points(nGeo, new THREE.PointsMaterial({ size: 0.22, map: dot, vertexColors: true, transparent: true, depthWrite: false })));
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.05, 1), new THREE.MeshStandardMaterial({ color: COL.teal, emissive: COL.tealLight, emissiveIntensity: 0.35, flatShading: true, metalness: 0.5, roughness: 0.25 }));
    core.add(new THREE.LineSegments(new THREE.EdgesGeometry(core.geometry), new THREE.LineBasicMaterial({ color: COL.honey, transparent: true, opacity: 0.6 })));
    inner.add(core);
    const rm = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false });
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(3.15, 0.012, 6, 160), rm(COL.honey, 0.7));
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(3.45, 0.008, 6, 160), rm(COL.aqua, 0.5));
    ring1.rotation.set(1.2, 0.2, 0); ring2.rotation.set(-0.9, 0.6, 0.3); orb.add(ring1, ring2);
    const S = 46;
    const sig = Array.from({ length: S }, (_, i) => ({ e: Math.floor(hash(i, 8.8) * edges.length), t: hash(i, 6.1), dir: 1, speed: 0.6 + hash(i, 3.3) * 0.9 }));
    const sPos = new Float32Array(S * 3);
    const sGeo = new THREE.BufferGeometry(); sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    inner.add(new THREE.Points(sGeo, new THREE.PointsMaterial({ size: 0.3, map: dot, color: COL.green, transparent: true, depthWrite: false })));
    const va = new THREE.Vector3();
    const step = (t, dt) => {
      sig.forEach((s, i) => {
        s.t += dt * s.speed;
        if (s.t >= 1) {
          const [a, b] = edges[s.e], at = s.dir === 1 ? b : a;
          const opts = adj[at].filter((e) => e !== s.e);
          s.e = opts[Math.floor(Math.random() * opts.length)]; s.dir = edges[s.e][0] === at ? 1 : -1; s.t = 0;
        }
        const [a, b] = edges[s.e];
        const from = s.dir === 1 ? verts[a] : verts[b], to = s.dir === 1 ? verts[b] : verts[a];
        va.copy(from).lerp(to, s.t).toArray(sPos, i * 3);
      });
      sGeo.attributes.position.needsUpdate = true;
      inner.rotation.y = t * 0.18; inner.rotation.x = Math.sin(t * 0.25) * 0.15;
      core.rotation.y = -t * 0.5; core.rotation.z = t * 0.2; core.scale.setScalar(1 + Math.sin(t * 2.2) * 0.04);
      ring1.rotation.z = t * 0.3; ring2.rotation.z = -t * 0.22;
    };
    step(0, 0.01);
    updaters.push({ z: -122, range: 60, fn: step });
  }

  /* ---------- 5. HOW WE WORK: six checkpoint gates the trail runs through ---------- */
  {
    const gc = [COL.tealLight, COL.navyLight, COL.honey, COL.tealLight, COL.green, COL.honey];
    const symbols = [() => shieldTick(COL.tealLight, 0.9), () => gear(COL.sky, 0.9), () => sliders(0.85), () => padlock(COL.honey, 0.8), () => database(COL.green, 0.65), () => arrowUp(COL.honey, 0.85)];
    gc.forEach((c, i) => {
      const u = 0.62 + i * 0.024;
      const { p, tg, r } = frameAt(u);
      const g = new THREE.Group(); g.position.copy(p); g.lookAt(p.clone().sub(tg)); scene.add(g);
      const hex = new THREE.Mesh(new THREE.TorusGeometry(5.2, 0.1, 6, 6), gloss(c, 0.6)); hex.rotation.z = Math.PI / 6; g.add(hex);
      const sym = symbols[i](); sym.position.set(4.6, 4.2, 0); g.add(sym);
      addTick(p.clone().addScaledVector(r, 3.4).addScaledVector(UP, 5.6), u, 0.9);
      updaters.push({ z: p.z, range: 50, fn: (t) => { hex.rotation.z = Math.PI / 6 + t * 0.12 * (i % 2 ? -1 : 1); sym.rotation.y = Math.sin(t * 0.8 + i) * 0.6; if (i === 1) sym.rotation.z = t * 0.6; } });
    });
  }

  /* ---------- 6. ABOUT: the ED&G shield guarding the vault ---------- */
  {
    const f = frameAt(0.88);
    const grp = new THREE.Group(); grp.position.copy(f.p).addScaledVector(f.r, 9.5).addScaledVector(UP, 3); grp.lookAt(grp.position.clone().sub(f.tg)); scene.add(grp);
    const shield = group(2.6, new THREE.Mesh(SHIELD_GEO, gloss(0xffffff, 0.05)), edgeLines(SHIELD_GEO, COL.navyLight, 0.6));
    const cube = dataCube(COL.aqua, 1.2); cube.position.z = 1.2;
    const halo = new THREE.Mesh(new THREE.TorusGeometry(3.7, 0.03, 6, 120), new THREE.MeshBasicMaterial({ color: COL.green, transparent: true, opacity: 0.6 }));
    grp.add(shield, cube, halo);
    updaters.push({ z: grp.position.z, range: 60, fn: (t) => { shield.rotation.y = Math.sin(t * 0.4) * 0.3; cube.rotation.x = t * 0.5; cube.rotation.y = t * 0.7; halo.rotation.x = 1.2 + Math.sin(t * 0.3) * 0.2; halo.rotation.z = t * 0.2; } });
  }

  /* ---------- 7. CONTACT: the vault door at the end of the trail ---------- */
  const vault = new THREE.Group();
  const hinge = new THREE.Group(), wheel = new THREE.Group();
  let vaultLight;
  {
    const end = frameAt(1);
    vault.position.copy(end.p).addScaledVector(end.tg, 5); vault.lookAt(vault.position.clone().sub(end.tg)); scene.add(vault);
    vault.add(new THREE.Mesh(new THREE.TorusGeometry(6.2, 0.7, 12, 56), gloss(COL.navy, 0.3)));
    const bolts = new THREE.Group();
    for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; const b = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), gloss(COL.honey, 0.5)); b.position.set(Math.cos(a) * 6.2, Math.sin(a) * 6.2, 0.6); bolts.add(b); }
    vault.add(bolts);
    vaultLight = new THREE.Mesh(new THREE.CircleGeometry(5.6, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
    vaultLight.position.z = -0.5; vault.add(vaultLight);
    hinge.position.x = -5.6; vault.add(hinge);
    const door = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 5.6, 0.9, 56), gloss(0xf4f7fb, 0.1)); door.rotation.x = Math.PI / 2; door.position.x = 5.6; hinge.add(door);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.12, 8, 48), gloss(COL.tealLight, 0.5)); rim.position.set(5.6, 0, 0.5); hinge.add(rim);
    wheel.position.set(5.6, 0, 0.7); hinge.add(wheel);
    wheel.add(new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.17, 8, 36), gloss(COL.honey, 0.5)));
    for (let k = 0; k < 3; k++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.24, 0.24), gloss(COL.honey, 0.5)); sp.rotation.z = k / 3 * Math.PI; wheel.add(sp); }
    const lock = shieldTick(COL.tealLight, 0.6); lock.position.set(5.6, 0, 1.0); hinge.add(lock);
    const bp = new Float32Array(400 * 3);
    for (let i = 0; i < 400; i++) { const a = Math.random() * Math.PI * 2, r = Math.random() * 5; bp.set([Math.cos(a) * r, Math.sin(a) * r, -Math.random() * 6], i * 3); }
    const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(bp, 3));
    const beams = new THREE.Points(bg, new THREE.PointsMaterial({ size: 0.2, map: dot, color: COL.tealLight, transparent: true, opacity: 0.6, depthWrite: false }));
    beams.visible = false; vault.add(beams); vault.userData.beams = beams;
  }

  /* ---------- the flight path: hero first, then the camera rides the audit trail ---------- */
  const stationU = { top: 0, products: 0.075, 'tp-ready': 0.31, 'advanced-development': 0.47, approach: 0.585, about: 0.8, contact: 0.94 };
  const stations = Object.keys(stationU).map((id) => ({ el: document.getElementById(id), u: stationU[id] })).filter((s) => s.el);
  const heroCam = new THREE.Vector3(0, 2.6, 15), heroLook = new THREE.Vector3(0, 0.6, 0);
  const trailView = (u, cam, look) => {
    const { p, tg, r } = frameAt(u);
    cam.copy(p).addScaledVector(tg, -9).addScaledVector(UP, 2.6).addScaledVector(r, -2.2);
    trail.getPointAt(Math.min(1, u + 0.03), look); look.addScaledVector(UP, 1.2);
  };
  const vA = new THREE.Vector3(), vB = new THREE.Vector3();
  // s runs from 0 (hero) to stations.length - 1 (contact)
  function view(s, cam, look) {
    s = THREE.MathUtils.clamp(s || 0, 0, stations.length - 1);
    const i = Math.min(stations.length - 2, Math.floor(s)), f = THREE.MathUtils.clamp(s - i, 0, 1);
    if (i === 0) {
      trailView(stations[1].u, vA, vB);
      const e = smooth(f);
      cam.copy(heroCam).lerp(vA, e); look.copy(heroLook).lerp(vB, e);
      return stations[1].u * e;
    }
    const u = THREE.MathUtils.lerp(stations[i].u, stations[i + 1].u, f);
    trailView(u, cam, look);
    return u;
  }
  let anchors = [], camUNow = 0;
  const orbPanel = document.getElementById('orb');
  const aiStation = stations.findIndex((s) => s.el.id === 'advanced-development');
  stations.forEach((st, i) => { st.cam = new THREE.Vector3(); st.look = new THREE.Vector3(); view(i, st.cam, st.look); });

  function measure() {
    const bar = document.querySelector('.topbar');
    const off = bar ? bar.offsetHeight : 0;
    anchors = stations.map((s) => s.el.getBoundingClientRect().top + window.scrollY - off);
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    anchors[anchors.length - 1] = Math.min(anchors[anchors.length - 1], maxScroll);
    // park the neural orb exactly behind its panel when the camera arrives at that station
    if (orbPanel && aiStation > -1) {
      const st = stations[aiStation];
      const r = orbPanel.getBoundingClientRect();
      const sx = (r.left + r.width / 2) / window.innerWidth * 2 - 1;
      let sy = -(((r.top + window.scrollY) - anchors[aiStation] + r.height / 2) / window.innerHeight * 2 - 1);
      sy = THREE.MathUtils.clamp(sy, -0.6, 0.6);
      const dist = 16;
      const fwd = st.look.clone().sub(st.cam).normalize();
      const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
      const up = new THREE.Vector3().crossVectors(right, fwd);
      const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * dist, halfW = halfH * camera.aspect;
      orb.position.copy(st.cam).addScaledVector(fwd, dist).addScaledVector(right, sx * halfW).addScaledVector(up, sy * halfH);
      const fit = Math.min(r.width, r.height) / window.innerHeight * halfH * 2 * 0.36;
      orb.scale.setScalar(THREE.MathUtils.clamp(fit / 2.3 * 1.15, 0.6, 2.2));
    }
  }

  function progress() {
    const y = window.scrollY;
    if (!anchors.length || y <= anchors[0]) return 0;
    for (let i = 0; i < anchors.length - 1; i++) {
      if (y < anchors[i + 1]) return i + THREE.MathUtils.clamp((y - anchors[i]) / Math.max(1, anchors[i + 1] - anchors[i]), 0, 1);
    }
    return anchors.length - 1;
  }

  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  window.addEventListener('pointermove', (e) => {
    pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
  }, { passive: true });

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w < 760 ? 62 : 48;
    camera.updateProjectionMatrix();
    measure();
  }

  let u = progress(), t = 0;
  const camPos = new THREE.Vector3(), lookAt = new THREE.Vector3();
  function frame(dt) {
    t += dt;
    const target = progress();
    u += (target - u) * (reduceMotion ? 1 : Math.min(1, dt * 4));
    const camU = view(u, camPos, lookAt); camUNow = camU;
    pointer.x += (pointer.tx - pointer.x) * 0.04; pointer.y += (pointer.ty - pointer.y) * 0.04;
    camera.position.set(camPos.x + pointer.x * 1.2, camPos.y - pointer.y * 0.5, camPos.z);
    camera.lookAt(lookAt);
    camLight.position.copy(camera.position);
    checkpoints.forEach((c) => {
      const done = THREE.MathUtils.clamp((camU - c.u + 0.012) * 60, 0, 1);
      c.tick.scale.setScalar(0.001 + smooth(done) * 0.9 * c.size);
      c.tick.rotation.y = Math.sin(t * 2 + c.u * 40) * 0.4;
    });
    const open = smooth(THREE.MathUtils.clamp((u - (stations.length - 1.6)) / 0.6, 0, 1));
    hinge.rotation.y = -open * 1.9; wheel.rotation.z = t * 0.5 + open * 5;
    vaultLight.material.opacity = open * 0.9; vault.userData.beams.visible = open > 0.05;
    for (const up of updaters) {
      if (reduceMotion && !up.always) continue;
      if (up.z === null || Math.abs(camera.position.z - up.z) < up.range) up.fn(t, dt);
    }
    renderer.render(scene, camera);
  }

  resize();
  window.addEventListener('resize', resize);
  new ResizeObserver(measure).observe(document.body);
  document.documentElement.classList.add('world-3d');

  if (reduceMotion) {
    const draw = () => frame(0);
    window.addEventListener('scroll', draw, { passive: true });
    window.addEventListener('resize', draw);
    draw();
    return;
  }
  let raf = 0, last = 0;
  const loop = (now) => { frame(Math.max(0, Math.min(0.05, (now - last) / 1000))); last = now; raf = requestAnimationFrame(loop); };
  const start = () => { if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(loop); } };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
  start();
}

if (webglAvailable()) {
  try { initWorld(); } catch (e) { /* the CSS triangles remain as the fallback */ }
}
