import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Room } from './rooms.js';
import { CHARACTERS, MATCH } from '../config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = process.env.PORT || 3000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function serveStatic(req, res) {
  let urlPath = decodeURIComponent(req.url.split('?')[0]);
  if (urlPath === '/') urlPath = '/index.html';
  const filePath = path.join(ROOT, urlPath);

  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      return res.end('Not found: ' + urlPath);
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    });
    res.end(data);
  });
}

const server = http.createServer(serveStatic);
const wss = new WebSocketServer({ server, path: '/ws' });

const DEFAULT_SKIN = 'militar';

const broadcast = (payload, except = null) => {
  const msg = JSON.stringify(payload);
  for (const c of wss.clients) if (c !== except && c.readyState === 1) c.send(msg);
};

const room = new Room((p) => broadcast(p));

setInterval(() => {
  room.tick(MATCH.tick / 1000);
  if (room.phase === 'playing') {
    for (const p of room.players.values()) {
      if (!p.alive) continue;
      const prev = room._last.pos[p.id];
      if (!prev || (prev.x - p.pos.x) ** 2 + (prev.z - p.pos.z) ** 2 > 0.0004) {
        room._last.pos[p.id] = { x: p.pos.x, z: p.pos.z };
        broadcast({ t: 'player-move', id: p.id, pos: p.pos, rot: p.rot });
      }
    }
  }
}, MATCH.tick);

wss.on('connection', (ws) => {
  ws.__id = crypto.randomUUID();

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    switch (msg.t) {
      case 'join': {
        if (room.players.has(ws.__id)) return;
        const skin = typeof msg.skin === 'string' && CHARACTERS[msg.skin] ? msg.skin : DEFAULT_SKIN;
        const name =
          typeof msg.name === 'string' && msg.name.trim()
            ? msg.name.trim().slice(0, 24)
            : 'Jugador-' + ws.__id.slice(0, 4);
        const p = room.addPlayer(ws, name, skin);
        if (!p) return;
        ws.send(
          JSON.stringify({
            t: 'welcome',
            id: p.id,
            name: p.name,
            skin: p.skin,
            team: p.team,
            pos: p.pos,
            phase: room.phase,
            size: room.size,
            pendingSize: room.pendingSize,
            hostId: room.hostId,
            score: { ...room.score },
            timeLeft: Math.ceil(room.timeLeft),
            countdown: Math.ceil(room.countdown),
            players: room._roster(),
            hp: Object.fromEntries([...room.players.values()].map((pp) => [pp.id, {
              h: Math.round(pp.hp),
              s: Math.round(room._shieldOf(pp)?.hp || 0),
              sl: +(+pp.slowFactor || 0).toFixed(2),
              ab: +(+pp.auraBonus || 0).toFixed(2),
              inv: (pp.invisibleUntil || 0) > performance.now() / 1000 ? 1 : 0,
            }])),
            fx: room._activeEffects(),
          })
        );
        broadcast({ t: 'player-join', player: { id: p.id, name: p.name, skin: p.skin, team: p.team, pos: p.pos, rot: 0 } }, ws);
        room._syncState();
        console.log(`[+] ${name} (${p.id.slice(0, 8)}) → equipo ${p.team} — total: ${room.players.size}`);
        if (room.phase === 'lobby' && room.players.size >= room.size * 2) room.lobbyFilledAt = performance.now() / 1000;
        break;
      }
      case 'skin': {
        const p = room.players.get(ws.__id);
        if (p) room.setSkin(p.id, msg.skin);
        break;
      }
      case 'move': {
        const p = room.players.get(ws.__id);
        if (p) room.setPos(p.id, msg.pos, msg.rot);
        break;
      }
      case 'setsize': {
        const p = room.players.get(ws.__id);
        if (p) room.setSize(p.id, msg.size);
        break;
      }
      case 'start': {
        const p = room.players.get(ws.__id);
        if (p) room.startCountdown();
        break;
      }
      case 'rematch': {
        const p = room.players.get(ws.__id);
        if (p) room.rematch(p.id);
        break;
      }
      case 'kick': {
        const p = room.players.get(ws.__id);
        if (p && msg.id) room.kick(p.id, msg.id);
        break;
      }
      case 'attack': {
        const p = room.players.get(ws.__id);
        if (p) room.attack(p.id, msg.seq, msg.aim);
        break;
      }
      case 'ability': {
        const p = room.players.get(ws.__id);
        if (p) room.ability(p.id, msg.seq, msg.aim, msg.charge);
        break;
      }
      case 'respawn': {
        const p = room.players.get(ws.__id);
        if (p) room.respawn(p.id);
        break;
      }
      case 'fast': {
        if (process.env.NODE_ENV === 'test') {
          const p = room.players.get(ws.__id);
          if (p && p.id === room.hostId && room.phase === 'playing') room.timeLeft = Math.min(room.timeLeft, +msg.sec || 8);
        }
        break;
      }
      case 'leave': {
        room.removePlayer(ws.__id);
        break;
      }
    }
  });

  ws.on('close', () => room.removePlayer(ws.__id));
});

server.listen(PORT, () => {
  console.log(`Servidor en http://localhost:${PORT}  (WebSocket en /ws)`);
});
