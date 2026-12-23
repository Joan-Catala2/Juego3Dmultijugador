import { SKINS, getSkin, DEFAULT_SKIN } from './chars.js';
import { SkinSelector } from './selector.js';
import { SkinHUD } from './hud.js';
import { Game } from './game.js';
import { Net } from './network.js';
import { BattleHUD } from './battle-hud.js';
import { CHARACTERS, TEAMS, MATCH } from '../config.js';
import { sfx } from './sfx.js';

window.__CHARACTERS__ = CHARACTERS;

const LS = { skin: 'pjv:skin', name: 'pjv:name' };
const load = (k, d) => localStorage.getItem(k) || d;
const $ = (id) => document.getElementById(id);

const screens = {
  loading: $('loading'),
  lobby: $('lobby'),
  selector: $('selector'),
  room: $('room'),
  game: $('game'),
};

/* ---------- estado ---------- */

const savedSkin = getSkin(load(LS.skin, DEFAULT_SKIN)).id;
let playerName = load(LS.name, '');
let pending = { skin: savedSkin, name: playerName };
let hud = null;
let battleHud = null;
let lastNotified = null;
let playerCount = 0;
let game = null;
let roomInfo = null;
let inRoom = false;

/* ---------- red ---------- */

const net = new Net();

/* ---------- helpers de UI ---------- */

function refreshCurrentSkin() {
  const s = getSkin(pending.skin);
  $('current-skin').style.background = s.color;
  $('current-skin-name').textContent = s.name;
  stripEls.forEach(({ el, skin }) => el.classList.toggle('active', skin.id === pending.skin));
  const idx = $('sel-index');
  if (idx) idx.textContent = `${selector.selected + 1} / ${SKINS.length}`;
  const st = CHARACTERS[pending.skin];
  const role = $('sel-role'); if (role) role.textContent = st ? st.role : '';
  const abn = $('sel-abname'); if (abn) abn.textContent = st ? `Habilidad (R): ${st.ability.name}` : '';
  const abd = $('sel-abdesc'); if (abd) abd.textContent = st ? st.ability.desc : '';
}

function updatePlayers() {
  $('net-players').textContent = playerCount + ' en línea';
}

function bumpPlayers(d) {
  playerCount = Math.max(0, playerCount + d);
  updatePlayers();
}

function updateNetStatus() {
  const st = net.status;
  $('net-dot').className = 'net-dot ' + (st === 'open' ? 'online' : st === 'connecting' ? 'connecting' : 'offline');
  $('net-state').textContent =
    st === 'open' ? 'Conectado' : st === 'connecting' ? 'Conectando…' : 'Sin conexión';
}

function notifySkin(id) {
  if (!net.id) return; // hasta el welcome la skin viaja en el join
  if (id === lastNotified) return;
  lastNotified = id;
  net.skin(id);
}

function refreshHudSkin() {
  if (hud) hud.setSkin(pending.skin);
  const badge = $('hud-count');
  if (badge && hud) badge.textContent = `Skin ${SKINS.findIndex((s) => s.id === hud.id) + 1}/${SKINS.length}`;
}

/* aplica un cambio de skin en todas partes (selector ya está sincronizado) */
function applySkin(id) {
  pending.skin = id;
  localStorage.setItem(LS.skin, id);
  refreshCurrentSkin();
  if (game && (game.state.phase !== 'playing' && game.state.phase !== 'countdown')) game.setLocalSkin(id);
  notifySkin(id);
}

/* ---------- selector 3D ---------- */

const selector = new SkinSelector(screens.selector, {
  initialSkin: savedSkin,
  onSkinChange: (id) => applySkin(id),
});

function selPrev() {
  selector.prev();
  refreshCurrentSkin();
}
function selNext() {
  selector.next();
  refreshCurrentSkin();
}

/* ---------- pantalla ---------- */

function showScreen(name) {
  if (name === 'room') {
    const r = net.lastState;
    const need = (r?.pendingSize || 2) * 2;
    $('room-count').textContent = `${(r?.players?.length || 0)}/${need}`;
    renderTeams(r);
    $('room-start').disabled = !(r?.hostId === net.id) || (r?.players?.length || 0) < 2;
  }
  for (const [k, el] of Object.entries(screens)) el.style.display = k === name ? '' : 'none';
  if (name === 'selector') {
    selector.setSize(window.innerWidth, window.innerHeight);
    selector.show();
    refreshCurrentSkin();
  } else {
    selector.hide();
  }
  if (name === 'game') {
    if (!game) game = new Game($('game-canvas'), net);
    game.resize();
    inRoom = false;
    if (game.state.phase !== 'playing' && game.state.phase !== 'countdown') {
      // en lobby: mostrar sala sobre la escena
      $('room').style.display = '';
      inRoom = true;
    }
  }
  if (name === 'lobby') refreshCurrentSkin();
  updateNetStatus();
}

/* ---------- eventos de red ---------- */

function renderTeams(r) {
  const myId = net.id;
  for (const t of ['A', 'B']) {
    const ul = $('team-' + t);
    ul.innerHTML = '';
    for (const p of r.teams[t] || []) {
      if (!p) continue;
      const skin = getSkin(p.skin);
      const li = document.createElement('li');
      li.innerHTML = `<span class="rt-swatch" style="background:${skin.color}"></span>
        <span class="rt-name">${p.name}${p.id === myId ? ' <b>(tú)</b>' : ''}</span>
        <span class="rt-skin">${skin.name}</span>
        ${r.hostId === myId && myId !== p.id && p.team && r.teams[t].length > r.teams[t === 'A' ? 'B' : 'A'].length ? `<button class="rt-kick" data-kick="${p.id}">↔</button>` : ''}`;
      ul.appendChild(li);
    }
    if (!r.teams[t]?.length) ul.innerHTML = '<li class="rt-empty">— sin jugadores —</li>';
  }
}

net.on('welcome', (msg) => {
  pending.skin = msg.skin;
  pending.name = msg.name;
  localStorage.setItem(LS.name, msg.name);
  $('lobby-name').value = msg.name;
  $('overlay-join').classList.add('hidden');
  playerCount = msg.players.length;
  updatePlayers();
  updateNetStatus();
  showScreen('game');
});
net.on('state', (s) => {
  roomInfo = s;
  net.lastState = s;
  if (screens.game.style.display === '' || screens.room.style.display === '') showScreen(screens.game.style.display === '' ? 'game' : 'room');
  if (s.phase === 'finished') $('room-start').disabled = true;
  if (s.phase === 'playing') $('room').style.display = 'none';
});
net.on('phase', (s) => {
  if (s.phase === 'playing') {
    $('room').style.display = 'none';
    $('overlay-join').classList.add('hidden');
    if (game) game.setPaused(false);
    if (!battleHud) battleHud = new BattleHUD(createBattleHudRoot(), game);
  }
  if (s.phase === 'lobby') {
    $('room').style.display = screens.game.style.display === '' ? '' : 'none';
    if (battleHud) { battleHud.dispose?.(); battleHud = null; }
    const r = net.lastState;
    if (r) renderTeams(r);
  }
  if (s.phase === 'countdown') $('room').style.display = 'none';
});
net.on('player-join', () => bumpPlayers(1));
net.on('player-leave', () => bumpPlayers(-1));
net.on('close', () => {
  lastNotified = null;
  playerCount = 0;
  updatePlayers();
  updateNetStatus();
});
net.on('open', () => updateNetStatus());

function createBattleHudRoot() {
  const d = document.createElement('div');
  d.id = 'battle-hud';
  $('game').appendChild(d);
  return d;
}

/* ---------- tira de pieles del lobby ---------- */

const strip = $('skin-strip');
const stripEls = SKINS.map((s) => {
  const b = document.createElement('button');
  b.className = 'strip-chip';
  b.title = s.name;
  b.innerHTML = `<i style="background:${s.color}"></i><span>${s.name}</span>`;
  b.addEventListener('click', () => {
    selector.selectById(s.id);
    applySkin(s.id);
  });
  strip.appendChild(b);
  return { el: b, skin: s };
});

/* ---------- HUD ---------- */

function ensureConnected() {
  if (net.status === 'off' || net.status === 'closed') {
    if (net.ws) net.disconnect();
    net.connect(playerName, pending.skin);
  }
}

function mountHud() {
  if (hud) hud.dispose();
  hud = new SkinHUD($('hud'), {
    skin: pending.skin,
    onChange: (id) => {
      selector.selectById(id);
      applySkin(id);
    },
    onOpenSelector: () => showScreen('selector'),
  });
  const origStep = hud.step.bind(hud);
  hud.step = (d) => {
    const before = hud.id;
    origStep(d);
    if (hud.id !== before) {
      selector.selectById(hud.id);
      applySkin(hud.id);
    }
  };
  refreshHudSkin();
}

/* ---------- lobby / partida ---------- */

function enterGame() {
  if (!playerName) {
    $('lobby-name').focus();
    $('lobby-form').classList.add('shake');
    setTimeout(() => $('lobby-form').classList.remove('shake'), 500);
    return;
  }
  sfx.unlock();
  showScreen('game');
  $('overlay-join').classList.remove('hidden');
  if (!game) {
    game = new Game($('game-canvas'), net);
    game.resize();
  }
  mountHud();
  ensureConnected();
}

$('btn-play').addEventListener('click', enterGame);
$('lobby-form').addEventListener('submit', (e) => {
  e.preventDefault();
  enterGame();
});

$('lobby-name').addEventListener('input', (e) => {
  playerName = e.target.value.trim();
  pending.name = playerName;
});
$('lobby-name').value = playerName;

$('btn-customize').addEventListener('click', () => showScreen('selector'));
$('btn-play2').addEventListener('click', enterGame);

$('join-ok').addEventListener('click', () => {
  $('overlay-join').classList.add('hidden');
  // no despausar aquí: el estado de partida lo controla la fase (lobby/countdown/playing)
  const canvas = $('game-canvas');
  if (canvas) canvas.focus?.();
});

$('btn-resume').addEventListener('click', () => showScreen('game'));
$('btn-backlobby').addEventListener('click', () => showScreen('lobby'));
$('btn-backlobby-game').addEventListener('click', () => {
  if (game && (game.state.phase === 'playing' || game.state.phase === 'countdown')) {
    showScreen('game');
    return;
  }
  showScreen('lobby');
});
$('btn-disconnect').addEventListener('click', () => {
  net.disconnect();
  lastNotified = null;
  playerCount = 0;
  updatePlayers();
  if (game) game.setPaused(true);
  showScreen('lobby');
});

/* ---------- controles del selector ---------- */

$('sel-prev').addEventListener('click', selPrev);
$('sel-next').addEventListener('click', selNext);
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  const k = e.key.toLowerCase();
  if (selector.visible && k === 'q') selPrev();
  if (selector.visible && k === 'e') selNext();
});

/* ---------- controles de cámara en partida ---------- */
/* (apuntado por ratón en js/game.js; aquí solo zoom con rueda) */

/* ---------- sala ---------- */

for (const sel of ['#size-picker .sp-opt', '#room-sizes .sp-opt']) {
  document.querySelectorAll(sel).forEach((btn) =>
    btn.addEventListener('click', () => {
      const size = +btn.dataset.size;
      net.setsize(size);
      document.querySelectorAll('#size-picker .sp-opt, #room-sizes .sp-opt').forEach((b) =>
        b.classList.toggle('active', b === btn)
      );
    })
  );
}

document.getElementById('team-A').addEventListener('click', onTeamClick);
document.getElementById('team-B').addEventListener('click', onTeamClick);

function onTeamClick(e) {
  const b = e.target.closest('.rt-kick');
  if (!b) return;
  net.kick(b.dataset.kick);
}

$('room-start').addEventListener('click', () => {
  net.start();
  $('room').style.display = 'none';
});

/* ---------- resize ---------- */

window.addEventListener('resize', () => {
  if (screens.game.style.display !== 'none' && game) game.resize();
  if (selector.visible) selector.setSize(window.innerWidth, window.innerHeight);
});

/* ---------- init ---------- */

showScreen('lobby');
updateNetStatus();
$('loading').classList.add('hide');
setTimeout(() => $('loading') && $('loading').remove(), 700);

export { net }; // expuesto para pruebas de integración
