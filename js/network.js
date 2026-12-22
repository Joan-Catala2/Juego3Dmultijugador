/**
 * Cliente WebSocket para la sala con partida por equipos.
 * Protocolo (JSON): join / skin / move / setsize / start / attack / ability /
 * respawn / kick / rematch / leave  →  welcome / player-join / player-skin /
 * player-move / player-leave / state / phase / hp / ev / die / respawn-ok /
 * respawn-all / team-switch / error.
 * Soporta múltiples oyentes por evento (UI + juego).
 */
export class Net {
  constructor() {
    this.ws = null;
    this.id = null;
    this.listeners = {};
    this.queue = [];
    this.status = 'off'; // off | connecting | open | closed
    this._retry = 0;
    this._deferred = [];
    this._defer = true;
  }

  on(type, fn) {
    (this.listeners[type] || (this.listeners[type] = [])).push(fn);
    const pend = this._deferred.filter((d) => d.t === type);
    if (pend.length) {
      this._deferred = this._deferred.filter((d) => d.t !== type);
      for (const m of pend) fn(m);
    }
  }

  _emit(type, payload) {
    if (this._defer && ['welcome', 'player-join', 'state', 'phase', 'hp', 'ev', 'die', 'respawn-ok', 'team-switch', 'respawn-all'].includes(type)) {
      this._deferred.push({ ...payload, t: type });
      return;
    }
    const list = this.listeners[type];
    if (list) for (const fn of list) fn(payload);
  }

  /* reenvía los eventos diferidos ya consumidos (game montado) */
  flush() {
    this._defer = false;
    const pend = this._deferred.splice(0);
    for (const m of pend) this._emit(m.t, m);
  }

  connect(name, skin) {
    if (this.ws && (this.status === 'open' || this.status === 'connecting')) return;
    this.status = 'connecting';
    this._join = { name, skin };
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    this.ws = new WebSocket(`${proto}://${location.host}/ws`);

    this.ws.onopen = () => {
      this._retry = 0;
      this.status = 'open';
      this.send({ t: 'join', name: this._join.name, skin: this._join.skin });
      while (this.queue.length) this.ws.send(JSON.stringify(this.queue.shift()));
    };
    this.ws.onmessage = (e) => {
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      if (msg.t === 'welcome') {
        this.id = msg.id;
        this._welcome = msg;
        this._emit('welcome', msg);
        this._emit('open', {}); // handshake completo: ya se pueden enviar skins
      } else {
        this._emit(msg.t, msg);
      }
    };
    this.ws.onclose = () => {
      this.status = 'closed';
      this._emit('close', {});
      const delay = Math.min(8000, 500 * 2 ** this._retry++);
      this._reconnectTimer = setTimeout(() => {
        if (this._join) this.connect(this._join.name, this._join.skin);
      }, delay);
    };
    this.ws.onerror = () => {
      try {
        this.ws.close();
      } catch {}
    };
  }

  send(obj) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj));
    else if (this.ws && this.ws.readyState === 0) this.queue.push(obj);
  }

  skin(id) {
    this.send({ t: 'skin', skin: id });
  }

  setsize(size) {
    this.send({ t: 'setsize', size });
  }

  start() {
    this.send({ t: 'start' });
  }

  rematch() {
    this.send({ t: 'rematch' });
  }

  kick(id) {
    this.send({ t: 'kick', id });
  }

  attack(seq, aim) {
    this.send({ t: 'attack', seq, aim });
  }

  ability(seq, aim, charge) {
    this.send({ t: 'ability', seq, aim, charge });
  }

  respawn() {
    this.send({ t: 'respawn' });
  }

  move(x, y, z, rot) {
    this.send({ t: 'move', pos: { x: +x.toFixed(3), y: +y.toFixed(3), z: +z.toFixed(3) }, rot: +rot.toFixed(3) });
  }

  disconnect() {
    clearTimeout(this._reconnectTimer);
    this._join = null;
    if (this.ws) {
      this.send({ t: 'leave' });
      const ws = this.ws;
      this.ws = null;
      this.status = 'off';
      ws.onclose = null;
      ws.onmessage = null;
      ws.onopen = null;
      try {
        ws.close();
      } catch {}
    }
  }
}
