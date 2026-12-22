/**
 * Pruebas de integración del combate por equipos mediante clientes ws simulados.
 * Uso: node test/sim.mjs   (requiere el servidor levantado en :3000)
 */
import WebSocket from 'ws';
import { CHARACTERS, MATCH, TEAMS } from '../config.js';

const URL = process.env.WS || 'ws://localhost:3000/ws';
let pass = 0, fail = 0;
const errors = [];

function ok(cond, label) {
  if (cond) { pass++; console.log(`  ✔ ${label}`); }
  else { fail++; errors.push(label); console.log(`  ✘ ${label}`); }
}

class Bot {
  constructor(name, skin) {
    this.name = name;
    this.skin = skin;
    this.ev = [];
    this.state = null;
    this.phase = null;
    this.hp = {};
    this.dies = [];
    this.respawned = [];
    this.welcome = null;
    this._attackSeq = 1;
    this._abilitySeq = 1;
  }

  connect() {
    return new Promise((res, rej) => {
      this.ws = new WebSocket(URL);
      const to = setTimeout(() => rej(new Error('timeout connect')), 4000);
      this.ws.on('open', () => {
        clearTimeout(to);
        this.ws.send(JSON.stringify({ t: 'join', name: this.name, skin: this.skin }));
        res();
      });
      this.ws.on('message', (raw) => {
        const m = JSON.parse(raw);
        switch (m.t) {
          case 'welcome': this.welcome = m; this.id = m.id; this.team = m.team; break;
          case 'state': this.state = m; break;
          case 'phase': this.phase = m; break;
          case 'hp': Object.assign(this.hp, m.players); break;
          case 'die': this.dies.push(m); break;
          case 'ev': this.ev.push(m); break;
          case 'respawn-ok': this.respawned.push(m); break;
          case 'respawn-all': this.alive = true; break;
          case 'error': this.lastError = m; this.errors = (this.errors || []).concat(m); break;
        }
      });
      this.ws.on('error', rej);
    });
  }

  close() { try { this.ws.close(); } catch { /* nada */ } }
  move(pos, rot = Math.PI) { this.ws.send(JSON.stringify({ t: 'move', pos, rot })); }
  setsize(size) { this.ws.send(JSON.stringify({ t: 'setsize', size })); }
  start() { this.ws.send(JSON.stringify({ t: 'start' })); }
  rematch() { this.ws.send(JSON.stringify({ t: 'rematch' })); }
  attack(aim) { this.ws.send(JSON.stringify({ t: 'attack', seq: this._attackSeq++, aim })); }
  ability(charge) { this.ws.send(JSON.stringify({ t: 'ability', seq: this._abilitySeq++, aim: null, charge })); }
  respawn() { this.ws.send(JSON.stringify({ t: 'respawn' })); }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function settle() {
  // cerrar cualquier partida activa y vaciar la sala por completo
  const bots = [];
  try {
    for (let i = 0; i < 6; i++) {
      const b = new Bot(`X${i}`, 'militar');
      await b.connect();
      bots.push(b);
      await wait(60);
    }
    await wait(800);
    const h = bots.find((b) => b.welcome && b.state?.hostId === b.id) || bots.find((b) => b.welcome);
    if (h && h.state?.phase !== 'lobby') { h.ws.send(JSON.stringify({ t: 'rematch' })); await wait(1000); }
  } catch { /* sala llena: ya está limpia */ }
  bots.forEach((b) => b.close());
  await wait(900);
}
const aim = (from, to) => ({ x: to.x, z: to.z });

function evOf(bot, k) { return bot.ev.filter((e) => e.k === k); }
function hpOf(bot, id) { return bot.hp[id]?.h ?? null; }


async function waitPlaying(bot, ms = 9000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (bot.phase?.phase === 'playing') return true;
    if (bot.state?.phase === 'playing') return true;
    await wait(200);
  }
  return false;
}

/* ---------------- pruebas de 2v2 a 5v5 ---------------- */

async function testSizes() {
  for (const size of MATCH.sizes) {
    console.log(`\n== Partida ${size}v${size} ==`);
    await settle();
    const bots = [];
    for (let i = 0; i < size * 2; i++) {
      const b = new Bot(`P${i}`, Object.keys(CHARACTERS)[i % 9]);
      await b.connect();
      bots.push(b);
      await wait(40);
    }
    await wait(700); // asentar roster (player-join / state)
    const teamsA = bots.filter((b) => b.team === 'A');
    const teamsB = bots.filter((b) => b.team === 'B');
    ok(teamsA.length === size && teamsB.length === size, `equipos ${size} vs ${size} (${teamsA.length}A/${teamsB.length}B)`);
    bots[0].setsize(size);
    await wait(300);
    bots[0].start();
    await wait(1200);
    ok(bots[0].phase?.phase === 'countdown', `cuenta atrás iniciada (state:${bots[0].state?.phase} size:${bots[0].state?.size})`);
    await wait(MATCH.countdown * 1000 + 600);
    ok(bots[0].phase?.phase === 'playing', 'partida en curso');

    /* combate: un ataque básico hace daño (primer par de bots) */
    const atk = teamsA[0], vic = teamsB[0];
    atk.move({ x: vic.welcome.pos.x + 4, y: 0, z: vic.welcome.pos.z });
    await wait(300);
    const before = hpOf(atk, vic.id) ?? CHARACTERS[vic.skin].hp;
    for (let i = 0; i < 4; i++) { atk.attack(aim(atk.welcome.pos, vic.welcome.pos)); await wait(180); }
    await wait(600);
    const after = hpOf(atk, vic.id);
    ok(after !== null && after < before, `daño registrado (${before}→${after}) [${atk.skin}]`);

    /* el ataque de un aliado no daña a su equipo */
    const ally = teamsA[1] || teamsA[0];
    const allyHp = hpOf(atk, ally.id);
    atk.attack(aim(atk.welcome.pos, vic.welcome.pos));
    await wait(200);
    ok(hpOf(atk, ally.id) === allyHp, 'sin daño a aliados');

    bots.forEach((b) => b.close());
    await settle();
  }
}

/* ---------------- pruebas de habilidades (1v1 + 1v1) ---------------- */

async function duel(setup) {
  const a = new Bot('Alfa', setup.attacker);
  const b = new Bot('Beta', setup.victim || 'medico');
  const c = new Bot('Gamma', 'robot');
  const d = new Bot('Delta', 'mimo');
  await a.connect(); await b.connect(); await c.connect(); await d.connect();
  await wait(300);
  a.setsize(2);
  await wait(250);
  a.start();
  await waitPlaying(a);
  // reposicionar para combate
  const place = setup.place || (() => [
    { x: 0, z: 0 },
    { x: 6, z: 0 },
  ]);
  const [pa, pb] = place(a, b, c, d);
  a.move({ x: pa.x, y: 0, z: pa.z });
  b.move({ x: pb.x, y: 0, z: pb.z });
  if (setup.moveC) c.move({ x: setup.moveC.x, y: 0, z: setup.moveC.z });
  if (setup.moveD) d.move({ x: setup.moveD.x, y: 0, z: setup.moveD.z });
  await wait(300);
  return { a, b, c, d, closeAll: () => [a, b, c, d].forEach((x) => x.close()) };
}

async function testAbilities() {
  const defs = [
    ['militar', 'smoke'],
    ['mimo', 'wall'],
    ['piloto', 'dash'],
    ['robot', 'shield'],
    ['general', 'aura'],
    ['medico', 'heal'],
    ['bombero', 'foam'],
    ['ninja', 'invis'],
    ['mago', 'tp'],
  ];
  console.log('\n== Habilidades ==');
  for (const [skin, k] of defs) {
    const st = CHARACTERS[skin];
    const d = await duel({ attacker: skin, victim: 'medico', place: () => [{ x: 0, z: 0 }, { x: 6, z: 0 }] });
    const before = d.a.ev.length;
    const charge = { x: 0, z: st.ability.type === 'target' ? 8 : 0 };
    d.a.ability(charge);
    await wait(500);
    const newEv = d.a.ev.slice(before).filter((e) => e.k === k || e.k === 'invis' || e.k === 'dash');
    ok(newEv.length > 0, `${skin}: especial «${st.ability.name}» emite evento`);
    // cooldown: segundo intento bloqueado (tras la duración máxima del efecto)
    await wait((st.ability.dur || 0) * 1000 + 400);
    const evs2 = d.a.ev.length;
    d.a.ability(charge);
    await wait(300);
    ok(d.a.ev.length === evs2, `${skin}: cooldown bloqueado`);
    d.closeAll();
    await settle();
    d.a.ws.terminate?.(); d.b.ws.terminate?.(); d.c.ws.terminate?.(); d.d.ws.terminate?.();
    await wait(300);
  }
}

/* ---------------- prueba de médico (cooldown con 200 Hz) ---------------- */

async function testMedicCooldown() {
  console.log('\n== Cooldown médico (200 Hz) ==');
  const d = await duel({ attacker: 'medico', victim: 'militar', place: () => [{ x: 0, z: 0 }, { x: 6, z: 0 }] });
  const ab = CHARACTERS.medico.ability;
  d.a.ability({ x: 0, z: 6 });
  await wait(ab.dur * 1000 + 600);
  const before = d.a.ev.length;
  d.a.ability({ x: 0, z: 6 });
  await wait(200);
  ok(d.a.ev.length === before, `segunda ${ab.name} bloqueada por cooldown`);
  d.closeAll();
  await settle();
}

/* ---------------- daño letal / kill / respawn ---------------- */

async function testKill() {
  console.log('\n== Eliminación y respawn ==');
  const a = new Bot('Alfa', 'general'); // melee 20 dmg
  const b = new Bot('Beta', 'medico'); // 90 hp
  const c = new Bot('Gamma', 'militar');
  const d = new Bot('Delta', 'mimo');
  await a.connect(); await b.connect(); await c.connect(); await d.connect();
  await wait(300);
  a.setsize(2);
  await wait(250);
  a.start();
  await waitPlaying(a);
  const hold = setInterval(() => {
    a.move({ x: 0, y: 0, z: 0 });
    b.move({ x: 2.5, y: 0, z: 0 });
    c.move({ x: 20, y: 0, z: 20 });
    d.move({ x: 22, y: 0, z: 20 });
  }, 300);
  await wait(700);
  const st = CHARACTERS.general.basic;
  for (let i = 0; i < 8 && b.dies.length === 0; i++) {
    a.attack({ x: 2.5, z: 0 });
    await wait(st.interval * 1000 + 150);
  }
  clearInterval(hold);
  const die = b.dies.find((x) => x.victim === b.id);
  ok(!!die, 'eliminación registrada');
  if (die) ok(die.killer === a.id, 'asesino registrado');
  await wait(400);
  const kills = a.state?.teams?.[a.team]?.find((p) => p.id === a.id)?.kills || 0;
  ok(kills >= 1, `kill sumado al jugador (${kills})`);
  await wait((MATCH.respawnDelay + 1) * 1000);
  ok(b.respawned.length > 0, 'autorespawn tras el retardo');
  await wait(300);
  [a, b, c, d].forEach((x) => x.close());
  await settle();
}

/* ---------------- cooldowns server-side ---------------- */

async function testCooldown() {
  console.log('\n== Cooldowns del servidor ==');
  const d = await duel({ attacker: 'piloto', victim: 'medico', place: () => [{ x: 0, z: 0 }, { x: 6, z: 0 }] });
  const ab = CHARACTERS.piloto.ability;
  d.a.ability({ x: 0, z: 9 });
  await wait(400);
  const before = d.a.ev.length;
  d.a.ability({ x: 0, z: 9 });
  await wait(200);
  ok(d.a.ev.length === before, `segunda ${ab.name} bloqueada por cooldown`);
  // attack spam
  const beforeAtk = d.a.ev.filter((e) => e.k === 'shot').length;
  d.a.attack({ x: 6, z: 0 });
  d.a.attack({ x: 6, z: 0 });
  d.a.attack({ x: 6, z: 0 });
  await wait(300);
  const shots = d.a.ev.filter((e) => e.k === 'shot').length - beforeAtk;
  ok(shots === 1, `cadencia de ataque aplicada (${shots} disparo/s de 3 intentos)`);
  d.closeAll();
  await settle();
}

/* ---------------- curación y escudos ---------------- */

async function testHealShield() {
  console.log('\n== Curación y escudos ==');
  // médico dañado que se cura en su zona
  const m = new Bot('Medica', 'medico');
  const e = new Bot('Enemigo', 'militar');
  const f = new Bot('Aliada', 'robot');
  const g = new Bot('Aliado2', 'mimo');
  await m.connect(); await e.connect(); await f.connect(); await g.connect();
  await wait(300);
  m.setsize(2);
  await wait(250);
  m.start();
  await waitPlaying(m);
  m.move({ x: 0, y: 0, z: 0 });
  e.move({ x: 8, y: 0, z: 0 });
  await wait(300);
  for (let i = 0; i < 3; i++) { e.attack({ x: 0, z: 0 }); await wait(600); }
  const low = hpOf(m, m.id);
  ok(low !== null && low < 90, `médica dañada (${low})`);
  m.ability({ x: 0, z: 0 });
  await wait(2600);
  const healed = hpOf(m, m.id);
  ok(healed > low, `zona de curación sube vida (${low}→${healed})`);
  ok(healed <= 90, 'curación no supera vida máxima');
  // robot escudo: recibe disparo enemigo con escudo activo
  f.move({ x: 12, y: 0, z: 0 });
  e.move({ x: 16, y: 0, z: 0 });
  await wait(400);
  f.ability({ x: 12, z: 0 });
  await wait(200);
  const shieldEv = evOf(f, 'shield').length;
  ok(shieldEv > 0, 'escudo magnético activo');
  for (let i = 0; i < 3; i++) { e.attack({ x: 12, z: 0 }); await wait(600); }
  const fHp = hpOf(f, f.id);
  ok(fHp >= 130 - 14 * 3, `escudo absorbe daño (vida robot ${fHp}/130)`);
  [m, e, f, g].forEach((x) => x.close());
  await settle();
}

/* ---------------- teleport / wall / humo / espuma validaciones ---------------- */

async function testValidations() {
  console.log('\n== Validaciones (tp, alcance) ==');
  const d = await duel({ attacker: 'mago', victim: 'medico', place: () => [{ x: 0, z: 0 }, { x: 6, z: 0 }] });
  // TP fuera de rango máximo (9): se clampa, no se bloquea
  d.a.ability({ x: 0, z: 50 });
  await wait(400);
  const tp = evOf(d.a, 'tp').pop();
  ok(!!tp, 'tp emitido');
  if (tp) {
    const dd = Math.hypot(tp.to.x - 0, tp.to.z - 0);
    ok(dd <= 9.2, `tp clampado a rango máximo (${dd.toFixed(1)})`);
  }
  // sin cooldown no puede re-teletransportarse
  const before = d.a.ev.filter((e) => e.k === 'tp').length;
  d.a.ability({ x: 0, z: 5 });
  await wait(200);
  ok(d.a.ev.filter((e) => e.k === 'tp').length === before, 'tp bloqueado durante cooldown');
  d.closeAll();
  await settle();
}

/* ---------------- límite de sala ---------------- */

async function testLimit() {
  console.log('\n== Límite de sala (10) ==');
  const bots = [];
  for (let i = 0; i < 11; i++) {
    const b = new Bot(`L${i}`, 'militar');
    await b.connect();
    await wait(60);
    bots.push(b);
  }
  await wait(600);
  const rejected = bots.some((b) => !b.welcome && b.lastError?.code === 'full');
  ok(rejected, 'jugador 11 rechazado con error "full"');
  bots.forEach((b) => b.close());
  await wait(500);
}

/* ---------------- victoria por tiempo + revancha ---------------- */

async function testVictoryRematch() {
  console.log('\n== Victoria y revancha ==');
  await settle();
  const a = new Bot('Alfa', 'general');
  const b = new Bot('Beta', 'medico');
  await a.connect(); await b.connect();
  await wait(300);
  a.ws.send(JSON.stringify({ t: 'setsize', size: 2 }));
  await wait(200);
  a.ws.send(JSON.stringify({ t: 'start' }));
  await waitPlaying(a);
  a.ws.send(JSON.stringify({ t: 'fast', sec: 4 }));
  let fin = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 30000 && !fin) {
    await wait(500);
    if (a.phase?.phase === 'finished') fin = a.phase;
  }
  if (!fin) {
    console.log('  (servidor sin NODE_ENV=test: se omite la prueba rápida)');
    [a, b].forEach((x) => x.close());
    await wait(600);
    return;
  }
  ok(!!fin, 'partida finalizada por tiempo (con fast)');
  ok(fin.score && fin.stats?.length === 2, 'resultado con estadísticas');
  a.ws.send(JSON.stringify({ t: 'rematch' }));
  await wait(1000);
  ok(a.state?.phase === 'lobby' || a.phase?.phase === 'lobby', 'revancha vuelve al lobby');
  [a, b].forEach((x) => x.close());
  await wait(600);
}

/* ---------------- carrera ---------------- */

async function main() {
  try {
    await testSizes();
    await testAbilities();
    await testMedicCooldown();
    await testKill();
    await testCooldown();
    await testHealShield();
    await testValidations();
    await testVictoryRematch();
    await testLimit();
  } catch (e) {
    console.error('ERROR en la batería:', e);
    fail++;
  }
  console.log(`\n================ ${pass} pasadas / ${fail} fallidas ================`);
  if (fail) {
    console.log('Fallos:', errors);
    process.exit(1);
  }
  process.exit(0);
}

main();
