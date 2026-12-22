/**
 * Configuración central del combate por equipos.
 * Importada tanto por el cliente como por el servidor (Node ≥ 18).
 * Todos los valores de balance se ajustan aquí.
 */

export const MATCH = {
  sizes: [2, 3, 4, 5], // 2v2 … 5v5
  maxPlayers: 10,
  duration: 180, // segundos de partida
  countdown: 3, // cuenta atrás de inicio
  lobbyWait: 20, // inicio automático si la sala está llena tras este tiempo
  respawnDelay: 5, // segundos hasta reaparecer
  tick: 50, // ms entre ticks de simulación del servidor
  healPerSec: 8, // curación por segundo de la zona del médico (tope: vida máx)
};

export const TEAMS = {
  A: { name: 'AZUL', color: '#3aa0ff' },
  B: { name: 'ROJO', color: '#ff5a4d' },
};

// Posiciones de aparición por equipo (dos bases enfrentadas).
export const SPAWNS = {
  A: [
    { x: -25, z: -4 },
    { x: -28, z: 2 },
    { x: -22, z: 6 },
    { x: -29, z: -8 },
    { x: -24, z: 11 },
  ],
  B: [
    { x: 25, z: 4 },
    { x: 28, z: -2 },
    { x: 22, z: -6 },
    { x: 29, z: 8 },
    { x: 24, z: -11 },
  ],
};

export const ARENA = { radius: 32.2 };

export const SLOW = {
  max: 0.5, // ralentización máxima acumulada
  tickMax: 0.4, // límite de aplicación por tick
  tick: 0.2, // cada cuánto se reevalúa el slow
};

export const CHARACTERS = {
  militar: {
    role: 'ATACANTE',
    hp: 100,
    speed: 5.4,
    basic: { kind: 'projectile', dmg: 14, interval: 0.5, speed: 26, range: 30, radius: 0.45, color: '#ffd75e', size: 0.16, sfx: 'shot' },
    ability: {
      id: 'smoke', name: 'GRANADA DE HUMO', cooldown: 18, type: 'target', maxDist: 14, minDist: 4, dur: 5, radius: 5,
      desc: 'Nube de humo que dificulta la visión enemiga.',
    },
  },
  mimo: {
    role: 'CONTROLADOR',
    hp: 100,
    speed: 5.4,
    basic: { kind: 'projectile', dmg: 12, interval: 0.8, speed: 19, range: 22, radius: 0.5, color: '#ff5a8a', size: 0.2, sfx: 'ball' },
    ability: {
      id: 'wall', name: 'PARED INVISIBLE', cooldown: 20, type: 'target', maxDist: 12, minDist: 3, dur: 6,
      wall: { len: 7, thick: 0.6, height: 2.8 },
      desc: 'Pared temporal: bloquea enemigos, aliados la atraviesan.',
    },
  },
  piloto: {
    role: 'MOVILIDAD',
    hp: 100,
    speed: 5.8,
    basic: { kind: 'projectile', dmg: 10, interval: 0.42, speed: 30, range: 24, radius: 0.4, color: '#bfe9ff', size: 0.14, sfx: 'air' },
    ability: {
      id: 'dash', name: 'TURBOPROPULSOR', cooldown: 14, type: 'instant', dur: 0.45, dashSpeed: 18,
      desc: 'Impulso rápido hacia delante para esquivar o flanquear.',
    },
  },
  robot: {
    role: 'DEFENSOR',
    hp: 130,
    speed: 5.2,
    basic: { kind: 'projectile', dmg: 15, interval: 0.72, speed: 23, range: 26, radius: 0.45, color: '#35e0ff', size: 0.18, sfx: 'electric' },
    ability: {
      id: 'shield', name: 'ESCUDO MAGNÉTICO', cooldown: 22, type: 'instant', dur: 8, hp: 60, radius: 5.5,
      desc: 'Escudo propio y de aliados cercanos (resistencia limitada).',
    },
  },
  general: {
    role: 'LÍDER',
    hp: 100,
    speed: 5.4,
    basic: { kind: 'melee', dmg: 20, interval: 1.1, range: 3, arc: 1.0, color: '#ffd75e', sfx: 'swing' },
    ability: {
      id: 'aura', name: '¡A LA CARGA!', cooldown: 24, type: 'instant', dur: 6, radius: 8, speedMul: 1.3,
      desc: 'Aura que acelera a los compañeros cercanos.',
    },
  },
  medico: {
    role: 'SANADOR',
    hp: 90,
    speed: 5.4,
    basic: { kind: 'projectile', dmg: 8, interval: 0.6, speed: 24, range: 26, radius: 0.45, color: '#39ff88', size: 0.16, sfx: 'med' },
    ability: {
      id: 'heal', name: 'ZONA DE CURACIÓN', cooldown: 25, type: 'target', maxDist: 12, minDist: 1.5, dur: 6, radius: 4,
      desc: 'Área que recupera vida de los compañeros.',
    },
  },
  bombero: {
    role: 'CONTROLADOR',
    hp: 100,
    speed: 5.4,
    basic: { kind: 'beam', dmg: 9, interval: 0.5, range: 16, radius: 1.1, slow: 0.2, slowDur: 1.2, color: '#6fc3ff', sfx: 'water' },
    ability: {
      id: 'foam', name: 'ESPUMA EXPANSIVA', cooldown: 20, type: 'target', maxDist: 12, minDist: 2, dur: 8, radius: 4.5, slow: 0.35,
      desc: 'Espuma que ralentiza a los enemigos que la pisan.',
    },
  },
  ninja: {
    role: 'ASESINO',
    hp: 100,
    speed: 5.6,
    basic: { kind: 'melee', dmg: 16, interval: 0.55, range: 2.6, arc: 1.2, color: '#e8f0f8', sfx: 'slash' },
    ability: {
      id: 'invis', name: 'DESAPARICIÓN', cooldown: 22, type: 'instant', dur: 3, speedBonus: 0.15, revealDmg: true,
      desc: 'Invisible 3 s con pequeño bonus de velocidad.',
    },
  },
  mago: {
    role: 'ESTRATEGA',
    hp: 100,
    speed: 5.4,
    basic: { kind: 'projectile', dmg: 13, interval: 0.6, speed: 20, range: 28, radius: 0.5, color: '#a86bff', size: 0.2, sfx: 'magic' },
    ability: {
      id: 'tp', name: 'TELETRANSPORTE', cooldown: 18, type: 'target', maxDist: 9, minDist: 2,
      desc: 'Reaparece cerca, sin atravesar muros ni obstáculos.',
    },
  },
};

export const SKIN_IDS = Object.keys(CHARACTERS);

// obstáculos del servidor (deben coincidir con el mundo de js/game.js)
export const OBSTACLES = {
  crates: [
    [8, 4], [-9, -6], [12, -10], [-5, 11], [3, -14],
    [-14, 3], [16, 8], [-11, -13], [6, 15], [-17, -3],
  ].map(([x, z]) => ({ x, z, r: 1.58 })),
  pillars: [[0, -20], [20, 0], [0, 20], [-20, 0]].map(([x, z]) => ({ x, z, r: 1.92 })),
};
OBSTACLES.all = [...OBSTACLES.crates, ...OBSTACLES.pillars];

export const PLAYER_RADIUS = 0.45;
