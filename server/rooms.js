/**
 * Sala única autoritativa: equipos, partidas, combate, zonas, proyectiles.
 * Toda la lógica de daño/cooldowns/curación vive aquí; el cliente solo
 * envía inputs (attack/ability) y efectos visuales se derivan de `ev`.
 */
import {
  MATCH, TEAMS, SPAWNS, ARENA, SLOW, CHARACTERS, OBSTACLES, PLAYER_RADIUS,
} from '../config.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

export class Room {
  constructor(broadcast) {
    this.broadcast = broadcast;
    this.players = new Map(); // wsId -> player
    this.seats = { A: [], B: [] }; // orden de entrada (índices estables)
    this.hostId = null;
    this.size = 2;
    this.pendingSize = 2;
    this.phase = 'lobby'; // lobby | countdown | playing | finished
    this.score = { A: 0, B: 0 };
    this.timeLeft = MATCH.duration;
    this.countdown = 0;
    this.lobbyFilledAt = 0;
    this.projSeq = 1;
    this.projectiles = new Map();
    this.zones = new Map();
    this._zoneSeq = 1;
    this.shields = new Map(); // ownerId -> {hp, dur, radius, tickAcc}
    this._last = { pos: {}, hp: {}, score: -1 };
  }

  /* ---------------- membros ---------------- */

  addPlayer(conn, name, skin) {
    if (this.players.size >= MATCH.maxPlayers) {
      conn.send(JSON.stringify({ t: 'error', code: 'full' }));
      return null;
    }
    if (this.phase !== 'lobby') {
      conn.send(JSON.stringify({ t: 'error', code: 'match-in-progress' }));
    }
    const team = this.seats.A.length <= this.seats.B.length ? 'A' : 'B';
    const seat = this.seats[team].length;
    const p = {
      id: conn.__id,
      ws: conn,
      name,
      skin,
      team,
      seat,
      alive: true,
      hp: CHARACTERS[skin].hp,
      maxHp: CHARACTERS[skin].hp,
      shield: 0,
      pos: { x: 0, y: 0, z: 0 },
      rot: 0,
      vel: { x: 0, z: 0 },
      slowUntil: 0,
      slowFactor: 0,
      invisibleUntil: 0,
      dashUntil: 0,
      dashVec: { x: 0, z: 0 },
      speedBonus: 0,
      auraBonus: 0,
      basicCd: 0,
      abCd: 0,
      deadAt: 0,
      kills: 0,
      deaths: 0,
      dmgDealt: 0,
      dmgTaken: 0,
      healDone: 0,
      lastProj: -1,
      lastAbility: -1,
    };
    this.players.set(conn.__id, p);
    this.seats[team].push(conn.__id);
    if (!this.hostId) this.hostId = p.id;
    p.spawn = this._spawnPos(p);
    p.pos = { ...p.spawn };
    return p;
  }

  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    for (const t of ['A', 'B']) this.seats[t] = this.seats[t].filter((x) => x !== id);
    this.players.delete(id);
    this.shields.delete(id);
    if (this.hostId === id) {
      this.hostId = null;
      const anyFirst = [...this.players.values()].sort((a, b) => a.team.localeCompare(b.team) || a.seat - b.seat)[0];
      this.hostId = anyFirst ? anyFirst.id : null;
    }
    this.broadcast({ t: 'player-leave', id });
    this._syncState();
    if (this.players.size === 0 && this.phase !== 'lobby') this._backToLobby();
  }

  setSkin(id, skin) {
    const p = this.players.get(id);
    if (!p || !CHARACTERS[skin] || this.phase === 'playing' || this.phase === 'countdown') return;
    p.skin = skin;
    p.hp = p.maxHp = CHARACTERS[skin].hp;
    this.broadcast({ t: 'player-skin', id, skin });
    this._syncState();
  }

  setPos(id, pos, rot) {
    const p = this.players.get(id);
    if (!p) return;
    let x = +pos.x || 0, z = +pos.z || 0;
    const r = Math.hypot(x, z);
    if (r > ARENA.radius) { x *= ARENA.radius / r; z *= ARENA.radius / r; }
    for (const o of OBSTACLES.all) {
      const dx = x - o.x, dz = z - o.z;
      const rr = o.r + PLAYER_RADIUS;
      const d2 = dx * dx + dz * dz;
      if (d2 < rr * rr && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        x = o.x + (dx / d) * rr;
        z = o.z + (dz / d) * rr;
      }
    }
    if (!p.alive) return;
    p.pos = { x, y: 0, z };
    p.rot = +rot || 0;
  }

  setSize(id, size) {
    const p = this.players.get(id);
    if (!p || this.phase !== 'lobby') return;
    size = MATCH.sizes.includes(size) ? size : 2;
    if (this.players.size > size * 2) {
      p.ws.send(JSON.stringify({ t: 'error', code: 'size-too-small' }));
      return;
    }
    const willUnbalance = size * 2 <= this.players.size;
    this.pendingSize = size;
    this._syncState();
    if (willUnbalance) p.ws.send(JSON.stringify({ t: 'error', code: 'voted' }));
  }

  rematch(id) {
    const p = this.players.get(id);
    if (!p || this.phase !== 'finished') return;
    this._backToLobby();
  }

  kick(id, targetId) {
    const p = this.players.get(id);
    if (!p || p.id !== this.hostId) return;
    const t = this.players.get(targetId);
    if (!t || t.id === p.id || this.seats[t.team].length <= this.seats[p.team].length) return;
    this._moveToSmaller(t);
  }

  _moveToSmaller(p) {
    const from = p.team, to = from === 'A' ? 'B' : 'A';
    if (this.seats[to].length >= this.seats[from].length) return;
    this.seats[from] = this.seats[from].filter((x) => x !== p.id);
    p.seat = this.seats[to].length;
    this.seats[to].push(p.id);
    p.team = to;
    p.alive = true;
    p.hp = p.maxHp;
    p.pos = { ...this._spawnPos(p) };
    this.broadcast({ t: 'team-switch', id: p.id, team: to });
    this._syncState();
  }

  rebalance() {
    while (this.seats.A.length - this.seats.B.length > 1) this._moveToSmaller(this.players.get(this.seats.A[this.seats.A.length - 1]));
    while (this.seats.B.length - this.seats.A.length > 1) this._moveToSmaller(this.players.get(this.seats.B[this.seats.B.length - 1]));
  }

  /* ---------------- ciclo de partida ---------------- */

  startCountdown() {
    if (this.phase !== 'lobby' || this.players.size < 2) return;
    if (this.players.size > this.pendingSize * 2) {
      this.pendingSize = MATCH.sizes.find((s) => s * 2 >= this.players.size) || MATCH.sizes[MATCH.sizes.length - 1];
    }
    this.size = this.pendingSize;
    this.rebalance();
    this.phase = 'countdown';
    this.countdown = MATCH.countdown;
    for (const p of this.players.values()) this._resetForMatch(p);
    this.score = { A: 0, B: 0 };
    this.broadcast({ t: 'phase', phase: 'countdown', countdown: this.countdown, size: this.size, fx: this._activeEffects() });
  }

  _resetForMatch(p) {
    p.alive = true;
    p.hp = p.maxHp = CHARACTERS[p.skin].hp;
    p.shield = 0;
    p.kills = p.deaths = p.dmgDealt = p.dmgTaken = p.healDone = 0;
    p.basicCd = p.abCd = 0;
    p.slowUntil = p.invisibleUntil = p.dashUntil = 0;
    p.slowFactor = p.speedBonus = p.auraBonus = 0;
    p.pos = { ...this._spawnPos(p) };
  }

  startMatch() {
    this.phase = 'playing';
    this.timeLeft = MATCH.duration;
    this.broadcast({ t: 'phase', phase: 'playing', timeLeft: this.timeLeft, size: this.size });
  }

  _backToLobby() {
    this.phase = 'lobby';
    this.score = { A: 0, B: 0 };
    this.projectiles.clear();
    this.zones.clear();
    this.shields.clear();
    for (const p of this.players.values()) {
      p.alive = true;
      p.hp = p.maxHp = CHARACTERS[p.skin].hp;
      p.shield = 0;
      p.pos = { ...this._spawnPos(p) };
    }
    this.broadcast({ t: 'phase', phase: 'lobby' });
    this._syncState();
  }

  _endMatch() {
    this.phase = 'finished';
    const stats = [...this.players.values()].map((p) => ({
      id: p.id, name: p.name, skin: p.skin, team: p.team,
      kills: p.kills, deaths: p.deaths, dmg: Math.round(p.dmgDealt), heal: Math.round(p.healDone),
    }));
    const w = this.score.A === this.score.B ? null : this.score.A > this.score.B ? 'A' : 'B';
    this.broadcast({ t: 'phase', phase: 'finished', winner: w, score: { ...this.score }, stats });
    for (const p of this.players.values()) p.alive = true;
    this.broadcast({ t: 'respawn-all' });
  }

  /* ---------------- inputs de combate ---------------- */

  attack(id, seq, aim) {
    const p = this.players.get(id);
    if (!p || !p.alive || this.phase !== 'playing') return;
    if (p.basicCd > 0) return;
    const n = +seq || 0;
    if (n <= p.lastProj) return; // anti-duplicado
    p.lastProj = n;
    const st = CHARACTERS[p.skin];
    const b = st.basic;
    p.basicCd = b.interval;
    const dir = this._dir(p, aim);
    const origin = this._origin(p, dir);
    if (b.kind === 'projectile') {
      const pr = {
        id: this.projSeq++, owner: p.id, team: p.team, skin: p.skin,
        dmg: b.dmg, radius: b.radius, speed: b.speed, traveled: 0, range: b.range,
        pos: { ...origin }, dir, color: b.color, size: b.size,
      };
      this.projectiles.set(pr.id, pr);
      this.broadcast({ t: 'ev', k: 'shot', id: p.id, pos: origin, dir, color: b.color, size: b.size });
    } else if (b.kind === 'beam') {
      const end = { x: origin.x + dir.x * b.range, z: origin.z + dir.z * b.range };
      const hit = this._rayHit(p, origin, dir, b.range, b.radius);
      const point = hit ? hit.point : end;
      this.broadcast({ t: 'ev', k: 'beam', id: p.id, from: origin, to: point, color: b.color });
      if (hit && hit.player) this._applyHit(p, hit.player, b.dmg, 0, b.slow, b.slowDur);
      else if (hit) this.broadcast({ t: 'ev', k: 'hit', pos: point, color: b.color, kind: 'wall' });
    } else if (b.kind === 'melee') {
      this.broadcast({ t: 'ev', k: 'melee', id: p.id, origin, dir, range: b.range, arc: b.arc, color: b.color });
      const victims = [...this.players.values()].filter(
        (q) => q.alive && q.team !== p.team && q.id !== p.id && dist2(q.pos, p.pos) <= (b.range + 0.9) ** 2
          && this._angle(p, q) <= b.arc / 2
      );
      for (const q of victims) {
        if (q.invisibleUntil > performance.now() / 1000) continue; // no golpear invisible con melee
        this._applyHit(p, q, b.dmg, 0.05, 0, 0);
      }
      if (!victims.length) this.broadcast({ t: 'ev', k: 'hit', pos: origin, color: b.color, kind: 'miss' });
    }
  }

  ability(id, seq, aim, charge) {
    const p = this.players.get(id);
    const n = +seq || 0;
    const deny = (reason) => { try { p?.ws?.send(JSON.stringify({ t: 'ab-deny', seq: n, reason })); } catch {} };
    if (!p || !p.alive || this.phase !== 'playing') { deny('state'); return; }
    if (n <= p.lastAbility) { deny('dup'); return; }
    if (p.abCd > 0) { deny('cd'); return; }
    p.lastAbility = n;
    const st = CHARACTERS[p.skin];
    const ab = st.ability;
    let used = false;
    switch (ab.id) {
      case 'smoke': used = this._zoneAt(p, ab, charge, { kind: 'smoke' }); break;
      case 'wall': used = this._wallAt(p, ab, charge); break;
      case 'heal': used = this._zoneAt(p, ab, charge, { kind: 'heal', owner: p.id }); break;
      case 'foam': used = this._zoneAt(p, ab, charge, { kind: 'foam', slow: ab.slow }); break;
      case 'dash': used = this._dash(p, ab); break;
      case 'shield': used = this._shield(p, ab); break;
      case 'aura': used = this._aura(p, ab); break;
      case 'invis': used = this._invis(p, ab); break;
      case 'tp': used = this._tp(p, ab, charge); break;
    }
    if (used) {
      p.abCd = ab.cooldown;
      this._pushHp(p);
      try { p.ws.send(JSON.stringify({ t: 'ab-ok', seq: n, cd: ab.cooldown })); } catch {}
    } else {
      deny('invalid');
    }
  }

  respawn(id) {
    const p = this.players.get(id);
    if (!p || p.alive || this.phase !== 'playing') return;
    if (performance.now() / 1000 - p.deadAt < MATCH.respawnDelay) return;
    p.alive = true;
    p.hp = p.maxHp;
    p.shield = 0;
    p.pos = { ...this._spawnPos(p) };
    p.slowUntil = p.dashUntil = p.invisibleUntil = 0;
    p.slowFactor = 0; p.speedBonus = 0; p.auraBonus = 0;
    this.broadcast({ t: 'respawn-ok', id: p.id, pos: p.pos });
    this._pushHp(p, true);
  }

  /* ---------------- helpers de targeting ---------------- */

  _dir(p, aim) {
    if (aim && Number.isFinite(aim.x) && Number.isFinite(aim.z)) {
      const d = { x: aim.x - p.pos.x, z: aim.z - p.pos.z };
      const l = Math.hypot(d.x, d.z);
      if (l > 0.3) return { x: d.x / l, z: d.z / l };
    }
    return { x: -Math.sin(p.rot), z: -Math.cos(p.rot) };
  }

  _origin(p, dir) {
    return { x: p.pos.x + dir.x * 0.9, y: 1.35, z: p.pos.z + dir.z * 0.9 };
  }

  _angle(p, q) {
    const d = this._dir(p, null);
    const v = { x: q.pos.x - p.pos.x, z: q.pos.z - p.pos.z };
    const l = Math.hypot(v.x, v.z) || 1;
    return Math.acos(clamp((d.x * v.x + d.z * v.z) / l, -1, 1));
  }

  _clearOfObstacles(pos, ab) {
    if (Math.hypot(pos.x, pos.z) > ARENA.radius - 1) return false;
    const r = ab.wall ? 0.6 : Math.min(2, ab.radius || 2);
    for (const o of OBSTACLES.all) if (dist2(o, pos) < (o.r + r) ** 2) return false;
    for (const z of this.zones.values()) if (z.kind === 'wall' && this._pointInWall(pos, z, 0.8)) return false;
    return true;
  }

  _zoneAt(p, ab, charge, extra) {
    const target = this._clampTarget(p, charge, ab);
    if (!this._clearOfObstacles(target, ab)) return false;
    const z = { id: this._zoneSeq++, owner: p.id, team: p.team, kind: extra.kind, pos: target, r: ab.radius, dur: ab.dur, slow: extra.slow || 0, tickAcc: 0 };
    this.zones.set(z.id, z);
    this.broadcast({ t: 'ev', k: extra.kind, id: p.id, pos: target, r: ab.radius, dur: ab.dur });
    return true;
  }

  _wallAt(p, ab, charge) {
    const target = this._clampTarget(p, charge, ab);
    if (!this._clearOfObstacles(target, ab)) return false;
    const dir = this._dir(p, { x: target.x, z: target.z });
    const w = {
      id: this._zoneSeq++, owner: p.id, team: p.team, kind: 'wall', pos: target,
      dir, len: ab.wall.len, thick: ab.wall.thick, dur: ab.dur, tickAcc: 0,
    };
    this.zones.set(w.id, w);
    this.broadcast({ t: 'ev', k: 'wall', id: p.id, pos: target, dir, len: ab.wall.len, dur: ab.dur });
    return true;
  }

  _clampTarget(p, charge, ab) {
    if (!charge || !Number.isFinite(charge.x) || !Number.isFinite(charge.z)) {
      const d = this._dir(p, null);
      return { x: p.pos.x + d.x * ab.maxDist, y: 0, z: p.pos.z + d.z * ab.maxDist };
    }
    let d = { x: charge.x - p.pos.x, z: charge.z - p.pos.z };
    let l = Math.hypot(d.x, d.z);
    if (l < 1e-3) { const f = this._dir(p, null); return { x: p.pos.x + f.x * (ab.minDist || 2), y: 0, z: p.pos.z + f.z * (ab.minDist || 2) }; }
    d = { x: d.x / l, z: d.z / l };
    l = clamp(l, ab.minDist || 1, ab.maxDist);
    return { x: p.pos.x + d.x * l, y: 0, z: p.pos.z + d.z * l };
  }

  _pointInWall(pos, w, pad) {
    const dx = pos.x - w.pos.x, dz = pos.z - w.pos.z;
    const along = dx * w.dir.x + dz * w.dir.z;
    const perp = -dx * w.dir.z + dz * w.dir.x;
    return Math.abs(along) <= w.len / 2 + pad && Math.abs(perp) <= w.thick / 2 + pad;
  }

  _dash(p, ab) {
    const d = this._dir(p, null);
    p.dashUntil = performance.now() / 1000 + ab.dur;
    p.dashVec = { x: d.x * ab.dashSpeed, z: d.z * ab.dashSpeed };
    this.broadcast({ t: 'ev', k: 'dash', id: p.id, dir: d });
    return true;
  }

  _shield(p, ab) {
    const affected = [];
    for (const q of this.players.values()) {
      if (!q.alive || q.team !== p.team) continue;
      if (dist2(q.pos, p.pos) > (ab.radius + 0.8) ** 2) continue;
      this.shields.set(q.id, { ownerId: p.id, team: p.team, pos: q.pos, hp: ab.hp, dur: ab.dur, radius: 1.4, tickAcc: 0, personal: true });
      affected.push(q.id);
      this._pushHp(q, true);
    }
    if (!affected.length) {
      this.shields.set(p.id, { ownerId: p.id, team: p.team, pos: p.pos, hp: ab.hp, dur: ab.dur, radius: 1.4, tickAcc: 0, personal: true });
      affected.push(p.id);
      this._pushHp(p, true);
    }
    this.broadcast({ t: 'ev', k: 'shield', id: p.id, r: ab.radius, targets: affected });
    return true;
  }

  _aura(p, ab) {
    const z = { id: this._zoneSeq++, owner: p.id, team: p.team, kind: 'aura', pos: null, r: ab.radius, dur: ab.dur, speedMul: ab.speedMul, tickAcc: 0 };
    this.zones.set(z.id, z);
    this.broadcast({ t: 'ev', k: 'aura', id: p.id, r: ab.radius, dur: ab.dur });
    return true;
  }

  _invis(p, ab) {
    p.invisibleUntil = performance.now() / 1000 + ab.dur;
    p.speedBonus = ab.speedBonus;
    this.broadcast({ t: 'ev', k: 'invis', id: p.id, on: true, dur: ab.dur });
    return true;
  }

  _tp(p, ab, charge) {
    const target = this._clampTarget(p, charge, ab);
    if (!this._clearOfObstacles(target, ab)) return false;
    this.broadcast({ t: 'ev', k: 'tp', id: p.id, from: { ...p.pos }, to: target });
    p.pos = { ...target };
    return true;
  }

  /* ---------------- daño / curación ---------------- */

  _applyHit(attacker, victim, dmg, knock, slow, slowDur) {
    if (!victim.alive || victim.id === attacker.id) return;
    const sh = this.shields.get(victim.id);
    let absorbed = 0;
    if (sh && dist2(sh.pos, victim.pos) <= (sh.radius + 1) ** 2) {
      absorbed = Math.min(sh.hp, dmg);
      sh.hp -= absorbed;
      dmg -= absorbed;
      if (sh.hp <= 0) {
        this.shields.delete(victim.id);
        this.broadcast({ t: 'ev', k: 'shield-break', id: victim.id });
        this._pushHp(victim, true);
      } else {
        this._pushHp(victim, true);
      }
    }
    victim.hp -= dmg;
    victim.dmgTaken += dmg;
    attacker.dmgDealt += dmg + absorbed;
    if (slow > 0) { victim.slowUntil = performance.now() / 1000 + slowDur; victim.slowFactor = Math.max(victim.slowFactor, slow); }
    if (knock > 0) {
      const d = this._dir(attacker, null);
      victim.vel.x += d.x * knock; victim.vel.z += d.z * knock;
    }
    if (victim.invisibleUntil > performance.now() / 1000) {
      victim.invisibleUntil = 0;
      victim.speedBonus = 0;
      this.broadcast({ t: 'ev', k: 'invis', id: victim.id, on: false });
    }
    this.broadcast({ t: 'ev', k: 'hit', pos: { ...victim.pos, y: 1.2 }, color: CHARACTERS[attacker.skin].basic.color, kind: 'player' });
    if (victim.hp <= 0) {
      victim.alive = false;
      victim.hp = 0;
      victim.deadAt = performance.now() / 1000;
      victim.deaths++;
      attacker.kills++;
      this.score[attacker.team]++;
      if (victim.invisibleUntil > performance.now() / 1000) {
        victim.invisibleUntil = 0;
        victim.speedBonus = 0;
        this.broadcast({ t: 'ev', k: 'invis', id: victim.id, on: false });
      }
      if (this.shields.has(victim.id)) {
        this.shields.delete(victim.id);
        this.broadcast({ t: 'ev', k: 'shield-break', id: victim.id });
      }
      this.broadcast({ t: 'die', victim: victim.id, killer: attacker.id, team: victim.team });
      this._syncState();
    }
    this._pushHp(victim);
  }

  _heal(target, amt) {
    if (!target.alive) return;
    const before = target.hp;
    target.hp = Math.min(target.maxHp, target.hp + amt);
    const gain = target.hp - before;
    if (gain <= 0) return;
    target.healDone += gain;
    this._pushHp(target);
  }

  _rayHit(shooter, origin, dir, range, radius) {
    let best = null;
    const consider = (t, payload) => {
      if (t < 0 || t > range) return;
      if (!best || t < best.t) best = { t, ...payload };
    };
    for (const p of this.players.values()) {
      if (!p.alive || p.team === shooter.team) continue;
      if (p.invisibleUntil > performance.now() / 1000) continue;
      const dx = p.pos.x - origin.x, dz = p.pos.z - origin.z;
      const along = dx * dir.x + dz * dir.z;
      if (along < 0) continue;
      const perp = Math.abs(-dx * dir.z + dz * dir.x);
      if (perp <= radius + 0.45) consider(along, { player: p, point: { x: origin.x + dir.x * along, y: 1.3, z: origin.z + dir.z * along } });
    }
    for (const o of OBSTACLES.all) {
      const dx = o.x - origin.x, dz = o.z - origin.z;
      const along = dx * dir.x + dz * dir.z;
      if (along < 0) continue;
      const perp = Math.abs(-dx * dir.z + dz * dir.x);
      const wallR = o.r - 0.4;
      if (perp <= wallR + radius) {
        const back = Math.sqrt(Math.max(0, (wallR + radius) ** 2 - perp ** 2));
        consider(along - back, { point: { x: origin.x + dir.x * (along - back), y: 1.3, z: origin.z + dir.z * (along - back) } });
      }
    }
    for (const w of this.zones.values()) {
      if (w.kind !== 'wall' || w.team === shooter.team) continue;
      const t = this._rayWall(origin, dir, w);
      if (t !== null) consider(t, { point: { x: origin.x + dir.x * t, y: 1.3, z: origin.z + dir.z * t }, wall: w.id });
    }
    return best;
  }

  _rayWall(origin, dir, w) {
    const n = { x: -w.dir.z, z: w.dir.x };
    const d0 = (origin.x - w.pos.x) * n.x + (origin.z - w.pos.z) * n.z;
    const d1 = (origin.x + dir.x * w.thick / 2 - w.pos.x) * n.x + (origin.z + dir.z * w.thick / 2 - w.pos.z) * n.z;
    const dn = d1 - d0;
    if (Math.abs(dn) < 1e-6) return null;
    const t = (0 - d0) / dn;
    if (t < 0) return null;
    const along = (origin.x + dir.x * t - w.pos.x) * w.dir.x + (origin.z + dir.z * t - w.pos.z) * w.dir.z;
    if (Math.abs(along) > w.len / 2) return null;
    return t;
  }

  /* ---------------- tick ---------------- */

  tick(dt) {
    const now = performance.now() / 1000;

    for (const p of this.players.values()) {
      if (p.basicCd > 0) p.basicCd = Math.max(0, p.basicCd - dt);
      if (p.abCd > 0) p.abCd = Math.max(0, p.abCd - dt);
      if (p.slowUntil < now) p.slowFactor = 0;
      if (p.dashUntil < now) p.dashVec = { x: 0, z: 0 };
      if (p.invisibleUntil < now) p.speedBonus = 0;
      if (this.phase === 'playing' && !p.alive && now - p.deadAt >= MATCH.respawnDelay) this.respawn(p.id);
    }

    // proyectiles
    for (const pr of [...this.projectiles.values()]) {
      const step = pr.speed * dt;
      pr.traveled += step;
      if (pr.traveled >= pr.range) { this.projectiles.delete(pr.id); continue; }
      const nx = pr.pos.x + pr.dir.x * step;
      const nz = pr.pos.z + pr.dir.z * step;
      // arena
      if (Math.hypot(nx, nz) > ARENA.radius) {
        this.broadcast({ t: 'ev', k: 'hit', pos: { x: nx, y: 1.2, z: nz }, color: pr.color, kind: 'wall' });
        this.projectiles.delete(pr.id);
        continue;
      }
      // obstacles
      let blocked = false;
      for (const o of OBSTACLES.all) {
        if ((nx - o.x) ** 2 + (nz - o.z) ** 2 < (o.r + pr.radius * 0.4) ** 2) {
          this.broadcast({ t: 'ev', k: 'hit', pos: { x: nx, y: 1.2, z: nz }, color: pr.color, kind: 'wall' });
          blocked = true;
          break;
        }
      }
      if (blocked) { this.projectiles.delete(pr.id); continue; }
      // walls enemigas del dueño
      for (const w of this.zones.values()) {
        if (w.kind !== 'wall' || w.team === pr.team) continue;
        if (this._pointInWall({ x: nx, z: nz }, w, pr.radius)) {
          this.broadcast({ t: 'ev', k: 'hit', pos: { x: nx, y: 1.2, z: nz }, color: pr.color, kind: 'wall' });
          blocked = true;
          break;
        }
      }
      if (blocked) { this.projectiles.delete(pr.id); continue; }
      pr.pos = { x: nx, y: pr.pos.y, z: nz };
      // players
      const owner = this.players.get(pr.owner);
      if (!owner) { this.projectiles.delete(pr.id); continue; }
      let hitPlayer = null;
      for (const q of this.players.values()) {
        if (!q.alive || q.team === pr.team || q.id === pr.owner) continue;
        if ((q.pos.x - nx) ** 2 + (q.pos.z - nz) ** 2 < (0.5 + pr.radius) ** 2) { hitPlayer = q; break; }
      }
      if (hitPlayer) {
        const b = CHARACTERS[pr.skin].basic;
        this._applyHit(owner, hitPlayer, pr.dmg, 0, b.slow || 0, b.slowDur || 0);
        this.projectiles.delete(pr.id);
      }
    }

    // zonas
    for (const z of [...this.zones.values()]) {
      z.dur -= dt;
      if (z.dur <= 0) { this.zones.delete(z.id); continue; }
      z.tickAcc += dt;
      if (z.kind === 'heal' && z.tickAcc >= 0.5) {
        z.tickAcc = 0;
        const owner = this.players.get(z.owner);
        if (owner) for (const p of this.players.values()) {
          if (p.alive && p.team === z.team && dist2(p.pos, z.pos) <= z.r * z.r) this._heal(p, MATCH.healPerSec * 0.5);
        }
        this.broadcast({ t: 'ev', k: 'heal-tick', pos: z.pos });
      }
      if (z.kind === 'aura' && this.players.has(z.owner)) {
        const o = this.players.get(z.owner);
        z.pos = { x: o.pos.x, y: 0, z: o.pos.z };
      }
      if ((z.kind === 'smoke' || z.kind === 'foam') && z.tickAcc >= 0.5) z.tickAcc = 0;
    }

    // slow de espuma (enemies only)
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      let factor = p.slowFactor;
      for (const z of this.zones.values()) {
        if (z.kind !== 'foam' || z.team === p.team) continue;
        if (dist2(p.pos, z.pos) <= z.r * z.r) factor = Math.min(SLOW.max, Math.max(factor, z.slow));
      }
      p.slowFactor = factor;
    }

    // escudos
    for (const [oid, sh] of [...this.shields.entries()]) {
      const o = this.players.get(oid);
      if (!o || !o.alive) {
        this.shields.delete(oid);
        this.broadcast({ t: 'ev', k: 'shield-break', id: oid });
        if (o) this._pushHp(o, true);
        continue;
      }
      sh.dur -= dt;
      if (sh.dur <= 0 || sh.hp <= 0) {
        this.shields.delete(oid);
        this.broadcast({ t: 'ev', k: 'shield-break', id: oid });
        this._pushHp(o, true);
        continue;
      }
      sh.pos = { x: o.pos.x, y: 0, z: o.pos.z };
    }

    // velocidad bonus de aura (para push de hp)
    for (const p of this.players.values()) {
      let bonus = p.speedBonus;
      for (const z of this.zones.values()) {
        if (z.kind !== 'aura' || z.team !== p.team || !z.pos) continue;
        if (dist2(p.pos, z.pos) <= z.r * z.r) bonus = Math.max(bonus, z.speedMul - 1);
      }
      const prev = p.auraBonus || 0;
      p.auraBonus = bonus;
      if (Math.abs(prev - bonus) > 0.001) this._pushHp(p, true);
    }

    // sync slowFactor changes to clients (foam/hit slow)
    for (const p of this.players.values()) {
      const last = this._last.hp && this._last.hp[p.id];
      const sl = +(+p.slowFactor || 0).toFixed(2);
      if (!last || last.sl !== sl) this._pushHp(p);
    }

    // el servidor no mueve jugadores (movimiento authoritative en cliente);
    // el dash/empujones los aplica el cliente y el servidor los valida por posición

    // reloj
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) this.startMatch();
    } else if (this.phase === 'playing') {
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) this._endMatch();
      if (this.players.size >= this.size * 2 && this.lobbyFilledAt && now - this.lobbyFilledAt > MATCH.lobbyWait) {
        // arrancada automática pospuesta (por seguridad, el host inicia)
      }
    }

    // sincronizaciones periódicas
    if (this.phase === 'countdown' || this.phase === 'playing') {
      const sync = { A: [], B: [] };
      for (const t of ['A', 'B']) for (const pid of this.seats[t]) {
        const p = this.players.get(pid);
        if (p) sync[t].push({ id: p.id, alive: p.alive, hp: Math.round(p.hp), maxHp: p.maxHp, kills: p.kills, deaths: p.deaths, abCd: +p.abCd.toFixed(1) });
      }
      this.broadcast({ t: 'state', phase: this.phase, timeLeft: Math.ceil(this.timeLeft), countdown: Math.ceil(this.countdown), score: { ...this.score }, teams: sync, size: this.size, pendingSize: this.pendingSize, hostId: this.hostId });
    }
  }

  _shieldOf(p) {
    const sh = this.shields.get(p.id);
    return sh || null;
  }

  _pushHp(p, force = false) {
    if (!p) return;
    const payload = {
      h: Math.round(p.hp),
      s: Math.round(this._shieldOf(p)?.hp || 0),
      sl: +(+p.slowFactor || 0).toFixed(2),
      ab: +(+p.auraBonus || 0).toFixed(2),
      inv: (p.invisibleUntil || 0) > performance.now() / 1000 ? 1 : 0,
    };
    const last = this._last.hp && this._last.hp[p.id];
    if (!force && last && last.h === payload.h && last.s === payload.s && last.sl === payload.sl && last.ab === payload.ab && last.inv === payload.inv) return;
    this._last.hp = { ...(this._last.hp || {}) };
    this._last.hp[p.id] = payload;
    this.broadcast({ t: 'hp', players: { [p.id]: payload } });
  }

  _spawnPos(p) {
    const arr = SPAWNS[p.team];
    const i = p.seat % arr.length;
    const s = arr[i];
    return { x: s.x + (p.seat >= arr.length ? 2 : 0), y: 0, z: s.z + (p.seat >= arr.length ? 2 : 0) };
  }

  _roster() {
    return [...this.players.values()].map((p) => ({
      id: p.id, name: p.name, skin: p.skin, team: p.team, seat: p.seat,
      alive: p.alive, hp: Math.round(p.hp), maxHp: p.maxHp,
      kills: p.kills, deaths: p.deaths, abCd: +p.abCd.toFixed(1),
    }));
  }

  _activeEffects() {
    const zones = [];
    for (const z of this.zones.values()) {
      const base = { kind: z.kind, id: z.id, team: z.team, owner: z.owner, r: z.r, dur: +(+z.dur).toFixed(2) };
      if (z.kind === 'wall') zones.push({ ...base, pos: z.pos, dir: z.dir, len: z.len });
      else if (z.kind === 'aura') { const o = this.players.get(z.owner); if (o) zones.push({ ...base, pos: { x: o.pos.x, y: 0, z: o.pos.z } }); }
      else zones.push({ ...base, pos: z.pos });
    }
    const shields = [...this.shields.entries()].map(([id, sh]) => ({ id, hp: Math.round(sh.hp), dur: +(+sh.dur).toFixed(2) }));
    const invis = [...this.players.values()].filter((p) => (p.invisibleUntil || 0) > performance.now() / 1000).map((p) => ({ id: p.id, dur: +Math.max(0, p.invisibleUntil - performance.now() / 1000).toFixed(2) }));
    return { zones, shields, invis };
  }

  _syncState() {
    this.broadcast({
      t: 'state',
      phase: this.phase,
      size: this.size,
      pendingSize: this.pendingSize,
      hostId: this.hostId,
      countdown: Math.ceil(this.countdown),
      timeLeft: Math.ceil(this.timeLeft),
      score: { ...this.score },
      teams: {
        A: this.seats.A.map((pid) => this._rosterOf(pid)),
        B: this.seats.B.map((pid) => this._rosterOf(pid)),
      },
      fx: this._activeEffects(),
    });
  }

  _rosterOf(pid) {
    const p = this.players.get(pid);
    if (!p) return null;
    return { id: p.id, name: p.name, skin: p.skin, seat: p.seat, alive: p.alive, hp: Math.round(p.hp), maxHp: p.maxHp, kills: p.kills, deaths: p.deaths, spawn: this._spawnPos(p) };
  }
}
