import * as THREE from 'three';

/**
 * Efectos visuales compartidos: proyectiles, beams, impactos, humo,
 * muros, escudos, auras, zonas de curación, espuma, invisibilidad y TP.
 * Todo se instancia bajo demanda y se reutiliza.
 */

function smokeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  return t;
}

function ringTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(128, 128, 110, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(128, 128, 106, 0, Math.PI * 2);
  ctx.fill();
  return new THREE.CanvasTexture(c);
}

function foamTexture() {
  const c = c2(256);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 150; i++) {
    const r = 4 + Math.random() * 16;
    const x = 28 + Math.random() * 200;
    const y = 28 + Math.random() * 200;
    if (Math.hypot(x - 128, y - 128) > 112) continue;
    ctx.fillStyle = `rgba(${220 + Math.random() * 35},${235 + Math.random() * 20},255,${0.5 + Math.random() * 0.4})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return new THREE.CanvasTexture(c);
}

function c2(s) {
  const c = document.createElement('canvas');
  c.width = c.height = s;
  return c;
}

export class FX {
  constructor(scene, obstacles = []) {
    this.scene = scene;
    this.obstacles = obstacles;
    this.smokeTex = smokeTexture();
    this.ringTex = ringTexture();
    this.foamTex = foamTexture();
    this.projectiles = [];
    this.beams = [];
    this.impactPool = [];
    this.smokes = [];
    this.walls = [];
    this.smokeZones = [];
    this.auras = [];
    this.healZones = [];
    this.foams = [];
    this.shields = [];
    this.ringGeo = new THREE.RingGeometry(0.88, 1, 48);
    this.cylGeo = new THREE.CylinderGeometry(1, 1, 1, 28, 1, true);
  }

  spawnProjectile(pos, dir, { speed, range, color, size = 0.16 }) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(size, 10, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color) })
    );
    mesh.position.set(pos.x, pos.y, pos.z);
    const glow = new THREE.PointLight(new THREE.Color(color), 4, 5);
    mesh.add(glow);
    this.scene.add(mesh);
    this.projectiles.push({ mesh, dir, speed, traveled: 0, range });
  }

  beam(from, to, color) {
    const g = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(from.x, from.y, from.z),
      new THREE.Vector3(to.x, to.y, to.z),
    ]);
    const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending }));
    this.scene.add(line);
    this.beams.push({ line, life: 0.12 });
  }

  slash(origin, dir, color) {
    const m = new THREE.Mesh(
      new THREE.TorusGeometry(1.2, 0.06, 6, 24, Math.PI * 1.2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending })
    );
    m.position.set(origin.x, 1.35, origin.z);
    m.rotation.y = Math.atan2(dir.x, dir.z);
    m.rotation.x = Math.PI / 2;
    this.scene.add(m);
    this.beams.push({ line: m, life: 0.16, scale: true });
  }

  impact(pos, color, kind) {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.smokeTex, color: new THREE.Color(color), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 1 })
    );
    sprite.position.set(pos.x, pos.y || 1.2, pos.z);
    const s = kind === 'miss' ? 0.6 : kind === 'wall' ? 0.8 : 1.1;
    sprite.scale.setScalar(s);
    this.scene.add(sprite);
    this.impactPool.push({ sprite, life: 0.28, grow: s * 2.6 });
  }

  smoke(pos, radius, dur) {
    const grp = new THREE.Group();
    for (let i = 0; i < 11; i++) {
      const m = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this.smokeTex, color: new THREE.Color('#98a3b3'), transparent: true, opacity: 0, depthWrite: false })
      );
      m.position.set((Math.random() - 0.5) * radius * 1.4, 0.4 + Math.random() * 2.6, (Math.random() - 0.5) * radius * 1.4);
      const s = radius * (1 + Math.random() * 0.8);
      m.scale.setScalar(s);
      grp.add(m);
    }
    this.scene.add(grp);
    this.smokes.push({ grp, dur, elapsed: 0, pos, r: radius });
    this.smokeZones.push({ pos, r: radius, until: performance.now() / 1000 + dur });
  }

  wall(pos, dir, len, dur, team = null) {
    const geo = new THREE.BoxGeometry(len, 2.8, 0.6);
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#bcd2ff'),
      transparent: true,
      opacity: 0.22,
      emissive: new THREE.Color('#6f9bff'),
      emissiveIntensity: 0.5,
      roughness: 0.1,
      metalness: 0.2,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos.x, 1.4, pos.z);
    mesh.rotation.y = -Math.atan2(dir.z, dir.x);
    mesh.visible = false;
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geo),
      new THREE.LineBasicMaterial({ color: new THREE.Color('#9db9ff'), transparent: true, opacity: 0.8 })
    );
    mesh.add(edges);
    this.scene.add(mesh);
    this.walls.push({ mesh, dur, elapsed: 0, len, dir, ownerPos: { x: pos.x, z: pos.z }, team });
  }

  shield(color = '#35e0ff') {
    const mesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.15, 1),
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(color), transparent: true, opacity: 0.35,
        emissive: new THREE.Color(color), emissiveIntensity: 1.4, roughness: 0.2, metalness: 0.6,
        side: THREE.DoubleSide, depthWrite: false,
      })
    );
    mesh.scale.y = 1.35;
    mesh.visible = false;
    return mesh;
  }

  aura(pos, radius, dur, color, ownerId = null) {
    const mesh = new THREE.Mesh(
      this.ringGeo.clone(),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false })
    );
    mesh.scale.setScalar(radius);
    mesh.position.set(pos.x, 0.06, pos.z);
    this.scene.add(mesh);
    this.auras.push({ mesh, dur, elapsed: 0, ownerId, radius });
  }

  healZone(pos, radius, dur) {
    const mesh = new THREE.Mesh(
      this.ringGeo.clone(),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#39ff88'), transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false })
    );
    mesh.scale.setScalar(radius);
    mesh.position.set(pos.x, 0.05, pos.z);
    this.scene.add(mesh);
    this.healZones.push({ mesh, dur, elapsed: 0 });
  }

  healPulse(pos) {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.ringTex, color: new THREE.Color('#7dffb0'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9 })
    );
    s.position.set(pos.x, 1, pos.z);
    s.scale.setScalar(1);
    this.scene.add(s);
    this.impactPool.push({ sprite: s, life: 0.5, grow: 2.4 });
  }

  foam(pos, radius, dur) {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(radius * 2, radius * 2),
      new THREE.MeshBasicMaterial({ map: this.foamTex, transparent: true, opacity: 0.85, depthWrite: false })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(pos.x, 0.04, pos.z);
    this.scene.add(mesh);
    this.foams.push({ mesh, dur, elapsed: 0 });
  }

  teleportFlash(pos, color) {
    this.impact({ x: pos.x, y: 1.2, z: pos.z }, color || '#a86bff', 'player');
    this.impact({ x: pos.x, y: 0.4, z: pos.z }, color || '#a86bff', 'player');
  }

  update(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      const step = p.speed * dt;
      p.traveled += step;
      p.mesh.position.x += p.dir.x * step;
      p.mesh.position.z += p.dir.z * step;
      if (p.traveled >= p.range) { this._remove(p.mesh); this.projectiles.splice(i, 1); continue; }
      let hit = false;
      for (const o of this.obstacles) {
        const r = (o.geometry?.parameters?.radius ? 1.5 : 1.15);
        if ((p.mesh.position.x - o.position.x) ** 2 + (p.mesh.position.z - o.position.z) ** 2 < r * r) { hit = true; break; }
      }
      for (const w of this.walls) {
        if (this._inWall(p.mesh.position, w, 0.3)) { hit = true; break; }
      }
      if (hit) { this.impact(p.mesh.position, p.mesh.material.color.getStyle(), 'wall'); this._remove(p.mesh); this.projectiles.splice(i, 1); }
    }

    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.life -= dt;
      if (b.line.material) b.line.material.opacity = Math.max(0, b.line.material.opacity - dt * 8);
      if (b.scale) b.line.scale.setScalar(Math.max(0.01, b.line.scale.x + dt * 8));
      if (b.life <= 0) { this._remove(b.line); this.beams.splice(i, 1); }
    }

    for (let i = this.impactPool.length - 1; i >= 0; i--) {
      const im = this.impactPool[i];
      im.life -= dt;
      im.sprite.material.opacity = Math.max(0, im.life * 3.2);
      const k = 1 + (0.3 - im.life) * 3;
      im.sprite.scale.setScalar((im.grow || 1) * k);
      if (im.life <= 0) { this._remove(im.sprite); this.impactPool.splice(i, 1); }
    }

    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const z = this.smokes[i];
      z.elapsed += dt;
      const k = Math.min(1, z.elapsed / 0.5);
      const fade = z.elapsed > z.dur - 1 ? Math.max(0, z.dur - z.elapsed) : 1;
      for (const m of z.grp.children) m.material.opacity = 0.55 * k * fade;
      if (z.elapsed >= z.dur) { this._remove(z.grp); this.smokes.splice(i, 1); }
    }

    for (let i = this.walls.length - 1; i >= 0; i--) {
      const w = this.walls[i];
      w.elapsed += dt;
      w.mesh.visible = true;
      const fade = w.elapsed > w.dur - 1 ? Math.max(0, w.dur - w.elapsed) : 1;
      w.mesh.material.opacity = 0.22 * fade;
      w.mesh.children[0].material.opacity = 0.8 * fade;
      if (w.elapsed >= w.dur) { this._remove(w.mesh); this.walls.splice(i, 1); }
    }

    for (let i = this.auras.length - 1; i >= 0; i--) {
      const a = this.auras[i];
      a.elapsed += dt;
      a.mesh.material.opacity = 0.8 * Math.max(0, (a.dur - a.elapsed) / a.dur) * (0.7 + Math.sin(a.elapsed * 6) * 0.3);
      a.mesh.scale.setScalar(a.mesh.scale.x * (1 + dt * 0.06));
      if (a.elapsed >= a.dur) { this._remove(a.mesh); this.auras.splice(i, 1); }
    }

    for (let i = this.healZones.length - 1; i >= 0; i--) {
      const z = this.healZones[i];
      z.elapsed += dt;
      z.mesh.material.opacity = 0.7 * Math.max(0.15, 1 - z.elapsed / z.dur) * (0.8 + Math.sin(z.elapsed * 5) * 0.2);
      if (z.elapsed >= z.dur) { this._remove(z.mesh); this.healZones.splice(i, 1); }
    }

    for (let i = this.foams.length - 1; i >= 0; i--) {
      const f = this.foams[i];
      f.elapsed += dt;
      f.mesh.material.opacity = 0.85 * Math.max(0, 1 - f.elapsed / f.dur);
      if (f.elapsed >= f.dur) { this._remove(f.mesh); this.foams.splice(i, 1); }
    }
  }

  _inWall(pos, w, pad) {
    const dx = pos.x - w.ownerPos.x, dz = pos.z - w.ownerPos.z;
    const along = dx * w.dir.x + dz * w.dir.z;
    const perp = -dx * w.dir.z + dz * w.dir.x;
    return Math.abs(along) <= w.len / 2 + pad && Math.abs(perp) <= 0.3 + pad;
  }

  reset() {
    for (const p of this.projectiles) this._remove(p.mesh);
    for (const b of this.beams) this._remove(b.line);
    for (const im of this.impactPool) this._remove(im.sprite);
    for (const z of this.smokes) this._remove(z.grp);
    for (const w of this.walls) this._remove(w.mesh);
    for (const a of this.auras) this._remove(a.mesh);
    for (const z of this.healZones) this._remove(z.mesh);
    for (const f of this.foams) this._remove(f.mesh);
    this.projectiles.length = 0;
    this.beams.length = 0;
    this.impactPool.length = 0;
    this.smokes.length = 0;
    this.walls.length = 0;
    this.smokeZones.length = 0;
    this.auras.length = 0;
    this.healZones.length = 0;
    this.foams.length = 0;
  }

  _remove(obj) {
    this.scene.remove(obj);
    obj.traverse?.((o) => {
      if (o.geometry) o.geometry.dispose?.();
      if (o.material && o.material.map !== this.smokeTex && o.material.map !== this.ringTex && o.material.map !== this.foamTex) o.material.dispose?.();
    });
  }
}
