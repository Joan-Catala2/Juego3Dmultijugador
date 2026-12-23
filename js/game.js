import * as THREE from 'three';
import { SKINS, buildCharacter } from './chars.js';
import { CHARACTERS, MATCH, TEAMS } from '../config.js';
import { FX } from './fx.js';
import { sfx } from './sfx.js';

/**
 * Escena de partida por equipos: movimiento local (WASD), apuntado con
 * cámara/objetivo de suelo, ataques/habilidades enviados al servidor
 * (que valida daño y cooldowns), proyección de eventos `ev` en FX locales.
 */
export class Game {
  constructor(canvas, net) {
    this.net = net;
    this.canvas = canvas;
    this.keys = {};
    this.yaw = Math.PI;
    this.pitch = 0.5;
    this.dist = 7.5;
    this.remote = new Map();
    this.shields3d = new Map();
    this.obstacles = [];
    this.spawnPos = new THREE.Vector3(0, 0, 0);
    this._raf = 0;
    this._moveTimer = 0;
    this._last = new THREE.Vector3();
    this.seq = 0;
    this.aseq = 0;
    this._abPending = false;
    this._needsFxResync = false;
    this.auraBonus = 0;
    this.invVisible = false;
    this.aimPoint = new THREE.Vector3();
    this._ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this._ray = new THREE.Raycaster();
    this._ptr = new THREE.Vector2(0, 0);
    this._mouseInside = false;
    this._pendingCharge = null;
    this._mouseHeld = false;
    this.myId = null;
    this.myTeam = 'A';
    this.mySkin = 'militar';
    this.localSkin = 'militar';
    this.localState = 'idle'; // idle | target | cast
    this.hp = { players: {} };
    this.state = { phase: 'lobby', size: 2, timeLeft: MATCH.duration, countdown: 0, score: { A: 0, B: 0 }, teams: { A: [], B: [] } };
    this.slowPulse = 0;
    this.paused = false;
    this.alive = true;
    this._mouseHeld = false;
    this.dashUntil = 0;
    this.basicReadyAt = 0;
    this.abReadyAt = 0;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#7ea6d9');
    this.scene.fog = new THREE.Fog('#7ea6d9', 40, 120);

    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 300);

    this.fx = new FX(this.scene, []);
    this._lights();
    this._world();

    this.player = buildCharacter('militar');
    this.player.position.copy(this.spawnPos);
    this.scene.add(this.player);

    this.aimRing = this._makeAimRing();
    this.aimRing.visible = false;
    this.scene.add(this.aimRing);

    this._bind(net);
    this.clock = new THREE.Clock();

    this._onKey = (e) => {
      this.keys[e.code] = e.type === 'keydown';
      if (e.code === 'Escape' && this.localState !== 'idle') this._cancelCharge();
      if (e.code === 'KeyR' && e.type === 'keydown' && !e.repeat && !this.paused) {
        if (this.state.phase !== 'playing') { sfx.play('deny'); return; }
        this._tryCast();
      }
    };
    window.addEventListener('keydown', this._onKey);
    window.addEventListener('keyup', this._onKey);

    this._onPointerMove = (e) => {
      this._mouseInside = true;
      const r = canvas.getBoundingClientRect();
      this._ptr.x = ((e.clientX - r.left) / r.width) * 2 - 1;
      this._ptr.y = -((e.clientY - r.top) / r.height) * 2 + 1;
      this._updateAimFromMouse();
    };
    window.addEventListener('pointermove', this._onPointerMove);
    canvas.addEventListener('pointerdown', (e) => {
      if (this.paused || this.state.phase !== 'playing') return;
      if (this.localState === 'target') this._confirmCast();
      else if (e.button === 0) { this._mouseHeld = true; this._fireBasic(); }
    });
    canvas.addEventListener('pointerup', () => (this._mouseHeld = false));
    canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this.localState === 'target') this._cancelCharge();
    });

    this._onWheel = (e) => {
      this.dist = THREE.MathUtils.clamp(this.dist + e.deltaY * 0.004, 3, 16);
    };
    canvas.addEventListener('wheel', this._onWheel, { passive: true });

    this.resize();
    this._raf = requestAnimationFrame(this._loop);
  }

  /* --------- mundo --------- */

  _lights() {
    this.scene.add(new THREE.HemisphereLight(0xcfe4ff, 0x3b4a3a, 0.85));
    const sun = new THREE.DirectionalLight(0xfff2d9, 1.6);
    sun.position.set(18, 30, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const s = 32;
    sun.shadow.camera.left = -s;
    sun.shadow.camera.right = s;
    sun.shadow.camera.top = s;
    sun.shadow.camera.bottom = -s;
    sun.shadow.camera.far = 90;
    this.scene.add(sun);
  }

  _world() {
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(46, 64),
      new THREE.MeshStandardMaterial({ color: '#4e7d4e', roughness: 1 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    const arena = new THREE.Mesh(
      new THREE.CylinderGeometry(34, 34, 0.7, 64, 1, true),
      new THREE.MeshStandardMaterial({ color: '#2f4a6b', roughness: 0.6, side: THREE.DoubleSide })
    );
    arena.position.y = 0.35;
    this.scene.add(arena);

    const boxMat = new THREE.MeshStandardMaterial({ color: '#8a6a45', roughness: 0.9 });
    const crateGeo = new THREE.BoxGeometry(1.6, 1.6, 1.6);
    const spots = [
      [8, 4, 0.4], [-9, -6, 1.1], [12, -10, -0.5], [-5, 11, 0.8], [3, -14, 0.2],
      [-14, 3, -1.2], [16, 8, 0.9], [-11, -13, 0.3], [6, 15, -0.7], [-17, -3, 0.5],
    ];
    for (const [x, z, r] of spots) {
      const crate = new THREE.Mesh(crateGeo, boxMat);
      crate.position.set(x, 0.8, z);
      crate.rotation.y = r;
      crate.castShadow = true;
      crate.receiveShadow = true;
      this.scene.add(crate);
      this.obstacles.push(crate);
    }

    const pillars = [[0, -20], [20, 0], [0, 20], [-20, 0]];
    const pilMat = new THREE.MeshStandardMaterial({ color: '#c8cdd8', roughness: 0.5 });
    for (const [x, z] of pillars) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.5, 7, 18), pilMat);
      p.position.set(x, 3.5, z);
      p.castShadow = true;
      this.scene.add(p);
      this.obstacles.push(p);
    }
    this.fx.obstacles = this.obstacles;

    const gA = new THREE.Mesh(new THREE.RingGeometry(2.1, 2.5, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(TEAMS.A.color), transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }));
    gA.rotation.x = -Math.PI / 2; gA.position.set(-25.5, 0.05, 4); this.scene.add(gA);
    const gB = gA.clone();
    gB.material = gA.material.clone();
    gB.material.color = new THREE.Color(TEAMS.B.color);
    gB.position.set(25.5, 0.05, -4);
    this.scene.add(gB);
  }

  _makeAimRing() {
    const g = new THREE.Group();
    const disc = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1, 64),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false })
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.07;
    g.add(disc);
    const inner = new THREE.Mesh(
      new THREE.RingGeometry(0.12, 0.16, 32),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false })
    );
    inner.rotation.x = -Math.PI / 2;
    inner.position.y = 0.071;
    g.add(inner);
    g.userData.disc = disc;
    g.userData.inner = inner;
    return g;
  }

  _updateAimRingVisual() {
    const ab = CHARACTERS[this.localSkin]?.ability;
    if (!ab || !this.aimRing) return;
    const radius = ab.radius || (ab.wall ? Math.max(1.2, (ab.wall.len || 6) / 2) : 1.2);
    const disc = this.aimRing.userData.disc;
    if (disc) disc.scale.setScalar(radius);
    const p = this.player.position;
    const d = Math.hypot(this.aimPoint.x - p.x, this.aimPoint.z - p.z);
    const min = ab.minDist || 0;
    const max = ab.maxDist || 999;
    const ok = d >= min - 0.2 && d <= max + 0.2;
    const color = ok ? (TEAMS[this.myTeam]?.color || '#ffffff') : '#ff5d6c';
    if (disc?.material) disc.material.color.set(color);
    if (this.aimRing.userData.inner?.material) this.aimRing.userData.inner.material.color.set(color);
  }

  /* --------- red --------- */

  _bind(net) {
    // registrar handlers ANTES de flush para no perder eventos diferidos
    net.on('welcome', (msg) => this._applyWelcome(msg));
    net.on('player-join', (msg) => {
      const player = msg.player || msg;
      if (player?.id && player.id !== this.myId) this._spawn(player.id, player.name, player.skin, player.pos || { x: 0, y: 0, z: 0 }, player.rot || 0, player.team);
    });
    net.on('player-skin', ({ id, skin }) => this.setRemoteSkin(id, skin));
    net.on('player-move', ({ id, pos, rot }) => {
      const r = this.remote.get(id);
      if (r) {
        r.tx.set(pos.x, pos.y, pos.z);
        r.tRot = rot;
      } else if (id !== this.myId) {
        this._spawn(id, '???', 'militar', pos || { x: 0, y: 0, z: 0 }, rot || 0);
      }
    });
    net.on('player-leave', ({ id }) => {
      const r = this.remote.get(id);
      if (r) {
        this.scene.remove(r.group);
        r.group.traverse((o) => {
          if (o.isMesh && o.material?.__owned) o.material.dispose();
        });
        this.remote.delete(id);
      }
      this._removeShield3d(id);
    });
    net.on('team-switch', ({ id, team }) => {
      const r = this.remote.get(id);
      if (r) r.team = team;
      if (id === this.myId) this.myTeam = team;
    });
    net.on('state', (s) => {
      this._onState(s);
      // fx snapshot is used for resync (welcome/reconnect). Avoid rebuilding every tick.
      if (s.fx && this._needsFxResync) { this._applyFxSnapshot(s.fx, false); this._needsFxResync = false; }
    });
    net.on('phase', (s) => this._onPhase(s));
    net.on('hp', (m) => this._onHp(m));
    net.on('die', (m) => this._onDie(m));
    net.on('respawn-ok', (m) => this._onRespawn(m));
    net.on('respawn-all', () => {
      for (const r of this.remote.values()) r.alive = true;
      this._localAlive(true);
      this._clearAllFx();
    });
    net.on('ev', (m) => this._onEv(m));
    net.on('ab-ok', (m) => {
      if (m && typeof m.cd === 'number') this.abReadyAt = Date.now() + m.cd * 1000;
      this._abPending = false;
      clearTimeout(this._abPendingTimer);
    });
    net.on('ab-deny', () => {
      this.abReadyAt = 0;
      this._abPending = false;
      this._abWarned = 0;
      clearTimeout(this._abPendingTimer);
      sfx.play('deny');
    });
    net.on('error', (m) => sfx.play('deny'));

    net.flush(); // reproducir eventos previos ahora que hay handlers
    if (net._welcome && !this.myId) this._applyWelcome(net._welcome);
    if (net.lastState && this.state.phase === 'lobby' && net.lastState.phase && net.lastState.phase !== 'lobby') {
      this._onState(net.lastState);
      if (net.lastState.phase) this._onPhase({ t: 'phase', phase: net.lastState.phase, timeLeft: net.lastState.timeLeft, countdown: net.lastState.countdown, size: net.lastState.size, winner: net.lastState.winner });
    }
  }
  _applyWelcome(msg) {
    this.myId = msg.id;
    this.myTeam = msg.team;
    this.mySkin = msg.skin;
    this.localSkin = msg.skin;
    this.alive = true;
    this._abPending = false;
    this._needsFxResync = true;
    this.spawnPos.set(msg.pos.x, msg.pos.y, msg.pos.z);
    this.player.position.copy(this.spawnPos);
    // limpiar remotos previos
    for (const r of this.remote.values()) {
      this.scene.remove(r.group);
      r.group.traverse((o) => { if (o.isMesh && o.material?.__owned) o.material.dispose(); });
    }
    this.remote.clear();
    this.scene.remove(this.player);
    this.player = buildCharacter(msg.skin);
    this.player.position.copy(this.spawnPos);
    this.scene.add(this.player);
    this._clearAllFx();
    for (const info of msg.players || []) {
      if (info.id !== msg.id) this._spawn(info.id, info.name, info.skin, info.pos || { x: 0, y: 0, z: 0 }, 0, info.team);
    }
    if (msg.fx) this._applyFxSnapshot(msg.fx, true);
    if (msg.hp) this._onHp({ players: msg.hp });
    if (msg.phase) this.state.phase = msg.phase;
    if (msg.score) this.state.score = msg.score;
    if (msg.timeLeft !== undefined) this.state.timeLeft = msg.timeLeft;
    if (msg.countdown !== undefined) this.state.countdown = msg.countdown;
    // si el server ya está en partida, no dejar pausado en lobby local
    if (msg.phase && msg.phase !== 'lobby') this._onPhase({ t: 'phase', phase: msg.phase, timeLeft: msg.timeLeft, countdown: msg.countdown, size: msg.size || this.state.size });
    else { this.paused = false; this.localState = 'idle'; }
  }

  _onState(s) {
    const prevPhase = this.state.phase;
    Object.assign(this.state, s);
    for (const t of ['A', 'B']) for (const info of s.teams?.[t] || []) {
      if (!info) continue;
      const r = this.remote.get(info.id);
      if (r) { r.alive = info.alive; r.name = info.name; r.team = t; }
    }
    if (this.myId) {
      const mine = (s.teams?.[this.myTeam] || []).find((x) => x && x.id === this.myId);
      if (mine) { this.alive = mine.alive; }
    }
    // fallback: si llega state con cambio de fase pero se perdió el evento phase
    if (s.phase && s.phase !== prevPhase) {
      this._onPhase({ t: 'phase', phase: s.phase, timeLeft: s.timeLeft, countdown: s.countdown, size: s.size, winner: s.winner });
    }
  }

  _onPhase(s) {
    this.state.phase = s.phase;
    if (s.countdown !== undefined) this.state.countdown = s.countdown;
    if (s.timeLeft !== undefined) this.state.timeLeft = s.timeLeft;
    if (s.size) this.state.size = s.size;
    this._needsFxResync = true; // apply fx snapshot from next state once
    if (s.phase === 'countdown') {
      sfx.play('countdown');
      this.paused = true;
      const mine = (this.state.teams?.[this.myTeam] || []).find((p) => p?.id === this.myId);
      if (mine?.spawn) this.spawnPos.set(mine.spawn.x, 0, mine.spawn.z);
    }
    if (s.phase === 'playing') {
      this.localState = 'idle';
      this.paused = false;
      const mine = (this.state.teams?.[this.myTeam] || []).find((p) => p?.id === this.myId);
      if (mine?.spawn) { this.spawnPos.set(mine.spawn.x, 0, mine.spawn.z); this.player.position.copy(this.spawnPos); }
    }
    if (s.phase === 'lobby' || s.phase === 'finished') {
      this.alive = true;
      this._localAlive(true);
      this.paused = false; // permitir moverse en lobby
      this.localState = 'idle';
    }
    if (s.phase === 'finished' && s.winner) {
      const win = s.winner === this.myTeam;
      sfx.play(win ? 'win' : 'lose');
    }
  }

  _onHp(m) {
    if (!m.players) return;
    Object.assign(this.hp.players, m.players);
    const mine = m.players[this.myId];
    if (mine) {
      this.slowPulse = Math.max(0, Math.min(0.6, +(mine.sl || 0)));
      this.auraBonus = Math.max(0, +(mine.ab || 0));
      if (mine.inv !== undefined) this.invVisible = !!mine.inv;
    }
  }

  _localAlive(v) {
    this.alive = v;
    this.player.visible = v;
    if (v) this.player.scale.y = 1;
    if (!v) {
      this._setInvisible(this.player, false);
      this.invVisible = false;
      this.slowPulse = 0;
      this.auraBonus = 0;
      this._removeShield3d(this.myId);
    }
  }

  _onDie(m) {
    const mine = m.victim === this.myId;
    if (mine) {
      this.alive = false;
      this._localAlive(false);
      sfx.play('died');
    }
    const r = this.remote.get(m.victim);
    if (r) r.alive = false;
    if (m.killer === this.myId) sfx.play('kill');
  }

  _onRespawn(m) {
    if (m.id === this.myId) {
      this.alive = true;
      this._localAlive(true);
      this.spawnPos.set(m.pos.x, 0, m.pos.z);
      this.player.position.copy(this.spawnPos);
      sfx.play('respawn');
    } else {
      const r = this.remote.get(m.id);
      if (r) { r.alive = true; r.tx.set(m.pos.x, 0, m.pos.z); }
    }
  }

  _onEv(m) {
    if (!this.fx) return;
    const st = CHARACTERS[this._skinOf(m.id)] || null;
    switch (m.k) {
      case 'shot':
        if (st?.basic.sfx) sfx.play(st.basic.sfx);
        this.fx.spawnProjectile(m.pos, m.dir, { speed: st?.basic.speed || 24, range: st?.basic.range || 28, color: m.color, size: m.size });
        break;
      case 'beam':
        sfx.play('water');
        this.fx.beam(m.from, m.to, m.color);
        break;
      case 'hit':
        sfx.play('hit');
        this.fx.impact(m.pos, m.color, m.kind);
        break;
      case 'melee':
        sfx.play(st?.basic.sfx || 'swing');
        this.fx.slash(m.origin, m.dir, m.color);
        break;
      case 'smoke':
        sfx.play('smoke');
        this.fx.smoke(m.pos, m.r, m.dur);
        break;
      case 'wall':
        sfx.play('wall');
        this.fx.wall(m.pos, m.dir, m.len, m.dur, this._teamOf(m.id));
        break;
      case 'aura':
        sfx.play('aura');
        this.fx.aura(this._posOf(m.id) || { x: this.player.position.x, z: this.player.position.z }, m.r, m.dur, '#ffd75e', m.id);
        break;
      case 'heal':
        sfx.play('heal');
        this.fx.healZone(m.pos, m.r, m.dur);
        break;
      case 'heal-tick':
        this.fx.healPulse(m.pos);
        break;
      case 'foam':
        sfx.play('foam');
        this.fx.foam(m.pos, m.r, m.dur);
        break;
      case 'shield': {
        sfx.play('shield');
        const targets = (m.targets && m.targets.length) ? m.targets : [m.id];
        for (const tid of targets) {
          const owner = tid === this.myId ? this.player : this.remote.get(tid)?.group;
          if (owner && !this.shields3d.has(tid)) {
            const sh = this.fx.shield('#35e0ff');
            owner.add(sh);
            sh.position.y = 1.3;
            sh.visible = true;
            this.shields3d.set(tid, sh);
          }
        }
        break;
      }
      case 'shield-break': {
        this._removeShield3d(m.id);
        sfx.play('hurt');
        break;
      }
      case 'dash': {
        sfx.play('dash');
        if (m.id === this.myId) {
          this.dashUntil = performance.now() / 1000 + 0.45;
          const f = this._forward();
          this.dashVec = { x: f.x, z: f.z };
        }
        break;
      }
      case 'invis': {
        sfx.play('invis');
        const r = this.remote.get(m.id);
        const target = m.id === this.myId ? this.player : (r?.body || r?.group);
        if (target) this._setInvisible(target, m.on, m.dur);
        if (m.id === this.myId) this.invVisible = !!m.on;
        break;
      }
      case 'tp': {
        sfx.play('tp');
        this.fx.teleportFlash(m.from, '#a86bff');
        this.fx.teleportFlash(m.to, '#a86bff');
        if (m.id === this.myId) {
          this.spawnPos.set(m.to.x, 0, m.to.z);
          this.player.position.copy(this.spawnPos);
        } else {
          const r = this.remote.get(m.id);
          if (r) { r.group.position.set(m.to.x, 0, m.to.z); r.tx.copy(r.group.position); }
        }
        break;
      }
    }
  }

  _removeShield3d(id) {
    const sh = this.shields3d.get(id);
    if (sh) { sh.visible = false; if (sh.parent) sh.parent.remove(sh); this.shields3d.delete(id); }
  }

  _clearAllFx() {
    for (const id of [...this.shields3d.keys()]) this._removeShield3d(id);
    this._setInvisible(this.player, false);
    this.invVisible = false;
    for (const r of this.remote.values()) {
      const body = r.group?.children?.find((c) => c !== r.tag && c !== r.bar && c !== r.barBg && c !== r.ring);
      if (body) this._setInvisible(body, false);
    }
    this.fx.reset?.();
    // fallback manual clear
    if (!this.fx.reset) {
      for (const z of [...(this.fx.smokes||[])]) { this.fx._remove(z.grp); }
      for (const z of [...(this.fx.walls||[])]) { this.fx._remove(z.mesh); }
      for (const z of [...(this.fx.auras||[])]) { this.fx._remove(z.mesh); }
      for (const z of [...(this.fx.healZones||[])]) { this.fx._remove(z.mesh); }
      for (const z of [...(this.fx.foams||[])]) { this.fx._remove(z.mesh); }
      for (const z of [...(this.fx.smokeZones||[])]) {}
      this.fx.smokes.length = 0; this.fx.walls.length = 0; this.fx.auras.length = 0; this.fx.healZones.length = 0; this.fx.foams.length = 0; this.fx.smokeZones.length = 0;
    }
  }

  _applyFxSnapshot(fx, fresh) {
    if (!fx) return;
    // Rebuild deterministic visual state from server snapshot.
    this._clearAllFx();
    for (const z of (fx.zones || [])) {
      const dur = Math.max(0.2, +(z.dur || 0));
      if (z.kind === 'smoke') this.fx.smoke(z.pos, z.r, dur);
      else if (z.kind === 'wall') this.fx.wall(z.pos, z.dir || {x:1,z:0}, z.len || 7, dur, z.team || null);
      else if (z.kind === 'heal') this.fx.healZone(z.pos, z.r, dur);
      else if (z.kind === 'foam') this.fx.foam(z.pos, z.r, dur);
      else if (z.kind === 'aura') {
        const ownerPos = this._posOf(z.owner) || z.pos || {x:0,z:0};
        this.fx.aura(ownerPos, z.r, dur, '#ffd75e', z.owner);
      }
    }
    for (const s of (fx.shields || [])) {
      const owner = s.id === this.myId ? this.player : this.remote.get(s.id)?.group;
      if (owner && !this.shields3d.has(s.id)) {
        const sh = this.fx.shield('#35e0ff');
        owner.add(sh);
        sh.position.y = 1.3;
        sh.visible = true;
        this.shields3d.set(s.id, sh);
      }
    }
    for (const inv of (fx.invis || [])) {
      const r = this.remote.get(inv.id);
      const target = inv.id === this.myId ? this.player : (r?.body || r?.group);
      if (target) this._setInvisible(target, true, Math.max(0.1, +(inv.dur || 0)));
      if (inv.id === this.myId) this.invVisible = true;
    }
  }

  _skinOf(id) {
    if (id === this.myId) return this.localSkin;
    return this.remote.get(id)?.skin || 'militar';
  }

  _teamOf(id) {
    if (id === this.myId) return this.myTeam;
    return this.remote.get(id)?.team || 'A';
  }

  _posOf(id) {
    if (id === this.myId) return { x: this.player.position.x, z: this.player.position.z };
    const r = this.remote.get(id);
    return r ? { x: r.group.position.x, z: r.group.position.z } : null;
  }

  _setInvisible(obj, on, dur) {
    obj.traverse((o) => {
      if (o.isMesh && o.material) {
        if (!o.material.__owned) { o.material = o.material.clone(); o.material.__owned = true; }
        o.material.transparent = true;
        o.material.opacity = on ? 0.22 : 1;
        o.material.depthWrite = !on;
      }
    });
    if (on && dur) {
      clearTimeout(obj.__invT);
      obj.__invT = setTimeout(() => this._setInvisible(obj, false), dur * 1000);
    }
  }

  /* --------- spawns remotos --------- */

  _spawn(id, name, skinId, pos = { x: 0, y: 0, z: 0 }, rot = 0, team) {
    if (this.remote.has(id)) return;
    const group = new THREE.Group();
    const body = buildCharacter(skinId);
    group.add(body);
    group.position.set(pos.x, pos.y, pos.z);
    group.rotation.y = rot;

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.font = "700 34px 'Segoe UI', Arial, sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(8,12,24,0.85)';
    ctx.strokeText(name, 128, 32);
    ctx.fillStyle = '#fff';
    ctx.fillText(name, 128, 32);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    tag.scale.set(2.2, 0.55, 1);
    tag.position.y = 2.85;
    group.add(tag);

    const barBg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x0b0f1a, transparent: true, opacity: 0.75, depthWrite: false }));
    barBg.scale.set(1.4, 0.16, 1);
    barBg.position.y = 3.35;
    group.add(barBg);
    const bar = new THREE.Sprite(new THREE.SpriteMaterial({ color: new THREE.Color(team === 'B' ? TEAMS.B.color : TEAMS.A.color), depthWrite: false }));
    bar.scale.set(1.32, 0.1, 1);
    bar.position.y = 3.35;
    group.add(bar);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.5, 0.66, 24),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(team === 'B' ? TEAMS.B.color : TEAMS.A.color), transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    group.add(ring);

    this.scene.add(group);
    const rec = { group, tag, bar, barBg, ring, body, name, skin: skinId, team, alive: true, tx: group.position.clone(), tRot: rot, phase: Math.random() * 6 };
    this.remote.set(id, rec);
    return rec;
  }

  /* --------- skin / pausa --------- */

  setLocalSkin(id) {
    if (!CHARACTERS[id]) return;
    if (this.state.phase === 'playing' || this.state.phase === 'countdown') return;
    this.localSkin = id;
    this.scene.remove(this.player);
    this.player = buildCharacter(id);
    this.player.position.copy(this.spawnPos);
    this.scene.add(this.player);
  }

  setRemoteSkin(id, skinId) {
    const r = this.remote.get(id);
    if (!r) return;
    r.skin = skinId;
    for (const child of [...r.group.children]) {
      if (child === r.tag || child === r.bar || child === r.barBg || child === r.ring) continue;
      r.group.remove(child);
      child.traverse((o) => {
        if (o.isMesh) o.geometry?.dispose();
      });
    }
    const body = buildCharacter(skinId);
    r.group.add(body);
    r.body = body;
  }

  setPaused(v) {
    this.paused = v;
    if (v) {
      this._mouseHeld = false;
      this.localState = 'idle';
      this.aimRing.visible = false;
    }
  }

  inSmoke() {
    const p = this.player.position;
    const now = performance.now() / 1000;
    return this.fx.smokeZones.some((z) => z.until > now && (p.x - z.pos.x) ** 2 + (p.z - z.pos.z) ** 2 < z.r * z.r);
  }

  /* --------- targeting --------- */

  _updateAimFromMouse() {
    this._ray.setFromCamera(this._ptr, this.camera);
    const hit = new THREE.Vector3();
    if (this._ray.ray.intersectPlane(this._ground, hit)) this.aimPoint.copy(hit);
  }

  _forward() {
    return { x: -Math.sin(this.player.rotation.y), z: -Math.cos(this.player.rotation.y) };
  }

  _tryCast() {
    if (!this.alive) { sfx.play('deny'); return; }
    if (this.state.phase !== 'playing') { sfx.play('deny'); return; }
    const ab = CHARACTERS[this.localSkin].ability;
    if (this.localState === 'target') { this._confirmCast(); return; }
    if (ab.type === 'target') {
      this.localState = 'target';
      this._updateAimRingVisual();
      this.aimRing.visible = true;
      sfx.play('select');
      return;
    }
    this._fireAbility(null);
  }

  _confirmCast() {
    if (this.localState !== 'target') return;
    this._fireAbility({ x: this.aimPoint.x, z: this.aimPoint.z });
    this.localState = 'idle';
    this.aimRing.visible = false;
  }

  _cancelCharge() {
    this.localState = 'idle';
    this.aimRing.visible = false;
  }

  _fireAbility(charge) {
    const st = CHARACTERS[this.localSkin];
    if (this._abPending) { sfx.play('deny'); return; }
    if (this.abReadyAt && Date.now() < this.abReadyAt) {
      if (!this._abWarned || Date.now() > this._abWarned) { this._abWarned = Date.now() + 1500; sfx.play('deny'); }
      return;
    }
    this.aseq++;
    this._abPending = true;
    this.net.ability(this.aseq, { x: this.aimPoint.x, z: this.aimPoint.z }, charge);
    // failsafe: si no llega respuesta del server, liberar el pending
    clearTimeout(this._abPendingTimer);
    this._abPendingTimer = setTimeout(() => { if (this._abPending) this._abPending = false; }, 1500);
  }

  _fireBasic() {
    if (!this.alive) { sfx.play('deny'); return; }
    if (this.state.phase !== 'playing') { return; }
    if (this.localState === 'target') return;
    const st = CHARACTERS[this.localSkin];
    const now = Date.now();
    if (this.basicReadyAt && now < this.basicReadyAt) return;
    this.seq++;
    this.basicReadyAt = now + st.basic.interval * 1000;
    this.net.attack(this.seq, { x: this.aimPoint.x, z: this.aimPoint.z });
  }

  /* --------- movimiento --------- */

  _dir() {
    const f = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const r = new THREE.Vector3(f.z, 0, -f.x);
    const d = new THREE.Vector3();
    if (this.keys.KeyW || this.keys.ArrowUp) d.sub(f);
    if (this.keys.KeyS || this.keys.ArrowDown) d.add(f);
    if (this.keys.KeyA || this.keys.ArrowLeft) d.sub(r);
    if (this.keys.KeyD || this.keys.ArrowRight) d.add(r);
    if (d.lengthSq() > 0) d.normalize();
    return d;
  }

  _collide(p) {
    for (const o of this.obstacles) {
      const dx = p.x - o.position.x;
      const dz = p.z - o.position.z;
      const rad = (o.geometry?.parameters?.radius ? 1.5 : 1.15) + 0.42;
      const d2 = dx * dx + dz * dz;
      if (d2 < rad * rad && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        p.x = o.position.x + (dx / d) * rad;
        p.z = o.position.z + (dz / d) * rad;
      }
    }
    for (const w of this.fx.walls) {
      if (w.team === this.myTeam) continue;
      const dx = p.x - w.ownerPos.x, dz = p.z - w.ownerPos.z;
      const along = dx * w.dir.x + dz * w.dir.z;
      const perp = -dx * w.dir.z + dz * w.dir.x;
      const halfT = w.mesh.geometry.parameters.depth / 2 + 0.45;
      if (Math.abs(along) <= w.len / 2 && Math.abs(perp) < halfT) {
        const sign = perp > 0 ? 1 : -1;
        p.x = w.ownerPos.x + w.dir.x * along - w.dir.z * halfT * sign;
        p.z = w.ownerPos.z + w.dir.z * along + w.dir.x * halfT * sign;
      }
    }
  }

  _speedFactor() {
    let sf = 1;
    if (this.keys.ShiftLeft || this.keys.ShiftRight) sf *= 1.7;
    const dash = (this.dashUntil || 0) > performance.now() / 1000;
    if (dash) sf *= 2.8;
    if (this.slowPulse > 0) sf *= 1 - this.slowPulse;
    sf *= 1 + (this.auraBonus || 0);
    if (this.invVisible) sf *= 1.15;
    return sf;
  }

  _updatePlayer(dt) {
    const p = this.player.position;
    if (!this.alive) {
      this.player.rotation.y += dt * 2.4;
      this.player.scale.y = Math.max(0.25, (this.player.scale.y || 1) - dt * 1.8);
      return;
    }
    if (this.state.phase === 'countdown') return;
    const d = this._dir();
    this.moving = d.lengthSq() > 0;
    const st = CHARACTERS[this.localSkin] || CHARACTERS.militar;
    const speed = (st?.speed || 5.4) * this._speedFactor() * dt;
    if (this.dashUntil > performance.now() / 1000) {
      const f = this._forward();
      p.x += f.x * 18 * dt;
      p.z += f.z * 18 * dt;
    } else {
      p.addScaledVector(d, speed);
    }

    const arenaR = 32.2;
    const rad = Math.hypot(p.x, p.z);
    if (rad > arenaR) {
      p.x *= arenaR / rad;
      p.z *= arenaR / rad;
    }
    this._collide(p);

    if (this._mouseInside) {
      this.player.rotation.y = Math.atan2(this.aimPoint.x - p.x, this.aimPoint.z - p.z) + Math.PI;
    } else if (d.lengthSq() > 0) {
      const target = Math.atan2(-d.x, -d.z);
      let diff = target - this.player.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.player.rotation.y += diff * Math.min(1, dt * 12);
    }
    this.spawnPos.copy(p);

    this._moveTimer -= dt;
    if (this._moveTimer <= 0 && p.distanceToSquared(this._last) > 0.0004) {
      this._moveTimer = 0.05;
      this._last.copy(p);
      this.net.move(p.x, p.y, p.z, this.player.rotation.y);
    }
  }

  /* --------- cámara --------- */

  _updateCamera(dt) {
    const fogFar = this.inSmoke() ? 14 : 120;
    if (this.scene.fog.far !== fogFar) { this.scene.fog.far = fogFar; this.scene.fog.near = fogFar * 0.3; }
    if (this._mouseInside) {
      const fwd = this._forward();
      const pitch = 0.36;
      const target = this.player.position.clone().add(new THREE.Vector3(0, 1.7, 0));
      const desired = target.clone();
      desired.x -= fwd.x * this.dist * Math.cos(pitch);
      desired.z -= fwd.z * this.dist * Math.cos(pitch);
      desired.y += Math.sin(pitch) * this.dist;
      this.camera.position.lerp(desired, Math.min(1, dt * 6));
      this.camera.lookAt(target);
    } else {
      const target = this.player.position.clone().add(new THREE.Vector3(0, 1.35, 0));
      this.controlsTarget ??= target.clone();
      this.controlsTarget.lerp(target, Math.min(1, dt * 8));
      const cp = Math.cos(this.pitch);
      const desired = new THREE.Vector3(
        this.controlsTarget.x + Math.sin(this.yaw) * this.dist * cp,
        this.controlsTarget.y + Math.sin(this.pitch) * this.dist + 0.4,
        this.controlsTarget.z + Math.cos(this.yaw) * this.dist * cp
      );
      this.camera.position.lerp(desired, Math.min(1, dt * 10));
      this.camera.lookAt(this.controlsTarget);
    }
  }

  _updateRemotes(dt) {
    const t = this.clock.elapsedTime;
    for (const [id, r] of this.remote) {
      const g = r.group;
      g.position.lerp(r.tx, Math.min(1, dt * 10));
      let diff = r.tRot - g.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      g.rotation.y += diff * Math.min(1, dt * 10);
      if (r.body) {
        r.body.position.y = Math.sin(t * 2 + r.phase) * 0.03;
        r.body.visible = r.alive !== false;
      }
      const hpInfo = this.hp.players[id];
      if (hpInfo) r.bar.scale.x = 1.32 * Math.max(0, hpInfo.h / 100);
      if (r.bar) r.bar.visible = r.alive !== false;
      if (r.barBg) r.barBg.visible = r.alive !== false;
      if (r.ring) r.ring.visible = r.alive !== false;
    }
  }

  _updateAnim(dt, moving) {
    const t = this.clock.elapsedTime;
    const anim = this.player.userData.animParts || {};
    if (anim.armL) anim.armL.rotation.x = Math.sin(t * 9) * (moving ? 0.7 : 0.08);
    if (anim.armR) anim.armR.rotation.x = -Math.sin(t * 9) * (moving ? 0.7 : 0.08);
    if (anim.prop) anim.prop.rotation.z = 0.05 + Math.sin(t * 2.2) * 0.05;
  }

  /* --------- loop --------- */

  _loop = () => {
    this._raf = requestAnimationFrame(this._loop);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    if (!this.paused) {
      this._updatePlayer(dt);
      this._updateAnim(dt, this.moving);
      this._updateRemotes(dt);
      this.fx.update(dt);
      if (this.aimRing.visible) {
        this._updateAimRingVisual();
        this.aimRing.position.x = this.aimPoint.x;
        this.aimRing.position.z = this.aimPoint.z;
      }
      // update aura visuals to follow owner
      for (const a of (this.fx.auras || [])) {
        if (!a.ownerId) continue;
        const p = this._posOf(a.ownerId);
        if (p) { a.mesh.position.x = p.x; a.mesh.position.z = p.z; }
      }
      if (this._mouseHeld && this.state.phase === 'playing') this._fireBasic();
    }
    this._updateCamera(dt);
    this.renderer.render(this.scene, this.camera);
  };

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    cancelAnimationFrame(this._raf);
    window.removeEventListener('keydown', this._onKey);
    window.removeEventListener('keyup', this._onKey);
    window.removeEventListener('pointermove', this._onPointerMove);
    this.renderer.dispose();
  }
}
