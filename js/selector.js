import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SKINS, buildCharacter, skinIndex } from './chars.js';

const GRID = 3;
const SPACING = 2.35;

const easeOutBack = (t) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function radialSprite(hex, power = 2.2) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const [r, g, b] = hexRgb(hex);
  const grad = ctx.createRadialGradient(128, 128, 8, 128, 128, 128);
  grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
  grad.addColorStop(0.35, `rgba(${r},${g},${b},${0.45})`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  const m = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0,
  });
  m.userData = { r, g, b, power };
  const sp = new THREE.Sprite(m);
  sp.visible = false;
  sp.scale.setScalar(2.4);
  return sp;
}

function nameSprite(text, accent) {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 88;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 320, 88);
  const grad = ctx.createLinearGradient(0, 0, 320, 0);
  grad.addColorStop(0, 'rgba(10,14,26,0)');
  grad.addColorStop(0.5, 'rgba(10,14,26,0.85)');
  grad.addColorStop(1, 'rgba(10,14,26,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 22, 320, 44);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(60, 66);
  ctx.lineTo(260, 66);
  ctx.stroke();
  ctx.font = "700 30px 'Segoe UI', Arial, sans-serif";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = accent;
  ctx.shadowBlur = 14;
  ctx.fillText(text.toUpperCase(), 160, 42);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(1.7, 0.47, 1);
  return sp;
}

export class SkinSelector {
  constructor(container, { initialSkin, onSkinChange }) {
    this.container = container;
    this.onSkinChange = onSkinChange || (() => {});
    this.selected = skinIndex(initialSkin);
    this.visible = false;

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.domElement.style.display = 'block';
    container.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#05080f');
    this.scene.fog = new THREE.FogExp2('#05080f', 0.035);
    this.scene.environment = this.envTexture;

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120);
    this.camera.position.set(0, 6.4, 11.6);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1.15, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 4.5;
    this.controls.maxDistance = 20;
    this.controls.minPolarAngle = 0.15;
    this.controls.maxPolarAngle = 1.42;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.35;
    this.controls.addEventListener('start', () => {
      this.controls.autoRotate = false;
      clearTimeout(this._arTimer);
    });
    this.controls.addEventListener('end', () => {
      clearTimeout(this._arTimer);
      this._arTimer = setTimeout(() => (this.controls.autoRotate = true), 6000);
    });

    this._buildEnvironment();
    this._buildPods();

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this._down = null;
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => (this._down = { x: e.clientX, y: e.clientY }));
    el.addEventListener('pointerup', (e) => this._onPointerUp(e));

    this.clock = new THREE.Clock();
    this._resize();
    window.addEventListener('resize', this._onResize);
    this._raf = requestAnimationFrame(this._loop);
  }

  _buildEnvironment() {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 80),
      new THREE.MeshStandardMaterial({ color: '#0b1020', roughness: 0.5, metalness: 0.55 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const grid = new THREE.GridHelper(80, 40, 0x2a4a8a, 0x16223f);
    grid.position.y = 0.012;
    grid.material.transparent = true;
    grid.material.opacity = 0.55;
    this.scene.add(grid);

    const amb = new THREE.AmbientLight(0x8fa3ff, 0.35);
    this.scene.add(amb);
    const hemi = new THREE.HemisphereLight(0xbcd0ff, 0x0a0d18, 0.5);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xdfe8ff, 0.5);
    key.position.set(6, 14, 8);
    this.scene.add(key);

    // partículas flotantes
    const N = 180;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 34;
      pos[i * 3 + 1] = Math.random() * 8 + 0.4;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 34;
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.dust = new THREE.Points(
      pg,
      new THREE.PointsMaterial({
        color: 0x6fa8ff,
        size: 0.05,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.scene.add(this.dust);
  }

  _buildPods() {
    this.pods = [];
    const baseRing = new THREE.RingGeometry(0.72, 0.88, 28);

    SKINS.forEach((skin, i) => {
      const row = Math.floor(i / GRID);
      const col = i % GRID;
      const x = (col - 1) * SPACING;
      const z = (row - 1) * SPACING;
      const accent = skin.color;

      const group = new THREE.Group();
      group.position.set(x, 0, z);

      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.8, 0.92, 0.18, 40),
        new THREE.MeshStandardMaterial({ color: '#131a2c', roughness: 0.35, metalness: 0.7 })
      );
      base.position.y = 0.09;
      base.castShadow = true;
      base.receiveShadow = true;
      group.add(base);

      const top = new THREE.Mesh(
        new THREE.CylinderGeometry(0.78, 0.78, 0.045, 40),
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(accent).multiplyScalar(0.32),
          roughness: 0.3,
          metalness: 0.6,
          emissive: new THREE.Color(accent),
          emissiveIntensity: 0.12,
        })
      );
      top.position.y = 0.2;
      top.receiveShadow = true;
      group.add(top);

      const ring = new THREE.Mesh(
        baseRing,
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(accent),
          transparent: true,
          opacity: 0.12,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.232;
      group.add(ring);

      const glow = radialSprite(accent);
      glow.position.y = 0.26;
      group.add(glow);

      const spot = new THREE.SpotLight(0xffffff, 0, 9, 0.5, 0.65, 0.9);
      spot.position.set(x + 0.7, 4.4, z + 1.1);
      spot.target = top;
      group.add(spot);
      group.add(spot.target);

      const char = buildCharacter(skin.id);
      char.position.y = 0.22;
      const charPivot = new THREE.Group();
      charPivot.add(char);
      group.add(charPivot);
      base.userData.pod = i;
      top.userData.pod = i;

      const label = nameSprite(skin.name, accent);
      label.position.y = 2.62;
      group.add(label);

      const pod = {
        i,
        skin,
        group,
        charPivot,
        char,
        top,
        ring,
        spot,
        glow,
        label,
        spin: 0,
        idlePhase: Math.random() * Math.PI * 2,
        selAnim: 0,
        pop: null,
      };
      this.pods.push(pod);
      this.scene.add(group);
    });

    this._applySelection(0);
  }

  /* ---------------- API pública ---------------- */

  get selectedId() {
    return SKINS[this.selected].id;
  }

  select(index, notify = true) {
    index = ((index % SKINS.length) + SKINS.length) % SKINS.length;
    if (index === this.selected) return;
    this.selected = index;
    this._applySelection(1);
    this._pop(this.pods[index]);
    if (notify) this.onSkinChange(SKINS[index].id);
  }

  selectById(id, notify = false) {
    const idx = skinIndex(id);
    if (idx !== this.selected) this.select(idx, notify);
  }

  next() {
    this.select(this.selected + 1);
  }
  prev() {
    this.select(this.selected - 1);
  }

  focusSelected() {
    const p = this.pods[this.selected];
    const dir = new THREE.Vector3()
      .subVectors(this.camera.position, this.controls.target)
      .setY(0)
      .normalize();
    if (dir.lengthSq() < 0.001) dir.set(0, 0, 1);
    const dist = Math.min(this.camera.position.distanceTo(this.controls.target), 7);
    this.controls.target.copy(p.group.position).setY(1.15);
    this.camera.position.copy(this.controls.target).add(dir.multiplyScalar(dist)).setY(2.6);
    this.controls.update();
  }

  show() {
    this.visible = true;
    this.container.style.display = '';
    this._resize();
  }

  hide() {
    this.visible = false;
    this.container.style.display = 'none';
  }

  setSize(w, h) {
    if (w > 0 && h > 0) {
      this.renderer.setSize(w, h);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
  }

  dispose() {
    cancelAnimationFrame(this._raf);
    window.removeEventListener('resize', this._onResize);
    clearTimeout(this._arTimer);
    this.controls.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement) this.renderer.domElement.remove();
  }

  /* ---------------- internos ---------------- */

  _refreshIndexUI() {
    const el = document.getElementById('sel-index');
    if (el) el.textContent = `${this.selected + 1} / ${SKINS.length}`;
  }

  _applySelection(strength = 1) {
    this._refreshIndexUI();
    for (const p of this.pods) {
      const sel = p.i === this.selected;
      p.spot.intensity = sel ? 60 * strength : 16;
      p.top.material.emissiveIntensity = sel ? 0.8 : 0.12;
      p.ring.material.opacity = sel ? 0.8 : 0.12;
      p.glow.material.opacity = sel ? 0.85 * strength : 0;
      p.label.material.opacity = sel ? 1 : 0.55;
      p.charPivot.scale.setScalar(1);
      if (!sel) p.charPivot.rotation.y = 0;
      p.selAnim = sel ? strength : 0;
    }
  }

  _pop(pod) {
    const now = performance.now();
    pod.pop = { start: now, mat: pod.top.material, dur: 650 };
    pod.glow.scale.setScalar(2.4);
  }

  _onPointerUp(e) {
    if (!this._down || !this.visible) return;
    const moved = Math.hypot(e.clientX - this._down.x, e.clientY - this._down.y);
    this._down = null;
    if (moved > 6) return;
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.scene.children, true);
    for (const h of hits) {
      let o = h.object;
      while (o) {
        if (o.userData && o.userData.pod !== undefined) {
          this.select(o.userData.pod);
          return;
        }
        if (o === this.scene) break;
        o = o.parent;
      }
    }
  }

  _loop = () => {
    this._raf = requestAnimationFrame(this._loop);
    if (!this.visible) return;
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;
    const now = performance.now();

    for (const p of this.pods) {
      const sel = p.i === this.selected;
      p.charPivot.rotation.y += (sel ? 0.75 : 0.22) * dt;
      p.charPivot.position.y = 0.2 + Math.sin(t * 1.7 + p.idlePhase) * (sel ? 0.06 : 0.025);

      if (p.pop) {
        const k = (now - p.pop.start) / p.pop.dur;
        if (k >= 1) {
          p.pop = null;
          p.charPivot.scale.setScalar(1);
        } else {
          const s = 0.82 + 0.18 * easeOutBack(Math.min(1, k * 1.15));
          p.charPivot.scale.setScalar(s);
        }
      }

      const emi = sel ? 0.8 : 0.12;
      p.top.material.emissiveIntensity += (emi - p.top.material.emissiveIntensity) * Math.min(1, dt * 6);
      const ringOp = sel ? 0.75 + Math.sin(t * 3) * 0.12 : 0.12;
      p.ring.material.opacity += (ringOp - p.ring.material.opacity) * Math.min(1, dt * 6);
      const glowOp = sel ? 0.8 + Math.sin(t * 3) * 0.12 : 0;
      const m = p.glow.material;
      m.opacity += (glowOp - m.opacity) * Math.min(1, dt * 6);
      m.color.setRGB(m.userData.r / 255, m.userData.g / 255, m.userData.b / 255);
      const glowScale = sel ? 2.6 + Math.sin(t * 2.2) * 0.18 : 2.4;
      p.glow.scale.x += (glowScale - p.glow.scale.x) * Math.min(1, dt * 5);
      p.glow.scale.y = p.glow.scale.x;
    }

    this.dust.rotation.y += dt * 0.02;
    this.dust.position.y = Math.sin(t * 0.25) * 0.15;

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  _resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  _onResize = () => {
    if (this.visible) this._resize();
  };
}
