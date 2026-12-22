import * as THREE from 'three';

export const SKINS = [
  { id: 'militar', name: 'Militar', color: '#3f6b3a' },
  { id: 'mimo', name: 'Mimo', color: '#dcdcdc' },
  { id: 'piloto', name: 'Piloto', color: '#8a6d3b' },
  { id: 'robot', name: 'Robot', color: '#9aa7b0' },
  { id: 'general', name: 'General', color: '#2b3f7a' },
  { id: 'medico', name: 'Médico', color: '#f2f2f2' },
  { id: 'bombero', name: 'Bombero', color: '#b3272d' },
  { id: 'ninja', name: 'Ninja', color: '#232329' },
  { id: 'mago', name: 'Mago', color: '#6b3fa0' },
];

export const DEFAULT_SKIN = 'militar';

export function getSkin(id) {
  return SKINS.find((s) => s.id === id) || SKINS[0];
}

export function skinIndex(id) {
  const i = SKINS.findIndex((s) => s.id === id);
  return i < 0 ? 0 : i;
}

const boxCache = new Map();
function box(w, h, d) {
  const key = `${w}_${h}_${d}`;
  let g = boxCache.get(key);
  if (!g) {
    g = new THREE.BoxGeometry(w, h, d);
    boxCache.set(key, g);
  }
  return g;
}

const matCache = new Map();
function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      roughness: opts.roughness ?? 0.75,
      metalness: opts.metalness ?? 0.05,
      emissive: new THREE.Color(opts.emissive ?? '#000000'),
      emissiveIntensity: opts.emissiveIntensity ?? 1,
    });
    matCache.set(key, m);
  }
  return m;
}

function part(w, h, d, color, x, y, z, opts) {
  const m = new THREE.Mesh(box(w, h, d), mat(color, opts));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function ellipsoid(rx, ry, rz, color, x, y, z, opts) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 14), mat(color, opts));
  m.scale.set(rx, ry, rz);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function cyl(rt, rb, h, color, x, y, z, seg = 18, opts) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat(color, opts));
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function cross3(color, x, y, z, arm = 0.2, thick = 0.06, depth = 0.04) {
  const g = new THREE.Group();
  g.add(part(arm, thick, depth, color, 0, 0, 0));
  g.add(part(thick, arm, depth, color, 0, 0, 0));
  g.position.set(x, y, z);
  return g;
}

/* ---------- cabezas (cada personaje con su casco/tocado) ---------- */

function headBase(color, opts) {
  return part(0.62, 0.5, 0.56, color, 0, 1.96, 0, opts);
}

function helmetOlive() {
  const g = new THREE.Group();
  g.add(part(0.68, 0.26, 0.62, '#4a5d23', 0, 2.22, 0, { roughness: 0.9 }));
  g.add(part(0.7, 0.07, 0.64, '#3c4d1d', 0, 2.09, 0));
  g.add(part(0.1, 0.05, 0.1, '#d9b13b', 0, 2.36, 0));
  return g;
}

function hatBeret() {
  const g = new THREE.Group();
  g.add(ellipsoid(0.36, 0.14, 0.34, '#1c1c22', 0.05, 2.26, 0));
  g.add(cyl(0.03, 0.03, 0.05, '#c22', 0.05, 2.38, 0, 8));
  return g;
}

function capAviator() {
  const g = new THREE.Group();
  g.add(part(0.64, 0.22, 0.58, '#6e4a2a', 0, 2.2, 0, { roughness: 0.6 }));
  g.add(part(0.66, 0.06, 0.6, '#59391f', 0, 2.09, 0));
  // gafas de aviador subidas
  g.add(part(0.66, 0.12, 0.06, '#d7e6ee', 0, 2.3, 0.28, { roughness: 0.15, metalness: 0.6 }));
  g.add(part(0.05, 0.12, 0.07, '#2a2a2a', 0, 2.3, 0.3));
  return g;
}

function headRobot() {
  const g = new THREE.Group();
  g.add(part(0.62, 0.48, 0.56, '#aeb9c2', 0, 1.96, 0, { metalness: 0.85, roughness: 0.3 }));
  g.add(part(0.44, 0.16, 0.06, '#10151a', 0, 2.02, 0.29, { metalness: 0.4 }));
  g.add(part(0.1, 0.09, 0.04, '#ff2b2b', -0.12, 2.02, 0.32, { emissive: '#ff2b2b', emissiveIntensity: 2.2 }));
  g.add(part(0.1, 0.09, 0.04, '#ff2b2b', 0.12, 2.02, 0.32, { emissive: '#ff2b2b', emissiveIntensity: 2.2 }));
  g.add(cyl(0.035, 0.035, 0.26, '#7d8890', 0.2, 2.42, 0, 8, { metalness: 0.9, roughness: 0.25 }));
  g.add(ellipsoid(0.06, 0.06, 0.06, '#ff4d4d', 0.2, 2.58, 0, { emissive: '#ff4d4d', emissiveIntensity: 2.5 }));
  g.add(part(0.3, 0.08, 0.08, '#5f6a72', 0, 2.24, 0, { metalness: 0.8 }));
  return g;
}

function capGeneral() {
  const g = new THREE.Group();
  g.add(part(0.66, 0.22, 0.6, '#233463', 0, 2.24, 0));
  g.add(part(0.7, 0.06, 0.64, '#d9b13b', 0, 2.38, 0, { metalness: 0.7, roughness: 0.3 }));
  g.add(ellipsoid(0.24, 0.1, 0.24, '#101a33', 0, 2.13, 0.36));
  g.add(part(0.68, 0.09, 0.08, '#e8e8e8', 0, 2.06, 0.28));
  g.add(part(0.34, 0.06, 0.06, '#101a33', 0, 2.06, 0.28));
  return g;
}

function capMedic() {
  const g = new THREE.Group();
  g.add(part(0.64, 0.2, 0.58, '#f4f4f4', 0, 2.24, 0));
  g.add(part(0.66, 0.06, 0.6, '#e2e2e2', 0, 2.12, 0));
  g.add(cross3('#18a34a', 0, 2.34, 0.2, 0.2, 0.07, 0.06));
  return g;
}

function helmetBomber() {
  const g = new THREE.Group();
  const hornMat = { metalness: 0.7, roughness: 0.3 };
  g.add(cyl(0.42, 0.44, 0.26, '#c9ccd2', 0, 2.26, 0, 20, hornMat));
  const brim = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.06, 8, 22, Math.PI), mat('#e6a817', { metalness: 0.5 }));
  brim.rotation.x = -Math.PI / 2;
  brim.rotation.z = 0;
  brim.position.set(0, 2.1, 0.16);
  g.add(brim);
  g.add(part(0.16, 0.09, 0.09, '#c0c0c0', 0, 2.46, 0, hornMat));
  g.add(cyl(0.02, 0.02, 0.12, '#8f8f8f', 0, 2.56, 0, 8));
  return g;
}

function hoodNinja() {
  const g = new THREE.Group();
  g.add(part(0.66, 0.4, 0.6, '#17171c', 0, 2.08, 0));
  g.add(part(0.67, 0.28, 0.61, '#17171c', 0, 1.86, 0));
  g.add(part(0.52, 0.13, 0.06, '#f0c9a0', 0, 1.99, 0.3));
  g.add(part(0.11, 0.07, 0.04, '#0c0c10', -0.13, 2.0, 0.33));
  g.add(part(0.11, 0.07, 0.04, '#0c0c10', 0.13, 2.0, 0.33));
  return g;
}

function hatWizard() {
  const g = new THREE.Group();
  g.add(cyl(0.0, 0.42, 0.72, '#5a2f92', 0.02, 2.68, 0, 16));
  g.add(cyl(0.42, 0.46, 0.16, '#5a2f92', 0.02, 2.3, 0, 16));
  g.add(part(0.66, 0.07, 0.62, '#d9b13b', 0.02, 2.4, 0, { metalness: 0.6 }));
  const star = part(0.13, 0.13, 0.03, '#ffd75e', -0.08, 2.74, 0.3, { emissive: '#ffd75e', emissiveIntensity: 1.6 });
  star.rotation.z = Math.PI / 4;
  g.add(star);
  return g;
}

/* ---------- caras ---------- */

function eyesSimple(color = '#202024') {
  return [part(0.09, 0.1, 0.05, color, -0.14, 1.97, 0.29), part(0.09, 0.1, 0.05, color, 0.14, 1.97, 0.29)];
}

function faceMimo() {
  const g = new THREE.Group();
  g.add(ellipsoid(0.11, 0.09, 0.09, '#f2f2f2', 0, 1.9, 0.31));
  g.add(part(0.13, 0.05, 0.04, '#222', -0.15, 2.04, 0.29));
  g.add(part(0.13, 0.05, 0.04, '#222', 0.15, 2.04, 0.29));
  return g;
}

/* ---------- torsos ---------- */

function torsoBase(color, opts) {
  return part(0.74, 0.66, 0.42, color, 0, 1.36, 0, opts);
}

function torsoRobot() {
  const g = new THREE.Group();
  g.add(part(0.74, 0.66, 0.42, '#b7c1c9', 0, 1.36, 0, { metalness: 0.85, roughness: 0.3 }));
  g.add(part(0.3, 0.3, 0.06, '#16202a', 0, 1.34, 0.23, { metalness: 0.5 }));
  g.add(ellipsoid(0.1, 0.1, 0.05, '#35e0ff', 0, 1.4, 0.27, { emissive: '#35e0ff', emissiveIntensity: 2.4 }));
  return g;
}

function torsoVest(color, strapColor) {
  const g = new THREE.Group();
  g.add(torsoBase(color));
  g.add(part(0.78, 0.42, 0.46, strapColor, 0, 1.44, 0));
  g.add(part(0.16, 0.68, 0.45, strapColor, -0.2, 1.36, 0));
  g.add(part(0.16, 0.68, 0.45, strapColor, 0.2, 1.36, 0));
  g.add(part(0.2, 0.14, 0.06, '#2f2f27', -0.2, 1.24, 0.24));
  g.add(part(0.2, 0.14, 0.06, '#2f2f27', 0.2, 1.24, 0.24));
  g.add(part(0.3, 0.07, 0.45, '#2f2f27', 0, 1.06, 0));
  return g;
}

function torsoBomber() {
  const g = new THREE.Group();
  g.add(part(0.74, 0.66, 0.42, '#f2f2f2', 0, 1.36, 0));
  g.add(part(0.77, 0.13, 0.45, '#e8b32a', 0, 1.5, 0, { emissive: '#5a4408', emissiveIntensity: 0.6 }));
  g.add(part(0.77, 0.13, 0.45, '#e8b32a', 0, 1.2, 0, { emissive: '#5a4408', emissiveIntensity: 0.6 }));
  return g;
}

function torsoNinja() {
  const g = new THREE.Group();
  g.add(torsoBase('#17171c'));
  g.add(part(0.8, 0.14, 0.46, '#c22b34', 0, 1.06, 0));
  g.add(part(0.12, 0.14, 0.47, '#c22b34', 0.18, 1.06, 0));
  return g;
}

function torsoMimo() {
  const g = new THREE.Group();
  g.add(torsoBase('#f4f4f4'));
  g.add(part(0.09, 0.5, 0.02, '#c22b34', -0.16, 1.4, 0.22));
  g.add(part(0.09, 0.5, 0.02, '#2255cc', 0, 1.4, 0.22));
  g.add(part(0.09, 0.5, 0.02, '#2fae4e', 0.16, 1.4, 0.22));
  return g;
}

function torsoGeneral() {
  const g = new THREE.Group();
  g.add(torsoBase('#2b3f7a'));
  g.add(part(0.1, 0.62, 0.44, '#1c2c58', 0, 1.36, 0));
  const ep = (x) => {
    const e = new THREE.Group();
    e.add(part(0.26, 0.1, 0.34, '#d9b13b', x, 1.66, 0, { metalness: 0.7, roughness: 0.3 }));
    e.add(part(0.05, 0.16, 0.1, '#d9b13b', x, 1.76, 0, { metalness: 0.7 }));
    e.add(part(0.05, 0.16, 0.1, '#d9b13b', x - 0.09, 1.76, 0, { metalness: 0.7 }));
    e.add(part(0.05, 0.16, 0.1, '#d9b13b', x + 0.09, 1.76, 0, { metalness: 0.7 }));
    return e;
  };
  g.add(ep(-0.34));
  g.add(ep(0.34));
  const medal = (x, y, c) => g.add(part(0.09, 0.09, 0.05, c, x, y, 0.23, { metalness: 0.6 }));
  medal(-0.22, 1.5, '#d9b13b');
  medal(-0.11, 1.5, '#c0c0c8');
  medal(0, 1.5, '#b87333');
  return g;
}

function beltBombs(color) {
  const g = new THREE.Group();
  g.add(part(0.78, 0.12, 0.45, '#26261e', 0, 1.06, 0));
  for (let i = -1; i <= 1; i++) g.add(part(0.13, 0.16, 0.07, color, i * 0.22, 1.05, 0.25));
  return g;
}

function crossGreen() {
  return cross3('#18a34a', 0, 1.42, 0.23, 0.34, 0.13, 0.06);
}

function cloakMage(color) {
  const g = new THREE.Group();
  const c1 = new THREE.Mesh(box(0.05, 1.15, 0.9), mat(color));
  c1.position.set(0, 0.86, -0.3);
  c1.rotation.x = 0.22;
  c1.castShadow = true;
  g.add(c1);
  const c2 = new THREE.Mesh(box(0.86, 0.14, 0.46), mat('#d9b13b', { metalness: 0.6 }));
  c2.position.set(0, 1.62, 0);
  g.add(c2);
  g.add(ellipsoid(0.06, 0.06, 0.06, '#d9b13b', 0, 1.62, 0.24, { metalness: 0.7 }));
  return g;
}

/* ---------- piernas ---------- */

function legsBase(color, bootColor) {
  const g = new THREE.Group();
  g.add(part(0.28, 0.6, 0.28, color, -0.16, 0.66, 0));
  g.add(part(0.28, 0.6, 0.28, color, 0.16, 0.66, 0));
  g.add(part(0.3, 0.24, 0.38, bootColor, -0.16, 0.2, 0.04));
  g.add(part(0.3, 0.24, 0.38, bootColor, 0.16, 0.2, 0.04));
  return g;
}

/* ---------- brazos ---------- */

function armL(color) {
  return part(0.22, 0.62, 0.22, color, -0.5, 1.34, 0);
}
function armR(color) {
  return part(0.22, 0.62, 0.22, color, 0.5, 1.34, 0);
}
function armRobot(side) {
  const x = side === 'L' ? -0.5 : 0.5;
  const g = new THREE.Group();
  g.add(part(0.22, 0.3, 0.22, '#8d99a3', x, 1.5, 0, { metalness: 0.85, roughness: 0.3 }));
  g.add(cyl(0.07, 0.07, 0.14, '#5f6a72', x, 1.33, 0, 10, { metalness: 0.9 }));
  g.add(part(0.2, 0.3, 0.2, '#b7c1c9', x, 1.14, 0, { metalness: 0.85, roughness: 0.3 }));
  return g;
}

function armShoulderPuff(color, sleeve) {
  const g = new THREE.Group();
  g.add(ellipsoid(0.17, 0.12, 0.17, sleeve, -0.5, 1.66, 0));
  g.add(part(0.2, 0.3, 0.2, color, -0.5, 1.36, 0));
  return g;
}

function armBomberRest() {
  const g = new THREE.Group();
  g.add(part(0.22, 0.56, 0.22, '#f2f2f2', -0.5, 1.38, 0));
  g.add(part(0.27, 0.18, 0.27, '#c8641e', -0.5, 1.0, 0));
  return g;
}

/* ---------- props ---------- */

function rifleOlive() {
  const g = new THREE.Group();
  g.add(part(0.09, 0.8, 0.09, '#2a2a24', 0, 0, 0));
  g.add(part(0.11, 0.22, 0.11, '#5a3a1e', 0, -0.18, 0));
  g.add(part(0.05, 0.1, 0.05, '#2a2a24', 0, 0.28, -0.06));
  g.add(part(0.13, 0.06, 0.06, '#2a2a24', 0, -0.06, 0.07));
  g.rotation.set(-0.5, 0, 0.12);
  g.position.set(-0.42, 1.14, 0.28);
  return g;
}

function swordNinja() {
  const g = new THREE.Group();
  g.add(part(0.06, 1.0, 0.06, '#3a3a42', 0, 0, 0));
  g.add(part(0.05, 0.94, 0.02, '#cfd6de', 0, 0, 0.045, { metalness: 0.9, roughness: 0.15 }));
  g.add(part(0.18, 0.05, 0.08, '#c22b34', 0, -0.5, 0));
  g.rotation.set(0, 0, 0.7);
  g.position.set(0.58, 1.4, -0.22);
  return g;
}

function staffMage() {
  const g = new THREE.Group();
  g.add(part(0.06, 1.35, 0.06, '#6b4a26', 0, 0, 0, { roughness: 0.8 }));
  g.add(ellipsoid(0.13, 0.13, 0.13, '#7fe3ff', 0, 0.74, 0, { emissive: '#7fe3ff', emissiveIntensity: 2.6 }));
  g.position.set(0.62, 1.32, 0.14);
  g.rotation.z = -0.12;
  return g;
}

function fireAxe() {
  const g = new THREE.Group();
  g.add(part(0.06, 0.8, 0.06, '#6b4a26', 0, 0, 0));
  g.add(part(0.04, 0.34, 0.1, '#b3272d', 0.11, 0.3, 0));
  g.add(part(0.22, 0.2, 0.06, '#b3272d', 0.22, 0.36, 0));
  g.add(part(0.1, 0.34, 0.06, '#cfd6de', 0.06, 0.3, 0.02, { metalness: 0.85 }));
  g.rotation.set(-0.2, 0, -0.25);
  g.position.set(0.58, 1.28, 0.18);
  return g;
}

function balloonTuft() {
  const g = new THREE.Group();
  g.add(part(0.03, 0.22, 0.03, '#cfd6de', 0, 0, 0, { metalness: 0.8 }));
  g.add(ellipsoid(0.05, 0.05, 0.05, '#c22b34', 0, 0.13, 0));
  g.add(ellipsoid(0.05, 0.05, 0.05, '#2255cc', 0, 0, 0));
  g.add(ellipsoid(0.05, 0.05, 0.05, '#2fae4e', 0, -0.13, 0));
  g.position.set(-0.58, 1.4, 0.12);
  return g;
}

function armRaiseMimo(color) {
  const g = new THREE.Group();
  g.add(part(0.2, 0.4, 0.2, color, 0, 0, 0));
  g.add(part(0.18, 0.3, 0.18, color, 0, 0.34, 0.1));
  g.add(ellipsoid(0.11, 0.11, 0.11, '#f2f2f2', 0, 0.5, 0.12));
  g.position.set(0.52, 1.62, 0);
  g.rotation.z = -0.55;
  return g;
}

/* ---------- constructores por skin ---------- */

const BUILDERS = {
  militar() {
    const g = new THREE.Group();
    g.add(headBase('#f0c9a0'));
    g.add(...eyesSimple());
    g.add(helmetOlive());
    g.add(torsoVest('#4a7043', '#37522f'));
    g.add(beltBombs('#3a3a30'));
    g.add(armL('#4a7043'));
    g.add(armR('#4a7043'));
    g.add(legsBase('#4a7043', '#26261e'));
    g.add(rifleOlive());
    return g;
  },
  mimo() {
    const g = new THREE.Group();
    g.add(headBase('#f2f2f2'));
    g.add(faceMimo());
    g.add(hatBeret());
    g.add(torsoMimo());
    g.add(part(0.8, 0.16, 0.46, '#1c1c22', 0, 1.06, 0));
    g.add(armShoulderPuff('#f4f4f4', '#cfd6de'));
    g.add(armRaiseMimo('#f4f4f4'));
    g.add(legsBase('#1c1c22', '#111114'));
    g.add(balloonTuft());
    return g;
  },
  piloto() {
    const g = new THREE.Group();
    g.add(headBase('#e8b98a'));
    g.add(...eyesSimple());
    g.add(capAviator());
    g.add(torsoBase('#8a6d3b'));
    g.add(part(0.78, 0.12, 0.45, '#3a4d6b', 0, 1.56, 0));
    g.add(part(0.34, 0.26, 0.07, '#b9d7ea', 0, 1.38, 0.24, { roughness: 0.2, metalness: 0.3 }));
    g.add(armL('#8a6d3b'));
    g.add(armR('#8a6d3b'));
    g.add(ellipsoid(0.12, 0.12, 0.12, '#3a4d6b', -0.5, 1.0, 0));
    g.add(ellipsoid(0.12, 0.12, 0.12, '#3a4d6b', 0.5, 1.0, 0));
    g.add(legsBase('#8a6d3b', '#2a2a2a'));
    return g;
  },
  robot() {
    const g = new THREE.Group();
    g.add(headRobot());
    g.add(torsoRobot());
    g.add(armRobot('L'));
    g.add(armRobot('R'));
    g.add(part(0.62, 0.14, 0.36, '#5f6a72', 0, 1.0, 0, { metalness: 0.85 }));
    g.add(part(0.52, 0.42, 0.32, '#8d99a3', 0, 0.72, 0, { metalness: 0.85 }));
    g.add(part(0.22, 0.4, 0.26, '#8d99a3', -0.16, 0.42, 0, { metalness: 0.85 }));
    g.add(part(0.22, 0.4, 0.26, '#8d99a3', 0.16, 0.42, 0, { metalness: 0.85 }));
    g.add(part(0.3, 0.14, 0.44, '#5f6a72', -0.16, 0.12, 0.06, { metalness: 0.8 }));
    g.add(part(0.3, 0.14, 0.44, '#5f6a72', 0.16, 0.12, 0.06, { metalness: 0.8 }));
    return g;
  },
  general() {
    const g = new THREE.Group();
    g.add(headBase('#e6b48c'));
    g.add(...eyesSimple());
    g.add(part(0.36, 0.09, 0.06, '#e3e3e3', 0, 1.76, 0.29));
    g.add(capGeneral());
    g.add(torsoGeneral());
    g.add(armL('#2b3f7a'));
    g.add(armR('#2b3f7a'));
    g.add(part(0.28, 0.62, 0.28, '#1c2c58', -0.16, 0.66, 0));
    g.add(part(0.28, 0.62, 0.28, '#1c2c58', 0.16, 0.66, 0));
    g.add(part(0.3, 0.24, 0.4, '#101418', -0.16, 0.2, 0.05));
    g.add(part(0.3, 0.24, 0.4, '#101418', 0.16, 0.2, 0.05));
    return g;
  },
  medico() {
    const g = new THREE.Group();
    g.add(headBase('#e8b98a'));
    g.add(...eyesSimple());
    g.add(capMedic());
    g.add(torsoBase('#f4f4f4'));
    g.add(crossGreen());
    g.add(armL('#f4f4f4'));
    g.add(armR('#f4f4f4'));
    g.add(part(0.1, 0.28, 0.1, '#f4f4f4', -0.5, 0.98, 0));
    g.add(part(0.1, 0.28, 0.1, '#f4f4f4', 0.5, 0.98, 0));
    g.add(ellipsoid(0.13, 0.13, 0.13, '#f4f4f4', -0.5, 0.85, 0));
    g.add(ellipsoid(0.13, 0.13, 0.13, '#f4f4f4', 0.5, 0.85, 0));
    g.add(legsBase('#3f7d5c', '#2f2f2f'));
    return g;
  },
  bombero() {
    const g = new THREE.Group();
    g.add(headBase('#d99a6c'));
    g.add(...eyesSimple());
    g.add(part(0.24, 0.1, 0.06, '#8a4b2a', 0, 1.76, 0.29));
    g.add(helmetBomber());
    g.add(torsoBomber());
    g.add(armShoulderPuff('#f2f2f2', '#c8641e'));
    g.add(armRaiseMimo('#f2f2f2'));
    g.add(part(0.27, 0.18, 0.27, '#c8641e', 0.5, 1.0, 0));
    g.add(legsBase('#3a4152', '#26261e'));
    g.add(fireAxe());
    return g;
  },
  ninja() {
    const g = new THREE.Group();
    g.add(hoodNinja());
    g.add(torsoNinja());
    g.add(armL('#17171c'));
    g.add(armR('#17171c'));
    g.add(part(0.1, 0.28, 0.1, '#17171c', -0.5, 0.98, 0));
    g.add(part(0.1, 0.28, 0.1, '#17171c', 0.5, 0.98, 0));
    g.add(ellipsoid(0.12, 0.12, 0.12, '#17171c', -0.5, 0.84, 0));
    g.add(ellipsoid(0.12, 0.12, 0.12, '#17171c', 0.5, 0.84, 0));
    g.add(legsBase('#17171c', '#0b0b0e'));
    g.add(swordNinja());
    return g;
  },
  mago() {
    const g = new THREE.Group();
    g.add(headBase('#e8b98a'));
    g.add(...eyesSimple());
    g.add(part(0.2, 0.28, 0.08, '#f2f2f2', 0, 1.66, 0.27));
    g.add(part(0.12, 0.34, 0.1, '#f2f2f2', -0.24, 1.74, 0.12));
    g.add(part(0.12, 0.34, 0.1, '#f2f2f2', 0.24, 1.74, 0.12));
    g.add(hatWizard());
    g.add(torsoBase('#5a2f92'));
    g.add(cloakMage('#4a2578'));
    g.add(part(0.14, 0.2, 0.16, '#d9b13b', -0.44, 1.62, 0, { metalness: 0.6 }));
    g.add(part(0.14, 0.2, 0.16, '#d9b13b', 0.44, 1.62, 0, { metalness: 0.6 }));
    g.add(armL('#5a2f92'));
    g.add(armR('#5a2f92'));
    g.add(ellipsoid(0.12, 0.12, 0.12, '#7fe3ff', 0.56, 1.0, 0.16, { emissive: '#7fe3ff', emissiveIntensity: 1.4 }));
    g.add(legsBase('#5a2f92', '#3a2318'));
    g.add(staffMage());
    return g;
  },
};

/**
 * Construye el personaje voxel 3D para una skin dada.
 * Devuelve un THREE.Group con userData = { skinId, animParts }
 */
export function buildCharacter(skinId) {
  const builder = BUILDERS[skinId] || BUILDERS[DEFAULT_SKIN];
  const g = builder();
  g.name = 'character-' + skinId;

  const animParts = { armL: null, armR: null, prop: null, head: null };
  g.children.forEach((c) => {
    if (c.isMesh && Math.abs(c.position.x + 0.5) < 0.02 && c.position.y > 1 && c.position.y < 1.8)
      animParts.armL = c;
    if (c.isMesh && Math.abs(c.position.x - 0.5) < 0.02 && c.position.y > 1 && c.position.y < 1.8)
      animParts.armR = c;
    if (c.isGroup && (c.position.x > 0.5 || c.position.x < -0.4) && Math.abs(c.position.z) > 0.05)
      animParts.prop = c;
  });

  g.traverse((o) => {
    if (o.isMesh) o.frustumCulled = false;
  });

  g.userData.skinId = skinId;
  g.userData.animParts = animParts;
  return g;
}
